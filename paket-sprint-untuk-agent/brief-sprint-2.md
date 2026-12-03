# Brief Sprint 2 — Order (untuk Agent Pembangun)

Sprint 1 dinyatakan **LULUS audit**. Sprint 2 dibuka dengan brief ini. Dokumen acuan tetap: Addendum PRD v1.1 > PRD MVP Laundry v1.0 > prototype. Bila brief ini berbeda dari PRD, PRD yang menang.

## Ruang lingkup Sprint 2 (sesuai PRD §9)

1. **Data pelanggan (US-3):** CRUD pelanggan per tenant; peringatan nomor WhatsApp duplikat dalam tenant yang sama; catatan pelanggan (mis. alergi deterjen); riwayat cucian per pelanggan.
2. **Buat order cepat (US-4):** order multi-item (kiloan/satuan/paket dalam satu order); berat minimum kiloan ditegakkan per item; harga memakai snapshot layanan saat order dibuat; diskon (nominal/persen) dan biaya tambahan dengan catatan; estimasi selesai otomatis dari durasi layanan terpanjang, disesuaikan ke jam operasional outlet.
3. **Status & riwayat (US-6):** enam tahap — diterima → dicuci → dikeringkan → disetrika → siap → diambil; riwayat perubahan status tercatat (dari, ke, oleh siapa, kapan, sumber); penanda terlambat untuk order melewati estimasi; mundur status wajib menyertakan alasan yang tercatat.
4. **Pembayaran (US-7):** DP, lunas, bayar saat ambil; metode tunai/transfer/QRIS statis tercatat per pembayaran; sisa tagihan selalu konsisten dengan catatan pembayaran; order yang belum lunas tidak bisa ditandai "sudah diambil" tanpa konfirmasi eksplisit yang tercatat.

Catatan: endpoint order/pembayaran/sync yang sudah ada dari Sprint 1 boleh dipakai sebagai titik awal, tetapi dinilai penuh terhadap kriteria di atas pada audit Sprint 2. Mode offline penuh dan idempotency sinkronisasi adalah Sprint 4 menurut PRD — jangan menghabiskan Sprint 2 untuk memoles offline; cukup pastikan tidak ada regresi isolasi.

## Kriteria penerimaan Sprint 2 (PRD)

- US-3, US-4, US-6, US-7 lulus dengan uji otomatis.
- Nomor order unik per tenant (dibuktikan uji, termasuk dua tenant memakai nomor urut yang sama tanpa tabrakan).
- Sisa tagihan selalu konsisten: total − diskon + biaya tambahan − pembayaran tercatat = sisa, dibuktikan uji pada skenario DP lalu pelunasan.
- Suite isolasi Sprint 1 tetap lulus seluruhnya sebagai regresi (`npm test` hijau).
- Estimasi selesai tidak jatuh di luar jam operasional (uji dengan layanan berdurasi panjang yang melewati jam tutup).

## Pagar (tetap berlaku)

- WhatsApp satu-ketuk saja; pembayaran manual/QRIS statis; Kelontong & Bucket tetap "Segera" dan tidak bisa diaktifkan; tidak ada payment gateway; admin tidak menyentuh data operasional tenant.
- Nota digital + QR lacak publik, template WhatsApp, dan laporan harian adalah Sprint 3 — jangan dibangun sekarang.
- Trial/freemium enforcement dan billing adalah Sprint 4.

## Perbaikan dari audit Sprint 1 (kerjakan di awal Sprint 2)

1. Gabungkan branch ke `main` atau tambahkan branch kerja ke pemicu CI, supaya CI PostgreSQL sungguhan berjalan pada setiap push.
2. Laporan Sprint 2 wajib memuat bagian "Pertanyaan terbuka" secara eksplisit (atau menyatakan tidak ada).

## Serah terima audit Sprint 2

Sama seperti Sprint 1 (lihat Paket Serah Terima Audit): repo/branch + commit, laporan 5 poin, bukti uji (termasuk regresi isolasi), cara menjalankan dari nol, seed & akun demo. Auditor akan menjalankan ulang semuanya dan menguji skenario uang secara independen: order multi-item dengan DP → status berjalan → pelunasan QRIS statis → "sudah diambil" ditolak sebelum lunas → lunas → diambil berhasil, plus serangan lintas tenant pada order dan pembayaran.
