import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { payments } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { OrderDomainError, recordOrderPayment } from "@/lib/orders";

const uuidSchema = z.string().uuid();

const createPaymentSchema = z.object({
  orderId: z.string().uuid("ID order tidak valid"),
  amount: z.number().int().positive("Nominal pembayaran harus lebih dari 0"),
  method: z.enum(["tunai", "transfer", "qris_statis"]),
  paymentType: z.enum(["dp", "pelunasan", "penuh"]),
  clientUuid: z.string().uuid().optional(),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  // US-2 & Checklist A2: Staf produksi DITOLAK (403) mengakses data pembayaran di server
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "data pembayaran",
  });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const orderId = url.searchParams.get("orderId")?.trim();
  const conditions = [auth.session.scope.whereTenant(payments)];
  if (orderId) {
    if (!uuidSchema.safeParse(orderId).success) {
      return NextResponse.json({ payments: [] });
    }
    conditions.push(eq(payments.orderId, orderId));
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(payments)
    .where(and(...conditions))
    .orderBy(desc(payments.paidAt));

  return NextResponse.json({ payments: rows });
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
    resourceLabel: "pencatatan pembayaran",
  });
  if (!auth.ok) return auth.response;

  const parsed = createPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembayaran tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await recordOrderPayment(auth.session, parsed.data);
    return NextResponse.json(
      {
        message: "Pembayaran berhasil dicatat.",
        payment: result.payment,
        paidTotal: result.paidTotal,
        remainingBalance: result.remainingBalance,
        paymentStatus: result.paymentStatus,
        idempotentReplay: result.idempotentReplay,
      },
      { status: result.idempotentReplay ? 200 : 201 }
    );
  } catch (err) {
    if (err instanceof OrderDomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error("Record payment error:", err);
    return NextResponse.json({ error: "Gagal mencatat pembayaran." }, { status: 500 });
  }
}
