# Checklist Kesiapan Pilot Fase 2 — Mall Digital UMKM (Modul Laundry)

Dokumen ini menjadi daftar periksa operasional sebelum mengundang 5–10 outlet laundry peserta pilot Fase 2.

---

## 1. Akun Uji & Lingkungan Demo (Hasil `npm run db:seed`)

| Kategori | Akun Login | Kata Sandi | Kondisi Uji |
|---|---|---|---|
| Superadmin Platform | `superadmin@malldigital.id` | `Admin123!` | Akses penuh A1–A6 & konfirmasi invoice di `/admin/login` |
| Support Platform | `support@malldigital.id` | `Support123!` | Baca A1–A2 di `/admin/login` (ditolak `403` pada A3–A6) |
| Tenant A — Laundry Berkah Jaya | Owner `081211112222` / Kasir `081211113333` / Staf `081211114444` | `OwnerA123!` / `KasirA123!` / `StafA123!` | Trial 14 hari aktif (akses Tumbuh), punya order & pembayaran |
| Tenant B — Laundry Kilat Bersih | Owner `081299998888` / Kasir `081299997777` / Staf `081299996666` | `OwnerB123!` / `KasirB123!` / `StafB123!` | Peserta Pilot (`pilot_flag = true`, akses setara Tumbuh gratis) |
| Tenant C — Laundry Penuh Kuota | Owner `081277770001` | `OwnerC123!` | Paket Gratis di `149/150` order (siap uji 149→150→151 & order berjalan tetap selesai) |
| Tenant D — Laundry Ditangguhkan | Owner `081277770002` | `OwnerD123!` | Status `suspend` dengan data utuh (siap uji blokir login & reactivate) |

---

## 2. Materi Onboarding Pilot (Sesi Dibantu 15 Menit)

### A. Alur Onboarding 5 Langkah (`/onboarding`)
1. **Profil Outlet:** Nama usaha, kota, alamat singkat.
2. **Layanan & Harga Awal (Wajib ≥1 layanan aktif):** Klik **Tambahkan Layanan Bawaan** atau sesuaikan harga outlet:
   - `Cuci Kiloan Reguler` — Kiloan, Rp7.000/kg, min. 2 kg, 48 jam
   - `Cuci Kiloan Express` — Kiloan, Rp12.000/kg, min. 2 kg, 12 jam
   - `Setrika Saja` — Kiloan, Rp5.000/kg, min. 2 kg, 24 jam
   - `Bedcover / Selimut (Satuan)` — Satuan, Rp25.000/pcs, 48 jam
   - `Paket Hemat 5 Kg` — Paket, Rp32.000/paket (cuci + lipat + setrika maks. 5 kg), 48 jam
3. **Jam Operasional:** Jam buka, jam tutup, dan hari operasional (dipakai untuk estimasi selesai otomatis).
4. **Teks QRIS Statis (Opsional):** Catatan rekening transfer / QRIS statis milik outlet yang tampil di nota digital bila belum lunas.
5. **Undang Akun Staf (Opsional):** Tambah akun Kasir dan (pada paket Tumbuh/Pilot) Staf Produksi.

### B. Kejujuran Produk yang Wajib Disampaikan ke Peserta Pilot
- **WhatsApp satu-ketuk:** Aplikasi menyiapkan pesan dan membuka WhatsApp; kasir tetap menekan tombol kirim sendiri. Bukan WhatsApp Business API otomatis.
- **Pembayaran manual:** Kasir mencatat metode Tunai / Transfer / QRIS statis milik outlet. Belum ada payment gateway atau QRIS dinamis.
- **Mode offline:** Input order dan ubah status saat internet putus tersimpan di perangkat (banner menampilkan jumlah item belum tersinkron) dan otomatis terkirim saat online tanpa menggandakan data. Pengaturan harga & akun staf hanya online.
- **Paket selama pilot:** Peserta pilot mendapat akses setara **Tumbuh gratis** (`pilot_flag = true`). Setelah pilot selesai, pemilik memilih Gratis / Dasar Rp49.000 / Tumbuh Rp99.000 / Pro Rp199.000.

---

## 3. Saluran Dukungan Pilot & SOP Operasional

- **Saluran utama:** WhatsApp Dukungan Pilot (`PLATFORM_SUPPORT_WHATSAPP`, terhubung satu-ketuk dari halaman `/langganan` dan Admin `/admin/tenants/[id]`).
- **Jam respon target pilot:** Senin–Sabtu, 08:00–20:00 WIB (respon awal maksimal 2 jam).
- **SOP Pengingat & Kuota (Admin Platform v0):**
  - Cek daftar tenant (`/admin`) setiap pagi: pantau indikator **Peringatan 80%** dan **Kuota Penuh (100%)**.
  - Kirim pengingat trial hari ke-10 dan hari ke-13 menggunakan tombol **WA Pengingat Satu-Ketuk** di detail tenant.
  - Setiap perubahan paket, perpanjangan trial, pilot, modul, konfirmasi invoice, dan suspend/reactivate **wajib** melalui Admin Platform v0 dengan alasan tercatat di `admin_audit_logs`. Dilarang keras mengubah data operasional tenant secara langsung di database.

---

## 4. Konfigurasi Produksi Wajib

| Variabel Lingkungan | Contoh / Persyaratan Produksi |
|---|---|
| `DATABASE_URL` | `postgresql://<user>:<password>@<host>:5432/saas_umkm?sslmode=require` (PostgreSQL 16 di region Singapore / dekat Indonesia; **jangan** pakai `pglite://` di produksi) |
| `APP_BASE_URL` | `https://app.malldigitalumkm.id` (dipakai untuk tautan lacak `/lacak/[token]` dan QR pada nota digital) |
| `NODE_ENV` | `production` (mengaktifkan cookie `Secure`, `HttpOnly`, `SameSite=Lax`) |
| `SESSION_TTL_HOURS` | `168` (7 hari; sesi dapat dicabut seketika lewat logout atau suspend) |
| `PLATFORM_SUPPORT_WHATSAPP` | Nomor WhatsApp tim dukungan pilot dalam format `628...` |

**Langkah Deploy Produksi:**
1. Pastikan TLS/HTTPS aktif di reverse proxy / platform deploy (syarat wajib PWA Service Worker & cookie `Secure`).
2. Jalankan migrasi basis data sebelum membuka trafik: `npm run db:migrate`.
3. Buat akun Superadmin produksi pertama secara terkendali (ganti seluruh sandi default seed sebelum rilis).
4. Verifikasi health check & uji asap login, buat order, nota digital, dan isolasi tenant.

---

## 5. Catatan Backup & Pemulihan Basis Data (PostgreSQL)

- **Frekuensi backup:** Otomatis harian pukul 02:00 WIB menggunakan `pg_dump --format=custom --no-owner` dengan retensi minimal 14 hari (plus point-in-time recovery bila disediakan penyedia PostgreSQL managed).
- **Contoh perintah backup manual:**
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file="backup-saas-umkm-$(date +%Y%m%d-%H%M).dump"
  ```
- **Contoh uji pemulihan (wajib diuji ke database staging minimal 1× sebelum pilot dibuka):**
  ```bash
  pg_restore --clean --if-exists --no-owner --dbname="$STAGING_DATABASE_URL" backup-saas-umkm-YYYYMMDD-HHMM.dump
  ```
- **Keamanan backup:** Simpan berkas backup terenkripsi di penyimpanan terpisah dari server aplikasi; akses dibatasi hanya untuk Superadmin / Ops.
