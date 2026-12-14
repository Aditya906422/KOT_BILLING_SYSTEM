import { NextRequest, NextResponse } from "next/server";
import { ShiftStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { round2, toNum } from "@/lib/format";

const openShiftSchema = z.object({
  openingFloat: z.number().min(0, "Opening float cannot be negative").max(500000),
});

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuth(request, [
    UserRole.OWNER,
    UserRole.MANAGER,
    UserRole.CASHIER,
  ]);
  if (error) return error;

  const isPrivileged =
    session.role === UserRole.OWNER || session.role === UserRole.MANAGER;

  const shifts = await prisma.cashShift.findMany({
    where: isPrivileged ? undefined : { cashierId: session.userId },
    include: {
      cashier: { select: { id: true, name: true, username: true, role: true } },
      cashMovements: {
        orderBy: { createdAt: "desc" },
        include: { approvedBy: { select: { id: true, name: true } } },
      },
      payments: {
        select: { id: true, mode: true, amount: true, isRefund: true },
      },
    },
    orderBy: { openedAt: "desc" },
    take: 50,
  });

  return NextResponse.json({
    shifts: shifts.map((s) => {
      const qrTotal = s.payments
        .filter((p) => p.mode === "QR" && !p.isRefund)
        .reduce((sum, p) => sum + toNum(p.amount), 0);
      const cashSalesTotal = s.payments
        .filter((p) => p.mode === "CASH" && !p.isRefund)
        .reduce((sum, p) => sum + toNum(p.amount), 0);
      const payOutsTotal = s.cashMovements
        .filter((m) => m.type === "PAY_OUT")
        .reduce((sum, m) => sum + toNum(m.amount), 0);
      const payInsTotal = s.cashMovements
        .filter((m) => m.type === "PAY_IN")
        .reduce((sum, m) => sum + toNum(m.amount), 0);

      // Blind closing enforcement: never expose expectedCash of an OPEN shift to a CASHIER
      const hideExpected = !isPrivileged && s.status === ShiftStatus.OPEN;

      return {
        id: s.id,
        cashier: s.cashier,
        openedAt: s.openedAt,
        closedAt: s.closedAt,
        openingFloat: toNum(s.openingFloat),
        expectedCash: hideExpected ? null : toNum(s.expectedCash),
        actualCountedCash:
          s.actualCountedCash !== null ? toNum(s.actualCountedCash) : null,
        variance: s.variance !== null ? toNum(s.variance) : null,
        denominationsJson: s.denominationsJson,
        status: s.status,
        summary: {
          qrTotal: round2(qrTotal),
          cashSalesTotal: hideExpected ? null : round2(cashSalesTotal),
          payInsTotal: round2(payInsTotal),
          payOutsTotal: round2(payOutsTotal),
        },
        cashMovements: s.cashMovements.map((m) => ({
          id: m.id,
          type: m.type,
          amount: toNum(m.amount),
          reason: m.reason,
          receiptPhotoUrl: m.receiptPhotoUrl,
          approvedBy: m.approvedBy,
          createdAt: m.createdAt,
        })),
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAuth(request, [
    UserRole.OWNER,
    UserRole.MANAGER,
    UserRole.CASHIER,
  ]);
  if (error) return error;

  try {
    const body = await request.json();
    const parsed = openShiftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid opening float" },
        { status: 400 }
      );
    }

    const existingOpen = await prisma.cashShift.findFirst({
      where: {
        cashierId: session.userId,
        status: ShiftStatus.OPEN,
      },
    });

    if (existingOpen) {
      return NextResponse.json(
        { error: "You already have an active OPEN shift" },
        { status: 409 }
      );
    }

    const openingFloat = round2(parsed.data.openingFloat);

    const shift = await prisma.cashShift.create({
      data: {
        cashierId: session.userId,
        openingFloat,
        expectedCash: openingFloat,
        status: ShiftStatus.OPEN,
      },
    });

    return NextResponse.json(
      {
        shift: {
          id: shift.id,
          openedAt: shift.openedAt,
          openingFloat: toNum(shift.openingFloat),
          status: shift.status,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Open shift error:", err);
    return NextResponse.json({ error: "Failed to open shift" }, { status: 500 });
  }
}
