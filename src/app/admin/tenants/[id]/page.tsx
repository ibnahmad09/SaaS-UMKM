"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Lock, ShieldAlert } from "lucide-react";
import type { PlatformRoleName } from "@/db/schema";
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
    plan: string;
    effectivePlan: string;
    planLabel: string;
    status: string;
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
    module: string;
    isActive: boolean;
    availability: string;
    canActivateInV0: boolean;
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

  useEffect(() => {
    async function load() {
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
    }
    load();
  }, [params.id, router]);

  if (!admin) return null;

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

        {detail && (
          <>
            {/* Header Profil Tenant */}
            <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold text-slate-900">
                    {detail.tenant.businessName}
                  </h1>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-800 capitalize">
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
                {detail.tenant.address && (
                  <p className="mt-0.5 text-xs text-slate-500">{detail.tenant.address}</p>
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
                pelanggan, layanan detail, pembayaran, pengeluaran) tidak dapat dilihat atau diubah
                dari Admin Platform. Kelola paket (A4), modul (A5), dan suspend/reactivate (A6)
                dijadwalkan di Sprint 4.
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

            {/* Modul Tenant */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5">
              <h2 className="font-bold text-slate-900 text-sm">Modul Vertikal</h2>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {detail.modules.map((m) => (
                  <div
                    key={m.module}
                    className={`p-4 rounded-xl border ${
                      m.isActive
                        ? "bg-teal-50 border-teal-200"
                        : "bg-slate-50 border-slate-200"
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
                        ? "Menunggu gerbang pilot Laundry — tidak dapat diaktifkan."
                        : "Modul utama MVP aktif untuk tenant ini."}
                    </p>
                  </div>
                ))}
              </div>
            </section>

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
                          {pc.adminActorName ?? "Registrasi Mandiri"}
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
