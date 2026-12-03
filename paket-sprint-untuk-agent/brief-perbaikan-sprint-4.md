# Brief Perbaikan Sprint 4 — Guard Modul (US-A5) + 2 Perbaikan Kecil

Audit Sprint 4 menyatakan **belum lulus penuh** karena satu hal: toggle modul Laundry tidak berpengaruh operasional. Brief ini adalah satu-satunya pekerjaan yang tersisa sebelum gerbang pilot. Jangan menambah fitur lain.

## Perbaikan wajib (US-A5)

Saat modul `laundry` tenant berstatus nonaktif (`tenant_modules.is_active = false`):

1. Endpoint **tulis operasional** menolak dengan `403`, kode `MODULE_INACTIVE`, dan pesan jelas bahwa modul Laundry dinonaktifkan oleh admin platform:
   - `POST /api/orders`, `PATCH /api/orders/[id]`, `PATCH /api/orders/[id]/status`
   - `POST /api/payments`
   - `POST /api/sync/offline` untuk operasi tulis (per-op `rejected` dengan kode yang sama, konsisten dengan pola `FORBIDDEN_ROLE`)
   - tulis pelanggan & layanan (`POST/PATCH/DELETE /api/customers`, `/api/services`)
   - `POST /api/orders/[id]/whatsapp-click`
2. Endpoint **baca** tetap berjalan (owner/kasir/staf melihat data yang ada) — modul nonaktif menjeda operasional, bukan menyembunyikan data.
3. Guard diletakkan di lapisan bersama (mis. `subscription-guard` atau helper tenant-scope), bukan disalin per endpoint, agar endpoint tulis berikutnya ikut terjaga.
4. Uji otomatis baru: tenant dengan modul off ditolak membuat order/status/pembayaran; setelah modul on kembali, operasi yang sama berhasil. Suite Sprint 1–4 tetap lulus seluruhnya.
5. Kunci Kelontong/Bucket tidak berubah (tetap 403 + audit log).

## Perbaikan kecil (sekalian, satu commit boleh)

1. **Tanda konflik riwayat:** entri riwayat status hasil `conflict_recorded` diberi penanda eksplisit (mis. kolom/flag konflik atau alasan baku "Konflik sinkronisasi offline — tidak diterapkan") agar riwayat tidak terbaca seolah status benar-benar mundur.
2. **`GET /api/billing/invoices/[id]`:** implementasikan dengan scope tenant — owner membaca invoicenya sendiri; invoice tenant lain → `404` (bukan 405).

## Serah terima audit ulang

Repo/branch + commit, laporan singkat (perubahan, uji baru, pertanyaan terbuka bila ada). Auditor akan menguji terarah: toggle Laundry off → order/status/pembayaran/sync ditolak `MODULE_INACTIVE`, baca tetap jalan; toggle on → operasi pulih; riwayat konflik bertanda; invoice lintas tenant 404. Lulus audit ulang = MVP siap gerbang pilot Fase 2.
