import { and, asc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { customers } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { isValidIndonesianWhatsapp, normalizeIndonesianWhatsapp } from "@/lib/whatsapp";

const createCustomerSchema = z.object({
  name: z.string().trim().min(2, "Nama pelanggan minimal 2 karakter").max(120),
  whatsapp: z.string().trim().min(9, "Nomor WhatsApp pelanggan wajib diisi"),
  shortAddress: z.string().trim().max(250).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "data pelanggan",
  });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const limitParam = Number(url.searchParams.get("limit") ?? "50");
  const offsetParam = Number(url.searchParams.get("offset") ?? "0");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 100) : 50;
  const offset = Number.isFinite(offsetParam) ? Math.max(offsetParam, 0) : 0;

  const db = getDb();
  const conditions = [auth.session.scope.whereTenant(customers)];
  if (q) {
    const normalizedQ = normalizeIndonesianWhatsapp(q);
    conditions.push(
      or(
        ilike(customers.name, `%${q}%`),
        ilike(customers.whatsapp, `%${q}%`),
        ...(normalizedQ ? [ilike(customers.whatsappNormalized, `%${normalizedQ}%`)] : [])
      )!
    );
  }

  const rows = await db
    .select()
    .from(customers)
    .where(and(...conditions))
    .orderBy(asc(customers.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({ customers: rows });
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
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "penambahan pelanggan",
  });
  if (!auth.ok) return auth.response;

  const parsed = createCustomerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pelanggan tidak valid." },
      { status: 400 }
    );
  }

  if (!isValidIndonesianWhatsapp(parsed.data.whatsapp)) {
    return NextResponse.json(
      { error: "Format nomor WhatsApp pelanggan tidak valid." },
      { status: 400 }
    );
  }

  const normalized = normalizeIndonesianWhatsapp(parsed.data.whatsapp);
  const existing = await auth.session.scope.findMany(
    customers,
    eq(customers.whatsappNormalized, normalized)
  );
  if (existing[0]) {
    return NextResponse.json(
      {
        error: `Nomor WhatsApp ${normalized} sudah terdaftar pada pelanggan "${existing[0].name}" di outlet ini.`,
        code: "DUPLICATE_CUSTOMER_WHATSAPP",
        existingCustomer: existing[0],
      },
      { status: 409 }
    );
  }

  const created = await auth.session.scope.insert(customers, {
    name: parsed.data.name,
    whatsapp: parsed.data.whatsapp,
    whatsappNormalized: normalized,
    shortAddress: parsed.data.shortAddress ?? null,
    notes: parsed.data.notes ?? null,
  });

  return NextResponse.json({ customer: created }, { status: 201 });
}
