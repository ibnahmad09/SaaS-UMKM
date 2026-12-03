# Paket Handoff Sprint 1 — SaaS Mall Digital UMKM (Modul Laundry)

Dokumen ini adalah konteks awal untuk AI agent / developer yang akan membangun produk. Tempel seluruh isi dokumen ini sebagai instruksi pembuka, lalu sertakan PRD MVP Laundry v1.0 dan Addendum PRD v1.1 sebagai lampiran acuan.

---

## 1. Ringkasan produk

SaaS multi-tenant "mall digital" untuk UMKM Indonesia. Satu platform, banyak modul vertikal; modul pertama yang dibangun adalah **Laundry**. Modul Toko Kelontong dan Bisnis Bucket adalah tahap lanjut dan **tidak** dibangun sekarang.

Pengguna modul Laundry: pemilik (owner), kasir, staf produksi. Pelanggan laundry tidak punya akun; mereka melacak order lewat tautan/QR publik.

Nilai inti yang dijual: input order sangat cepat, status cucian jelas, pencatatan DP/lunas rapi, notifikasi WhatsApp, laporan harian sederhana, dan tetap berfungsi saat internet putus (offline).

## 2. Keputusan yang sudah terkunci (jangan diubah tanpa persetujuan pemilik produk)

- **Modul pertama: Laundry.** Kelontong dan Bucket menunggu gerbang pilot (retensi minggu ke-4 dan konversi trial→berbayar).
- **Paket langganan (freemium Opsi A):**
  - GRATIS Rp0 — 1 outlet, 2 pengguna (owner + 1 kasir), 150 order/bulan, maks 10 layanan, laporan hari ini + 7 hari, riwayat pelanggan 30 hari, tanpa export. Fitur inti tetap terbuka.
  - DASAR Rp49.000 — 3 pengguna, 600 order/bulan, laporan 90 hari + export CSV.
  - TUMBUH Rp99.000 — 10 pengguna termasuk role staf produksi, 2.000 order/bulan, laporan tanpa batas + export, template WhatsApp dapat diubah.
  - PRO Rp199.000 — sampai 3 outlet, pengguna/order tanpa batas wajar, laporan gabungan antar-outlet.
  - Trial 14 hari = akses Tumbuh penuh tanpa kartu, lalu turun ke Gratis tanpa menghapus data. Batas dihitung dari order yang dibuat; peringatan di 80%; di 100% order baru berhenti tetapi order berjalan tetap bisa diselesaikan. Satu tenant per nomor WhatsApp bisnis. Peserta pilot memakai Tumbuh gratis selama pilot.
- **WhatsApp: satu ketuk (one-tap), bukan API otomatis.** Sistem menyiapkan pesan dan membuka WhatsApp; klik dicatat di `notification_logs`. Pengiriman otomatis adalah tahap lanjut.
- **Pembayaran dicatat manual** (tunai/transfer/QRIS statis). Tidak ada payment gateway di MVP.
- **Offline wajib:** input order dan perubahan status berfungsi tanpa internet, masuk antrean sinkronisasi, dan tidak menggandakan data saat terkirim ulang.
- **Admin Platform dibuat tipis (v0)** untuk operasional internal: daftar tenant, detail tenant, onboarding. Beranda owner lintas modul ditunda.

## 3. Urutan prioritas dokumen acuan

1. **Addendum PRD v1.1** (Admin Platform v0 & finalisasi freemium) — menang atas PRD v1.0 bila berbeda.
2. **PRD MVP Laundry v1.0** — sumber kebenaran ruang lingkup, skema, user story US-1 s.d. US-12, dan rencana sprint.
3. **Prototype Dashboard Laundry & Prototype Admin Platform v0** — hanya referensi pengalaman pengguna dan tampilan. Bila prototype berbeda dari PRD/addendum, PRD/addendum yang menang.

## 4. Stack & arsitektur yang ditetapkan

- **Monolith membosankan, satu codebase, satu deploy.** Dilarang microservices, event bus, atau arsitektur terdistribusi untuk MVP.
- **Next.js (App Router) + PostgreSQL.** ORM bebas (Prisma/Drizzle) asalkan aturan tenant di bawah ditegakkan dan teruji.
- **PWA** agar aplikasi bisa dipasang di HP kasir dan bekerja offline (data lokal + antrean sinkronisasi di IndexedDB).
- **Satu basis data bersama, pemisahan logis per tenant** lewat kolom `tenant_id` (bukan database per tenant).
- Deploy di region dekat pengguna (mis. Singapore). Bahasa antarmuka: Bahasa Indonesia. Zona waktu tampilan mengikuti perangkat pengguna; simpan waktu di server dalam UTC.

### Aturan isolasi tenant (tidak bisa ditawar)

- `tenant_id` **selalu** diambil dari sesi/token pengguna yang login — tidak pernah dari body request, URL, atau pilihan antarmuka.
- Semua tabel bisnis wajib punya `tenant_id`; semua query wajib menyaring berdasarkan tenant sesi. Bila ORM dipakai, aktifkan scope/filter global per tenant dan uji bahwa scope itu tidak bisa dimatikan dari kode fitur.
- Relasi antar-tabel divalidasi dalam tenant yang sama (order tenant A tidak bisa dirujuk tenant B).
- Suite uji isolasi dua tenant adalah bagian dari definisi selesai setiap sprint, bukan pekerjaan belakangan.

## 5. Skema data inti

13 tabel dari PRD v1.0 (semua tabel bisnis wajib `tenant_id`):

| Tabel | Kolom inti & catatan |
|---|---|
| `tenants` | id (itu sendiri), nama usaha, nama pemilik, nomor WhatsApp pemilik, alamat, jam operasional, status langganan, dibuat_pada. Tambahan addendum: `plan`, `trial_ends_at`, `pilot_flag`, `status` |
| `users` | id, tenant_id, nama, nomor WhatsApp/email login, hash kata sandi, role_id, aktif |
| `roles` | referensi: owner, kasir, staf_produksi, admin_platform |
| `customers` | id, tenant_id, nama, nomor WhatsApp, alamat singkat, catatan. Unik gabungan (tenant_id, nomor WhatsApp) |
| `services` | id, tenant_id, nama, jenis (kiloan/satuan/paket), harga, satuan, berat minimum, durasi jam standar, aktif |
| `orders` | id, tenant_id, nomor order unik per tenant, customer_id, status saat ini, estimasi selesai, subtotal, diskon, biaya tambahan, total, sisa tagihan, token lacak publik, client_uuid, dibuat oleh, waktu |
| `order_items` | id, tenant_id, order_id, service_id, nama & harga snapshot, kuantitas (kg/jumlah), subtotal |
| `order_status_history` | id, tenant_id, order_id, status dari, status ke, diubah oleh, waktu, sumber (online/offline) |
| `payments` | id, tenant_id, order_id, jumlah, metode (tunai/transfer/qris_statis), jenis (dp/pelunasan/penuh), dicatat oleh, waktu |
| `expenses` | id, tenant_id, tanggal, kategori, keterangan, jumlah, dicatat oleh |
| `subscriptions` | id, tenant_id, tier (trial/freemium/49/99/199), mulai, berakhir, status |
| `invoices` | id, tenant_id, subscription_id, nomor invoice, jumlah, metode bayar manual, status, bukti transfer (opsional) |
| `notification_logs` | id, tenant_id, order_id, customer_id, jenis template, kanal (whatsapp_klik), waktu klik, diklik oleh |

Tambahan dari Addendum v1.1: `tenant_modules`, `usage_counters` (orders_created per bulan), `plan_changes`, `admin_audit_logs` (siapa, apa, kapan, alasan).

### Aturan offline & sinkronisasi

- Setiap order/perubahan dibuat dengan `client_uuid` unik dari perangkat. Server menolak duplikasi `client_uuid` yang sama (idempotent) agar kirim ulang tidak menggandakan order/pembayaran.
- Antarmuka selalu menunjukkan jumlah item belum tersinkron.
- Konflik status: transisi sah terakhir menurut waktu server saat sinkron yang menang; riwayat menyimpan keduanya. Konflik pembayaran tidak ditimpa otomatis.

## 6. Sprint 1 — Fondasi (pekerjaan pertama, urut)

Tujuan Sprint 1: **walking skeleton** — sistem hidup ujung-ke-ujung dengan isolasi tenant yang terbukti, sebelum fitur laundry dibangun di atasnya.

1. **Repo & CI:** struktur monolith, migrasi basis data, perintah test satu klik, seed dua tenant contoh.
2. **Skema inti:** 13 tabel di atas + tambahan addendum, dengan `tenant_id` dan indeks unik gabungan sesuai catatan.
3. **Auth & peran:** login owner/kasir/staf_produksi; role `admin_platform` terpisah dari role tenant. Staf produksi tidak boleh melihat data keuangan (pembayaran, laporan, pengeluaran) — ditegakkan di server, bukan hanya disembunyikan di UI.
4. **Registrasi & onboarding tenant:** buat tenant baru dengan pemeriksaan nomor WhatsApp bisnis unik (duplikat ditolak dengan pesan jelas), modul awal Laundry, paket awal trial 14 hari; onboarding selesai bila tenant punya minimal satu layanan aktif.
5. **Layanan & harga:** CRUD layanan jenis kiloan/satuan/paket, berat minimum untuk kiloan, nonaktifkan (bukan hapus) layanan yang sudah pernah dipakai order; harga order memakai snapshot saat order dibuat.
6. **Suite uji isolasi dua tenant (wajib lulus):**
   - Tenant A tidak bisa membaca/mengubah data tenant B lewat endpoint mana pun, termasuk dengan memanipulasi id di URL/body.
   - Relasi lintas tenant ditolak.
   - Antrean offline tenant A tidak bisa menulis ke tenant B walau `client_uuid` bertabrakan.
   - Role staf produksi ditolak mengakses endpoint keuangan.
7. **Admin v0 bagian Sprint 1 (A1–A3):** daftar tenant dengan pencarian/filter, detail tenant (paket, sisa trial, kuota, modul), onboarding tenant dari sisi admin. Semua aksi admin tercatat di `admin_audit_logs`; admin tidak bisa mengubah data operasional tenant.

**Kriteria penerimaan Sprint 1 (dari PRD):** US-1, US-2, US-5 lulus; suite uji isolasi dua tenant berjalan untuk endpoint yang ada; owner bisa menyelesaikan onboarding dan punya minimal satu layanan aktif.

## 7. Urutan sprint berikutnya (ringkas, jangan dilompati)

- **Sprint 2 — Order core & offline:** order multi-item dengan estimasi dari durasi layanan terpanjang (disesuaikan jam operasional), diskon & biaya tambahan, pelanggan + peringatan nomor duplikat + catatan pelanggan, pembayaran dengan metode, antrean offline + idempotency `client_uuid`.
- **Sprint 3 — Modul Laundry lengkap:** papan status 6 tahap (diterima → dicuci → dikeringkan → disetrika → siap → diambil) dengan riwayat; order belum lunas tidak bisa ditandai "sudah diambil" tanpa konfirmasi eksplisit tercatat; mundur status wajib beralasan; nota digital + QR lacak publik dengan token acak dan uji anti-enumerasi; pengeluaran harian; laporan harian termasuk per metode pembayaran.
- **Sprint 4 — Monetisasi & kendali:** template WhatsApp satu ketuk + pencatatan klik, billing manual (invoice, konfirmasi transfer/QRIS statis), enforcement trial/freemium Opsi A (peringatan 80%, jeda order baru di 100%), Admin v0 A4–A6 (kelola paket, modul per tenant, suspend/reactivate).

## 8. Pagar — jangan dibangun dulu

- Modul Toko Kelontong dan Bisnis Bucket (tampilkan sebagai "segera" bila perlu, tidak bisa diaktifkan).
- Payment gateway / QRIS dinamis.
- WhatsApp Business API / pengiriman pesan otomatis.
- Multi-cabang di luar batas paket Pro, payroll, antar-jemput, aplikasi pelanggan berakun.
- Beranda owner lintas modul dan laporan gabungan lintas modul.
- Impersonasi tenant dari admin; edit data operasional tenant dari admin.
- Microservices, antrian pesan terdistribusi, atau infrastruktur mewah lain.

Bila sebuah kemampuan tidak tertulis di ruang lingkup MVP PRD, ia tidak dibangun — catat sebagai pertanyaan terbuka, jangan dikarang.

## 9. Format laporan yang diminta dari agent pembangun

Setiap selesai satu tahap, laporkan:
1. Apa yang dibangun (ringkas, per tugas Sprint 1 di atas).
2. Uji apa saja yang dijalankan dan hasilnya (termasuk suite isolasi — sebutkan kasusnya).
3. Keputusan teknis yang diambil dan alasannya.
4. Pertanyaan terbuka / hal yang tidak jelas dari PRD — jangan diputuskan sendiri bila menyentuh ruang lingkup, harga, atau janji ke pengguna.
5. Cara menjalankan & menguji hasilnya (perintah persis).

## 10. Prompt pembuka siap tempel

> Kamu adalah developer yang membangun SaaS multi-tenant untuk UMKM Indonesia. Baca dokumen handoff ini beserta PRD MVP Laundry v1.0 dan Addendum PRD v1.1 yang terlampir; bila ada perbedaan, Addendum menang atas PRD, dan keduanya menang atas prototype mana pun.
>
> Kerjakan **Sprint 1 — Fondasi** saja, sesuai urutan tugas 1–7 di dokumen ini: repo & CI, skema 13 tabel + tambahan addendum dengan `tenant_id` wajib, auth dengan peran owner/kasir/staf_produksi dan admin_platform terpisah, registrasi & onboarding tenant dengan nomor WhatsApp bisnis unik, layanan & harga dengan snapshot, suite uji isolasi dua tenant, dan Admin v0 A1–A3.
>
> Aturan keras: monolith Next.js + PostgreSQL, PWA-ready; `tenant_id` selalu dari sesi login, tidak pernah dari klien; staf produksi tidak boleh mengakses data keuangan di level server; jangan bangun apa pun dari daftar "Pagar" di dokumen ini; jangan mengarang integrasi WhatsApp API atau payment gateway.
>
> Selesai berarti: US-1, US-2, US-5 lulus, suite uji isolasi dua tenant lulus dan bisa dijalankan ulang dengan satu perintah, dan owner contoh bisa onboarding sampai punya satu layanan aktif. Laporkan hasilmu dalam format 5 poin di dokumen ini, termasuk pertanyaan terbuka bila ada.
