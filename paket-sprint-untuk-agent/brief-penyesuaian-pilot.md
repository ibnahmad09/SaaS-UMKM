# Brief Penyesuaian Pilot — 3 Perubahan Kecil Sebelum Peserta Pertama

Pemilik produk menetapkan lima keputusan pilot pada 4 Desember 2026. Tiga di antaranya membutuhkan penyesuaian produk kecil. Kerjakan hanya tiga hal ini di repo yang sama (satu proyek modular monolith), jangan menambah fitur lain.

## 1. Nama pelanggan tersamar di nota & lacak publik

Keputusan: halaman publik menampilkan nama tersamar agar cucian tidak tertukar di meja kasir; nomor WhatsApp tidak pernah tampil.

- Payload publik (`/api/public/track/[token]`) menambah field nama tersamar, mis. `customerNameMasked`. Aturan penyamaran: setiap kata nama menjadi huruf pertama + "***" (mis. "Dewi Lestari" → "D*** L***"); kata sapaan umum (Ibu/Bapak/Kak/Mas/Mbak) boleh tampil utuh. Nama mentah dan nomor WhatsApp tidak boleh ada di payload dalam bentuk apa pun.
- Halaman `/nota/[token]` dan `/lacak/[token]` menampilkan nama tersamar tersebut.
- Penerimaan: auditor akan memeriksa payload mentah — nama tersamar hadir, nama utuh dan nomor WA tidak ada.

## 2. Laporan harian: angka "siap diambil hari ini" terpisah

Keputusan: "order selesai hari ini" tetap berarti sudah diambil; penyelesaian produksi dilaporkan terpisah.

- `GET /api/reports/daily` menambah `readyTodayCount`: jumlah order yang mencapai status `siap_diambil` pada tanggal laporan (berdasarkan riwayat status pada hari itu, zona waktu outlet).
- `completedOrdersCount` tidak berubah maknanya (sudah diambil pada tanggal laporan).
- Penerimaan: auditor membuat order, memajukannya ke siap lalu diambil pada hari yang sama, dan memeriksa kedua angka naik masing-masing satu; order yang siap tetapi belum diambil hanya menaikkan `readyTodayCount`.

## 3. Penanda konflik pembayaran terlihat owner

Keputusan: selama pilot cukup penanda konflik + SOP manual; penandanya harus benar-benar terlihat.

- Pastikan pembayaran offline berkonflik (`conflict_flag = true`) terlihat owner: field penanda tersedia di respons detail/daftar order (mis. `hasPaymentConflict` per order dan penanda per pembayaran), dan UI menampilkan badge "Konflik pembayaran" pada order terkait.
- Penerimaan: auditor menyinkronkan pembayaran konflik dan memeriksa penanda muncul di respons API order tersebut.

## Serah terima

Commit di `main`, laporan singkat + bagian "Pertanyaan Terbuka" (atau pernyataan tidak ada), suite Sprint 1–4 tetap lulus seluruhnya. Auditor menguji tiga penerimaan di atas secara independen sebelum peserta pilot pertama onboarding.
