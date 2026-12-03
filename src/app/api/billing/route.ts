import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { invoices, planChanges, subscriptions } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { PLAN_LIMITS } from "@/lib/plans";
import {
  buildTrialReminderWhatsappLink,
  getTenantPlanEntitlements,
} from "@/lib/subscription-guard";

const PLATFORM_BILLING_WA = process.env.PLATFORM_SUPPORT_WHATSAPP ?? "6281100001234";

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "langganan dan tagihan",
  });
  if (!auth.ok) return auth.response;

  const ent = await getTenantPlanEntitlements(auth.session.tenantId);
  const db = getDb();

  const [subRows, invoiceRows, historyRows] = await Promise.all([
    db
      .select()
      .from(subscriptions)
      .where(auth.session.scope.whereTenant(subscriptions))
      .orderBy(desc(subscriptions.createdAt)),
    db
      .select()
      .from(invoices)
      .where(auth.session.scope.whereTenant(invoices))
      .orderBy(desc(invoices.createdAt)),
    db
      .select()
      .from(planChanges)
      .where(auth.session.scope.whereTenant(planChanges))
      .orderBy(desc(planChanges.createdAt)),
  ]);

  const trialReminder = ent.trialReminderDay
    ? buildTrialReminderWhatsappLink({
        businessName: ent.tenant.businessName,
        ownerName: ent.tenant.ownerName,
        businessWhatsappNormalized: PLATFORM_BILLING_WA,
        remainingTrialDays: ent.remainingTrialDays,
        reminderDay: ent.trialReminderDay,
      })
    : null;

  return NextResponse.json({
    plan: {
      currentPlan: ent.tenant.plan,
      effectivePlan: ent.effectivePlan,
      planLabel: ent.planSpec.label,
      status: ent.tenant.status,
      pilotFlag: ent.tenant.pilotFlag,
      trialEndsAt: ent.tenant.trialEndsAt,
      remainingTrialDays: ent.remainingTrialDays,
      trialReminderDay: ent.trialReminderDay,
      trialReminder,
    },
    quotas: {
      period: ent.period,
      orders: ent.orderQuota,
      users: { active: ent.activeUsersCount, limit: ent.planSpec.maxUsers },
      services: { active: ent.activeServicesCount, limit: ent.planSpec.maxServices },
      reportWindowDays: ent.planSpec.reportWindowDays,
      csvExport: ent.planSpec.csvExport,
    },
    catalog: Object.values(PLAN_LIMITS),
    subscriptions: subRows,
    invoices: invoiceRows,
    planChanges: historyRows,
    manualPaymentInstructions: {
      bankTransfer: "BCA 1234567890 a.n. Mall Digital UMKM (konfirmasi manual oleh tim admin)",
      qrisStatis: "QRIS Statis Mall Digital UMKM (kirim bukti bayar via WhatsApp satu-ketuk)",
      platformSupportWhatsapp: PLATFORM_BILLING_WA,
      note: "Pada MVP tidak ada payment gateway atau penagihan otomatis. Aktivasi paket dilakukan setelah konfirmasi admin tercatat di audit log.",
    },
  });
}
