"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, BarChart3, Download, Pencil, Plus, Trash2 } from "lucide-react";
import type { OrderStatus, TenantRoleName } from "@/db/schema";
import { ORDER_STATUS_LABELS } from "@/lib/order-status";
import { formatRupiah } from "@/lib/plans";
import { TenantShell } from "@/components/TenantShell";

interface ExpenseRow {
  id: string;
  expenseDate: string;
  category: string;
  description: string;
  amount: number;
  recordedByName: string;
}

interface UnpaidOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  customerWhatsapp: string;
  currentStatus: OrderStatus;
  total: number;
  remainingBalance: number;
  isLate: boolean;
}

interface DailyReportData {
  scope: "full_financial" | "order_summary_only";
  date: string;
  effectivePlan?: string;
  csvExportAllowed?: boolean;
  ordersCreatedCount: number;
  readyTodayCount: number;
  completedOrdersCount: number;
  inProgressOrdersCount: number;
  paymentsCount?: number;
  paymentsByMethod?: {
    tunai: number;
    transfer: number;
    qris_statis: number;
  };
  omzet?: number;
  totalExpenses?: number;
  netAmount?: number;
  unpaidOrdersCount?: number;
  totalUnpaid?: number;
  unpaidOrders?: UnpaidOrderRow[];
  expenses?: ExpenseRow[];
}

interface MeData {
  user: { name: string; role: TenantRoleName };
  tenant: { businessName: string };
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function LaporanHarianPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reportDate, setReportDate] = useState(getTodayIsoLocal);
  const [report, setReport] = useState<DailyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Form pengeluaran harian (Owner only)
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expCategory, setExpCategory] = useState("");
  const [expDescription, setExpDescription] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [savingExpense, setSavingExpense] = useState(false);

  async function loadReport(targetDate: string) {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch("/api/auth/me");
      if (meRes.status === 401) {
        router.push("/login");
        return;
      }
      const meData: MeData = await meRes.json();
      setMe(meData);

      if (meData.user.role !== "owner") {
        setForbidden(true);
        return;
      }

      const res = await fetch(`/api/reports/daily?date=${encodeURIComponent(targetDate)}`);
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const data: DailyReportData = await res.json();
      if (!res.ok) {
        setError((data as unknown as { error?: string }).error ?? "Gagal memuat laporan harian.");
        return;
      }
      setReport(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReport(reportDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportDate]);

  function resetExpenseForm() {
    setEditingExpenseId(null);
    setExpCategory("");
    setExpDescription("");
    setExpAmount("");
  }

  function startEditExpense(exp: ExpenseRow) {
    setEditingExpenseId(exp.id);
    setExpCategory(exp.category);
    setExpDescription(exp.description);
    setExpAmount(String(exp.amount));
    setError(null);
    setFeedback(null);
  }

  async function handleSaveExpense(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSavingExpense(true);
    try {
      const url = editingExpenseId ? `/api/expenses/${editingExpenseId}` : "/api/expenses";
      const method = editingExpenseId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expenseDate: reportDate,
          category: expCategory,
          description: expDescription,
          amount: Math.round(Number(expAmount) || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengeluaran.");
        return;
      }
      setFeedback(data.message ?? "Pengeluaran tersimpan.");
      resetExpenseForm();
      await loadReport(reportDate);
    } finally {
      setSavingExpense(false);
    }
  }

  async function handleDeleteExpense(id: string) {
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/expenses/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menghapus pengeluaran.");
      return;
    }
    setFeedback("Pengeluaran berhasil dihapus.");
    await loadReport(reportDate);
  }

  if (loading && !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat laporan harian...
      </main>
    );
  }

  if (!me) return null;

  return (
    <TenantShell
      businessName={me.tenant.businessName}
      userName={me.user.name}
      role={me.user.role}
    >
      {forbidden ? (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-2xl p-6 text-red-900">
          <h1 className="text-lg font-bold">Akses Ditolak (403)</h1>
          <p className="mt-1 text-sm">
            Laporan keuangan harian dan pencatatan pengeluaran hanya tersedia untuk Pemilik
            (Owner).
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-teal-700" />
                Laporan Harian &amp; Pengeluaran
              </h1>
              <p className="text-xs text-slate-600 mt-1">
                Rekap pembayaran yang diterima dan pengeluaran yang dicatat pada tanggal terpilih.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label htmlFor="report-date" className="block text-[11px] font-medium text-slate-600">
                  Tanggal Laporan
                </label>
                <input
                  id="report-date"
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="mt-0.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium"
                />
              </div>
              {/* Addendum Bagian 2: Tenant Gratis TIDAK melihat tombol export CSV; mulai Dasar ke atas */}
              {report?.csvExportAllowed && (
                <a
                  href={`/api/reports/export?date=${encodeURIComponent(reportDate)}`}
                  download
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  Ekspor CSV
                </a>
              )}
            </div>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}
          {feedback && (
            <div role="status" className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-800">
              {feedback}
            </div>
          )}

          {report && (
            <>
              {/* Kartu KPI Harian */}
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Omzet Diterima</p>
                  <p className="mt-1 text-xl font-bold text-teal-800">
                    {formatRupiah(report.omzet ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {report.paymentsCount ?? 0} transaksi pembayaran
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Pengeluaran Hari Ini</p>
                  <p className="mt-1 text-xl font-bold text-red-700">
                    {formatRupiah(report.totalExpenses ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {report.expenses?.length ?? 0} catatan pengeluaran
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Angka Bersih</p>
                  <p
                    className={`mt-1 text-xl font-bold ${
                      (report.netAmount ?? 0) >= 0 ? "text-slate-900" : "text-red-700"
                    }`}
                  >
                    {formatRupiah(report.netAmount ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Omzet − Pengeluaran</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Order Masuk / Siap / Diambil</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {report.ordersCreatedCount} / {report.readyTodayCount ?? 0} /{" "}
                    {report.completedOrdersCount}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Siap diambil hari ini: <strong>{report.readyTodayCount ?? 0}</strong> ·{" "}
                    {report.inProgressOrdersCount} sedang berjalan
                  </p>
                </div>
              </section>

              {/* Penerimaan per Metode Pembayaran */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h2 className="font-bold text-sm text-slate-900">
                  Penerimaan per Metode Pembayaran ({report.date})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Tunai</span>
                    <span className="font-bold text-slate-900">
                      {formatRupiah(report.paymentsByMethod?.tunai ?? 0)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Transfer Bank</span>
                    <span className="font-bold text-slate-900">
                      {formatRupiah(report.paymentsByMethod?.transfer ?? 0)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-slate-600 font-medium">QRIS Statis (Manual)</span>
                    <span className="font-bold text-slate-900">
                      {formatRupiah(report.paymentsByMethod?.qris_statis ?? 0)}
                    </span>
                  </div>
                </div>
              </section>

              {/* CRUD Pengeluaran Harian */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-sm text-slate-900">
                    Pengeluaran Harian ({report.date})
                  </h2>
                  {editingExpenseId && (
                    <button
                      type="button"
                      onClick={resetExpenseForm}
                      className="text-xs text-slate-600 hover:underline"
                    >
                      Batal ubah
                    </button>
                  )}
                </div>

                <form
                  onSubmit={handleSaveExpense}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Kategori *</label>
                    <input
                      type="text"
                      required
                      value={expCategory}
                      onChange={(e) => setExpCategory(e.target.value)}
                      placeholder="Deterjen / Listrik / Gas"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Keterangan</label>
                    <input
                      type="text"
                      value={expDescription}
                      onChange={(e) => setExpDescription(e.target.value)}
                      placeholder="Rincian singkat..."
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Jumlah (Rp) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder="50000"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingExpense}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60 h-[38px]"
                  >
                    <Plus className="w-4 h-4" />
                    {editingExpenseId ? "Simpan Ubah" : "Catat Pengeluaran"}
                  </button>
                </form>

                {!report.expenses || report.expenses.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Belum ada pengeluaran tercatat pada tanggal {report.date}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {report.expenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{exp.category}</p>
                          <p className="text-xs text-slate-600">
                            {exp.description || "-"} · dicatat oleh {exp.recordedByName}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-red-700">
                            {formatRupiah(exp.amount)}
                          </span>
                          <button
                            type="button"
                            aria-label="Ubah pengeluaran"
                            onClick={() => startEditExpense(exp)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Hapus pengeluaran"
                            onClick={() => handleDeleteExpense(exp.id)}
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Daftar Order Belum Lunas (Piutang Berjalan) */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-sm text-slate-900">
                    Order Belum Lunas ({report.unpaidOrdersCount ?? 0} order)
                  </h2>
                  <span className="text-xs font-bold px-3 py-1 rounded-full bg-amber-100 text-amber-900">
                    Total Piutang Berjalan: {formatRupiah(report.totalUnpaid ?? 0)}
                  </span>
                </div>

                {!report.unpaidOrders || report.unpaidOrders.length === 0 ? (
                  <p className="text-xs text-slate-500">Semua order aktif sudah lunas.</p>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {report.unpaidOrders.map((o) => (
                      <div
                        key={o.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/order/${o.id}`}
                              className="font-bold text-slate-900 hover:text-teal-700 hover:underline"
                            >
                              {o.orderNumber}
                            </Link>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                              {ORDER_STATUS_LABELS[o.currentStatus]}
                            </span>
                            {o.isLate && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold">
                                <AlertTriangle className="w-3 h-3" />
                                TERLAMBAT
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600 mt-0.5">
                            {o.customerName} · Total {formatRupiah(o.total)}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-amber-800">
                            Sisa {formatRupiah(o.remainingBalance)}
                          </span>
                          <Link
                            href={`/order/${o.id}`}
                            className="font-semibold text-teal-700 hover:underline"
                          >
                            Buka &rarr;
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </TenantShell>
  );
}
