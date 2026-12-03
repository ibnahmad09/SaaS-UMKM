import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { roles, tenants, users } from "@/db/schema";
import {
  createTenantSessionRecord,
  rejectClientTenantIdParam,
  setSessionCookie,
  TENANT_SESSION_COOKIE,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { syncTenantTrialExpiration } from "@/lib/subscription-guard";
import { normalizeLoginIdentifier } from "@/lib/whatsapp";

const loginSchema = z.object({
  identifier: z.string().trim().min(3, "Nomor WhatsApp atau email wajib diisi"),
  password: z.string().min(1, "Kata sandi wajib diisi"),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan JSON tidak valid." }, { status: 400 });
  }

  const clientTenantErr = rejectClientTenantIdParam(req, body);
  if (clientTenantErr) return clientTenantErr;

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data login tidak valid." },
      { status: 400 }
    );
  }

  const normalizedIdentifier = normalizeLoginIdentifier(parsed.data.identifier);
  const db = getDb();

  const rows = await db
    .select({
      userId: users.id,
      tenantId: users.tenantId,
      name: users.name,
      loginIdentifier: users.loginIdentifier,
      passwordHash: users.passwordHash,
      isActive: users.isActive,
      roleName: roles.name,
      tenantBusinessName: tenants.businessName,
      tenantStatus: tenants.status,
      tenantSuspendedReason: tenants.suspendedReason,
      tenantPlan: tenants.plan,
      tenantTrialEndsAt: tenants.trialEndsAt,
      tenantPilotFlag: tenants.pilotFlag,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .innerJoin(tenants, eq(users.tenantId, tenants.id))
    .where(eq(users.loginIdentifier, normalizedIdentifier))
    .limit(1);

  const account = rows[0];
  if (!account || !verifyPassword(parsed.data.password, account.passwordHash)) {
    return NextResponse.json(
      { error: "Nomor WhatsApp/email atau kata sandi salah." },
      { status: 401 }
    );
  }

  if (account.roleName === "admin_platform") {
    return NextResponse.json(
      { error: "Akun admin platform harus login melalui halaman Admin Platform." },
      { status: 403 }
    );
  }

  if (!account.isActive) {
    return NextResponse.json(
      { error: "Akun pengguna ini sedang dinonaktifkan oleh pemilik usaha." },
      { status: 403 }
    );
  }

  if (account.tenantStatus === "suspend") {
    const reasonSuffix = account.tenantSuspendedReason
      ? ` Alasan: ${account.tenantSuspendedReason}.`
      : "";
    return NextResponse.json(
      {
        error: `Akun usaha ini sedang ditangguhkan (suspend).${reasonSuffix} Hubungi tim dukungan platform.`,
        code: "TENANT_SUSPENDED",
      },
      { status: 403 }
    );
  }

  // Otomatis turunkan trial yang sudah berakhir ke paket Gratis tanpa menghapus data (US-12)
  const syncedTenant = await syncTenantTrialExpiration(account.tenantId);

  const session = await createTenantSessionRecord({
    userId: account.userId,
    tenantId: account.tenantId,
  });

  const res = NextResponse.json({
    message: "Login berhasil.",
    user: {
      id: account.userId,
      name: account.name,
      loginIdentifier: account.loginIdentifier,
      role: account.roleName,
      tenantId: account.tenantId,
    },
    tenant: {
      id: account.tenantId,
      businessName: account.tenantBusinessName,
      status: syncedTenant?.status ?? account.tenantStatus,
      plan: syncedTenant?.plan ?? account.tenantPlan,
      trialEndsAt: syncedTenant?.trialEndsAt ?? account.tenantTrialEndsAt,
      pilotFlag: syncedTenant?.pilotFlag ?? account.tenantPilotFlag,
    },
    sessionToken: session.token,
  });

  setSessionCookie(res, TENANT_SESSION_COOKIE, session.token, session.expiresAt);
  return res;
}
