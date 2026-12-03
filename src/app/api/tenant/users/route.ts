import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { roles, users } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { assertCanAddTenantUser, PlanEnforcementError } from "@/lib/subscription-guard";
import { normalizeLoginIdentifier } from "@/lib/whatsapp";

const createStaffSchema = z.object({
  name: z.string().trim().min(2, "Nama staf minimal 2 karakter").max(100),
  identifier: z.string().trim().min(4, "Nomor WhatsApp atau email wajib diisi"),
  password: z.string().min(6, "Kata sandi minimal 6 karakter").max(100),
  role: z.enum(["kasir", "staf_produksi"], {
    errorMap: () => ({ message: "Peran staf harus 'kasir' atau 'staf_produksi'." }),
  }),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "daftar akun pengguna",
  });
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const db = getDb();

  const staffRows = await db
    .select({
      id: users.id,
      tenantId: users.tenantId,
      name: users.name,
      loginIdentifier: users.loginIdentifier,
      whatsapp: users.whatsapp,
      email: users.email,
      isActive: users.isActive,
      role: roles.name,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(session.scope.whereTenant(users));

  return NextResponse.json({ users: staffRows });
}

export async function POST(req: Request) {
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
    resourceLabel: "penambahan akun staf",
    allowWhenModuleInactive: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data staf tidak valid." },
      { status: 400 }
    );
  }

  // Penegakan batas jumlah pengguna & peran staf_produksi sesuai paket (Addendum Bagian 2)
  try {
    await assertCanAddTenantUser(auth.session.tenantId, parsed.data.role);
  } catch (err) {
    if (err instanceof PlanEnforcementError) {
      return NextResponse.json(
        { error: err.message, code: err.code, details: err.details },
        { status: err.status }
      );
    }
    throw err;
  }

  const db = getDb();
  const normalizedIdentifier = normalizeLoginIdentifier(parsed.data.identifier);

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.loginIdentifier, normalizedIdentifier))
    .limit(1);

  if (existing[0]) {
    return NextResponse.json(
      { error: "Nomor WhatsApp atau email tersebut sudah terdaftar di sistem." },
      { status: 409 }
    );
  }

  const [roleRow] = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.name, parsed.data.role))
    .limit(1);

  if (!roleRow) {
    return NextResponse.json({ error: "Peran tidak ditemukan." }, { status: 500 });
  }

  const isEmail = parsed.data.identifier.includes("@");
  const created = await auth.session.scope.insert(users, {
    name: parsed.data.name,
    loginIdentifier: normalizedIdentifier,
    email: isEmail ? normalizedIdentifier : null,
    whatsapp: isEmail ? null : normalizedIdentifier,
    passwordHash: hashPassword(parsed.data.password),
    roleId: roleRow.id,
    isActive: true,
  });

  return NextResponse.json(
    {
      message: `Akun ${parsed.data.role === "kasir" ? "Kasir" : "Staf Produksi"} berhasil dibuat.`,
      user: {
        id: created.id,
        tenantId: created.tenantId,
        name: created.name,
        loginIdentifier: created.loginIdentifier,
        role: parsed.data.role,
        isActive: created.isActive,
      },
    },
    { status: 201 }
  );
}
