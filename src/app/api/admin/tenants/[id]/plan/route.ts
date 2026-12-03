import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { adminAuditLogs, planChanges, subscriptions, tenants, type PlanName } from "@/db/schema";
import { requirePlatformAdminAuth } from "@/lib/auth";
import { getEffectivePlan, getRemainingTrialDays } from "@/lib/plans";

const uuidSchema = z.string().uuid();

const PLAN_RANK: Record<PlanName, number> = {
  gratis: 0,
  dasar: 1,
  tumbuh: 2,
  pro: 3,
};

const planActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("change_plan"),
    plan: z.enum(["gratis", "dasar", "tumbuh", "pro"]),
    reason: z.string().trim().min(3, "Alasan perubahan paket wajib diisi (minimal 3 karakter).").max(300),
  }),
  z.object({
    action: z.literal("extend_trial"),
    days: z.number().int().min(1, "Minimal 1 hari").max(90, "Maksimal 90 hari"),
    reason: z.string().trim().min(3, "Alasan perpanjangan trial wajib diisi (minimal 3 karakter).").max(300),
  }),
  z.object({
    action: z.literal("grant_pilot"),
    reason: z.string().trim().min(3, "Alasan pemberian akses pilot wajib diisi.").max(300),
  }),
  z.object({
    action: z.literal("revoke_pilot"),
    fallbackPlan: z.enum(["gratis", "dasar", "tumbuh", "pro"]).optional(),
    reason: z.string().trim().min(3, "Alasan pencabutan akses pilot wajib diisi.").max(300),
  }),
]);

/**
 * Admin Platform v0 — A4: Kelola Paket, Perpanjang Trial, & Beri/Cabut Akses Pilot
 * (US-A3 & US-A4 — Superadmin only; seluruh perubahan masuk plan_changes dan admin_audit_logs)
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

  const parsed = planActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Permintaan pengelolaan paket tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
  if (!tenantRow) {
    return NextResponse.json({ error: "Tenant tidak ditemukan." }, { status: 404 });
  }

  const now = new Date();
  const input = parsed.data;

  const updated = await db.transaction(async (tx) => {
    if (input.action === "change_plan") {
      const fromPlan = tenantRow.plan;
      const toPlan = input.plan;
      const changeType = PLAN_RANK[toPlan] >= PLAN_RANK[fromPlan] ? "upgrade" : "downgrade";

      const [nextTenant] = await tx
        .update(tenants)
        .set({
          plan: toPlan,
          status: tenantRow.status === "suspend" ? "suspend" : "aktif",
          subscriptionStatus: tenantRow.status === "suspend" ? "suspend" : "aktif",
          trialEndsAt: null,
          updatedAt: now,
        })
        .where(eq(tenants.id, id))
        .returning();

      await tx
        .update(subscriptions)
        .set({ status: "dibatalkan" })
        .where(and(eq(subscriptions.tenantId, id), eq(subscriptions.status, "aktif")));

      await tx.insert(subscriptions).values({
        tenantId: id,
        tier: toPlan,
        startsAt: now,
        endsAt: toPlan === "gratis" ? null : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        status: "aktif",
      });

      await tx.insert(planChanges).values({
        tenantId: id,
        fromPlan,
        toPlan,
        changeType,
        adminActorId: auth.admin.adminId,
        reason: input.reason,
        createdAt: now,
      });

      await tx.insert(adminAuditLogs).values({
        adminActorId: auth.admin.adminId,
        action: `plan_${changeType}`,
        targetTenantId: id,
        reason: input.reason,
        metadata: { fromPlan, toPlan },
        createdAt: now,
      });

      return nextTenant;
    }

    if (input.action === "extend_trial") {
      const baseTime =
        tenantRow.trialEndsAt && tenantRow.trialEndsAt.getTime() > now.getTime()
          ? tenantRow.trialEndsAt.getTime()
          : now.getTime();
      const nextTrialEndsAt = new Date(baseTime + input.days * 24 * 60 * 60 * 1000);

      const [nextTenant] = await tx
        .update(tenants)
        .set({
          plan: "tumbuh",
          status: tenantRow.status === "suspend" ? "suspend" : "trial",
          subscriptionStatus: tenantRow.status === "suspend" ? "suspend" : "trial",
          trialEndsAt: nextTrialEndsAt,
          updatedAt: now,
        })
        .where(eq(tenants.id, id))
        .returning();

      await tx.insert(planChanges).values({
        tenantId: id,
        fromPlan: tenantRow.plan,
        toPlan: "tumbuh",
        changeType: "trial_diperpanjang",
        adminActorId: auth.admin.adminId,
        reason: `Perpanjang trial +${input.days} hari: ${input.reason}`,
        createdAt: now,
      });

      await tx.insert(adminAuditLogs).values({
        adminActorId: auth.admin.adminId,
        action: "trial_extended",
        targetTenantId: id,
        reason: input.reason,
        metadata: {
          addedDays: input.days,
          previousTrialEndsAt: tenantRow.trialEndsAt?.toISOString() ?? null,
          nextTrialEndsAt: nextTrialEndsAt.toISOString(),
        },
        createdAt: now,
      });

      return nextTenant;
    }

    if (input.action === "grant_pilot") {
      const [nextTenant] = await tx
        .update(tenants)
        .set({
          pilotFlag: true,
          updatedAt: now,
        })
        .where(eq(tenants.id, id))
        .returning();

      await tx.insert(planChanges).values({
        tenantId: id,
        fromPlan: tenantRow.plan,
        toPlan: "tumbuh",
        changeType: "pilot_diberi",
        adminActorId: auth.admin.adminId,
        reason: input.reason,
        createdAt: now,
      });

      await tx.insert(adminAuditLogs).values({
        adminActorId: auth.admin.adminId,
        action: "pilot_granted",
        targetTenantId: id,
        reason: input.reason,
        metadata: { publicPlanPreserved: tenantRow.plan },
        createdAt: now,
      });

      return nextTenant;
    }

    // revoke_pilot
    const fallbackPlan = input.fallbackPlan ?? tenantRow.plan ?? "gratis";
    const [nextTenant] = await tx
      .update(tenants)
      .set({
        pilotFlag: false,
        plan: fallbackPlan,
        updatedAt: now,
      })
      .where(eq(tenants.id, id))
      .returning();

    await tx.insert(planChanges).values({
      tenantId: id,
      fromPlan: "tumbuh",
      toPlan: fallbackPlan,
      changeType: "pilot_dicabut",
      adminActorId: auth.admin.adminId,
      reason: input.reason,
      createdAt: now,
    });

    await tx.insert(adminAuditLogs).values({
      adminActorId: auth.admin.adminId,
      action: "pilot_revoked",
      targetTenantId: id,
      reason: input.reason,
      metadata: { fallbackPlan },
      createdAt: now,
    });

    return nextTenant;
  });

  return NextResponse.json({
    message: "Perubahan paket/trial/pilot berhasil disimpan dan tercatat di audit log.",
    tenant: {
      ...updated,
      effectivePlan: getEffectivePlan(updated, now),
      remainingTrialDays: getRemainingTrialDays(updated, now),
    },
  });
}
