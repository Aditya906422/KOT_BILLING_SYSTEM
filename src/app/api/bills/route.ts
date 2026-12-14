import { NextRequest, NextResponse } from "next/server";
import { AuditAction, BillStatus, KotStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { requireAuth, verifyManagerOrOwnerPin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { round2, toNum } from "@/lib/format";
import { broadcastKdsEvent } from "@/lib/ws-broadcast";

const createBillSchema = z.object({
  tableNumber: z.string().min(1),
  discountAmount: z.number().min(0).default(0),
  discountReason: z.string().max(250).optional(),
  managerPin: z.string().optional(),
});

interface KotItemSnapshot {
  menuItemId: string;
  name: string;
  qty: number;
  price: number;
  taxRate?: number;
  notes?: string;
}

export async function GET(request: NextRequest) {
  const { error } = await requireAuth(request);
  if (error) return error;

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status");
  const tableParam = searchParams.get("table");

  const where: Record<string, unknown> = {};
  if (tableParam) where.tableNumber = tableParam.toUpperCase();
  if (statusParam) {
    const statuses = statusParam
      .split(",")
      .filter((s) => Object.values(BillStatus).includes(s as BillStatus)) as BillStatus[];
    if (statuses.length > 0) where.status = { in: statuses };
  }

  const bills = await prisma.bill.findMany({
    where,
    include: {
      kots: {
        select: { id: true, kotNumber: true, itemsJson: true, status: true, createdAt: true },
      },
      payments: {
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({
    bills: bills.map((b) => {
      const paidAmount = b.payments
        .filter((p) => !p.isRefund)
        .reduce((sum, p) => sum + toNum(p.amount), 0);
      return {
        id: b.id,
        billNumber: b.billNumber,
        tableNumber: b.tableNumber,
        subtotal: toNum(b.subtotal),
        taxAmount: toNum(b.taxAmount),
        discountAmount: toNum(b.discountAmount),
        totalAmount: toNum(b.totalAmount),
        paidAmount: round2(paidAmount),
        remainingAmount: round2(Math.max(0, toNum(b.totalAmount) - paidAmount)),
        status: b.status,
        createdAt: b.createdAt,
        kots: b.kots,
        payments: b.payments.map((p) => ({
          id: p.id,
          mode: p.mode,
          amount: toNum(p.amount),
          gatewayRef: p.gatewayRef,
          cashTendered: p.cashTendered !== null ? toNum(p.cashTendered) : null,
          changeGiven: p.changeGiven !== null ? toNum(p.changeGiven) : null,
          createdAt: p.createdAt,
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
    const parsed = createBillSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid bill request" },
        { status: 400 }
      );
    }

    const tableNumber = parsed.data.tableNumber.trim().toUpperCase();
    const discountAmount = round2(parsed.data.discountAmount);

    let approverId: string | null = null;
    if (discountAmount > 0) {
      if (!parsed.data.managerPin) {
        return NextResponse.json(
          { error: "Manager 4-digit PIN is required to apply a discount" },
          { status: 403 }
        );
      }
      const approver = await verifyManagerOrOwnerPin(parsed.data.managerPin);
      if (!approver) {
        return NextResponse.json(
          { error: "Invalid Manager/Owner PIN for discount approval" },
          { status: 403 }
        );
      }
      approverId = approver.id;
    }

    const result = await prisma.$transaction(async (tx) => {
      const activeKots = await tx.kot.findMany({
        where: {
          tableNumber,
          billId: null,
          status: { in: [KotStatus.OPEN, KotStatus.PREPARING, KotStatus.SERVED] },
        },
        orderBy: { createdAt: "asc" },
      });

      if (activeKots.length === 0) {
        throw new Error("NO_ACTIVE_KOTS");
      }

      let subtotal = 0;
      let taxAmount = 0;

      for (const kot of activeKots) {
        const items = (kot.itemsJson as unknown as KotItemSnapshot[]) || [];
        for (const item of items) {
          const lineTotal = item.price * item.qty;
          const rate = item.taxRate ?? 5;
          subtotal += lineTotal;
          taxAmount += (lineTotal * rate) / 100;
        }
      }

      subtotal = round2(subtotal);
      taxAmount = round2(taxAmount);
      const grossTotal = round2(subtotal + taxAmount);

      if (discountAmount > grossTotal) {
        throw new Error("DISCOUNT_EXCEEDS_TOTAL");
      }

      const totalAmount = round2(grossTotal - discountAmount);
      const existingCount = await tx.bill.count();
      const billNumber = `BILL-${1001 + existingCount}`;

      const bill = await tx.bill.create({
        data: {
          billNumber,
          tableNumber,
          subtotal,
          taxAmount,
          discountAmount,
          totalAmount,
          status: BillStatus.UNPAID,
        },
      });

      const updatedKots = [];
      for (const kot of activeKots) {
        const u = await tx.kot.update({
          where: { id: kot.id },
          data: {
            billId: bill.id,
            status: KotStatus.BILLED,
          },
          include: {
            waiter: { select: { id: true, name: true, role: true } },
          },
        });
        updatedKots.push(u);
      }

      if (discountAmount > 0) {
        await tx.auditLog.create({
          data: {
            actorId: session.userId,
            approverId,
            action: AuditAction.APPLY_DISCOUNT,
            entityId: bill.id,
            metadataJson: {
              billNumber: bill.billNumber,
              tableNumber,
              discountAmount,
              reason: parsed.data.discountReason?.trim() || "POS Bill Discount",
            },
          },
        });
      }

      return { bill, updatedKots };
    });

    for (const kot of result.updatedKots) {
      broadcastKdsEvent("KOT_UPDATED", kot);
    }

    return NextResponse.json(
      {
        bill: {
          ...result.bill,
          subtotal: toNum(result.bill.subtotal),
          taxAmount: toNum(result.bill.taxAmount),
          discountAmount: toNum(result.bill.discountAmount),
          totalAmount: toNum(result.bill.totalAmount),
          paidAmount: 0,
          remainingAmount: toNum(result.bill.totalAmount),
          kots: result.updatedKots,
          payments: [],
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "NO_ACTIVE_KOTS") {
        return NextResponse.json(
          { error: "No active unbilled KOTs found for this table" },
          { status: 400 }
        );
      }
      if (err.message === "DISCOUNT_EXCEEDS_TOTAL") {
        return NextResponse.json(
          { error: "Discount cannot exceed bill total" },
          { status: 400 }
        );
      }
    }
    console.error("Create bill error:", err);
    return NextResponse.json({ error: "Failed to generate bill" }, { status: 500 });
  }
}
