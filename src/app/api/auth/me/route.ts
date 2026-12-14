import { NextRequest, NextResponse } from "next/server";
import { ShiftStatus } from "@prisma/client";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toNum } from "@/lib/format";

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) {
    return NextResponse.json({ user: null, activeShift: null }, { status: 401 });
  }

  const activeShift = await prisma.cashShift.findFirst({
    where: {
      cashierId: session.userId,
      status: ShiftStatus.OPEN,
    },
    select: {
      id: true,
      openedAt: true,
      openingFloat: true,
      status: true,
      // Deliberately omit expectedCash for non-owner/manager blind shift discipline
    },
  });

  return NextResponse.json({
    user: session,
    activeShift: activeShift
      ? {
          id: activeShift.id,
          openedAt: activeShift.openedAt,
          openingFloat: toNum(activeShift.openingFloat),
          status: activeShift.status,
        }
      : null,
  });
}
