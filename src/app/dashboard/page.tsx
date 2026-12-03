import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { AlertCircle, CheckCircle2, PlusCircle, Tag, Users } from "lucide-react";
import { services } from "@/db/schema";
import { getServerTenantSession } from "@/lib/auth";
import { getEffectivePlan, getRemainingTrialDays, PLAN_LIMITS } from "@/lib/plans";
import { TenantShell } from "@/components/TenantShell";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerTenantSession();
  if (!session) {
    redirect("/login");
  }

  const activeServices = await session.scope.findMany(services, eq(services.isActive, true));
  const activeServiceCount = activeServices.length;
  const canCreateOrder = activeServiceCount > 0;
  const effectivePlan = getEffectivePlan(session.tenant);
  const planSpec = PLAN_LIMITS[effectivePlan];
  const remainingTrialDays = getRemainingTrialDays(session.tenant);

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
                Modul aktif: <strong>Laundry</strong> · Batas order:{" "}
                {planSpec.maxOrdersPerMonth ? `${planSpec.maxOrdersPerMonth} order/bulan` : "Tanpa batas wajar"}
              </p>
            </div>
            <Link
              href="/onboarding"
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              {canCreateOrder && session.tenant.onboardingCompletedAt
                ? "Lihat Pengaturan Outlet"
                : "Lanjutkan Onboarding"}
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
                      ? `Saat ini tersedia ${activeServiceCount} layanan aktif. Alur kasir input order cepat penuh akan dibuka pada Sprint 2.`
                      : "Belum ada layanan aktif. Tambahkan minimal 1 layanan (kiloan, satuan, atau paket) agar kasir bisa mulai membuat order."}
                  </p>
                </div>
              </div>

              {canCreateOrder ? (
                <Link
                  href="/layanan"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
                >
                  <PlusCircle className="w-4 h-4" />
                  Buat Order (Sprint 2) · Kelola Layanan
                </Link>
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

        {/* Tampilan khusus Staf Produksi (US-2: tidak menampilkan menu/angka keuangan atau pengaturan harga) */}
        {session.role === "staf_produksi" && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5">
            <h1 className="text-lg font-bold text-slate-900">Daftar Kerja Produksi</h1>
            <p className="mt-1 text-sm text-slate-600">
              Anda masuk sebagai <strong>Staf Produksi</strong>. Papan tahap cucian 6 status
              (diterima &rarr; dicuci &rarr; dikeringkan &rarr; disetrika &rarr; siap diambil &rarr;
              sudah diambil) akan hadir pada Sprint 2–3.
            </p>
            <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Sesuai pembagian peran outlet, akun Staf Produksi hanya fokus pada proses pengerjaan
              cucian dan tidak memiliki akses ke laporan keuangan, pembayaran, atau pengaturan
              harga.
            </div>
          </section>
        )}

        {/* Pintasan cepat untuk Owner */}
        {session.role === "owner" && (
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Link
              href="/layanan"
              className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-500 transition-colors"
            >
              <Tag className="w-5 h-5 text-teal-700" />
              <h3 className="mt-2 font-semibold text-slate-900">Layanan &amp; Harga</h3>
              <p className="mt-1 text-xs text-slate-600">
                {activeServiceCount} layanan aktif · Atur kiloan (berat min.), satuan, dan paket.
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
          </section>
        )}
      </div>
    </TenantShell>
  );
}
