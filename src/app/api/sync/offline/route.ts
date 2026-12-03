import { NextResponse } from "next/server";
import { z } from "zod";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { createTenantOrder, OrderDomainError } from "@/lib/orders";

const syncOrderPayloadSchema = z.object({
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
  extraFee: z.number().int().min(0).optional(),
  extraFeeNote: z.string().trim().max(200).nullable().optional(),
});

const syncBatchSchema = z.object({
  operations: z
    .array(
      z.object({
        type: z.literal("create_order"),
        payload: syncOrderPayloadSchema,
      })
    )
    .min(1)
    .max(50),
});

/**
 * Fondasi endpoint sinkronisasi offline (Sprint 1).
 * Menegakkan:
 * - tenant_id selalu dari sesi login (tidak pernah dari antrean perangkat)
 * - idempotency (tenant_id, client_uuid): kirim ulang tidak menggandakan order
 * - isolasi lintas tenant walau client_uuid bertabrakan antar tenant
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

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "sinkronisasi antrean offline",
  });
  if (!auth.ok) return auth.response;

  const parsed = syncBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Payload sinkronisasi tidak valid." },
      { status: 400 }
    );
  }

  const results: Array<{
    clientUuid: string;
    status: "created" | "idempotent_replay" | "rejected";
    orderId?: string;
    tenantId?: string;
    error?: string;
  }> = [];

  for (const op of parsed.data.operations) {
    try {
      const res = await createTenantOrder(auth.session, {
        ...op.payload,
        source: "offline",
      });
      results.push({
        clientUuid: op.payload.clientUuid,
        status: res.idempotentReplay ? "idempotent_replay" : "created",
        orderId: res.order.id,
        tenantId: res.order.tenantId,
      });
    } catch (err) {
      results.push({
        clientUuid: op.payload.clientUuid,
        status: "rejected",
        error: err instanceof OrderDomainError ? err.message : "Gagal menyinkronkan operasi.",
      });
    }
  }

  return NextResponse.json({ results });
}
