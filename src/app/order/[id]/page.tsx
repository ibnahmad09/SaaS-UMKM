"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  MessageCircle,
  RotateCcw,
} from "lucide-react";
import type { OrderStatus, PaymentMethod, PaymentType, TenantRoleName } from "@/db/schema";
import {
  getAllowedForwardTargets,
  getStageIndex,
  ORDER_STATUS_LABELS,
  PRODUCTION_STAGES,
} from "@/lib/order-status";
import { formatRupiah } from "@/lib/plans";
import {
  WHATSAPP_TEMPLATE_LABELS,
  type WhatsappTemplateType,
} from "@/lib/whatsapp-templates";
import { QrCodeBox } from "@/components/QrCodeBox";
import { TenantShell } from "@/components/TenantShell";

interface OrderDetailData {
  order: {
    id: string;
    orderNumber: string;
    currentStatus: OrderStatus;
    estimatedCompletionAt: string | null;
    isLate: boolean;
    subtotal?: number;
    discount?: number;
    discountType?: "nominal" | "persen";
    discountValue?: number;
    extraFee?: number;
    extraFeeNote?: string | null;
    total?: number;
    paidTotal?: number;
    remainingBalance?: number;
    hasPaymentConflict?: boolean;
    paymentConflictCount?: number;
    unpaidPickupConfirmed?: boolean;
    unpaidPickupReason?: string | null;
    publicTrackingToken?: string;
    createdAt: string;
  };
  customer: {
    id: string;
    name: string;
    whatsapp?: string;
    notes: string | null;
  } | null;
  items: Array<{
    id: string;
    serviceNameSnapshot: string;
    serviceTypeSnapshot: string;
    unitSnapshot: string;
    unitPriceSnapshot?: number;
    quantity: number;
    subtotal?: number;
  }>;
  history: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    changedByName: string;
    changedAt: string;
    source: string;
    reason: string | null;
    conflictNote?: string | null;
    isConflict?: boolean;
  }>;
  payments?: Array<{
    id: string;
    amount: number;
    method: PaymentMethod;
    paymentType: PaymentType;
    paidAt: string;
    conflictFlag?: boolean;
    conflictNote?: string | null;
    recordedByName: string;
  }>;
  notificationLogs?: Array<{
    id: string;
    templateType: WhatsappTemplateType;
    channel: string;
    clickedAt: string;
    clickedByName: string;
  }>;
}

interface MeData {
  user: { name: string; role: TenantRoleName };
  tenant: { businessName: string };
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  tunai: "Tunai",
  transfer: "Transfer Bank",
  qris_statis: "QRIS Statis",
};

const PAYMENT_TYPE_LABELS: Record<PaymentType, string> = {
  dp: "DP",
  pelunasan: "Pelunasan",
  penuh: "Penuh (Lunas)",
};

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [me, setMe] = useState<MeData | null>(null);
  const [detail, setDetail] = useState<OrderDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Konfirmasi eksplisit ambil belum lunas (US-7)
  const [showUnpaidConfirm, setShowUnpaidConfirm] = useState(false);
  const [unpaidReason, setUnpaidReason] = useState("");

  // Mundur status (Owner only, wajib alasan — US-6 & PRD §7)
  const [backwardTarget, setBackwardTarget] = useState<OrderStatus>("diterima");
  const [backwardReason, setBackwardReason] = useState("");

  // Catat pembayaran (Owner & Kasir — US-7)
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("tunai");
  const [payType, setPayType] = useState<PaymentType>("pelunasan");
  const [waPreviewUrl, setWaPreviewUrl] = useState<string | null>(null);
  const [waPreviewMessage, setWaPreviewMessage] = useState<string | null>(null);

  async function loadDetail() {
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

      const res = await fetch(`/api/orders/${params.id}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Order tidak ditemukan.");
        return;
      }
      setDetail(data);
      if (typeof data.order.remainingBalance === "number" && data.order.remainingBalance > 0) {
        setPayAmount(String(data.order.remainingBalance));
        setPayType((data.order.paidTotal ?? 0) > 0 ? "pelunasan" : "penuh");
      }
      const idx = getStageIndex(data.order.currentStatus);
      if (idx > 0) {
        setBackwardTarget(PRODUCTION_STAGES[idx - 1]);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  async function handleStatusChange(
    toStatus: OrderStatus,
    extra?: { reason?: string; confirmUnpaidPickup?: boolean }
  ) {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${params.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toStatus,
          reason: extra?.reason,
          confirmUnpaidPickup: extra?.confirmUnpaidPickup,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "UNPAID_PICKUP_CONFIRMATION_REQUIRED") {
          setShowUnpaidConfirm(true);
        }
        setError(data.error ?? "Gagal mengubah status.");
        return;
      }
      setShowUnpaidConfirm(false);
      setUnpaidReason("");
      setBackwardReason("");
      setFeedback(`Status diperbarui menjadi "${ORDER_STATUS_LABELS[toStatus]}".`);
      await loadDetail();
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${params.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Math.round(Number(payAmount) || 0),
          method: payMethod,
          paymentType: payType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mencatat pembayaran.");
        return;
      }
      setFeedback(
        data.remainingBalance === 0
          ? "Pembayaran tercatat. Tagihan kini LUNAS!"
          : `Pembayaran tercatat. Sisa tagihan: ${formatRupiah(data.remainingBalance)}.`
      );
      await loadDetail();
    } finally {
      setBusy(false);
    }
  }

  async function handleWhatsappOneTap(templateType: WhatsappTemplateType) {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${params.id}/whatsapp-click`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateType }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyiapkan pesan WhatsApp.");
        return;
      }
      setWaPreviewUrl(data.waMeUrl);
      setWaPreviewMessage(data.message);
      setFeedback(
        `Klik template "${WHATSAPP_TEMPLATE_LABELS[templateType]}" tercatat di notification_logs. Tekan kirim sendiri di aplikasi WhatsApp.`
      );
      window.open(data.waMeUrl, "_blank", "noopener,noreferrer");
      await loadDetail();
    } finally {
      setBusy(false);
    }
  }

  if (loading && !me) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat detail order...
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
        <Link
          href="/order"
          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Papan Status
        </Link>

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

        {detail && (
          <>
            {/* Header Order */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-slate-900">
                      {detail.order.orderNumber}
                    </h1>
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-800">
                      {ORDER_STATUS_LABELS[detail.order.currentStatus]}
                    </span>
                    {detail.order.isLate && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-800">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        TERLAMBAT
                      </span>
                    )}
                    {!isStaffProduksi && detail.order.hasPaymentConflict && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Konflik pembayaran
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-700">
                    Pelanggan: <strong>{detail.customer?.name ?? "-"}</strong>
                    {!isStaffProduksi && detail.customer?.whatsapp
                      ? ` · ${detail.customer.whatsapp}`
                      : ""}
                  </p>
                  {detail.customer?.notes && (
                    <p className="mt-1 text-xs font-semibold text-amber-800">
                      Catatan pelanggan: {detail.customer.notes}
                    </p>
                  )}
                </div>

                {detail.order.estimatedCompletionAt && (
                  <div className="text-right text-xs">
                    <p className="text-slate-500">Estimasi Selesai</p>
                    <p className="font-bold text-slate-900">
                      {new Date(detail.order.estimatedCompletionAt).toLocaleString("id-ID", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                )}
              </div>

              {/* 6 Tahap Progress Bar */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {PRODUCTION_STAGES.map((stage, idx) => {
                  const currentIdx = getStageIndex(detail.order.currentStatus);
                  const reached = currentIdx >= idx;
                  return (
                    <div
                      key={stage}
                      className={`p-2 rounded-xl text-center text-[11px] font-semibold border ${
                        stage === detail.order.currentStatus
                          ? "bg-teal-700 text-white border-teal-700"
                          : reached
                            ? "bg-teal-50 text-teal-800 border-teal-200"
                            : "bg-slate-50 text-slate-400 border-slate-200"
                      }`}
                    >
                      {idx + 1}. {ORDER_STATUS_LABELS[stage]}
                    </div>
                  );
                })}
              </div>

              {/* Tombol Maju Status 1 Ketukan */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                {getAllowedForwardTargets(detail.order.currentStatus)
                  .filter((t) => !(isStaffProduksi && t === "sudah_diambil"))
                  .map((target) => (
                    <button
                      key={target}
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusChange(target)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
                    >
                      <ArrowRight className="w-4 h-4" />
                      {target === "siap_diambil" &&
                      detail.order.currentStatus === "dikeringkan"
                        ? "Lewati Setrika → Siap Diambil"
                        : `Lanjut ke ${ORDER_STATUS_LABELS[target]}`}
                    </button>
                  ))}
              </div>

              {/* Dialog Konfirmasi Eksplisit Ambil Belum Lunas (US-7) */}
              {showUnpaidConfirm && !isStaffProduksi && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3">
                  <p className="text-sm font-bold text-amber-950">
                    Konfirmasi Eksplisit: Order Belum Lunas (Sisa{" "}
                    {formatRupiah(detail.order.remainingBalance ?? 0)})
                  </p>
                  <p className="text-xs text-amber-900">
                    Sebaiknya lunasi tagihan terlebih dahulu. Bila pelanggan tetap mengambil cucian
                    sebelum lunas, tulis alasan konfirmasi di bawah agar tercatat di riwayat.
                  </p>
                  <input
                    type="text"
                    value={unpaidReason}
                    onChange={(e) => setUnpaidReason(e.target.value)}
                    placeholder="Alasan konfirmasi (contoh: Pelanggan tetap bayar besok)"
                    className="w-full rounded-xl border border-amber-400 bg-white px-3 py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy || unpaidReason.trim().length < 3}
                      onClick={() =>
                        handleStatusChange("sudah_diambil", {
                          confirmUnpaidPickup: true,
                          reason: unpaidReason,
                        })
                      }
                      className="px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 disabled:opacity-50"
                    >
                      Konfirmasi &amp; Tandai Sudah Diambil
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowUnpaidConfirm(false)}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}

              {/* Mundur Status (Owner Only + Alasan Wajib) */}
              {me.user.role === "owner" && getStageIndex(detail.order.currentStatus) > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5" />
                    Mundurkan Status (Khusus Pemilik · Wajib Alasan)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={backwardTarget}
                      onChange={(e) => setBackwardTarget(e.target.value as OrderStatus)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      {PRODUCTION_STAGES.slice(
                        0,
                        getStageIndex(detail.order.currentStatus)
                      ).map((stage) => (
                        <option key={stage} value={stage}>
                          {ORDER_STATUS_LABELS[stage]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={backwardReason}
                      onChange={(e) => setBackwardReason(e.target.value)}
                      placeholder="Alasan mundur status (wajib)..."
                      className="flex-1 min-w-[200px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy || backwardReason.trim().length < 3}
                      onClick={() =>
                        handleStatusChange(backwardTarget, { reason: backwardReason })
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900 disabled:opacity-50"
                    >
                      Mundurkan
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Daftar Item Layanan */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5">
              <h2 className="font-bold text-sm text-slate-900">Item Cucian (Harga Snapshot)</h2>
              <div className="mt-3 divide-y divide-slate-200 text-sm">
                {detail.items.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{item.serviceNameSnapshot}</p>
                      <p className="text-xs text-slate-600">
                        {item.quantity} {item.unitSnapshot}
                        {!isStaffProduksi && typeof item.unitPriceSnapshot === "number"
                          ? ` × ${formatRupiah(item.unitPriceSnapshot)}`
                          : ""}
                      </p>
                    </div>
                    {!isStaffProduksi && typeof item.subtotal === "number" && (
                      <p className="font-bold text-slate-900">{formatRupiah(item.subtotal)}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Panel Pembayaran (Owner & Kasir SAJA — tidak pernah tampil untuk Staf Produksi) */}
            {!isStaffProduksi && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-sm text-slate-900">
                    Pembayaran &amp; Sisa Tagihan (Dicatat Manual)
                  </h2>
                  {detail.order.remainingBalance === 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      LUNAS
                    </span>
                  ) : (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                      Sisa Tagihan: {formatRupiah(detail.order.remainingBalance ?? 0)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500">Subtotal</p>
                    <p className="font-bold text-slate-900 mt-0.5">
                      {formatRupiah(detail.order.subtotal ?? 0)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500">Diskon / Tambahan</p>
                    <p className="font-bold text-slate-900 mt-0.5">
                      -{formatRupiah(detail.order.discount ?? 0)} / +
                      {formatRupiah(detail.order.extraFee ?? 0)}
                    </p>
                    {detail.order.extraFeeNote && (
                      <p className="text-[11px] text-slate-500 truncate">
                        {detail.order.extraFeeNote}
                      </p>
                    )}
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-500">Total / Terbayar</p>
                    <p className="font-bold text-slate-900 mt-0.5">
                      {formatRupiah(detail.order.total ?? 0)} /{" "}
                      {formatRupiah(detail.order.paidTotal ?? 0)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-amber-800">Sisa Tagihan</p>
                    <p className="font-bold text-amber-950 mt-0.5">
                      {formatRupiah(detail.order.remainingBalance ?? 0)}
                    </p>
                  </div>
                </div>

                {(detail.order.remainingBalance ?? 0) > 0 &&
                  detail.order.currentStatus !== "dibatalkan" && (
                    <form
                      onSubmit={handleRecordPayment}
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                    >
                      <p className="text-xs font-bold text-slate-800">
                        Catat Pembayaran Baru (DP / Pelunasan)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">
                            Nominal (Rp)
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            max={detail.order.remainingBalance}
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">
                            Metode
                          </label>
                          <select
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            <option value="tunai">Tunai</option>
                            <option value="transfer">Transfer Bank</option>
                            <option value="qris_statis">QRIS Statis</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">
                            Jenis
                          </label>
                          <select
                            value={payType}
                            onChange={(e) => setPayType(e.target.value as PaymentType)}
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            <option value="dp">DP</option>
                            <option value="pelunasan">Pelunasan</option>
                            <option value="penuh">Penuh</option>
                          </select>
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
                      >
                        Catat Pembayaran
                      </button>
                    </form>
                  )}

                {detail.order.hasPaymentConflict && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-950 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        Konflik pembayaran terdeteksi ({detail.order.paymentConflictCount ?? 1}{" "}
                        catatan)
                      </p>
                      <p className="mt-0.5">
                        Pembayaran dari antrean offline bertabrakan dengan tagihan server dan tidak
                        menimpa pembayaran lama. Mohon verifikasi manual oleh Pemilik sesuai SOP.
                      </p>
                    </div>
                  </div>
                )}

                {/* Riwayat Pembayaran */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Riwayat Pembayaran</p>
                  {!detail.payments || detail.payments.length === 0 ? (
                    <p className="text-xs text-slate-500">Belum ada pembayaran tercatat.</p>
                  ) : (
                    detail.payments.map((p) => (
                      <div
                        key={p.id}
                        className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                          p.conflictFlag
                            ? "bg-rose-50 border-rose-300"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-slate-900">
                              {PAYMENT_TYPE_LABELS[p.paymentType]} · {METHOD_LABELS[p.method]}
                            </p>
                            {p.conflictFlag && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-200 text-rose-950">
                                Konflik pembayaran · Perlu verifikasi owner
                              </span>
                            )}
                          </div>
                          {p.conflictNote && (
                            <p className="text-rose-800 mt-0.5">{p.conflictNote}</p>
                          )}
                          <p className="text-slate-500 mt-0.5">
                            {new Date(p.paidAt).toLocaleString("id-ID")} · dicatat oleh{" "}
                            {p.recordedByName}
                          </p>
                        </div>
                        <span
                          className={`font-bold ${
                            p.conflictFlag ? "text-rose-800 line-through" : "text-teal-800"
                          }`}
                        >
                          {formatRupiah(p.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}

            {/* Nota Digital, QR Lacak Publik & WhatsApp Satu-Ketuk (Owner & Kasir SAJA — US-8 & US-9) */}
            {!isStaffProduksi && detail.order.publicTrackingToken && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-2 flex-1 min-w-[240px]">
                    <h2 className="font-bold text-sm text-slate-900">
                      Nota Digital, QR Lacak &amp; WhatsApp Satu-Ketuk
                    </h2>
                    <p className="text-xs text-slate-600">
                      Bagikan nota digital atau arahkan pelanggan memindai QR untuk melihat status
                      cucian tanpa login.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        href={`/nota/${detail.order.publicTrackingToken}`}
                        target="_blank"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Buka / Cetak Nota Digital
                      </Link>
                      <Link
                        href={`/lacak/${detail.order.publicTrackingToken}`}
                        target="_blank"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Buka Halaman Lacak Publik
                      </Link>
                    </div>

                    {/* Tombol WhatsApp Satu-Ketuk (US-9) */}
                    <div className="pt-3 border-t border-slate-200 space-y-2">
                      <p className="text-xs font-semibold text-slate-800">
                        Kirim Info via WhatsApp (Satu-Ketuk · Bukan API Otomatis)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            "order_diterima",
                            "siap_diambil",
                            "pengingat_belum_lunas",
                          ] as WhatsappTemplateType[]
                        ).map((tpl) => (
                          <button
                            key={tpl}
                            type="button"
                            disabled={busy}
                            onClick={() => handleWhatsappOneTap(tpl)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            WA: {WHATSAPP_TEMPLATE_LABELS[tpl]}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Menekan tombol akan menyiapkan pesan &amp; membuka WhatsApp. Kasir tetap
                        menekan kirim sendiri; sistem mencatat klik (bukan status pesan terkirim
                        otomatis).
                      </p>

                      {waPreviewMessage && waPreviewUrl && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-1.5">
                          <p className="font-semibold text-emerald-900">Pesan disiapkan:</p>
                          <p className="text-emerald-950">{waPreviewMessage}</p>
                          <a
                            href={waPreviewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
                          >
                            Buka ulang WhatsApp &rarr;
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    <QrCodeBox
                      value={
                        typeof window !== "undefined"
                          ? `${window.location.origin}/lacak/${detail.order.publicTrackingToken}`
                          : `/lacak/${detail.order.publicTrackingToken}`
                      }
                      size={136}
                      label="QR Lacak Pelanggan"
                    />
                  </div>
                </div>

                {/* Riwayat Klik WhatsApp */}
                {detail.notificationLogs && detail.notificationLogs.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      Riwayat Klik WhatsApp ({detail.notificationLogs.length})
                    </p>
                    {detail.notificationLogs.map((log) => (
                      <div
                        key={log.id}
                        className="text-xs text-slate-600 flex flex-wrap justify-between gap-2 py-1"
                      >
                        <span>
                          <strong>{WHATSAPP_TEMPLATE_LABELS[log.templateType]}</strong> (
                          <code>{log.channel}</code>) · oleh {log.clickedByName}
                        </span>
                        <span className="text-slate-400">
                          {new Date(log.clickedAt).toLocaleString("id-ID")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Riwayat Perubahan Status */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-sm text-slate-900">Riwayat Perubahan Status</h2>
              <div className="space-y-2">
                {detail.history.map((h) => (
                  <div
                    key={h.id}
                    className={`p-3 rounded-xl border text-xs ${
                      h.isConflict
                        ? "bg-amber-50 border-amber-300"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900">
                        {h.fromStatus
                          ? `${ORDER_STATUS_LABELS[h.fromStatus]} → ${ORDER_STATUS_LABELS[h.toStatus]}`
                          : `Order dibuat (${ORDER_STATUS_LABELS[h.toStatus]})`}
                      </p>
                      {h.isConflict && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-950">
                          Konflik Offline · Tidak Diterapkan
                        </span>
                      )}
                    </div>
                    {h.reason && (
                      <p className="mt-0.5 text-amber-900 font-medium">Alasan: {h.reason}</p>
                    )}
                    {h.conflictNote && (
                      <p className="mt-0.5 text-amber-800">{h.conflictNote}</p>
                    )}
                    <p className="mt-1 text-slate-500">
                      {new Date(h.changedAt).toLocaleString("id-ID")} · {h.changedByName} · sumber:{" "}
                      {h.source}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </TenantShell>
  );
}
