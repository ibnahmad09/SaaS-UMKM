"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Lock, MessageCircle, ShieldAlert } from "lucide-react";
import type { PlanName, PlatformRoleName } from "@/db/schema";
import { formatRupiah } from "@/lib/plans";
import { AdminShell } from "@/components/AdminShell";

interface AdminInfo {
  adminId: string;
  name: string;
  email: string;
  platformRole: PlatformRoleName;
}

interface TenantDetailResponse {
  tenant: {
    id: string;
    businessName: string;
    ownerName: string;
    businessWhatsapp: string;
    businessWhatsappNormalized: string;
    city: string;
    address: string;
    plan: PlanName;
    effectivePlan: PlanName;
    planLabel: string;
    status: string;
    suspendedReason: string | null;
    suspendedAt: string | null;
    pilotFlag: boolean;
    trialEndsAt: string | null;
    remainingTrialDays: number;
    createdAt: string;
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
  };
  modules: Array<{
    module: "laundry" | "kelontong" | "bucket";
    isActive: boolean;
    availability: string;
    canActivateInV0: boolean;
  }>;
  trialReminders: {
    day10: { message: string; waMeUrl: string };
    day13: { message: string; waMeUrl: string };
  } | null;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    amount: number;
    manualPaymentMethod: string;
    status: string;
    targetPlan: string | null;
    transferProofUrl: string | null;
    createdAt: string;
  }>;
  planChanges: Array<{
    id: string;
    fromPlan: string | null;
    toPlan: string;
    changeType: string;
    reason: string;
    createdAt: string;
    adminActorName: string | null;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    reason: string | null;
    createdAt: string;
    adminActorName: string;
    adminActorEmail: string;
  }>;
}

export default function AdminTenantDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [detail, setDetail] = useState<TenantDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A4 state
  const [nextPlan, setNextPlan] = useState<PlanName>("dasar");
  const [planReason, setPlanReason] = useState("");
  const [extendDays, setExtendDays] = useState("7");
  const [extendReason, setExtendReason] = useState("");
  const [pilotReason, setPilotReason] = useState("");

  // A6 state
  const [suspendReason, setSuspendReason] = useState("");
  const [invoiceConfirmNote, setInvoiceConfirmNote] = useState("Transfer terverifikasi oleh admin");

  const load = useCallback(async () => {
    const meRes = await fetch("/api/admin/auth/me");
    if (!meRes.ok) {
      router.push("/admin/login");
      return;
    }
    const meData = await meRes.json();
    setAdmin(meData.admin);

    const res = await fetch(`/api/admin/tenants/${params.id}`);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal memuat detail tenant.");
      return;
    }
    setDetail(data);
    setNextPlan(data.tenant.plan);
  }, [params.id, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function callPlanAction(payload: Record<string, unknown>) {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${params.id}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah paket/trial/pilot.");
        return;
      }
      setFeedback(data.message);
      setPlanReason("");
      setExtendReason("");
      setPilotReason("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggleLaundryModule(nextActive: boolean) {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${params.id}/modules`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module: "laundry", isActive: nextActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status modul.");
        return;
      }
      setFeedback(data.message);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleSuspendOrReactivate(action: "suspend" | "reactivate") {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${params.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reason: action === "suspend" ? suspendReason : "Aktifkan kembali oleh Superadmin",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status tenant.");
        return;
      }
      setFeedback(data.message);
      setSuspendReason("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmInvoice(invoiceId: string) {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/invoices/${invoiceId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: invoiceConfirmNote }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengonfirmasi invoice.");
        return;
      }
      setFeedback(data.message);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!admin) return null;
  const isSuperadmin = admin.platformRole === "superadmin";

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      platformRole={admin.platformRole}
    >
      <div className="space-y-5">
        <Link href="/admin" className="text-xs font-medium text-teal-700 hover:underline">
          &larr; Kembali ke Daftar Tenant
        </Link>

        {error && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
            {error}
          </div>
        )}
        {feedback && (
          <div role="status" className="p-4 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-900">
            {feedback}
          </div>
        )}

        {detail && (
          <>
            {/* Header Profil Tenant */}
            <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold text-slate-900">
                    {detail.tenant.businessName}
                  </h1>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${
                      detail.tenant.status === "suspend"
                        ? "bg-red-100 text-red-800"
                        : "bg-teal-100 text-teal-800"
                    }`}
                  >
                    {detail.tenant.status}
                  </span>
                  {detail.tenant.pilotFlag && (
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                      Peserta Pilot (Setara Tumbuh)
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  Pemilik: <strong>{detail.tenant.ownerName}</strong> · WA Bisnis:{" "}
                  <code>{detail.tenant.businessWhatsappNormalized}</code> · Kota:{" "}
                  {detail.tenant.city || "-"}
                </p>
                {detail.tenant.suspendedReason && (
                  <p className="mt-1 text-xs font-semibold text-red-700">
                    Alasan suspend: {detail.tenant.suspendedReason}
                  </p>
                )}
              </div>

              <div className="text-right">
                <p className="text-xs text-slate-500">Paket Efektif</p>
                <p className="text-lg font-bold text-slate-900 capitalize">
                  {detail.tenant.planLabel}
                </p>
                {detail.tenant.status === "trial" && (
                  <p className="text-xs font-semibold text-teal-700">
                    Sisa trial: {detail.tenant.remainingTrialDays} hari
                  </p>
                )}
              </div>
            </section>

            {/* Pagar isolasi */}
            <div className="p-3.5 rounded-xl bg-slate-900 text-slate-200 text-xs flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-teal-400 shrink-0" />
              <span>
                <strong>Batas Admin Platform v0:</strong> Data operasional tenant (order,
                pelanggan, layanan detail, pembayaran order, pengeluaran) tidak dapat dilihat atau
                diubah dari Admin Platform. Seluruh aksi A4–A6 tercatat permanen di audit log.
              </span>
            </div>

            {/* Pemakaian Kuota */}
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs font-semibold text-slate-500">
                  Kuota Order ({detail.quotas.period})
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {detail.quotas.orders.label}
                </p>
                {detail.quotas.orders.limit !== null && (
                  <div className="mt-2">
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full ${
                          detail.quotas.orders.indicator === "kuota_penuh"
                            ? "bg-red-600"
                            : detail.quotas.orders.indicator === "peringatan_80"
                              ? "bg-amber-500"
                              : "bg-teal-600"
                        }`}
                        style={{ width: `${Math.min(100, detail.quotas.orders.percentage)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-600">
                      {detail.quotas.orders.indicator === "kuota_penuh"
                        ? "Kuota Penuh (100%) — order baru tertahan, order berjalan aman"
                        : detail.quotas.orders.indicator === "peringatan_80"
                          ? `Peringatan 80% (${detail.quotas.orders.percentage}%)`
                          : `${detail.quotas.orders.percentage}% terpakai`}
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs font-semibold text-slate-500">Pengguna Aktif</p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {detail.quotas.users.active}
                  <span className="text-sm font-normal text-slate-500">
                    {" "}
                    / {detail.quotas.users.limit ?? "Tanpa batas wajar"}
                  </span>
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs font-semibold text-slate-500">Layanan Aktif</p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {detail.quotas.services.active}
                  <span className="text-sm font-normal text-slate-500">
                    {" "}
                    / {detail.quotas.services.limit ?? "Tanpa batas wajar"}
                  </span>
                </p>
              </div>
            </section>

            {/* Pengingat Trial WhatsApp Satu-Ketuk (Hari ke-10 & ke-13) */}
            {detail.trialReminders && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <p className="font-bold text-slate-900">
                    Pengingat Trial WhatsApp Satu-Ketuk (Bukan API Otomatis)
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Kirim pengingat hari ke-10 atau ke-13 ke nomor WhatsApp pemilik tenant.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={detail.trialReminders.day10.waMeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WA Pengingat Hari ke-10
                  </a>
                  <a
                    href={detail.trialReminders.day13.waMeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WA Pengingat Hari ke-13
                  </a>
                </div>
              </section>
            )}

            {/* A4: Kelola Paket, Trial & Pilot (Superadmin only) */}
            {isSuperadmin && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <h2 className="font-bold text-slate-900 text-sm">
                  A4. Kelola Paket, Trial, &amp; Akses Pilot
                </h2>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                  {/* Ubah Paket */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <p className="font-bold text-slate-900">Upgrade / Downgrade Paket</p>
                    <select
                      value={nextPlan}
                      onChange={(e) => setNextPlan(e.target.value as PlanName)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      <option value="gratis">Gratis (Rp0)</option>
                      <option value="dasar">Dasar (Rp49.000)</option>
                      <option value="tumbuh">Tumbuh (Rp99.000)</option>
                      <option value="pro">Pro (Rp199.000)</option>
                    </select>
                    <input
                      type="text"
                      value={planReason}
                      onChange={(e) => setPlanReason(e.target.value)}
                      placeholder="Alasan perubahan paket (wajib)..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <button
                      type="button"
                      disabled={busy || planReason.trim().length < 3}
                      onClick={() =>
                        callPlanAction({
                          action: "change_plan",
                          plan: nextPlan,
                          reason: planReason,
                        })
                      }
                      className="w-full py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
                    >
                      Simpan Perubahan Paket
                    </button>
                  </div>

                  {/* Perpanjang Trial */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <p className="font-bold text-slate-900">Perpanjang Trial</p>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={extendDays}
                      onChange={(e) => setExtendDays(e.target.value)}
                      placeholder="Jumlah hari (mis. 7)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <input
                      type="text"
                      value={extendReason}
                      onChange={(e) => setExtendReason(e.target.value)}
                      placeholder="Alasan perpanjangan trial (wajib)..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <button
                      type="button"
                      disabled={busy || extendReason.trim().length < 3}
                      onClick={() =>
                        callPlanAction({
                          action: "extend_trial",
                          days: Number(extendDays),
                          reason: extendReason,
                        })
                      }
                      className="w-full py-2 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 disabled:opacity-50"
                    >
                      Perpanjang +{extendDays} Hari
                    </button>
                  </div>

                  {/* Akses Pilot */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <p className="font-bold text-slate-900">
                      Akses Pilot ({detail.tenant.pilotFlag ? "Aktif" : "Tidak Aktif"})
                    </p>
                    <input
                      type="text"
                      value={pilotReason}
                      onChange={(e) => setPilotReason(e.target.value)}
                      placeholder="Alasan beri/cabut pilot (wajib)..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <button
                      type="button"
                      disabled={busy || pilotReason.trim().length < 3}
                      onClick={() =>
                        callPlanAction({
                          action: detail.tenant.pilotFlag ? "revoke_pilot" : "grant_pilot",
                          reason: pilotReason,
                        })
                      }
                      className="w-full py-2 rounded-lg bg-indigo-700 text-white font-semibold hover:bg-indigo-800 disabled:opacity-50"
                    >
                      {detail.tenant.pilotFlag ? "Cabut Akses Pilot" : "Beri Akses Pilot (Tumbuh)"}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Billing Manual: Invoice Tenant */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-slate-900 text-sm">
                Invoice Billing Manual ({detail.invoices.length})
              </h2>
              {isSuperadmin && detail.invoices.some((i) => i.status !== "lunas") && (
                <input
                  type="text"
                  value={invoiceConfirmNote}
                  onChange={(e) => setInvoiceConfirmNote(e.target.value)}
                  placeholder="Catatan konfirmasi transfer/QRIS..."
                  className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              )}
              {detail.invoices.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada invoice manual dari tenant ini.</p>
              ) : (
                <div className="divide-y divide-slate-200 text-xs">
                  {detail.invoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {inv.invoiceNumber} · Paket {inv.targetPlan ?? "-"} ·{" "}
                          {formatRupiah(inv.amount)}
                        </p>
                        <p className="text-slate-600">
                          Metode: {inv.manualPaymentMethod} · Status: <strong>{inv.status}</strong>
                          {inv.transferProofUrl ? ` · Bukti: ${inv.transferProofUrl}` : ""}
                        </p>
                      </div>
                      {isSuperadmin && inv.status !== "lunas" && (
                        <button
                          type="button"
                          disabled={busy || invoiceConfirmNote.trim().length < 3}
                          onClick={() => handleConfirmInvoice(inv.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                        >
                          Konfirmasi Lunas &amp; Aktifkan Paket
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* A5: Modul per Tenant */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-slate-900 text-sm">A5. Modul Vertikal per Tenant</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {detail.modules.map((m) => (
                  <div
                    key={m.module}
                    className={`p-4 rounded-xl border ${
                      m.isActive ? "bg-teal-50 border-teal-200" : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm capitalize text-slate-900">
                        {m.module === "kelontong"
                          ? "Toko Kelontong"
                          : m.module === "bucket"
                            ? "Bisnis Bucket"
                            : "Laundry"}
                      </span>
                      {m.availability === "segera" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                          <Lock className="w-3 h-3" />
                          Segera
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-700 text-white">
                          {m.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {m.availability === "segera"
                        ? "Menunggu gerbang pilot Laundry — terkunci & tidak dapat diaktifkan."
                        : "Modul utama MVP untuk tenant ini."}
                    </p>
                    {isSuperadmin && m.module === "laundry" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleLaundryModule(!m.isActive)}
                        className="mt-3 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        {m.isActive ? "Nonaktifkan Laundry" : "Aktifkan Laundry"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* A6: Suspend / Reactivate (Superadmin only) */}
            {isSuperadmin && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h2 className="font-bold text-slate-900 text-sm">
                  A6. Suspend / Reactivate Tenant
                </h2>
                {detail.tenant.status === "suspend" ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-xs">
                    <div>
                      <p className="font-bold text-red-900">Tenant sedang dalam status SUSPEND</p>
                      <p className="text-red-800 mt-0.5">
                        Alasan: {detail.tenant.suspendedReason ?? "-"} · Seluruh data operasional
                        tetap utuh.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSuspendOrReactivate("reactivate")}
                      className="px-4 py-2 rounded-xl bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                    >
                      Reactivate Tenant
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={suspendReason}
                      onChange={(e) => setSuspendReason(e.target.value)}
                      placeholder="Alasan suspend wajib diisi..."
                      className="flex-1 min-w-[240px] rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy || suspendReason.trim().length < 3}
                      onClick={() => handleSuspendOrReactivate("suspend")}
                      className="px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
                    >
                      Suspend Tenant
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Riwayat Paket & Audit Log */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="bg-white border border-slate-200 rounded-2xl p-5">
                <h2 className="font-bold text-slate-900 text-sm">Riwayat Perubahan Paket</h2>
                <div className="mt-3 space-y-2.5 text-xs">
                  {detail.planChanges.length === 0 ? (
                    <p className="text-slate-500">Belum ada riwayat perubahan paket.</p>
                  ) : (
                    detail.planChanges.map((pc) => (
                      <div key={pc.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <p className="font-semibold text-slate-900">
                          {pc.fromPlan ? `${pc.fromPlan} → ${pc.toPlan}` : `Awal: ${pc.toPlan}`} (
                          {pc.changeType})
                        </p>
                        <p className="text-slate-600 mt-0.5">{pc.reason || "-"}</p>
                        <p className="text-slate-400 mt-1">
                          {new Date(pc.createdAt).toLocaleString("id-ID")} ·{" "}
                          {pc.adminActorName ?? "Sistem / Registrasi"}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-2xl p-5">
                <h2 className="font-bold text-slate-900 text-sm">Riwayat Audit Admin</h2>
                <div className="mt-3 space-y-2.5 text-xs">
                  {detail.auditLogs.length === 0 ? (
                    <p className="text-slate-500">
                      Belum ada aksi admin tercatat untuk tenant ini.
                    </p>
                  ) : (
                    detail.auditLogs.map((log) => (
                      <div key={log.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <p className="font-semibold text-slate-900">{log.action}</p>
                        <p className="text-slate-600 mt-0.5">{log.reason || "-"}</p>
                        <p className="text-slate-400 mt-1">
                          {new Date(log.createdAt).toLocaleString("id-ID")} · {log.adminActorName} (
                          {log.adminActorEmail})
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </AdminShell>
  );
}
