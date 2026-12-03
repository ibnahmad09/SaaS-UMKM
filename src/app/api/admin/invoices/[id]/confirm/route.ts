import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import {
  adminAuditLogs,
  invoices,
  planChanges,
  subscriptions,
  tenants,
} from "@/db/schema";
import { requirePlatformAdminAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid();

const confirmInvoiceSchema = z.object({
  reason: z.string().trim().min(3, "Catatan verifikasi transfer/QRIS wajib diisi.").max(300),
});

/**
 * Superadmin mengonfirmasi pembayaran invoice manual (transfer / QRIS statis).
 * Status invoice menjadi 'lunas', paket aktif mengikuti target_plan, tercatat di plan_changes & admin_audit_logs.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePlatformAdminAuth(req, {
    allowedPlatformRoles: ["superadmin"],
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invoice tidak ditemukan." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = confirmInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Catatan konfirmasi tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  if (!inv) {
    return NextResponse.json({ error: "Invoice tidak ditemukan." }, { status: 404 });
  }
  if (inv.status === "lunas") {
    return NextResponse.json({ error: "Invoice ini sudah berstatus lunas." }, { status: 400 });
  }

  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, inv.tenantId))
    .limit(1);
  if (!tenantRow) {
    return NextResponse.json({ error: "Tenant pemilik invoice tidak ditemukan." }, { status: 404 });
  }

  const targetPlan = inv.targetPlan ?? "dasar";
  const now = new Date();
  const endsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const result = await db.transaction(async (tx) => {
    const [updatedInvoice] = await tx
      .update(invoices)
      .set({
        status: "lunas",
        confirmedBy: auth.admin.adminId,
        confirmedAt: now,
        updatedAt: now,
      })
      .where(eq(invoices.id, inv.id))
      .returning();

    await tx
      .update(subscriptions)
      .set({ status: "dibatalkan" })
      .where(and(eq(subscriptions.tenantId, inv.tenantId), eq(subscriptions.status, "aktif")));

    const [createdSub] = await tx
      .insert(subscriptions)
      .values({
        tenantId: inv.tenantId,
        tier: targetPlan,
        startsAt: now,
        endsAt,
        status: "aktif",
      })
      .returning();

    const [updatedTenant] = await tx
      .update(tenants)
      .set({
        plan: targetPlan,
        status: tenantRow.status === "suspend" ? "suspend" : "aktif",
        subscriptionStatus: tenantRow.status === "suspend" ? "suspend" : "aktif",
        trialEndsAt: null,
        updatedAt: now,
      })
      .where(eq(tenants.id, inv.tenantId))
      .returning();

    await tx.insert(planChanges).values({
      tenantId: inv.tenantId,
      fromPlan: tenantRow.plan,
      toPlan: targetPlan,
      changeType: "upgrade",
      adminActorId: auth.admin.adminId,
      reason: `Konfirmasi invoice manual ${inv.invoiceNumber}: ${parsed.data.reason}`,
      createdAt: now,
    });

    await tx.insert(adminAuditLogs).values({
      adminActorId: auth.admin.adminId,
      action: "invoice_confirmed_plan_activated",
      targetTenantId: inv.tenantId,
      reason: parsed.data.reason,
      metadata: {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        amount: inv.amount,
        method: inv.manualPaymentMethod,
        targetPlan,
      },
      createdAt: now,
    });

    return { updatedInvoice, updatedTenant, createdSub };
  });

  return NextResponse.json({
    message: `Invoice ${inv.invoiceNumber} dikonfirmasi lunas dan paket ${targetPlan} aktif.`,
    invoice: result.updatedInvoice,
    tenant: result.updatedTenant,
    subscription: result.createdSub,
  });
}
