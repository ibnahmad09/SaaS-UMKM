import type { PlanName, TenantStatus } from "@/db/schema";

export interface PlanLimitDefinition {
  code: PlanName;
  label: string;
  priceIdr: number;
  maxOutlets: number;
  maxUsers: number | null; // null = tanpa batas wajar
  maxOrdersPerMonth: number | null; // null = tanpa batas wajar
  maxServices: number | null; // null = tanpa batas wajar
  reportWindowDays: number | null; // null = tanpa batas
  csvExport: boolean;
  allowsProductionStaffRole: boolean;
  customWhatsappTemplate: boolean;
}

// Angka terkunci dari Addendum PRD v1.1 Bagian 2 (Freemium Opsi A)
export const PLAN_LIMITS: Record<PlanName, PlanLimitDefinition> = {
  gratis: {
    code: "gratis",
    label: "Gratis",
    priceIdr: 0,
    maxOutlets: 1,
    maxUsers: 2,
    maxOrdersPerMonth: 150,
    maxServices: 10,
    reportWindowDays: 7,
    csvExport: false,
    allowsProductionStaffRole: false,
    customWhatsappTemplate: false,
  },
  dasar: {
    code: "dasar",
    label: "Dasar",
    priceIdr: 49_000,
    maxOutlets: 1,
    maxUsers: 3,
    maxOrdersPerMonth: 600,
    maxServices: null,
    reportWindowDays: 90,
    csvExport: true,
    allowsProductionStaffRole: false,
    customWhatsappTemplate: false,
  },
  tumbuh: {
    code: "tumbuh",
    label: "Tumbuh",
    priceIdr: 99_000,
    maxOutlets: 1,
    maxUsers: 10,
    maxOrdersPerMonth: 2000,
    maxServices: null,
    reportWindowDays: null,
    csvExport: true,
    allowsProductionStaffRole: true,
    customWhatsappTemplate: true,
  },
  pro: {
    code: "pro",
    label: "Pro",
    priceIdr: 199_000,
    maxOutlets: 3,
    maxUsers: null,
    maxOrdersPerMonth: null,
    maxServices: null,
    reportWindowDays: null,
    csvExport: true,
    allowsProductionStaffRole: true,
    customWhatsappTemplate: true,
  },
};

export const TRIAL_DURATION_DAYS = 14;

export function getCurrentPeriodUtc(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getRemainingTrialDays(
  tenant: { status: TenantStatus; trialEndsAt: Date | null },
  now: Date = new Date()
): number {
  if (tenant.status !== "trial" || !tenant.trialEndsAt) {
    return 0;
  }
  const diffMs = tenant.trialEndsAt.getTime() - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function getEffectivePlan(
  tenant: { plan: PlanName; status: TenantStatus; trialEndsAt: Date | null; pilotFlag: boolean },
  now: Date = new Date()
): PlanName {
  if (tenant.pilotFlag) {
    return tenant.plan === "pro" ? "pro" : "tumbuh";
  }
  if (tenant.status === "trial") {
    if (tenant.trialEndsAt && tenant.trialEndsAt.getTime() > now.getTime()) {
      return "tumbuh";
    }
    return "gratis";
  }
  return tenant.plan;
}

export type QuotaIndicator = "normal" | "peringatan_80" | "kuota_penuh";

export function evaluateOrderQuota(
  ordersCreated: number,
  effectivePlan: PlanName
): {
  used: number;
  limit: number | null;
  percentage: number;
  indicator: QuotaIndicator;
  label: string;
} {
  const limit = PLAN_LIMITS[effectivePlan].maxOrdersPerMonth;
  if (limit === null) {
    return {
      used: ordersCreated,
      limit: null,
      percentage: 0,
      indicator: "normal",
      label: `${ordersCreated} / Tanpa batas wajar`,
    };
  }

  const percentage = Math.round((ordersCreated / limit) * 100);
  let indicator: QuotaIndicator = "normal";
  if (ordersCreated >= limit) {
    indicator = "kuota_penuh";
  } else if (ordersCreated >= Math.ceil(limit * 0.8)) {
    indicator = "peringatan_80";
  }

  return {
    used: ordersCreated,
    limit,
    percentage,
    indicator,
    label: `${ordersCreated}/${limit}`,
  };
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}
