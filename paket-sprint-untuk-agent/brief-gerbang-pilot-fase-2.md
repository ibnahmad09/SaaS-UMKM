# Brief Gerbang Pilot Fase 2 — Mall Digital UMKM (Modul Laundry)

Disiapkan 4 Desember 2026. Pilot dibuka setelah audit ulang perbaikan A5 lulus. Dokumen ini adalah rencana eksekusi pilot: rekrutmen, onboarding, metrik, dan aturan keputusan gerbang sebelum Kelontong dibangun.

## Tujuan pilot

Validasi primer yang selama ini ditunda (keputusan #10): membuktikan laundry sungguhan mau memakai sistem ini setiap hari dan mau membayar setelah trial/pilot. Pilot bukan peluncuran publik — ini eksperimen terkendali dengan 5–10 outlet.

## Rekrutmen (minggu 1)

- Kanal: Landing Page Pilot Laundry (kuota 5–10, CTA WhatsApp) + penjangkauan langsung memakai template WhatsApp di Kit Uji Prototype (sekarang berfungsi sebagai alat onboarding & umpan balik pilot).
- Kriteria peserta: laundry kiloan/satuan aktif, volume ≥ 10 order/hari, pemilik memakai WhatsApp untuk usaha, bersedia sesi onboarding dibantu ±15 menit dan umpan balik mingguan.
- Peserta mendapat akses setara Tumbuh gratis selama pilot (`pilot_flag`), dinyatakan terus terang di awal: setelah pilot, memilih Gratis / Dasar Rp49rb / Tumbuh Rp99rb / Pro Rp199rb.

## Onboarding (per peserta, dibantu)

1. Sesi 15 menit mengikuti materi di `docs/pilot-readiness-checklist.md`: profil outlet, layanan & harga awal (≥1 layanan aktif), jam operasional, teks QRIS statis (opsional), undang kasir/staf.
2. Kejujuran produk disampaikan eksplisit: WhatsApp satu-ketuk (kasir menekan kirim), pembayaran manual/QRIS statis, mode offline tersimpan di perangkat lalu tersinkron tanpa ganda.
3. Tugas observasi Kit Uji dipakai sebagai skrip sesi pertama: buat order, DP, ubah status, nota/QR, laporan harian. Catat di mana peserta tersendat — itu data produk, bukan kegagalan peserta.

## Metrik & definisi (dicatat mingguan per tenant)

- **Aktivasi:** peserta membuat order pertama sungguhan ≤ 7 hari sejak onboarding, dan ≥ 20 order tercatat dalam 14 hari pertama.
- **Retensi minggu ke-4:** peserta masih membuat order pada minggu ke-4 sejak onboarding (≥ 10 order pada minggu itu).
- **Konversi trial-ke-bayar:** peserta memilih paket berbayar (Dasar ke atas) dan invoice pertamanya terkonfirmasi lunas dalam 14 hari setelah masa pilot/trial berakhir.
- **Kesehatan operasional:** tidak ada insiden kehilangan data order/pembayaran; konflik sinkronisasi offline yang belum terselesaikan < 5% order peserta.
- **Umpan balik kualitatif:** sesi mingguan singkat (WhatsApp) — satu hal paling membantu, satu hal paling mengganggu.

## Aturan keputusan gerbang (dinilai setelah peserta terakhir mencapai minggu ke-4 + 14 hari jendela konversi)

- **LANJUT (bangun Kelontong):** ≥ 60% peserta teraktivasi, ≥ 50% peserta teraktivasi bertahan di minggu ke-4, dan ≥ 30% peserta teraktivasi berkonversi ke paket berbayar. Kelontong dibangun sebagai modul kedua di atas fondasi yang sama.
- **PERBAIKI DULU:** aktivasi/retensi di bawah ambang tetapi umpan balik menunjukkan penyebab spesifik yang bisa diperbaiki (mis. alur order kurang cepat, estimasi meleset, kebutuhan laporan). Perbaiki, perpanjang pilot 4 minggu, nilai ulang.
- **PIVOT:** mayoritas peserta berhenti memakai sebelum minggu ke-4 atau menolak harga bahkan di Rp49rb — nilai ulang proposisi (segmen, harga, atau modul pertama) sebelum membangun modul berikutnya.

## Lima pertanyaan terbuka — rekomendasi untuk diputuskan pemilik produk

1. **Nama pelanggan di nota/lacak publik:** tampilkan nama tersamar (mis. "Ibu D***") di nota cetak agar cucian tidak tertukar di meja kasir; nomor WhatsApp tetap tidak pernah tampil.
2. **Definisi "order selesai hari ini":** `sudah_diambil` = selesai; `siap_diambil` dilaporkan terpisah sebagai "siap diambil hari ini".
3. **Peran Support:** tetap baca-saja (A1–A2) selama pilot; perubahan paket/trial hanya Superadmin dengan alasan tercatat.
4. **Data berlebih saat downgrade:** grandfathering — data lama tidak dihapus/dinonaktifkan; penambahan pengguna/layanan baru diblokir sampai di bawah batas paket.
5. **Konflik pembayaran offline:** cukup penanda konflik untuk rekonsiliasi manual selama pilot; aksi "Terima/Abaikan" dipertimbangkan pasca-pilot berdasarkan frekuensi konflik nyata.

## Operasional selama pilot

- Pemeriksaan pagi daftar tenant di Admin: indikator peringatan 80% & kuota penuh; pengingat trial hari ke-10/13 via WhatsApp satu-ketuk.
- Semua perubahan paket/trial/pilot/modul/suspend hanya lewat Admin Platform v0 dengan alasan tercatat. Dilarang mengubah data operasional tenant langsung di basis data.
- Backup harian PostgreSQL + satu uji restore ke staging sebelum peserta pertama onboarding (sesuai checklist kesiapan pilot).
- Saluran dukungan: WhatsApp dukungan pilot, Senin–Sabtu 08.00–20.00 WIB, respon awal ≤ 2 jam.

## Setelah gerbang

Keputusan LANJUT membuka pembangunan modul Kelontong (POS-lite, stok, buku utang pelanggan) dengan pola yang sama: brief tertulis, sprint terukur, audit independen per sprint. Keputusan PERBAIKI/PIVOT dicatat sebagai keputusan Space baru beserta bukti metriknya.
