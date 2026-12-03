import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  customers,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  tenants,
  type OrderStatus,
  type PaymentMethod,
  type PaymentType,
} from "@/db/schema";
import { isOrderLate } from "./operating-hours";
import { ORDER_STATUS_LABELS } from "./order-status";

// Token publik dihasilkan lewat generateOpaqueToken(24) -> 48 karakter hex acak (192-bit entropi)
const PUBLIC_TOKEN_REGEX = /^[a-f0-9]{48}$/;

const COMMON_HONORIFICS = new Set(["ibu", "bapak", "pak", "bu", "kak", "mas", "mbak"]);

/**
 * Menyamarkan nama pelanggan untuk halaman publik (nota & lacak):
 * - Setiap kata nama -> huruf pertama + "***" (mis. "Dewi Lestari" -> "D*** L***")
 * - Kata sapaan umum (Ibu/Bapak/Pak/Bu/Kak/Mas/Mbak) tampil utuh (mis. "Ibu Dewi" -> "Ibu D***")
 * - Nama utuh dan nomor WhatsApp tidak pernah ikut ke payload publik.
 */
export function maskCustomerName(rawName: string): string {
  const words = rawName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "-";

  const maskedWords = words.map((word) => {
    const cleanAlpha = word.replace(/[^a-zA-ZÀ-ÿ]/g, "");
    if (cleanAlpha && COMMON_HONORIFICS.has(cleanAlpha.toLowerCase())) {
      return word;
    }
    const firstChar = Array.from(word)[0] ?? "";
    return `${firstChar}***`;
  });

  return maskedWords.join(" ");
}

export interface PublicOrderTrackPayload {
  customerNameMasked: string;
  outlet: {
    businessName: string;
    city: string;
    address: string;
    qrisStaticText: string | null;
  };
  order: {
    orderNumber: string;
    customerNameMasked: string;
    currentStatus: OrderStatus;
    currentStatusLabel: string;
    estimatedCompletionAt: string | null;
    isLate: boolean;
    subtotal: number;
    discount: number;
    discountType: "nominal" | "persen";
    discountValue: number;
    extraFee: number;
    extraFeeNote: string | null;
    total: number;
    paidTotal: number;
    remainingBalance: number;
    paymentStatus: "lunas" | "dp" | "belum_bayar";
    createdAt: string;
  };
  items: Array<{
    serviceName: string;
    serviceType: string;
    unit: string;
    unitPriceSnapshot: number;
    quantity: number;
    subtotal: number;
  }>;
  payments: Array<{
    amount: number;
    method: PaymentMethod;
    paymentType: PaymentType;
    paidAt: string;
  }>;
  timeline: Array<{
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    toStatusLabel: string;
    changedAt: string;
  }>;
}

export function isValidPublicTrackingTokenFormat(token: string): boolean {
  return PUBLIC_TOKEN_REGEX.test(token);
}

/**
 * Mengambil data publik lacak & nota digital berdasarkan token acak.
 *
 * Aturan keamanan & privasi (PRD F8, US-8, Brief Sprint 3):
 * - Tanpa login pelanggan
 * - Hanya mengembalikan 1 order pemilik token sah; token palsu/diutak-atik -> null (404)
 * - TIDAK PERNAH mengembalikan nomor WhatsApp pelanggan, alamat/catatan pelanggan,
 *   tenant_id, user_id, atau daftar order lain.
 */
export async function getPublicOrderByToken(
  rawToken: string
): Promise<PublicOrderTrackPayload | null> {
  const token = rawToken.trim();
  if (!isValidPublicTrackingTokenFormat(token)) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select({
      order: orders,
      customerName: customers.name,
      businessName: tenants.businessName,
      city: tenants.city,
      address: tenants.address,
      qrisStaticText: tenants.qrisStaticText,
    })
    .from(orders)
    .innerJoin(tenants, eq(orders.tenantId, tenants.id))
    .innerJoin(
      customers,
      and(eq(orders.customerId, customers.id), eq(orders.tenantId, customers.tenantId))
    )
    .where(eq(orders.publicTrackingToken, token))
    .limit(1);

  const found = rows[0];
  if (!found) {
    return null;
  }

  const { order } = found;
  const customerNameMasked = maskCustomerName(found.customerName);
  const [itemRows, paymentRows, historyRows] = await Promise.all([
    db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, order.tenantId), eq(orderItems.orderId, order.id)))
      .orderBy(asc(orderItems.createdAt)),
    db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, order.tenantId),
          eq(payments.orderId, order.id),
          eq(payments.conflictFlag, false)
        )
      )
      .orderBy(asc(payments.paidAt)),
    db
      .select()
      .from(orderStatusHistory)
      .where(
        and(
          eq(orderStatusHistory.tenantId, order.tenantId),
          eq(orderStatusHistory.orderId, order.id)
        )
      )
      .orderBy(asc(orderStatusHistory.changedAt)),
  ]);

  const paidTotal = paymentRows.reduce((sum, p) => sum + p.amount, 0);
  const computedRemaining = Math.max(0, order.total - paidTotal);
  const paymentStatus: "lunas" | "dp" | "belum_bayar" =
    computedRemaining === 0 ? "lunas" : paidTotal > 0 ? "dp" : "belum_bayar";

  return {
    customerNameMasked,
    outlet: {
      businessName: found.businessName,
      city: found.city,
      address: found.address,
      qrisStaticText: found.qrisStaticText,
    },
    order: {
      orderNumber: order.orderNumber,
      customerNameMasked,
      currentStatus: order.currentStatus,
      currentStatusLabel: ORDER_STATUS_LABELS[order.currentStatus],
      estimatedCompletionAt: order.estimatedCompletionAt
        ? order.estimatedCompletionAt.toISOString()
        : null,
      isLate: isOrderLate(order),
      subtotal: order.subtotal,
      discount: order.discount,
      discountType: order.discountType,
      discountValue: order.discountValue,
      extraFee: order.extraFee,
      extraFeeNote: order.extraFeeNote,
      total: order.total,
      paidTotal,
      remainingBalance: computedRemaining,
      paymentStatus,
      createdAt: order.createdAt.toISOString(),
    },
    items: itemRows.map((i) => ({
      serviceName: i.serviceNameSnapshot,
      serviceType: i.serviceTypeSnapshot,
      unit: i.unitSnapshot,
      unitPriceSnapshot: i.unitPriceSnapshot,
      quantity: Number(i.quantity),
      subtotal: i.subtotal,
    })),
    payments: paymentRows.map((p) => ({
      amount: p.amount,
      method: p.method,
      paymentType: p.paymentType,
      paidAt: p.paidAt.toISOString(),
    })),
    timeline: historyRows
      .filter((h) => !h.conflictNote)
      .map((h) => ({
        fromStatus: h.fromStatus as OrderStatus | null,
        toStatus: h.toStatus as OrderStatus,
        toStatusLabel: ORDER_STATUS_LABELS[h.toStatus as OrderStatus] ?? h.toStatus,
        changedAt: h.changedAt.toISOString(),
      })),
  };
}
