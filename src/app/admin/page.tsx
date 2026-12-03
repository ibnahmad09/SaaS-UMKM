"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { PlatformRoleName } from "@/db/schema";
import { AdminShell } from "@/components/AdminShell";

interface AdminInfo {
  adminId: string;
  name: string;
  email: string;
  platformRole: PlatformRoleName;
}

interface TenantListItem {
  id: string;
  businessName: string;
  city: string;
  ownerName: string;
  businessWhatsapp: string;
  businessWhatsappNormalized: string;
  plan: string;
  effectivePlan: string;
  status: string;
  pilotFlag: boolean;
  remainingTrialDays: number;
  activeModules: string[];
  ordersQuota: {
    used: number;
    limit: number | null;
    percentage: number;
    indicator: "normal" | "peringatan_80" | "kuota_penuh";
    label: string;
  };
}

export default function AdminTenantsPage() {
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [tenants, setTenants] = useState<TenantListItem[]>([]);
  const [period, setPeriod] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [planFilter, setPlanFilter] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");

  async function loadData(params?: {
    q?: string;
    status?: string;
    plan?: string;
    module?: string;
  }) {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch("/api/admin/auth/me");
      if (meRes.status === 401 || meRes.status === 403) {
        router.push("/admin/login");
        return;
      }
      const meData = await meRes.json();
      setAdmin(meData.admin);

      const sp = new URLSearchParams();
      if (params?.q) sp.set("q", params.q);
      if (params?.status) sp.set("status", params.status);
      if (params?.plan) sp.set("plan", params.plan);
      if (params?.module) sp.set("module", params.module);

      const res = await fetch(`/api/admin/tenants?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar tenant.");
        return;
      }
      setTenants(data.tenants ?? []);
      setPeriod(data.period ?? "");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyFilters() {
    loadData({
      q: q.trim(),
      status: statusFilter,
      plan: planFilter,
      module: moduleFilter,
    });
  }

  if (!admin && loading) {
    return (
      <main className="min-h-screen bg-slate-100 flex items-center justify-center text-sm text-slate-600">
        Memuat Admin Platform v0...
      </main>
    );
  }

  if (!admin) return null;

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      platformRole={admin.platformRole}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Daftar Tenant (A1)</h1>
            <p className="text-xs text-slate-600 mt-1">
              Operasional internal pilot · Periode kuota aktif: <strong>{period || "-"}</strong>.
              Admin v0 hanya mengelola siklus hidup tenant dan tidak dapat mengubah data
              operasional tenant.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-lg">
            Total ditampilkan: {tenants.length} tenant
          </span>
        </div>

        {/* Filter bar */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyFilters()}
              placeholder="Cari nama usaha atau nomor WhatsApp bisnis..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-300"
            />
          </div>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Semua Status</option>
            <option value="trial">Trial</option>
            <option value="aktif">Aktif</option>
            <option value="pilot">Pilot</option>
            <option value="suspend">Suspend</option>
          </select>
          <select
            aria-label="Filter paket"
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Semua Paket</option>
            <option value="gratis">Gratis</option>
            <option value="dasar">Dasar</option>
            <option value="tumbuh">Tumbuh</option>
            <option value="pro">Pro</option>
          </select>
          <div className="flex gap-2">
            <select
              aria-label="Filter modul"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Semua Modul</option>
              <option value="laundry">Laundry</option>
            </select>
            <button
              type="button"
              onClick={applyFilters}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shrink-0"
            >
              Saring
            </button>
          </div>
        </section>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Tabel Tenant */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Usaha &amp; WhatsApp</th>
                <th className="px-4 py-3 font-semibold">Paket</th>
                <th className="px-4 py-3 font-semibold">Sisa Trial</th>
                <th className="px-4 py-3 font-semibold">Order Bulan Ini</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {tenants.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada tenant yang sesuai kriteria pencarian/filter.
                  </td>
                </tr>
              ) : (
                tenants.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{t.businessName}</p>
                      <p className="text-xs text-slate-500">
                        {t.city || "-"} · {t.businessWhatsappNormalized} · {t.ownerName}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="capitalize font-medium text-slate-900">
                        {t.effectivePlan}
                      </span>
                      {t.pilotFlag && (
                        <span className="ml-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200">
                          Pilot
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {t.status === "trial" ? `${t.remainingTrialDays} hari` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          {t.ordersQuota.label}
                        </span>
                        {t.ordersQuota.indicator === "peringatan_80" && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            Peringatan 80%
                          </span>
                        )}
                        {t.ordersQuota.indicator === "kuota_penuh" && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-800">
                            Kuota Penuh
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${
                          t.status === "suspend"
                            ? "bg-red-100 text-red-800"
                            : t.status === "trial"
                              ? "bg-teal-100 text-teal-800"
                              : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/tenants/${t.id}`}
                        className="text-xs font-semibold text-teal-700 hover:underline"
                      >
                        Detail &rarr;
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </div>
    </AdminShell>
  );
}
