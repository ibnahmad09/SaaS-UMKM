import { NextResponse } from "next/server";
import { requireTenantAuth } from "@/lib/auth";
import { getTenantPlanEntitlements } from "@/lib/subscription-guard";

export async function GET(req: Request) {
  const auth = await requireTenantAuth(req);
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const ent = await getTenantPlanEntitlements(session.tenantId);

  return NextResponse.json({
    user: {
      id: session.userId,
      name: session.userName,
      loginIdentifier: session.loginIdentifier,
      role: session.role,
      tenantId: session.tenantId,
    },
    tenant: {
      id: ent.tenant.id,
      businessName: ent.tenant.businessName,
      ownerName: ent.tenant.ownerName,
      plan: ent.tenant.plan,
      effectivePlan: ent.effectivePlan,
      planLabel: ent.planSpec.label,
      status: ent.tenant.status,
      trialEndsAt: ent.tenant.trialEndsAt,
      remainingTrialDays: ent.remainingTrialDays,
      trialReminderDay: ent.trialReminderDay,
      pilotFlag: ent.tenant.pilotFlag,
      onboardingCompletedAt: ent.tenant.onboardingCompletedAt,
      csvExportAllowed: ent.planSpec.csvExport,
    },
    quotas: {
      period: ent.period,
      orders: ent.orderQuota,
      users: { active: ent.activeUsersCount, limit: ent.planSpec.maxUsers },
      services: { active: ent.activeServicesCount, limit: ent.planSpec.maxServices },
    },
    onboarding: {
      activeServiceCount: ent.activeServicesCount,
      canCreateOrder: ent.activeServicesCount > 0,
      isCompleted:
        Boolean(ent.tenant.onboardingCompletedAt) && ent.activeServicesCount > 0,
    },
  });
}
