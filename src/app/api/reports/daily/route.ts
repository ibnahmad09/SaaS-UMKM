import { NextResponse } from "next/server";
import { expenses, orders, payments } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  // US-2 & Checklist A2: Staf produksi DITOLAK (403) di endpoint laporan harian & keuangan
  // F2: Owner melihat laporan harian & keuangan penuh; Kasir hanya melihat ringkasan jumlah order
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "laporan harian dan keuangan",
  });
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const tenantOrders = await session.scope.findMany(orders);

  if (session.role === "kasir") {
    return NextResponse.json({
      scope: "order_summary_only",
      totalOrders: tenantOrders.length,
      completedOrders: tenantOrders.filter((o) => o.currentStatus === "sudah_diambil").length,
      inProgressOrders: tenantOrders.filter(
        (o) => o.currentStatus !== "sudah_diambil" && o.currentStatus !== "dibatalkan"
      ).length,
    });
  }

  const [tenantPayments, tenantExpenses] = await Promise.all([
    session.scope.findMany(payments),
    session.scope.findMany(expenses),
  ]);

  const omzet = tenantPayments.reduce((sum, p) => sum + p.amount, 0);
  const totalExpenses = tenantExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalUnpaid = tenantOrders.reduce((sum, o) => sum + o.remainingBalance, 0);

  return NextResponse.json({
    scope: "full_financial",
    omzet,
    totalOrders: tenantOrders.length,
    completedOrders: tenantOrders.filter((o) => o.currentStatus === "sudah_diambil").length,
    unpaidOrdersCount: tenantOrders.filter((o) => o.remainingBalance > 0).length,
    totalUnpaid,
    totalExpenses,
  });
}
