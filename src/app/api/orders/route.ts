import { and, desc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { customers, orderItems, orders, payments, type OrderStatus } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { isOrderLate } from "@/lib/operating-hours";
import {
  createTenantOrder,
  OrderDomainError,
  stripOrderFinancialFields,
} from "@/lib/orders";
import { normalizeIndonesianWhatsapp } from "@/lib/whatsapp";

const createOrderSchema = z.object({
  customerId: z.string().uuid("ID pelanggan tidak valid"),
  items: z
    .array(
      z.object({
        serviceId: z.string().uuid("ID layanan tidak valid"),
        quantity: z.number().positive("Kuantitas harus lebih dari 0"),
      })
    )
    .min(1, "Minimal 1 item layanan"),
  discount: z.number().int().min(0).optional(),
  discountType: z.enum(["nominal", "persen"]).optional(),
  discountValue: z.number().int().min(0).optional(),
  extraFee: z.number().int().min(0).optional(),
  extraFeeNote: z.string().trim().max(200).nullable().optional(),
  estimatedCompletionAt: z.string().datetime().nullable().optional(),
  paymentMode: z.enum(["dp", "lunas", "bayar_saat_ambil"]).optional(),
  initialPaymentAmount: z.number().int().min(0).optional(),
  initialPaymentMethod: z.enum(["tunai", "transfer", "qris_statis"]).optional(),
  clientUuid: z.string().uuid().optional(),
});

const VALID_STATUSES = new Set<OrderStatus>([
  "diterima",
  "dicuci",
  "dikeringkan",
  "disetrika",
  "siap_diambil",
  "sudah_diambil",
  "dibatalkan",
]);

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir", "staf_produksi"],
    resourceLabel: "daftar order",
  });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status")?.trim() ?? "";
  const q = url.searchParams.get("q")?.trim() ?? "";
  const lateOnly = url.searchParams.get("lateOnly") === "true";
  const unpaidOnly = url.searchParams.get("unpaidOnly") === "true";

  // US-2: Staf produksi tidak boleh menyaring order berdasarkan status keuangan/belum lunas
  if (unpaidOnly && auth.session.role === "staf_produksi") {
    return NextResponse.json(
      { error: "Peran 'staf_produksi' tidak memiliki izin mengakses filter tagihan/keuangan." },
      { status: 403 }
    );
  }

  const db = getDb();
  const conditions = [auth.session.scope.whereTenant(orders)];
  if (statusParam && VALID_STATUSES.has(statusParam as OrderStatus)) {
    conditions.push(eq(orders.currentStatus, statusParam as OrderStatus));
  }
  if (q) {
    const normalizedQ = normalizeIndonesianWhatsapp(q);
    conditions.push(
      or(
        ilike(orders.orderNumber, `%${q}%`),
        ilike(customers.name, `%${q}%`),
        ilike(customers.whatsapp, `%${q}%`),
        ...(normalizedQ ? [ilike(customers.whatsappNormalized, `%${normalizedQ}%`)] : [])
      )!
    );
  }

  const rows = await db
    .select({
      order: orders,
      customerName: customers.name,
      customerWhatsapp: customers.whatsapp,
      customerNotes: customers.notes,
    })
    .from(orders)
    .innerJoin(
      customers,
      and(eq(orders.customerId, customers.id), eq(orders.tenantId, customers.tenantId))
    )
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt));

  const now = new Date();
  const enriched = rows
    .map((r) => ({
      ...r.order,
      customerName: r.customerName,
      customerWhatsapp: auth.session.role === "staf_produksi" ? undefined : r.customerWhatsapp,
      customerNotes: r.customerNotes,
      isLate: isOrderLate(r.order, now),
    }))
    .filter((o) => {
      if (lateOnly && !o.isLate) return false;
      if (unpaidOnly && o.remainingBalance <= 0) return false;
      return true;
    });

  // US-2: Staf produksi tidak boleh melihat data nominal/keuangan order atau penanda konflik pembayaran
  if (auth.session.role === "staf_produksi") {
    return NextResponse.json({
      orders: enriched.map((row) => ({
        ...stripOrderFinancialFields(row),
        customerNotes: row.customerNotes,
      })),
    });
  }

  // Penanda konflik pembayaran offline (conflict_flag = true) per order agar terlihat owner/kasir
  const conflictPaymentRows = await db
    .select({ orderId: payments.orderId })
    .from(payments)
    .where(and(auth.session.scope.whereTenant(payments), eq(payments.conflictFlag, true)));

  const conflictCountByOrder = new Map<string, number>();
  for (const row of conflictPaymentRows) {
    conflictCountByOrder.set(row.orderId, (conflictCountByOrder.get(row.orderId) ?? 0) + 1);
  }

  return NextResponse.json({
    orders: enriched.map((row) => {
      const paymentConflictCount = conflictCountByOrder.get(row.id) ?? 0;
      return {
        ...row,
        hasPaymentConflict: paymentConflictCount > 0,
        paymentConflictCount,
      };
    }),
  });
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

  // F2: Staf produksi tidak boleh membuat order
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "pembuatan order",
  });
  if (!auth.ok) return auth.response;

  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data order tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await createTenantOrder(auth.session, parsed.data);
    return NextResponse.json(
      {
        order: result.order,
        items: result.items.map((item) => ({
          ...item,
          quantity: Number(item.quantity),
        })),
        payments: result.payments,
        idempotentReplay: result.idempotentReplay,
      },
      { status: result.idempotentReplay ? 200 : 201 }
    );
  } catch (err) {
    if (err instanceof OrderDomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error("Create order error:", err);
    return NextResponse.json({ error: "Gagal membuat order." }, { status: 500 });
  }
}

export async function HEAD(req: Request) {
  const auth = await requireTenantAuth(req);
  if (!auth.ok) return auth.response;
  const items = await auth.session.scope.findMany(
    orderItems,
    eq(orderItems.tenantId, auth.session.tenantId)
  );
  return new NextResponse(null, { status: 200, headers: { "x-item-count": String(items.length) } });
}
