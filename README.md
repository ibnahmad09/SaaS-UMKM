# Mall Digital UMKM — Modul Laundry (MVP Lengkap: Sprint 1–4)

Monolith Next.js 15 (App Router) + PostgreSQL + Drizzle ORM + PWA-ready untuk SaaS multi-tenant UMKM Indonesia dengan modul vertikal pertama **Laundry**.

---

## Ringkasan Cakupan MVP (Sprint 1–4)

### Sprint 4 — Offline, Langganan, Billing Manual, & Admin v0 Penuh (A4–A6)
1. **Mode Offline & Sinkronisasi (US-11):** Penyimpanan lokal IndexedDB terikat tenant (`src/lib/offline-store.ts`), indikator permanen jumlah item belum tersinkron (`PwaRegister.tsx`), serta sinkronisasi penuh (`POST /api/sync/offline`) untuk `create_order`, `update_status`, dan `record_payment` dengan idempotency `(tenant_id, client_uuid)`, resolusi konflik status (transisi sah terakhir di server menang, riwayat menyimpan keduanya), dan konflik pembayaran masuk catatan terpisah (`conflict_flag = true`) tanpa menimpa pembayaran lama.
2. **Trial & Enforcement Freemium Opsi A (US-12):** Angka persis Addendum v1.1 (`Gratis` Rp0: 150 order/2 pengguna/10 layanan/laporan 7 hari/tanpa CSV; `Dasar` Rp49rb: 600/3/laporan 90 hari + CSV; `Tumbuh` Rp99rb: 2.000/10 + staf produksi + CSV; `Pro` Rp199rb: 3 outlet/tanpa batas wajar + CSV). Peringatan halus di 80%; jeda order baru di 100% sementara order berjalan tetap bisa diselesaikan & dibayar; downgrade otomatis trial 14 hari → Gratis tanpa menghapus data; pengingat trial hari ke-10 & ke-13 lewat WhatsApp satu-ketuk; `GET /api/reports/export` mulai paket Dasar.
3. **Billing Manual & Invoice:** Halaman Owner `/langganan` + `/api/billing` + `/api/billing/invoices`, konfirmasi manual transfer/QRIS statis oleh Superadmin (`/api/admin/invoices/[id]/confirm`).
4. **Admin Platform v0 Penuh (A1–A6):** Kelola paket, perpanjang trial, beri/cabut pilot (`/api/admin/tenants/[id]/plan`), toggle modul Laundry sambil mengunci Kelontong/Bucket berlabel "Segera" (`/api/admin/tenants/[id]/modules`), serta suspend beralasan & reactivate tanpa merusak data (`/api/admin/tenants/[id]/status`). Seluruh aksi tercatat di `plan_changes` & `admin_audit_logs`.
5. **Persiapan Pilot:** Checklist kesiapan pilot lengkap di [`docs/pilot-readiness-checklist.md`](docs/pilot-readiness-checklist.md).

### Sprint 3 — Pelanggan & Laporan
1. **Nota Digital & QR Lacak Publik (US-8):** Halaman nota digital cetak/bagikan (`/nota/[token]`), halaman lacak publik tanpa login (`/lacak/[token]`), API publik (`/api/public/track/[token]`) dengan token acak 48 karakter hex anti-enumerasi dan tanpa nomor WhatsApp pelanggan.
2. **Template WhatsApp Satu-Ketuk (US-9):** Tiga template (`order_diterima`, `siap_diambil`, `pengingat_belum_lunas`) berupa tautan `wa.me` + pencatatan klik di `notification_logs` (`channel = 'whatsapp_klik'`).
3. **Laporan Harian & Pengeluaran (US-10):** Halaman `/laporan` (Owner only) + `GET /api/reports/daily?date=YYYY-MM-DD` (penerimaan per metode tunai/transfer/QRIS statis, pengeluaran harian, angka bersih, piutang berjalan) + CRUD pengeluaran (`/api/expenses`, `/api/expenses/[id]`).

### Sprint 2 — Order Core
1. **Data Pelanggan (US-3):** CRUD pelanggan (`/pelanggan`, `/api/customers`), peringatan duplikat WA lintas format, catatan khusus, pencarian cepat, tambah pelanggan inline, dan riwayat cucian pelanggan.
2. **Buat Order Cepat (US-4):** Form satu layar (`/order/baru`), multi-item (`kiloan`/`satuan`/`paket`), berat minimum kiloan ditegakkan per item (+ tombol bantu penyesuaian), snapshot harga, diskon nominal/persen, biaya tambahan wajib catatan, nomor order berurutan unik per tenant (`ORD-YYYYMMDD-0001`), estimasi selesai otomatis disesuaikan jam operasional outlet (dapat diubah manual).
3. **Status 6 Tahap & Pembayaran (US-6 & US-7):** Papan status (`/order`, `/order/[id]`), 6 tahap + lewati setrika, penanda `TERLAMBAT`, mundur status khusus Owner beralasan, DP/lunas/bayar saat ambil dengan konsistensi sisa tagihan, dan blokir "sudah diambil" sebelum lunas kecuali ada konfirmasi eksplisit tercatat.

### Sprint 1 — Fondasi
- Monolith Next.js + PostgreSQL, migrasi dari nol (`drizzle/0001`–`0003`), isolasi multi-tenant ketat (`tenant_id` selalu dari sesi, `TenantScopedDb` beku, composite FK, penolakan `tenant_id` klien), peran terpisah (`owner`, `kasir`, `staf_produksi`, `admin_platform`), onboarding 5 langkah, layanan & harga dengan snapshot, Admin v0 A1–A3, dan suite uji isolasi dua tenant.

---

## Kejujuran MVP (Pagar)

- **WhatsApp satu-ketuk** (`wa.me` + pencatatan klik), bukan WhatsApp Business API otomatis.
- **Pembayaran & billing manual** (tunai / transfer / QRIS statis milik outlet), bukan payment gateway / QRIS dinamis.
- **Modul Toko Kelontong & Bisnis Bucket** berlabel **Segera** dan ditolak aktivasi (baik di UI, API, maupun constraint DB) hingga gerbang pilot Laundry lolos.
- **Admin Platform v0** tidak memiliki jalan untuk melihat atau mengubah data operasional tenant.

---

## Pertanyaan Terbuka (Catatan Retroaktif Sprint 3 & Lanjutan Pilot)

Sesuai syarat audit Sprint 3–4, berikut pertanyaan terbuka yang dicatat secara eksplisit untuk keputusan pemilik produk (tidak diputuskan diam-diam oleh kode):

### Catatan Retroaktif Sprint 3
1. **Penampilan nama pelanggan pada Nota Digital & Halaman Lacak Publik (`/nota/[token]` & `/lacak/[token]`):** Saat ini halaman publik sengaja hanya menampilkan nomor order + rincian cucian/tagihan tanpa nama maupun nomor WhatsApp pelanggan demi privasi maksimal. Perlu konfirmasi apakah pada pilot nanti nama panggilan/tersamar (mis. `"Ibu D***"`) perlu tampil di nota cetak agar cucian tidak tertukar di meja kasir, atau cukup nomor order saja.
2. **Definisi `completedOrdersCount` pada Laporan Harian (US-10):** Saat ini menghitung order yang berstatus `sudah_diambil` pada tanggal laporan. Perlu konfirmasi apakah bagi pemilik laundry pilot definisi "order selesai hari ini" adalah `sudah_diambil` atau `siap_diambil`.

### Pertanyaan Terbuka Sprint 4 (Menuju Pilot Fase 2)
3. **Kewenangan peran `Support` pada Admin Platform v0 (Addendum Bagian 3):** Saat ini `Support` dikunci pada akses baca A1–A2 dan ditolak (`403`) pada A3–A6 serta konfirmasi invoice. Mohon konfirmasi apakah selama pilot `Support` tetap baca-saja atau perlu izin terbatas (mis. perpanjang trial) dengan alasan tercatat.
4. **Data berlebih saat Trial 14 Hari turun otomatis ke Gratis:** Saat trial (akses Tumbuh: 10 pengguna, layanan tanpa batas) turun otomatis ke Gratis (2 pengguna, 10 layanan), implementasi saat ini tidak menghapus/menonaktifkan data lama melainkan hanya menahan penambahan pengguna/layanan baru. Mohon konfirmasi apakah perilaku "read-only/grandfathering untuk kelebihan lama, blokir tambah baru" ini sudah sesuai harapan komersial pilot.
5. **Resolusi UI untuk konflik pembayaran offline (`conflict_flag = true`):** Konflik pembayaran offline saat ini tersimpan aman sebagai catatan terpisah tanpa menimpa pembayaran lama. Mohon konfirmasi apakah Owner cukup melihat penanda konflik tersebut untuk rekonsiliasi manual, atau perlu aksi "Terima / Abaikan Konflik" di pasca-pilot.

---

## Cara Menjalankan & Menguji dari Nol

```bash
# 1. Pasang dependensi
npm install

# 2. (Opsional) Salin konfigurasi lingkungan
cp .env.example .env
# Default lokal menggunakan embedded PostgreSQL (PGlite) di ./.local/pgdata tanpa perlu Docker.
# Untuk PostgreSQL 16 eksternal / Docker:
# docker compose up -d
# export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/saas_umkm"

# 3. Reset & jalankan seluruh migrasi (0001 + 0002 + 0003) dari nol + seed demo
npm run db:reset
npm run db:seed

# 4. Jalankan SELURUH suite uji (Sprint 1 isolasi + Sprint 1 + Sprint 2 + Sprint 3 + Sprint 4)
npm test

# 5. Atau jalankan terpisah per suite
npm run test:isolation
npm run test:sprint2
npm run test:sprint3
npm run test:sprint4

# 6. Verifikasi lint, typecheck, dan build produksi
npm run lint && npm run typecheck && npm run build

# 7. Jalankan aplikasi lokal (http://localhost:3000)
npm run dev
```

## Akun Demo Hasil Seed

| Peran / Skenario | Login | Kata Sandi | Keterangan |
|---|---|---|---|
| Superadmin Platform | `superadmin@malldigital.id` | `Admin123!` | `/admin/login` (A1–A6 & konfirmasi invoice) |
| Support Platform | `support@malldigital.id` | `Support123!` | `/admin/login` (A1–A2 baca saja) |
| Tenant A — Laundry Berkah Jaya | `081211112222` / `081211113333` / `081211114444` | `OwnerA123!` / `KasirA123!` / `StafA123!` | Owner / Kasir / Staf Produksi (Trial 14 hari) |
| Tenant B — Laundry Kilat Bersih | `081299998888` / `081299997777` / `081299996666` | `OwnerB123!` / `KasirB123!` / `StafB123!` | Owner / Kasir / Staf Produksi (Pilot Tumbuh) |
| Tenant C — Laundry Penuh Kuota | `081277770001` | `OwnerC123!` | Paket Gratis di batas `149/150` order bulan ini |
| Tenant D — Laundry Ditangguhkan | `081277770002` | `OwnerD123!` | Status `suspend` (uji blokir login & reactivate) |
