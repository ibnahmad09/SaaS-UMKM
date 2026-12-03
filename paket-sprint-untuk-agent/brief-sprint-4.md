# Brief Sprint 4 — Offline & Langganan (untuk Agent Pembangun)

Sprint 3 dinyatakan **LULUS audit** untuk fungsi. Sprint 4 adalah sprint terakhir MVP — setelah ini gerbangnya adalah pilot, bukan fitur baru. Dokumen acuan: Addendum PRD v1.1 > PRD MVP Laundry v1.0 > prototype.

## Syarat masuk (dari audit Sprint 3)

Laporan Sprint 4 **ditolak untuk diaudit** bila tidak memuat bagian **"Pertanyaan terbuka"** secara eksplisit (atau pernyataan tidak ada). Tambahkan juga bagian itu secara retroaktif untuk Sprint 3 di README. Ini ketiga kalinya diminta; di sprint billing & enforcement, pertanyaan yang tidak diajukan berubah jadi keputusan uang yang salah.

## Ruang lingkup Sprint 4 (PRD §9 + Addendum A4–A6)

1. **Mode offline & sinkronisasi (US-11):** buat order dan ubah status berfungsi tanpa internet (PWA, data lokal + antrean sinkronisasi yang terlihat jumlahnya). Server idempotent per `(tenant_id, client_uuid)`: kirim ulang antrean yang sama tidak menggandakan order maupun pembayaran. Konflik status: transisi sah terakhir menurut waktu server menang, riwayat menyimpan keduanya; konflik pembayaran tidak ditimpa otomatis. `tenant_id` antrean selalu dari sesi, tidak pernah dari payload perangkat.
2. **Trial & enforcement freemium Opsi A (US-12):** penghitung pemakaian bulanan (order dibuat) per tenant; peringatan halus di 80% kuota; di 100% order baru berhenti dengan pesan jelas, order berjalan tetap bisa diselesaikan dan dibayar; trial 14 hari berakhir → turun ke Gratis tanpa menghapus data; pengingat trial hari ke-10 dan ke-13 lewat WhatsApp satu-ketuk; batas pengguna/layanan per paket ditegakkan; rentang laporan & export CSV mengikuti paket (export mulai Dasar); peserta pilot memakai Tumbuh gratis selama pilot. Angka paket persis Addendum v1.1 (Gratis 150 order/2 pengguna/10 layanan; Dasar Rp49rb 600/3; Tumbuh Rp99rb 2.000/10; Pro Rp199rb 3 outlet).
3. **Billing manual & invoice:** invoice per periode paket (nomor invoice, jumlah, jatuh tempo), konfirmasi pembayaran manual (transfer/QRIS statis, bukti opsional), status langganan berubah hanya lewat invoice terkonfirmasi atau aksi admin tercatat; riwayat invoice per tenant terbaca owner.
4. **Admin A4–A6:** ubah paket, perpanjang trial, beri/cabut akses pilot (semua tercatat di `plan_changes` + `admin_audit_logs`); modul per tenant (Laundry bisa di-toggle; Kelontong/Bucket tetap terkunci "Segera"); suspend/reactivate beralasan — tenant tersuspend tidak bisa login dengan pesan jelas, data utuh, reactivate memulihkan akses.
5. **Pengerasan isolasi:** suite isolasi diperluas ke permukaan baru (endpoint sync, billing, admin A4–A6); tidak ada endpoint baru yang mempercayai `tenant_id` klien.
6. **Persiapan pilot:** checklist kesiapan pilot tertulis di repo — akun uji, materi onboarding (langkah 5 onboarding + layanan contoh pilot), saluran dukungan, konfigurasi produksi (`DATABASE_URL` PostgreSQL, `APP_BASE_URL`, rahasia sesi), dan catatan backup basis data.

## Kriteria penerimaan Sprint 4 (PRD + Addendum)

- US-11, US-12 lulus; US-A4, US-A5, US-A6 lulus.
- **Sinkronisasi ulang tidak menggandakan:** antrean yang sama dikirim dua kali menghasilkan satu order dan satu pembayaran (uji otomatis + akan diuji ulang auditor).
- **Kuota bekerja di batasnya:** tenant Gratis di 150/150 ditolak membuat order baru dengan pesan kuota, tetapi order berjalan tetap bisa diubah statusnya dan dibayar sampai lunas (uji di batas 149→150→ditolak).
- **Trial berakhir tidak menghapus data:** setelah downgrade, order/pelanggan lama tetap terbaca; batas Gratis berlaku untuk order baru.
- **Suspend memblokir login, bukan data:** tenant tersuspend ditolak login dengan pesan jelas; setelah reactivate, data dan riwayat utuh.
- Seluruh suite Sprint 1–3 tetap lulus sebagai regresi.
- Checklist kesiapan pilot lengkap dan tertulis.

## Pagar (tetap berlaku)

- Tidak ada payment gateway/QRIS dinamis; tidak ada WhatsApp API otomatis (pengingat trial pun satu-ketuk); Kelontong & Bucket tetap "Segera" dan tidak bisa diaktifkan bahkan oleh admin; admin tidak mengubah data operasional tenant.
- Tidak ada fitur di luar PRD/Addendum. Ini sprint penutup MVP: yang tidak tertulis, tidak dibangun.

## Serah terima audit Sprint 4

Repo/branch + commit, laporan 5 poin **+ pertanyaan terbuka**, bukti uji, cara menjalankan dari nol, seed & akun demo (termasuk tenant di batas kuota dan tenant tersuspend untuk diuji). Auditor akan menguji secara independen: antrean offline dikirim dua kali; tenant Gratis didorong ke 150/150 lalu dicoba membuat order ke-151 dan menyelesaikan order berjalan; trial dimajukan melewati hari ke-14; invoice diterbitkan dan dikonfirmasi; tenant disuspend lalu dicoba login dan di-reactivate; modul Kelontong dicoba diaktifkan dari admin dan harus ditolak. Lulus audit Sprint 4 berarti MVP siap masuk gerbang pilot Fase 2.
