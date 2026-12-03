import Link from "next/link";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { CheckCircle2 } from "lucide-react";
import { getPublicOrderByToken } from "@/lib/public-tracking";
import { formatRupiah } from "@/lib/plans";
import { PrintReceiptButton } from "@/components/PrintReceiptButton";
import type { PaymentMethod, PaymentType } from "@/db/schema";

export const dynamic = "force-dynamic";

const METHOD_LABELS: Record<PaymentMethod, string> = {
  tunai: "Tunai",
  transfer: "Transfer Bank",
  qris_statis: "QRIS Statis",
};

const TYPE_LABELS: Record<PaymentType, string> = {
  dp: "DP",
  pelunasan: "Pelunasan",
  penuh: "Penuh",
};

export default async function NotaDigitalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const data = await getPublicOrderByToken(token);

  if (!data) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
          <h1 className="text-lg font-bold text-slate-900">Nota Tidak Ditemukan</h1>
          <p className="text-sm text-slate-600">
            Tautan nota digital tidak valid atau sudah tidak tersedia.
          </p>
        </div>
      </main>
    );
  }

  const hdrs = await headers();
  const host = hdrs.get("host") ?? "localhost:3000";
  const proto = hdrs.get("x-forwarded-proto") ?? "http";
  const baseUrl = process.env.APP_BASE_URL?.trim()?.replace(/\/+$/, "") || `${proto}://${host}`;
  const trackingUrl = `${baseUrl}/lacak/${token}`;
  const qrDataUrl = await QRCode.toDataURL(trackingUrl, {
    width: 150,
    margin: 1,
    errorCorrectionLevel: "M",
  });

  return (
    <main className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0">
      <div className="max-w-md mx-auto space-y-3">
        <div className="print:hidden flex items-center justify-between gap-2">
          <Link
            href={`/lacak/${token}`}
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            &larr; Halaman Lacak Status
          </Link>
          <PrintReceiptButton />
        </div>

        <article className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4 print:border-0 print:shadow-none print:rounded-none">
          {/* Header Outlet */}
          <header className="text-center border-b border-dashed border-slate-300 pb-4">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-teal-700">
              Nota Digital Laundry
            </p>
            <h1 className="mt-1 text-lg font-bold text-slate-900">{data.outlet.businessName}</h1>
            {(data.outlet.address || data.outlet.city) && (
              <p className="text-xs text-slate-600 mt-0.5">
                {[data.outlet.address, data.outlet.city].filter(Boolean).join(" · ")}
              </p>
            )}
          </header>

          {/* Info Order */}
          <section className="grid grid-cols-2 gap-y-1.5 text-xs border-b border-dashed border-slate-300 pb-4">
            <span className="text-slate-500">Nomor Order</span>
            <span className="font-bold text-slate-900 text-right">{data.order.orderNumber}</span>

            <span className="text-slate-500">Pelanggan</span>
            <span className="font-semibold text-slate-900 text-right">
              {data.customerNameMasked}
            </span>

            <span className="text-slate-500">Tanggal Masuk</span>
            <span className="text-slate-800 text-right">
              {new Date(data.order.createdAt).toLocaleString("id-ID", {
                timeZone: "Asia/Jakarta",
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              WIB
            </span>

            <span className="text-slate-500">Status Terakhir</span>
            <span className="font-semibold text-teal-800 text-right">
              {data.order.currentStatusLabel}
            </span>

            <span className="text-slate-500">Estimasi Selesai</span>
            <span className="text-slate-800 text-right">
              {data.order.estimatedCompletionAt
                ? new Date(data.order.estimatedCompletionAt).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  }) + " WIB"
                : "-"}
            </span>
          </section>

          {/* Item Snapshot */}
          <section className="space-y-2 border-b border-dashed border-slate-300 pb-4">
            <p className="text-xs font-bold text-slate-700">Rincian Layanan</p>
            {data.items.map((item, idx) => (
              <div key={idx} className="flex items-start justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{item.serviceName}</p>
                  <p className="text-slate-500">
                    {item.quantity} {item.unit} × {formatRupiah(item.unitPriceSnapshot)}
                  </p>
                </div>
                <span className="font-semibold text-slate-900">{formatRupiah(item.subtotal)}</span>
              </div>
            ))}
          </section>

          {/* Total & Sisa Tagihan */}
          <section className="space-y-1.5 text-xs border-b border-dashed border-slate-300 pb-4">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatRupiah(data.order.subtotal)}</span>
            </div>
            {data.order.discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>
                  Diskon (
                  {data.order.discountType === "persen"
                    ? `${data.order.discountValue}%`
                    : "nominal"}
                  )
                </span>
                <span>- {formatRupiah(data.order.discount)}</span>
              </div>
            )}
            {data.order.extraFee > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>
                  Biaya Tambahan
                  {data.order.extraFeeNote ? ` (${data.order.extraFeeNote})` : ""}
                </span>
                <span>+ {formatRupiah(data.order.extraFee)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-sm text-slate-900 pt-2 border-t border-slate-200">
              <span>Total</span>
              <span>{formatRupiah(data.order.total)}</span>
            </div>
            <div className="flex justify-between text-teal-800">
              <span>Pembayaran Tercatat</span>
              <span className="font-semibold">{formatRupiah(data.order.paidTotal)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm pt-1">
              <span>Sisa Tagihan</span>
              <span
                className={
                  data.order.remainingBalance === 0 ? "text-emerald-700" : "text-amber-800"
                }
              >
                {formatRupiah(data.order.remainingBalance)}
              </span>
            </div>
            {data.order.remainingBalance === 0 && (
              <div className="pt-1 flex justify-end">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  LUNAS
                </span>
              </div>
            )}
          </section>

          {/* Riwayat Pembayaran Tercatat */}
          {data.payments.length > 0 && (
            <section className="space-y-1.5 text-xs border-b border-dashed border-slate-300 pb-4">
              <p className="font-bold text-slate-700">Riwayat Pembayaran</p>
              {data.payments.map((p, idx) => (
                <div key={idx} className="flex justify-between text-slate-600">
                  <span>
                    {TYPE_LABELS[p.paymentType]} ({METHOD_LABELS[p.method]})
                  </span>
                  <span className="font-semibold text-slate-900">{formatRupiah(p.amount)}</span>
                </div>
              ))}
            </section>
          )}

          {/* Instruksi QRIS Statis Outlet (bila ada & belum lunas) */}
          {data.outlet.qrisStaticText && data.order.remainingBalance > 0 && (
            <section className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
              <p className="font-semibold text-slate-900">Info Pembayaran Outlet:</p>
              <p className="mt-0.5">{data.outlet.qrisStaticText}</p>
            </section>
          )}

          {/* QR Code Lacak Status */}
          <footer className="pt-2 flex flex-col items-center text-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt="QR Lacak Status Cucian"
              width={144}
              height={144}
              className="rounded-xl border border-slate-200 p-1 bg-white"
            />
            <p className="text-xs font-semibold text-slate-800">
              Scan QR untuk cek status cucian Anda
            </p>
            <p className="text-[10px] text-slate-500 break-all">{trackingUrl}</p>
          </footer>
        </article>
      </div>
    </main>
  );
}
