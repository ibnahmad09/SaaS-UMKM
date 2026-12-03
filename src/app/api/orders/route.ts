import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { orderItems, orders } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import {
  createTenantOrder,
  OrderDomainError,
  stripOrderFinancialFields,
} from "@/lib/orders";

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
  extraFee: z.number().int().min(0).optional(),
  extraFeeNote: z.string().trim().max(200).nullable().optional(),
  clientUuid: z.string().uuid().optional(),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir", "staf_produksi"],
    resourceLabel: "daftar order",
  });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = await db
    .select()
    .from(orders)
    .where(auth.session.scope.whereTenant(orders))
    .orderBy(desc(orders.createdAt));

  // US-2: Staf produksi tidak boleh melihat data nominal/keuangan order
  if (auth.session.role === "staf_produksi") {
    return NextResponse.json({
      orders: rows.map((row) => stripOrderFinancialFields(row)),
    });
  }

  return NextResponse.json({ orders: rows });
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
  const items = await auth.session.scope.findMany(orderItems, eq(orderItems.tenantId, auth.session.tenantId));
  return new NextResponse(null, { status: 200, headers: { "x-item-count": String(items.length) } });
}
