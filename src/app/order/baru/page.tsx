"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Plus, Search, Trash2, UserPlus } from "lucide-react";
import type {
  DiscountType,
  OperatingHours,
  OrderPaymentMode,
  PaymentMethod,
  ServiceType,
  TenantRoleName,
} from "@/db/schema";
import { calculateEstimatedCompletion } from "@/lib/operating-hours";
import {
  enqueueOfflineOperation,
  loadTenantCache,
  saveTenantCache,
} from "@/lib/offline-store";
import { formatRupiah } from "@/lib/plans";
import { TenantShell } from "@/components/TenantShell";

interface CustomerOption {
  id: string;
  name: string;
  whatsapp: string;
  whatsappNormalized: string;
  notes: string | null;
}

interface ServiceOption {
  id: string;
  name: string;
  type: ServiceType;
  price: number;
  unit: string;
  minWeightKg: number | null;
  standardDurationHours: number;
  isActive: boolean;
}

interface OrderLineDraft {
  key: string;
  serviceId: string;
  quantity: string;
}

interface MeData {
  user: { name: string; role: TenantRoleName; tenantId: string };
  tenant: { businessName: string };
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function BuatOrderCepatPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [operatingHours, setOperatingHours] = useState<OperatingHours | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineSavedMsg, setOfflineSavedMsg] = useState<string | null>(null);

  // Pelanggan (cari cepat 3 ketukan / buat inline tanpa pindah layar)
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerOption | null>(null);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState("");
  const [newCustWa, setNewCustWa] = useState("");
  const [newCustAddress, setNewCustAddress] = useState("");
  const [newCustNotes, setNewCustNotes] = useState("");
  const [duplicateCustomer, setDuplicateCustomer] = useState<CustomerOption | null>(null);
  const [newCustError, setNewCustError] = useState<string | null>(null);

  // Multi-item layanan
  const [lines, setLines] = useState<OrderLineDraft[]>([]);

  // Diskon & biaya tambahan
  const [discountType, setDiscountType] = useState<DiscountType>("nominal");
  const [discountValue, setDiscountValue] = useState("0");
  const [extraFee, setExtraFee] = useState("0");
  const [extraFeeNote, setExtraFeeNote] = useState("");

  // Estimasi selesai (otomatis dari durasi terpanjang + jam operasional, bisa diubah manual)
  const [manualEstimate, setManualEstimate] = useState(false);
  const [manualEstimateValue, setManualEstimateValue] = useState("");

  // Pola pembayaran awal (US-7)
  const [paymentMode, setPaymentMode] = useState<OrderPaymentMode>("bayar_saat_ambil");
  const [dpAmount, setDpAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("tunai");

  useEffect(() => {
    async function loadInitial() {
      setLoading(true);
      let resolvedTenantId: string | null = null;
      try {
        const meRes = await fetch("/api/auth/me");
        if (meRes.status === 401) {
          router.push("/login");
          return;
        }
        const meData: MeData = await meRes.json();
        setMe(meData);
        resolvedTenantId = meData.user.tenantId;

        if (meData.user.role === "staf_produksi") {
          setLoading(false);
          return;
        }

        const [profileRes, svcRes, custRes] = await Promise.all([
          fetch("/api/tenant/profile"),
          fetch("/api/services"),
          fetch("/api/customers?limit=30"),
        ]);

        const [profileData, svcData, custData] = await Promise.all([
          profileRes.json(),
          svcRes.json(),
          custRes.json(),
        ]);

        setOperatingHours(profileData.tenant?.operatingHours ?? null);
        const activeSvcs: ServiceOption[] = svcData.services ?? [];
        const loadedCusts: CustomerOption[] = custData.customers ?? [];
        setServices(activeSvcs);
        setCustomers(loadedCusts);

        // Simpan cache lokal terikat tenant untuk mode offline (PRD §7)
        if (meData.user.tenantId) {
          saveTenantCache(meData.user.tenantId, "services", activeSvcs);
          saveTenantCache(meData.user.tenantId, "customers", loadedCusts);
        }

        if (activeSvcs.length > 0) {
          const first = activeSvcs[0];
          const defaultQty =
            first.type === "kiloan" && first.minWeightKg ? String(first.minWeightKg) : "1";
          setLines([{ key: "line-1", serviceId: first.id, quantity: defaultQty }]);
        }
      } catch {
        // Fallback cache lokal bila membuka halaman dalam kondisi offline
        if (resolvedTenantId) {
          const [cachedSvcs, cachedCusts] = await Promise.all([
            loadTenantCache<ServiceOption[]>(resolvedTenantId, "services"),
            loadTenantCache<CustomerOption[]>(resolvedTenantId, "customers"),
          ]);
          if (cachedSvcs?.length) setServices(cachedSvcs);
          if (cachedCusts?.length) setCustomers(cachedCusts);
        }
      } finally {
        setLoading(false);
      }
    }
    loadInitial();
  }, [router]);

  // Pencarian pelanggan cepat saat mengetik
  useEffect(() => {
    if (!me || me.user.role === "staf_produksi") return;
    const timer = setTimeout(async () => {
      const sp = new URLSearchParams({ limit: "20" });
      if (customerSearch.trim()) sp.set("q", customerSearch.trim());
      const res = await fetch(`/api/customers?${sp.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCustomers(data.customers ?? []);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [customerSearch, me]);

  const serviceById = useMemo(
    () => new Map(services.map((s) => [s.id, s])),
    [services]
  );

  // Perhitungan otomatis subtotal, diskon, biaya tambahan, total, sisa, dan estimasi selesai
  const summary = useMemo(() => {
    let subtotal = 0;
    let maxDurationHours = 24;
    let hasDuration = false;

    const lineBreakdown = lines.map((l) => {
      const svc = serviceById.get(l.serviceId);
      const qty = Number(l.quantity) || 0;
      const lineSub = svc ? Math.round(svc.price * qty) : 0;
      subtotal += lineSub;
      if (svc) {
        maxDurationHours = hasDuration
          ? Math.max(maxDurationHours, svc.standardDurationHours)
          : svc.standardDurationHours;
        hasDuration = true;
      }
      const belowMin =
        svc?.type === "kiloan" && svc.minWeightKg !== null && qty > 0 && qty < svc.minWeightKg;
      return { ...l, svc, qty, lineSub, belowMin };
    });

    const rawDiscVal = Math.max(0, Math.round(Number(discountValue) || 0));
    const computedDiscount =
      discountType === "persen"
        ? Math.round((subtotal * Math.min(100, rawDiscVal)) / 100)
        : Math.min(subtotal, rawDiscVal);

    const parsedExtraFee = Math.max(0, Math.round(Number(extraFee) || 0));
    const total = Math.max(0, subtotal - computedDiscount + parsedExtraFee);

    let upfront = 0;
    if (paymentMode === "lunas") upfront = total;
    else if (paymentMode === "dp") upfront = Math.max(0, Math.round(Number(dpAmount) || 0));

    const remaining = Math.max(0, total - upfront);
    const autoEstimateDate = calculateEstimatedCompletion(
      new Date(),
      maxDurationHours,
      operatingHours
    );

    return {
      lineBreakdown,
      subtotal,
      computedDiscount,
      parsedExtraFee,
      total,
      upfront,
      remaining,
      maxDurationHours,
      autoEstimateDate,
    };
  }, [lines, serviceById, discountType, discountValue, extraFee, paymentMode, dpAmount, operatingHours]);

  async function handleQuickCreateCustomer() {
    setNewCustError(null);
    setDuplicateCustomer(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newCustName,
        whatsapp: newCustWa,
        shortAddress: newCustAddress || null,
        notes: newCustNotes || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNewCustError(data.error ?? "Gagal membuat pelanggan baru.");
      if (res.status === 409 && data.existingCustomer) {
        setDuplicateCustomer(data.existingCustomer);
      }
      return;
    }
    setSelectedCustomer(data.customer);
    setShowNewCustomer(false);
    setNewCustName("");
    setNewCustWa("");
    setNewCustAddress("");
    setNewCustNotes("");
    setCustomers((prev) => [data.customer, ...prev]);
  }

  function addLine() {
    if (services.length === 0) return;
    const svc = services[0];
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length}`,
        serviceId: svc.id,
        quantity: svc.type === "kiloan" && svc.minWeightKg ? String(svc.minWeightKg) : "1",
      },
    ]);
  }

  function updateLine(key: string, patch: Partial<OrderLineDraft>) {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        if (patch.serviceId) {
          const svc = serviceById.get(patch.serviceId);
          if (svc?.type === "kiloan" && svc.minWeightKg) {
            next.quantity = String(svc.minWeightKg);
          } else {
            next.quantity = "1";
          }
        }
        return next;
      })
    );
  }

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedCustomer) {
      setError("Pilih atau buat pelanggan terlebih dahulu.");
      return;
    }
    if (lines.length === 0) {
      setError("Tambahkan minimal 1 item layanan.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        customerId: selectedCustomer.id,
        items: lines.map((l) => ({
          serviceId: l.serviceId,
          quantity: Number(l.quantity),
        })),
        discountType,
        discountValue: Math.max(0, Math.round(Number(discountValue) || 0)),
        extraFee: summary.parsedExtraFee,
        extraFeeNote: summary.parsedExtraFee > 0 ? extraFeeNote.trim() : null,
        paymentMode,
      };

      if (manualEstimate && manualEstimateValue) {
        payload.estimatedCompletionAt = new Date(manualEstimateValue).toISOString();
      }
      if (paymentMode === "dp") {
        payload.initialPaymentAmount = Math.round(Number(dpAmount) || 0);
        payload.initialPaymentMethod = paymentMethod;
      } else if (paymentMode === "lunas") {
        payload.initialPaymentMethod = paymentMethod;
      }

      const clientUuid = crypto.randomUUID();
      payload.clientUuid = clientUuid;

      const queueLocally = async () => {
        if (!me?.user.tenantId) {
          setError("Sesi tenant tidak ditemukan untuk penyimpanan offline.");
          return;
        }
        await enqueueOfflineOperation({
          clientUuid,
          tenantId: me.user.tenantId,
          type: "create_order",
          payload,
        });
        setOfflineSavedMsg(
          "Perangkat sedang offline — order disimpan lokal ke antrean sinkronisasi dan akan dikirim otomatis saat koneksi kembali tanpa menggandakan data."
        );
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await queueLocally();
        return;
      }

      try {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Gagal menyimpan order.");
          return;
        }

        router.push(`/order/${data.order.id}`);
        router.refresh();
      } catch {
        await queueLocally();
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat formulir order cepat...
      </main>
    );
  }

  return (
    <TenantShell
      businessName={me.tenant.businessName}
      userName={me.user.name}
      role={me.user.role}
    >
      {me.user.role === "staf_produksi" ? (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-2xl p-6 text-red-900">
          <h1 className="text-lg font-bold">Akses Ditolak (403)</h1>
          <p className="mt-1 text-sm">
            Staf Produksi tidak diperbolehkan membuat order baru. Silakan gunakan Papan Produksi
            untuk memperbarui status cucian.
          </p>
        </div>
      ) : services.length === 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 space-y-3">
          <h1 className="text-lg font-bold text-amber-900">
            Tambahkan Minimal 1 Layanan Aktif Dulu
          </h1>
          <p className="text-sm text-amber-800">
            Outlet belum memiliki layanan aktif. Tambahkan minimal satu layanan sebelum membuat
            order pertama.
          </p>
          <Link
            href="/layanan"
            className="inline-block px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700"
          >
            Buka Layanan &amp; Harga &rarr;
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmitOrder} className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Buat Order Cepat</h1>
              <p className="text-xs text-slate-600">
                Satu layar: pilih/buat pelanggan, tambah item, hitung otomatis, catat DP/lunas.
              </p>
            </div>
            <Link href="/order" className="text-xs font-medium text-teal-700 hover:underline">
              Lihat semua order &rarr;
            </Link>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}
          {offlineSavedMsg && (
            <div role="status" className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-900">
              {offlineSavedMsg}
            </div>
          )}

          {/* 1. Pilih / Buat Pelanggan (US-3) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-sm text-slate-900">1. Pelanggan</h2>
              <button
                type="button"
                onClick={() => {
                  setShowNewCustomer((v) => !v);
                  setNewCustError(null);
                  setDuplicateCustomer(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {showNewCustomer ? "Tutup form baru" : "+ Pelanggan Baru"}
              </button>
            </div>

            {selectedCustomer ? (
              <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-teal-950">{selectedCustomer.name}</p>
                  <p className="text-xs text-teal-800">{selectedCustomer.whatsappNormalized}</p>
                  {selectedCustomer.notes && (
                    <p className="mt-1 text-xs font-semibold text-amber-800">
                      Catatan: {selectedCustomer.notes}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCustomer(null)}
                  className="text-xs font-semibold text-teal-800 underline"
                >
                  Ganti
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Ketik sebagian nama atau nomor WhatsApp pelanggan..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                  {customers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCustomer(c)}
                      className="text-left px-3 py-2 rounded-xl border border-slate-200 hover:border-teal-600 hover:bg-teal-50 text-xs"
                    >
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-slate-500">{c.whatsappNormalized}</p>
                      {c.notes && <p className="text-amber-700 font-medium">{c.notes}</p>}
                    </button>
                  ))}
                  {customers.length === 0 && (
                    <p className="text-xs text-slate-500">
                      Pelanggan tidak ditemukan. Klik &ldquo;+ Pelanggan Baru&rdquo; di atas.
                    </p>
                  )}
                </div>
              </>
            )}

            {showNewCustomer && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-slate-800">
                  Buat Pelanggan Baru (langsung di layar ini)
                </p>
                {newCustError && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-2">
                    <p className="flex items-start gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{newCustError}</span>
                    </p>
                    {duplicateCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(duplicateCustomer);
                          setShowNewCustomer(false);
                        }}
                        className="px-3 py-1 rounded-lg bg-amber-700 text-white font-semibold"
                      >
                        Pilih &ldquo;{duplicateCustomer.name}&rdquo; Sekarang
                      </button>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    placeholder="Nama pelanggan *"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="Nomor WhatsApp * (08...)"
                    value={newCustWa}
                    onChange={(e) => setNewCustWa(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Alamat singkat (opsional)"
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Catatan (mis. alergi deterjen)"
                    value={newCustNotes}
                    onChange={(e) => setNewCustNotes(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleQuickCreateCustomer}
                  disabled={!newCustName.trim() || !newCustWa.trim()}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50"
                >
                  Simpan &amp; Pilih Pelanggan
                </button>
              </div>
            )}
          </section>

          {/* 2. Multi-Item Layanan (US-4) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-slate-900">2. Item Layanan</h2>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-700 text-teal-700 text-xs font-semibold hover:bg-teal-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Item
              </button>
            </div>

            <div className="space-y-3">
              {summary.lineBreakdown.map((line) => (
                <div
                  key={line.key}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                >
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-medium text-slate-700">Layanan</label>
                    <select
                      value={line.serviceId}
                      onChange={(e) => updateLine(line.key, { serviceId: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({formatRupiah(s.price)}/{s.unit} · {s.standardDurationHours}j)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-700">
                      {line.svc?.type === "kiloan"
                        ? `Berat (kg · min ${line.svc.minWeightKg ?? 1})`
                        : `Jumlah (${line.svc?.unit ?? "pcs"})`}
                    </label>
                    <input
                      type="number"
                      step={line.svc?.type === "kiloan" ? "0.1" : "1"}
                      min={line.svc?.type === "kiloan" ? (line.svc.minWeightKg ?? 0.5) : 1}
                      required
                      value={line.quantity}
                      onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2 text-right">
                    <p className="text-[11px] text-slate-500">Subtotal</p>
                    <p className="font-bold text-sm text-slate-900">{formatRupiah(line.lineSub)}</p>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        aria-label="Hapus item"
                        onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                        className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {line.belowMin && line.svc?.minWeightKg && (
                    <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-2 text-xs text-red-700 font-medium">
                      <span>
                        Berat di bawah minimum {line.svc.minWeightKg} kg untuk layanan ini (server
                        menolak berat di bawah minimum agar tagihan nota transparan).
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateLine(line.key, { quantity: String(line.svc?.minWeightKg) })
                        }
                        className="px-2.5 py-1 rounded-lg bg-red-100 text-red-900 font-semibold hover:bg-red-200"
                      >
                        Sesuaikan ke {line.svc.minWeightKg} kg
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* 3. Diskon, Biaya Tambahan & Estimasi Selesai */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h2 className="font-bold text-sm text-slate-900">
              3. Diskon, Biaya Tambahan &amp; Estimasi Selesai
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Jenis Diskon</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="nominal">Nominal (Rp)</option>
                  <option value="persen">Persen (%)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Nilai Diskon ({discountType === "persen" ? "%" : "Rp"})
                </label>
                <input
                  type="number"
                  min={0}
                  max={discountType === "persen" ? 100 : undefined}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Biaya Tambahan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={extraFee}
                  onChange={(e) => setExtraFee(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {summary.parsedExtraFee > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Keterangan Biaya Tambahan *
                </label>
                <input
                  type="text"
                  required
                  value={extraFeeNote}
                  onChange={(e) => setExtraFeeNote(e.target.value)}
                  placeholder="Contoh: Noda membandel / parfum premium / hanger"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <p className="font-semibold text-slate-800">
                    Estimasi Selesai Otomatis (durasi terlama {summary.maxDurationHours} jam,
                    disesuaikan jam buka):
                  </p>
                  <p className="text-teal-800 font-bold mt-0.5">
                    {summary.autoEstimateDate.toLocaleString("id-ID", {
                      weekday: "long",
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={manualEstimate}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setManualEstimate(checked);
                      if (checked && !manualEstimateValue) {
                        setManualEstimateValue(toDatetimeLocalValue(summary.autoEstimateDate));
                      }
                    }}
                  />
                  Ubah manual
                </label>
              </div>
              {manualEstimate && (
                <input
                  type="datetime-local"
                  value={manualEstimateValue}
                  onChange={(e) => setManualEstimateValue(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              )}
            </div>
          </section>

          {/* 4. Pola Pembayaran & Ringkasan Total (US-7) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h2 className="font-bold text-sm text-slate-900">
              4. Pembayaran Awal (Dicatat Manual)
            </h2>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "bayar_saat_ambil", label: "Bayar Saat Ambil" },
                  { id: "dp", label: "DP (Sebagian)" },
                  { id: "lunas", label: "Lunas di Awal" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMode(opt.id)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-semibold border ${
                    paymentMode === opt.id
                      ? "bg-teal-700 text-white border-teal-700"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {paymentMode !== "bayar_saat_ambil" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {paymentMode === "dp" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Nominal DP (Rp) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={Math.max(1, summary.total - 1)}
                      value={dpAmount}
                      onChange={(e) => setDpAmount(e.target.value)}
                      placeholder="Contoh: 15000"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Metode Pembayaran *
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="tunai">Tunai</option>
                    <option value="transfer">Transfer Bank (Manual)</option>
                    <option value="qris_statis">QRIS Statis Outlet (Manual)</option>
                  </select>
                </div>
              </div>
            )}

            {/* Ringkasan hitung otomatis */}
            <div className="p-4 rounded-xl bg-slate-900 text-white space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-300 text-xs">
                <span>Subtotal</span>
                <span>{formatRupiah(summary.subtotal)}</span>
              </div>
              {summary.computedDiscount > 0 && (
                <div className="flex justify-between text-emerald-300 text-xs">
                  <span>
                    Diskon ({discountType === "persen" ? `${discountValue}%` : "nominal"})
                  </span>
                  <span>- {formatRupiah(summary.computedDiscount)}</span>
                </div>
              )}
              {summary.parsedExtraFee > 0 && (
                <div className="flex justify-between text-slate-300 text-xs">
                  <span>Biaya Tambahan ({extraFeeNote || "-"})</span>
                  <span>+ {formatRupiah(summary.parsedExtraFee)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base pt-2 border-t border-slate-700">
                <span>Total Tagihan</span>
                <span>{formatRupiah(summary.total)}</span>
              </div>
              <div className="flex justify-between text-xs text-teal-300">
                <span>Dibayar Sekarang</span>
                <span>{formatRupiah(summary.upfront)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-amber-300">
                <span>Sisa Tagihan</span>
                <span>{formatRupiah(summary.remaining)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-teal-700 text-white font-bold text-sm hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? "Menyimpan Order..." : "Simpan Order Sekarang"}
            </button>
          </section>
        </form>
      )}
    </TenantShell>
  );
}
