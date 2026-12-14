import { NextRequest, NextResponse } from "next/server";
import { KotStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toNum } from "@/lib/format";
import { broadcastKdsEvent } from "@/lib/ws-broadcast";

const createKotSchema = z.object({
  tableNumber: z.string().min(1, "Table number is required").max(20),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        qty: z.number().int().min(1).max(100),
        notes: z.string().max(200).optional(),
      })
    )
    .min(1, "At least one item is required"),
});

export async function GET(request: NextRequest) {
  const { error } = await requireAuth(request);
  if (error) return error;

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status");
  const tableParam = searchParams.get("table");
  const activeOnly = searchParams.get("active") === "true";

  const where: Record<string, unknown> = {};
  if (tableParam) {
    where.tableNumber = tableParam;
  }
  if (activeOnly) {
    where.status = { in: [KotStatus.OPEN, KotStatus.PREPARING, KotStatus.SERVED] };
  } else if (statusParam) {
    const statuses = statusParam.split(",").filter((s) =>
      Object.values(KotStatus).includes(s as KotStatus)
    ) as KotStatus[];
    if (statuses.length > 0) {
      where.status = { in: statuses };
    }
  }

  const kots = await prisma.kot.findMany({
    where,
    include: {
      waiter: { select: { id: true, name: true, role: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });

  return NextResponse.json({ kots });
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAuth(request, [
    UserRole.OWNER,
    UserRole.MANAGER,
    UserRole.CASHIER,
    UserRole.WAITER,
  ]);
  if (error) return error;

  try {
    const body = await request.json();
    const parsed = createKotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid KOT payload" },
        { status: 400 }
      );
    }

    const { tableNumber, items } = parsed.data;
    const menuIds = [...new Set(items.map((i) => i.menuItemId))];
    const dbItems = await prisma.menuItem.findMany({
      where: { id: { in: menuIds }, isAvailable: true },
    });

    const menuMap = new Map(dbItems.map((m) => [m.id, m]));
    const snapshotItems = [];

    for (const item of items) {
      const dbItem = menuMap.get(item.menuItemId);
      if (!dbItem) {
        return NextResponse.json(
          { error: `Menu item ${item.menuItemId} not found or unavailable` },
          { status: 400 }
        );
      }
      snapshotItems.push({
        menuItemId: dbItem.id,
        name: dbItem.name,
        category: dbItem.category,
        qty: item.qty,
        price: toNum(dbItem.price),
        taxRate: toNum(dbItem.taxRate),
        notes: item.notes?.trim() || undefined,
      });
    }

    const kot = await prisma.kot.create({
      data: {
        tableNumber: tableNumber.trim().toUpperCase(),
        waiterId: session.userId,
        itemsJson: snapshotItems,
        status: KotStatus.OPEN,
      },
      include: {
        waiter: { select: { id: true, name: true, role: true } },
      },
    });

    broadcastKdsEvent("KOT_CREATED", kot);

    return NextResponse.json({ kot }, { status: 201 });
  } catch (err) {
    console.error("Create KOT error:", err);
    return NextResponse.json({ error: "Failed to create KOT" }, { status: 500 });
  }
}
