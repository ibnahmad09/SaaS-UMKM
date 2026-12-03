"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatRupiah } from "@/lib/plans";
import type { ServiceType, TenantRoleName } from "@/db/schema";
import { TenantShell } from "@/components/TenantShell";

interface ServiceItem {
  id: string;
  name: string;
  type: ServiceType;
  price: number;
  unit: string;
  minWeightKg: number | null;
  packageContents: string | null;
  standardDurationHours: number;
  isActive: boolean;
  usedInOrder: boolean;
}

interface MeData {
  user: { name: string; role: TenantRoleName };
  tenant: { businessName: string };
}

export default function LayananPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [items, setItems] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Form tambah / edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<ServiceType>("kiloan");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("kg");
  const [minWeightKg, setMinWeightKg] = useState("2");
  const [packageContents, setPackageContents] = useState("");
  const [durationHours, setDurationHours] = useState("48");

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

      const svcRes = await fetch("/api/services?includeInactive=true");
      if (svcRes.status === 403) {
        setForbidden(true);
        return;
      }
      const svcData = await svcRes.json();
      if (!svcRes.ok) {
        setError(svcData.error ?? "Gagal memuat daftar layanan.");
        return;
      }
      setItems(svcData.services ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetForm() {
    setEditingId(null);
    setName("");
    setType("kiloan");
    setPrice("");
    setUnit("kg");
    setMinWeightKg("2");
    setPackageContents("");
    setDurationHours("48");
  }

  function startEdit(item: ServiceItem) {
    setEditingId(item.id);
    setName(item.name);
    setType(item.type);
    setPrice(String(item.price));
    setUnit(item.unit);
    setMinWeightKg(item.minWeightKg ? String(item.minWeightKg) : "2");
    setPackageContents(item.packageContents ?? "");
    setDurationHours(String(item.standardDurationHours));
    setFeedback(null);
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const payload = {
      name,
      type,
      price: Number(price),
      unit,
      minWeightKg: type === "kiloan" ? Number(minWeightKg) : null,
      packageContents: type === "paket" ? packageContents || null : null,
      standardDurationHours: Number(durationHours),
    };

    const url = editingId ? `/api/services/${editingId}` : "/api/services";
    const method = editingId ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan layanan.");
      return;
    }
    setFeedback(data.message ?? "Layanan tersimpan.");
    resetForm();
    await loadAll();
  }

  async function handleToggleActive(item: ServiceItem) {
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/services/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !item.isActive }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal mengubah status layanan.");
      return;
    }
    setFeedback(
      item.isActive ? `Layanan "${item.name}" dinonaktifkan.` : `Layanan "${item.name}" diaktifkan.`
    );
    await loadAll();
  }

  async function handleDelete(item: ServiceItem) {
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/services/${item.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menghapus layanan.");
      return;
    }
    setFeedback(data.message ?? "Layanan dihapus.");
    await loadAll();
  }

  if (loading || !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat layanan...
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
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-2xl p-6 text-red-900"
        >
          <h1 className="text-lg font-bold">Akses Ditolak (403)</h1>
          <p className="mt-1 text-sm">
            Peran Staf Produksi tidak diperbolehkan melihat atau mengubah pengaturan layanan dan
            harga.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Layanan &amp; Harga</h1>
            <p className="text-xs text-slate-600 mt-1">
              Harga yang berlaku pada setiap order disimpan sebagai <strong>snapshot</strong> saat
              order dibuat. Mengubah harga di sini tidak akan mengubah total order lama.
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

          {me.user.role === "owner" && (
            <form
              onSubmit={handleSubmit}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-slate-900 text-sm">
                  {editingId ? "Ubah Layanan" : "Tambah Layanan Baru"}
                </h2>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-xs text-slate-600 hover:underline"
                  >
                    Batal ubah
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Nama Layanan *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Cuci Kiloan Reguler"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jenis *</label>
                  <select
                    value={type}
                    onChange={(e) => {
                      const next = e.target.value as ServiceType;
                      setType(next);
                      setUnit(next === "kiloan" ? "kg" : next === "satuan" ? "pcs" : "paket");
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="kiloan">Kiloan (per kg)</option>
                    <option value="satuan">Satuan (per potong/item)</option>
                    <option value="paket">Paket (harga tetap)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Harga (Rp) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="7000"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Satuan *</label>
                  <input
                    type="text"
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Durasi Standar (jam) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={durationHours}
                    onChange={(e) => setDurationHours(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                {type === "kiloan" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Berat Minimum (kg) *
                    </label>
                    <input
                      type="number"
                      required
                      min={0.5}
                      step={0.5}
                      value={minWeightKg}
                      onChange={(e) => setMinWeightKg(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}
              </div>

              {type === "paket" && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Isi Paket (opsional)
                  </label>
                  <input
                    type="text"
                    value={packageContents}
                    onChange={(e) => setPackageContents(e.target.value)}
                    placeholder="Contoh: Cuci, kering, setrika, lipat maksimal 5 kg"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
              >
                {editingId ? "Simpan Perubahan" : "+ Tambah Layanan"}
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {items.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-600">
                Belum ada layanan. Tambahkan minimal 1 layanan aktif agar outlet bisa menerima order.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-slate-900 text-sm">{item.name}</p>
                        <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {item.type}
                        </span>
                        {!item.isActive && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            Nonaktif
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        <strong>{formatRupiah(item.price)}</strong> / {item.unit}
                        {item.type === "kiloan" && item.minWeightKg
                          ? ` · Min. ${item.minWeightKg} kg`
                          : ""}
                        {" · "}Estimasi {item.standardDurationHours} jam
                      </p>
                      {item.packageContents && (
                        <p className="text-xs text-slate-500 mt-0.5">{item.packageContents}</p>
                      )}
                    </div>

                    {me.user.role === "owner" && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(item)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {item.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        {item.usedInOrder ? (
                          <span className="text-[11px] text-slate-500">
                            Dipakai order (tidak bisa dihapus)
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </TenantShell>
  );
}
