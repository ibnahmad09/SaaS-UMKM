import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { customers, notificationLogs, orders, users } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { buildWhatsappOneTap } from "@/lib/whatsapp-templates";

const uuidSchema = z.string().uuid();

const whatsappClickSchema = z.object({
  templateType: z.enum(["order_diterima", "siap_diambil", "pengingat_belum_lunas"]),
});

function resolvePublicBaseUrl(req: Request): string {
  const configured = process.env.APP_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const url = new URL(req.url);
  return `${url.protocol}//${url.host}`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "riwayat klik WhatsApp order",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const order = await auth.session.scope.findById(orders, id);
  if (!order) {
    return NextResponse.json({ error: "Order tidak ditemukan di outlet ini." }, { status: 404 });
  }

  const db = getDb();
  const logs = await db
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
    .orderBy(desc(notificationLogs.clickedAt));

  return NextResponse.json({ logs });
}

/**
 * US-9 & PRD §8: Template WhatsApp satu-ketuk (bukan pengiriman otomatis).
 * Menyiapkan tautan wa.me berisi data order & tautan lacak publik, lalu mencatat klik di notification_logs.
 */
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
    resourceLabel: "notifikasi WhatsApp satu-ketuk",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Order tidak ditemukan." }, { status: 404 });
  }

  const parsed = whatsappClickSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Jenis template WhatsApp tidak valid." },
      { status: 400 }
    );
  }

  const order = await auth.session.scope.findById(orders, id);
  if (!order) {
    return NextResponse.json({ error: "Order tidak ditemukan di outlet ini." }, { status: 404 });
  }

  const customer = await auth.session.scope.findById(customers, order.customerId);
  if (!customer) {
    return NextResponse.json({ error: "Data pelanggan order tidak ditemukan." }, { status: 404 });
  }

  const baseUrl = resolvePublicBaseUrl(req);
  const trackingUrl = `${baseUrl}/lacak/${order.publicTrackingToken}`;

  const { message, waMeUrl } = buildWhatsappOneTap({
    templateType: parsed.data.templateType,
    customerName: customer.name,
    customerWhatsappNormalized: customer.whatsappNormalized,
    businessName: auth.session.tenant.businessName,
    orderNumber: order.orderNumber,
    currentStatus: order.currentStatus,
    total: order.total,
    remainingBalance: order.remainingBalance,
    estimatedCompletionAt: order.estimatedCompletionAt,
    trackingUrl,
  });

  const createdLog = await auth.session.scope.insert(notificationLogs, {
    orderId: order.id,
    customerId: customer.id,
    templateType: parsed.data.templateType,
    channel: "whatsapp_klik",
    clickedBy: auth.session.userId,
    clickedAt: new Date(),
  });

  return NextResponse.json(
    {
      log: {
        ...createdLog,
        clickedByName: auth.session.userName,
      },
      templateType: parsed.data.templateType,
      channel: "whatsapp_klik",
      message,
      waMeUrl,
      trackingUrl,
      disclaimer:
        "Tautan WhatsApp siap dibuka (satu-ketuk). Kasir menekan tombol kirim sendiri di WhatsApp; aplikasi mencatat klik, bukan status pesan terkirim otomatis.",
    },
    { status: 201 }
  );
}
