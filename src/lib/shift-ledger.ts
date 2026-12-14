import { CashMovementType, PaymentMode, Prisma } from "@prisma/client";
import { round2, toNum } from "./format";

/**
 * Backend-only Expected Cash Formula:
 * expected_cash = opening_float + SUM(cash_sales) - SUM(cash_refunds) + SUM(pay_ins) - SUM(pay_outs)
 */
export async function recomputeShiftExpectedCash(
  tx: Prisma.TransactionClient,
  shiftId: string
): Promise<number> {
  const shift = await tx.cashShift.findUniqueOrThrow({
    where: { id: shiftId },
    include: {
      payments: {
        where: { mode: PaymentMode.CASH },
      },
      cashMovements: true,
    },
  });

  const openingFloat = toNum(shift.openingFloat);

  let cashSales = 0;
  let cashRefunds = 0;
  for (const p of shift.payments) {
    if (p.isRefund) {
      cashRefunds += toNum(p.amount);
    } else {
      cashSales += toNum(p.amount);
    }
  }

  let payIns = 0;
  let payOuts = 0;
  for (const m of shift.cashMovements) {
    if (m.type === CashMovementType.PAY_IN) {
      payIns += toNum(m.amount);
    } else {
      payOuts += toNum(m.amount);
    }
  }

  const expectedCash = round2(
    openingFloat + cashSales - cashRefunds + payIns - payOuts
  );

  await tx.cashShift.update({
    where: { id: shiftId },
    data: { expectedCash },
  });

  return expectedCash;
}
