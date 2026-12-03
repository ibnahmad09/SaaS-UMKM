import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { services, tenantModules, tenants, usageCounters, users } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import {
  evaluateOrderQuota,
  getCurrentPeriodUtc,
  getEffectivePlan,
  getRemainingTrialDays,
  PLAN_LIMITS,
} from "@/lib/plans";

const operatingHoursSchema = z.object({
  open: z.string().regex(/^\d{2}:\d{2}$/, "Format jam buka harus HH:MM"),
  close: z.string().regex(/^\d{2}:\d{2}$/, "Format jam tutup harus HH:MM"),
  days: z.array(z.string().min(1)).min(1),
});

const updateProfileSchema = z.object({
  businessName: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().max(300).optional(),
  operatingHours: operatingHoursSchema.optional(),
  qrisStaticText: z.string().trim().max(300).nullable().optional(),
  completeOnboarding: z.boolean().optional(),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req);
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const db = getDb();

  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, session.tenantId))
    .limit(1);

  if (!tenantRow) {
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  const [tenantServices, tenantUsers, modules, counters] = await Promise.all([
    session.scope.findMany(services),
    session.scope.findMany(users),
    session.scope.findMany(tenantModules),
    session.scope.findMany(usageCounters),
  ]);

  const activeServicesCount = tenantServices.filter((s) => s.isActive).length;
  const activeUsersCount = tenantUsers.filter((u) => u.isActive).length;
  const currentPeriod = getCurrentPeriodUtc();
  const currentCounter = counters.find((c) => c.period === currentPeriod);
  const effectivePlan = getEffectivePlan(tenantRow);
  const quota = evaluateOrderQuota(currentCounter?.ordersCreated ?? 0, effectivePlan);
  const planSpec = PLAN_LIMITS[effectivePlan];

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
      qrisStaticText: tenantRow.qrisStaticText,
      plan: tenantRow.plan,
      effectivePlan,
      status: tenantRow.status,
      pilotFlag: tenantRow.pilotFlag,
      trialEndsAt: tenantRow.trialEndsAt,
      remainingTrialDays: getRemainingTrialDays(tenantRow),
      onboardingCompletedAt: tenantRow.onboardingCompletedAt,
      createdAt: tenantRow.createdAt,
    },
    onboarding: {
      activeServicesCount,
      canCreateOrder: activeServicesCount > 0,
      isCompleted: Boolean(tenantRow.onboardingCompletedAt) && activeServicesCount > 0,
    },
    usage: {
      period: currentPeriod,
      orders: quota,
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
    })),
  });
}

export async function PATCH(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const clientTenantErr = rejectClientTenantIdParam(req, body);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "pengaturan profil usaha",
    allowWhenModuleInactive: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data profil tidak valid." },
      { status: 400 }
    );
  }

  const { session } = auth;
  const db = getDb();

  let onboardingCompletedAt: Date | undefined;
  if (parsed.data.completeOnboarding) {
    const tenantServices = await session.scope.findMany(services, eq(services.isActive, true));
    if (tenantServices.length === 0) {
      return NextResponse.json(
        {
          error:
            "Onboarding belum dapat diselesaikan. Tambahkan minimal 1 layanan aktif terlebih dahulu.",
          code: "MIN_ONE_ACTIVE_SERVICE_REQUIRED",
        },
        { status: 400 }
      );
    }
    onboardingCompletedAt = new Date();
  }

  const updatePayload: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  if (parsed.data.businessName !== undefined) updatePayload.businessName = parsed.data.businessName;
  if (parsed.data.city !== undefined) updatePayload.city = parsed.data.city;
  if (parsed.data.address !== undefined) updatePayload.address = parsed.data.address;
  if (parsed.data.operatingHours !== undefined)
    updatePayload.operatingHours = parsed.data.operatingHours;
  if (parsed.data.qrisStaticText !== undefined)
    updatePayload.qrisStaticText = parsed.data.qrisStaticText;
  if (onboardingCompletedAt) updatePayload.onboardingCompletedAt = onboardingCompletedAt;

  const [updated] = await db
    .update(tenants)
    .set(updatePayload)
    .where(eq(tenants.id, session.tenantId))
    .returning();

  return NextResponse.json({
    message: onboardingCompletedAt
      ? "Onboarding selesai! Outlet siap menerima order."
      : "Profil usaha berhasil diperbarui.",
    tenant: updated,
  });
}
