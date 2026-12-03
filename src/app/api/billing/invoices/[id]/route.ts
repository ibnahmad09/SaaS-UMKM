import { NextResponse } from "next/server";
import { z } from "zod";
import { invoices } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid();

const attachProofSchema = z.object({
  transferProofUrl: z.string().trim().min(3, "Tautan/referensi bukti transfer wajib diisi").max(500),
  notes: z.string().trim().max(300).optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "detail invoice langganan",
    allowWhenModuleInactive: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invoice tidak ditemukan." }, { status: 404 });
  }

  const invoice = await auth.session.scope.findById(invoices, id);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ invoice });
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
    allowedRoles: ["owner"],
    resourceLabel: "lampiran bukti pembayaran invoice",
    allowWhenModuleInactive: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invoice tidak ditemukan." }, { status: 404 });
  }

  const existing = await auth.session.scope.findById(invoices, id);
  if (!existing) {
    return NextResponse.json({ error: "Invoice tidak ditemukan." }, { status: 404 });
  }
  if (existing.status === "lunas") {
    return NextResponse.json({ error: "Invoice ini sudah berstatus lunas." }, { status: 400 });
  }

  const parsed = attachProofSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data bukti bayar tidak valid." },
      { status: 400 }
    );
  }

  const updated = await auth.session.scope.updateById(invoices, id, {
    transferProofUrl: parsed.data.transferProofUrl,
    notes: parsed.data.notes ?? existing.notes,
    updatedAt: new Date(),
  });

  return NextResponse.json({
    message: "Bukti pembayaran manual berhasil dilampirkan. Menunggu konfirmasi admin.",
    invoice: updated,
  });
}
