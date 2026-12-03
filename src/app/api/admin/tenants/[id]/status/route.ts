import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { adminAuditLogs, authSessions, tenants } from "@/db/schema";
import { requirePlatformAdminAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid();

const statusActionSchema = z.object({
  action: z.enum(["suspend", "reactivate"]),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Admin Platform v0 — A6: Suspend & Reactivate Tenant (US-A6)
 * - Suspend wajib menyertakan alasan, memblokir login & mencabut sesi aktif, tanpa menghapus data apa pun.
 * - Reactivate memulihkan login dan paket/kuota persis seperti sebelum suspend.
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
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = statusActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Permintaan perubahan status tenant tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
  if (!tenantRow) {
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  const now = new Date();
  const reason = parsed.data.reason?.trim() ?? "";

  if (parsed.data.action === "suspend") {
    if (reason.length < 3) {
      return NextResponse.json(
        {
          error: "Alasan suspend wajib diisi (minimal 3 karakter) sebelum menangguhkan tenant.",
          code: "SUSPEND_REASON_REQUIRED",
        },
        { status: 400 }
      );
    }

    const updated = await db.transaction(async (tx) => {
      const [nextTenant] = await tx
        .update(tenants)
        .set({
          status: "suspend",
          suspendedReason: reason,
          suspendedAt: now,
          updatedAt: now,
        })
        .where(eq(tenants.id, id))
        .returning();

      // Cabut seluruh sesi tenant yang sedang aktif agar langsung terblokir
      await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(and(eq(authSessions.tenantId, id), isNull(authSessions.revokedAt)));

      await tx.insert(adminAuditLogs).values({
        adminActorId: auth.admin.adminId,
        action: "tenant_suspended",
        targetTenantId: id,
        reason,
        metadata: { previousStatus: tenantRow.status },
        createdAt: now,
      });

      return nextTenant;
    });

    return NextResponse.json({
      message: "Tenant berhasil ditangguhkan (suspend). Data & riwayat tetap utuh.",
      tenant: updated,
    });
  }

  // Reactivate: pulihkan status ('trial' bila trial masih berjalan, selain itu 'aktif') tanpa mengubah data/paket/kuota
  const restoredStatus =
    tenantRow.trialEndsAt && tenantRow.trialEndsAt.getTime() > now.getTime() ? "trial" : "aktif";

  const updated = await db.transaction(async (tx) => {
    const [nextTenant] = await tx
      .update(tenants)
      .set({
        status: restoredStatus,
        suspendedReason: null,
        suspendedAt: null,
        updatedAt: now,
      })
      .where(eq(tenants.id, id))
      .returning();

    await tx.insert(adminAuditLogs).values({
      adminActorId: auth.admin.adminId,
      action: "tenant_reactivated",
      targetTenantId: id,
      reason: reason || "Tenant diaktifkan kembali oleh Superadmin",
      metadata: { restoredStatus, preservedPlan: tenantRow.plan },
      createdAt: now,
    });

    return nextTenant;
  });

  return NextResponse.json({
    message: "Tenant berhasil diaktifkan kembali (reactivate). Paket dan kuota tetap utuh.",
    tenant: updated,
  });
}
