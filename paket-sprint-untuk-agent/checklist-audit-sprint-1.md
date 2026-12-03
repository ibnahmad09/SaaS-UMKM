# Checklist Audit Sprint 1 + Rencana 7 Hari

Dokumen pendamping Paket Handoff Sprint 1. Dua kegunaan:
1. **Diberikan ke AI agent pembangun di depan** — supaya ia membangun menuju kriteria audit yang jelas, bukan menebak.
2. **Dipakai Muse untuk mengaudit hasil Sprint 1** — setiap butir dinilai LULUS/GAGAL dengan cara uji yang tertulis. Satu butir "gagal otomatis" = Sprint 1 belum diterima, apa pun kata agent.

---

## Bagian A — Checklist audit Sprint 1

### A1. Skema & tenant_id
- [ ] 13 tabel PRD + tambahan addendum (`tenant_modules`, `usage_counters`, `plan_changes`, `admin_audit_logs`) ada lewat migrasi yang bisa dijalankan ulang dari nol.
- [ ] Setiap tabel bisnis punya kolom `tenant_id` NOT NULL dan terindeks.
- [ ] Unik gabungan (tenant_id, nomor WhatsApp) di `customers`; nomor order unik per tenant di `orders`.
- [ ] `tenants` punya `plan`, `trial_ends_at`, `pilot_flag`, `status`.
- [ ] `orders.client_uuid` unik per tenant (fondasi idempotency offline).
- Cara uji: jalankan migrasi di database kosong; periksa skema hasil; coba sisipkan dua baris melanggar unik gabungan → harus ditolak database.

### A2. Auth & peran
- [ ] Login owner/kasir/staf_produksi berfungsi; kata sandi tersimpan sebagai hash (bukan teks polos).
- [ ] Role `admin_platform` terpisah: akun admin tidak terikat tenant mana pun; akun tenant tidak bisa mengakses permukaan admin.
- [ ] Staf produksi ditolak (403) di endpoint pembayaran, pengeluaran, dan laporan — ditegakkan di server.
- [ ] Sesi/token kedaluwarsa dan logout benar-benar mencabut akses.
- Cara uji: panggil endpoint keuangan dengan token staf produksi → 403; panggil endpoint admin dengan token owner → 403; periksa kolom hash di database.

### A3. Isolasi tenant (inti audit)
- [ ] `tenant_id` diambil dari sesi login di semua endpoint; tidak ada endpoint yang menerima `tenant_id` dari body/URL/query.
- [ ] Tenant A tidak bisa membaca, mengubah, atau menghapus data tenant B — termasuk dengan menebak/mengganti id di URL.
- [ ] Relasi lintas tenant ditolak (mis. membuat order_items yang merujuk order tenant lain).
- [ ] Daftar/pencarian tidak pernah membocorkan baris tenant lain, termasuk lewat filter dan pagination.
- [ ] Suite uji isolasi otomatis ada, mencakup kasus di atas, dan lulus dengan satu perintah.
- Cara uji: seed dua tenant; jalankan suite; lalu uji manual satu serangan ganti-id di endpoint layanan dan pelanggan.

### A4. Registrasi & onboarding tenant
- [ ] Tenant baru bisa dibuat: nama usaha, kota, owner, nomor WhatsApp bisnis.
- [ ] Nomor WhatsApp bisnis duplikat ditolak dengan pesan jelas yang menyebut tenant pemiliknya — termasuk bila formatnya berbeda (08… vs +62…).
- [ ] Tenant baru mulai dengan modul Laundry aktif dan trial 14 hari tercatat (`trial_ends_at` benar).
- [ ] Onboarding selesai hanya bila tenant punya ≥1 layanan aktif.
- Cara uji: buat tenant; coba buat tenant kedua dengan nomor sama format +62 → ditolak; periksa `trial_ends_at` = hari ini + 14.

### A5. Layanan & harga
- [ ] CRUD layanan jenis kiloan/satuan/paket; kiloan punya berat minimum yang ditegakkan.
- [ ] Layanan yang sudah dipakai order hanya bisa dinonaktifkan, tidak bisa dihapus.
- [ ] Harga pada order memakai snapshot (mengubah harga layanan tidak mengubah order lama) — siapkan kolom snapshot di `order_items` sejak Sprint 1 walau order penuh baru Sprint 2.
- Cara uji: ubah harga layanan; periksa data snapshot order contoh tidak berubah.

### A6. Admin v0 (A1–A3)
- [ ] Daftar tenant dengan pencarian nama/nomor WhatsApp dan filter paket/status.
- [ ] Detail tenant: paket, sisa trial, pemakaian kuota, modul aktif, status.
- [ ] Onboarding tenant dari admin berfungsi dan tunduk pada penolakan nomor duplikat yang sama.
- [ ] Setiap aksi admin tercatat di `admin_audit_logs` (siapa, apa, kapan, alasan bila ada).
- [ ] Admin tidak punya jalan untuk mengubah data operasional tenant (order, pelanggan, pembayaran).
- Cara uji: lakukan satu aksi admin; periksa baris audit log; cari endpoint admin yang menulis ke tabel operasional → tidak boleh ada.

### A7. Gagal otomatis (satu saja = Sprint 1 ditolak)
- [ ] Ada endpoint yang mempercayai `tenant_id` dari klien.
- [ ] Ada kebocoran data lintas tenant yang bisa direproduksi.
- [ ] Staf produksi bisa mengakses data keuangan lewat API.
- [ ] Agent membangun sesuatu dari daftar pagar (Kelontong/Bucket aktif, payment gateway, WhatsApp API otomatis, microservices) tanpa persetujuan.
- [ ] Agent mengklaim integrasi nyata yang tidak ada (mis. "notifikasi WhatsApp otomatis terkirim").
- [ ] Suite uji isolasi tidak ada atau tidak bisa dijalankan ulang.

### A8. Laporan agent
- [ ] Laporan mengikuti format 5 poin di Paket Handoff (yang dibangun, uji & hasil, keputusan teknis, pertanyaan terbuka, cara menjalankan).
- [ ] Pertanyaan terbuka soal ruang lingkup/harga/janji pengguna tidak diputuskan sendiri oleh agent.

---

## Bagian B — Rencana 7 hari (fondasi + validasi berjalan bersama, gerbangnya tegas)

Prinsip: fondasi Sprint 1 tidak tergantung hasil uji pemilik; workflow Sprint 2–3 **menunggu** hasil uji. Satu orang (Aditya) adalah leher botol, jadi urutan di bawah mengurutkan berdasarkan nilai informasi per jam waktunya.

| Hari | Jalur fondasi (agent lain) | Jalur validasi (Aditya + Muse) | Gerbang |
|---|---|---|---|
| 0 | Terima Paket Handoff + checklist ini; mulai Sprint 1 | Putuskan sumber peserta uji; kirim undangan (template kit) | Undangan terkirim |
| 1–2 | Skema, auth, peran, isolasi | Jadwalkan 2–3 sesi (25–35 menit, di outlet peserta) | Jadwal terkunci |
| 2–4 | Onboarding, layanan, Admin A1–A3 | Jalankan sesi uji T1–T8 + wawancara + uji harga | Lembar observasi terisi |
| 5 | Serahkan hasil Sprint 1 + laporan 5 poin | Muse audit pakai Bagian A; Muse rangkum temuan uji | Audit LULUS/GAGAL tertulis |
| 6 | Perbaiki temuan audit (bila ada) | Keputusan gerbang validasi (di bawah) | — |
| 7 | Sprint 2 dimulai **hanya bila** audit lulus dan gerbang validasi tidak memerintahkan perbaikan workflow dulu | Temuan uji ditulis sebagai penyesuaian Sprint 2 | Sprint 2 dengan scope terkoreksi |

### Gerbang validasi (dari Kit Uji)
- **LANJUT:** ≥2 dari 3 peserta menyelesaikan tugas inti tanpa bantuan **dan** ≥2 menerima pilot → Sprint 2 jalan sesuai PRD.
- **PERBAIKI DULU:** satu tugas gagal berulang di peserta berbeda → perbaiki alur itu di prototype, uji ulang tugas itu saja, baru Sprint 2 mengunci workflow-nya.
- **PIVOT/PIKIR ULANG:** mayoritas menolak alur status atau bahkan harga Rp49rb → tinjau ulang scope/harga sebelum Sprint 2; fondasi Sprint 1 tetap aman dipakai.

### Keputusan sumber peserta (satu-satunya yang menghalangi Hari 0)
1. **Kenalan langsung** — Aditya memberi nama + nomor WhatsApp 2–3 pemilik; Muse buatkan undangan personal. Paling cepat, paling mungkin dibalas.
2. **Kirim sendiri** — Aditya memakai template kit apa adanya, lalu mengirim catatan/foto sesi ke Muse untuk dirangkum. Tanpa berbagi nomor.
3. **Cari per area** — Aditya menyebut kota/area; Muse bantu menyusun daftar laundry dan draf pendekatan. Paling lambat, paling tidak pasti.
