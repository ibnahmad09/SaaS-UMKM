"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, CreditCard, MessageCircle } from "lucide-react";
import type { PlanName, TenantRoleName } from "@/db/schema";
import { formatRupiah, type PlanLimitDefinition } from "@/lib/plans";
import { TenantShell } from "@/components/TenantShell";

interface BillingInvoice {
  id: string;
  invoiceNumber: string;
  amount: number;
  manualPaymentMethod: "transfer" | "qris_statis";
  status: "menunggu" | "terkonfirmasi" | "lunas";
  targetPlan: string | null;
  dueAt: string | null;
  transferProofUrl: string | null;
  createdAt: string;
}

interface BillingData {
  plan: {
    currentPlan: PlanName;
    effectivePlan: PlanName;
    planLabel: string;
    status: string;
    pilotFlag: boolean;
    trialEndsAt: string | null;
    remainingTrialDays: number;
    trialReminderDay: 10 | 13 | null;
    trialReminder: { message: string; waMeUrl: string } | null;
  };
  quotas: {
    period: string;
    orders: {
      used: number;
      limit: number | null;
      percentage: number;
      indicator: "normal" | "peringatan_80" | "kuota_penuh";
      label: string;
    };
    users: { active: number; limit: number | null };
    services: { active: number; limit: number | null };
    reportWindowDays: number | null;
    csvExport: boolean;
  };
  catalog: PlanLimitDefinition[];
  invoices: BillingInvoice[];
  manualPaymentInstructions: {
    bankTransfer: string;
    qrisStatis: string;
    platformSupportWhatsapp: string;
    note: string;
  };
}

interface MeData {
  user: { name: string; role: TenantRoleName };
  tenant: { businessName: string };
}

export default function LanggananPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [billing, setBilling] = useState<BillingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [targetPlan, setTargetPlan] = useState<"dasar" | "tumbuh" | "pro">("dasar");
  const [method, setMethod] = useState<"transfer" | "qris_statis">("transfer");
  const [proofUrl, setProofUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadAll() {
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

      const res = await fetch("/api/billing");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat data langganan.");
        return;
      }
      setBilling(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreateInvoice(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/billing/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetPlan,
          manualPaymentMethod: method,
          transferProofUrl: proofUrl.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal membuat invoice.");
        return;
      }
      setFeedback(data.message);
      setProofUrl("");
      setNotes("");
      await loadAll();
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat informasi langganan...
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
          <p className="mt-1 text-sm">Pengaturan paket dan invoice hanya dapat diakses Pemilik.</p>
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-teal-700" />
              Langganan &amp; Billing Manual
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Freemium Opsi A — fitur inti selalu terbuka di semua paket; pembayaran langganan
              dicatat manual (transfer / QRIS statis, bukan payment gateway).
            </p>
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

          {billing && (
            <>
              {/* Pengingat Trial Hari ke-10 / ke-13 (US-12) */}
              {billing.plan.trialReminder && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-amber-950 space-y-1">
                    <p className="font-bold text-sm">
                      Pengingat Trial (Hari ke-{billing.plan.trialReminderDay}): Sisa{" "}
                      {billing.plan.remainingTrialDays} Hari
                    </p>
                    <p>
                      Setelah trial 14 hari berakhir tanpa pembayaran, akun turun otomatis ke{" "}
                      <strong>Gratis (150 order/bln)</strong> tanpa menghapus data.
                    </p>
                  </div>
                  <a
                    href={billing.plan.trialReminder.waMeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Hubungi Billing via WA (Satu-Ketuk)
                  </a>
                </div>
              )}

              {/* Status Paket & Kuota */}
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">Paket Efektif Saat Ini</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {billing.plan.pilotFlag
                      ? "Pilot (Setara Tumbuh)"
                      : billing.plan.status === "trial"
                        ? `Trial (${billing.plan.planLabel})`
                        : billing.plan.planLabel}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    {billing.plan.status === "trial"
                      ? `Sisa trial: ${billing.plan.remainingTrialDays} hari`
                      : `Export CSV: ${billing.quotas.csvExport ? "Tersedia" : "Tidak (mulai Dasar)"}`}
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">
                    Kuota Order ({billing.quotas.period})
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {billing.quotas.orders.label}
                  </p>
                  {billing.quotas.orders.indicator === "kuota_penuh" && (
                    <p className="mt-1 text-xs font-bold text-red-700">
                      Kuota penuh (100%) — order baru dijeda, order berjalan tetap aman diselesaikan.
                    </p>
                  )}
                  {billing.quotas.orders.indicator === "peringatan_80" && (
                    <p className="mt-1 text-xs font-bold text-amber-700">
                      Peringatan 80% — segera pertimbangkan naik paket.
                    </p>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">Pengguna &amp; Layanan Aktif</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    Pengguna: {billing.quotas.users.active} /{" "}
                    {billing.quotas.users.limit ?? "Tanpa batas wajar"}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    Layanan: {billing.quotas.services.active} /{" "}
                    {billing.quotas.services.limit ?? "Tanpa batas wajar"}
                  </p>
                </div>
              </section>

              {/* Katalog Paket Opsi A */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {billing.catalog.map((p) => {
                  const isCurrent = p.code === billing.plan.effectivePlan;
                  return (
                    <div
                      key={p.code}
                      className={`bg-white rounded-2xl p-4 border ${
                        isCurrent ? "border-teal-600 ring-2 ring-teal-600/20" : "border-slate-200"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <p className="font-bold text-sm text-slate-900">{p.label}</p>
                        {isCurrent && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">
                            Aktif
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-lg font-bold text-teal-800">
                        {formatRupiah(p.priceIdr)}
                        <span className="text-xs font-normal text-slate-500">/bln</span>
                      </p>
                      <ul className="mt-3 space-y-1 text-xs text-slate-600">
                        <li>
                          Order: {p.maxOrdersPerMonth ? `${p.maxOrdersPerMonth}/bln` : "Tanpa batas wajar"}
                        </li>
                        <li>
                          Pengguna: {p.maxUsers ?? "Tanpa batas wajar"}
                          {p.allowsProductionStaffRole ? " (+ staf produksi)" : ""}
                        </li>
                        <li>
                          Layanan: {p.maxServices ? `Maks. ${p.maxServices}` : "Tanpa batas wajar"}
                        </li>
                        <li>
                          Laporan:{" "}
                          {p.reportWindowDays ? `${p.reportWindowDays} hari` : "Tanpa batas"}{" "}
                          {p.csvExport ? "+ Export CSV" : "(tanpa CSV)"}
                        </li>
                      </ul>
                    </div>
                  );
                })}
              </section>

              {/* Form Terbitkan Invoice Manual */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div>
                  <h2 className="font-bold text-sm text-slate-900">
                    Ajukan Naik Paket / Perpanjangan (Billing Manual)
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    {billing.manualPaymentInstructions.bankTransfer} ·{" "}
                    {billing.manualPaymentInstructions.qrisStatis}.{" "}
                    {billing.manualPaymentInstructions.note}
                  </p>
                </div>

                <form
                  onSubmit={handleCreateInvoice}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Pilih Paket *</label>
                    <select
                      value={targetPlan}
                      onChange={(e) =>
                        setTargetPlan(e.target.value as "dasar" | "tumbuh" | "pro")
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="dasar">Dasar — Rp49.000/bln (600 order, 3 pengguna, CSV)</option>
                      <option value="tumbuh">Tumbuh — Rp99.000/bln (2.000 order, 10 pengguna)</option>
                      <option value="pro">Pro — Rp199.000/bln (3 outlet, tanpa batas wajar)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Metode Bayar Manual *
                    </label>
                    <select
                      value={method}
                      onChange={(e) =>
                        setMethod(e.target.value as "transfer" | "qris_statis")
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="transfer">Transfer Bank (Manual)</option>
                      <option value="qris_statis">QRIS Statis (Manual)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Tautan / Referensi Bukti Transfer (Opsional)
                    </label>
                    <input
                      type="text"
                      value={proofUrl}
                      onChange={(e) => setProofUrl(e.target.value)}
                      placeholder="Contoh: ref-bca-20261204 atau tautan gambar"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Catatan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Contoh: Transfer a.n. Rina"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
                    >
                      {submitting ? "Menerbitkan..." : "Terbitkan Invoice Manual"}
                    </button>
                  </div>
                </form>
              </section>

              {/* Riwayat Invoice Tenant */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h2 className="font-bold text-sm text-slate-900">Riwayat Invoice Langganan</h2>
                {billing.invoices.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada invoice yang diterbitkan.</p>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {billing.invoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-slate-900">
                            {inv.invoiceNumber} · Paket{" "}
                            <span className="capitalize">{inv.targetPlan ?? "-"}</span>
                          </p>
                          <p className="text-slate-600 mt-0.5">
                            {formatRupiah(inv.amount)} ·{" "}
                            {inv.manualPaymentMethod === "transfer"
                              ? "Transfer Bank"
                              : "QRIS Statis"}
                            {inv.dueAt
                              ? ` · Jatuh tempo ${new Date(inv.dueAt).toLocaleDateString("id-ID")}`
                              : ""}
                          </p>
                          {inv.transferProofUrl && (
                            <p className="text-slate-500">Bukti: {inv.transferProofUrl}</p>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 font-bold px-2.5 py-1 rounded-full capitalize ${
                            inv.status === "lunas"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {inv.status === "lunas" && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {inv.status}
                        </span>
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
