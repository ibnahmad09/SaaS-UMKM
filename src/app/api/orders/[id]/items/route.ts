import { NextResponse } from "next/server";
import { z } from "zod";
import { orderItems, orders, services } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid();

const addItemSchema = z.object({
  serviceId: z.string().uuid("ID layanan tidak valid"),
  quantity: z.number().positive("Kuantitas harus lebih dari 0"),
});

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
    resourceLabel: "penambahan item order",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const parsed = addItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data item tidak valid." },
      { status: 400 }
    );
  }

  // Validasi order milik tenant sesi (menolak relasi lintas tenant)
  const order = await auth.session.scope.findById(orders, id);
  if (!order) {
    return NextResponse.json({ error: "Order tidak ditemukan di outlet ini." }, { status: 404 });
  }

  // Validasi service milik tenant sesi (menolak relasi lintas tenant)
  const svc = await auth.session.scope.findById(services, parsed.data.serviceId);
  if (!svc) {
    return NextResponse.json({ error: "Layanan tidak ditemukan di outlet ini." }, { status: 404 });
  }

  if (svc.type === "kiloan" && svc.minWeightKg !== null && parsed.data.quantity < Number(svc.minWeightKg)) {
    return NextResponse.json(
      { error: `Berat minimal untuk layanan "${svc.name}" adalah ${Number(svc.minWeightKg)} kg.` },
      { status: 400 }
    );
  }

  const subtotal = Math.round(svc.price * parsed.data.quantity);
  const createdItem = await auth.session.scope.insert(orderItems, {
    orderId: order.id,
    serviceId: svc.id,
    serviceNameSnapshot: svc.name,
    serviceTypeSnapshot: svc.type,
    unitSnapshot: svc.unit,
    unitPriceSnapshot: svc.price,
    quantity: parsed.data.quantity.toFixed(2),
    subtotal,
  });

  const nextSubtotal = order.subtotal + subtotal;
  const nextTotal = Math.max(0, nextSubtotal - order.discount + order.extraFee);
  const delta = nextTotal - order.total;
  const nextRemaining = Math.max(0, order.remainingBalance + delta);

  const updatedOrder = await auth.session.scope.updateById(orders, order.id, {
    subtotal: nextSubtotal,
    total: nextTotal,
    remainingBalance: nextRemaining,
    updatedAt: new Date(),
  });

  return NextResponse.json(
    {
      item: {
        ...createdItem,
        quantity: Number(createdItem.quantity),
      },
      order: updatedOrder,
    },
    { status: 201 }
  );
}
