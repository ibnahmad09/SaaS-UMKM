import crypto from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  customers,
  orderItems,
  orders,
  orderSequences,
  orderStatusHistory,
  payments,
  services,
  tenants,
  usageCounters,
  users,
  type DiscountType,
  type OrderPaymentMode,
  type OrderStatus,
  type PaymentMethod,
  type PaymentType,
} from "@/db/schema";
import type { TenantSession } from "./auth";
import {
  calculateEstimatedCompletion,
  getLocalDateKey,
  isOrderLate,
} from "./operating-hours";
import { getStageIndex, validateStatusTransition } from "./order-status";
import { generateOpaqueToken } from "./password";
import { getCurrentPeriodUtc } from "./plans";
import {
  assertCanCreateOrderWithinQuota,
  PlanEnforcementError,
} from "./subscription-guard";

export const OFFLINE_STATUS_CONFLICT_REASON =
  "Konflik sinkronisasi offline — tidak diterapkan";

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
  discountType?: DiscountType;
  discountValue?: number;
  extraFee?: number;
  extraFeeNote?: string | null;
  estimatedCompletionAt?: string | Date | null;
  paymentMode?: OrderPaymentMode;
  initialPaymentAmount?: number;
  initialPaymentMethod?: PaymentMethod;
  initialPaymentClientUuid?: string;
  clientUuid?: string;
  source?: "online" | "offline";
  receivedAt?: Date;
}

export interface RecordPaymentInput {
  orderId: string;
  amount: number;
  method: PaymentMethod;
  paymentType: PaymentType;
  clientUuid?: string;
  source?: "online" | "offline";
}

export interface TransitionStatusInput {
  toStatus: OrderStatus;
  reason?: string | null;
  confirmUnpaidPickup?: boolean;
  source?: "online" | "offline";
  clientUuid?: string;
}

export function computeOrderPricing(params: {
  subtotal: number;
  discount?: number;
  discountType?: DiscountType;
  discountValue?: number;
  extraFee?: number;
  extraFeeNote?: string | null;
}) {
  const subtotal = Math.max(0, Math.round(params.subtotal));
  const discountType: DiscountType = params.discountType ?? "nominal";
  const rawDiscountValue =
    params.discountValue !== undefined ? params.discountValue : (params.discount ?? 0);

  if (rawDiscountValue < 0) {
    throw new OrderDomainError("Diskon tidak boleh bernilai negatif.", 400, "INVALID_DISCOUNT");
  }

  let computedDiscount = 0;
  let storedDiscountValue = Math.round(rawDiscountValue);

  if (discountType === "persen") {
    if (rawDiscountValue > 100) {
      throw new OrderDomainError(
        "Diskon persen tidak boleh melebihi 100%.",
        400,
        "INVALID_DISCOUNT_PERCENT"
      );
    }
    computedDiscount = Math.round((subtotal * rawDiscountValue) / 100);
  } else {
    if (rawDiscountValue > subtotal) {
      throw new OrderDomainError(
        "Diskon nominal tidak boleh melebihi subtotal order.",
        400,
        "DISCOUNT_EXCEEDS_SUBTOTAL"
      );
    }
    computedDiscount = Math.round(rawDiscountValue);
    storedDiscountValue = computedDiscount;
  }

  const extraFee = Math.max(0, Math.round(params.extraFee ?? 0));
  const extraFeeNote = params.extraFeeNote?.trim() || null;
  if (extraFee > 0 && !extraFeeNote) {
    throw new OrderDomainError(
      "Biaya tambahan wajib disertai keterangan/catatan.",
      400,
      "EXTRA_FEE_NOTE_REQUIRED"
    );
  }

  const total = Math.max(0, subtotal - computedDiscount + extraFee);

  return {
    subtotal,
    discount: computedDiscount,
    discountType,
    discountValue: storedDiscountValue,
    extraFee,
    extraFeeNote,
    total,
  };
}

/**
 * Pembuatan order terikat tenant (Sprint 1 + Sprint 2 penuh):
 * - Cek minimal 1 layanan aktif (US-1)
 * - Validasi customerId & serviceId berada di tenant yang sama (anti relasi lintas tenant)
 * - Penegakan berat minimum layanan kiloan per item (A5 & US-4)
 * - Penyimpanan snapshot nama & harga layanan ke order_items (US-5)
 * - Diskon (nominal atau persen) & biaya tambahan dengan catatan (US-4)
 * - Estimasi selesai otomatis dari durasi layanan terpanjang disesuaikan jam operasional outlet,
 *   serta bisa diubah manual oleh kasir (US-4)
 * - Nomor order berurutan unik per tenant (ORD-YYYYMMDD-0001) tanpa tabrakan lintas tenant
 * - Pencatatan pembayaran awal DP/lunas secara atomik dengan konsistensi sisa tagihan (US-7)
 * - Idempotency berbasis (tenant_id, client_uuid)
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
    const existingPayments = await session.scope.findMany(
      payments,
      eq(payments.orderId, existingByUuid[0].id)
    );
    return {
      order: {
        ...existingByUuid[0],
        isLate: isOrderLate(existingByUuid[0]),
      },
      items: existingItems,
      payments: existingPayments,
      idempotentReplay: true,
    };
  }

  // 1b. Penegakan kuota order bulanan (Addendum Bagian 2 — 100% kuota menahan order baru, tidak menahan order berjalan)
  const nowCheck = input.receivedAt ?? new Date();
  try {
    await assertCanCreateOrderWithinQuota(tenantId, nowCheck);
  } catch (err) {
    if (err instanceof PlanEnforcementError) {
      throw new OrderDomainError(err.message, err.status, err.code);
    }
    throw err;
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

  const rawSubtotal = preparedItems.reduce((sum, i) => sum + i.subtotal, 0);
  const pricing = computeOrderPricing({
    subtotal: rawSubtotal,
    discount: input.discount,
    discountType: input.discountType,
    discountValue: input.discountValue,
    extraFee: input.extraFee,
    extraFeeNote: input.extraFeeNote,
  });

  // 5. Validasi pola pembayaran awal (bayar_saat_ambil / dp / lunas)
  const paymentMode: OrderPaymentMode = input.paymentMode ?? "bayar_saat_ambil";
  let upfrontAmount = 0;
  let upfrontType: PaymentType | null = null;
  let upfrontMethod: PaymentMethod | null = null;

  if (paymentMode === "lunas") {
    if (pricing.total > 0) {
      if (!input.initialPaymentMethod) {
        throw new OrderDomainError(
          "Metode pembayaran wajib dipilih untuk order lunas di awal.",
          400,
          "PAYMENT_METHOD_REQUIRED"
        );
      }
      upfrontAmount = pricing.total;
      upfrontType = "penuh";
      upfrontMethod = input.initialPaymentMethod;
    }
  } else if (paymentMode === "dp") {
    const dpAmt = Math.round(input.initialPaymentAmount ?? 0);
    if (dpAmt <= 0) {
      throw new OrderDomainError(
        "Nominal DP harus lebih dari Rp0.",
        400,
        "INVALID_DP_AMOUNT"
      );
    }
    if (dpAmt >= pricing.total) {
      throw new OrderDomainError(
        "Nominal DP harus lebih kecil dari total tagihan. Pilih 'Lunas' bila membayar penuh.",
        400,
        "DP_EXCEEDS_OR_EQUALS_TOTAL"
      );
    }
    if (!input.initialPaymentMethod) {
      throw new OrderDomainError(
        "Metode pembayaran wajib dipilih untuk pencatatan DP.",
        400,
        "PAYMENT_METHOD_REQUIRED"
      );
    }
    upfrontAmount = dpAmt;
    upfrontType = "dp";
    upfrontMethod = input.initialPaymentMethod;
  }

  const remainingBalance = Math.max(0, pricing.total - upfrontAmount);

  // 6. Hitung estimasi selesai otomatis dari durasi layanan terlama + jam operasional outlet
  const [tenantRow] = await db
    .select({ operatingHours: tenants.operatingHours })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const maxDurationHours = Math.max(...preparedItems.map((i) => i.durationHours));
  const now = input.receivedAt ?? new Date();
  let estimatedCompletionAt: Date;

  if (input.estimatedCompletionAt) {
    const parsedManual =
      input.estimatedCompletionAt instanceof Date
        ? input.estimatedCompletionAt
        : new Date(input.estimatedCompletionAt);
    if (Number.isNaN(parsedManual.getTime())) {
      throw new OrderDomainError(
        "Format estimasi selesai manual tidak valid.",
        400,
        "INVALID_ESTIMATED_COMPLETION"
      );
    }
    estimatedCompletionAt = parsedManual;
  } else {
    estimatedCompletionAt = calculateEstimatedCompletion(
      now,
      maxDurationHours,
      tenantRow?.operatingHours
    );
  }

  const period = getCurrentPeriodUtc(now);
  const sequenceDate = getLocalDateKey(now, tenantRow?.operatingHours);
  const publicTrackingToken = generateOpaqueToken(24);

  return await db.transaction(async (tx) => {
    // Nomor order berurutan unik per tenant (ORD-YYYYMMDD-0001)
    const [seqRow] = await tx
      .insert(orderSequences)
      .values({
        tenantId,
        sequenceDate,
        lastNumber: 1,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [orderSequences.tenantId, orderSequences.sequenceDate],
        set: {
          lastNumber: sql`${orderSequences.lastNumber} + 1`,
          updatedAt: now,
        },
      })
      .returning();

    const orderNumber = `ORD-${sequenceDate}-${String(seqRow.lastNumber).padStart(4, "0")}`;

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        tenantId,
        orderNumber,
        customerId: customer.id,
        currentStatus: "diterima",
        estimatedCompletionAt,
        subtotal: pricing.subtotal,
        discount: pricing.discount,
        discountType: pricing.discountType,
        discountValue: pricing.discountValue,
        extraFee: pricing.extraFee,
        extraFeeNote: pricing.extraFeeNote,
        total: pricing.total,
        remainingBalance,
        paymentMode,
        publicTrackingToken,
        clientUuid,
        createdBy: session.userId,
        createdAt: now,
        updatedAt: now,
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
      changedAt: now,
      source: input.source ?? "online",
    });

    const createdPayments = [];
    if (upfrontAmount > 0 && upfrontType && upfrontMethod) {
      const [payRow] = await tx
        .insert(payments)
        .values({
          tenantId,
          orderId: createdOrder.id,
          amount: upfrontAmount,
          method: upfrontMethod,
          paymentType: upfrontType,
          recordedBy: session.userId,
          paidAt: now,
          clientUuid: input.initialPaymentClientUuid ?? null,
        })
        .returning();
      createdPayments.push(payRow);
    }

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
      order: {
        ...createdOrder,
        isLate: isOrderLate(createdOrder, now),
      },
      items: createdItems,
      payments: createdPayments,
      idempotentReplay: false,
    };
  });
}

/**
 * Mengubah status order dengan aturan US-6 & US-7:
 * - Alur 6 tahap (diterima -> dicuci -> dikeringkan -> disetrika -> siap_diambil -> sudah_diambil)
 * - Boleh melewati disetrika dari dikeringkan untuk layanan tanpa setrika
 * - Mundur status wajib alasan & hanya oleh owner
 * - Transisi ke sudah_diambil saat masih ada sisa tagihan ditolak kecuali ada konfirmasi eksplisit tercatat oleh kasir/owner
 * - Setiap perubahan tercatat di order_status_history
 */
export async function transitionOrderStatus(
  session: TenantSession,
  orderId: string,
  input: TransitionStatusInput
) {
  const db = getDb();
  const tenantId = session.tenantId;

  const existing = await session.scope.findById(orders, orderId);
  if (!existing) {
    throw new OrderDomainError("Order tidak ditemukan di outlet ini.", 404, "ORDER_NOT_FOUND");
  }

  // Idempotency offline berbasis (tenant_id, client_uuid) di order_status_history
  if (input.clientUuid) {
    const replayed = await session.scope.findMany(
      orderStatusHistory,
      eq(orderStatusHistory.clientUuid, input.clientUuid)
    );
    if (replayed[0]) {
      const history = await db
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
        .where(
          and(eq(orderStatusHistory.tenantId, tenantId), eq(orderStatusHistory.orderId, orderId))
        )
        .orderBy(desc(orderStatusHistory.changedAt));

      return {
        order: {
          ...existing,
          isLate: isOrderLate(existing),
        },
        historyEntry: replayed[0],
        history: history.map((h) => ({ ...h, isConflict: Boolean(h.conflictNote) })),
        idempotentReplay: true,
        conflictResolved: Boolean(replayed[0].conflictNote),
      };
    }
  }

  const now = new Date();
  const trimmedReason = input.reason?.trim() || null;

  // Konflik status offline (PRD §7): jika perangkat offline mengirim status yang sudah terlewati
  // oleh perangkat lain di server (tanpa alasan mundur owner), transisi sah terakhir di server
  // tetap menang dan riwayat menyimpan keduanya dengan penanda eksplisit konflik tidak diterapkan.
  const isOfflineSuperseded =
    input.source === "offline" &&
    !trimmedReason &&
    getStageIndex(existing.currentStatus) >= 0 &&
    getStageIndex(input.toStatus) >= 0 &&
    getStageIndex(input.toStatus) <= getStageIndex(existing.currentStatus);

  if (isOfflineSuperseded) {
    const conflictNote = `${OFFLINE_STATUS_CONFLICT_REASON}: perangkat mengirim "${input.toStatus}", status server tetap "${existing.currentStatus}".`;
    const [historyEntry] = await db
      .insert(orderStatusHistory)
      .values({
        tenantId,
        orderId,
        fromStatus: existing.currentStatus,
        toStatus: input.toStatus,
        changedBy: session.userId,
        changedAt: now,
        source: "offline",
        reason: OFFLINE_STATUS_CONFLICT_REASON,
        clientUuid: input.clientUuid ?? null,
        conflictNote,
      })
      .returning();

    const history = await db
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
      .where(
        and(eq(orderStatusHistory.tenantId, tenantId), eq(orderStatusHistory.orderId, orderId))
      )
      .orderBy(desc(orderStatusHistory.changedAt));

    return {
      order: {
        ...existing,
        isLate: isOrderLate(existing, now),
      },
      historyEntry,
      history: history.map((h) => ({ ...h, isConflict: Boolean(h.conflictNote) })),
      idempotentReplay: false,
      conflictResolved: true,
    };
  }

  const validation = validateStatusTransition({
    fromStatus: existing.currentStatus,
    toStatus: input.toStatus,
    role: session.role,
    remainingBalance: existing.remainingBalance,
    reason: input.reason,
    confirmUnpaidPickup: input.confirmUnpaidPickup,
  });

  if (!validation.ok) {
    throw new OrderDomainError(
      validation.error ?? "Transisi status tidak valid.",
      validation.status ?? 400,
      validation.code ?? "INVALID_STATUS_TRANSITION"
    );
  }

  return await db.transaction(async (tx) => {
    const updatePayload: Record<string, unknown> = {
      currentStatus: input.toStatus,
      updatedAt: now,
    };

    if (validation.requiresUnpaidConfirmationRecord) {
      updatePayload.unpaidPickupConfirmed = true;
      updatePayload.unpaidPickupConfirmedBy = session.userId;
      updatePayload.unpaidPickupConfirmedAt = now;
      updatePayload.unpaidPickupReason = trimmedReason;
    }

    const [updatedOrder] = await tx
      .update(orders)
      .set(updatePayload)
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
      .returning();

    const [historyEntry] = await tx
      .insert(orderStatusHistory)
      .values({
        tenantId,
        orderId,
        fromStatus: existing.currentStatus,
        toStatus: input.toStatus,
        changedBy: session.userId,
        changedAt: now,
        source: input.source ?? "online",
        reason: trimmedReason,
        clientUuid: input.clientUuid ?? null,
      })
      .returning();

    const history = await tx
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
      .where(
        and(eq(orderStatusHistory.tenantId, tenantId), eq(orderStatusHistory.orderId, orderId))
      )
      .orderBy(desc(orderStatusHistory.changedAt));

    return {
      order: {
        ...updatedOrder,
        isLate: isOrderLate(updatedOrder, now),
      },
      historyEntry,
      history: history.map((h) => ({ ...h, isConflict: Boolean(h.conflictNote) })),
      idempotentReplay: false,
      conflictResolved: false,
    };
  });
}

/**
 * Mencatat pembayaran manual (tunai / transfer / qris_statis) secara atomik
 * dan menghitung ulang sisa tagihan dari penjumlahan seluruh pembayaran terverifikasi:
 *   remaining_balance = total - SUM(payments.amount WHERE conflict_flag = false)
 *
 * Untuk mode offline (PRD §7): konflik pembayaran (order sudah lunas atau nominal melebihi sisa)
 * TIDAK menimpa pembayaran yang sudah ada, melainkan masuk sebagai catatan terpisah
 * dengan conflict_flag = true untuk diverifikasi owner.
 */
export async function recordOrderPayment(
  session: TenantSession,
  input: RecordPaymentInput
) {
  const db = getDb();
  const tenantId = session.tenantId;

  const order = await session.scope.findById(orders, input.orderId);
  if (!order) {
    throw new OrderDomainError("Order tidak ditemukan di outlet ini.", 404, "ORDER_NOT_FOUND");
  }

  if (order.currentStatus === "dibatalkan") {
    throw new OrderDomainError(
      "Tidak dapat mencatat pembayaran untuk order yang sudah dibatalkan.",
      400,
      "ORDER_CANCELLED"
    );
  }

  if (input.clientUuid) {
    const existingByUuid = await session.scope.findMany(
      payments,
      eq(payments.clientUuid, input.clientUuid)
    );
    if (existingByUuid[0]) {
      const allOrderPayments = await session.scope.findMany(
        payments,
        eq(payments.orderId, order.id)
      );
      const paidTotal = allOrderPayments
        .filter((p) => !p.conflictFlag)
        .reduce((sum, p) => sum + p.amount, 0);
      return {
        payment: existingByUuid[0],
        paidTotal,
        remainingBalance: order.remainingBalance,
        paymentStatus:
          order.remainingBalance === 0 ? "lunas" : paidTotal > 0 ? "dp" : "belum_bayar",
        idempotentReplay: true,
        conflictRecorded: existingByUuid[0].conflictFlag,
      };
    }
  }

  const amount = Math.round(input.amount);
  if (amount <= 0) {
    throw new OrderDomainError(
      "Nominal pembayaran harus lebih dari Rp0.",
      400,
      "INVALID_PAYMENT_AMOUNT"
    );
  }

  const now = new Date();
  const isConflict = order.remainingBalance === 0 || amount > order.remainingBalance;

  if (isConflict) {
    if (input.source === "offline") {
      // PRD §7: Konflik pembayaran tidak pernah ditimpa otomatis -> simpan sebagai catatan terpisah untuk verifikasi owner
      const conflictNote =
        order.remainingBalance === 0
          ? "Konflik pembayaran offline: order sudah lunas di server. Dicatat terpisah untuk verifikasi owner."
          : `Konflik pembayaran offline: nominal Rp${amount.toLocaleString("id-ID")} melebihi sisa tagihan Rp${order.remainingBalance.toLocaleString("id-ID")}. Dicatat terpisah untuk verifikasi owner.`;

      const [flagged] = await db
        .insert(payments)
        .values({
          tenantId,
          orderId: order.id,
          amount,
          method: input.method,
          paymentType: input.paymentType,
          recordedBy: session.userId,
          paidAt: now,
          clientUuid: input.clientUuid ?? null,
          conflictFlag: true,
          conflictNote,
        })
        .returning();

      const verifiedPayments = await session.scope.findMany(
        payments,
        and(eq(payments.orderId, order.id), eq(payments.conflictFlag, false))
      );
      const paidTotal = verifiedPayments.reduce((sum, p) => sum + p.amount, 0);

      return {
        payment: flagged,
        paidTotal,
        remainingBalance: order.remainingBalance,
        paymentStatus:
          order.remainingBalance === 0 ? "lunas" : paidTotal > 0 ? "dp" : "belum_bayar",
        idempotentReplay: false,
        conflictRecorded: true,
      };
    }

    if (order.remainingBalance === 0) {
      throw new OrderDomainError("Order ini sudah lunas.", 400, "ORDER_ALREADY_PAID");
    }
    throw new OrderDomainError(
      `Nominal pembayaran (Rp${amount.toLocaleString("id-ID")}) melebihi sisa tagihan (Rp${order.remainingBalance.toLocaleString("id-ID")}).`,
      400,
      "PAYMENT_EXCEEDS_REMAINING"
    );
  }

  return await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(payments)
      .values({
        tenantId,
        orderId: order.id,
        amount,
        method: input.method,
        paymentType: input.paymentType,
        recordedBy: session.userId,
        paidAt: now,
        clientUuid: input.clientUuid ?? null,
        conflictFlag: false,
      })
      .returning();

    const allPayments = await tx
      .select({ amount: payments.amount, conflictFlag: payments.conflictFlag })
      .from(payments)
      .where(and(eq(payments.tenantId, tenantId), eq(payments.orderId, order.id)));

    const paidTotal = allPayments
      .filter((p) => !p.conflictFlag)
      .reduce((sum, p) => sum + p.amount, 0);
    const nextRemaining = Math.max(0, order.total - paidTotal);

    await tx
      .update(orders)
      .set({
        remainingBalance: nextRemaining,
        updatedAt: now,
      })
      .where(and(eq(orders.tenantId, tenantId), eq(orders.id, order.id)));

    return {
      payment: created,
      paidTotal,
      remainingBalance: nextRemaining,
      paymentStatus: nextRemaining === 0 ? "lunas" : paidTotal > 0 ? "dp" : "belum_bayar",
      idempotentReplay: false,
      conflictRecorded: false,
    };
  });
}

export function stripOrderFinancialFields<T extends Record<string, unknown>>(order: T) {
  return {
    id: order.id,
    tenantId: order.tenantId,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
    customerName: order.customerName,
    currentStatus: order.currentStatus,
    estimatedCompletionAt: order.estimatedCompletionAt,
    isLate: order.isLate,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
