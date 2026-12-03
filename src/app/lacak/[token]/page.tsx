import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, FileText } from "lucide-react";
import { getPublicOrderByToken } from "@/lib/public-tracking";
import { getStageIndex, ORDER_STATUS_LABELS, PRODUCTION_STAGES } from "@/lib/order-status";
import { formatRupiah } from "@/lib/plans";

export const dynamic = "force-dynamic";

export default async function PublicTrackOrderPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const data = await getPublicOrderByToken(token);

  if (!data) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Order Tidak Ditemukan</h1>
          <p className="text-sm text-slate-600">
            Tautan atau kode QR lacak ini tidak valid. Pastikan Anda membuka tautan persis dari
            nota digital laundry Anda.
          </p>
        </div>
      </main>
    );
  }

  const currentIdx = getStageIndex(data.order.currentStatus);

  return (
    <main className="min-h-screen bg-slate-50 py-6 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <header className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Lacak Status Cucian
          </p>
          <h1 className="mt-1 text-xl font-bold text-slate-900">{data.outlet.businessName}</h1>
          {data.outlet.city && <p className="text-xs text-slate-500">{data.outlet.city}</p>}

          <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">Nomor Order</p>
              <p className="text-base font-bold text-slate-900">{data.order.orderNumber}</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Pelanggan: <strong className="text-slate-900">{data.customerNameMasked}</strong>
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-teal-100 text-teal-900">
                {data.order.currentStatusLabel}
              </span>
              {data.order.isLate && (
                <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-red-100 text-red-800">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Melewati Estimasi
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Progress 6 Tahap */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="font-bold text-sm text-slate-900">Tahap Pengerjaan</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {PRODUCTION_STAGES.map((stage, idx) => {
              const reached = currentIdx >= idx;
              const isCurrent = stage === data.order.currentStatus;
              return (
                <div
                  key={stage}
                  className={`p-2.5 rounded-xl text-center text-xs font-semibold border ${
                    isCurrent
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

          <div className="pt-2 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-700">
            <Clock className="w-4 h-4 text-teal-700 shrink-0" />
            <span>
              Estimasi selesai:{" "}
              <strong>
                {data.order.estimatedCompletionAt
                  ? new Date(data.order.estimatedCompletionAt).toLocaleString("id-ID", {
                      timeZone: "Asia/Jakarta",
                      weekday: "long",
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    }) + " WIB"
                  : "-"}
              </strong>
            </span>
          </div>
        </section>

        {/* Ringkasan Tagihan */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm text-slate-900">Ringkasan Tagihan</h2>
            {data.order.remainingBalance === 0 ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5" />
                LUNAS
              </span>
            ) : (
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                Belum Lunas
              </span>
            )}
          </div>
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Total Order</span>
              <span className="font-semibold text-slate-900">
                {formatRupiah(data.order.total)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Sudah Dibayar</span>
              <span className="font-semibold text-teal-800">
                {formatRupiah(data.order.paidTotal)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-bold">
              <span>Sisa Tagihan</span>
              <span
                className={
                  data.order.remainingBalance > 0 ? "text-amber-800" : "text-emerald-700"
                }
              >
                {formatRupiah(data.order.remainingBalance)}
              </span>
            </div>
          </div>

          <Link
            href={`/nota/${token}`}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl border border-teal-700 text-teal-800 text-xs font-semibold hover:bg-teal-50"
          >
            <FileText className="w-4 h-4" />
            Lihat Nota Digital Lengkap
          </Link>
        </section>

        {/* Garis Waktu Status */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="font-bold text-sm text-slate-900">Garis Waktu Order</h2>
          <ol className="space-y-2.5 border-l-2 border-teal-200 pl-4">
            {data.timeline.map((step, idx) => (
              <li key={idx} className="text-xs">
                <p className="font-semibold text-slate-900">{step.toStatusLabel}</p>
                <p className="text-slate-500">
                  {new Date(step.changedAt).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}{" "}
                  WIB
                </p>
              </li>
            ))}
          </ol>
        </section>

        <p className="text-center text-[11px] text-slate-400">
          Halaman pelacakan publik · Tanpa login pelanggan · Hanya menampilkan status order pemilik
          tautan ini.
        </p>
      </div>
    </main>
  );
}
