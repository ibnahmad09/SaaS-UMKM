"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { TenantRoleName } from "@/db/schema";
import { TenantShell } from "@/components/TenantShell";

interface StaffRow {
  id: string;
  name: string;
  loginIdentifier: string;
  role: TenantRoleName;
  isActive: boolean;
}

interface MeData {
  user: { name: string; role: TenantRoleName };
  tenant: { businessName: string };
}

export default function StafPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"kasir" | "staf_produksi">("kasir");

  async function loadAll() {
    setLoading(true);
    try {
      const meRes = await fetch("/api/auth/me");
      if (meRes.status === 401) {
        router.push("/login");
        return;
      }
      const meData: MeData = await meRes.json();
      setMe(meData);

      const res = await fetch("/api/tenant/users");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const data = await res.json();
      setStaff(data.users ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAddStaff(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const res = await fetch("/api/tenant/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, identifier, password, role }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menambah akun staf.");
      return;
    }
    setFeedback(data.message);
    setName("");
    setIdentifier("");
    setPassword("");
    await loadAll();
  }

  if (loading || !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat daftar akun...
      </main>
    );
  }

  return (
    <TenantShell
      businessName={me.tenant.businessName}
      userName={me.user.name}
      role={me.user.role}
    >
      {forbidden ? (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-2xl p-6 text-red-900">
          <h1 className="text-lg font-bold">Akses Ditolak (403)</h1>
          <p className="mt-1 text-sm">Hanya Pemilik (Owner) yang dapat mengelola akun pengguna.</p>
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Kelola Akun Pengguna</h1>
            <p className="text-xs text-slate-600 mt-1">
              Kasir dapat membuat order dan mencatat pembayaran. Staf produksi hanya mengubah
              status cucian dan diblokir dari semua data keuangan di server.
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

          <form
            onSubmit={handleAddStaff}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
          >
            <h2 className="font-semibold text-sm text-slate-900">Tambah Akun Staf</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Peran *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as "kasir" | "staf_produksi")}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="kasir">Kasir</option>
                  <option value="staf_produksi">Staf Produksi</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Nomor WhatsApp / Email Login *
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Kata Sandi *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
            >
              + Buat Akun Staf
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
            {staff.map((u) => (
              <div key={u.id} className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-sm text-slate-900">{u.name}</p>
                  <p className="text-xs text-slate-500">{u.loginIdentifier}</p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-800">
                  {u.role === "owner"
                    ? "Pemilik"
                    : u.role === "kasir"
                      ? "Kasir"
                      : "Staf Produksi"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </TenantShell>
  );
}
