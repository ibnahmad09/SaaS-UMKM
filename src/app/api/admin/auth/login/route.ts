import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { platformAdmins } from "@/db/schema";
import {
  ADMIN_SESSION_COOKIE,
  createPlatformAdminSessionRecord,
  recordAdminAuditLog,
  setSessionCookie,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/password";

const adminLoginSchema = z.object({
  email: z.string().trim().email("Format email admin tidak valid"),
  password: z.string().min(1, "Kata sandi wajib diisi"),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = adminLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data login admin tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const normalizedEmail = parsed.data.email.toLowerCase();

  const [admin] = await db
    .select()
    .from(platformAdmins)
    .where(eq(platformAdmins.email, normalizedEmail))
    .limit(1);

  if (!admin || !verifyPassword(parsed.data.password, admin.passwordHash)) {
    return NextResponse.json(
      { error: "Email atau kata sandi Admin Platform salah." },
      { status: 401 }
    );
  }

  if (!admin.isActive) {
    return NextResponse.json(
      { error: "Akun Admin Platform ini tidak aktif." },
      { status: 403 }
    );
  }

  const session = await createPlatformAdminSessionRecord({ adminId: admin.id });

  await recordAdminAuditLog({
    adminActorId: admin.id,
    action: "admin_login",
    reason: "Login Admin Platform",
    metadata: { platformRole: admin.platformRole },
  });

  const res = NextResponse.json({
    message: "Login Admin Platform berhasil.",
    admin: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      platformRole: admin.platformRole,
    },
    sessionToken: session.token,
  });

  setSessionCookie(res, ADMIN_SESSION_COOKIE, session.token, session.expiresAt);
  return res;
}
