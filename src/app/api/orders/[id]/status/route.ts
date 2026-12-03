import { NextResponse } from "next/server";
import { z } from "zod";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import {
  OrderDomainError,
  stripOrderFinancialFields,
  transitionOrderStatus,
} from "@/lib/orders";

const uuidSchema = z.string().uuid();

const updateStatusSchema = z.object({
  toStatus: z.enum([
    "diterima",
    "dicuci",
    "dikeringkan",
    "disetrika",
    "siap_diambil",
    "sudah_diambil",
    "dibatalkan",
  ]),
  reason: z.string().trim().max(300).nullable().optional(),
  confirmUnpaidPickup: z.boolean().optional(),
  source: z.enum(["online", "offline"]).optional(),
});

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

  // F2: Owner, Kasir, dan Staf Produksi boleh memperbarui status produksi (aturan mundur/batal/belum-lunas dicek di domain)
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir", "staf_produksi"],
    resourceLabel: "perubahan status cucian",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const parsed = updateStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data perubahan status tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await transitionOrderStatus(auth.session, id, parsed.data);
    return NextResponse.json({
      message: "Status cucian berhasil diperbarui.",
      order:
        auth.session.role === "staf_produksi"
          ? stripOrderFinancialFields(result.order)
          : result.order,
      historyEntry: result.historyEntry,
      history: result.history,
    });
  } catch (err) {
    if (err instanceof OrderDomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error("Update order status error:", err);
    return NextResponse.json({ error: "Gagal mengubah status order." }, { status: 500 });
  }
}
