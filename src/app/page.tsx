import Link from "next/link";
import { ShieldCheck, Store, UserCheck, Wrench } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen flex flex-col justify-between bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold text-sm">
              MD
            </div>
            <div>
              <p className="font-semibold text-slate-900 leading-tight">Mall Digital UMKM</p>
              <p className="text-xs text-slate-500">Modul Laundry · Sprint 1 Fondasi</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="px-3.5 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            >
              Masuk Outlet
            </Link>
            <Link
              href="/daftar"
              className="px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800"
            >
              Daftar Gratis
            </Link>
          </div>
        </div>
      </header>

      <section className="max-w-5xl mx-auto px-4 py-12 w-full">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
            Trial 14 Hari Akses Tumbuh · Tanpa Kartu
          </span>
          <h1 className="mt-4 text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
            Operasional Laundry Lebih Rapi, Aman Multi-Tenant, Siap Offline
          </h1>
          <p className="mt-4 text-base text-slate-600 leading-relaxed">
            Satu platform untuk outlet laundry kiloan, satuan, dan paket. Pisahkan akses
            pemilik, kasir, dan staf produksi sejak hari pertama.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/daftar"
              className="px-5 py-3 text-sm font-semibold bg-teal-700 text-white rounded-xl hover:bg-teal-800 shadow-sm"
            >
              Daftarkan Laundry Baru
            </Link>
            <Link
              href="/login"
              className="px-5 py-3 text-sm font-semibold bg-white text-slate-800 border border-slate-300 rounded-xl hover:bg-slate-50"
            >
              Masuk sebagai Pemilik / Staf
            </Link>
            <Link
              href="/admin/login"
              className="px-5 py-3 text-sm font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800"
            >
              Admin Platform v0
            </Link>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <ShieldCheck className="w-5 h-5 text-teal-700" />
            <h2 className="mt-3 font-semibold text-slate-900 text-sm">Isolasi Data Ketat</h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Setiap usaha terpisah secara logis lewat sesi login. Data antar-outlet tidak pernah
              tercampur.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <UserCheck className="w-5 h-5 text-teal-700" />
            <h2 className="mt-3 font-semibold text-slate-900 text-sm">3 Peran Outlet Terpisah</h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Pemilik, Kasir, dan Staf Produksi. Staf produksi tidak dapat melihat laporan keuangan
              atau harga.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <Store className="w-5 h-5 text-teal-700" />
            <h2 className="mt-3 font-semibold text-slate-900 text-sm">Layanan &amp; Harga Snapshot</h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Kiloan (berat minimum), satuan, dan paket. Kenaikan harga tidak mengubah nota order
              lama.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <Wrench className="w-5 h-5 text-teal-700" />
            <h2 className="mt-3 font-semibold text-slate-900 text-sm">Kejujuran MVP</h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              WhatsApp satu-ketuk (bukan API otomatis) &amp; pembayaran dicatat manual (tunai /
              transfer / QRIS statis).
            </p>
          </div>
        </div>

        <div className="mt-8 bg-white border border-slate-200 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Paket Freemium Opsi A (Terkunci)</h3>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-semibold text-slate-900">Gratis · Rp0/bln</p>
              <p className="text-slate-600 mt-1">1 outlet, 2 pengguna, 150 order/bln, maks. 10 layanan</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-semibold text-slate-900">Dasar · Rp49.000/bln</p>
              <p className="text-slate-600 mt-1">1 outlet, 3 pengguna, 600 order/bln, export CSV</p>
            </div>
            <div className="p-3 rounded-xl bg-teal-50 border border-teal-200">
              <p className="font-semibold text-teal-900">Tumbuh · Rp99.000/bln</p>
              <p className="text-teal-800 mt-1">1 outlet, 10 pengguna + staf produksi, 2.000 order/bln</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-semibold text-slate-900">Pro · Rp199.000/bln</p>
              <p className="text-slate-600 mt-1">Sampai 3 outlet, pengguna &amp; order tanpa batas wajar</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Modul aktif: <strong>Laundry</strong>. Modul <strong>Toko Kelontong</strong> dan{" "}
            <strong>Bisnis Bucket</strong> berlabel <em>Segera</em> (menunggu gerbang pilot Laundry).
          </p>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-4">
        <div className="max-w-5xl mx-auto px-4 text-xs text-slate-500 flex flex-wrap justify-between gap-2">
          <span>Mall Digital UMKM — Modul Laundry (MVP Sprint 1)</span>
          <span>PWA-ready · Bahasa Indonesia</span>
        </div>
      </footer>
    </main>
  );
}
