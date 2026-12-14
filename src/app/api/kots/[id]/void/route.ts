import { NextRequest, NextResponse } from "next/server";
import { AuditAction, KotStatus } from "@prisma/client";
import { z } from "zod";
import { requireAuth, verifyManagerOrOwnerPin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { broadcastKdsEvent } from "@/lib/ws-broadcast";

const voidKotSchema = z.object({
  managerPin: z.string().regex(/^\d{4}$/, "Manager 4-digit PIN is required"),
  reason: z.string().min(3, "Mandatory void reason (min 3 chars)").max(300),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAuth(request);
  if (error) return error;

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = voidKotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid void request" },
        { status: 400 }
      );
    }

    const approver = await verifyManagerOrOwnerPin(parsed.data.managerPin);
    if (!approver) {
      return NextResponse.json(
        { error: "Invalid Manager/Owner PIN" },
        { status: 403 }
      );
    }

    const voidedKot = await prisma.$transaction(async (tx) => {
      const kot = await tx.kot.findUnique({ where: { id } });
      if (!kot) {
        throw new Error("KOT_NOT_FOUND");
      }
      if (kot.status === KotStatus.VOID) {
        throw new Error("KOT_ALREADY_VOID");
      }
      if (kot.status === KotStatus.BILLED) {
        throw new Error("KOT_ALREADY_BILLED");
      }

      const items = (kot.itemsJson as Array<{ price: number; qty: number }>) || [];
      const voidedAmount = items.reduce(
        (sum, item) => sum + Number(item.price) * Number(item.qty),
        0
      );

      const updated = await tx.kot.update({
        where: { id },
        data: {
          status: KotStatus.VOID,
          voidReason: parsed.data.reason.trim(),
        },
        include: {
          waiter: { select: { id: true, name: true, role: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          approverId: approver.id,
          action: AuditAction.VOID_KOT,
          entityId: kot.id,
          metadataJson: {
            kotNumber: kot.kotNumber,
            tableNumber: kot.tableNumber,
            reason: parsed.data.reason.trim(),
            voidedAmount,
            approverName: approver.name,
          },
        },
      });

      return updated;
    });

    broadcastKdsEvent("KOT_VOIDED", voidedKot);

    return NextResponse.json({ kot: voidedKot });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "KOT_NOT_FOUND") {
        return NextResponse.json({ error: "KOT not found" }, { status: 404 });
      }
      if (err.message === "KOT_ALREADY_VOID") {
        return NextResponse.json(
          { error: "KOT is already voided" },
          { status: 409 }
        );
      }
      if (err.message === "KOT_ALREADY_BILLED") {
        return NextResponse.json(
          { error: "Cannot void a KOT that has already been billed" },
          { status: 409 }
        );
      }
    }
    console.error("Void KOT error:", err);
    return NextResponse.json({ error: "Failed to void KOT" }, { status: 500 });
  }
}
