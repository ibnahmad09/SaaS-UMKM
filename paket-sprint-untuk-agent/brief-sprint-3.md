# Brief Sprint 3 — Pelanggan & Laporan (untuk Agent Pembangun)

Sprint 2 dinyatakan **LULUS audit**. Sprint 3 dibuka dengan brief ini. Dokumen acuan: Addendum PRD v1.1 > PRD MVP Laundry v1.0 > prototype. Bila brief ini berbeda dari PRD, PRD yang menang.

## Ruang lingkup Sprint 3 (sesuai PRD §9)

1. **Nota digital (US-8):** halaman nota per order yang bisa dicetak/dibagikan — item dengan harga snapshot, subtotal, diskon, biaya tambahan, total, pembayaran tercatat, sisa tagihan, status, dan estimasi selesai. Angka nota harus sama persis dengan data order/pembayaran (tidak ada angka karangan).
2. **QR & lacak publik (US-8):** setiap order punya token lacak acak berentropi cukup (bukan nomor urut). Halaman lacak publik menampilkan status dan garis waktu order, estimasi selesai, dan sisa tagihan — tanpa data pribadi pelanggan melebihi yang perlu. Token palsu/diutak-atik → tidak ditemukan; tidak ada cara menebak token order lain dari token yang sah.
3. **Template WhatsApp satu-ketuk (US-9):** minimal template "order diterima" dan "siap diambil" (tambah "pengingat ambil" bila sederhana) sebagai tautan wa.me dengan teks terisi otomatis dari data order (nama pelanggan, nomor order, total/sisa, tautan lacak). Setiap klik dicatat di `notification_logs` (tenant, order, pelanggan, jenis template, diklik oleh, waktu). **Bukan** pengiriman otomatis — UI dan laporan tidak boleh mengklaim pesan terkirim.
4. **Laporan harian + pengeluaran (US-10):** ringkasan harian per tenant — jumlah order masuk, penerimaan per metode (tunai/transfer/QRIS statis), total pengeluaran, dan angka bersih; CRUD pengeluaran harian (tanggal, kategori, keterangan, jumlah, dicatat oleh). Staf produksi tetap ditolak (403) di laporan dan pengeluaran.

## Kriteria penerimaan Sprint 3 (PRD)

- US-8, US-9, US-10 lulus dengan uji otomatis.
- **Uji enumerasi token lacak lulus:** token sah menampilkan hanya ordernya; token palsu, token order tenant lain yang ditebak polanya, dan token dengan satu karakter diubah semuanya tidak ditemukan; halaman lacak tidak membocorkan daftar order.
- **Angka laporan cocok dengan data sumber:** pada data uji yang diketahui persis (order + pembayaran + pengeluaran hasil seed/probe), penerimaan per metode, total pengeluaran, dan angka bersih laporan sama dengan penjumlahan manual dari baris pembayaran/pengeluaran.
- Suite Sprint 1 + Sprint 2 tetap lulus seluruhnya sebagai regresi.
- Nota digital untuk order lunas dan belum lunas menampilkan sisa yang benar (0 untuk lunas).

## Pagar (tetap berlaku)

- WhatsApp satu-ketuk saja (wa.me + pencatatan klik); pembayaran manual/QRIS statis; Kelontong & Bucket tetap "Segera"; tidak ada payment gateway; admin tidak menyentuh data operasional tenant.
- Mode offline penuh, trial/freemium enforcement, dan billing manual adalah Sprint 4 — jangan dibangun sekarang.
- Halaman lacak publik tidak boleh memerlukan login pelanggan dan tidak boleh menampilkan nomor WhatsApp pelanggan.

## Perbaikan dari audit Sprint 2 (wajib di Sprint 3)

1. Laporan agent wajib memuat bagian **"Pertanyaan terbuka"** secara eksplisit (atau menyatakan tidak ada). Ini ketiga kalinya diminta — audit Sprint 3 akan memeriksanya.
2. Pertimbangkan UX berat minimum (penolakan saat ini vs penyesuaian otomatis seperti prototype) — putuskan dan tuliskan alasannya di laporan; keduanya diterima asal konsisten dan teruji.

## Serah terima audit Sprint 3

Sama seperti sebelumnya: repo/branch + commit, laporan 5 poin + pertanyaan terbuka, bukti uji (termasuk regresi dan uji enumerasi), cara menjalankan dari nol, seed & akun demo. Auditor akan menguji secara independen: membuat order + pembayaran + pengeluaran dengan angka diketahui, lalu mencocokkan laporan harian rupiah demi rupiah; membuka lacak dengan token sah vs token palsu/diutak-atik; memeriksa klik WhatsApp tercatat di `notification_logs`; dan memastikan nota sama dengan data order.
