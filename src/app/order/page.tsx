"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, PlusCircle, Search } from "lucide-react";
import type { OrderStatus, TenantRoleName } from "@/db/schema";
import {
  getAllowedForwardTargets,
  ORDER_STATUS_LABELS,
  PRODUCTION_STAGES,
} from "@/lib/order-status";
import { enqueueOfflineOperation, saveTenantCache } from "@/lib/offline-store";
import { formatRupiah } from "@/lib/plans";
import { TenantShell } from "@/components/TenantShell";

interface OrderListItem {
  id: string;
  orderNumber: string;
  customerName: string;
  customerWhatsapp?: string;
  customerNotes: string | null;
  currentStatus: OrderStatus;
  estimatedCompletionAt: string | null;
  isLate: boolean;
  total?: number;
  remainingBalance?: number;
  hasPaymentConflict?: boolean;
  paymentConflictCount?: number;
  createdAt: string;
}

interface MeData {
  user: { name: string; role: TenantRoleName; tenantId: string };
  tenant: { businessName: string };
}

export default function OrdersBoardPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [lateOnly, setLateOnly] = useState(false);
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadAll(opts?: {
    status?: string;
    late?: boolean;
    unpaid?: boolean;
    search?: string;
  }) {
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
      const sVal = opts?.status ?? statusFilter;
      const lVal = opts?.late ?? lateOnly;
      const uVal = opts?.unpaid ?? unpaidOnly;
      const qVal = opts?.search ?? q;

      if (sVal) sp.set("status", sVal);
      if (lVal) sp.set("lateOnly", "true");
      if (uVal && meData.user.role !== "staf_produksi") sp.set("unpaidOnly", "true");
      if (qVal.trim()) sp.set("q", qVal.trim());

      const res = await fetch(`/api/orders?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar order.");
        return;
      }
      setOrders(data.orders ?? []);
      if (meData.user.tenantId) {
        saveTenantCache(meData.user.tenantId, "orders", data.orders ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function quickAdvance(order: OrderListItem, toStatus: OrderStatus) {
    setError(null);
    setFeedback(null);
    setBusyId(order.id);
    try {
      const clientUuid = crypto.randomUUID();
      const queueStatusLocally = async () => {
        if (!me?.user.tenantId) return;
        await enqueueOfflineOperation({
          clientUuid,
          tenantId: me.user.tenantId,
          type: "update_status",
          payload: {
            clientUuid,
            orderId: order.id,
            toStatus,
          },
        });
        setFeedback(
          `Offline: perubahan ${order.orderNumber} → "${ORDER_STATUS_LABELS[toStatus]}" disimpan di antrean lokal.`
        );
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await queueStatusLocally();
        return;
      }

      try {
        const res = await fetch(`/api/orders/${order.id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ toStatus }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.code === "UNPAID_PICKUP_CONFIRMATION_REQUIRED") {
            router.push(`/order/${order.id}?konfirmasiAmbil=1`);
            return;
          }
          setError(data.error ?? "Gagal memperbarui status.");
          return;
        }
        setFeedback(
          `${order.orderNumber} diperbarui ke "${ORDER_STATUS_LABELS[toStatus]}".`
        );
        await loadAll();
      } catch {
        await queueStatusLocally();
      }
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat papan status cucian...
      </main>
    );
  }

  if (!me) return null;

  const isStaffProduksi = me.user.role === "staf_produksi";

  return (
    <TenantShell
      businessName={me.tenant.businessName}
      userName={me.user.name}
      role={me.user.role}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {isStaffProduksi ? "Papan Kerja Produksi (6 Tahap)" : "Daftar Order & Papan Status"}
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Perbarui tahap cucian dengan satu ketukan. Order yang melewati estimasi ditandai{" "}
              <strong className="text-red-700">TERLAMBAT</strong>.
            </p>
          </div>
          {!isStaffProduksi && (
            <Link
              href="/order/baru"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
            >
              <PlusCircle className="w-4 h-4" />
              Order Baru
            </Link>
          )}
        </div>

        {/* Filter 6 tahap + terlambat */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStatusFilter("");
                loadAll({ status: "" });
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                statusFilter === ""
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Semua Tahap
            </button>
            {PRODUCTION_STAGES.map((stage) => (
              <button
                key={stage}
                type="button"
                onClick={() => {
                  setStatusFilter(stage);
                  loadAll({ status: stage });
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  statusFilter === stage
                    ? "bg-teal-700 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {ORDER_STATUS_LABELS[stage]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadAll({ search: q })}
                placeholder="Cari nomor order atau nama pelanggan..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !lateOnly;
                setLateOnly(next);
                loadAll({ late: next });
              }}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border ${
                lateOnly
                  ? "bg-red-600 text-white border-red-600"
                  : "bg-white text-red-700 border-red-200 hover:bg-red-50"
              }`}
            >
              Hanya Terlambat
            </button>

            {!isStaffProduksi && (
              <button
                type="button"
                onClick={() => {
                  const next = !unpaidOnly;
                  setUnpaidOnly(next);
                  loadAll({ unpaid: next });
                }}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border ${
                  unpaidOnly
                    ? "bg-amber-600 text-white border-amber-600"
                    : "bg-white text-amber-800 border-amber-200 hover:bg-amber-50"
                }`}
              >
                Belum Lunas
              </button>
            )}

            <button
              type="button"
              onClick={() => loadAll({ search: q })}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
            >
              Cari
            </button>
          </div>
        </section>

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

        {/* Daftar Kartu Order */}
        {orders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            Tidak ada order yang sesuai filter saat ini.
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const forwardTargets = getAllowedForwardTargets(order.currentStatus).filter(
                (t) => !(isStaffProduksi && t === "sudah_diambil")
              );
              return (
                <article
                  key={order.id}
                  className={`bg-white border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 ${
                    order.isLate ? "border-red-300 ring-1 ring-red-200" : "border-slate-200"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/order/${order.id}`}
                        className="font-bold text-sm text-slate-900 hover:text-teal-700 hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                        {ORDER_STATUS_LABELS[order.currentStatus]}
                      </span>
                      {order.isLate && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800">
                          <AlertTriangle className="w-3 h-3" />
                          TERLAMBAT
                        </span>
                      )}
                      {!isStaffProduksi && typeof order.remainingBalance === "number" && (
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            order.remainingBalance > 0
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {order.remainingBalance > 0
                            ? `Sisa ${formatRupiah(order.remainingBalance)}`
                            : "Lunas"}
                        </span>
                      )}
                      {!isStaffProduksi && order.hasPaymentConflict && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                          <AlertTriangle className="w-3 h-3" />
                          Konflik pembayaran
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-700">
                      Pelanggan: <strong>{order.customerName}</strong>
                      {order.estimatedCompletionAt && (
                        <>
                          {" · "}Estimasi:{" "}
                          {new Date(order.estimatedCompletionAt).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </>
                      )}
                    </p>

                    {order.customerNotes && (
                      <p className="text-xs text-amber-800 font-medium">
                        Catatan pelanggan: {order.customerNotes}
                      </p>
                    )}

                    {!isStaffProduksi && typeof order.total === "number" && (
                      <p className="text-xs text-slate-500">
                        Total tagihan: <strong>{formatRupiah(order.total)}</strong>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {forwardTargets.map((target) => (
                      <button
                        key={target}
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => quickAdvance(order, target)}
                        className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        {target === "siap_diambil" && order.currentStatus === "dikeringkan"
                          ? "Lewati Setrika → Siap"
                          : ORDER_STATUS_LABELS[target]}
                      </button>
                    ))}
                    <Link
                      href={`/order/${order.id}`}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Detail
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </TenantShell>
  );
}
