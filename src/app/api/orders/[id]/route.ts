import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { orderItems, orders } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { stripOrderFinancialFields } from "@/lib/orders";

const uuidSchema = z.string().uuid();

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

  const items = await auth.session.scope.findMany(orderItems, eq(orderItems.orderId, order.id));

  if (auth.session.role === "staf_produksi") {
    return NextResponse.json({
      order: stripOrderFinancialFields(order),
      items: items.map((i) => ({
        id: i.id,
        serviceNameSnapshot: i.serviceNameSnapshot,
        serviceTypeSnapshot: i.serviceTypeSnapshot,
        unitSnapshot: i.unitSnapshot,
        quantity: Number(i.quantity),
      })),
    });
  }

  return NextResponse.json({
    order,
    items: items.map((i) => ({
      ...i,
      quantity: Number(i.quantity),
    })),
  });
}
