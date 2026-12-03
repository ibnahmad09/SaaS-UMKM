import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Contact,
  CreditCard,
  PlusCircle,
  Tag,
  Users,
} from "lucide-react";
import { orders, services } from "@/db/schema";
import { getServerTenantSession } from "@/lib/auth";
import { isOrderLate } from "@/lib/operating-hours";
import { getTenantPlanEntitlements } from "@/lib/subscription-guard";
import { TenantShell } from "@/components/TenantShell";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerTenantSession();
  if (!session) {
    redirect("/login");
  }

  const [activeServices, allOrders, entitlements] = await Promise.all([
    session.scope.findMany(services, eq(services.isActive, true)),
    session.scope.findMany(orders),
    getTenantPlanEntitlements(session.tenantId),
  ]);

  const activeServiceCount = activeServices.length;
  const canCreateOrder = activeServiceCount > 0;
  const planSpec = entitlements.planSpec;
  const remainingTrialDays = entitlements.remainingTrialDays;
  const orderQuota = entitlements.orderQuota;

  const now = new Date();
  const activeOrdersCount = allOrders.filter(
    (o) => o.currentStatus !== "sudah_diambil" && o.currentStatus !== "dibatalkan"
  ).length;
  const lateOrdersCount = allOrders.filter((o) => isOrderLate(o, now)).length;
  const readyOrdersCount = allOrders.filter((o) => o.currentStatus === "siap_diambil").length;

  return (
    <TenantShell
      businessName={session.tenant.businessName}
      userName={session.userName}
      role={session.role}
    >
      <div className="space-y-5">
        {/* Ringkasan status paket — hanya untuk Owner (tidak menampilkan info komersial/keuangan ke Staf Produksi) */}
        {session.role === "owner" && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Status Paket Outlet
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900">
                  {session.tenant.pilotFlag
                    ? "Akses Pilot (Setara Tumbuh)"
                    : session.tenant.status === "trial"
                      ? `Trial 14 Hari (${planSpec.label})`
                      : `Paket ${planSpec.label}`}
                </h1>
                {session.tenant.status === "trial" && (
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                    Sisa {remainingTrialDays} hari
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Modul aktif: <strong>Laundry</strong> · Kuota bulan ini:{" "}
                <strong>{orderQuota.label}</strong>
                {orderQuota.indicator === "kuota_penuh" && (
                  <span className="ml-2 text-red-700 font-bold">
                    (Kuota penuh — order berjalan tetap bisa diselesaikan)
                  </span>
                )}
                {orderQuota.indicator === "peringatan_80" && (
                  <span className="ml-2 text-amber-700 font-bold">(Peringatan 80%)</span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/langganan"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Kelola Langganan
              </Link>
              <Link
                href="/onboarding"
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                {canCreateOrder && session.tenant.onboardingCompletedAt
                  ? "Pengaturan Outlet"
                  : "Lanjutkan Onboarding"}
              </Link>
            </div>
          </section>
        )}

        {/* Pengingat Trial <= 4 hari (US-12 & Addendum hari ke-10/13) untuk Owner */}
        {session.role === "owner" && entitlements.trialReminderDay && (
          <section className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <div>
              <p className="font-bold text-sm">
                Pengingat Trial: Sisa {remainingTrialDays} hari lagi
              </p>
              <p className="mt-0.5">
                Setelah berakhir tanpa pembayaran, akun turun otomatis ke paket Gratis (150
                order/bln) tanpa menghapus data.
              </p>
            </div>
            <Link
              href="/langganan"
              className="px-3.5 py-2 rounded-xl bg-amber-700 text-white font-semibold hover:bg-amber-800"
            >
              Lihat Paket &amp; Cara Bayar Manual &rarr;
            </Link>
          </section>
        )}

        {/* US-1: Bila belum ada layanan aktif, tombol Buat Order menuntun ke pembuatan layanan (bukan error) */}
        {session.role !== "staf_produksi" && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {canCreateOrder ? (
                  <CheckCircle2 className="w-6 h-6 text-teal-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <h2 className="font-bold text-slate-900 text-base">
                    {canCreateOrder
                      ? "Outlet Siap Menerima Order"
                      : "Tambahkan Layanan Aktif Sebelum Membuat Order"}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {canCreateOrder
                      ? `${activeServiceCount} layanan aktif · ${activeOrdersCount} order sedang diproses · ${readyOrdersCount} siap diambil${lateOrdersCount > 0 ? ` · ${lateOrdersCount} terlambat` : ""}.`
                      : "Belum ada layanan aktif. Tambahkan minimal 1 layanan (kiloan, satuan, atau paket) agar kasir bisa mulai membuat order."}
                  </p>
                </div>
              </div>

              {canCreateOrder ? (
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/order/baru"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
                  >
                    <PlusCircle className="w-4 h-4" />
                    Buat Order Cepat
                  </Link>
                  <Link
                    href="/order"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50"
                  >
                    <ClipboardList className="w-4 h-4" />
                    Papan Status
                  </Link>
                </div>
              ) : (
                <Link
                  href={session.role === "owner" ? "/layanan?dari=buat-order" : "/dashboard"}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700"
                >
                  <PlusCircle className="w-4 h-4" />
                  Buat Order &rarr; Tambah Layanan Dulu
                </Link>
              )}
            </div>
          </section>
        )}

        {/* Tampilan khusus Staf Produksi (US-2: nol angka keuangan, fokus kerja cucian & keterlambatan) */}
        {session.role === "staf_produksi" && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-bold text-slate-900">Ringkasan Kerja Produksi</h1>
                <p className="mt-1 text-sm text-slate-600">
                  {activeOrdersCount} cucian aktif · {readyOrdersCount} siap diambil
                  {lateOrdersCount > 0 ? ` · ${lateOrdersCount} melewati estimasi` : ""}.
                </p>
              </div>
              <Link
                href="/order"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
              >
                <ClipboardList className="w-4 h-4" />
                Buka Papan Produksi
              </Link>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Sesuai pembagian peran outlet, akun Staf Produksi hanya fokus pada pembaruan status
              pengerjaan cucian dan tidak memiliki akses ke laporan keuangan, pembayaran, atau
              pengaturan harga.
            </div>
          </section>
        )}

        {/* Pintasan cepat untuk Owner & Kasir */}
        {session.role !== "staf_produksi" && (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Link
              href="/order"
              className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-500 transition-colors"
            >
              <ClipboardList className="w-5 h-5 text-teal-700" />
              <h3 className="mt-2 font-semibold text-slate-900">Order &amp; Papan Status</h3>
              <p className="mt-1 text-xs text-slate-600">
                {activeOrdersCount} order berjalan · {lateOrdersCount} terlambat · Pantau 6 tahap
                cucian &amp; pelunasan.
              </p>
            </Link>
            <Link
              href="/pelanggan"
              className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-500 transition-colors"
            >
              <Contact className="w-5 h-5 text-teal-700" />
              <h3 className="mt-2 font-semibold text-slate-900">Data Pelanggan</h3>
              <p className="mt-1 text-xs text-slate-600">
                Cari cepat, catatan alergi deterjen, peringatan duplikat WA, dan riwayat cucian.
              </p>
            </Link>
            {session.role === "owner" && (
              <>
                <Link
                  href="/laporan"
                  className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-500 transition-colors"
                >
                  <BarChart3 className="w-5 h-5 text-teal-700" />
                  <h3 className="mt-2 font-semibold text-slate-900">Laporan Harian &amp; Pengeluaran</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Omzet per metode pembayaran, piutang belum lunas, dan catat pengeluaran harian.
                  </p>
                </Link>
                <Link
                  href="/layanan"
                  className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-500 transition-colors"
                >
                  <Tag className="w-5 h-5 text-teal-700" />
                  <h3 className="mt-2 font-semibold text-slate-900">Layanan &amp; Harga</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    {activeServiceCount} layanan aktif · Atur kiloan (berat min.), satuan, dan
                    paket.
                  </p>
                </Link>
                <Link
                  href="/staf"
                  className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-500 transition-colors"
                >
                  <Users className="w-5 h-5 text-teal-700" />
                  <h3 className="mt-2 font-semibold text-slate-900">Kelola Akun Staf</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Tambah akun Kasir dan Staf Produksi dengan hak akses terpisah di server.
                  </p>
                </Link>
              </>
            )}
          </section>
        )}
      </div>
    </TenantShell>
  );
}
