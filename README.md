# Mall Digital UMKM — Modul Laundry (Sprint 1: Fondasi)

Monolith Next.js (App Router) + PostgreSQL + Drizzle ORM + PWA-ready untuk SaaS multi-tenant UMKM Indonesia dengan modul vertikal pertama **Laundry**.

## Cakupan Sprint 1

1. **Repo & CI:** Monolith Next.js + PostgreSQL, migrasi dari nol (`drizzle/0001_sprint1_foundation.sql`), seed 2 tenant contoh + admin platform, workflow CI (`.github/workflows/ci.yml`), dan perintah uji satu klik.
2. **Skema Inti:** 13 tabel PRD v1.0 + 4 tabel Addendum v1.1 (`tenant_modules`, `usage_counters`, `plan_changes`, `admin_audit_logs`) + 2 tabel auth terpisah (`platform_admins`, `auth_sessions`). Seluruh tabel bisnis memiliki `tenant_id NOT NULL`, terindeks, dengan unik gabungan dan composite foreign key `(tenant_id, ...)`.
3. **Auth & Peran:** Login `owner`, `kasir`, `staf_produksi`, serta `admin_platform` (`superadmin` / `support`) terpisah total. Staf produksi ditolak (`403`) di level server pada endpoint pembayaran, pengeluaran, laporan keuangan, dan pengaturan harga.
4. **Registrasi & Onboarding Tenant:** Nomor WhatsApp bisnis unik lintas format (`08...` / `+62...` / `62...`), modul awal Laundry aktif, trial 14 hari (akses Tumbuh), dan panduan 5 langkah (selesai hanya bila memiliki minimal 1 layanan aktif).
5. **Layanan & Harga:** CRUD `kiloan` (wajib berat minimum), `satuan`, `paket`; layanan yang sudah terpakai order hanya bisa dinonaktifkan (tidak bisa dihapus); harga pada order memakai snapshot (`order_items.*_snapshot`).
6. **Suite Uji Isolasi Dua Tenant & Penerimaan Sprint 1:** Otomatis menguji kebocoran lintas tenant, manipulasi ID, relasi lintas tenant, tabrakan `client_uuid` antrean offline, pembatasan staf produksi, pemisahan admin platform, dan US-1/US-2/US-5/US-A1.
7. **Admin Platform v0 (A1–A3):** Daftar tenant (pencarian + filter), detail tenant (profil, paket, sisa trial, kuota 80%/100%, modul dengan label "Segera" untuk Kelontong/Bucket, riwayat paket & audit), serta onboarding tenant baru tercatat di `admin_audit_logs`.

## Kejujuran MVP (Pagar)

- WhatsApp pada MVP adalah **satu-ketuk** (bukan WhatsApp Business API otomatis).
- Pembayaran dicatat **manual** (tunai / transfer / QRIS statis milik outlet, bukan payment gateway).
- Modul **Toko Kelontong** dan **Bisnis Bucket** berlabel **Segera** dan ditolak aktivasi hingga gerbang pilot Laundry lolos.
- Admin Platform v0 tidak memiliki jalan untuk melihat atau mengubah data operasional tenant.

## Cara Menjalankan

```bash
# 1. Pasang dependensi
npm install

# 2. (Opsional) Salin konfigurasi env
cp .env.example .env
# Default lokal memakai embedded PostgreSQL (PGlite) di ./.local/pgdata tanpa perlu Docker.
# Untuk PostgreSQL eksternal / Docker:
# docker compose up -d
# export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/saas_umkm"

# 3. Migrasi dari nol & seed dua tenant contoh
npm run db:reset
npm run db:seed

# 4. Jalankan suite uji isolasi dua tenant (satu perintah)
npm run test:isolation

# 5. Jalankan seluruh suite uji (isolasi + penerimaan Sprint 1)
npm test

# 6. Jalankan aplikasi lokal
npm run dev
```

## Akun Contoh Hasil Seed

| Peran | Login | Kata Sandi | Keterangan |
|---|---|---|---|
| Superadmin Platform | `superadmin@malldigital.id` | `Admin123!` | `/admin/login` (A1–A3) |
| Support Platform | `support@malldigital.id` | `Support123!` | `/admin/login` (A1–A2 baca) |
| Owner Tenant A | `081211112222` | `OwnerA123!` | Laundry Berkah Jaya (Trial 14 hari) |
| Kasir Tenant A | `081211113333` | `KasirA123!` | Laundry Berkah Jaya |
| Staf Produksi Tenant A | `081211114444` | `StafA123!` | Tanpa akses keuangan & harga |
| Owner Tenant B | `081299998888` | `OwnerB123!` | Laundry Kilat Bersih (Pilot Tumbuh) |
| Kasir Tenant B | `081299997777` | `KasirB123!` | Laundry Kilat Bersih |
| Staf Produksi Tenant B | `081299996666` | `StafB123!` | Tanpa akses keuangan & harga |
