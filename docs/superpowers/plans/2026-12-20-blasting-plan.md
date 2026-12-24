# Rencana Implementasi & Pelacak Progres: Fitur Blasting Multi-Sesi (ADR-069)

- **Spesifikasi Teknis:** `docs/superpowers/specs/2026-12-20-blasting-design.md`
- **Status Keseluruhan:** `DONE` (Fase 0–6 selesai; dirilis ke produksi 2026-12-24; uji kirim nyata dan uji tampilan dikonfirmasi pemilik produk)
- **Terakhir Diperbarui:** 2026-12-20

> **Panduan untuk AI Agent yang Melanjutkan:**
> 1. Baca `docs/superpowers/specs/2026-12-20-blasting-design.md` dan berkas ini terlebih dahulu.
> 2. Kerjakan hanya fase berikutnya yang berstatus `NOT_STARTED` atau `IN_PROGRESS`.
> 3. Jangan ubah status menjadi `DONE` sebelum seluruh tes & verifikasi fase tersebut lulus.
> 4. Setelah menyelesaikan sebuah fase, perbarui tabel status, centang checklist, catat di **Log Pengerjaan & Handoff** di bawah, serta perbarui `docs/02_BACKEND/BACKEND_PROGRESS.md` / `docs/03_FRONTEND/FRONTEND_PROGRESS.md` / `CHANGELOG.md` sesuai `docs/08_AI_AGENTS/DOCUMENTATION_RULES.md`.

---

## Ringkasan Status per Fase

| Fase | Judul | Status | Penanggung Jawab / Sesi | Tanggal Selesai |
|---|---|---|---|---|
| **Fase 0** | Persetujuan Spesifikasi & Pencatatan ADR-069 | `DONE` | Antigravity | 2026-12-20 |
| **Fase 1** | Migrasi Database & RLS (`0029_blasting.sql`) | `DONE` | Claude Code | 2026-12-20 |
| **Fase 2** | Backend CRUD: Template & Pengaturan Blasting + Proteksi `MEDIA_IN_USE` | `DONE` | Claude Code | 2026-12-20 |
| **Fase 3** | Backend Kampanye & Blast Dispatcher Worker (Multi-Sesi, Jeda Acak, Batas Kirim) | `DONE` | Claude Code | 2026-12-20 |
| **Fase 4** | OpenAPI, Audit Log & Tes Otomatis Backend | `DONE` | Claude Code | 2026-12-20 |
| **Fase 5** | Frontend: API Client, Tipe & Halaman `/blast` (3 Tab, 360px, Dark Mode) | `DONE` | Antigravity | 2026-12-20 |
| **Fase 6** | Verifikasi End-to-End, Tes Penerimaan Frontend & Pembaruan Dokumen Akhir | `DONE` | Claude Code | 2026-12-24 |

---

## Checklist Detail per Fase

### Fase 0 — Persetujuan Spesifikasi & ADR-069 (`DONE`)
- [x] Konfirmasi 3 keputusan terbuka di `docs/superpowers/specs/2026-12-20-blasting-design.md` (jeda acak min 10 dtk / bawaan 10–60 dtk, jam operasional otomatis `08:00–20:00` `Asia/Jakarta`, penerima dari kontak tersimpan + input manual).
- [x] Tambahkan `ADR-069` di `docs/00_PROJECT/DECISION_LOG.md` setelah disetujui pemilik produk.
- [x] Perbarui `docs/00_PROJECT/PRODUCT_REQUIREMENTS.md` dengan ruang lingkup & batasan fitur Blasting.

### Fase 1 — Migrasi Database & RLS (`DONE`)
- [x] Buat `backend/src/database/migrations/0029_blasting.sql`:
  - [x] Tabel `blast_templates`, `blast_settings`, `blast_campaigns`, `blast_recipients`.
  - [x] Constraint `CHECK`, `UNIQUE (campaign_id, phone)`, dan `FOREIGN KEY` (`media_files`, `message_queue`).
  - [x] Aktifkan `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` + policy `tenant_id` untuk keempat tabel.
  - [x] Indeks parsial untuk kampanye `RUNNING`, penerima `PENDING`, dan `queue_job_id`.
- [x] Verifikasi migrasi berjalan bersih pada database pengujian (`cd backend && npm test`).

### Fase 2 — Backend CRUD: Template, Pengaturan & Proteksi Media (`DONE`)
- [x] Buat modul `backend/src/modules/blast/`:
  - [x] `blast.templates.service.ts` (CRUD template teks & media, validasi `media_id` milik tenant).
  - [x] `blast.settings.service.ts` (GET/PUT pengaturan blasting tersimpan, validasi `session_ids` dan `template_ids` milik tenant).
- [x] Perbarui `backend/src/modules/media/media.service.ts`:
  - [x] Tolak `DELETE /media/:id` dengan `409 MEDIA_IN_USE` bila dirujuk `blast_templates` atau `blast_campaigns` (`RUNNING`/`PAUSED`) di bawah `mediaLock`.
- [x] Perbarui `backend/src/modules/audit/audit.ts` untuk aksi `blast.settings_updated`, `blast.campaign_started`, `blast.campaign_paused`, `blast.campaign_cancelled`.

### Fase 3 — Backend Kampanye & Blast Dispatcher Worker (`DONE`)
- [x] Buat `backend/src/modules/blast/blast.campaigns.service.ts`:
  - [x] Buat kampanye dengan snapshot pengaturan (termasuk jam operasional), menerima 2 sumber penerima (kontak tersimpan + daftar nomor manual), deduplikasi nomor E.164, dan penyaringan kontak LID-only.
  - [x] Endpoint `start`, `pause`, `cancel`, `list`, `detail` (termasuk daftar penerima).
- [x] Buat `backend/src/modules/engine/blast-dispatcher.ts`:
  - [x] Poller periodik dengan `FOR UPDATE SKIP LOCKED`, hanya untuk tenant `ACTIVE`.
  - [x] Cek jam operasional (*quiet hours*, bawaan `08:00–20:00` `Asia/Jakarta`): tunda otomatis di luar jam kirim tanpa mengubah status menjadi `PAUSED` permanen.
  - [x] Rotasi sesi (`ROUND_ROBIN` / `RANDOM`), hanya memilih sesi `CONNECTED` yang belum mencapai `max_per_session_per_day` dan sudah lewat `next_send_at` (jeda acak min 10 dtk, bawaan 10–60 dtk).
  - [x] Pemilihan template acak (`crypto.randomInt`) + substitusi variabel `{{name}}` / `{{phone}}`.
  - [x] Enqueue ke `message_queue` via `messages.send` / `messages.sendMedia` dengan `idempotencyKey = "blast:${campaignId}:${recipientId}"`.
  - [x] Auto-pause saat semua sesi `DISCONNECTED` atau batas harian tercapai; sinkronisasi status `SENT`/`FAILED` dari `message_queue`.
- [x] Daftarkan route `/api/v1/blast/*` di `backend/src/modules/blast/blast.routes.ts` dan pasang dispatcher di startup server/engine (dengan graceful shutdown).

### Fase 4 — OpenAPI & Tes Otomatis Backend (`DONE`)
- [x] Jalankan `cd backend && npm run openapi` untuk memperbarui `docs/02_BACKEND/openapi.json`.
- [x] Perbarui `docs/02_BACKEND/API_CONTRACT.md`.
- [x] Buat suite tes `backend/test/blast.test.ts` yang menguji:
  - [x] Isolasi RLS antar tenant untuk template, settings, dan kampanye.
  - [x] Validasi jeda acak, rotasi multi-sesi, pemilihan template acak (teks & media), batas harian per sesi, batas total kampanye.
  - [x] Pause, Resume, Cancel, auto-pause bila semua sesi terputus.
  - [x] Proteksi `409 MEDIA_IN_USE` saat media dipakai template/kampanye aktif.
  - [x] RBAC (`VIEWER` ditolak 403 untuk aksi tulis).
- [x] Verifikasi hijau: `cd backend && npm run typecheck && npm run test:contract`.

### Fase 5 — Frontend (`/blast`) (`DONE`)
- [x] Tambahkan tipe TypeScript di `frontend/src/types/index.ts`.
- [x] Tambahkan fungsi klien API di `frontend/src/services/api.ts` sesuai `openapi.json`.
- [x] Buat `frontend/src/pages/BlastPage.tsx` (3 tab: Kampanye, Template Pesan, Pengaturan Blasting; responsif 360 px; mode gelap; pembatasan peran `VIEWER`).
- [x] Daftarkan rute `/blast` di `frontend/src/App.tsx`, menu di `frontend/src/components/layout/Sidebar.tsx`, judul breadcrumb di `frontend/src/components/layout/Header.tsx`, dan label aksi audit baru di `frontend/src/pages/AuditLogsPage.tsx`.
- [x] Verifikasi: `cd frontend && npm run build` dan `cd backend && node --import tsx --test test/frontend-*.test.ts` (98/98 lulus, termasuk `frontend-blast.test.ts`).

### Fase 6 — Verifikasi Akhir & Dokumentasi (`REVIEW`)
- [x] Jalankan `cd backend && npm run test:contract` dan seluruh tes frontend (`frontend-contract.test.ts`, `frontend-apikeys.test.ts`, `frontend-roles.test.ts`, `frontend-webpolish.test.ts`, dll.).
- [x] Perbarui `docs/02_BACKEND/BACKEND_PROGRESS.md`, `docs/03_FRONTEND/FRONTEND_PROGRESS.md`, dan `CHANGELOG.md`.
- [ ] Ubah status keseluruhan dokumen ini menjadi `DONE` (menunggu pemeriksaan peramban dan uji kirim nyata di bawah).
- [x] Bagian Blasting di `/docs` publik (`backend/public/docs.html`) + tes `docs.test.ts`.
- [x] Audit backend & frontend + perbaikan temuan frontend F1–F4 di `BlastPage.tsx` (paginasi kontak wizard & total akurat, zona waktu IANA kustom, sinkron validasi jam kirim, kueri template terpisah).
- [ ] Pemeriksaan visual di peramban (desktop dan 360 px, terang/gelap) dengan backend aktif, dan satu uji kirim nyata ke nomor uji.

---

## Log Pengerjaan & Handoff

### 2026-12-20 — Audit Backend/Frontend & Perbaikan Frontend F1–F4 (`REVIEW`)
- **Status:** `REVIEW` (semua verifikasi otomatis hijau; 2 pemeriksaan manual Fase 6 tetap terbuka sebelum `DONE`).
- **Dikerjakan (Antigravity):**
  - Audit menyeluruh backend (`modules/blast/*`, `engine/blast-dispatcher.ts`, `media.service.ts`, `public/docs.html`) dan frontend (`BlastPage.tsx`, `api.ts`, `types/index.ts`, `AuditLogsPage.tsx`).
  - Perbaikan 4 temuan frontend (F1–F4) di `frontend/src/pages/BlastPage.tsx`: paginasi kontak wizard + total akurat (`meta.total`), dukungan zona waktu IANA kustom di dropdown, sinkronisasi validasi `send_window_start === send_window_end`, dan kueri template terpisah `blast-templates-all` untuk Pengaturan & Wizard.
- **Pemeriksaan:** `cd backend && npm run typecheck` (0 error); `cd backend && node --import tsx --test test/frontend-*.test.ts` (**98/98 lulus**); `cd frontend && npm run build` (0 error).
- **Temuan backend untuk iterasi pasca-v1 (opsional):** pelacakan `sent_today` & `next_send_at` masih per kampanye (`blast_campaigns.session_state`), bukan global lintas kampanye paralel pada nomor pengirim yang sama.
- **Sisa untuk menandai `DONE`:** (1) uji visual peramban desktop & 360 px (terang/gelap) dengan backend aktif; (2) 1 uji kirim nyata ke nomor uji.

### 2026-12-20 — Fase 6 (Verifikasi Akhir dan Dokumentasi) — `REVIEW`
- **Status:** `REVIEW`: otomatis selesai, dua pemeriksaan manual belum.
- **Dikerjakan:** bagian "Blasting" di `/docs` publik (endpoint, peringatan risiko, snapshot, impor penerima, bertahap dan jeda acak, jam operasional, jeda otomatis, status penerima, kode galat) + tes `docs.test.ts` (rute yang disebut diperiksa terhadap rute nyata); `BACKEND_PROGRESS.md`, `CHANGELOG.md`. Backend di-commit terpisah dari frontend (`5c121ec`); perubahan frontend Antigravity masih di working tree.
- **Pemeriksaan (diulang secara independen oleh Claude Code):** `cd frontend && npm run build` berhasil; `node --import tsx --test test/frontend-*.test.ts` 98/98 lulus; `cd backend && npm run test:contract` **658 lulus, 0 gagal, 0 dilewati**; `docs.test.ts` 4/4.
- **Belum dilakukan:** (1) pemeriksaan visual di peramban dengan backend aktif; (2) satu uji kirim nyata lewat WhatsApp (dispatcher teruji sampai antrean dengan jam disuntik, tanpa engine WhatsApp sungguhan). Karena itu belum `DONE`.
- **Sebelum dirilis ke produksi:** migrasi 0028 dan 0029 ikut; `release.sh` me-restart worker (sesi putus 10-15 dtk); frontend baru perlu `release.sh` juga. Disarankan uji nyata kecil (2 nomor penerima milik sendiri, 1 nomor pengirim) sebelum kampanye sungguhan.

### 2026-12-20 — Fase 5 Selesai (Frontend Blasting `/blast`)
- **Status:** `DONE` (Fase 5). Keseluruhan: `IN_PROGRESS` (tinggal Fase 6 — verifikasi end-to-end, `/docs` publik, dan finalisasi).
- **Berkas dibuat/diubah:**
  - `frontend/src/types/index.ts` (tipe Blasting sesuai kontrak Bagian 5.1)
  - `frontend/src/services/api.ts` (12 metode klien `/api/v1/blast/*`)
  - `frontend/src/pages/BlastPage.tsx` (3 tab: Kampanye dengan progress bar, indikator `Di luar jam operasional`, wizard 3 langkah, hasil impor, drawer penerima berfilter & paginasi, polling otomatis berhenti saat tab tersembunyi; Template Pesan teks/media dengan pemilih Pustaka Media & tombol sisip `{{name}}`/`{{phone}}`; Pengaturan Blasting dengan validasi cermin 5.1; pembatasan peran `VIEWER`; responsif 360 px & mode gelap)
  - `frontend/src/App.tsx` (rute `/blast`)
  - `frontend/src/components/layout/Sidebar.tsx` (menu Blasting Pesan)
  - `frontend/src/components/layout/Header.tsx` (breadcrumb `/blast`)
  - `frontend/src/pages/AuditLogsPage.tsx` (8 label & filter aksi audit `blast.*`)
  - `backend/test/frontend-blast.test.ts` (4 tes penerimaan frontend)
  - `docs/03_FRONTEND/FRONTEND_PROGRESS.md`, `docs/03_FRONTEND/PAGE_SPECIFICATION.md`, `CHANGELOG.md`
- **Permintaan perubahan kontrak:** Tidak ada; seluruh UI cocok penuh dengan kontrak Bagian 5.1 dan `openapi.json`.
- **Pemeriksaan:**
  - `cd frontend && npm run build` (`tsc --noEmit && vite build`) — berhasil (0 error).
  - `cd backend && node --import tsx --test test/frontend-*.test.ts` — **98/98 lulus** (termasuk `frontend-blast.test.ts` 4/4 dan `frontend-contract.test.ts`).
- **Catatan / Limitasi:** Pemeriksaan visual langsung di peramban (desktop & 360 px, mode terang/gelap) dapat dilanjutkan pada Fase 6 bersama verifikasi end-to-end dengan backend aktif.
- **Langkah berikutnya:** Fase 6 — verifikasi end-to-end (termasuk uji visual 360 px & `/docs` publik), lalu ubah status keseluruhan menjadi `DONE`.

### 2026-12-20 — Fase 2-4 Selesai (Backend Blasting)
- **Status:** `DONE` (Fase 2, 3, 4). Keseluruhan: `IN_PROGRESS`; Fase 5 (frontend) diserahkan ke Antigravity lewat `2026-12-20-blasting-frontend-handoff.md`.
- **Berkas:** `backend/src/modules/blast/` (`blast.common`, `.util`, `.templates.service`, `.settings.service`, `.campaigns.service`, `.service`, `.routes`), `backend/src/modules/engine/blast-dispatcher.ts` (di `engine/` karena memakai konteks platform; dijaga tes arsitektur), perubahan `media.service.ts` (`MEDIA_IN_USE`), `audit.ts` (aksi `blast.*`, aktor boleh tanpa pengguna untuk API key), `runtime/workers.ts` (poller `blast-dispatcher` ikut peran engine), `config/env.ts` (`BLAST_POLL_MS`), skema/operasi OpenAPI, `docs/02_BACKEND/openapi.json`, `API_CONTRACT.md` (bagian Blasting), tes `blast.test.ts` (5), `blast-campaigns.test.ts` (10), `blast-schema.test.ts` (6).
- **Perubahan terhadap draf:** migrasi 0029 ditambah kolom `seq` (urutan kirim; `created_at` sama untuk satu impor sehingga urutan sebelumnya acak); `pause_reason` bertambah `NO_ACTIVE_TEMPLATE`; aksi audit bertambah `blast.template_*` dan `blast.campaign_created`; kontrak bentuk data final di spesifikasi bagian 5.1.
- **Keputusan perilaku (di luar rincian spesifikasi):** nomor yang sedang `RECONNECTING`/`CONNECTING` tidak memicu jeda otomatis (agar rilis yang me-restart worker tidak menjeda semua kampanye); jeda otomatis dilanjutkan manual lewat `start` (tidak lanjut sendiri); penghitung harian dihitung saat pesan diantrekan; pesan blasting berprioritas 2 (di bawah bawaan 5); `cancel` tidak membatalkan pesan yang sudah antre.
- **Pemeriksaan:** `tsc --noEmit` bersih; `npm run openapi` dibuat ulang; suite backend penuh (lihat hasil akhir di bawah).
- **Catatan:** `/docs` publik belum memuat bagian Blasting (Fase 6). Belum dirilis ke produksi; migrasi 0029 dan 0028 ikut rilis berikutnya.
- **Langkah berikutnya:** Fase 5 (Antigravity), lalu Fase 6.

### 2026-12-20 — Fase 1 Selesai (Migrasi Database & RLS)
- **Status:** `DONE` (Fase 1). Keseluruhan proyek: `IN_PROGRESS`.
- **Berkas:** `backend/src/database/migrations/0029_blasting.sql` (draf Antigravity, ditinjau dan dipakai apa adanya), `backend/test/blast-schema.test.ts` (baru, 6 tes), `docs/01_DATABASE/MIGRATION_LOG.md`.
- **Pemeriksaan:** `blast-schema.test.ts` memeriksa RLS ENABLE+FORCE, constraint (jeda minimal 10 dtk, maks >= min, jendela HH:MM, batas harian dan kampanye, TEXT/MEDIA), FK media lintas tenant ditolak, `ON DELETE RESTRICT` media, unik `(campaign_id, phone)`, cascade penerima, isolasi tenant (baca, ubah, hapus, tulis lintas tenant, FK komposit), dan jenis target audit. Suite backend penuh: **638 lulus, 0 gagal, 0 dilewati** (database nyata, bukan dilewati).
- **Catatan untuk Fase 2:** kebijakan RLS memakai satu `FOR ALL` (tenant atau platform), jadi pembatasan peran (VIEWER hanya baca) harus ditegakkan di lapisan route/guard, bukan di RLS. `assigned_session_id` dan `assigned_template_id` tanpa FK: validasi kepemilikan dilakukan di service. Migrasi belum dirilis ke produksi.
- **Blocker:** Tidak ada.
- **Langkah berikutnya:** **Fase 2** — modul `backend/src/modules/blast/` (CRUD template, GET/PUT pengaturan), proteksi `409 MEDIA_IN_USE`, aksi audit baru.

### 2026-12-20 — Fase 0 Selesai (Persetujuan Spesifikasi & ADR-069)
- **Status:** `DONE` (Fase 0). Keseluruhan proyek: `IN_PROGRESS`.
- **Keputusan terkonfirmasi:**
  1. Jeda acak minimal **10 detik** (bawaan **10–60 detik** per nomor pengirim).
  2. Jam operasional otomatis (*quiet hours*) aktif (bawaan `08:00–20:00` `Asia/Jakarta`; otomatis tunda di luar jam tersebut dan lanjut otomatis saat masuk jam kirim).
  3. Sumber penerima v1 mendukung **2 sumber**: kontak tersimpan di WAZAP (`contactsCte`, kontak LID-only dilewati) **dan** input/tempel daftar nomor manual.
- **Berkas diperbarui:**
  - `docs/superpowers/specs/2026-12-20-blasting-design.md` (status `APPROVED`)
  - `docs/00_PROJECT/DECISION_LOG.md` (tambah `ADR-069`)
  - `docs/00_PROJECT/PRODUCT_REQUIREMENTS.md`
  - `docs/superpowers/plans/2026-12-20-blasting-plan.md`
- **Blocker:** Tidak ada.
- **Langkah berikutnya:** Mulai **Fase 1** — membuat migrasi `backend/src/database/migrations/0029_blasting.sql` beserta RLS & indeks, lalu verifikasi dengan `cd backend && npm test`.

### 2026-12-20 — Penyusunan Spesifikasi & Rencana Awal
- **Status:** `NOT_STARTED` (fase desain selesai, menunggu persetujuan pemilik produk).
- **Berkas dibuat:**
  - `docs/superpowers/specs/2026-12-20-blasting-design.md`
  - `docs/superpowers/plans/2026-12-20-blasting-plan.md`
- **Blocker / Menunggu:** Konfirmasi 3 keputusan terbuka (batas minimal jeda acak, *quiet hours*, sumber penerima manual vs kontak tersimpan).
- **Langkah berikutnya:** Setelah pemilik produk menyetujui spesifikasi, jalankan **Fase 0** (catat ADR-069) lalu **Fase 1** (`0029_blasting.sql`).

### 2026-12-24 — Penutupan (`DONE`)
- Dirilis ke produksi (`verify.sh` lulus sisi origin dan lewat CDN). Pemilik produk mengonfirmasi uji kirim nyata Blasting berhasil dan aman, serta landing page dan kontak grup berfungsi. Dua pemeriksaan manual Fase 6 terpenuhi; status rencana menjadi `DONE`. Tambahan setelah rencana: ubah/hapus kampanye (PATCH/DELETE), pembatalan job antrean saat batal/hapus (AUD-001).
