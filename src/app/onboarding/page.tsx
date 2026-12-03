"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";

interface TenantProfileData {
  tenant: {
    businessName: string;
    city: string;
    address: string;
    operatingHours: { open: string; close: string; days: string[] };
    qrisStaticText: string | null;
    onboardingCompletedAt: string | null;
  };
  onboarding: {
    activeServicesCount: number;
    canCreateOrder: boolean;
    isCompleted: boolean;
  };
}

const ALL_DAYS = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "minggu"];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [openTime, setOpenTime] = useState("08:00");
  const [closeTime, setCloseTime] = useState("20:00");
  const [days, setDays] = useState<string[]>(ALL_DAYS.slice(0, 6));
  const [qrisStaticText, setQrisStaticText] = useState("");
  const [activeServicesCount, setActiveServicesCount] = useState(0);

  // Langkah 2: Tambah 1 layanan cepat bila tidak pakai preset
  const [svcName, setSvcName] = useState("Cuci Kiloan Reguler");
  const [svcPrice, setSvcPrice] = useState("7000");
  const [svcMinWeight, setSvcMinWeight] = useState("2");
  const [svcDuration, setSvcDuration] = useState("48");

  // Langkah 5: Undang staf opsional
  const [staffName, setStaffName] = useState("");
  const [staffIdentifier, setStaffIdentifier] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState<"kasir" | "staf_produksi">("kasir");

  async function loadProfile() {
    setLoading(true);
    try {
      const res = await fetch("/api/tenant/profile");
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data: TenantProfileData = await res.json();
      if (!res.ok) {
        setError("Gagal memuat profil outlet.");
        return;
      }
      setBusinessName(data.tenant.businessName);
      setCity(data.tenant.city);
      setAddress(data.tenant.address ?? "");
      setOpenTime(data.tenant.operatingHours?.open ?? "08:00");
      setCloseTime(data.tenant.operatingHours?.close ?? "20:00");
      setDays(data.tenant.operatingHours?.days ?? ALL_DAYS.slice(0, 6));
      setQrisStaticText(data.tenant.qrisStaticText ?? "");
      setActiveServicesCount(data.onboarding.activeServicesCount);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveProfilePatch(patch: Record<string, unknown>, nextStep?: number) {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch("/api/tenant/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan.");
        return false;
      }
      setMessage(data.message ?? "Tersimpan.");
      if (nextStep) setStep(nextStep);
      return true;
    } finally {
      setSaving(false);
    }
  }

  async function handleLoadPresets() {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usePresets: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat layanan bawaan.");
        return;
      }
      setMessage(data.message);
      await loadProfile();
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickAddService() {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: svcName,
          type: "kiloan",
          price: Number(svcPrice),
          unit: "kg",
          minWeightKg: Number(svcMinWeight),
          standardDurationHours: Number(svcDuration),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menambahkan layanan.");
        return;
      }
      setMessage("Layanan berhasil ditambahkan!");
      await loadProfile();
    } finally {
      setSaving(false);
    }
  }

  async function handleInviteStaff() {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch("/api/tenant/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: staffName,
          identifier: staffIdentifier,
          password: staffPassword,
          role: staffRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menambahkan staf.");
        return;
      }
      setMessage(data.message);
      setStaffName("");
      setStaffIdentifier("");
      setStaffPassword("");
    } finally {
      setSaving(false);
    }
  }

  async function handleFinishOnboarding() {
    const ok = await saveProfilePatch({ completeOnboarding: true });
    if (ok) {
      router.push("/dashboard");
      router.refresh();
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-sm text-slate-600">
        Memuat panduan onboarding...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
              Onboarding Terpandu (5 Langkah)
            </p>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">{businessName}</h1>
          </div>
          <Link href="/dashboard" className="text-xs font-medium text-slate-600 hover:text-slate-900">
            Ke Beranda &rarr;
          </Link>
        </div>

        {/* Stepper */}
        <div className="mt-5 grid grid-cols-5 gap-2">
          {[
            { n: 1, label: "Profil" },
            { n: 2, label: "Layanan *" },
            { n: 3, label: "Jam Buka" },
            { n: 4, label: "QRIS Statis" },
            { n: 5, label: "Undang Staf" },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n)}
              className={`py-2 px-2 rounded-xl text-xs font-semibold border text-center ${
                step === s.n
                  ? "bg-teal-700 text-white border-teal-700"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {s.n}. {s.label}
            </button>
          ))}
        </div>

        <div className="mt-4 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
          {error && (
            <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}
          {message && (
            <div role="status" className="mb-4 p-3 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-800">
              {message}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900">1. Profil Outlet</h2>
              <div>
                <label className="block text-sm font-medium text-slate-700">Nama Usaha</label>
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Kota</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Alamat Outlet</label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-sm text-slate-600 hover:underline"
                >
                  Lewati dulu
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveProfilePatch({ businessName, city, address }, 2)}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
                >
                  Simpan &amp; Lanjut
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">2. Layanan &amp; Harga Awal</h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Wajib memiliki minimal <strong>1 layanan aktif</strong> sebelum menyelesaikan
                    onboarding dan menerima order.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                    activeServicesCount > 0
                      ? "bg-teal-50 text-teal-800 border border-teal-200"
                      : "bg-amber-50 text-amber-800 border border-amber-200"
                  }`}
                >
                  {activeServicesCount > 0 && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {activeServicesCount} layanan aktif
                </span>
              </div>

              <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-teal-900 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    Pakai 5 Layanan Bawaan Laundry
                  </p>
                  <p className="text-xs text-teal-800 mt-0.5">
                    Cuci Kiloan Reguler, Express, Setrika Saja, Bedcover Satuan, dan Paket Hemat 5
                    Kg — bisa diubah kapan saja.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleLoadPresets}
                  className="px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
                >
                  Tambahkan Layanan Bawaan
                </button>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <p className="text-sm font-semibold text-slate-800">Atau tambah 1 layanan kiloan:</p>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Nama Layanan</label>
                    <input
                      type="text"
                      value={svcName}
                      onChange={(e) => setSvcName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Harga per Kg (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      value={svcPrice}
                      onChange={(e) => setSvcPrice(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Berat Minimum (kg)</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={svcMinWeight}
                      onChange={(e) => setSvcMinWeight(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Durasi Standar (jam)</label>
                    <input
                      type="number"
                      min={1}
                      value={svcDuration}
                      onChange={(e) => setSvcDuration(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <Link href="/layanan" className="text-xs font-medium text-teal-700 hover:underline">
                    Buka halaman Layanan &amp; Harga lengkap &rarr;
                  </Link>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleQuickAddService}
                    className="px-4 py-2 rounded-xl border border-teal-700 text-teal-700 text-xs font-semibold hover:bg-teal-50"
                  >
                    + Simpan Layanan Ini
                  </button>
                </div>
              </div>

              <div className="flex justify-between pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setStep(1)} className="text-sm text-slate-600">
                  &larr; Kembali
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
                >
                  Lanjut ke Jam Operasional
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900">3. Jam Operasional</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Jam Buka</label>
                  <input
                    type="time"
                    value={openTime}
                    onChange={(e) => setOpenTime(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Jam Tutup</label>
                  <input
                    type="time"
                    value={closeTime}
                    onChange={(e) => setCloseTime(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <p className="text-sm font-medium text-slate-700 mb-2">Hari Buka</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_DAYS.map((d) => {
                    const checked = days.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setDays((prev) =>
                            checked ? prev.filter((x) => x !== d) : [...prev, d]
                          )
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize border ${
                          checked
                            ? "bg-teal-50 border-teal-600 text-teal-800"
                            : "bg-white border-slate-300 text-slate-600"
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-between pt-2">
                <button type="button" onClick={() => setStep(4)} className="text-sm text-slate-600 hover:underline">
                  Lewati dulu
                </button>
                <button
                  type="button"
                  disabled={saving || days.length === 0}
                  onClick={() =>
                    saveProfilePatch({ operatingHours: { open: openTime, close: closeTime, days } }, 4)
                  }
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
                >
                  Simpan &amp; Lanjut
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900">4. Teks QRIS Statis (Opsional)</h2>
              <p className="text-xs text-slate-600">
                Pada MVP, pembayaran dicatat manual. Outlet tetap memakai QRIS statis miliknya
                sendiri di meja kasir — bukan integrasi payment gateway.
              </p>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Catatan / Instruksi QRIS Statis atau Rekening Transfer
                </label>
                <textarea
                  rows={3}
                  value={qrisStaticText}
                  onChange={(e) => setQrisStaticText(e.target.value)}
                  placeholder="Contoh: Scan QRIS Statis 'Laundry Berkah Jaya' di meja kasir atau transfer BCA 1234567890 a.n. Rina"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-between pt-2">
                <button type="button" onClick={() => setStep(5)} className="text-sm text-slate-600 hover:underline">
                  Lewati dulu
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveProfilePatch({ qrisStaticText: qrisStaticText || null }, 5)}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
                >
                  Simpan &amp; Lanjut
                </button>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900">5. Undang Akun Staf (Opsional)</h2>
              <p className="text-xs text-slate-600">
                Anda bisa menambahkan akun Kasir atau Staf Produksi sekarang, atau nanti melalui
                menu Akun Staf.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Nama Staf</label>
                  <input
                    type="text"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="Contoh: Andi"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Peran</label>
                  <select
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value as "kasir" | "staf_produksi")}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="kasir">Kasir</option>
                    <option value="staf_produksi">Staf Produksi (tanpa akses keuangan)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Nomor WhatsApp / Email</label>
                  <input
                    type="text"
                    value={staffIdentifier}
                    onChange={(e) => setStaffIdentifier(e.target.value)}
                    placeholder="0812..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kata Sandi Awal</label>
                  <input
                    type="password"
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={saving || !staffName || !staffIdentifier || !staffPassword}
                onClick={handleInviteStaff}
                className="px-4 py-2 rounded-xl border border-teal-700 text-teal-700 text-xs font-semibold hover:bg-teal-50 disabled:opacity-50"
              >
                + Tambah Staf Ini
              </button>

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  Status syarat selesai:{" "}
                  <strong className={activeServicesCount > 0 ? "text-teal-700" : "text-amber-700"}>
                    {activeServicesCount > 0
                      ? `${activeServicesCount} layanan aktif (Siap selesai)`
                      : "Belum ada layanan aktif — kembali ke langkah 2"}
                  </strong>
                </p>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleFinishOnboarding}
                  className="px-5 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
                >
                  Selesaikan Onboarding
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
