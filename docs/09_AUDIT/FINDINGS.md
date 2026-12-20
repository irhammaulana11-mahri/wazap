# Daftar Temuan Audit WAZAP

Diisi oleh agent auditor (Codex) mengikuti `CODEX_AUDIT_BRIEF.md`. Diperbaiki oleh agent lain; ubah **Status** dan isi **Catatan penyelesaian** setelah selesai.

- Status sah: `OPEN` | `IN_PROGRESS` | `FIXED` | `WONTFIX` | `FALSE_POSITIVE`
- Severity: `CRITICAL` | `HIGH` | `MEDIUM` | `LOW` | `INFO`
- Kepercayaan: `CONFIRMED` | `PLAUSIBLE`

## Ringkasan

| Severity | OPEN | IN_PROGRESS | FIXED | WONTFIX / FALSE_POSITIVE |
|---|---|---|---|---|
| CRITICAL | 0 | 0 | 0 | 0 |
| HIGH | 0 | 0 | 0 | 0 |
| MEDIUM | 0 | 0 | 2 | 0 |
| LOW | 0 | 0 | 1 | 0 |
| INFO | 0 | 0 | 1 | 0 |

## Indeks

| ID | Severity | Area | Judul | Status |
|---|---|---|---|---|
| AUD-001 | MEDIUM | B Backend | Cancel blasting tidak membatalkan job yang sudah diantrekan | FIXED |
| AUD-002 | MEDIUM | A Keamanan & isolasi tenant | Schema query/path non-strict membuang field asing secara diam-diam | FIXED |
| AUD-003 | LOW | F Dokumen & kontrak | Dokumen masih menyebut peran workspace ADMIN | FIXED |
| AUD-004 | INFO | D Frontend | Bundle frontend produksi melewati ambang 500 kB | FIXED |

## Templat temuan (salin untuk tiap temuan baru, tambahkan di bawah garis)

```markdown
### AUD-000 — Judul singkat dan spesifik

- **Severity:** HIGH
- **Kepercayaan:** CONFIRMED
- **Area:** A Keamanan | B Backend | C Database | D Frontend | E Deploy | F Dokumen | G Tes
- **Status:** OPEN
- **Lokasi:** `backend/src/modules/x/y.ts:123` (tambahkan semua lokasi terkait)
- **Deskripsi:** Apa yang salah dan mengapa itu masalah.
- **Bukti / reproduksi:** Kutipan kode singkat, keluaran perintah, atau langkah yang dapat diulang.
- **Dampak:** Skenario konkret (input/keadaan -> hasil salah).
- **Perbaikan yang disarankan:** Langkah konkret (file, fungsi, pendekatan).
- **Cara verifikasi:** Tes yang harus ditambah/dijalankan dan hasil yang diharapkan.
- **Terkait:** ADR / migrasi / temuan lain (bila ada).
- **Catatan penyelesaian:** (diisi agent perbaikan: commit, tes yang dijalankan, tanggal)
```

---

## Temuan

Temuan audit:

### AUD-001 — Cancel blasting tidak membatalkan job yang sudah diantrekan

- **Severity:** MEDIUM
- **Kepercayaan:** CONFIRMED
- **Area:** B Backend
- **Status:** FIXED
- **Lokasi:** `backend/src/modules/blast/blast.campaigns.service.ts:150-158`; `backend/src/modules/engine/blast-dispatcher.ts:45-55,135-146`
- **Deskripsi:** Endpoint cancel hanya mengubah penerima berstatus `PENDING` menjadi `SKIPPED`, lalu mengubah kampanye menjadi `CANCELLED`. Penerima berstatus `QUEUED` dan baris `message_queue` terkait tidak dibatalkan. Job tersebut tetap dapat diproses oleh engine setelah pengguna menekan Cancel.
- **Bukti / reproduksi:** Kode cancel memiliki predikat `status = 'PENDING'` saja pada baris 155. Dispatcher mengantrekan job dengan mengubah penerima menjadi `QUEUED` pada baris 145, dan `syncResults` tetap memproses hasil job tanpa memeriksa status kampanye. Skenario reproduksi: jalankan kampanye sampai satu penerima berstatus `QUEUED`, panggil `POST /api/v1/blast/campaigns/:id/cancel`, lalu biarkan engine mengklaim job tersebut; job tetap berada di antrean dan dikirim.
- **Dampak:** Pembatalan yang diharapkan menghentikan blasting masih dapat mengirim pesan ke penerima yang sudah terlanjur masuk antrean. Ini dapat menyebabkan pesan tidak diinginkan dan membingungkan penghitung/status kampanye.
- **Perbaikan yang disarankan:** Dalam transaksi cancel, kunci kampanye dan job terkait, batalkan job yang masih `PENDING`/belum diklaim dengan semantik queue yang sudah ditetapkan, lalu tandai penerima terkait `SKIPPED` atau status pembatalan yang eksplisit. Pastikan race dengan klaim engine ditutup oleh lock/fencing; job yang sudah diserahkan ke WhatsApp harus tetap mengikuti semantik UNKNOWN/rekonsiliasi ADR-016.
- **Cara verifikasi:** Tambah tes integrasi `blast-campaigns.test.ts` yang mengantrekan minimal satu penerima, membatalkan kampanye, menjalankan satu putaran queue/dispatcher, lalu memastikan tidak ada pengiriman baru, status penerima konsisten, dan job yang belum diserahkan berstatus `CANCELLED`. Tambahkan tes race cancel-versus-claim.
- **Terkait:** ADR-016, ADR-069; `docs/02_BACKEND/BACKEND_PROGRESS.md` mencatat keterbatasan ini secara eksplisit.
- **Catatan penyelesaian:** FIXED 2026-12-20. `blast.campaigns.service.ts` `cancel()`: job `message_queue` berstatus PENDING milik penerima QUEUED dibatalkan atomik (`CANCELLED`/`CANCELLED_BY_CLIENT`, sama seperti `POST /messages/:id/cancel`; kunci baris menutup balapan dengan klaim engine) dan penerimanya `SKIPPED`; job yang sudah diklaim/diserahkan tidak ditarik dan mengikuti hasil antrean lewat `syncResults` (ADR-016). Tes: `blast-campaigns.test.ts` "batal: job antrean PENDING ikut dibatalkan...". Suite `test:contract` 664/664 lulus.

### AUD-002 — Schema query/path non-strict membuang field asing secara diam-diam

- **Severity:** MEDIUM
- **Kepercayaan:** CONFIRMED
- **Area:** A Keamanan & isolasi tenant
- **Status:** FIXED
- **Lokasi:** Contoh `backend/src/modules/sessions/sessions.routes.ts:13-15`, `backend/src/modules/audit/audit.routes.ts:9-17`; pola yang sama terdapat pada schema pagination/parameter di beberapa route module.
- **Deskripsi:** Kontrak proyek mensyaratkan validasi input Zod strict, tetapi schema query dan path tertentu memakai `z.object()`. Perilaku default Zod untuk object adalah menghapus key yang tidak dikenal, bukan mengembalikan validation error. Akibatnya typo atau parameter yang tidak didukung diterima dengan perilaku berbeda dari kontrak strictObject.
- **Bukti / reproduksi:** `node -e` dengan Zod yang terpasang menghasilkan `z.object({page: ...}).parse({page:'2',unexpected:'x'})` menjadi `{"page":2}`, sedangkan `z.strictObject(...)` menghasilkan isu `unrecognized_keys`. Pada kode, `PageSchema`, `IdParam`, dan `ListQ` menggunakan `z.object()` di lokasi di atas dan langsung dipakai dengan `.parse(req.query/req.params)`.
- **Dampak:** Klien dapat mengirim field salah eja tanpa mendapat error, dan field baru/asing dapat lolos tanpa terdeteksi. Ini mengurangi jaminan kontrak API serta dapat menyamarkan input yang seharusnya ditolak pada route yang sensitif.
- **Perbaikan yang disarankan:** Audit semua schema input request di `backend/src/modules/**/**.routes.ts` dan ganti object input menjadi `z.strictObject()` atau `.strict()`, termasuk schema hasil `extend()` yang harus tetap strict. Bedakan schema output (`looseObject` bila memang diperlukan) dari schema request. Jangan mengubah schema body yang sudah strict menjadi longgar.
- **Cara verifikasi:** Tambah/ubah tes kontrak untuk setiap kelompok route utama yang mengirim key asing pada query dan path; respons harus `400 VALIDATION_ERROR` dan detail `unrecognized_keys`. Jalankan `npm run test:contract` dan pastikan OpenAPI tetap cocok.
- **Terkait:** `docs/09_AUDIT/CODEX_AUDIT_BRIEF.md` bagian A dan F; aturan kontrak API strictObject.
- **Catatan penyelesaian:** FIXED 2026-12-20. Seluruh `z.object(` skema request (PageSchema, IdParam/Param, ListQ, RangeQ, ListSchema di 13 `*.routes.ts`) diganti `z.strictObject(`; `.extend()` turunannya ikut strict. Skema non-request (`env.ts`, `BackupStatus` pembaca berkas) sengaja tidak diubah. Query frontend (`services/api.ts`) diperiksa: hanya memakai kunci yang dikenal. Tes: "query dengan key asing ditolak 400 VALIDATION_ERROR di rute utama" (12 rute). OpenAPI dibuat ulang tanpa selisih. `test:contract` 664/664.

### AUD-003 — Dokumen masih menyebut peran workspace ADMIN

- **Severity:** LOW
- **Kepercayaan:** CONFIRMED
- **Area:** F Dokumen & kontrak
- **Status:** FIXED
- **Lokasi:** `docs/03_FRONTEND/FRONTEND_PROGRESS.md:15,18,27,48`; `docs/02_BACKEND/ALERT_NOTIFICATIONS_DESIGN.md:7,13,50,54`; beberapa prompt lama di `docs/08_AI_AGENTS/`.
- **Deskripsi:** ADR-053 dan migrasi 0021 telah menghapus peran workspace `ADMIN`; implementasi saat ini membatasi hak administratif ke `OWNER`. Namun progress frontend dan desain notifikasi masih memakai `OWNER/ADMIN`, termasuk klaim bahwa audit log dan alarm dapat dikelola ADMIN.
- **Bukti / reproduksi:** `rg -n "ADMIN"` menemukan klaim tersebut pada lokasi di atas, sementara `docs/00_PROJECT/DECISION_LOG.md` ADR-053 dan `backend/src/modules/team/team.service.ts` menyatakan ADMIN dihapus. `frontend/src/types/index.ts` hanya mendefinisikan role workspace `OWNER | MEMBER | VIEWER`.
- **Dampak:** Agent atau operator dapat mengikuti dokumentasi yang salah, menampilkan kontrol kepada peran yang tidak ada, atau menganggap hasil implementasi belum sesuai padahal kontrak sudah berubah.
- **Perbaikan yang disarankan:** Perbarui dokumen aktif/progress dan prompt yang masih dipakai agar seluruh hak administratif workspace menyebut OWNER saja. Pertahankan kata `ADMIN` hanya untuk konteks platform admin, group admin WhatsApp, atau riwayat migrasi/audit yang memang historis; beri label historis bila perlu.
- **Cara verifikasi:** `rg -n "OWNER/ADMIN|OWNER & ADMIN|OWNER,ADMIN" docs/03_FRONTEND docs/02_BACKEND docs/08_AI_AGENTS` tidak menghasilkan klaim workspace yang aktif, dan review manual memastikan istilah platform admin/group admin tidak ikut dihapus.
- **Terkait:** ADR-053; migrasi `backend/src/database/migrations/0021_remove_admin_role.sql`.
- **Catatan penyelesaian:** FIXED 2026-12-20. Klaim peran workspace ADMIN diperbarui menjadi OWNER di `FRONTEND_PROGRESS.md`, `ALERT_NOTIFICATIONS_DESIGN.md`, `UI_UX_SPECIFICATION.md`, `FRONTEND_ARCHITECTURE.md`, `DATA_EXPORT_DESIGN.md`. Sengaja dibiarkan: `DECISION_LOG.md` (ADR historis, digantikan ADR-053), `PLATFORM_ADMIN_DESIGN.md` (rancangan historis bertanda status), `BACKEND_PROGRESS.md` (log riwayat), dan prompt agent lama di `docs/08_AI_AGENTS/`.

### AUD-004 — Bundle frontend produksi melewati ambang 500 kB

- **Severity:** INFO
- **Kepercayaan:** CONFIRMED
- **Area:** D Frontend
- **Status:** FIXED
- **Lokasi:** output `cd frontend && npm run build`; aset hasil build di `frontend/dist/assets/index-C0mKAjkc.js`.
- **Deskripsi:** Build produksi berhasil, tetapi Vite memberi peringatan bahwa chunk JavaScript utama berukuran 1,155.17 kB setelah minifikasi, melewati ambang peringatan 500 kB. Ini bukan kegagalan fungsi yang terbukti, tetapi berisiko pada waktu muat awal dan perangkat mobile.
- **Bukti / reproduksi:** Output build: `✓ 2291 modules transformed`; `index-C0mKAjkc.js 1,155.17 kB`; peringatan Vite menyarankan dynamic import/code splitting.
- **Dampak:** Pengguna dashboard, terutama pada koneksi/perangkat lambat, mengunduh seluruh fitur termasuk konsol platform dan halaman blasting sebelum interaksi awal.
- **Perbaikan yang disarankan:** Ukur bundle dengan analyzer, lazy-load route/page yang besar (platform, blasting, ekspor), dan pisahkan vendor bila tepat. Tetapkan budget bundle CI yang jelas sebelum menaikkan `chunkSizeWarningLimit`.
- **Cara verifikasi:** `cd frontend && npm run build` tetap lulus dan menghasilkan chunk awal di bawah budget yang disepakati; uji smoke route lazy-loaded (`/`, `/platform`, `/blast`) serta catat ukuran gzip.
- **Terkait:** `docs/09_AUDIT/CODEX_AUDIT_BRIEF.md` bagian D.
- **Catatan penyelesaian:** FIXED 2026-12-20. `App.tsx`: 23 halaman (platform, Blasting, Settings, Audit, dll.) dimuat dengan `React.lazy` dan rute dibungkus `Suspense`; Login/Register/Landing/Dashboard/Privacy tetap eager. Chunk utama 1.155 kB -> 482 kB (gzip 136 kB), peringatan Vite hilang. Tes: `frontend-landing.test.ts`. Catatan: setelah rilis, tab lama yang membuka rute lazy bisa gagal memuat chunk berhash lama sampai dimuat ulang (ada pemberitahuan pembaruan di aplikasi).
