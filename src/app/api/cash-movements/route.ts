import { NextRequest, NextResponse } from "next/server";
import { AuditAction, CashMovementType, ShiftStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { requireAuth, verifyManagerOrOwnerPin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recomputeShiftExpectedCash } from "@/lib/shift-ledger";
import { round2, toNum } from "@/lib/format";

const movementSchema = z.object({
  type: z.enum([CashMovementType.PAY_IN, CashMovementType.PAY_OUT]),
  amount: z.number().positive("Amount must be greater than 0").max(100000),
  reason: z.string().min(3, "Mandatory reason (min 3 chars)").max(300),
  receiptPhotoUrl: z.string().max(500).optional(),
  managerPin: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const { session, error } = await requireAuth(request, [
    UserRole.OWNER,
    UserRole.MANAGER,
    UserRole.CASHIER,
  ]);
  if (error) return error;

  try {
    const body = await request.json();
    const parsed = movementSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid cash movement" },
        { status: 400 }
      );
    }

    let approvedByUserId: string | null = null;
    if (session.role === UserRole.MANAGER || session.role === UserRole.OWNER) {
      approvedByUserId = session.userId;
    } else if (parsed.data.managerPin) {
      const approver = await verifyManagerOrOwnerPin(parsed.data.managerPin);
      if (!approver) {
        return NextResponse.json(
          { error: "Invalid Manager/Owner PIN" },
          { status: 403 }
        );
      }
      approvedByUserId = approver.id;
    }

    const amount = round2(parsed.data.amount);

    const movement = await prisma.$transaction(async (tx) => {
      const activeShift = await tx.cashShift.findFirst({
        where: {
          cashierId: session.userId,
          status: ShiftStatus.OPEN,
        },
      });

      if (!activeShift) {
        throw new Error("NO_OPEN_SHIFT");
      }

      const created = await tx.cashMovement.create({
        data: {
          shiftId: activeShift.id,
          type: parsed.data.type,
          amount,
          reason: parsed.data.reason.trim(),
          receiptPhotoUrl: parsed.data.receiptPhotoUrl?.trim() || null,
          approvedByUserId,
        },
      });

      await recomputeShiftExpectedCash(tx, activeShift.id);

      if (parsed.data.type === CashMovementType.PAY_OUT) {
        await tx.auditLog.create({
          data: {
            actorId: session.userId,
            approverId: approvedByUserId,
            action: AuditAction.CASH_PAYOUT,
            entityId: created.id,
            metadataJson: {
              shiftId: activeShift.id,
              amount,
              reason: parsed.data.reason.trim(),
              unapproved: !approvedByUserId,
            },
          },
        });
      }

      return created;
    });

    return NextResponse.json(
      {
        movement: {
          id: movement.id,
          type: movement.type,
          amount: toNum(movement.amount),
          reason: movement.reason,
          receiptPhotoUrl: movement.receiptPhotoUrl,
          approvedByUserId: movement.approvedByUserId,
          createdAt: movement.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof Error && err.message === "NO_OPEN_SHIFT") {
      return NextResponse.json(
        { error: "No active OPEN shift found for this user" },
        { status: 403 }
      );
    }
    console.error("Cash movement error:", err);
    return NextResponse.json(
      { error: "Failed to log cash movement" },
      { status: 500 }
    );
  }
}
