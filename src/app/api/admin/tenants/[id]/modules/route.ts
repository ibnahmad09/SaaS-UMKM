import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { adminAuditLogs, tenantModules, tenants } from "@/db/schema";
import { recordAdminAuditLog, requirePlatformAdminAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid();

const toggleModuleSchema = z.object({
  module: z.enum(["laundry", "kelontong", "bucket"]),
  isActive: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Admin Platform v0 — A5: Modul per Tenant (US-A5)
 * - Laundry dapat diaktifkan / dinonaktifkan oleh Superadmin (tercatat di audit log)
 * - Kelontong & Bucket berlabel "segera" dan SELALU DITOLAK (403) sebelum gerbang pilot lolos
 */
export async function PATCH(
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

  const parsed = toggleModuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Permintaan pengaturan modul tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
  if (!tenantRow) {
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  // Pagar keras US-A5: modul berlabel "segera" tidak dapat diaktifkan oleh siapa pun termasuk Superadmin
  if (parsed.data.module === "kelontong" || parsed.data.module === "bucket") {
    await recordAdminAuditLog({
      adminActorId: auth.admin.adminId,
      action: "blocked_segera_module_activation",
      targetTenantId: id,
      reason: `Upaya mengaktifkan modul "${parsed.data.module}" ditolak (masih berlabel Segera).`,
      metadata: { module: parsed.data.module, requestedActive: parsed.data.isActive },
    });

    return NextResponse.json(
      {
        error: `Modul "${parsed.data.module}" berlabel "Segera" dan tidak dapat diaktifkan sebelum gerbang pilot Laundry lolos.`,
        code: "MODULE_LOCKED_SEGERA",
      },
      { status: 403 }
    );
  }

  const now = new Date();
  const [updatedModule] = await db.transaction(async (tx) => {
    const [mod] = await tx
      .update(tenantModules)
      .set({ isActive: parsed.data.isActive, updatedAt: now })
      .where(and(eq(tenantModules.tenantId, id), eq(tenantModules.module, "laundry")))
      .returning();

    await tx.insert(adminAuditLogs).values({
      adminActorId: auth.admin.adminId,
      action: parsed.data.isActive ? "module_activated" : "module_deactivated",
      targetTenantId: id,
      reason:
        parsed.data.reason?.trim() ||
        `Modul Laundry ${parsed.data.isActive ? "diaktifkan" : "dinonaktifkan"} oleh admin`,
      metadata: { module: "laundry", isActive: parsed.data.isActive },
      createdAt: now,
    });

    return [mod];
  });

  return NextResponse.json({
    message: `Modul Laundry berhasil ${parsed.data.isActive ? "diaktifkan" : "dinonaktifkan"}.`,
    module: updatedModule,
  });
}
