import { NextRequest, NextResponse } from "next/server";
import { PaymentMode, ShiftStatus, UserRole } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { round2, toNum } from "@/lib/format";

export async function GET(request: NextRequest) {
  const { error } = await requireAuth(request, [
    UserRole.OWNER,
    UserRole.MANAGER,
  ]);
  if (error) return error;

  const { searchParams } = new URL(request.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const statusParam = searchParams.get("status");

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const sevenDaysAgo = new Date(startOfToday);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

  // 1. Payments for today & 7-day chart
  const recentPayments = await prisma.payment.findMany({
    where: {
      isRefund: false,
      createdAt: { gte: sevenDaysAgo },
    },
    orderBy: { createdAt: "asc" },
  });

  let todayQrCollected = 0;
  let todayCashCollected = 0;

  const dailyMap = new Map<
    string,
    { date: string; qr: number; cash: number; total: number }
  >();
  for (let i = 0; i < 7; i++) {
    const d = new Date(sevenDaysAgo);
    d.setDate(d.getDate() + i);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, {
      date: d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
      qr: 0,
      cash: 0,
      total: 0,
    });
  }

  for (const p of recentPayments) {
    const amt = toNum(p.amount);
    if (p.createdAt >= startOfToday) {
      if (p.mode === PaymentMode.QR) todayQrCollected += amt;
      else todayCashCollected += amt;
    }
    const key = p.createdAt.toISOString().slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) {
      if (p.mode === PaymentMode.QR) bucket.qr = round2(bucket.qr + amt);
      else bucket.cash = round2(bucket.cash + amt);
      bucket.total = round2(bucket.qr + bucket.cash);
    }
  }

  // 2. Active drawers & verified closed cash
  const openShifts = await prisma.cashShift.findMany({
    where: { status: ShiftStatus.OPEN },
    include: { cashier: { select: { id: true, name: true } } },
  });

  const expectedCashInActiveDrawers = openShifts.reduce(
    (sum, s) => sum + toNum(s.expectedCash),
    0
  );

  const closedShiftsToday = await prisma.cashShift.findMany({
    where: {
      status: ShiftStatus.CLOSED,
      closedAt: { gte: startOfToday },
    },
  });

  const verifiedClosedCashToday = closedShiftsToday.reduce(
    (sum, s) => sum + toNum(s.actualCountedCash),
    0
  );

  // 3. Filterable shift history
  const shiftWhere: Record<string, unknown> = {};
  if (statusParam === ShiftStatus.OPEN || statusParam === ShiftStatus.CLOSED) {
    shiftWhere.status = statusParam;
  }
  if (fromParam || toParam) {
    const openedAt: Record<string, Date> = {};
    if (fromParam) openedAt.gte = new Date(fromParam);
    if (toParam) {
      const end = new Date(toParam);
      end.setHours(23, 59, 59, 999);
      openedAt.lte = end;
    }
    shiftWhere.openedAt = openedAt;
  }

  const shifts = await prisma.cashShift.findMany({
    where: shiftWhere,
    include: {
      cashier: { select: { id: true, name: true, username: true } },
      payments: { select: { mode: true, amount: true, isRefund: true } },
      cashMovements: {
        select: { id: true, type: true, amount: true, reason: true, approvedByUserId: true },
      },
    },
    orderBy: { openedAt: "desc" },
    take: 100,
  });

  // 4. Audit logs / Anti-leakage feed
  const auditLogs = await prisma.auditLog.findMany({
    include: {
      actor: { select: { id: true, name: true, role: true } },
      approver: { select: { id: true, name: true, role: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 40,
  });

  const threshold = Number(process.env.SHIFT_VARIANCE_THRESHOLD || 50);

  return NextResponse.json({
    kpis: {
      todayQrCollected: round2(todayQrCollected),
      todayCashCollected: round2(todayCashCollected),
      todayTotalSales: round2(todayQrCollected + todayCashCollected),
      expectedCashInActiveDrawers: round2(expectedCashInActiveDrawers),
      verifiedClosedCashToday: round2(verifiedClosedCashToday),
      activeShiftsCount: openShifts.length,
      varianceThreshold: threshold,
    },
    dailySeries: Array.from(dailyMap.values()),
    shifts: shifts.map((s) => {
      const qrSales = s.payments
        .filter((p) => p.mode === PaymentMode.QR && !p.isRefund)
        .reduce((sum, p) => sum + toNum(p.amount), 0);
      const cashSales = s.payments
        .filter((p) => p.mode === PaymentMode.CASH && !p.isRefund)
        .reduce((sum, p) => sum + toNum(p.amount), 0);
      const payOuts = s.cashMovements
        .filter((m) => m.type === "PAY_OUT")
        .reduce((sum, m) => sum + toNum(m.amount), 0);

      return {
        id: s.id,
        cashierName: s.cashier.name,
        openedAt: s.openedAt,
        closedAt: s.closedAt,
        openingFloat: toNum(s.openingFloat),
        expectedCash: toNum(s.expectedCash),
        actualCountedCash:
          s.actualCountedCash !== null ? toNum(s.actualCountedCash) : null,
        variance: s.variance !== null ? toNum(s.variance) : null,
        denominationsJson: s.denominationsJson,
        status: s.status,
        qrSales: round2(qrSales),
        cashSales: round2(cashSales),
        payOuts: round2(payOuts),
      };
    }),
    auditLogs: auditLogs.map((a) => ({
      id: a.id,
      action: a.action,
      entityId: a.entityId,
      actor: a.actor,
      approver: a.approver,
      metadata: a.metadataJson,
      createdAt: a.createdAt,
    })),
  });
}
