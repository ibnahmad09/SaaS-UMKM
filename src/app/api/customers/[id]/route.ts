import { and, desc, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { customers, orders } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { isOrderLate } from "@/lib/operating-hours";
import { isValidIndonesianWhatsapp, normalizeIndonesianWhatsapp } from "@/lib/whatsapp";

const uuidSchema = z.string().uuid();

const updateCustomerSchema = z.object({
  name: z.string().trim().min(2, "Nama pelanggan minimal 2 karakter").max(120).optional(),
  whatsapp: z.string().trim().min(9, "Nomor WhatsApp minimal 9 digit").optional(),
  shortAddress: z.string().trim().max(250).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "detail pelanggan",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  const customer = await auth.session.scope.findById(customers, id);
  if (!customer) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  // US-3: Riwayat cucian per pelanggan (terikat tenant)
  const db = getDb();
  const customerOrders = await db
    .select()
    .from(orders)
    .where(and(auth.session.scope.whereTenant(orders), eq(orders.customerId, customer.id)))
    .orderBy(desc(orders.createdAt));

  return NextResponse.json({
    customer,
    orders: customerOrders.map((o) => ({
      ...o,
      isLate: isOrderLate(o),
    })),
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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
    resourceLabel: "perubahan data pelanggan",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  const existingCustomer = await auth.session.scope.findById(customers, id);
  if (!existingCustomer) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  const parsed = updateCustomerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pelanggan tidak valid." },
      { status: 400 }
    );
  }

  const updatePayload: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.name !== undefined) updatePayload.name = parsed.data.name;
  if (parsed.data.shortAddress !== undefined) updatePayload.shortAddress = parsed.data.shortAddress;
  if (parsed.data.notes !== undefined) updatePayload.notes = parsed.data.notes;
  if (parsed.data.whatsapp !== undefined) {
    if (!isValidIndonesianWhatsapp(parsed.data.whatsapp)) {
      return NextResponse.json({ error: "Format nomor WhatsApp tidak valid." }, { status: 400 });
    }
    const normalized = normalizeIndonesianWhatsapp(parsed.data.whatsapp);
    const duplicate = await auth.session.scope.findMany(
      customers,
      and(eq(customers.whatsappNormalized, normalized), ne(customers.id, id))
    );
    if (duplicate[0]) {
      return NextResponse.json(
        {
          error: `Nomor WhatsApp ${normalized} sudah terdaftar pada pelanggan "${duplicate[0].name}" di outlet ini.`,
          code: "DUPLICATE_CUSTOMER_WHATSAPP",
          existingCustomer: duplicate[0],
        },
        { status: 409 }
      );
    }
    updatePayload.whatsapp = parsed.data.whatsapp;
    updatePayload.whatsappNormalized = normalized;
  }

  const updated = await auth.session.scope.updateById(customers, id, updatePayload);
  if (!updated) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ customer: updated });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "penghapusan pelanggan",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  const existing = await auth.session.scope.findById(customers, id);
  if (!existing) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  const existingOrders = await auth.session.scope.findMany(orders, eq(orders.customerId, id));
  if (existingOrders.length > 0) {
    return NextResponse.json(
      {
        error:
          "Pelanggan ini sudah memiliki riwayat order sehingga tidak dapat dihapus.",
        code: "CUSTOMER_HAS_ORDERS",
      },
      { status: 409 }
    );
  }

  await auth.session.scope.deleteById(customers, id);
  return NextResponse.json({ message: "Pelanggan berhasil dihapus." });
}
