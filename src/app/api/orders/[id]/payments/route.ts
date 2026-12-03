import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { orders, payments, users } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { OrderDomainError, recordOrderPayment } from "@/lib/orders";

const uuidSchema = z.string().uuid();

const recordOrderPaymentSchema = z.object({
  amount: z.number().int().positive("Nominal pembayaran harus lebih dari 0"),
  method: z.enum(["tunai", "transfer", "qris_statis"]),
  paymentType: z.enum(["dp", "pelunasan", "penuh"]),
  clientUuid: z.string().uuid().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "riwayat pembayaran order",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const order = await auth.session.scope.findById(orders, id);
  if (!order) {
    return NextResponse.json({ error: "Order tidak ditemukan di outlet ini." }, { status: 404 });
  }

  const db = getDb();
  const rows = await db
    .select({
      id: payments.id,
      orderId: payments.orderId,
      amount: payments.amount,
      method: payments.method,
      paymentType: payments.paymentType,
      paidAt: payments.paidAt,
      conflictFlag: payments.conflictFlag,
      conflictNote: payments.conflictNote,
      recordedBy: payments.recordedBy,
      recordedByName: users.name,
    })
    .from(payments)
    .innerJoin(
      users,
      and(eq(payments.recordedBy, users.id), eq(payments.tenantId, users.tenantId))
    )
    .where(and(auth.session.scope.whereTenant(payments), eq(payments.orderId, order.id)))
    .orderBy(desc(payments.paidAt));

  const paidTotal = rows
    .filter((p) => !p.conflictFlag)
    .reduce((sum, p) => sum + p.amount, 0);
  const paymentConflictCount = rows.filter((p) => p.conflictFlag).length;

  return NextResponse.json({
    orderId: order.id,
    total: order.total,
    paidTotal,
    remainingBalance: order.remainingBalance,
    hasPaymentConflict: paymentConflictCount > 0,
    paymentConflictCount,
    payments: rows,
  });
}

export async function POST(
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
    resourceLabel: "pencatatan pembayaran order",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const parsed = recordOrderPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembayaran tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await recordOrderPayment(auth.session, {
      orderId: id,
      ...parsed.data,
    });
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
    console.error("Order payment error:", err);
    return NextResponse.json({ error: "Gagal mencatat pembayaran." }, { status: 500 });
  }
}
