import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { services } from "@/db/schema";
import { requireTenantAuth } from "@/lib/auth";
import { getEffectivePlan, getRemainingTrialDays } from "@/lib/plans";

export async function GET(req: Request) {
  const auth = await requireTenantAuth(req);
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const activeServices = await session.scope.findMany(
    services,
    and(eq(services.isActive, true))
  );

  const effectivePlan = getEffectivePlan(session.tenant);
  const remainingTrialDays = getRemainingTrialDays(session.tenant);

  return NextResponse.json({
    user: {
      id: session.userId,
      name: session.userName,
      loginIdentifier: session.loginIdentifier,
      role: session.role,
      tenantId: session.tenantId,
    },
    tenant: {
      ...session.tenant,
      effectivePlan,
      remainingTrialDays,
    },
    onboarding: {
      activeServiceCount: activeServices.length,
      canCreateOrder: activeServices.length > 0,
      isCompleted:
        Boolean(session.tenant.onboardingCompletedAt) && activeServices.length > 0,
    },
  });
}
