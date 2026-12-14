import { NextRequest, NextResponse } from "next/server";
import { AuditAction, ShiftStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recomputeShiftExpectedCash } from "@/lib/shift-ledger";
import { round2, toNum } from "@/lib/format";

const denominationsSchema = z.object({
  "2000": z.number().int().min(0).default(0),
  "500": z.number().int().min(0).default(0),
  "200": z.number().int().min(0).default(0),
  "100": z.number().int().min(0).default(0),
  "50": z.number().int().min(0).default(0),
  "20": z.number().int().min(0).default(0),
  "10": z.number().int().min(0).default(0),
  coins: z.number().min(0).default(0),
});

const closeShiftSchema = z.object({
  denominations: denominationsSchema,
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAuth(request, [
    UserRole.OWNER,
    UserRole.MANAGER,
    UserRole.CASHIER,
  ]);
  if (error) return error;

  const { id: shiftId } = await context.params;

  try {
    const body = await request.json();
    const parsed = closeShiftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid denomination counts" },
        { status: 400 }
      );
    }

    const d = parsed.data.denominations;
    const actualCountedCash = round2(
      d["2000"] * 2000 +
        d["500"] * 500 +
        d["200"] * 200 +
        d["100"] * 100 +
        d["50"] * 50 +
        d["20"] * 20 +
        d["10"] * 10 +
        d.coins
    );

    const threshold = Number(process.env.SHIFT_VARIANCE_THRESHOLD || 50);

    const result = await prisma.$transaction(async (tx) => {
      const shift = await tx.cashShift.findUnique({
        where: { id: shiftId },
        include: { cashier: { select: { id: true, name: true } } },
      });

      if (!shift) {
        throw new Error("SHIFT_NOT_FOUND");
      }

      if (shift.status !== ShiftStatus.OPEN) {
        throw new Error("SHIFT_ALREADY_CLOSED");
      }

      const isPrivileged =
        session.role === UserRole.OWNER || session.role === UserRole.MANAGER;
      if (!isPrivileged && shift.cashierId !== session.userId) {
        throw new Error("FORBIDDEN_SHIFT");
      }

      const expectedCash = await recomputeShiftExpectedCash(tx, shiftId);
      const variance = round2(actualCountedCash - expectedCash);

      const updatedShift = await tx.cashShift.update({
        where: { id: shiftId },
        data: {
          status: ShiftStatus.CLOSED,
          closedAt: new Date(),
          expectedCash,
          actualCountedCash,
          variance,
          denominationsJson: d,
        },
      });

      if (Math.abs(variance) > 0) {
        await tx.auditLog.create({
          data: {
            actorId: session.userId,
            action: AuditAction.SHIFT_VARIANCE,
            entityId: shift.id,
            metadataJson: {
              cashierName: shift.cashier.name,
              expectedCash,
              actualCountedCash,
              variance,
              threshold,
              exceedsThreshold: Math.abs(variance) > threshold,
            },
          },
        });
      }

      return {
        shift: updatedShift,
        expectedCash,
        actualCountedCash,
        variance,
        exceedsThreshold: Math.abs(variance) > threshold,
        threshold,
      };
    });

    return NextResponse.json({
      zReport: {
        id: result.shift.id,
        openedAt: result.shift.openedAt,
        closedAt: result.shift.closedAt,
        openingFloat: toNum(result.shift.openingFloat),
        expectedCash: result.expectedCash,
        actualCountedCash: result.actualCountedCash,
        variance: result.variance,
        exceedsThreshold: result.exceedsThreshold,
        threshold: result.threshold,
        denominations: result.shift.denominationsJson,
      },
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "SHIFT_NOT_FOUND") {
        return NextResponse.json({ error: "Shift not found" }, { status: 404 });
      }
      if (err.message === "SHIFT_ALREADY_CLOSED") {
        return NextResponse.json(
          { error: "Shift is already closed" },
          { status: 409 }
        );
      }
      if (err.message === "FORBIDDEN_SHIFT") {
        return NextResponse.json(
          { error: "Cannot close another cashier's shift" },
          { status: 403 }
        );
      }
    }
    console.error("Close shift error:", err);
    return NextResponse.json(
      { error: "Failed to close shift" },
      { status: 500 }
    );
  }
}
