# Perintah Audit Menyeluruh WAZAP untuk Codex

Dokumen ini adalah perintah kerja untuk agent Codex. Tugasmu adalah **mengaudit** seluruh proyek WAZAP (backend, frontend, database, deploy, dokumen) dan **mencatat setiap temuan** di `docs/09_AUDIT/FINDINGS.md` agar agent AI lain dapat memperbaikinya tanpa konteks tambahan.

Bahasa seluruh keluaran: **Bahasa Indonesia**.

## 1. Aturan keras (wajib)

1. **Hanya audit, jangan memperbaiki.** Satu-satunya file yang boleh kamu ubah adalah `docs/09_AUDIT/FINDINGS.md` dan `docs/09_AUDIT/AUDIT_RUN_LOG.md`. Jangan ubah kode, migrasi, tes, atau konfigurasi.
2. **Jangan commit atau push.** Biarkan perubahan di working tree.
3. **Jangan menyentuh produksi.** Tidak ada SSH, tidak menjalankan skrip di `deploy/production/bin/` terhadap server nyata, tidak mengakses host produksi.
4. **Jangan menjalankan migrasi atau server terhadap database dev milik pengguna.** Bila perlu DB untuk tes, ikuti cara suite tes (`backend/test/`) yang memakai DB sendiri; bila tidak yakin, jangan jalankan dan catat sebagai "tidak terverifikasi".
5. **Rahasia:** jangan membaca isi `.env`, kunci, token, atau kata sandi, dan jangan menuliskannya di temuan. Bila menemukan rahasia yang tertanam di repo, tulis **lokasi dan jenisnya saja**, bukan nilainya.
6. **Jangan mengarang.** Setiap temuan wajib punya bukti (file:baris, keluaran perintah, atau langkah reproduksi). Bila tidak bisa dibuktikan, beri status kepercayaan `PLAUSIBLE`, bukan `CONFIRMED`.
7. **Jangan menandai area "aman" tanpa memeriksanya.** Area yang tidak sempat diperiksa harus tercatat di bagian "Cakupan" pada log.
8. Aturan proyek: lihat `README.md` dan `docs/08_AI_AGENTS/`. ADR ada di `DECISION_LOG.md`. Perilaku yang sudah diputuskan dalam ADR bukan temuan, kecuali implementasinya menyimpang dari ADR.

## 2. Konteks proyek

WAZAP adalah gateway WhatsApp multi-tenant: backend Fastify + PostgreSQL + Baileys 7.0.0 (`backend/`), frontend React + Vite (`frontend/`), deploy produksi di belakang Cloudflare Tunnel dengan PM2 + nginx (`deploy/production/`). Dokumen: `docs/00_PROJECT` s.d. `docs/08_AI_AGENTS`, rencana di `docs/superpowers/`.

Fakta arsitektur yang perlu diverifikasi, bukan diasumsikan:
- Isolasi tenant memakai PostgreSQL RLS (`ENABLE` + `FORCE`), fungsi `ctx_uuid('tenant_id')`, `is_platform()`. `db.tx({tenantId,userId})` vs `db.tx({platform:true})`; `platform: true` hanya boleh di `modules/engine/`, `modules/platform/`, `runtime/`, `database/` (dijaga `backend/test/lifecycle.test.ts`).
- Kontrak API: amplop `{success,data,meta}`, `snake_case`, zod `strictObject`, `requireAccess(...)`; OpenAPI dihasilkan dari `routeContracts` + `operations.ts` + `schemas.ts` (`npm run openapi` -> `docs/02_BACKEND/openapi.json`).
- Pengiriman pesan lewat antrean `message_queue` dan `messages.send/sendMedia` dengan idempotency key.
- Fitur terbaru: ADR-068 (anggota grup -> kontak, migrasi 0028), ADR-069 (Blasting, migrasi 0029, `modules/blast/` + `modules/engine/blast-dispatcher.ts`, `frontend/src/pages/BlastPage.tsx`), landing page publik (`frontend/src/pages/LandingPage.tsx`).

## 3. Cara menjalankan pemeriksaan otomatis

Jalankan dari akar repo, catat hasil (lulus/gagal dan jumlahnya) di `AUDIT_RUN_LOG.md`:

```bash
cd backend && npm run typecheck
cd backend && npm run test:contract        # suite penuh mode kontrak
cd backend && npm run openapi && git diff --stat docs/02_BACKEND/openapi.json   # harus tanpa selisih
cd frontend && npm run build
```

Bila tes gagal, tentukan apakah itu bug produk, tes yang rapuh, atau masalah lingkungan, lalu catat sebagai temuan dengan kategorinya. Bila lingkungan (mis. PostgreSQL) tidak tersedia, tulis itu di log dan lanjutkan audit statis.

## 4. Lingkup audit (kerjakan semua, urut prioritas)

### A. Keamanan dan isolasi tenant (prioritas tertinggi)
- Setiap tabel bertenant: RLS aktif dan dipaksa, kebijakan benar untuk SELECT/INSERT/UPDATE/DELETE, tidak ada jalur baca lintas tenant. Periksa semua migrasi di `backend/src/database/migrations/` (khusus 0018, 0028, 0029).
- Setiap rute HTTP: autentikasi, otorisasi per peran (OWNER/MEMBER/VIEWER, platform), validasi masukan (zod strict), IDOR (id milik tenant lain), pembatasan laju, kebocoran data di galat.
- Penyimpanan kata sandi, token sesi, API key (hash, perbandingan waktu-konstan), HMAC webhook, pengelolaan kredensial sesi Baileys, SSRF pada webhook/URL media, path traversal dan unggahan media (tipe, ukuran, nama file), injeksi SQL (query yang menyusun string), XSS di frontend (`dangerouslySetInnerHTML`, link `target="_blank"`), CORS, header keamanan dan CSP di `deploy/production/nginx/`.
- Rahasia tertanam di repo (lokasi saja), `.gitignore`, log yang membocorkan data pribadi.
- Realtime/Socket.IO: otorisasi room per tenant.

### B. Kebenaran dan ketahanan backend
- Antrean pesan, idempotensi, retry, pemulihan setelah restart, kondisi balapan, transaksi yang hilang atau terlalu lebar, deadlock, kebocoran koneksi.
- `modules/engine/` (`session-runner`, `group-sync`, `blast-dispatcher`): penanganan sesi terputus, jeda acak, batas harian, jam operasional/zona waktu, auto-pause, pemulihan idempoten.
- Blasting: perhitungan `recountCampaign`, urutan `seq`, batas (jeda >= 10 dtk, batas harian 1-1000, kampanye 1-2000), risiko spam/blokir, pengimporan nomor (normalisasi, duplikat).
- ADR-068: ekstraksi anggota grup (LID vs nomor), penghapusan anggota keluar, `phone` kosong, ekspor `/contacts`.
- Retensi data, webhook (tanda tangan, retry, backoff), penanganan error tak tertangkap, shutdown anggun.

### C. Database
- Integritas migrasi (urutan, idempoten, dapat diulang di DB kosong), indeks untuk query panas, FK/CHECK/UNIQUE yang hilang, tipe kolom, kebijakan hapus (cascade), pertumbuhan tabel tanpa retensi, `MIGRATION_LOG.md` sesuai migrasi nyata.

### D. Frontend
- Kebenaran status loading/kosong/galat, penanganan peran `VIEWER`, kebocoran state antar workspace, sesi kedaluwarsa, tema terang/gelap, tampilan 360 px, aksesibilitas (label, fokus, kontras, `aria-*`), klien API vs kontrak backend (`frontend/src/services/api.ts`, `types/index.ts`), rute dan `HomeEntry` (tamu vs login), SEO (`robots.txt`, `sitemap.xml`, meta), ukuran bundle.

### E. Deploy dan operasional
- `deploy/production/` (skrip rilis, rollback, backup, nginx, PM2): skrip yang destruktif tanpa pengaman, `set -e`/validasi variabel, izin berkas, urutan rilis (backup -> release -> verify), pemantauan dan alert, header keamanan.

### F. Dokumen dan kontrak
- Selisih antara kode dan dokumen: `API_CONTRACT.md`, `openapi.json`, `backend/public/docs.html`, `DECISION_LOG.md`, `MIGRATION_LOG.md`, `CHANGELOG.md`, `FRONTEND_PROGRESS.md`, README. Klaim "selesai/DONE" yang belum didukung bukti.

### G. Kualitas tes
- Area penting tanpa tes, tes yang selalu lulus (asersi lemah), tes bergantung urutan atau waktu, tes yang melewati (`skip`).

## 5. Cara mencatat temuan

Tulis ke `docs/09_AUDIT/FINDINGS.md` memakai **templat di file itu**. Aturan:

- ID berurutan: `AUD-001`, `AUD-002`, ... (jangan pakai ulang ID; lanjutkan nomor terakhir bila file sudah berisi temuan).
- Satu temuan = satu masalah = satu perbaikan yang dapat diverifikasi. Jangan menggabungkan masalah berbeda.
- Isi **semua** bidang templat. Bagian "Perbaikan yang disarankan" dan "Cara verifikasi" harus cukup konkret agar agent lain dapat bekerja tanpa bertanya (sebut file, fungsi, tes yang harus ditambah).
- Severity:
  - `CRITICAL`: kebocoran data lintas tenant, eksekusi kode, bypass autentikasi, kehilangan data.
  - `HIGH`: celah keamanan/otorisasi, pesan salah kirim atau terkirim ganda, korupsi data.
  - `MEDIUM`: bug fungsional, ketahanan, performa nyata, dokumen kontrak menyimpang.
  - `LOW`: perbaikan kecil, kebersihan kode, dokumen usang.
  - `INFO`: catatan/saran tanpa cacat.
- Kepercayaan: `CONFIRMED` (terbukti lewat kode/tes/reproduksi) atau `PLAUSIBLE` (masuk akal, belum terbukti).
- Status awal selalu `OPEN`. Nilai status yang sah: `OPEN`, `IN_PROGRESS`, `FIXED`, `WONTFIX`, `FALSE_POSITIVE`. Agent perbaikan mengubah status dan mengisi kolom "Catatan penyelesaian" (commit/PR dan tes yang dijalankan).
- Perbarui tabel ringkasan di bagian atas `FINDINGS.md` setiap kali menambah temuan.

## 6. Keluaran akhir

1. `docs/09_AUDIT/FINDINGS.md`: ringkasan + seluruh temuan.
2. `docs/09_AUDIT/AUDIT_RUN_LOG.md`: tanggal, versi/commit yang diaudit (`git rev-parse HEAD`), perintah yang dijalankan beserta hasilnya, **Cakupan** (area A-G: diperiksa penuh / sebagian / tidak, beserta alasannya), dan batasan lingkungan.
3. Pesan penutup singkat: jumlah temuan per severity, 5 temuan terpenting, dan area yang tidak terverifikasi.

Jangan menyatakan "tidak ada masalah" untuk area yang cakupannya sebagian atau tidak diperiksa.

## 7. Untuk agent perbaikan (setelah audit)

Kerjakan satu temuan per perubahan, mulai dari severity tertinggi. Tulis tes yang gagal dulu bila memungkinkan, perbaiki, jalankan `npm run test:contract` dan `npm run build` frontend, perbarui dokumen/CHANGELOG sesuai aturan proyek, lalu ubah status temuan menjadi `FIXED` dengan catatan penyelesaian. Commit tanpa trailer AI, jangan push kecuali diminta pemilik.
