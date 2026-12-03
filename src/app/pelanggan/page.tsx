"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Search } from "lucide-react";
import type { OrderStatus, TenantRoleName } from "@/db/schema";
import { ORDER_STATUS_LABELS } from "@/lib/order-status";
import { formatRupiah } from "@/lib/plans";
import { TenantShell } from "@/components/TenantShell";

interface CustomerRow {
  id: string;
  name: string;
  whatsapp: string;
  whatsappNormalized: string;
  shortAddress: string | null;
  notes: string | null;
  createdAt: string;
}

interface CustomerOrderRow {
  id: string;
  orderNumber: string;
  currentStatus: OrderStatus;
  total: number;
  remainingBalance: number;
  estimatedCompletionAt: string | null;
  isLate: boolean;
  createdAt: string;
}

interface MeData {
  user: { name: string; role: TenantRoleName };
  tenant: { businessName: string };
}

export default function PelangganPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Form tambah / edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [shortAddress, setShortAddress] = useState("");
  const [notes, setNotes] = useState("");

  // Riwayat cucian pelanggan terpilih
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRow | null>(null);
  const [customerOrders, setCustomerOrders] = useState<CustomerOrderRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  async function loadCustomers(search?: string) {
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

      const sp = new URLSearchParams();
      if (search?.trim()) sp.set("q", search.trim());
      const res = await fetch(`/api/customers?${sp.toString()}`);
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar pelanggan.");
        return;
      }
      setCustomers(data.customers ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCustomers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openHistory(customer: CustomerRow) {
    setSelectedCustomer(customer);
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/customers/${customer.id}`);
      const data = await res.json();
      if (res.ok) {
        setCustomerOrders(data.orders ?? []);
      }
    } finally {
      setLoadingHistory(false);
    }
  }

  function resetForm() {
    setEditingId(null);
    setName("");
    setWhatsapp("");
    setShortAddress("");
    setNotes("");
  }

  function startEdit(c: CustomerRow) {
    setEditingId(c.id);
    setName(c.name);
    setWhatsapp(c.whatsapp);
    setShortAddress(c.shortAddress ?? "");
    setNotes(c.notes ?? "");
    setError(null);
    setFeedback(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const payload = {
      name,
      whatsapp,
      shortAddress: shortAddress || null,
      notes: notes || null,
    };

    const url = editingId ? `/api/customers/${editingId}` : "/api/customers";
    const method = editingId ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan data pelanggan.");
      return;
    }

    setFeedback(editingId ? "Data pelanggan berhasil diperbarui." : "Pelanggan baru berhasil disimpan.");
    resetForm();
    await loadCustomers(query);
  }

  if (loading && !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat data pelanggan...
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
            Peran Staf Produksi tidak memiliki akses ke halaman data pelanggan.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Data Pelanggan</h1>
              <p className="text-xs text-slate-600 mt-1">
                Cari berdasarkan nama atau nomor WhatsApp. Sistem otomatis mencegah duplikasi nomor
                WhatsApp dalam outlet yang sama.
              </p>
            </div>
            <Link
              href="/order/baru"
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
            >
              + Buat Order Cepat
            </Link>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-900 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {feedback && (
            <div role="status" className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-800">
              {feedback}
            </div>
          )}

          {/* Form tambah/edit pelanggan */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-sm text-slate-900">
                {editingId ? "Ubah Data Pelanggan" : "Tambah Pelanggan Baru"}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Pelanggan *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Ibu Dewi"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Nomor WhatsApp *</label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="0813... atau +62813..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Alamat Singkat (Opsional)
                </label>
                <input
                  type="text"
                  value={shortAddress}
                  onChange={(e) => setShortAddress(e.target.value)}
                  placeholder="Contoh: Blok B2 No. 10"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Catatan Khusus (Mis. Alergi Deterjen)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Tanpa pewangi / pisah baju putih"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
            >
              {editingId ? "Simpan Perubahan" : "+ Simpan Pelanggan"}
            </button>
          </form>

          {/* Pencarian + Daftar & Riwayat */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && loadCustomers(query)}
                    placeholder="Cari nama atau nomor WhatsApp pelanggan..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadCustomers(query)}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  Cari
                </button>
              </div>

              {customers.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  Belum ada pelanggan yang cocok.
                </p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {customers.map((c) => {
                    const isSelected = selectedCustomer?.id === c.id;
                    return (
                      <div
                        key={c.id}
                        className={`py-3 px-2 rounded-xl flex flex-wrap items-center justify-between gap-2 ${
                          isSelected ? "bg-teal-50/70" : ""
                        }`}
                      >
                        <div>
                          <p className="font-semibold text-sm text-slate-900">{c.name}</p>
                          <p className="text-xs text-slate-600">
                            {c.whatsappNormalized}
                            {c.shortAddress ? ` · ${c.shortAddress}` : ""}
                          </p>
                          {c.notes && (
                            <p className="mt-1 inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              Catatan: {c.notes}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openHistory(c)}
                            className="px-3 py-1.5 rounded-lg border border-teal-600 text-teal-700 text-xs font-semibold hover:bg-teal-50"
                          >
                            Riwayat Cucian
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(c)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50"
                          >
                            Ubah
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Panel Riwayat Cucian Pelanggan */}
            <aside className="bg-white border border-slate-200 rounded-2xl p-4">
              <h2 className="font-bold text-sm text-slate-900">Riwayat Cucian Pelanggan</h2>
              {!selectedCustomer ? (
                <p className="mt-2 text-xs text-slate-500">
                  Pilih salah satu pelanggan di samping untuk melihat riwayat ordernya.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <p className="font-semibold text-slate-900">{selectedCustomer.name}</p>
                    <p className="text-slate-600">{selectedCustomer.whatsappNormalized}</p>
                    {selectedCustomer.notes && (
                      <p className="mt-1 text-amber-800 font-medium">
                        Catatan: {selectedCustomer.notes}
                      </p>
                    )}
                  </div>

                  {loadingHistory ? (
                    <p className="text-xs text-slate-500">Memuat riwayat...</p>
                  ) : customerOrders.length === 0 ? (
                    <p className="text-xs text-slate-500">Belum pernah membuat order.</p>
                  ) : (
                    <div className="space-y-2">
                      {customerOrders.map((o) => (
                        <Link
                          key={o.id}
                          href={`/order/${o.id}`}
                          className="block p-3 rounded-xl border border-slate-200 hover:border-teal-500 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{o.orderNumber}</span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                              {ORDER_STATUS_LABELS[o.currentStatus]}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-slate-600">
                            <span>Total: {formatRupiah(o.total)}</span>
                            <span
                              className={
                                o.remainingBalance > 0
                                  ? "text-amber-700 font-semibold"
                                  : "text-teal-700 font-semibold"
                              }
                            >
                              {o.remainingBalance > 0
                                ? `Sisa ${formatRupiah(o.remainingBalance)}`
                                : "Lunas"}
                            </span>
                          </div>
                          {o.isLate && (
                            <span className="mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-700">
                              TERLAMBAT
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </div>
        </div>
      )}
    </TenantShell>
  );
}
