import { NextResponse } from "next/server";
import { z } from "zod";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import {
  createTenantOrder,
  OrderDomainError,
  recordOrderPayment,
  transitionOrderStatus,
} from "@/lib/orders";
import { isTenantModuleActive, MODULE_INACTIVE_MESSAGE } from "@/lib/subscription-guard";

const syncCreateOrderOp = z.object({
  type: z.literal("create_order"),
  payload: z.object({
    clientUuid: z.string().uuid("clientUuid harus berupa UUID valid"),
    customerId: z.string().uuid("customerId harus berupa UUID valid"),
    items: z
      .array(
        z.object({
          serviceId: z.string().uuid(),
          quantity: z.number().positive(),
        })
      )
      .min(1),
    discount: z.number().int().min(0).optional(),
    discountType: z.enum(["nominal", "persen"]).optional(),
    discountValue: z.number().int().min(0).optional(),
    extraFee: z.number().int().min(0).optional(),
    extraFeeNote: z.string().trim().max(200).nullable().optional(),
    estimatedCompletionAt: z.string().datetime().nullable().optional(),
    paymentMode: z.enum(["dp", "lunas", "bayar_saat_ambil"]).optional(),
    initialPaymentAmount: z.number().int().min(0).optional(),
    initialPaymentMethod: z.enum(["tunai", "transfer", "qris_statis"]).optional(),
    initialPaymentClientUuid: z.string().uuid().optional(),
  }),
});

const syncUpdateStatusOp = z.object({
  type: z.literal("update_status"),
  payload: z.object({
    clientUuid: z.string().uuid("clientUuid harus berupa UUID valid"),
    orderId: z.string().uuid("orderId harus berupa UUID valid"),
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
  }),
});

const syncRecordPaymentOp = z.object({
  type: z.literal("record_payment"),
  payload: z.object({
    clientUuid: z.string().uuid("clientUuid harus berupa UUID valid"),
    orderId: z.string().uuid("orderId harus berupa UUID valid"),
    amount: z.number().int().positive(),
    method: z.enum(["tunai", "transfer", "qris_statis"]),
    paymentType: z.enum(["dp", "pelunasan", "penuh"]),
  }),
});

const syncBatchSchema = z.object({
  operations: z
    .array(z.discriminatedUnion("type", [syncCreateOrderOp, syncUpdateStatusOp, syncRecordPaymentOp]))
    .min(1)
    .max(50),
});

function containsNestedTenantId(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsNestedTenantId(item));
  }
  const rec = value as Record<string, unknown>;
  if ("tenant_id" in rec || "tenantId" in rec) return true;
  return Object.values(rec).some((v) => containsNestedTenantId(v));
}

/**
 * Endpoint sinkronisasi antrean offline penuh (Sprint 4 — US-11).
 * Menegakkan:
 * - tenant_id selalu dari sesi login (menolak tenant_id/tenantId di payload mana pun)
 * - Idempotency penuh pada (tenant_id, client_uuid) untuk order, status, dan pembayaran
 * - Konflik status: transisi sah terakhir di server menang, riwayat menyimpan keduanya (source: 'offline')
 * - Konflik pembayaran: tidak ditimpa otomatis, masuk catatan terpisah (conflict_flag = true) untuk verifikasi owner
 * - Staf produksi hanya boleh menyinkronkan update_status (ditolak untuk create_order & record_payment)
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const clientTenantErr = rejectClientTenantIdParam(req, body);
  if (clientTenantErr) return clientTenantErr;
  if (containsNestedTenantId(body)) {
    return NextResponse.json(
      {
        error:
          "Kolom tenant_id pada operasi sinkronisasi ditolak. Identitas tenant selalu diambil dari sesi login.",
        code: "CLIENT_TENANT_ID_FORBIDDEN",
      },
      { status: 400 }
    );
  }

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir", "staf_produksi"],
    resourceLabel: "sinkronisasi antrean offline",
    allowWhenModuleInactive: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = syncBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Payload sinkronisasi tidak valid." },
      { status: 400 }
    );
  }

  const laundryActive = await isTenantModuleActive(auth.session.tenantId, "laundry");

  const results: Array<{
    type: "create_order" | "update_status" | "record_payment";
    clientUuid: string;
    status: "created" | "updated" | "idempotent_replay" | "conflict_recorded" | "rejected";
    orderId?: string;
    paymentId?: string;
    tenantId?: string;
    code?: string;
    error?: string;
  }> = [];

  for (const op of parsed.data.operations) {
    if (!laundryActive) {
      results.push({
        type: op.type,
        clientUuid: op.payload.clientUuid,
        status: "rejected",
        code: "MODULE_INACTIVE",
        error: MODULE_INACTIVE_MESSAGE,
      });
      continue;
    }

    if (
      auth.session.role === "staf_produksi" &&
      (op.type === "create_order" || op.type === "record_payment")
    ) {
      results.push({
        type: op.type,
        clientUuid: op.payload.clientUuid,
        status: "rejected",
        code: "FORBIDDEN_ROLE",
        error: "Staf produksi tidak diperbolehkan menyinkronkan pembuatan order atau pembayaran.",
      });
      continue;
    }

    try {
      if (op.type === "create_order") {
        const res = await createTenantOrder(auth.session, {
          ...op.payload,
          source: "offline",
        });
        results.push({
          type: op.type,
          clientUuid: op.payload.clientUuid,
          status: res.idempotentReplay ? "idempotent_replay" : "created",
          orderId: res.order.id,
          paymentId: res.payments[0]?.id,
          tenantId: res.order.tenantId,
        });
      } else if (op.type === "update_status") {
        const res = await transitionOrderStatus(auth.session, op.payload.orderId, {
          toStatus: op.payload.toStatus,
          reason: op.payload.reason,
          confirmUnpaidPickup: op.payload.confirmUnpaidPickup,
          clientUuid: op.payload.clientUuid,
          source: "offline",
        });
        results.push({
          type: op.type,
          clientUuid: op.payload.clientUuid,
          status: res.idempotentReplay
            ? "idempotent_replay"
            : res.conflictResolved
              ? "conflict_recorded"
              : "updated",
          orderId: res.order.id,
          tenantId: res.order.tenantId,
        });
      } else if (op.type === "record_payment") {
        const res = await recordOrderPayment(auth.session, {
          orderId: op.payload.orderId,
          amount: op.payload.amount,
          method: op.payload.method,
          paymentType: op.payload.paymentType,
          clientUuid: op.payload.clientUuid,
          source: "offline",
        });
        results.push({
          type: op.type,
          clientUuid: op.payload.clientUuid,
          status: res.idempotentReplay
            ? "idempotent_replay"
            : res.conflictRecorded
              ? "conflict_recorded"
              : "created",
          orderId: op.payload.orderId,
          paymentId: res.payment.id,
          tenantId: auth.session.tenantId,
        });
      }
    } catch (err) {
      results.push({
        type: op.type,
        clientUuid: op.payload.clientUuid,
        status: "rejected",
        code: err instanceof OrderDomainError ? err.code : "SYNC_ERROR",
        error: err instanceof OrderDomainError ? err.message : "Gagal menyinkronkan operasi.",
      });
    }
  }

  return NextResponse.json({ results });
}
