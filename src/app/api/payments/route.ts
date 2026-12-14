import { NextRequest, NextResponse } from "next/server";
import { BillStatus, PaymentMode, ShiftStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recomputeShiftExpectedCash } from "@/lib/shift-ledger";
import { round2, toNum } from "@/lib/format";

const paymentLegSchema = z.object({
  mode: z.enum([PaymentMode.QR, PaymentMode.CASH]),
  amount: z.number().positive("Payment amount must be greater than 0"),
  gatewayRef: z.string().max(120).optional(),
  cashTendered: z.number().positive().optional(),
});

const createPaymentSchema = z.object({
  billId: z.string().min(1),
  payments: z.array(paymentLegSchema).min(1, "At least one payment leg is required"),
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
    const parsed = createPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payment payload" },
        { status: 400 }
      );
    }

    const { billId, payments } = parsed.data;
    const hasCashLeg = payments.some((p) => p.mode === PaymentMode.CASH);

    const result = await prisma.$transaction(async (tx) => {
      const bill = await tx.bill.findUnique({
        where: { id: billId },
        include: { payments: true },
      });

      if (!bill) {
        throw new Error("BILL_NOT_FOUND");
      }
      if (bill.status === BillStatus.PAID || bill.status === BillStatus.VOID) {
        throw new Error("BILL_NOT_PAYABLE");
      }

      const alreadyPaid = bill.payments
        .filter((p) => !p.isRefund)
        .reduce((sum, p) => sum + toNum(p.amount), 0);
      const totalAmount = toNum(bill.totalAmount);
      const remainingDue = round2(totalAmount - alreadyPaid);
      const incomingTotal = round2(
        payments.reduce((sum, p) => sum + p.amount, 0)
      );

      if (incomingTotal > remainingDue + 0.01) {
        throw new Error("OVERPAYMENT");
      }

      // Check active OPEN shift for this cashier
      const activeShift = await tx.cashShift.findFirst({
        where: {
          cashierId: session.userId,
          status: ShiftStatus.OPEN,
        },
      });

      if (hasCashLeg && !activeShift) {
        throw new Error("NO_OPEN_SHIFT");
      }

      const createdPayments = [];
      for (const leg of payments) {
        const legAmount = round2(leg.amount);
        if (leg.mode === PaymentMode.CASH) {
          const tendered = round2(leg.cashTendered ?? legAmount);
          if (tendered < legAmount) {
            throw new Error("INSUFFICIENT_CASH_TENDERED");
          }
          const changeGiven = round2(tendered - legAmount);
          const p = await tx.payment.create({
            data: {
              billId: bill.id,
              shiftId: activeShift!.id,
              mode: PaymentMode.CASH,
              amount: legAmount,
              cashTendered: tendered,
              changeGiven,
            },
          });
          createdPayments.push(p);
        } else {
          const ref =
            leg.gatewayRef?.trim() ||
            `UPI-${Date.now().toString().slice(-8)}-${Math.floor(100 + Math.random() * 900)}`;
          const p = await tx.payment.create({
            data: {
              billId: bill.id,
              shiftId: activeShift?.id ?? null,
              mode: PaymentMode.QR,
              amount: legAmount,
              gatewayRef: ref,
            },
          });
          createdPayments.push(p);
        }
      }

      if (hasCashLeg && activeShift) {
        await recomputeShiftExpectedCash(tx, activeShift.id);
      }

      const newTotalPaid = round2(alreadyPaid + incomingTotal);
      const newStatus =
        newTotalPaid >= totalAmount - 0.01
          ? BillStatus.PAID
          : BillStatus.PARTIALLY_PAID;

      const updatedBill = await tx.bill.update({
        where: { id: bill.id },
        data: { status: newStatus },
      });

      return { updatedBill, createdPayments, newTotalPaid };
    });

    return NextResponse.json(
      {
        bill: {
          id: result.updatedBill.id,
          billNumber: result.updatedBill.billNumber,
          status: result.updatedBill.status,
          totalAmount: toNum(result.updatedBill.totalAmount),
          paidAmount: result.newTotalPaid,
        },
        payments: result.createdPayments.map((p) => ({
          id: p.id,
          mode: p.mode,
          amount: toNum(p.amount),
          gatewayRef: p.gatewayRef,
          cashTendered: p.cashTendered !== null ? toNum(p.cashTendered) : null,
          changeGiven: p.changeGiven !== null ? toNum(p.changeGiven) : null,
        })),
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "BILL_NOT_FOUND") {
        return NextResponse.json({ error: "Bill not found" }, { status: 404 });
      }
      if (err.message === "BILL_NOT_PAYABLE") {
        return NextResponse.json(
          { error: "Bill is already paid or voided" },
          { status: 409 }
        );
      }
      if (err.message === "OVERPAYMENT") {
        return NextResponse.json(
          { error: "Payment total exceeds remaining bill balance" },
          { status: 400 }
        );
      }
      if (err.message === "NO_OPEN_SHIFT") {
        return NextResponse.json(
          {
            error:
              "Mandatory Shift Open: You must open a cash shift with an opening float before accepting cash payments.",
          },
          { status: 403 }
        );
      }
      if (err.message === "INSUFFICIENT_CASH_TENDERED") {
        return NextResponse.json(
          { error: "Cash tendered cannot be less than cash payment amount" },
          { status: 400 }
        );
      }
    }
    console.error("Create payment error:", err);
    return NextResponse.json(
      { error: "Failed to process payment" },
      { status: 500 }
    );
  }
}
