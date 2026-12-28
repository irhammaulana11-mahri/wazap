# Blasting Lanjutan (Fitur 1–10) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambah sepuluh kemampuan pada menu Blasting: daftar berhenti (opt-out), jadwal kirim, ekspor hasil CSV, kirim uji, impor CSV, pemilihan penerima berfilter, pemanasan nomor (warm-up), statistik balasan, bobot template (uji A/B), dan variasi pesan otomatis (spintax).

**Architecture:** Semua fitur menempel pada modul yang sudah ada: `backend/src/modules/blast/*` (layanan + rute), pengirim `backend/src/modules/engine/blast-dispatcher.ts`, dan halaman `frontend/src/pages/BlastPage.tsx`. Logika murni (spintax, bobot, warm-up, CSV) ditaruh di `blast.util.ts` supaya mudah dites tanpa DB. Perubahan skema dibagi tiga migrasi (0031–0033), satu per rilis, agar tiap rilis ke server kecil dan bisa diuji sendiri.

**Tech Stack:** Fastify + zod `strictObject`, PostgreSQL (RLS ENABLE+FORCE), Baileys lewat `MessageService`, React + Vite + TanStack Query, tes `node:test` (`npm run test:contract`).

**Spec:** Tidak ada berkas spesifikasi terpisah. Keputusan desain ada di bagian "Keputusan Desain" di bawah dan dicatat sebagai **ADR-070** pada Task 0. Spesifikasi dasar Blasting: `docs/superpowers/specs/2026-12-20-blasting-design.md` (ADR-069).

## Global Constraints

- Semua balasan API memakai amplop `{success,data,meta}`, field snake_case, skema request `z.strictObject` (query key asing = 400).
- Teks UI, pesan galat, dan dokumen dalam **Bahasa Indonesia**.
- Tabel baru: `ENABLE` + `FORCE ROW LEVEL SECURITY` dengan policy `tenant_id = ctx_uuid('tenant_id') OR is_platform()`.
- `db.tx({platform:true})` hanya boleh di `modules/engine/`, `modules/platform/`, `runtime/`, `database/` (dijaga `lifecycle.test.ts`). Kode di `modules/blast/*` memakai `db.tx(ctxOf(a))` atau `db.tx({tenantId})`.
- Batas yang sudah ada tidak berubah: jeda minimal 10 dtk, maksimal 2000 penerima per kampanye, 4096 karakter isi pesan, 120 karakter nama.
- Peran: tulis = OWNER/MEMBER (`messages:send`), baca = OWNER/MEMBER/VIEWER (`messages:read`). VIEWER tidak boleh melihat tombol aksi baru.
- Setiap aksi tulis baru dicatat di audit (`audit.ts` → daftar aksi, `target_type` di CHECK migrasi, label + opsi filter di `AuditLogsPage.tsx`).
- Setiap tugas ditutup dengan "Penutup standar" (lihat bagian akhir daftar tugas): `operations.ts`, `npm run openapi`, `API_CONTRACT.md`, `backend/public/docs.html`, `CHANGELOG.md`, `FRONTEND_PROGRESS.md`/`BACKEND_PROGRESS.md`.
- Tampilan baru harus rapi di 360 px dan mode gelap.
- Commit **tanpa trailer AI**; jangan commit atau push tanpa diminta pemilik produk; jangan menjalankan migrasi ke DB dev pemilik (tes memakai DB uji); tidak ada rahasia di chat atau berkas.
- Rilis ke server dilakukan pemilik sendiri (`git pull` → `backup-run.sh` → `release.sh` → `verify.sh`).

## Keputusan Desain

Keputusan ini mengikat semua tugas; perubahan harus lewat pemilik produk.

1. **Opt-out hanya untuk kata kunci persis.** Pesan masuk 1:1 yang isinya (setelah `trim`, tanpa tanda baca di ujung, tanpa beda huruf besar-kecil) sama dengan salah satu kata kunci (`STOP`, `BERHENTI`, `UNSUBSCRIBE`, bisa diubah per workspace) menambah nomor ke daftar berhenti. Kalimat panjang yang memuat kata "stop" **tidak** dihitung. Tidak ada balasan otomatis konfirmasi (menghindari pesan tak diminta dan risiko blokir).
2. **Opt-out per workspace**, bukan per nomor pengirim. Pesan dari chat yang hanya dikenal lewat LID (tanpa nomor) tidak dapat dipetakan: diabaikan tanpa galat.
3. **Jadwal = status baru `SCHEDULED`** pada `blast_campaigns` plus kolom `scheduled_at`. Jam operasional (`quiet_hours_*`) yang sudah ada tetap berlaku di atas jadwal; "jam tenang" tidak dibangun ulang. Jadwal di masa lalu ditolak 422.
4. **Kirim uji** memakai nomor tujuan yang diketik pengguna, lewat `MessageService` biasa, dibatasi 5 kali per 10 menit per workspace (dihitung dari audit), tidak menyentuh tabel penerima.
5. **Statistik balasan** dihitung saat dibaca (tanpa tabel baru): penerima dianggap membalas bila ada pesan masuk 1:1 dari nomornya dalam 72 jam setelah `processed_at`. Nomor yang masuk daftar berhenti dihitung terpisah, bukan sebagai balasan.
6. **Uji A/B = bobot template** (`template_weights`, kosong = merata) ditambah statistik balasan per template dari keputusan 5. Tidak ada mesin A/B terpisah.
7. **Warm-up** per nomor pengirim, dihitung dari riwayat blasting nomor itu (hari sejak kiriman blasting pertama); batas harian efektif = `min(max_per_session_per_day, start + step × hari)`. Default nonaktif.
8. **Spintax** memakai `{a|b|c}` (kurung kurawal tunggal dengan minimal satu `|`); tidak bentrok dengan variabel `{{name}}`. Dipilih saat antre (satu hasil per penerima).
9. **Tidak dikerjakan sekarang:** tag kontak (belum ada di model data), kolom variabel kustom dari CSV, balasan otomatis, pratinjau jumlah penerima sebelum membuat kampanye.

## Review Focus

Masukan atau kondisi yang tidak tersurat di daftar fitur tetapi paling mungkin merugikan pengguna. Tiap baris punya tes di tugas yang disebut.

1. Pesan berisi kalimat panjang yang memuat "stop" (mis. "jangan stop dulu ya") tidak boleh memasukkan nomor ke daftar berhenti; "stop", " STOP. ", "Berhenti!" harus cocok. (Task 1)
2. Sel CSV ekspor yang diawali `=`, `+`, `-`, `@` harus dinetralkan (injeksi rumus spreadsheet); nama berisi koma, tanda kutip, atau baris baru tetap utuh. File CSV impor dengan BOM, pemisah `;`, header berbeda ("Nomor"/"phone"), dan baris kosong harus terbaca benar. (Task 3 untuk ekspor, Task 5 untuk impor)
3. Kampanye `SCHEDULED` yang waktunya terlewat saat server mati harus langsung berjalan setelah server hidup lagi, bukan hilang atau macet; membatalkan atau menghapus kampanye `SCHEDULED` tidak boleh meninggalkan job. (Task 2)
4. Spintax: `{halo|hai} {{name}}` harus menghasilkan variabel utuh; `{a|b` tak seimbang dibiarkan apa adanya; nilai kosong `{a|}` tidak menghasilkan spasi ganda. Bobot template semuanya 0 atau menunjuk template yang sudah dihapus harus jatuh ke pembagian merata, tidak crash. (Task 9, Task 10)
5. Warm-up pada nomor yang belum pernah mengirim blasting (hari 0), dan pergantian hari di zona waktu kampanye (bukan UTC), harus memakai batas awal yang benar; kampanye lama tanpa kolom warm-up tetap berjalan seperti biasa. (Task 7)

## Urutan Eksekusi dan Rilis

Nomor tugas = nomor fitur. Urutan kerja mengikuti ketergantungan, bukan nomor:

| Rilis | Tugas | Migrasi | Alasan urutan |
|---|---|---|---|
| A | 0 → 1 → 2 → 4 | 0031, 0032 | Keamanan nomor (opt-out) dan jadwal lebih dulu; Task 0 menyiapkan `composeMessage` yang dipakai Task 1 dan 4 |
| B | 10 → 3 → 5 | — | Spintax masuk `composeMessage`; ekspor dan impor CSV tidak butuh migrasi |
| C | 6 → 7 → 8 → 9 | 0033 | Statistik (8) butuh opt-out (1); bobot/A-B (9) butuh statistik (8) |

Setiap rilis diakhiri: suite penuh hijau → commit (atas permintaan) → pemilik merilis → uji manual → catat `DONE`.

---

### Task 0: Fondasi — `composeMessage`, ADR-070, pelacak

**Files:**
- Modify: `backend/src/modules/blast/blast.util.ts`
- Modify: `backend/src/modules/engine/blast-dispatcher.ts` (fungsi `enqueue`, baris pembuatan `text`)
- Modify: `docs/00_PROJECT/DECISION_LOG.md` (tambah ADR-070, ringkas dari "Keputusan Desain")
- Test: `backend/test/blast.test.ts`

**Interfaces:**
- Produces: `composeMessage(tpl: { body: string | null }, rec: { contact_name: string | null; phone: string }, o?: { optoutHint?: string | null; rnd?: (n: number) => number }): string` di `blast.util.ts`. Task 1 menambah `optoutHint`; Task 10 mengaktifkan `rnd` (spintax). Sampai itu, `rnd` dan `optoutHint` diterima tetapi tidak dipakai.

- [ ] **Step 1: Tulis tes gagal** di `blast.test.ts`: `composeMessage({body:'Halo {{name}}'},{contact_name:'Budi',phone:'6281'})` → `'Halo Budi'`; `body:null` → `''`; nama kosong merapikan spasi (sama dengan `renderTemplate` yang ada).
- [ ] **Step 2: Jalankan** `cd backend && node --test test/blast.test.ts` → GAGAL (fungsi belum ada).
- [ ] **Step 3: Implementasi** `composeMessage` di `blast.util.ts` dengan memanggil `renderTemplate`; ganti baris `const text = ...` di `enqueue` agar memanggil `composeMessage`.
- [ ] **Step 4: Jalankan** tes yang sama dan `npm run test:contract` → LULUS (perilaku dispatcher tidak berubah).
- [ ] **Step 5: Tambah ADR-070** di `DECISION_LOG.md` (status "DITERIMA" hanya setelah pemilik menyetujui rencana ini) dan buat pelacak progres di bagian "Log Pengerjaan" berkas ini.
- [ ] **Step 6: Commit** `refactor(blast): satukan penyusunan pesan di composeMessage` (tanpa trailer AI).

---

### Task 1: Daftar berhenti (opt-out)

**Files:**
- Create: `backend/src/database/migrations/0031_blast_optout.sql`
- Create: `backend/src/modules/blast/blast.optouts.service.ts`
- Modify: `backend/src/modules/engine/inbox.ts` (setelah `INSERT wa_messages` berhasil untuk pesan masuk 1:1)
- Modify: `backend/src/modules/engine/blast-dispatcher.ts` (lewati penerima berhenti sebelum `enqueue`)
- Modify: `backend/src/modules/blast/blast.campaigns.service.ts` (`create`: saring; `retryFailed`: kecualikan `OPTED_OUT`; `CampaignInput`, `campaignView`, `duplicate`: kolom `optout_hint`)
- Modify: `backend/src/modules/blast/blast.settings.service.ts`, `blast.routes.ts`, `blast.service.ts`, `blast.util.ts`, `backend/src/modules/audit/audit.ts`
- Modify: `frontend/src/types/index.ts`, `services/api.ts`, `pages/BlastPage.tsx` (tab baru), `pages/AuditLogsPage.tsx`
- Test: `backend/test/blast-optout.test.ts`, `backend/test/inbox.test.ts`, `backend/test/frontend-blast.test.ts`

**Interfaces:**
- Produces (SQL): tabel `blast_optouts(id uuid pk, tenant_id uuid, phone varchar(24), source varchar(12) CHECK IN ('KEYWORD','MANUAL'), keyword varchar(32) NULL, created_by uuid NULL, created_at timestamptz, UNIQUE (tenant_id, phone))`; kolom `blast_settings.optout_keywords text[] NOT NULL DEFAULT '{STOP,BERHENTI,UNSUBSCRIBE}'` (1–10 kata, tiap ≤32 karakter, huruf besar); kolom `blast_campaigns.optout_hint varchar(200) NULL` dan `blast_settings.optout_hint varchar(200) NULL`; `audit_logs.target_type` mendapat `'blast_optout'`.
- Produces (util): `isOptoutKeyword(text: string | null, keywords: string[]): boolean` dan `composeMessage(..., {optoutHint})` menambahkan `"\n\n" + hint` bila hint terisi dan isi pesan tidak kosong.
- Produces (API): `GET /blast/optouts` (paged), `POST /blast/optouts {phone}` → 201 (nomor dinormalkan `normalizePhone`; duplikat → 200 data yang ada), `DELETE /blast/optouts/:id`; `PUT /blast/settings` menerima `optout_keywords`, `optout_hint`; kampanye menerima `optout_hint`. Aksi audit: `blast.optout_added`, `blast.optout_removed`.
- Produces (penerima): `error_code = 'OPTED_OUT'` dengan `status = 'SKIPPED'`; `create` mengembalikan `import.opted_out: number`.

- [ ] **Step 1: Tulis tes gagal** `blast-optout.test.ts`:
  - `isOptoutKeyword` — `'stop'`, `' STOP. '`, `'Berhenti!'` → true; `'jangan stop dulu'`, `''`, `null` → false.
  - Pesan masuk "STOP" dari chat 1:1 bernomor membuat satu baris `blast_optouts` (`source='KEYWORD'`); pesan yang sama dua kali tetap satu baris; pesan "STOP" dari **grup** dan dari chat tanpa nomor (LID) tidak membuat baris dan tidak melempar galat.
  - `create` kampanye dengan penerima manual berisi nomor yang berhenti → `import.opted_out === 1` dan penerima itu tidak masuk.
  - Dispatcher: nomor yang berhenti **setelah** kampanye dibuat (status PENDING) ditandai `SKIPPED/OPTED_OUT`, tidak diantre.
  - `retryFailed` tidak mereset penerima `OPTED_OUT`; `blast.optout_added` tercatat di audit; RLS: tenant lain mendapat daftar kosong dan 404 pada `DELETE`.
- [ ] **Step 2: Jalankan** `node --test test/blast-optout.test.ts` → GAGAL.
- [ ] **Step 3: Tulis `0031_blast_optout.sql`** sesuai bagian Produces (SQL), termasuk RLS, indeks `(tenant_id, phone)` via UNIQUE, dan ubah CHECK `audit_logs_target_type_check` (salin daftar terakhir dari `0029_blasting.sql` lalu tambah `blast_optout`); catat di `docs/01_DATABASE/MIGRATION_LOG.md`.
- [ ] **Step 4: Implementasi layanan** `createOptoutService(db)` dengan `list(tenantId, {page,pageSize})`, `add(a: BlastActor, phone: string)`, `remove(a: BlastActor, id: string)`; daftarkan sebagai `blast.optouts` di `blast.service.ts`; tambah rute + `routeContracts`.
- [ ] **Step 5: Kait pesan masuk** di `inbox.ts`: setelah insert pesan masuk 1:1 berhasil dan `m.phone` ada, ambil `optout_keywords` workspace (bawaan bila belum ada baris settings) dan `INSERT ... ON CONFLICT (tenant_id, phone) DO NOTHING`. Satu query tambahan hanya bila `m.text` pendek (≤ 40 karakter) agar jalur pesan masuk tetap murah.
- [ ] **Step 6: Dispatcher dan `create`/`retryFailed`** disesuaikan sesuai daftar file; `composeMessage` memakai `optoutHint` dari kampanye.
- [ ] **Step 7: Jalankan** `node --test test/blast-optout.test.ts test/inbox.test.ts test/blast-campaigns.test.ts` → LULUS.
- [ ] **Step 8: Frontend** — tab baru "Daftar Berhenti" di `BlastPage.tsx` (tabel nomor, sumber, waktu; tombol Tambah dan Hapus untuk bukan-VIEWER; konfirmasi hapus), isian "Kata kunci berhenti" dan "Catatan di akhir pesan" di tab Pengaturan, isian catatan di wizard kampanye, dan penghitung "dilewati karena berhenti" pada hasil impor. Tambah label + opsi filter audit. Tambah satu tes di `frontend-blast.test.ts` (tab, tombol disembunyikan untuk VIEWER).
- [ ] **Step 9: Penutup standar**, lalu `npx tsc --noEmit` + `npm run test:contract` + build frontend.
- [ ] **Step 10: Commit** `feat(blast): daftar berhenti (opt-out) lewat kata kunci dan manual (migrasi 0031)`.

---

### Task 2: Jadwal kirim

**Files:**
- Create: `backend/src/database/migrations/0032_blast_schedule.sql`
- Modify: `backend/src/modules/blast/blast.campaigns.service.ts` (`schedule`, `unschedule`; `start`, `cancel`, `update`, `remove`, `campaignView`)
- Modify: `backend/src/modules/engine/blast-dispatcher.ts` (`runOnce`: promosikan jadwal yang jatuh tempo)
- Modify: `blast.routes.ts`, `audit.ts`, `backend/src/modules/blast/blast.util.ts`
- Modify: `frontend/src/pages/BlastPage.tsx`, `types/index.ts`, `services/api.ts`, `AuditLogsPage.tsx`
- Test: `backend/test/blast-schedule.test.ts`, `backend/test/frontend-blast.test.ts`

**Interfaces:**
- Produces (SQL): `blast_campaigns.status` CHECK ditambah `'SCHEDULED'`; kolom `scheduled_at timestamptz NULL` dengan CHECK `(status = 'SCHEDULED') = (scheduled_at IS NOT NULL)`; indeks parsial `(scheduled_at) WHERE status = 'SCHEDULED'`.
- Produces (API): `POST /blast/campaigns/:id/schedule {scheduled_at: ISO-8601 dengan zona}` — hanya dari `DRAFT`/`PAUSED`, harus ≥ 1 menit ke depan dan ≤ 60 hari, sesi dan template diperiksa seperti `start`; `POST /blast/campaigns/:id/unschedule` → `DRAFT`. `start` menerima `SCHEDULED` ("mulai sekarang", mengosongkan `scheduled_at`). `cancel` menerima `SCHEDULED`. `update` tetap hanya `DRAFT`/`PAUSED` (harus batalkan jadwal dulu). Audit: `blast.campaign_scheduled`, `blast.campaign_unscheduled`.
- Produces (dispatcher): `promoteDue(): Promise<number>` di dalam `runOnce`, mengubah `SCHEDULED` yang `scheduled_at <= now()` dan workspace ACTIVE menjadi `RUNNING` (`started_at = COALESCE(started_at, now())`, `scheduled_at = NULL`); selanjutnya `processCampaign` yang menjeda bila tidak ada sesi tersambung (perilaku yang sudah ada).

- [ ] **Step 1: Tulis tes gagal** `blast-schedule.test.ts`: jadwal masa lalu → 422 `SCHEDULE_IN_PAST`; jadwal > 60 hari → 422; jadwal sah → status `SCHEDULED` dan `scheduled_at` terisi; `unschedule` → `DRAFT`; `update` pada `SCHEDULED` → 409; `cancel` pada `SCHEDULED` → `CANCELLED` dan `scheduled_at` kosong; dispatcher dengan jam disuntik `now` melewati jadwal → `RUNNING`, dan tetap `SCHEDULED` bila belum waktunya; jadwal yang terlewat jauh (mis. 3 hari) tetap dipromosikan (bukan dibuang); workspace nonaktif tidak dipromosikan; `retryFailed`/`duplicate` tidak membawa `scheduled_at`.
- [ ] **Step 2: Jalankan** `node --test test/blast-schedule.test.ts` → GAGAL.
- [ ] **Step 3: Tulis migrasi 0032** (ubah CHECK status dengan `DROP CONSTRAINT`/`ADD CONSTRAINT`; nama constraint dicari lewat `\d blast_campaigns` pada DB uji, bukan ditebak) dan catat di `MIGRATION_LOG.md`.
- [ ] **Step 4: Implementasi** `schedule`/`unschedule` di layanan kampanye (memakai `lockCampaign`, `invalidState`, `auditBlast` yang ada) dan `promoteDue` di dispatcher; daftar rute dan `routeContracts`.
- [ ] **Step 5: Jalankan** `node --test test/blast-schedule.test.ts test/blast-campaigns.test.ts` → LULUS.
- [ ] **Step 6: Frontend** — di wizard dan kartu kampanye: pilihan "Mulai sekarang" / "Jadwalkan" dengan `datetime-local` (zona waktu kampanye ditampilkan), lencana "Terjadwal" + waktu, tombol "Batalkan jadwal" dan "Mulai sekarang"; ubah `types` (`status` ditambah `SCHEDULED`) dan semua peta label/warna status; tes `frontend-blast.test.ts` memeriksa label status baru dan tombol disembunyikan untuk VIEWER.
- [ ] **Step 7: Penutup standar** + `npx tsc --noEmit` + `npm run test:contract` + build frontend.
- [ ] **Step 8: Commit** `feat(blast): jadwal kirim kampanye (migrasi 0032)`.

---

### Task 4: Kirim uji

**Files:**
- Modify: `backend/src/modules/blast/blast.service.ts` (terima `MessageService` lewat opsi; bawaan `createMessageService(db)`)
- Create: `backend/src/modules/blast/blast.testsend.service.ts`
- Modify: `blast.routes.ts`, `audit.ts`, `operations.ts`, `frontend/src/pages/BlastPage.tsx`, `services/api.ts`, `types/index.ts`
- Test: `backend/test/blast-testsend.test.ts`

**Interfaces:**
- Consumes: `composeMessage` (Task 0, 1), `MessageService.send/sendMedia`, `BLAST_PRIORITY`.
- Produces: `POST /blast/templates/:id/test-send {to: string, session_id: uuid}` → 202 `{job_id, preview: string}`; `to` dinormalkan dengan `normalizePhone` (gagal → 400 `INVALID_PHONE`); sesi harus milik workspace dan `CONNECTED` (409 `NO_CONNECTED_SESSION`); template nonaktif tetap boleh diuji. Batas: 5 kiriman uji per 10 menit per workspace dihitung dari `audit_logs` aksi `blast.test_sent` → 429 `RATE_LIMITED`. Kunci idempotensi acak per panggilan. Audit: `blast.test_sent` (detail: `template_id`, nomor disamarkan 4 digit akhir).

- [ ] **Step 1: Tulis tes gagal** `blast-testsend.test.ts` dengan `MessageService` tiruan: berhasil mengantre satu pesan dengan isi hasil `composeMessage` dan `priority = BLAST_PRIORITY`; nomor tidak valid → 400; sesi tidak tersambung → 409; sesi tenant lain → 404; panggilan ke-6 dalam 10 menit → 429; VIEWER → 403; tidak ada baris baru di `blast_recipients` maupun `blast_campaigns`.
- [ ] **Step 2: Jalankan** `node --test test/blast-testsend.test.ts` → GAGAL.
- [ ] **Step 3: Implementasi** layanan dan rute; susun `createBlastService(db, { now, messages })` dan ubah pemanggilnya di `app.ts` (`createBlastService(getGatewayDb())` tetap valid karena `messages` opsional).
- [ ] **Step 4: Jalankan** tes yang sama + `npm run test:contract` → LULUS.
- [ ] **Step 5: Frontend** — tombol "Kirim uji" pada kartu template dan di langkah terakhir wizard: modal berisi nomor tujuan (diingat di `localStorage` per perangkat), pilihan nomor pengirim, dan teks pratinjau yang dikembalikan server; pesan sukses "Pesan uji diantre".
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): kirim uji template ke nomor sendiri`.

---

### Task 10: Variasi pesan otomatis (spintax)

**Files:**
- Modify: `backend/src/modules/blast/blast.util.ts`, `blast.templates.service.ts`, `blast.routes.ts`
- Modify: `backend/src/modules/engine/blast-dispatcher.ts` (teruskan `rnd` ke `composeMessage`)
- Modify: `frontend/src/pages/BlastPage.tsx` (editor template), `services/api.ts`
- Test: `backend/test/blast.test.ts`, `backend/test/blast-campaigns.test.ts`

**Interfaces:**
- Produces: `expandSpintax(body: string, rnd: (n: number) => number): string` — mengganti tiap grup `{a|b|c}` (≥ 2 pilihan, tanpa `{`/`}` di dalamnya, bukan bagian dari `{{...}}`) dengan satu pilihan; grup tak seimbang dibiarkan; rapikan spasi ganda bila pilihan kosong. `composeMessage` memanggil `expandSpintax` **sebelum** `renderTemplate`.
- Produces (API): `POST /blast/templates/preview {body: string(≤4096), name?: string, phone?: string}` → `{samples: string[3]}` (tiga hasil acak; bawaan `name='Budi'`, `phone='6281234567890'`). Validasi saat simpan template: maksimal 20 grup spintax dan 10 pilihan per grup (422 `SPINTAX_TOO_COMPLEX`).

- [ ] **Step 1: Tulis tes gagal** (`blast.test.ts`) dengan `rnd` deterministik: `'{halo|hai} {{name}}'` + `rnd=()=>1` → `'hai Budi'`; `'{a|b'` → tidak berubah; `'{a|}x'` dengan `rnd=()=>1` → `'x'`; `'{{name}}'` tidak tersentuh; dua grup dalam satu pesan memilih independen; `composeMessage` memberi hasil sama dengan sebelumnya untuk isi tanpa spintax. Di `blast-campaigns.test.ts`: simpan template berisi 21 grup → 422; `POST /blast/templates/preview` mengembalikan 3 contoh; dispatcher mengantre teks yang sudah dipilih (bukan teks mentah).
- [ ] **Step 2: Jalankan** kedua berkas tes → GAGAL.
- [ ] **Step 3: Implementasi** `expandSpintax` (regex pencari grup, pilihan dengan `rnd(options.length)`), perluas `composeMessage`, validasi di layanan template, rute preview.
- [ ] **Step 4: Jalankan** kedua berkas tes + `npm run test:contract` → LULUS.
- [ ] **Step 5: Frontend** — di editor template: bantuan singkat "Gunakan {halo|hai|selamat pagi} untuk variasi" dan tombol "Lihat contoh" yang memanggil `preview`, menampilkan tiga hasil.
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): variasi pesan otomatis (spintax) dan pratinjau`.

---

### Task 3: Ekspor hasil kampanye (CSV)

**Files:**
- Modify: `backend/src/modules/blast/blast.campaigns.service.ts` (`exportCsv`), `blast.routes.ts`, `blast.util.ts`, `operations.ts`
- Modify: `frontend/src/pages/BlastPage.tsx`, `services/api.ts`
- Test: `backend/test/blast-campaigns.test.ts`, `backend/test/blast.test.ts`

**Interfaces:**
- Produces: `toCsv(rows: string[][]): string` di `blast.util.ts` (pemisah `,`, CRLF, sel dikutip bila memuat `,` `"` atau baris baru, `"` digandakan, BOM UTF-8 di awal, sel yang diawali `=`, `+`, `-`, `@`, tab atau CR diberi awalan `'`). `GET /blast/campaigns/:id/export?status=` (status opsional, nilai seperti `DetailQuery`) → `200 text/csv; charset=utf-8` dengan `Content-Disposition: attachment; filename="kampanye-<slug-nama>-<yyyymmdd>.csv"`. Kolom: `nomor,nama,status,kode_galat,nomor_pengirim,template,diproses_pada`. Tidak memakai amplop (sama seperti ekspor data yang sudah ada; dicatat di `operations.ts` dengan `EXPORT_STREAM`). Maksimal 2000 baris, jadi tanpa streaming.

- [ ] **Step 1: Tulis tes gagal**: `toCsv([['=1+1','a,b'],['x"y','l1\nl2']])` → sel pertama `'=1+1`, kutipan benar, BOM ada; ekspor kampanye contoh berisi 3 penerima → 4 baris (header + 3) dan `Content-Type` benar; filter `status=FAILED` hanya memuat gagal; kampanye tenant lain → 404; nama kampanye berisi spasi, titik, atau emoji menghasilkan nama berkas aman (`[a-z0-9-]` saja).
- [ ] **Step 2: Jalankan** tes → GAGAL.
- [ ] **Step 3: Implementasi** `toCsv`, `exportCsv(tenantId, id, status?)`, dan rute (balas dengan `reply.type(...).header(...).send(csv)`).
- [ ] **Step 4: Jalankan** tes + `npm run test:contract` (pastikan tes cakupan OpenAPI tetap hijau) → LULUS.
- [ ] **Step 5: Frontend** — tombol "Ekspor CSV" di rincian kampanye (mengikuti filter status yang aktif); unduh lewat `fetch` bertoken lalu `Blob` (token tidak boleh ada di URL).
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): ekspor hasil kampanye ke CSV`.

---

### Task 5: Impor penerima dari CSV

**Files:**
- Modify: `backend/src/modules/blast/blast.util.ts` (`parseCsv`), `blast.campaigns.service.ts` (`create`), `blast.routes.ts`
- Modify: `frontend/src/pages/BlastPage.tsx` (langkah penerima di wizard), `types/index.ts`
- Test: `backend/test/blast.test.ts`, `backend/test/blast-campaigns.test.ts`

**Interfaces:**
- Produces: `parseCsv(text: string): { items: ParsedRecipient[]; invalid: number; delimiter: ',' | ';' | '\t' }` — membuang BOM, mendeteksi pemisah dari baris pertama, mengenali header bila sel pertama bukan nomor (kolom nomor = `phone|nomor|no_hp|hp|telepon|whatsapp`, kolom nama = `name|nama`, tanpa beda huruf besar-kecil; tanpa header: kolom 1 nomor, kolom 2 nama), mendukung sel berkutip yang memuat pemisah dan baris baru, memakai `normalizePhone`. `recipients.csv: z.string().max(800_000)` (turun dari 1.000.000 karena `bodyLimit` Fastify 1 MiB) ditambahkan ke `CampaignCreate`; hasilnya digabung ke `found` setelah `contacts` dan sebelum `manual`, dihitung di `import.invalid` dan `import.duplicates` seperti sumber lain.

- [ ] **Step 1: Tulis tes gagal**: CSV dengan BOM + header `Nomor;Nama` + pemisah `;` → dua penerima bernama; header `phone,name` dengan nama `"Budi, S.Kom"` → nama utuh; tanpa header → kolom 1 dan 2; baris kosong dan baris bukan nomor → `invalid`; 5.000 baris tetap diproses dan dipotong `max_send_limit` (`import.over_limit` terisi); nomor ganda → `duplicates`; `create` dengan `csv` dan `manual` sekaligus menggabungkan keduanya.
- [ ] **Step 2: Jalankan** tes → GAGAL.
- [ ] **Step 3: Implementasi** `parseCsv` (penguraian per karakter, bukan `split`, supaya kutipan benar), perluas skema dan `CampaignInput`.
- [ ] **Step 4: Jalankan** tes + `npm run test:contract` → LULUS.
- [ ] **Step 5: Frontend** — di langkah penerima: tombol "Impor CSV" (input `file`, `.csv`, batas 1 MB, dibaca `FileReader`), teks isi dikirim sebagai `recipients.csv`; tampilkan ringkasan "N penerima sah, M tidak valid" dari `import` setelah kampanye dibuat. Tampilkan templat contoh yang bisa diunduh (`nomor,nama`).
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): impor penerima dari CSV`.

---

### Task 6: Pemilihan penerima berfilter

**Files:**
- Modify: `backend/src/modules/blast/blast.campaigns.service.ts` (`create`), `blast.routes.ts`
- Modify: `frontend/src/pages/BlastPage.tsx`, `services/api.ts`, `types/index.ts`
- Test: `backend/test/blast-campaigns.test.ts`

**Interfaces:**
- Consumes: `contactsCte(tenant)` (kolom `source`, `last_message_at`) dan tabel `wa_group_members` + `wa_groups`.
- Produces: `recipients.filter?: { source?: 'chat' | 'group'; active_within_days?: number (1–365) }` yang berlaku untuk `all_contacts` (`source IN ($x,'both')`, `last_message_at >= now() - interval`); `recipients.group_ids?: uuid[]` (maks 50) mengambil anggota bernomor dari grup yang `enabled` dan milik workspace (grup asing atau tidak aktif diabaikan, bukan galat; jumlahnya dikembalikan di `import.groups_skipped`). `import.skipped_lid_only` tetap menghitung anggota tanpa nomor.

- [ ] **Step 1: Tulis tes gagal**: filter `source='group'` hanya anggota grup; `active_within_days=7` membuang kontak yang terakhir chat 30 hari lalu dan kontak tanpa chat sama sekali; `group_ids` berisi grup tenant lain → `groups_skipped=1` dan tak ada penerima dari sana; anggota tanpa nomor → `skipped_lid_only`; filter tanpa `all_contacts` → 400; kombinasi `group_ids` + `manual` menggabung dan membuang duplikat.
- [ ] **Step 2: Jalankan** tes → GAGAL.
- [ ] **Step 3: Implementasi** perluasan skema dan query (parameter terikat, tanpa interpolasi string dari masukan).
- [ ] **Step 4: Jalankan** tes + `npm run test:contract` → LULUS.
- [ ] **Step 5: Frontend** — langkah penerima: pilihan sumber (Semua / Dari chat / Dari anggota grup), "Aktif dalam N hari terakhir", dan daftar grup aktif (ambil dari `GET /groups`) dengan kotak centang; ringkasan pilihan ditampilkan sebelum lanjut.
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): pilih penerima menurut sumber, keaktifan, dan grup`.

---

### Task 7: Pemanasan nomor (warm-up)

**Files:**
- Create: `backend/src/database/migrations/0033_blast_warmup_weights.sql` (juga dipakai Task 9)
- Modify: `backend/src/modules/blast/blast.util.ts`, `blast.settings.service.ts`, `blast.campaigns.service.ts`, `blast.routes.ts`
- Modify: `backend/src/modules/engine/blast-dispatcher.ts`
- Modify: `frontend/src/pages/BlastPage.tsx`, `types/index.ts`
- Test: `backend/test/blast.test.ts`, `backend/test/blast-campaigns.test.ts`, `backend/test/blast-schema.test.ts`

**Interfaces:**
- Produces (SQL, bagian warm-up): `blast_settings` dan `blast_campaigns` masing-masing mendapat `warmup_enabled boolean NOT NULL DEFAULT false`, `warmup_start_per_day integer NOT NULL DEFAULT 20 CHECK (BETWEEN 1 AND 1000)`, `warmup_step_per_day integer NOT NULL DEFAULT 10 CHECK (BETWEEN 1 AND 500)`; indeks `blast_recipients (tenant_id, assigned_session_id, processed_at) WHERE processed_at IS NOT NULL`.
- Produces (util): `warmupLimit(daysSinceFirst: number, o: { start: number; step: number; max: number }): number` = `min(max, start + step × max(0, daysSinceFirst))`.
- Dispatcher: untuk tiap nomor pengirim hidup, `daysSinceFirst` = selisih hari kalender (zona waktu kampanye, memakai `dayKey`) antara hari ini dan hari `min(processed_at)` baris `blast_recipients` milik nomor itu (tanpa riwayat = 0); `underLimit` memakai `min(max_per_session_per_day, warmupLimit(...))` bila `warmup_enabled`. Alasan jeda `DAILY_LIMIT_REACHED` tidak berubah.

- [ ] **Step 1: Tulis tes gagal**: `warmupLimit(0,{start:20,step:10,max:100})` = 20; hari 3 = 50; hari 20 = 100 (tertahan `max`); `step` besar tak melewati `max`; dispatcher dengan `now` disuntik: nomor tanpa riwayat hanya mengirim 20 pada hari 0 lalu kampanye `PAUSED/DAILY_LIMIT_REACHED`; nomor dengan riwayat 3 hari lalu boleh 50; pergantian hari di `Asia/Jakarta` pukul 23:59 → 00:01 menaikkan batas (bukan di 00:00 UTC); kampanye lama (`warmup_enabled=false`) tak berubah; `duplicate` menyalin tiga kolom; `blast-schema.test.ts` memeriksa CHECK.
- [ ] **Step 2: Jalankan** tes → GAGAL.
- [ ] **Step 3: Tulis migrasi 0033** bagian warm-up (bagian bobot ditambah di Task 9 pada berkas yang sama sebelum dirilis) dan catat di `MIGRATION_LOG.md`.
- [ ] **Step 4: Implementasi** `warmupLimit`, perluasan `Cfg`/`SettingsBody`/`CampaignInput`/`CampaignPatch`/`campaignView`/`duplicate`, dan perhitungan di dispatcher (satu query agregat per kampanye per putaran, bukan per nomor).
- [ ] **Step 5: Jalankan** tes + `npm run test:contract` → LULUS.
- [ ] **Step 6: Frontend** — tab Pengaturan dan wizard: saklar "Pemanasan nomor" dengan isian "Mulai dari N pesan/hari" dan "Naik M pesan/hari"; di kartu kampanye tampilkan batas harian efektif bila aktif.
- [ ] **Step 7: Penutup standar** + tsc + suite + build.
- [ ] **Step 8: Commit** `feat(blast): pemanasan nomor pengirim (migrasi 0033, bagian 1)`.

---

### Task 8: Statistik balasan

**Files:**
- Modify: `backend/src/modules/blast/blast.campaigns.service.ts` (`stats`), `blast.routes.ts`, `operations.ts`, `blast.util.ts` (konstanta `REPLY_WINDOW_HOURS = 72`)
- Modify: `frontend/src/pages/BlastPage.tsx`, `services/api.ts`, `types/index.ts`
- Test: `backend/test/blast-stats.test.ts`

**Interfaces:**
- Consumes: `blast_optouts` (Task 1), `wa_messages` + `wa_chats` (`contact_phone`, indeks `idx_wa_chats_phone`).
- Produces: `GET /blast/campaigns/:id/stats` → `{ sent: number, replied: number, reply_rate: number /* 0..1, 0 bila sent=0 */, opted_out: number, by_template: { template_id: string, sent: number, replied: number }[], by_session: { session_id: string, sent: number, replied: number }[] }`. Penerima dihitung `replied` bila ada `wa_messages` `direction='IN'` pada chat 1:1 (`group_id IS NULL`) dengan `contact_phone = recipient.phone`, `occurred_at` dalam `(processed_at, processed_at + 72 jam]`, dan nomor itu **tidak** masuk daftar berhenti dengan `created_at >= processed_at`; yang berhenti dihitung di `opted_out`. Hanya penerima `SENT`.

- [ ] **Step 1: Tulis tes gagal** `blast-stats.test.ts`: dua penerima terkirim, satu membalas 1 jam kemudian → `replied=1`, `reply_rate=0.5`; balasan 100 jam kemudian tidak dihitung; balasan sebelum `processed_at` tidak dihitung; pesan dari grup tidak dihitung; penerima yang membalas "STOP" (masuk `blast_optouts`) → `opted_out=1`, `replied=0`; `by_template` menjumlah ke `sent`; kampanye tanpa terkirim → semua nol dan `reply_rate=0`; tenant lain → 404.
- [ ] **Step 2: Jalankan** tes → GAGAL.
- [ ] **Step 3: Implementasi** `stats` dengan satu query agregat (CTE `r` penerima SENT, `LEFT JOIN LATERAL` pencarian balasan `LIMIT 1` per penerima agar memakai indeks).
- [ ] **Step 4: Jalankan** tes + `npm run test:contract` → LULUS.
- [ ] **Step 5: Frontend** — kartu "Statistik" di rincian kampanye (Terkirim, Membalas + persen, Berhenti) dan tabel per template; teks bantu "Balasan dihitung 72 jam setelah terkirim; chat grup tidak dihitung". Ambil data hanya saat kampanye berstatus bukan DRAFT dan bukan SCHEDULED.
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): statistik balasan per kampanye, template, dan nomor`.

---

### Task 9: Bobot template (uji A/B)

**Files:**
- Modify: `backend/src/database/migrations/0033_blast_warmup_weights.sql` (tambah bagian bobot; migrasi belum dirilis saat Task 9 dikerjakan, jadi disunting, bukan dibuat ulang)
- Modify: `backend/src/modules/blast/blast.util.ts`, `blast.campaigns.service.ts`, `blast.routes.ts`
- Modify: `backend/src/modules/engine/blast-dispatcher.ts` (pemilihan template)
- Modify: `frontend/src/pages/BlastPage.tsx`, `types/index.ts`
- Test: `backend/test/blast.test.ts`, `backend/test/blast-campaigns.test.ts`

**Interfaces:**
- Produces (SQL): `blast_campaigns.template_weights jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(template_weights) = 'object')`.
- Produces (util): `pickWeighted(ids: string[], weights: Record<string, number>, rnd: (n: number) => number): string` — bobot bilangan bulat 0–100; id tanpa bobot = 1; bila jumlah bobot 0 atau `ids` kosong bobotnya, jatuh ke pembagian merata. `CampaignInput`/`CampaignPatch.template_weights?: Record<uuid, int 0–100>`; kunci yang bukan anggota `template_ids` ditolak 422 `INVALID_TEMPLATE_WEIGHT`. Dispatcher memakai `pickWeighted` menggantikan `tpls[rnd(tpls.length)]`, hanya di antara template aktif.

- [ ] **Step 1: Tulis tes gagal**: `pickWeighted(['a','b'],{a:1,b:0},rnd)` selalu `'a'`; bobot `{a:3,b:1}` dengan `rnd` yang menyapu 0..3 → a,a,a,b; semua bobot 0 → merata; kunci tak dikenal diabaikan; kampanye dengan bobot 70/30 dan 1.000 pengiriman simulasi (dispatcher dengan `randomInt` acak berbenih) jatuh dalam ±8% dari 70/30; `update` dengan kunci di luar `template_ids` → 422; template yang kemudian dihapus tak membuat dispatcher gagal; `duplicate` menyalin bobot (kunci template yang hilang dibuang).
- [ ] **Step 2: Jalankan** tes → GAGAL.
- [ ] **Step 3: Implementasi** migrasi bagian bobot, `pickWeighted`, perluasan skema/layanan/dispatcher.
- [ ] **Step 4: Jalankan** tes + `npm run test:contract` + `blast-schema.test.ts` → LULUS.
- [ ] **Step 5: Frontend** — di wizard, saat memilih ≥ 2 template tampilkan pengaturan "Pembagian template" (persen per template, jumlah otomatis dinormalkan, tombol "Bagi rata"); di statistik (Task 8) tandai template dengan tingkat balasan tertinggi bila terkirim ≥ 30 per template, dengan catatan "perbedaan kecil belum tentu bermakna".
- [ ] **Step 6: Penutup standar** + tsc + suite + build.
- [ ] **Step 7: Commit** `feat(blast): bobot template untuk uji A/B (migrasi 0033, bagian 2)`.

---

## Penutup standar (dijalankan di akhir setiap tugas)

- [ ] Daftarkan rute baru di `backend/src/http/openapi/operations.ts` dan skema di `schemas.ts` bila perlu; jalankan `cd backend && npm run openapi`; pastikan `docs.test.ts`/tes cakupan OpenAPI hijau.
- [ ] Perbarui `docs/02_BACKEND/API_CONTRACT.md` dan tabel rute di `backend/public/docs.html`.
- [ ] Tambah entri `CHANGELOG.md`; catat di `BACKEND_PROGRESS.md` dan `FRONTEND_PROGRESS.md` (status `REVIEW` sampai pemilik menguji).
- [ ] `cd backend && npx tsc --noEmit && npm run test:contract` hijau; `cd frontend && npm run build` berhasil.
- [ ] Cek tampilan 360 px dan mode gelap untuk UI baru (jika peramban tersedia; bila tidak, catat sebagai belum dicek, jangan dianggap lulus).

## Self-Review

- **Cakupan fitur:** 1→Task 1, 2→Task 2 (jam tenang sudah ada di ADR-069, ditulis di Keputusan 3), 3→Task 3, 4→Task 4, 5→Task 5, 6→Task 6, 7→Task 7, 8→Task 8, 9→Task 9, 10→Task 10. Fondasi bersama di Task 0.
- **Konsistensi tipe:** `composeMessage` dibuat di Task 0, diperluas Task 1 (`optoutHint`) dan Task 10 (`rnd`); Task 4 memakai versi akhirnya, karena Task 4 dikerjakan sebelum Task 10 dan hanya memakai parameter yang sudah ada. `warmup_*` dan `template_weights` memakai satu migrasi 0033 yang disunting selama belum dirilis; setelah dirilis, perubahan harus lewat migrasi baru.
- **Ketergantungan:** Task 8 membaca `blast_optouts` (Task 1); Task 9 membaca statistik Task 8 hanya di UI; urutan rilis pada tabel sudah memenuhi ini.
- **Risiko terbesar:** hook opt-out di `inbox.ts` (jalur panas pesan masuk) dan perubahan CHECK status (Task 2). Keduanya punya tes khusus dan migrasi diuji pada DB uji sebelum rilis.

## Log Pengerjaan & Handoff

| Tugas | Status | Catatan |
|---|---|---|
| 0 | REVIEW | Rilis A: tes hijau (suite 692/692); menunggu commit dan rilis pemilik |
| 1 | REVIEW | Rilis A: tes hijau (suite 692/692); menunggu commit dan rilis pemilik |
| 2 | REVIEW | Rilis A: tes hijau (suite 692/692); menunggu commit dan rilis pemilik |
| 4 | REVIEW | Rilis A: tes hijau (suite 692/692); menunggu commit dan rilis pemilik |
| 10 | REVIEW | Rilis B: tes hijau (suite 699/699); menunggu commit dan rilis pemilik |
| 3 | REVIEW | Rilis B: tes hijau (suite 699/699); menunggu commit dan rilis pemilik |
| 5 | REVIEW | Rilis B: tes hijau (suite 699/699); menunggu commit dan rilis pemilik |
| 6 | REVIEW | Rilis C: tes hijau (suite 711/711); menunggu commit dan rilis pemilik |
| 7 | REVIEW | Rilis C: tes hijau (suite 711/711); menunggu commit dan rilis pemilik |
| 8 | REVIEW | Rilis C: tes hijau (suite 711/711); menunggu commit dan rilis pemilik |
| 9 | REVIEW | Rilis C: tes hijau (suite 711/711); menunggu commit dan rilis pemilik |
