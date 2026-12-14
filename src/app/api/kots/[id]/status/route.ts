import { NextRequest, NextResponse } from "next/server";
import { KotStatus } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { broadcastKdsEvent } from "@/lib/ws-broadcast";

const updateStatusSchema = z.object({
  status: z.enum([KotStatus.OPEN, KotStatus.PREPARING, KotStatus.SERVED]),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { error } = await requireAuth(request);
  if (error) return error;

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = updateStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid KDS status transition" },
        { status: 400 }
      );
    }

    const existing = await prisma.kot.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "KOT not found" }, { status: 404 });
    }

    if (
      existing.status === KotStatus.BILLED ||
      existing.status === KotStatus.VOID
    ) {
      return NextResponse.json(
        { error: `Cannot change status of a ${existing.status} KOT` },
        { status: 409 }
      );
    }

    const updated = await prisma.kot.update({
      where: { id },
      data: { status: parsed.data.status },
      include: {
        waiter: { select: { id: true, name: true, role: true } },
      },
    });

    broadcastKdsEvent("KOT_UPDATED", updated);

    return NextResponse.json({ kot: updated });
  } catch (err) {
    console.error("Update KOT status error:", err);
    return NextResponse.json(
      { error: "Failed to update KOT status" },
      { status: 500 }
    );
  }
}
