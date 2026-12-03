"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function RegisterPage() {
  const router = useRouter();
  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [businessWhatsapp, setBusinessWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          city,
          ownerName,
          businessWhatsapp,
          address: address || undefined,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Pendaftaran gagal. Periksa kembali data Anda.");
        return;
      }
      router.push("/onboarding");
      router.refresh();
    } catch {
      setError("Tidak dapat terhubung ke server. Periksa koneksi internet Anda.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
        <div className="mb-6">
          <Link href="/" className="text-xs font-medium text-teal-700 hover:underline">
            &larr; Kembali ke beranda
          </Link>
          <h1 className="mt-2 text-xl font-bold text-slate-900">Daftarkan Usaha Laundry</h1>
          <p className="mt-1 text-sm text-slate-600">
            Otomatis aktif <strong>Trial 14 Hari (Akses Tumbuh)</strong> tanpa kartu. Satu nomor
            WhatsApp bisnis berlaku untuk satu outlet.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="businessName" className="block text-sm font-medium text-slate-700">
              Nama Usaha Laundry *
            </label>
            <input
              id="businessName"
              type="text"
              required
              minLength={2}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Contoh: Laundry Berkah Jaya"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="city" className="block text-sm font-medium text-slate-700">
                Kota / Kabupaten *
              </label>
              <input
                id="city"
                type="text"
                required
                minLength={2}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Contoh: Bandung"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label htmlFor="ownerName" className="block text-sm font-medium text-slate-700">
                Nama Pemilik *
              </label>
              <input
                id="ownerName"
                type="text"
                required
                minLength={2}
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Contoh: Ibu Rina"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="businessWhatsapp" className="block text-sm font-medium text-slate-700">
              Nomor WhatsApp Bisnis (Unik) *
            </label>
            <input
              id="businessWhatsapp"
              type="tel"
              required
              value={businessWhatsapp}
              onChange={(e) => setBusinessWhatsapp(e.target.value)}
              placeholder="081234567890 atau +6281234567890"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            <p className="mt-1 text-xs text-slate-500">
              Digunakan juga sebagai akun login Pemilik (Owner).
            </p>
          </div>

          <div>
            <label htmlFor="address" className="block text-sm font-medium text-slate-700">
              Alamat Singkat Outlet (Opsional)
            </label>
            <input
              id="address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Jl. Merdeka No. 12"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Kata Sandi *
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-teal-700 text-white font-semibold text-sm hover:bg-teal-800 disabled:opacity-60"
          >
            {submitting ? "Mendaftarkan..." : "Daftar & Mulai Trial 14 Hari"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-600">
          Sudah punya akun?{" "}
          <Link href="/login" className="font-semibold text-teal-700 hover:underline">
            Masuk di sini
          </Link>
        </p>
      </div>
    </main>
  );
}
