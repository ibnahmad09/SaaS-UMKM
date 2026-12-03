import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import {
  adminAuditLogs,
  planChanges,
  platformAdmins,
  services,
  tenantModules,
  tenants,
  usageCounters,
  users,
} from "@/db/schema";
import { requirePlatformAdminAuth } from "@/lib/auth";
import {
  evaluateOrderQuota,
  getCurrentPeriodUtc,
  getEffectivePlan,
  getRemainingTrialDays,
  PLAN_LIMITS,
} from "@/lib/plans";

const uuidSchema = z.string().uuid();

/**
 * Admin v0 — A2: Detail Tenant (profil, paket, sisa trial, kuota, modul, riwayat paket & audit)
 * Catatan pagar: tidak pernah menampilkan/mengubah data operasional tenant (order, pelanggan, pembayaran, pengeluaran).
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePlatformAdminAuth(req, {
    allowedPlatformRoles: ["superadmin", "support"],
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  const db = getDb();
  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, id))
    .limit(1);

  if (!tenantRow) {
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  const currentPeriod = getCurrentPeriodUtc();
  const [modules, counterRows, userRows, serviceRows, planHistory, auditRows] = await Promise.all([
    db.select().from(tenantModules).where(eq(tenantModules.tenantId, id)),
    db
      .select()
      .from(usageCounters)
      .where(and(eq(usageCounters.tenantId, id), eq(usageCounters.period, currentPeriod)))
      .limit(1),
    db.select({ id: users.id, isActive: users.isActive }).from(users).where(eq(users.tenantId, id)),
    db
      .select({ id: services.id, isActive: services.isActive })
      .from(services)
      .where(eq(services.tenantId, id)),
    db
      .select({
        id: planChanges.id,
        fromPlan: planChanges.fromPlan,
        toPlan: planChanges.toPlan,
        changeType: planChanges.changeType,
        reason: planChanges.reason,
        createdAt: planChanges.createdAt,
        adminActorName: platformAdmins.name,
      })
      .from(planChanges)
      .leftJoin(platformAdmins, eq(planChanges.adminActorId, platformAdmins.id))
      .where(eq(planChanges.tenantId, id))
      .orderBy(desc(planChanges.createdAt)),
    db
      .select({
        id: adminAuditLogs.id,
        action: adminAuditLogs.action,
        reason: adminAuditLogs.reason,
        metadata: adminAuditLogs.metadata,
        createdAt: adminAuditLogs.createdAt,
        adminActorName: platformAdmins.name,
        adminActorEmail: platformAdmins.email,
      })
      .from(adminAuditLogs)
      .innerJoin(platformAdmins, eq(adminAuditLogs.adminActorId, platformAdmins.id))
      .where(eq(adminAuditLogs.targetTenantId, id))
      .orderBy(desc(adminAuditLogs.createdAt)),
  ]);

  const effectivePlan = getEffectivePlan(tenantRow);
  const planSpec = PLAN_LIMITS[effectivePlan];
  const ordersCreated = counterRows[0]?.ordersCreated ?? 0;
  const orderQuota = evaluateOrderQuota(ordersCreated, effectivePlan);
  const activeUsersCount = userRows.filter((u) => u.isActive).length;
  const activeServicesCount = serviceRows.filter((s) => s.isActive).length;

  return NextResponse.json({
    tenant: {
      id: tenantRow.id,
      businessName: tenantRow.businessName,
      ownerName: tenantRow.ownerName,
      businessWhatsapp: tenantRow.businessWhatsapp,
      businessWhatsappNormalized: tenantRow.businessWhatsappNormalized,
      city: tenantRow.city,
      address: tenantRow.address,
      operatingHours: tenantRow.operatingHours,
      plan: tenantRow.plan,
      effectivePlan,
      planLabel: planSpec.label,
      status: tenantRow.status,
      pilotFlag: tenantRow.pilotFlag,
      trialEndsAt: tenantRow.trialEndsAt,
      remainingTrialDays: getRemainingTrialDays(tenantRow),
      onboardingCompletedAt: tenantRow.onboardingCompletedAt,
      createdAt: tenantRow.createdAt,
    },
    quotas: {
      period: currentPeriod,
      orders: orderQuota,
      users: {
        active: activeUsersCount,
        limit: planSpec.maxUsers,
      },
      services: {
        active: activeServicesCount,
        limit: planSpec.maxServices,
      },
    },
    modules: modules.map((m) => ({
      module: m.module,
      isActive: m.isActive,
      availability: m.availability,
      canActivateInV0: m.module === "laundry",
    })),
    planChanges: planHistory,
    auditLogs: auditRows,
  });
}
