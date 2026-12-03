import crypto from "crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  customers,
  orderItems,
  orders,
  orderStatusHistory,
  services,
  usageCounters,
} from "@/db/schema";
import type { TenantSession } from "./auth";
import { generateOpaqueToken } from "./password";
import { getCurrentPeriodUtc } from "./plans";

export class OrderDomainError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "OrderDomainError";
    this.status = status;
    this.code = code;
  }
}

export interface CreateOrderItemInput {
  serviceId: string;
  quantity: number;
}

export interface CreateOrderInput {
  customerId: string;
  items: CreateOrderItemInput[];
  discount?: number;
  extraFee?: number;
  extraFeeNote?: string | null;
  clientUuid?: string;
  source?: "online" | "offline";
}

/**
 * Pembuatan order terikat tenant dengan:
 * - Cek minimal 1 layanan aktif (US-1)
 * - Validasi customerId & serviceId berada di tenant yang sama (anti relasi lintas tenant)
 * - Penegakan berat minimum layanan kiloan (A5)
 * - Penyimpanan snapshot nama & harga layanan ke order_items (US-5)
 * - Idempotency berbasis (tenant_id, client_uuid) untuk ketahanan offline (A1, A3)
 */
export async function createTenantOrder(
  session: TenantSession,
  input: CreateOrderInput
) {
  const db = getDb();
  const tenantId = session.tenantId;
  const clientUuid = input.clientUuid ?? crypto.randomUUID();

  // 1. Cek idempotency (tenant_id, client_uuid)
  const existingByUuid = await session.scope.findMany(
    orders,
    eq(orders.clientUuid, clientUuid)
  );
  if (existingByUuid[0]) {
    const existingItems = await session.scope.findMany(
      orderItems,
      eq(orderItems.orderId, existingByUuid[0].id)
    );
    return {
      order: existingByUuid[0],
      items: existingItems,
      idempotentReplay: true,
    };
  }

  // 2. Pastikan tenant memiliki minimal 1 layanan aktif (US-1)
  const activeServices = await session.scope.findMany(services, eq(services.isActive, true));
  if (activeServices.length === 0) {
    throw new OrderDomainError(
      "Belum ada layanan aktif. Tambahkan minimal satu layanan terlebih dahulu sebelum membuat order.",
      400,
      "NO_ACTIVE_SERVICES"
    );
  }

  // 3. Validasi pelanggan milik tenant yang sama (bukan tenant lain)
  const customer = await session.scope.findById(customers, input.customerId);
  if (!customer) {
    throw new OrderDomainError(
      "Pelanggan tidak ditemukan di outlet ini.",
      404,
      "CUSTOMER_NOT_FOUND"
    );
  }

  if (!input.items.length) {
    throw new OrderDomainError("Order wajib memiliki minimal 1 item layanan.", 400, "EMPTY_ITEMS");
  }

  // 4. Validasi setiap layanan milik tenant yang sama & hitung snapshot harga
  const preparedItems: Array<{
    serviceId: string;
    serviceNameSnapshot: string;
    serviceTypeSnapshot: "kiloan" | "satuan" | "paket";
    unitSnapshot: string;
    unitPriceSnapshot: number;
    quantity: string;
    subtotal: number;
    durationHours: number;
  }> = [];

  for (const item of input.items) {
    const svc = await session.scope.findById(services, item.serviceId);
    if (!svc) {
      throw new OrderDomainError(
        "Layanan tidak ditemukan di outlet ini.",
        404,
        "SERVICE_NOT_FOUND"
      );
    }
    if (!svc.isActive) {
      throw new OrderDomainError(
        `Layanan "${svc.name}" sedang nonaktif dan tidak dapat dipilih untuk order baru.`,
        400,
        "SERVICE_INACTIVE"
      );
    }
    if (svc.type === "kiloan" && svc.minWeightKg !== null) {
      const minW = Number(svc.minWeightKg);
      if (item.quantity < minW) {
        throw new OrderDomainError(
          `Berat untuk layanan "${svc.name}" minimal ${minW} kg.`,
          400,
          "BELOW_MIN_WEIGHT"
        );
      }
    }

    const itemSubtotal = Math.round(svc.price * item.quantity);
    preparedItems.push({
      serviceId: svc.id,
      serviceNameSnapshot: svc.name,
      serviceTypeSnapshot: svc.type,
      unitSnapshot: svc.unit,
      unitPriceSnapshot: svc.price,
      quantity: item.quantity.toFixed(2),
      subtotal: itemSubtotal,
      durationHours: svc.standardDurationHours,
    });
  }

  const subtotal = preparedItems.reduce((sum, i) => sum + i.subtotal, 0);
  const discount = Math.max(0, Math.round(input.discount ?? 0));
  const extraFee = Math.max(0, Math.round(input.extraFee ?? 0));
  const total = Math.max(0, subtotal - discount + extraFee);
  const maxDurationHours = Math.max(...preparedItems.map((i) => i.durationHours));
  const now = new Date();
  const estimatedCompletionAt = new Date(now.getTime() + maxDurationHours * 60 * 60 * 1000);
  const period = getCurrentPeriodUtc(now);
  const shortRandom = crypto.randomBytes(3).toString("hex").toUpperCase();
  const orderNumber = `ORD-${period.replace("-", "")}-${shortRandom}`;
  const publicTrackingToken = generateOpaqueToken(24);

  return await db.transaction(async (tx) => {
    const [createdOrder] = await tx
      .insert(orders)
      .values({
        tenantId,
        orderNumber,
        customerId: customer.id,
        currentStatus: "diterima",
        estimatedCompletionAt,
        subtotal,
        discount,
        extraFee,
        extraFeeNote: input.extraFeeNote ?? null,
        total,
        remainingBalance: total,
        publicTrackingToken,
        clientUuid,
        createdBy: session.userId,
      })
      .returning();

    const createdItems = await tx
      .insert(orderItems)
      .values(
        preparedItems.map((i) => ({
          tenantId,
          orderId: createdOrder.id,
          serviceId: i.serviceId,
          serviceNameSnapshot: i.serviceNameSnapshot,
          serviceTypeSnapshot: i.serviceTypeSnapshot,
          unitSnapshot: i.unitSnapshot,
          unitPriceSnapshot: i.unitPriceSnapshot,
          quantity: i.quantity,
          subtotal: i.subtotal,
        }))
      )
      .returning();

    await tx.insert(orderStatusHistory).values({
      tenantId,
      orderId: createdOrder.id,
      fromStatus: null,
      toStatus: "diterima",
      changedBy: session.userId,
      source: input.source ?? "online",
    });

    // Update usage_counters (orders_created per tenant per bulan)
    const existingCounter = await tx
      .select()
      .from(usageCounters)
      .where(and(eq(usageCounters.tenantId, tenantId), eq(usageCounters.period, period)))
      .limit(1);

    if (existingCounter[0]) {
      await tx
        .update(usageCounters)
        .set({
          ordersCreated: sql`${usageCounters.ordersCreated} + 1`,
          updatedAt: now,
        })
        .where(eq(usageCounters.id, existingCounter[0].id));
    } else {
      await tx.insert(usageCounters).values({
        tenantId,
        period,
        ordersCreated: 1,
      });
    }

    return {
      order: createdOrder,
      items: createdItems,
      idempotentReplay: false,
    };
  });
}

export function stripOrderFinancialFields<T extends Record<string, unknown>>(order: T) {
  return {
    id: order.id,
    tenantId: order.tenantId,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
    currentStatus: order.currentStatus,
    estimatedCompletionAt: order.estimatedCompletionAt,
    createdAt: order.createdAt,
  };
}
