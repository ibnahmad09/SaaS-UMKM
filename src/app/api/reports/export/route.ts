import { and, desc, eq, gte, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, orders, payments, tenants } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { getLocalDateIso, getLocalDayUtcRange } from "@/lib/operating-hours";
import {
  assertReportDateWithinPlanWindow,
  getTenantPlanEntitlements,
  PlanEnforcementError,
} from "@/lib/subscription-guard";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function csvCell(value: unknown): string {
  const s = String(value ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Addendum Bagian 2: Export CSV mulai paket Dasar ke atas.
 * Tenant Gratis ditolak (403 CSV_EXPORT_REQUIRES_DASAR).
 * Staf produksi & kasir ditolak (403).
 */
export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "ekspor laporan CSV",
  });
  if (!auth.ok) return auth.response;

  const ent = await getTenantPlanEntitlements(auth.session.tenantId);
  if (!ent.planSpec.csvExport) {
    return NextResponse.json(
      {
        error:
          "Ekspor CSV tersedia mulai paket Dasar (Rp49.000/bln). Paket efektif Anda saat ini adalah Gratis.",
        code: "CSV_EXPORT_REQUIRES_DASAR",
      },
      { status: 403 }
    );
  }

  const db = getDb();
  const [tenantRow] = await db
    .select({ operatingHours: tenants.operatingHours })
    .from(tenants)
    .where(eq(tenants.id, auth.session.tenantId))
    .limit(1);

  const url = new URL(req.url);
  const todayIso = getLocalDateIso(new Date(), tenantRow?.operatingHours);
  const fromIso = url.searchParams.get("from")?.trim() || url.searchParams.get("date")?.trim() || todayIso;
  const toIso = url.searchParams.get("to")?.trim() || url.searchParams.get("date")?.trim() || todayIso;

  if (!DATE_REGEX.test(fromIso) || !DATE_REGEX.test(toIso)) {
    return NextResponse.json(
      { error: "Format tanggal from/to harus YYYY-MM-DD." },
      { status: 400 }
    );
  }

  try {
    assertReportDateWithinPlanWindow(fromIso, todayIso, ent.effectivePlan);
  } catch (err) {
    if (err instanceof PlanEnforcementError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    throw err;
  }

  const { startUtc } = getLocalDayUtcRange(fromIso, tenantRow?.operatingHours);
  const { endUtc } = getLocalDayUtcRange(toIso, tenantRow?.operatingHours);

  const [paymentRows, expenseRows] = await Promise.all([
    db
      .select({
        paidAt: payments.paidAt,
        orderNumber: orders.orderNumber,
        amount: payments.amount,
        method: payments.method,
        paymentType: payments.paymentType,
        conflictFlag: payments.conflictFlag,
      })
      .from(payments)
      .innerJoin(
        orders,
        and(eq(payments.orderId, orders.id), eq(payments.tenantId, orders.tenantId))
      )
      .where(
        and(
          auth.session.scope.whereTenant(payments),
          gte(payments.paidAt, startUtc),
          lt(payments.paidAt, endUtc)
        )
      )
      .orderBy(desc(payments.paidAt)),
    db
      .select()
      .from(expenses)
      .where(
        and(
          auth.session.scope.whereTenant(expenses),
          gte(expenses.expenseDate, fromIso),
          lt(expenses.expenseDate, `${toIso}z`)
        )
      )
      .orderBy(desc(expenses.expenseDate)),
  ]);

  const lines: string[] = [
    ["tipe", "tanggal_utc", "referensi", "kategori_atau_metode", "keterangan", "nominal_idr"].join(
      ","
    ),
  ];

  for (const p of paymentRows) {
    if (p.conflictFlag) continue;
    lines.push(
      [
        "PEMBAYARAN",
        p.paidAt.toISOString(),
        p.orderNumber,
        p.method,
        p.paymentType,
        p.amount,
      ]
        .map(csvCell)
        .join(",")
    );
  }

  for (const e of expenseRows) {
    if (e.expenseDate > toIso) continue;
    lines.push(
      ["PENGELUARAN", e.expenseDate, "-", e.category, e.description, -e.amount]
        .map(csvCell)
        .join(",")
    );
  }

  const csvContent = lines.join("\n") + "\n";

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="laporan-${fromIso}-sd-${toIso}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
