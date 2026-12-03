import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import {
  customers,
  notificationLogs,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  users,
} from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { isOrderLate } from "@/lib/operating-hours";
import { stripOrderFinancialFields } from "@/lib/orders";

const uuidSchema = z.string().uuid();

const patchOrderSchema = z.object({
  estimatedCompletionAt: z.string().datetime("Format estimasi selesai tidak valid"),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir", "staf_produksi"],
    resourceLabel: "detail order",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const order = await auth.session.scope.findById(orders, id);
  if (!order) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const db = getDb();
  const [customer, items, historyRows] = await Promise.all([
    auth.session.scope.findById(customers, order.customerId),
    auth.session.scope.findMany(orderItems, eq(orderItems.orderId, order.id)),
    db
      .select({
        id: orderStatusHistory.id,
        fromStatus: orderStatusHistory.fromStatus,
        toStatus: orderStatusHistory.toStatus,
        changedBy: orderStatusHistory.changedBy,
        changedByName: users.name,
        changedAt: orderStatusHistory.changedAt,
        source: orderStatusHistory.source,
        reason: orderStatusHistory.reason,
        conflictNote: orderStatusHistory.conflictNote,
      })
      .from(orderStatusHistory)
      .innerJoin(
        users,
        and(
          eq(orderStatusHistory.changedBy, users.id),
          eq(orderStatusHistory.tenantId, users.tenantId)
        )
      )
      .where(and(auth.session.scope.whereTenant(orderStatusHistory), eq(orderStatusHistory.orderId, order.id)))
      .orderBy(desc(orderStatusHistory.changedAt)),
  ]);

  const orderWithLate = {
    ...order,
    customerName: customer?.name ?? "",
    isLate: isOrderLate(order),
  };

  const mappedHistory = historyRows.map((h) => ({
    ...h,
    isConflict: Boolean(h.conflictNote),
  }));

  // US-2: Staf produksi tidak pernah melihat data keuangan atau pembayaran
  if (auth.session.role === "staf_produksi") {
    return NextResponse.json({
      order: stripOrderFinancialFields(orderWithLate),
      customer: customer
        ? {
            id: customer.id,
            name: customer.name,
            notes: customer.notes,
          }
        : null,
      items: items.map((i) => ({
        id: i.id,
        serviceNameSnapshot: i.serviceNameSnapshot,
        serviceTypeSnapshot: i.serviceTypeSnapshot,
        unitSnapshot: i.unitSnapshot,
        quantity: Number(i.quantity),
      })),
      history: mappedHistory,
    });
  }

  const [paymentRows, whatsappLogs] = await Promise.all([
    db
      .select({
        id: payments.id,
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
      .orderBy(desc(payments.paidAt)),
    db
      .select({
        id: notificationLogs.id,
        templateType: notificationLogs.templateType,
        channel: notificationLogs.channel,
        clickedAt: notificationLogs.clickedAt,
        clickedBy: notificationLogs.clickedBy,
        clickedByName: users.name,
      })
      .from(notificationLogs)
      .innerJoin(
        users,
        and(
          eq(notificationLogs.clickedBy, users.id),
          eq(notificationLogs.tenantId, users.tenantId)
        )
      )
      .where(
        and(
          auth.session.scope.whereTenant(notificationLogs),
          eq(notificationLogs.orderId, order.id)
        )
      )
      .orderBy(desc(notificationLogs.clickedAt)),
  ]);

  const paidTotal = paymentRows
    .filter((p) => !p.conflictFlag)
    .reduce((sum, p) => sum + p.amount, 0);
  const paymentConflictCount = paymentRows.filter((p) => p.conflictFlag).length;

  return NextResponse.json({
    order: {
      ...orderWithLate,
      paidTotal,
      hasPaymentConflict: paymentConflictCount > 0,
      paymentConflictCount,
    },
    customer,
    items: items.map((i) => ({
      ...i,
      quantity: Number(i.quantity),
    })),
    history: mappedHistory,
    payments: paymentRows,
    notificationLogs: whatsappLogs,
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
    resourceLabel: "perubahan estimasi order",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const parsed = patchOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data perubahan order tidak valid." },
      { status: 400 }
    );
  }

  const updated = await auth.session.scope.updateById(orders, id, {
    estimatedCompletionAt: new Date(parsed.data.estimatedCompletionAt),
    updatedAt: new Date(),
  });

  if (!updated) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({
    order: {
      ...updated,
      isLate: isOrderLate(updated),
    },
  });
}
