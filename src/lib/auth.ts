import { and, eq, gt, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import {
  adminAuditLogs,
  authSessions,
  platformAdmins,
  roles,
  tenants,
  users,
  type PlatformRoleName,
  type TenantRoleName,
  type TenantStatus,
  type PlanName,
} from "@/db/schema";
import { generateOpaqueToken, hashToken } from "./password";
import { isTenantModuleActive, MODULE_INACTIVE_MESSAGE } from "./subscription-guard";
import { createTenantScope, type TenantScope } from "./tenant-scope";

export const TENANT_SESSION_COOKIE = "laundry_tenant_session";
export const ADMIN_SESSION_COOKIE = "laundry_admin_session";

const DEFAULT_SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS ?? 168);

export interface TenantSession {
  sessionId: string;
  sessionType: "tenant";
  userId: string;
  tenantId: string;
  role: TenantRoleName;
  userName: string;
  loginIdentifier: string;
  tenant: {
    id: string;
    businessName: string;
    ownerName: string;
    plan: PlanName;
    status: TenantStatus;
    trialEndsAt: Date | null;
    pilotFlag: boolean;
    onboardingCompletedAt: Date | null;
  };
  scope: TenantScope;
}

export interface PlatformAdminSession {
  sessionId: string;
  sessionType: "platform_admin";
  adminId: string;
  name: string;
  email: string;
  platformRole: PlatformRoleName;
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export function extractTokenFromRequest(
  req: Request,
  cookieName: string
): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return parseCookieHeader(req.headers.get("cookie"), cookieName);
}

export async function createTenantSessionRecord(params: {
  userId: string;
  tenantId: string;
  ttlHours?: number;
}): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  const token = generateOpaqueToken(32);
  const tokenHash = hashToken(token);
  const ttlHours = params.ttlHours ?? DEFAULT_SESSION_TTL_HOURS;
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(authSessions).values({
    tokenHash,
    sessionType: "tenant",
    userId: params.userId,
    tenantId: params.tenantId,
    platformAdminId: null,
    expiresAt,
  });

  return { token, expiresAt };
}

export async function createPlatformAdminSessionRecord(params: {
  adminId: string;
  ttlHours?: number;
}): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  const token = generateOpaqueToken(32);
  const tokenHash = hashToken(token);
  const ttlHours = params.ttlHours ?? DEFAULT_SESSION_TTL_HOURS;
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(authSessions).values({
    tokenHash,
    sessionType: "platform_admin",
    userId: null,
    tenantId: null,
    platformAdminId: params.adminId,
    expiresAt,
  });

  return { token, expiresAt };
}

export async function revokeSessionByToken(token: string | null): Promise<void> {
  if (!token) return;
  const db = getDb();
  const tokenHash = hashToken(token);
  await db
    .update(authSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt)));
}

export async function resolveTenantSessionByToken(
  token: string | null
): Promise<TenantSession | null> {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: authSessions.id,
      userId: users.id,
      tenantId: users.tenantId,
      userName: users.name,
      loginIdentifier: users.loginIdentifier,
      userActive: users.isActive,
      roleName: roles.name,
      tenantBusinessName: tenants.businessName,
      tenantOwnerName: tenants.ownerName,
      tenantPlan: tenants.plan,
      tenantStatus: tenants.status,
      tenantTrialEndsAt: tenants.trialEndsAt,
      tenantPilotFlag: tenants.pilotFlag,
      tenantOnboardingCompletedAt: tenants.onboardingCompletedAt,
    })
    .from(authSessions)
    .innerJoin(
      users,
      and(eq(authSessions.userId, users.id), eq(authSessions.tenantId, users.tenantId))
    )
    .innerJoin(roles, eq(users.roleId, roles.id))
    .innerJoin(tenants, eq(users.tenantId, tenants.id))
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        eq(authSessions.sessionType, "tenant"),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row || !row.userActive) return null;
  if (row.roleName === "admin_platform") return null;

  const tenantRole = row.roleName as TenantRoleName;
  const scope = createTenantScope({ tenantId: row.tenantId, userId: row.userId }, db);

  return {
    sessionId: row.sessionId,
    sessionType: "tenant",
    userId: row.userId,
    tenantId: row.tenantId,
    role: tenantRole,
    userName: row.userName,
    loginIdentifier: row.loginIdentifier,
    tenant: {
      id: row.tenantId,
      businessName: row.tenantBusinessName,
      ownerName: row.tenantOwnerName,
      plan: row.tenantPlan,
      status: row.tenantStatus,
      trialEndsAt: row.tenantTrialEndsAt,
      pilotFlag: row.tenantPilotFlag,
      onboardingCompletedAt: row.tenantOnboardingCompletedAt,
    },
    scope,
  };
}

export async function resolvePlatformAdminSessionByToken(
  token: string | null
): Promise<PlatformAdminSession | null> {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: authSessions.id,
      adminId: platformAdmins.id,
      name: platformAdmins.name,
      email: platformAdmins.email,
      platformRole: platformAdmins.platformRole,
      isActive: platformAdmins.isActive,
      roleName: roles.name,
    })
    .from(authSessions)
    .innerJoin(platformAdmins, eq(authSessions.platformAdminId, platformAdmins.id))
    .innerJoin(roles, eq(platformAdmins.roleId, roles.id))
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        eq(authSessions.sessionType, "platform_admin"),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive || row.roleName !== "admin_platform") {
    return null;
  }

  return {
    sessionId: row.sessionId,
    sessionType: "platform_admin",
    adminId: row.adminId,
    name: row.name,
    email: row.email,
    platformRole: row.platformRole,
  };
}

export async function getServerTenantSession(): Promise<TenantSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TENANT_SESSION_COOKIE)?.value ?? null;
  return resolveTenantSessionByToken(token);
}

export async function getServerPlatformAdminSession(): Promise<PlatformAdminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  return resolvePlatformAdminSessionByToken(token);
}

export async function recordAdminAuditLog(params: {
  adminActorId: string;
  action: string;
  targetTenantId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const db = getDb();
  await db.insert(adminAuditLogs).values({
    adminActorId: params.adminActorId,
    action: params.action,
    targetTenantId: params.targetTenantId ?? null,
    reason: params.reason ?? null,
    metadata: params.metadata ?? {},
  });
}

/**
 * Menolak secara eksplisit apabila klien mencoba menyisipkan tenant_id lewat query string atau body JSON.
 */
export function rejectClientTenantIdParam(
  req: Request,
  body?: unknown
): NextResponse | null {
  const url = new URL(req.url);
  if (url.searchParams.has("tenant_id") || url.searchParams.has("tenantId")) {
    return NextResponse.json(
      {
        error:
          "Parameter tenant_id dari klien ditolak. Identitas tenant selalu diambil dari sesi login.",
        code: "CLIENT_TENANT_ID_FORBIDDEN",
      },
      { status: 400 }
    );
  }

  if (body && typeof body === "object" && !Array.isArray(body)) {
    const obj = body as Record<string, unknown>;
    if ("tenant_id" in obj || "tenantId" in obj) {
      return NextResponse.json(
        {
          error:
            "Kolom tenant_id pada payload ditolak. Identitas tenant selalu diambil dari sesi login.",
          code: "CLIENT_TENANT_ID_FORBIDDEN",
        },
        { status: 400 }
      );
    }
  }

  return null;
}

export type TenantAuthResult =
  | { ok: true; session: TenantSession }
  | { ok: false; response: NextResponse };

const WRITE_HTTP_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export async function requireTenantAuth(
  req: Request,
  options?: {
    allowedRoles?: TenantRoleName[];
    resourceLabel?: string;
    allowWhenModuleInactive?: boolean;
  }
): Promise<TenantAuthResult> {
  const tenantToken = extractTokenFromRequest(req, TENANT_SESSION_COOKIE);
  const session = await resolveTenantSessionByToken(tenantToken);

  if (!session) {
    // Periksa apakah yang mengakses adalah akun admin_platform (dilarang mengakses endpoint operasional tenant)
    const adminToken = extractTokenFromRequest(req, ADMIN_SESSION_COOKIE);
    const adminSession = await resolvePlatformAdminSessionByToken(adminToken);
    if (adminSession) {
      const url = new URL(req.url);
      await recordAdminAuditLog({
        adminActorId: adminSession.adminId,
        action: "blocked_tenant_operational_access",
        reason: `Akses ditolak ke endpoint operasional ${req.method} ${url.pathname}`,
        metadata: { method: req.method, path: url.pathname },
      });
      return {
        ok: false,
        response: NextResponse.json(
          {
            error:
              "Akun admin platform tidak diperbolehkan mengakses atau mengubah data operasional tenant.",
            code: "ADMIN_OPERATIONAL_ACCESS_FORBIDDEN",
          },
          { status: 403 }
        ),
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi login tidak ditemukan atau sudah kedaluwarsa. Silakan login kembali." },
        { status: 401 }
      ),
    };
  }

  if (session.tenant.status === "suspend") {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Akun usaha sedang ditangguhkan (suspend). Hubungi tim dukungan untuk informasi lanjut.",
          code: "TENANT_SUSPENDED",
        },
        { status: 403 }
      ),
    };
  }

  if (options?.allowedRoles && !options.allowedRoles.includes(session.role)) {
    const label = options.resourceLabel ?? "halaman atau data ini";
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Peran '${session.role}' tidak memiliki izin untuk mengakses ${label}.`,
          code: "FORBIDDEN_ROLE",
        },
        { status: 403 }
      ),
    };
  }

  // US-A5: Guard modul terpusat — setiap operasi tulis operasional otomatis ditolak bila modul Laundry nonaktif
  // (endpoint baca GET tetap berjalan; endpoint non-operasional seperti billing/profil/sync mengatur pengecualian eksplisit)
  if (!options?.allowWhenModuleInactive && WRITE_HTTP_METHODS.has(req.method.toUpperCase())) {
    const laundryActive = await isTenantModuleActive(session.tenantId, "laundry");
    if (!laundryActive) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: MODULE_INACTIVE_MESSAGE,
            code: "MODULE_INACTIVE",
          },
          { status: 403 }
        ),
      };
    }
  }

  return { ok: true, session };
}

export type PlatformAdminAuthResult =
  | { ok: true; admin: PlatformAdminSession }
  | { ok: false; response: NextResponse };

export async function requirePlatformAdminAuth(
  req: Request,
  options?: { allowedPlatformRoles?: PlatformRoleName[] }
): Promise<PlatformAdminAuthResult> {
  const adminToken = extractTokenFromRequest(req, ADMIN_SESSION_COOKIE);
  const admin = await resolvePlatformAdminSessionByToken(adminToken);

  if (!admin) {
    // Jika pengguna tenant mencoba masuk ke permukaan admin -> 403 Forbidden (Checklist A2)
    const tenantToken = extractTokenFromRequest(req, TENANT_SESSION_COOKIE);
    const tenantSession = await resolveTenantSessionByToken(tenantToken);
    if (tenantSession) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: "Akun tenant tidak diperbolehkan mengakses permukaan Admin Platform.",
            code: "TENANT_ADMIN_ACCESS_FORBIDDEN",
          },
          { status: 403 }
        ),
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi Admin Platform tidak ditemukan atau kedaluwarsa. Silakan login kembali." },
        { status: 401 }
      ),
    };
  }

  if (
    options?.allowedPlatformRoles &&
    !options.allowedPlatformRoles.includes(admin.platformRole)
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Peran admin '${admin.platformRole}' tidak memiliki kewenangan untuk aksi ini.`,
          code: "FORBIDDEN_ADMIN_ROLE",
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, admin };
}

export function setSessionCookie(
  res: NextResponse,
  cookieName: string,
  token: string,
  expiresAt: Date
): void {
  res.cookies.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse, cookieName: string): void {
  res.cookies.set(cookieName, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
