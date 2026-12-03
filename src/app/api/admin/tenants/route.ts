import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { services, tenantModules, tenants, usageCounters } from "@/db/schema";
import { requirePlatformAdminAuth } from "@/lib/auth";
import {
  evaluateOrderQuota,
  getCurrentPeriodUtc,
  getEffectivePlan,
  getRemainingTrialDays,
} from "@/lib/plans";
import { OnboardingError, onboardTenant } from "@/lib/tenant-onboarding";
import { normalizeIndonesianWhatsapp } from "@/lib/whatsapp";

const adminOnboardTenantSchema = z.object({
  businessName: z.string().trim().min(2, "Nama usaha minimal 2 karakter").max(120),
  city: z.string().trim().min(2, "Kota minimal 2 karakter").max(80),
  ownerName: z.string().trim().min(2, "Nama pemilik minimal 2 karakter").max(100),
  businessWhatsapp: z.string().trim().min(9, "Nomor WhatsApp bisnis wajib diisi"),
  ownerPassword: z.string().min(6, "Kata sandi awal owner minimal 6 karakter").max(100),
  address: z.string().trim().max(300).optional(),
  initialAccess: z.enum(["trial_14", "gratis", "pilot"]).default("trial_14"),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Admin v0 — A1: Daftar Tenant (pencarian nama/WA bisnis + filter status/paket/modul)
 */
export async function GET(req: Request) {
  const auth = await requirePlatformAdminAuth(req, {
    allowedPlatformRoles: ["superadmin", "support"],
  });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const statusFilter = url.searchParams.get("status")?.trim() ?? "";
  const planFilter = url.searchParams.get("plan")?.trim() ?? "";
  const moduleFilter = url.searchParams.get("module")?.trim() ?? "";

  const db = getDb();
  const currentPeriod = getCurrentPeriodUtc();

  const [allTenants, allModules, allCounters, allServices] = await Promise.all([
    db.select().from(tenants).orderBy(desc(tenants.createdAt)),
    db.select().from(tenantModules),
    db.select().from(usageCounters).where(eq(usageCounters.period, currentPeriod)),
    db.select({ tenantId: services.tenantId, isActive: services.isActive }).from(services),
  ]);

  const modulesByTenant = new Map<string, Array<{ module: string; isActive: boolean; availability: string }>>();
  for (const mod of allModules) {
    const list = modulesByTenant.get(mod.tenantId) ?? [];
    list.push({ module: mod.module, isActive: mod.isActive, availability: mod.availability });
    modulesByTenant.set(mod.tenantId, list);
  }

  const counterByTenant = new Map<string, number>();
  for (const c of allCounters) {
    counterByTenant.set(c.tenantId, c.ordersCreated);
  }

  const activeServicesByTenant = new Map<string, number>();
  for (const s of allServices) {
    if (s.isActive) {
      activeServicesByTenant.set(s.tenantId, (activeServicesByTenant.get(s.tenantId) ?? 0) + 1);
    }
  }

  const normalizedQ = q ? normalizeIndonesianWhatsapp(q) : "";

  const enriched = allTenants
    .map((t) => {
      const mods = modulesByTenant.get(t.id) ?? [];
      const activeModules = mods.filter((m) => m.isActive).map((m) => m.module);
      const effectivePlan = getEffectivePlan(t);
      const ordersCreated = counterByTenant.get(t.id) ?? 0;
      const quota = evaluateOrderQuota(ordersCreated, effectivePlan);
      const remainingTrialDays = getRemainingTrialDays(t);

      return {
        id: t.id,
        businessName: t.businessName,
        city: t.city,
        ownerName: t.ownerName,
        businessWhatsapp: t.businessWhatsapp,
        businessWhatsappNormalized: t.businessWhatsappNormalized,
        plan: t.plan,
        effectivePlan,
        status: t.status,
        pilotFlag: t.pilotFlag,
        trialEndsAt: t.trialEndsAt,
        remainingTrialDays,
        ordersQuota: quota,
        activeModules,
        modules: mods,
        activeServicesCount: activeServicesByTenant.get(t.id) ?? 0,
        createdAt: t.createdAt,
      };
    })
    .filter((item) => {
      if (q) {
        const matchesName = item.businessName.toLowerCase().includes(q);
        const matchesOwner = item.ownerName.toLowerCase().includes(q);
        const matchesCity = item.city.toLowerCase().includes(q);
        const matchesWa =
          item.businessWhatsapp.toLowerCase().includes(q) ||
          item.businessWhatsappNormalized.includes(q) ||
          (normalizedQ.length >= 4 && item.businessWhatsappNormalized.includes(normalizedQ));
        if (!matchesName && !matchesOwner && !matchesCity && !matchesWa) {
          return false;
        }
      }

      if (statusFilter) {
        if (statusFilter === "pilot") {
          if (!item.pilotFlag) return false;
        } else if (item.status !== statusFilter) {
          return false;
        }
      }

      if (planFilter) {
        if (item.plan !== planFilter && item.effectivePlan !== planFilter) {
          return false;
        }
      }

      if (moduleFilter) {
        if (!item.activeModules.includes(moduleFilter)) {
          return false;
        }
      }

      return true;
    });

  return NextResponse.json({
    period: currentPeriod,
    total: enriched.length,
    tenants: enriched,
  });
}

/**
 * Admin v0 — A3: Onboarding Tenant Baru dari Admin Platform (Superadmin only)
 */
export async function POST(req: Request) {
  const auth = await requirePlatformAdminAuth(req, {
    allowedPlatformRoles: ["superadmin"],
  });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = adminOnboardTenantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Data onboarding tenant tidak valid.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const result = await onboardTenant({
      businessName: parsed.data.businessName,
      city: parsed.data.city,
      ownerName: parsed.data.ownerName,
      businessWhatsapp: parsed.data.businessWhatsapp,
      password: parsed.data.ownerPassword,
      address: parsed.data.address,
      initialAccess: parsed.data.initialAccess,
      adminActorId: auth.admin.adminId,
      reason: parsed.data.reason,
    });

    return NextResponse.json(
      {
        message: "Tenant berhasil di-onboard dan tercatat di audit log.",
        tenant: {
          ...result.tenant,
          effectivePlan: getEffectivePlan(result.tenant),
          remainingTrialDays: getRemainingTrialDays(result.tenant),
        },
        owner: result.owner,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof OnboardingError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          existingTenantName: err.existingTenantName,
        },
        { status: err.status }
      );
    }
    console.error("Admin onboard tenant error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat onboarding tenant." },
      { status: 500 }
    );
  }
}
