import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  planChanges,
  services,
  subscriptions,
  tenantModules,
  tenants,
  usageCounters,
  users,
  type ModuleName,
  type PlanName,
  type TenantRoleName,
} from "@/db/schema";
import {
  evaluateOrderQuota,
  getCurrentPeriodUtc,
  getEffectivePlan,
  getRemainingTrialDays,
  PLAN_LIMITS,
} from "./plans";

export class PlanEnforcementError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "PlanEnforcementError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const MODULE_INACTIVE_MESSAGE =
  "Modul Laundry untuk outlet ini sedang dinonaktifkan oleh Admin Platform. Operasi tulis dijeda sementara, sedangkan data lama tetap dapat dibaca.";

export async function isTenantModuleActive(
  tenantId: string,
  moduleName: ModuleName = "laundry"
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ isActive: tenantModules.isActive })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.module, moduleName)))
    .limit(1);
  return Boolean(rows[0]?.isActive);
}

export async function assertTenantModuleActive(
  tenantId: string,
  moduleName: ModuleName = "laundry"
): Promise<void> {
  const active = await isTenantModuleActive(tenantId, moduleName);
  if (!active) {
    throw new PlanEnforcementError(MODULE_INACTIVE_MESSAGE, 403, "MODULE_INACTIVE", {
      module: moduleName,
    });
  }
}

/**
 * Menyelaraskan status trial tenant secara otomatis tanpa menghapus data apa pun:
 * Jika status = 'trial', bukan peserta pilot, dan trial_ends_at <= now -> turun ke paket Gratis.
 */
export async function syncTenantTrialExpiration(
  tenantId: string,
  now: Date = new Date()
) {
  const db = getDb();
  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenantRow) return null;

  if (
    tenantRow.status === "trial" &&
    !tenantRow.pilotFlag &&
    tenantRow.trialEndsAt &&
    tenantRow.trialEndsAt.getTime() <= now.getTime()
  ) {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(tenants)
        .set({
          plan: "gratis",
          status: "aktif",
          subscriptionStatus: "aktif",
          updatedAt: now,
        })
        .where(eq(tenants.id, tenantId))
        .returning();

      await tx
        .update(subscriptions)
        .set({ status: "kedaluwarsa" })
        .where(
          and(
            eq(subscriptions.tenantId, tenantId),
            eq(subscriptions.tier, "trial"),
            eq(subscriptions.status, "aktif")
          )
        );

      await tx.insert(subscriptions).values({
        tenantId,
        tier: "gratis",
        startsAt: now,
        endsAt: null,
        status: "aktif",
      });

      await tx.insert(planChanges).values({
        tenantId,
        fromPlan: tenantRow.plan,
        toPlan: "gratis",
        changeType: "downgrade",
        adminActorId: null,
        reason: "Trial 14 hari berakhir tanpa pembayaran; turun otomatis ke paket Gratis (data tetap utuh).",
        createdAt: now,
      });

      return updated;
    });
  }

  return tenantRow;
}

export async function getTenantPlanEntitlements(tenantId: string, now: Date = new Date()) {
  const tenantRow = await syncTenantTrialExpiration(tenantId, now);
  if (!tenantRow) {
    throw new PlanEnforcementError("Tenant tidak ditemukan.", 404, "TENANT_NOT_FOUND");
  }

  const db = getDb();
  const period = getCurrentPeriodUtc(now);
  const [counterRows, activeUsers, activeServices] = await Promise.all([
    db
      .select()
      .from(usageCounters)
      .where(and(eq(usageCounters.tenantId, tenantId), eq(usageCounters.period, period)))
      .limit(1),
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true))),
    db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.tenantId, tenantId), eq(services.isActive, true))),
  ]);

  const effectivePlan = getEffectivePlan(tenantRow, now);
  const planSpec = PLAN_LIMITS[effectivePlan];
  const ordersCreated = counterRows[0]?.ordersCreated ?? 0;
  const orderQuota = evaluateOrderQuota(ordersCreated, effectivePlan);
  const remainingTrialDays = getRemainingTrialDays(tenantRow, now);

  // Pengingat trial hari ke-10 (sisa <= 4 hari) dan hari ke-13 (sisa <= 1 hari), juga mencakup US-12 <= 3 hari
  const trialReminderDay: 10 | 13 | null =
    tenantRow.status === "trial" && !tenantRow.pilotFlag
      ? remainingTrialDays <= 1
        ? 13
        : remainingTrialDays <= 4
          ? 10
          : null
      : null;

  return {
    tenant: tenantRow,
    effectivePlan,
    planSpec,
    period,
    remainingTrialDays,
    trialReminderDay,
    orderQuota,
    activeUsersCount: activeUsers.length,
    activeServicesCount: activeServices.length,
  };
}

export async function assertCanCreateOrderWithinQuota(
  tenantId: string,
  now: Date = new Date()
) {
  const ent = await getTenantPlanEntitlements(tenantId, now);
  if (ent.orderQuota.indicator === "kuota_penuh") {
    throw new PlanEnforcementError(
      `Kuota order bulan ini sudah penuh (${ent.orderQuota.label}) untuk paket ${ent.planSpec.label}. Pembuatan order baru dijeda — order yang sudah berjalan tetap dapat diselesaikan dan dibayar. Silakan naik paket untuk melanjutkan.`,
      403,
      "ORDER_QUOTA_EXCEEDED",
      {
        used: ent.orderQuota.used,
        limit: ent.orderQuota.limit,
        effectivePlan: ent.effectivePlan,
      }
    );
  }
  return ent;
}

export async function assertCanAddTenantUser(
  tenantId: string,
  targetRole: TenantRoleName,
  now: Date = new Date()
) {
  const ent = await getTenantPlanEntitlements(tenantId, now);
  if (targetRole === "staf_produksi" && !ent.planSpec.allowsProductionStaffRole) {
    throw new PlanEnforcementError(
      `Peran Staf Produksi tersedia mulai paket Tumbuh (Rp99.000/bln). Paket efektif Anda saat ini adalah ${ent.planSpec.label}.`,
      403,
      "ROLE_REQUIRES_TUMBUH_PLAN"
    );
  }
  if (ent.planSpec.maxUsers !== null && ent.activeUsersCount >= ent.planSpec.maxUsers) {
    throw new PlanEnforcementError(
      `Batas pengguna aktif untuk paket ${ent.planSpec.label} sudah tercapai (${ent.activeUsersCount}/${ent.planSpec.maxUsers}). Naik paket untuk menambah akun staf.`,
      403,
      "USER_LIMIT_EXCEEDED",
      { active: ent.activeUsersCount, limit: ent.planSpec.maxUsers }
    );
  }
  return ent;
}

export async function assertCanAddActiveService(
  tenantId: string,
  additionalCount = 1,
  now: Date = new Date()
) {
  const ent = await getTenantPlanEntitlements(tenantId, now);
  if (
    ent.planSpec.maxServices !== null &&
    ent.activeServicesCount + additionalCount > ent.planSpec.maxServices
  ) {
    throw new PlanEnforcementError(
      `Batas layanan aktif untuk paket ${ent.planSpec.label} adalah maksimal ${ent.planSpec.maxServices} layanan (saat ini ${ent.activeServicesCount}). Naik ke paket Dasar atau lebih tinggi untuk layanan tanpa batas wajar.`,
      403,
      "SERVICE_LIMIT_EXCEEDED",
      { active: ent.activeServicesCount, limit: ent.planSpec.maxServices }
    );
  }
  return ent;
}

export function assertReportDateWithinPlanWindow(
  reportDateIso: string,
  todayIso: string,
  effectivePlan: PlanName
) {
  const limitDays = PLAN_LIMITS[effectivePlan].reportWindowDays;
  if (limitDays === null) return;

  const [ry, rm, rd] = reportDateIso.split("-").map(Number);
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const reportMs = Date.UTC(ry, rm - 1, rd);
  const todayMs = Date.UTC(ty, tm - 1, td);
  const diffDays = Math.floor((todayMs - reportMs) / (1000 * 60 * 60 * 24));

  if (diffDays > limitDays) {
    throw new PlanEnforcementError(
      `Paket ${PLAN_LIMITS[effectivePlan].label} hanya dapat melihat laporan hingga ${limitDays} hari terakhir. Naik paket untuk membuka riwayat laporan lebih panjang.`,
      403,
      "REPORT_WINDOW_EXCEEDED",
      { reportWindowDays: limitDays, requestedDiffDays: diffDays }
    );
  }
}

export function buildTrialReminderWhatsappLink(params: {
  businessName: string;
  ownerName: string;
  businessWhatsappNormalized: string;
  remainingTrialDays: number;
  reminderDay: 10 | 13;
}): { message: string; waMeUrl: string } {
  const message =
    params.reminderDay === 13
      ? `Halo Kak ${params.ownerName} (${params.businessName}), pengingat hari ke-13: masa trial 14 hari Mall Digital UMKM tersisa ${params.remainingTrialDays} hari lagi. Setelah berakhir, akun otomatis turun ke paket Gratis (150 order/bln) tanpa menghapus data. Untuk lanjut Dasar Rp49.000 / Tumbuh Rp99.000 / Pro Rp199.000 via transfer/QRIS statis manual, silakan balas pesan ini.`
      : `Halo Kak ${params.ownerName} (${params.businessName}), pengingat hari ke-10: masa trial 14 hari Mall Digital UMKM tersisa ${params.remainingTrialDays} hari. Data Anda tetap aman bila turun ke paket Gratis, atau lanjutkan ke Dasar Rp49.000 / Tumbuh Rp99.000 / Pro Rp199.000 via pembayaran manual. Balas pesan ini jika butuh bantuan.`;

  return {
    message,
    waMeUrl: `https://wa.me/${params.businessWhatsappNormalized}?text=${encodeURIComponent(
      message
    )}`,
  };
}
