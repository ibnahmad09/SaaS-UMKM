import { NextResponse } from "next/server";
import { z } from "zod";
import { customers } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { isValidIndonesianWhatsapp, normalizeIndonesianWhatsapp } from "@/lib/whatsapp";

const uuidSchema = z.string().uuid();

const updateCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  whatsapp: z.string().trim().min(9).optional(),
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

  return NextResponse.json({ customer });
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
    updatePayload.whatsapp = parsed.data.whatsapp;
    updatePayload.whatsappNormalized = normalizeIndonesianWhatsapp(parsed.data.whatsapp);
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

  const deleted = await auth.session.scope.deleteById(customers, id);
  if (!deleted) {
    return NextResponse.json({ error: "Pelanggan tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ message: "Pelanggan berhasil dihapus." });
}
