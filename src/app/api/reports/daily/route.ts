import { and, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  customers,
  expenses,
  orders,
  orderStatusHistory,
  payments,
  tenants,
  users,
} from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { getLocalDateIso, getLocalDayUtcRange, isOrderLate } from "@/lib/operating-hours";
import {
  assertReportDateWithinPlanWindow,
  getTenantPlanEntitlements,
  PlanEnforcementError,
} from "@/lib/subscription-guard";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * US-10 & PRD F10: Laporan Harian per tenant.
 * - Staf produksi DITOLAK (403) di server
 * - Kasir hanya menerima ringkasan jumlah order (tanpa angka keuangan)
 * - Owner menerima ringkasan lengkap: order masuk/selesai hari itu, penerimaan per metode
 *   (tunai/transfer/qris_statis), total omzet, total pengeluaran hari itu, angka bersih,
 *   dan daftar order belum lunas beserta total piutang berjalan.
 */
export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "laporan harian dan keuangan",
  });
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const db = getDb();

  const [tenantRow] = await db
    .select({ operatingHours: tenants.operatingHours })
    .from(tenants)
    .where(eq(tenants.id, session.tenantId))
    .limit(1);

  const url = new URL(req.url);
  const dateParam = url.searchParams.get("date")?.trim();
  const todayIso = getLocalDateIso(new Date(), tenantRow?.operatingHours);
  const reportDate = dateParam || todayIso;
  if (!DATE_REGEX.test(reportDate)) {
    return NextResponse.json(
      { error: "Format parameter date harus YYYY-MM-DD." },
      { status: 400 }
    );
  }

  // Penegakan jendela laporan mengikuti paket (Gratis: 7 hari, Dasar: 90 hari, Tumbuh/Pro: tanpa batas)
  const entitlements = await getTenantPlanEntitlements(session.tenantId);
  try {
    assertReportDateWithinPlanWindow(reportDate, todayIso, entitlements.effectivePlan);
  } catch (err) {
    if (err instanceof PlanEnforcementError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    throw err;
  }

  const { startUtc, endUtc } = getLocalDayUtcRange(reportDate, tenantRow?.operatingHours);

  const [dayOrders, allTenantOrders, readyHistoryRows] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(
        and(
          session.scope.whereTenant(orders),
          gte(orders.createdAt, startUtc),
          lt(orders.createdAt, endUtc)
        )
      ),
    db
      .select({
        order: orders,
        customerName: customers.name,
        customerWhatsapp: customers.whatsapp,
      })
      .from(orders)
      .innerJoin(
        customers,
        and(eq(orders.customerId, customers.id), eq(orders.tenantId, customers.tenantId))
      )
      .where(session.scope.whereTenant(orders))
      .orderBy(desc(orders.createdAt)),
    // Penyelesaian produksi terpisah: jumlah order unik yang mencapai status siap_diambil pada tanggal laporan
    db
      .select({ orderId: orderStatusHistory.orderId })
      .from(orderStatusHistory)
      .where(
        and(
          session.scope.whereTenant(orderStatusHistory),
          eq(orderStatusHistory.toStatus, "siap_diambil"),
          isNull(orderStatusHistory.conflictNote),
          gte(orderStatusHistory.changedAt, startUtc),
          lt(orderStatusHistory.changedAt, endUtc)
        )
      ),
  ]);

  const ordersCreatedCount = dayOrders.filter((o) => o.currentStatus !== "dibatalkan").length;
  const readyTodayCount = new Set(readyHistoryRows.map((r) => r.orderId)).size;
  const completedTodayCount = allTenantOrders.filter(
    (r) =>
      r.order.currentStatus === "sudah_diambil" &&
      r.order.updatedAt >= startUtc &&
      r.order.updatedAt < endUtc
  ).length;
  const inProgressOrdersCount = allTenantOrders.filter(
    (r) => r.order.currentStatus !== "sudah_diambil" && r.order.currentStatus !== "dibatalkan"
  ).length;

  // F2: Kasir hanya boleh melihat ringkasan jumlah order (tanpa angka keuangan)
  if (session.role === "kasir") {
    return NextResponse.json({
      scope: "order_summary_only",
      date: reportDate,
      ordersCreatedCount,
      readyTodayCount,
      completedOrdersCount: completedTodayCount,
      inProgressOrdersCount,
      totalOrders: allTenantOrders.length,
    });
  }

  const [dayPayments, dayExpenses] = await Promise.all([
    db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        amount: payments.amount,
        method: payments.method,
        paymentType: payments.paymentType,
        paidAt: payments.paidAt,
        conflictFlag: payments.conflictFlag,
        recordedByName: users.name,
      })
      .from(payments)
      .innerJoin(
        users,
        and(eq(payments.recordedBy, users.id), eq(payments.tenantId, users.tenantId))
      )
      .where(
        and(
          session.scope.whereTenant(payments),
          gte(payments.paidAt, startUtc),
          lt(payments.paidAt, endUtc)
        )
      )
      .orderBy(desc(payments.paidAt)),
    db
      .select({
        id: expenses.id,
        expenseDate: expenses.expenseDate,
        category: expenses.category,
        description: expenses.description,
        amount: expenses.amount,
        recordedBy: expenses.recordedBy,
        recordedByName: users.name,
        createdAt: expenses.createdAt,
      })
      .from(expenses)
      .innerJoin(
        users,
        and(eq(expenses.recordedBy, users.id), eq(expenses.tenantId, users.tenantId))
      )
      .where(and(session.scope.whereTenant(expenses), eq(expenses.expenseDate, reportDate)))
      .orderBy(desc(expenses.createdAt)),
  ]);

  const paymentsByMethod = {
    tunai: 0,
    transfer: 0,
    qris_statis: 0,
  };
  for (const p of dayPayments) {
    if (!p.conflictFlag) {
      paymentsByMethod[p.method] += p.amount;
    }
  }

  const omzet =
    paymentsByMethod.tunai + paymentsByMethod.transfer + paymentsByMethod.qris_statis;
  const totalExpenses = dayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netAmount = omzet - totalExpenses;

  const now = new Date();
  const unpaidOrders = allTenantOrders
    .filter((r) => r.order.remainingBalance > 0 && r.order.currentStatus !== "dibatalkan")
    .map((r) => ({
      id: r.order.id,
      orderNumber: r.order.orderNumber,
      customerName: r.customerName,
      customerWhatsapp: r.customerWhatsapp,
      currentStatus: r.order.currentStatus,
      total: r.order.total,
      remainingBalance: r.order.remainingBalance,
      estimatedCompletionAt: r.order.estimatedCompletionAt,
      isLate: isOrderLate(r.order, now),
      createdAt: r.order.createdAt,
    }));

  const totalUnpaid = unpaidOrders.reduce((sum, o) => sum + o.remainingBalance, 0);

  return NextResponse.json({
    scope: "full_financial",
    date: reportDate,
    effectivePlan: entitlements.effectivePlan,
    csvExportAllowed: entitlements.planSpec.csvExport,
    reportWindowDays: entitlements.planSpec.reportWindowDays,
    ordersCreatedCount,
    readyTodayCount,
    completedOrdersCount: completedTodayCount,
    inProgressOrdersCount,
    paymentsCount: dayPayments.length,
    paymentsByMethod,
    omzet,
    totalExpenses,
    netAmount,
    unpaidOrdersCount: unpaidOrders.length,
    totalUnpaid,
    unpaidOrders,
    expenses: dayExpenses,
  });
}
