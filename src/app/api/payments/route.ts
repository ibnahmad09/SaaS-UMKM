import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { orders, payments } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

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

  const db = getDb();
  const rows = await db
    .select()
    .from(payments)
    .where(auth.session.scope.whereTenant(payments))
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

  // Validasi order milik tenant sesi
  const order = await auth.session.scope.findById(orders, parsed.data.orderId);
  if (!order) {
    return NextResponse.json({ error: "Order tidak ditemukan di outlet ini." }, { status: 404 });
  }

  const created = await auth.session.scope.insert(payments, {
    orderId: order.id,
    amount: parsed.data.amount,
    method: parsed.data.method,
    paymentType: parsed.data.paymentType,
    recordedBy: auth.session.userId,
    clientUuid: parsed.data.clientUuid ?? null,
  });

  const nextRemaining = Math.max(0, order.remainingBalance - parsed.data.amount);
  await auth.session.scope.updateById(orders, order.id, {
    remainingBalance: nextRemaining,
    updatedAt: new Date(),
  });

  return NextResponse.json(
    { payment: created, remainingBalance: nextRemaining },
    { status: 201 }
  );
}
