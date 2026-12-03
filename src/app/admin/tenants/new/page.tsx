"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import type { PlatformRoleName } from "@/db/schema";
import { AdminShell } from "@/components/AdminShell";

interface AdminInfo {
  adminId: string;
  name: string;
  email: string;
  platformRole: PlatformRoleName;
}

export default function AdminOnboardTenantPage() {
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [businessWhatsapp, setBusinessWhatsapp] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [address, setAddress] = useState("");
  const [initialAccess, setInitialAccess] = useState<"trial_14" | "gratis" | "pilot">("trial_14");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/admin/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          router.push("/admin/login");
          return;
        }
        const data = await res.json();
        setAdmin(data.admin);
      })
      .catch(() => router.push("/admin/login"));
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/admin/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          city,
          ownerName,
          businessWhatsapp,
          ownerPassword,
          address: address || undefined,
          initialAccess,
          reason: reason || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal melakukan onboarding tenant.");
        return;
      }
      router.push(`/admin/tenants/${data.tenant.id}`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  if (!admin) return null;

  return (
    <AdminShell
      adminName={admin.name}
      adminEmail={admin.email}
      platformRole={admin.platformRole}
    >
      <div className="max-w-2xl mx-auto space-y-4">
        <Link href="/admin" className="text-xs font-medium text-teal-700 hover:underline">
          &larr; Kembali ke Daftar Tenant
        </Link>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Onboarding Tenant Baru (A3)</h1>
          <p className="mt-1 text-xs text-slate-600">
            Modul awal otomatis <strong>Laundry (aktif)</strong>. Toko Kelontong dan Bisnis Bucket
            tetap berlabel <em>Segera</em>. Aksi ini tercatat di <code>admin_audit_logs</code>.
          </p>

          {admin.platformRole !== "superadmin" ? (
            <div className="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
              Hanya peran <strong>Superadmin</strong> yang memiliki kewenangan melakukan onboarding
              tenant baru.
            </div>
          ) : (
            <>
              {error && (
                <div
                  role="alert"
                  className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Nama Usaha *</label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Laundry Bersih Kilat"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Kota *</label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Yogyakarta"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Nama Pemilik *</label>
                    <input
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Bapak Hendra"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Nomor WhatsApp Bisnis (Unik) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={businessWhatsapp}
                      onChange={(e) => setBusinessWhatsapp(e.target.value)}
                      placeholder="0812... atau +62812..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Alamat Outlet (Opsional)
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Kata Sandi Awal Owner *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Pilihan Akses Awal *
                    </label>
                    <select
                      value={initialAccess}
                      onChange={(e) =>
                        setInitialAccess(e.target.value as "trial_14" | "gratis" | "pilot")
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="trial_14">Trial 14 Hari (Akses Tumbuh)</option>
                      <option value="gratis">Gratis (Rp0 · 150 order/bln)</option>
                      <option value="pilot">Akses Pilot (Tumbuh Gratis · pilot_flag=true)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Catatan / Alasan Audit (Opsional)
                  </label>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Contoh: Peserta pilot batch 1 dari kunjungan outlet"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-teal-700 text-white font-semibold text-sm hover:bg-teal-800 disabled:opacity-60"
                >
                  {submitting ? "Memproses Onboarding..." : "Simpan & Aktifkan Tenant"}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
