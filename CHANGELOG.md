# Changelog

## Unreleased --- Blasting: mode CSV tanpa template (2026-12-31, ADR-070)

-   Migrasi 0036 (`blast_campaigns.own_content`, `media_id`, `fallback_body`; batas minimal satu template dicabut untuk mode ini). `POST /blast/campaigns` menerima `content {media_id?, body?}` sebagai pengganti `template_ids`: media opsional dari Pustaka Media (satu untuk semua penerima), teks cadangan untuk baris CSV tanpa `pesan`; tanpa keduanya setiap penerima wajib punya teks sendiri (422 `EMPTY_CONTENT`); bersama `template_ids` 422 `CONTENT_CONFLICT`. Template pengaturan tersimpan tidak ikut. Start, jadwal, duplikat, dan ubah pengaturan bekerja seperti biasa (template tidak bisa ditambahkan ke kampanye mode CSV); media yang dipakai kampanye belum selesai tidak dapat dihapus (409 `MEDIA_IN_USE`). Wizard: pilihan sumber "Template + penerima" atau "Dari CSV" yang melewati langkah template dan penerima. Rilis: `backup-run.sh` sebelum `release.sh`. Tes: `blast-campaigns`.

## Unreleased --- Blasting: teks berbeda per penerima dari CSV (2026-12-31, ADR-070)

-   Migrasi 0035 (`blast_recipients.message_body`, NULL = teks template). CSV boleh memuat kolom `pesan` (juga `message`, `teks`, `isi`, `caption`, `keterangan`): teks itu dikirim ke penerima barisnya, menggantikan teks template; media tetap satu untuk semua dari template kampanye (template MEDIA dari Pustaka Media), dan semua pengaturan kampanye berlaku sama. Sel kosong = pakai teks template; spintax `{a|b}` dan `{{name}}` tetap bekerja; pesan lebih dari 4096 karakter = baris tidak valid; ikut tersalin saat kampanye diduplikat. Wizard menerangkan kolom ini. Rilis: `backup-run.sh` sebelum `release.sh`. Tes: `blast-campaigns`.

## Unreleased --- Blasting lanjutan, Rilis F: temuan Minor ulasan akhir M1-M19 (2026-12-28, ADR-070)

-   Tanpa migrasi. Backend: kirim uji dikunci per workspace dan audit dicatat sebelum kirim (batas 5 per 10 menit tidak bisa ditembus serentak); statistik "berhenti" hanya dalam jendela 72 jam; filter "aktif N hari" = pernah membalas (kiriman keluar tidak dihitung); impor CSV mengenali header lokal ("Nomor WhatsApp", "No. HP", "Phone Number"), kutip tak ditutup dihitung tidak valid, baris CR saja dibaca, nomor `...0.0` dinormalkan; template teks yang bisa menghasilkan pesan kosong ditolak 422 `SPINTAX_EMPTY`; zona waktu berbentuk offset ditolak; kunci bobot UUID huruf besar dinormalkan.
-   Frontend: nama template pada bobot benar, validasi warm-up (isian tersembunyi tidak lagi memicu 400), grup gagal sebagian dan batas 50 grup, halaman Daftar Berhenti mundur otomatis, statistik menyegar saat berjalan, lencana "Terbaik" hanya bila ada pembanding, tabel per nomor pengirim, ringkasan wizard memuat filter/warm-up/bobot, label dan dialog yang lebih aksesibel (Escape menutup modal).
-   Dokumen: daftar audit, 409 `TEMPLATE_IN_USE` (termasuk SCHEDULED), deskripsi OpenAPI kampanye/pengaturan, satuan `reply_rate`, catatan retensi statistik. Tes: `blast-minor` (baru), `blast-campaigns`, `frontend-blast`.

## Unreleased --- Blasting lanjutan, Rilis E: batas harian dan warm-up lanjut otomatis (2026-12-28, ADR-070)

-   Tanpa migrasi. Saat semua nomor mencapai batas harian (termasuk batas warm-up) dan masih ada penerima, kampanye tetap `RUNNING` dan melanjutkan sendiri pada hari kalender berikutnya (zona waktu kampanye); tidak lagi `PAUSED/DAILY_LIMIT_REACHED` yang harus dilanjutkan manual. Tes: `blast-campaigns`, `blast-warmup`.

## Unreleased --- Blasting lanjutan, Rilis D: perbaikan hasil ulasan akhir (2026-12-28, ADR-070)

-   Migrasi 0034: tabel `blast_sender_days` (pemakaian blasting per nomor pengirim per hari, RLS) sebagai dasar batas warm-up; terisi dari riwayat yang ada.
-   Perbaikan: (I1) "STOP" dari chat LID tanpa nomor tetap tercatat bila nomor chat sudah dikenal; (I2) pesan kampanye yang sudah diantre dibatalkan dan penerimanya dilewati saat nomor masuk daftar berhenti; (I3) variabel `{{name}}` boleh berada di dalam pilihan variasi; (I4) kampanye yang penerimanya habis tepat di batas harian tetap selesai (COMPLETED) alih-alih macet PAUSED; (I5) riwayat warm-up tidak hilang saat kampanye dihapus atau penerima dikirim ulang; (I6) `PATCH` yang hanya mengubah template menyaring bobot lama, tidak 422; (I7) template berbobot 0 tidak dipakai saat template lain dinonaktifkan (kampanye dijeda `NO_ACTIVE_TEMPLATE`); (I8) netralisasi rumus CSV juga setelah `;`, tab, dan baris baru di dalam sel.
-   Tes: `blast-review` (baru), `inbox`, `blast-warmup`, `blast-schema`.

## Unreleased --- Blasting lanjutan, Rilis C: penerima berfilter, warm-up, statistik balasan, bobot template (2026-12-28, ADR-070)

-   Migrasi 0033: kolom `warmup_enabled/warmup_start_per_day/warmup_step_per_day` (pengaturan dan kampanye), `blast_campaigns.template_weights jsonb`, indeks riwayat kiriman per nomor pengirim.
-   Backend: `recipients.filter` dan `recipients.group_ids` (anggota grup pilihan) pada pembuatan kampanye; warm-up di dispatcher (batas naik per hari kalender zona kampanye, hitungan lintas kampanye); `GET /blast/campaigns/:id/stats`; `template_weights` dan `pickWeighted` di dispatcher; salin ke duplikat.
-   Frontend: filter asal/keaktifan dan daftar grup di langkah penerima, saklar warm-up di Pengaturan dan wizard, pembagian bobot template, kartu "Statistik balasan" di rincian kampanye dengan penanda template terbaik (min. 30 terkirim). Tes: `blast-warmup`, `blast-stats`, `blast-campaigns`, `blast-schema`, `frontend-blast`.

## Unreleased --- Blasting lanjutan, Rilis B: variasi pesan, ekspor dan impor CSV (2026-12-28, ADR-070)

-   Tanpa migrasi. Backend: variasi pesan `{halo|hai}` (dipilih acak per penerima; `{{name}}` tidak terganggu; batas 20 grup dan 10 pilihan; `POST /blast/templates/preview`), ekspor hasil kampanye `GET /blast/campaigns/:id/export` (CSV ber-BOM, rumus dinetralkan, filter status), impor penerima `recipients.csv` (header, pemisah, kutipan dikenali; digabung dengan kontak dan input manual).
-   Frontend: bantuan variasi dan tombol "Lihat contoh" di editor template, tombol "Ekspor CSV" di rincian kampanye (unduh bertoken lewat fetch), pilihan berkas CSV di langkah penerima wizard. Tes: `blast`, `blast-campaigns`, `frontend-blast`.

## Unreleased --- Blasting lanjutan, Rilis A: daftar berhenti, jadwal kirim, kirim uji (2026-12-28, ADR-070)

-   Migrasi 0031: tabel `blast_optouts`, kolom `optout_keywords`/`optout_hint` (pengaturan) dan `optout_hint` (kampanye). Migrasi 0032: status `SCHEDULED` dan `scheduled_at`.
-   Backend: daftar berhenti (`GET/POST /blast/optouts`, `DELETE /blast/optouts/:id`); nomor masuk otomatis saat pesan masuk 1:1 berisi kata kunci persis (hook di `engine/inbox.ts`; chat tanpa nomor/LID dan grup diabaikan), disaring saat kampanye dibuat (`import.opted_out`), dilewati dispatcher (`SKIPPED`/`OPTED_OUT`), dan tidak ikut kirim ulang selama masih berhenti. Catatan akhir pesan opsional (`optout_hint`). Jadwal (`POST /blast/campaigns/:id/schedule|unschedule`; dispatcher menaikkan SCHEDULED yang jatuh tempo, termasuk yang terlewat saat server mati). Kirim uji (`POST /blast/templates/:id/test-send`, 5 per 10 menit). `composeMessage` menjadi satu-satunya penyusun isi pesan.
-   Frontend: tab "Daftar Berhenti", isian kata kunci dan catatan di Pengaturan dan wizard, penghitung "dilewati (berhenti)", status Terjadwal dengan modal Jadwalkan/Batalkan Jadwal/Mulai Sekarang, tombol Kirim uji di kartu template, label audit baru. Tes: `blast-optout`, `blast-schedule`, `blast-testsend`, `inbox`, `frontend-blast`.

## Unreleased --- Blasting: kirim ulang yang gagal dan duplikat kampanye (2026-12-28)

-   Backend: `POST /blast/campaigns/:id/retry-failed` (FAILED/SKIPPED kembali PENDING pada COMPLETED/PAUSED/CANCELLED; SENT dan QUEUED tidak disentuh; nomor non-WhatsApp dan hasil tidak pasti dikecualikan kecuali `include_uncertain`; kampanye menjadi PAUSED) dan `POST /blast/campaigns/:id/duplicate` (DRAFT baru, pengaturan dan penerima sama; sesi/template terhapus dibuang). Migrasi 0030: `blast_recipients.attempt`; kunci idempotensi dispatcher memuat `:a<attempt>` agar job baru dibuat. Aksi audit `blast.campaign_retried` dan `blast.campaign_duplicated`.
-   Frontend: tombol "Kirim Ulang Gagal" (konfirmasi; konfirmasi risiko duplikat terpisah untuk hasil tidak pasti) dan "Duplikat" (peringatan risiko spam) pada kartu kampanye, label audit baru. Tes: `blast-campaigns.test.ts`, `frontend-blast.test.ts`.

## Unreleased --- Blasting: ubah dan hapus kampanye (2026-12-24)

-   Backend: `PATCH /blast/campaigns/:id` (nama dan pengaturan saat DRAFT/PAUSED; validasi sama dengan pembuatan; sesi/template tenant lain ditolak) dan `DELETE /blast/campaigns/:id` (selain RUNNING; penerima ikut terhapus dan job antrean PENDING dibatalkan agar tidak terkirim). Aksi audit `blast.campaign_updated` dan `blast.campaign_deleted`. Tes: `blast-campaigns.test.ts`.
-   Frontend: tombol Edit dan Hapus pada kampanye, wizard 4 langkah (mode ubah memakai ringkasan tanpa langkah penerima), label audit baru.

## Unreleased --- Filter asal kontak (2026-12-21)

-   Backend: `GET /contacts` menerima `source=chat|group` (chat = chat+both, group = group+both); key query lain tetap ditolak. Tes di `groups.test.ts`. Frontend (lencana asal, filter, kontak tanpa nomor) dikerjakan Antigravity: `docs/superpowers/plans/2026-12-21-contacts-source-frontend-handoff.md`.

## Unreleased --- Perbaikan hasil audit Codex (2026-12-20)

-   AUD-001: membatalkan kampanye Blasting kini ikut membatalkan job antrean yang masih PENDING (penerima SKIPPED); job yang sudah diklaim engine mengikuti hasil antrean.
-   AUD-002: seluruh skema query/path request memakai `strictObject`; key asing kini ditolak 400 `VALIDATION_ERROR` (sebelumnya dibuang diam-diam).
-   AUD-003: dokumen aktif tidak lagi menyebut peran workspace ADMIN (dihapus ADR-053).
-   AUD-004: halaman besar dimuat lazy; chunk awal frontend 1.155 kB -> 482 kB.

## Unreleased --- Landing page publik (2026-12-20)

-   Frontend: `/` menampilkan landing page untuk tamu (fitur, contoh API, tautan `/docs`, bagian Konsultasi & Sawer dengan nomor milik pemilik, pemilih tema Otomatis/Terang/Gelap); pengguna yang sudah masuk tetap langsung ke dashboard. Rute duplikat `/landing` dihapus. `robots.txt` dan `sitemap.xml` memuat `/`.
-   Tes: `frontend-landing.test.ts`.

## Unreleased --- Asal kontak di halaman Kontak (2026-12-20)

-   Frontend (lanjutan ADR-068): `ContactItem` memuat `source`/`lid`/`phone: string | null`; `api.getContacts` mendukung filter `source`; `ContactsPage` menampilkan lencana asal (`Chat`, `Grup`, `Chat & Grup`), filter API tersinkronisasi URL `?source=`, pesan `"Nomor disembunyikan WhatsApp"` + avatar fallback & tombol kirim nonaktif untuk `phone = null`, serta teks bantu saat filter Grup kosong. `BlastPage` memperjelas kontak tanpa nomor tidak dapat dipilih.
-   Tes: `frontend-contacts-source.test.ts` (4) + seluruh suite `frontend-*.test.ts` & `docs.test.ts`; `frontend` build bersih.

## Unreleased --- Blasting pesan dan media: frontend & finalisasi (2026-12-20)

-   Frontend (ADR-069, Fase 5–6): halaman `/blast` (3 tab: Kampanye, Template Pesan, Pengaturan Blasting), wizard kampanye 3 langkah (kontak tersimpan berpaginasi + nomor manual, template acak teks/media, multi-sesi, jeda acak min 10 dtk, jam operasional & zona waktu IANA kustom, estimasi durasi & peringatan risiko Baileys), drawer penerima berfilter, indikator "Di luar jam operasional", pembatasan `VIEWER`, dan 8 label aksi audit `blast.*`.
-   `/docs` publik (`#blasting`) terverifikasi lengkap; perbaikan hasil audit frontend F1–F4 selesai.
-   Tes: `frontend-blast.test.ts` (4) + seluruh suite `frontend-*.test.ts` (98/98 lulus); `backend` typecheck & `frontend` build bersih.

## Unreleased --- Blasting pesan dan media: backend (2026-12-20)

-   Backend (ADR-069, migrasi 0029): template pesan (teks/media dengan `{{name}}`/`{{phone}}`), pengaturan blasting tersimpan, kampanye multi-nomor dengan penerima dari kontak tersimpan dan/atau nomor tempel, jeda acak minimal 10 dtk per nomor, rotasi nomor, template acak, batas harian per nomor, jam operasional (zona waktu), jeda otomatis, `start`/`pause`/`cancel`. Endpoint `/api/v1/blast/*`; `DELETE /media/:id` 409 `MEDIA_IN_USE` bila dipakai template.
-   Dispatcher ikut peran engine (`BLAST_POLL_MS`, bawaan 2000). Frontend (Fase 5) dikerjakan terpisah; belum dirilis.
-   Tes: `blast.test.ts`, `blast-campaigns.test.ts`, `blast-schema.test.ts`.
-   `/docs` publik memuat bagian Blasting (endpoint, risiko, jam operasional, jeda otomatis, kode galat); `docs.test.ts` menjaganya. Suite mode kontrak 658 lulus.

## Unreleased --- Anggota grup sebagai kontak (2026-12-20)

-   Backend (ADR-068, migrasi 0028): anggota grup yang diaktifkan diambil saat sinkron grup dan digabung ke `GET /contacts` dengan `source` (`chat`/`group`/`both`); anggota tanpa nomor tampil dengan `phone` null dan `lid`. Ekspor `contacts` ikut (kolom `source`, `lid` di ujung). Menonaktifkan grup menghapus anggotanya; mengaktifkan meminta sinkron.
-   Tes: `groups.test.ts` (ekstraksi anggota, alur aktif/nonaktif/keluar, isolasi tenant). Frontend tidak diubah.

## Unreleased --- Pemberitahuan versi baru di dashboard (2026-12-07)

-   Tab yang masih menjalankan versi lama menampilkan "Versi baru dashboard tersedia" dengan tombol Muat ulang; tidak memuat ulang sendiri.
-   Tes: `frontend-update-notice.test.ts`; dicek di Chrome pada hasil build (desktop dan ponsel).

## Unreleased --- Chat grup tahap 3: media, ekspor, dokumentasi (2026-12-07)

-   `POST /messages/send-media` menerima `group_id`; dashboard dapat mengirim lampiran ke chat grup.
-   Ekspor memuat grup (kolom baru di ujung: jenis chat, nama grup, pengirim).
-   `/docs` memuat bagian Grup dan event `message.group_incoming` (sebelumnya belum tercantum).
-   Tes: suite mode kontrak 626 lulus, build frontend lulus. Dirilis 2026-12-07; di produksi lampiran dari dashboard terkirim ke grup (setelah tab dimuat ulang).

## Unreleased --- Chat grup tahap 2: kirim teks (2026-12-07)

-   Backend (ADR-067, migrasi 0027): `POST /messages/send` menerima `group_id`; grup mati/ditinggalkan menggagalkan pesan antre; pemeriksaan anggota dan hanya-admin sebelum kirim; pesan grup berhenti di `SENT`.
-   Dashboard: membalas chat grup dengan teks; log antrean menampilkan nama grup.
-   Tes: `groups-send.test.ts`; suite mode kontrak 623 lulus, build frontend lulus. Dirilis 2026-12-07; di produksi balasan dari dashboard sampai ke grup.

## Unreleased --- Chat grup tahap 1 (baca) dan pesan dari ponsel (2026-12-07)

-   Backend (ADR-067, migrasi 0026): daftar grup per sesi, aktifkan per grup (OWNER), pesan grup tersimpan dengan pengirim, event `message.group_incoming`; pesan yang diketik di ponsel tampil sebagai pesan keluar (1:1 dan grup aktif) tanpa webhook.
-   Frontend: panel Grup WhatsApp di kartu sesi (ambil daftar, aktifkan dengan konfirmasi; OWNER), penanda grup dan nama pengirim di Pesan & Obrolan (composer grup diganti keterangan), event dan label audit baru, teks `/privacy` diperbarui. Rilis bersama backend.
-   Tes: `groups.test.ts`, `frontend-groups.test.ts`; suite mode kontrak 612 lulus, build frontend lulus, tampilan diperiksa di peramban (desktop dan ponsel) dengan data contoh. Dirilis 2026-12-07; di produksi pesan grup masuk sudah muncul.
-   Tes: pembersihan schema sementara mengulang bila kena deadlock.

## Unreleased --- Salinan harian pustaka media (2026-12-07)

-   Ops (ADR-066): `backup-media.sh` dipanggil `backup-run.sh` bila `MEDIA_BACKUP_DIR` diisi; menyalin media ke disk sistem, menyimpan berkas terhapus paling lama 14 hari. Pemasangan dan pemulihan: RUNBOOK P28. Dipasang di server 2026-12-07.
-   Frontend: `/privacy` menyebut cadangan berkas media; label "Kewenangan Admin" di Pengaturan diganti "Hanya Lihat".

## Unreleased --- Dokumen disesuaikan dengan keadaan sekarang (2026-12-07)

-   README (cara menjalankan), PRODUCT_REQUIREMENTS dan PAGE_SPECIFICATION (peran OWNER/MEMBER/VIEWER, halaman media dan konsol platform), SOCKET_EVENTS, INTEGRATION_PROGRESS, dan PRODUCTION_READINESS. Tanpa perubahan kode.
-   Dicatat sebagai risiko terbuka: berkas pustaka media tidak ikut cadangan harian.

## Unreleased --- Kelola akun pemilik dari konsol platform (2026-12-04)

-   Backend (ADR-065, tanpa migrasi): nonaktifkan/aktifkan akun OWNER dan terbitkan kode pemulihan, dengan TOTP segar, alasan, audit, dan notifikasi Telegram. Detail workspace memuat status akun. RUNBOOK P27.
-   Frontend: daftar akun pemilik dan tiga tindakan di detail workspace. Perbaikan dari tinjauan: TOTP salah (401 `INVALID_OTP`) tidak lagi mengeluarkan operator (berlaku untuk semua tindakan ber-TOTP), sesi berakhir mengarah ke login, modal kode pemulihan dapat digulir.

## Unreleased --- Label draf halaman privasi (2026-12-04)

-   Pemilik layanan menyetujui isi `/privacy`; label draf sudah dihapus dan tesnya bagian dari `npm test`. Perubahan angka retensi di backend harus diikuti perubahan halaman ini.

## Unreleased --- Tampilan ponsel (2026-12-04)

-   Chats menampilkan daftar atau percakapan dengan tombol kembali; Kontak dan Log Audit memakai kartu; tab Tim dapat digeser; lencana terbaca di mode gelap. Tesnya kini bagian dari `npm test`.
-   Bilah atas Chats melipat, email panjang di Profil tidak melebarkan halaman, kartu Log Audit menampilkan rincian perubahan yang sama dengan tabel.

## Unreleased --- Kontak privasi aktif; prompt tampilan ponsel (2026-12-04)

-   `/privacy` memuat kontak penanggung jawab dan penjelasan Telegram; tesnya kini bagian dari `npm test`.
-   Prompt frontend dan tes penerimaan (`npm run test:accept:mobile`) untuk tampilan ponsel: Chats, Kontak, Log Audit, tab Tim, lencana mode gelap.

## Unreleased --- HSTS setahun, tes berurutan, kontak privasi (2026-12-04)

-   Nginx mode tunnel: HSTS bawaan `max-age=31536000` (sebelumnya 300), tanpa `includeSubDomains`/`preload`. Mode `https` tetap mulai dari 300. Pasang dengan `sudo deploy/production/bin/install-nginx.sh tunnel`.
-   Tes: berkas tes dijalankan berurutan untuk menghilangkan gagal acak pada database bersama.
-   Prompt frontend dan tes penerimaan (`npm run test:accept:privacy`) untuk nama penanggung jawab, email kontak, dan penjelasan Telegram di `/privacy`.

## Unreleased --- Perbaikan Content-Type `/site.webmanifest` (2026-12-04)

-   Nginx (templat tunnel dan TLS): `/site.webmanifest` kini `application/manifest+json` (sebelumnya `application/octet-stream`), dengan header keamanan yang sama seperti halaman dashboard. Diuji di `test-tunnel-vhost.sh`.
-   Pemasangan di server: `sudo deploy/production/bin/install-nginx.sh tunnel` (`release.sh` tidak memasang templat Nginx).

## Unreleased --- Frontend: kirim media dari dashboard dan kelengkapan web (2026-12-04)

-   Baru: lampiran gambar/berkas di Chats dan tombol **Kirim** di Pustaka Media; halaman 404 dan `/privacy` (draf, penanggung jawab dan email kontak masih placeholder); judul dan deskripsi tiap halaman, Open Graph, ikon dan manifest, `robots.txt`, `sitemap.xml`; logo diperkecil. Analytics sengaja tidak dipasang.
-   Perbaikan sebelum rilis: lampiran direset saat berpindah percakapan (mencegah salah penerima), nomor berawalan `+`/`00`, galat idempotensi.
-   Perbaikan build: pola `.gitignore` `media/` ikut mengabaikan `frontend/src/components/media/` (build di server akan gagal); diberi pengecualian dan dijaga `repo-ignored-sources.test.ts`.
-   Tes `frontend-sendmedia` dan `frontend-webpolish` kini aktif permanen di `backend/test/`. Belum diuji manual di browser terhadap produksi.

## Unreleased --- Review frontend kirim media dan kelengkapan web (2026-12-04)

-   Hasil: tes penerimaan lulus (5/5, 6/6) dan build hijau, tetapi review kode menemukan lampiran **tidak direset saat berpindah percakapan** (berkas dapat terkirim ke penerima yang salah), nomor berawalan `+` diberi kode negara kedua kali, `IDEMPOTENCY_CONFLICT` tidak dijelaskan, tipe `priority` salah, dan halaman privasi belum menyebut Telegram, IP, serta nama kontak. Prompt perbaikan `FRONTEND_SENDMEDIA_FIXES_PROMPT.md`; 2 tes ditambahkan (gagal pada kode sekarang, lulus pada salinan yang diperbaiki). **Frontend belum boleh dirilis** sebelum butir 1 diperbaiki.

## Unreleased --- Prompt frontend: kirim media dan kelengkapan web (2026-12-04)

-   Baru: `FRONTEND_SENDMEDIA_AGENT_PROMPT.md` (dashboard belum punya tempat mengirim gambar/berkas) dan `FRONTEND_WEBPOLISH_AGENT_PROMPT.md` (pemeriksaan 12 item: 404, judul/deskripsi, Open Graph, ikon, robots.txt, sitemap.xml, loading, privasi; alt text sudah lengkap; analytics ditahan menunggu keputusan karena token di fragmen URL dan data pribadi).
-   Tes penerimaan di `backend/test/pending/` (di luar `npm test`): `frontend-sendmedia` (4 dari 5 gagal pada frontend sekarang) dan `frontend-webpolish` (6 dari 6 gagal); keduanya lulus penuh pada fixture yang memenuhi syarat.

## Unreleased --- Ops: media-setup.sh membuat folder yang belum ada (2026-12-02)

-   Perubahan: `media-setup.sh` kini membuat `MEDIA_DIR` beserta folder induk yang belum ada (mis. `/srv/data/wazap`, `/srv/data/wazap/media`) 0700 dari yang paling atas. Bila mount milik root, memakai `sudo` satu kali per folder dengan kepemilikan ke pengguna aplikasi (pola sama dengan `backup-setup.sh`); `MEDIA_NO_SUDO=1` mematikannya dan mencetak perintah manual. `DRY_RUN` menyebutkan folder yang akan dibuat tanpa membuatnya. Tes: 7 (2 baru); 2 mutasi terdeteksi.

## Unreleased --- Ops: titik mount drive data `/srv/data` (2026-12-02)

-   Keputusan (ADR-064): titik mount `/srv/backup-data` diganti `/srv/data`, satu folder per aplikasi (`wazap`, `distriva`, `bimbel-reng-kraksaan`); WAZAP: `/srv/data/wazap/{media,backups}`. Contoh di `.env.example`, `env.ts`, `media-setup.sh`, README, DEPLOYMENT_GUIDE, dan RUNBOOK diubah.
-   Baru: `deploy/production/bin/data-mount-migrate.sh` (DRY_RUN) mengubah jalur di `api.env`, `worker.env`, `backup.env`, `monitor.env` setelah drive di-mount ulang; RUNBOOK P26 memuat urutan dan pembatalan. Terbukti: 5 tes perilaku (`data-mount-migrate.test.ts`) dan 4 mutasi terdeteksi. Penggantian nama mount (umount/fstab) tetap manual.

## Unreleased --- Frontend: riwayat webhook diterima (2026-12-02)

-   Frontend riwayat pengiriman webhook, detail percobaan, kirim ulang, dan tautan `/docs` selesai (commit `241e40e`). Tes penerimaan `frontend-webhooks.test.ts` 6/6 lulus, build frontend hijau, dan tes dipindah dari `test/pending/` ke `test/` (aktif permanen). Suite penuh mode kontrak: 536 tes, 536 lulus, 0 dilewati.

## Unreleased --- Backend: prompt frontend riwayat webhook dan perbaikan OpenAPI (2026-12-02)

-   Perbaikan dokumentasi kontrak: `GET /webhooks/:id/deliveries/:deliveryId` sudah mengembalikan `attempt_history` tetapi OpenAPI tidak mendokumentasikannya; kini skema `WebhookDeliveryDetail` (OpenAPI diregenerasi).
-   Baru: `docs/08_AI_AGENTS/FRONTEND_WEBHOOKS_AGENT_PROMPT.md` (riwayat pengiriman, detail percobaan, kirim ulang, endpoint nonaktif otomatis, tautan `/docs`) dan tes penerimaan `backend/test/pending/frontend-webhooks.test.ts` (`npm run test:accept:webhooks`). Tes sengaja di luar glob `npm test` karena frontend belum mengerjakannya (CI menggagalkan tes gagal/dilewati); dipindah ke `test/` setelah lulus. Terbukti: 5 dari 6 gagal pada frontend sekarang, 6/6 lulus pada fixture yang memenuhi syarat.

## Unreleased --- Backend: dokumentasi pemakaian di web (2026-12-02)

-   Baru: `GET /docs` (publik) menyajikan dokumentasi pemakaian WAZAP: mulai cepat, API key dan scope, sesi, kirim teks/massal/media (pustaka media dan URL), status pesan, webhook (event, header, retry, urutan tidak dijamin), verifikasi tanda tangan (Node, PHP, Python), riwayat dan kirim ulang pengiriman webhook, kode galat, batas, dan praktik baik. HTML statis tanpa skrip (ADR-063). Nginx meneruskan `/docs` di host API dan dashboard.
-   Catatan: dashboard baru menyediakan tombol Test Ping untuk webhook; riwayat pengiriman dan kirim ulang sudah tersedia di API tetapi belum ada tampilannya di dashboard.

## Unreleased --- CI dan tes: pemeriksaan kesiapan CI (2026-12-02)

-   Perbaikan (CI **tidak akan berjalan sama sekali**): `.github/workflows/ci.yml` tidak valid YAML sejak 21 November (nama langkah "Vhost tunnel Cloudflare: perilaku ..." berisi `: ` tanpa tanda kutip; GitHub menolak seluruh workflow). Kini diberi tanda kutip dan divalidasi dengan parser YAML (5 job terbaca). SHA action yang dipatok (`actions/checkout`, `actions/setup-node`) diverifikasi ada di GitHub.
-   Perbaikan: pelanggaran kontrak OpenAPI yang hanya terlihat di mode kontrak CI: `GET /media/:id/content` mendokumentasikan `Content-Type: application/octet-stream` padahal mengembalikan jenis hasil pemeriksaan isi (mis. `image/png`). Kini satu daftar `MEDIA_MIMETYPES` dipakai kode dan dokumentasi, dan tes menjaga kesamaannya.
-   Perbaikan: dua tes tidak hermetik (`team.test.ts`, `registration-approval.test.ts`) memakai layanan sesi global sehingga lulus di mesin pengembangan (schema `gateway` sisa pemakaian lama ada) tetapi gagal 500 di database CI yang kosong. Layanan kini disuntikkan, dan `test/helpers.ts` mengarahkan schema global ke nama yang tidak ada agar kesalahan serupa gagal juga di mesin pengembangan.
-   Perbaikan: job kebersihan repo akan gagal karena fixture tes (`JWT_SECRET=` palsu) cocok pola pemindai rahasia; fixture diganti nilai yang jelas bukan rahasia.
-   Perubahan: tes penerimaan frontend (peran, konsol platform, API key, persetujuan pendaftaran, pustaka media) kini **aktif permanen** (penjaga `skip` dihapus): CI menganggap tes yang dilewati sebagai gagal, dan frontend sudah memenuhinya; regresi frontend kini menggagalkan CI. Uji langsung ke WhatsApp (opt-in) dipindah ke `test/live/` (tidak ikut `npm test`) dengan skrip `npm run test:live`.
-   Baru: langkah CI "Alat untuk tes perilaku skrip" memastikan `initdb`, `gpg`, `mountpoint`, dan `/dev/shm` ada (tes perilaku skrip operasi dilewati, dan CI gagal, bila alatnya tidak ada); `MIN_TESTS` dinaikkan dari 300 menjadi 500.
-   Bukti: runner CI asli (`scripts/ci-test.sh`, mode kontrak, `MIN_TESTS=500`) dijalankan lokal pada klaster PostgreSQL 18 kosong dengan role non-superuser seperti service CI: 528 tes, 528 lulus, 0 gagal, 0 dilewati. Pagar migrasi, typecheck, build, sintaks skrip, dan pemeriksaan kebersihan repo lulus. **Belum terbukti:** jalannya di GitHub Actions sungguhan (penagihan GitHub dan job `nginx -t` dengan `apt` hanya dapat diuji di sana).

## Unreleased --- Backend: Baileys 7.0.0 stabil (2026-12-02)

-   Dependensi: Baileys dinaikkan dari `7.0.0-rc14` ke rilis stabil `7.0.0` (dipatok exact; lockfile hanya berubah pada entri Baileys). Diff kode kedua versi: 4 berkas, dependensi identik, tidak ada ekspor yang hilang; perubahannya (versi WhatsApp Web tertanam, host unduhan media masuk, pemetaan platform Windows) tidak menyentuh jalur yang dipakai adaptor kita. Uji langsung ke WhatsApp tanpa akun: QR diterima. ADR-062, RUNBOOK P25 (prosedur upgrade dan pembatalan).
-   Perlu verifikasi manual setelah rilis (tidak dapat diotomatiskan): kirim dan terima pesan nyata, sesi stabil sekitar satu jam.

## Unreleased --- Ops: salinan cadangan ke flashdisk terenkripsi (2026-12-02)

-   Baru: `deploy/production/bin/backup-flashdisk.sh`: salinan cadangan database terbaru dan folder media ke flashdisk, terenkripsi gpg AES256, **diverifikasi dengan dekripsi ulang** sebelum dianggap selesai, set ditulis atomik, retensi hanya set milik skrip (`KEEP_SETS`), flashdisk wajib titik mount aktif dan perangkat berbeda dari `/`, folder cadangan, dan folder media. Frasa sandi hanya dari berkas 0600 atau input tersembunyi.
-   Baru: alarm pemantau **A28** (opt-in lewat `MON_FLASHDISK_MAX_AGE_D`): peringatan harian bila salinan flashdisk belum pernah dibuat atau terlalu lama.
-   Catatan: kunci master `CREDENTIAL_ENCRYPTION_KEYS` tidak ikut tersalin (sengaja). ADR-061, RUNBOOK P24.

## Unreleased --- Backend: notifikasi Telegram untuk pemilik platform (2026-12-02)

-   Baru: pesan Telegram saat pendaftaran workspace baru menunggu persetujuan (ADR-058) dan untuk peristiwa keamanan konsol platform (ADR-060): login (TOTP atau kode pemulihan), kode TOTP salah, akun admin terkunci, dan perubahan penting (setujui/tolak, tangguhkan/aktifkan, kuota). Surel admin tersamar, IP disaring ketat, tidak pernah memuat kode, token, kata sandi, atau alasan internal; pembatas per jam per kategori; tidak pernah menunda atau menggagalkan pendaftaran, login, atau perubahan.
-   Konfigurasi: env `PLATFORM_TELEGRAM_BOT_TOKEN`, `PLATFORM_TELEGRAM_CHAT_ID` (harus bersamaan; kosong = nonaktif), `PLATFORM_NOTIFY_MAX_PER_HOUR`, `PLATFORM_NOTIFY_SECURITY`. Skrip `platform-notify-setup.sh` mengaktifkan tanpa menempel rahasia ke chat. RUNBOOK P22.
-   Tidak diberitahukan (batas diketahui): kata sandi salah pada langkah 1 dan aksi CLI admin di server (tercatat di audit platform).

## Unreleased --- Backend: pustaka media dan kuota penyimpanan (2026-12-02)

-   Baru (ADR-059, migrasi `0025`): unggah berkas ke pustaka media workspace, kirim lewat `media_id`. `POST /media?filename=` (berkas mentah), `GET /media` (+ `meta.used_bytes`, `limit_bytes`, `max_upload_bytes`), `GET /media/:id`, `GET /media/:id/content` (unduh terautentikasi, tanpa URL publik), `DELETE /media/:id`. Jenis berkas ditentukan dari ISI (daftar putih sempit; HTML, SVG, skrip, program, zip polos ditolak 415). Berkas di folder khusus (`MEDIA_STORAGE_DIR`, produksi `/srv/backup-data/wazap/media`), maksimal 2 MB (`MEDIA_UPLOAD_MAX_BYTES`), disimpan sampai dihapus pengguna; sha256 diverifikasi saat diunduh dan dikirim.
-   Baru: kuota penyimpanan `max_storage_mb` (bawaan 100 MB per workspace; diatur pemilik platform; batas mutlak `LIMIT_CEIL_STORAGE_MB`); diperiksa dalam kunci serialisasi sehingga unggahan serentak tidak melampauinya. Konsol platform hanya melihat agregat byte.
-   Perubahan kontrak: `POST /messages/send-media` menerima `media_id` XOR `url`; `DELETE /media/:id` ditolak 409 `MEDIA_IN_USE` selama ada pesan PENDING/PROCESSING yang merujuknya; riwayat pesan `media.url` kini bisa `null` dan memuat `media_id`; `GET /tenant/settings` memuat `limits.max_storage_mb` dan `used.storage_bytes/storage_mb`.
-   Baru: penyapu retensi menghapus berkas yatim (tanpa baris, lewat masa tenggang 1 jam); `deploy/production/bin/media-setup.sh` menyiapkan folder dan env secara atomik. RUNBOOK P23.
-   Batas: media tidak ikut cadangan database (dicakup `backup-flashdisk.sh`); satu drive fisik dengan cadangan; tanpa pemindaian malware; media masuk dari kontak tidak disimpan.

## Unreleased --- Backend: perbaikan QR tidak muncul dan diagnosa sesi (2026-12-02)

-   Perbaikan (ADR-057): sesi baru tidak pernah menampilkan QR karena WhatsApp menolak versi klien tertanam Baileys rc14 dengan kode 405. Versi WhatsApp Web kini diambil dinamis (cache `WA_WEB_VERSION_TTL_MINUTES`, cadangan berlapis: versi sukses terakhir lalu versi pustaka); env `WA_WEB_VERSION` (`auto`, `builtin`, atau `x.y.z`). Terbukti dengan uji langsung ke WhatsApp tanpa akun (`WA_LIVE_PROBE=1`).
-   Baru: `deploy/ops/diagnose-session.sh` (hanya membaca): memeriksa PM2, kesehatan, engine, status tiap sesi dengan label dan penjelasan (`[QR-TIMEOUT]`, `[PENEMPATAN]`, `[VERSI-WA]`, `[DB]`, dan lainnya), riwayat transisi, jaringan IPv4/IPv6, catatan OOM, dan log worker dengan waktu kejadian. RUNBOOK P21.

## Unreleased --- Backend: persetujuan pendaftaran workspace oleh pemilik platform (2026-11-22)

-   Baru (ADR-056, migrasi `0024`): env `REGISTRATION_APPROVAL=open|required` (bawaan `open`; produksi `required`). Mode `required`: `POST /auth/register` menjawab **202** tanpa token dan tanpa cookie, workspace berstatus `PENDING`; `login` menjawab `403 REGISTRATION_PENDING` atau `REGISTRATION_REJECTED` setelah kata sandi benar. Konsol platform: `POST /platform/workspaces/:id/approve|reject` (TOTP segar, audit), filter `status=PENDING|REJECTED`, `decided_at`.
-   Batas: pendaftar yang ditolak tidak dapat mendaftar ulang dengan email yang sama; pendaftaran PENDING tidak kedaluwarsa otomatis. RUNBOOK P20.

## Unreleased --- Backend: API key yang dicabut disembunyikan lalu dihapus permanen (2026-11-22)

-   Perubahan (ADR-055, migrasi `0023`): `GET /api-keys` menyembunyikan kunci yang dicabut (`?include_revoked=true` menampilkannya); barisnya dihapus permanen setelah `RETENTION_API_KEY_DAYS` (bawaan 1 hari), tanpa pemulihan. Pembuatan dan pencabutan kunci kini diaudit (`api_key.created`, `api_key.revoked`); sebelumnya hanya `api_key.updated`. Setelah dihapus permanen, `DELETE` untuk kunci itu menjawab 404.

## Unreleased --- Deploy: release-web.sh dan pelajaran pemasangan pertama (2026-11-22)

-   Baru: `release-web.sh` untuk rilis yang hanya mengubah frontend (publikasi atomik, aset lama dipertahankan, tanpa restart API/worker). Perbaikan `release.sh`: lokasi cadangan dibaca dari `backup.env`, paket dev dipasang saat build walau `NODE_ENV=production` di shell. README produksi memuat aturan dari pengalaman server pertama (jangan memakai sudo untuk npm/release/make-env, siapkan folder dulu, jangan memuat `api.env` ke shell interaktif).

## Unreleased --- Backend: platform admin, peran tanpa ADMIN, topologi produksi, dan cadangan terbatas (2026-11-21)

-   Baru (ADR-054, migrasi `0021` dan `0022`): **platform admin** (pemilik platform): akun hanya lewat CLI, login dua langkah dengan TOTP RFC 6238, token terpisah dari token workspace, kode pemulihan, penguncian, audit platform; kuota per workspace diatur HANYA oleh platform (OWNER hanya-baca; `PATCH /tenant/settings` selalu 403 `QUOTA_MANAGED_BY_PLATFORM`), kuota bawaan, tangguhkan/aktifkan workspace (dapat dipulihkan, ditegakkan di semua jalur), status cadangan hanya-baca, gerbang jaringan konsol (404 di host API, batas laju ketat di host dashboard).
-   Perubahan (ADR-053, migrasi `0021`): peran `ADMIN` dihapus; peran workspace kini OWNER, MEMBER (agen), VIEWER; ADMIN lama menjadi MEMBER.
-   Baru (ADR-050 sampai 052): kit produksi `deploy/production/` untuk `wazap.bolinggo.org` dan `api-wazap.bolinggo.org` di server bersama lewat Cloudflare Tunnel (Nginx, `preflight.sh`, `db-setup.sh`, `make-env.sh`, `release.sh`, `verify.sh`, PM2); role cadangan terbatas ke schema WAZAP (bukan `pg_read_all_data` yang membaca database aplikasi lain di klaster bersama); cadangan server tidak diekspos di dashboard pelanggan; `monitor-setup.sh` memasang pemantau dan alarm Telegram.
-   Perbaikan: notifikasi Telegram kadang gagal `CONNECTION_FAILED` karena batas percobaan per alamat Node (250 ms) terlalu pendek untuk RTT ke Telegram; dinaikkan menjadi 1 sampai 5 detik dengan tes pengaman.

## Unreleased --- Konsol platform admin, kuota hanya-baca, dan peran tanpa ADMIN (2026-11-21)

-   Penyempurnaan: Penataan Sidebar & Favicon Aplikasi Browser:
    -   Konsol Platform Operator (`PlatformLayout.tsx`): Menghapus tombol "Keluar Sesi" redundan di bagian bawah sidebar samping, menyelaraskan tata letak dengan navigasi aplikasi utama di mana aksi keluar sesi terpusat secara konsisten dan aman melalui Dropdown Menu Avatar Operator di header atas.
    -   Identitas Aplikasi Browser (`frontend/index.html`): Mengganti favicon bawaan browser dengan logo resmi WAZAP (`/logo-wazap.jpeg` dan `/favicon.ico` beserta `apple-touch-icon`) untuk tampilan tab browser yang profesional dan beridentitas kuat.
-   Baru: Drawer Preview pada Konsol Platform Operator menggantikan modal pop-up tengah (`PlatformWorkspaceDetailPage.tsx`, `PlatformDefaultsPage.tsx`):
    -   Modal Ubah Kuota Workspace dikonversi menjadi **Slide-over Right Drawer Preview** lengkap dengan kartu pratinjau live komparasi alokasi kuota (`Sebelum -> Sesudah`), validasi batas minimum/maksimum per parameter, alasan perubahan, dan verifikasi TOTP operator.
    -   Modal Penangguhan Workspace (Suspend) dan Pengaktifan Kembali (Activate) dikonversi menjadi Drawer Preview sisi kanan dengan kartu notifikasi peringatan dampak operasional dan status pemulihan akses.
    -   Modal Ubah Kuota Bawaan Sistem (`PlatformDefaultsPage.tsx`) dikonversi menjadi Drawer Preview sisi kanan dengan perbandingan visual nilai bawaan saat ini vs nilai baru.
-   Baru: Penyesuaian menyeluruh Mode Terang / Gelap (Dark & Light Mode) pada Kontak WhatsApp, Profil, Pengaturan, Notifikasi & Alarm:
    -   Kontak WhatsApp (`ContactsPage.tsx`): Header, input pencarian, tombol ekspor kontak, tabel data kontak, badge inisial avatar, hover baris, dan kontrol paginasi sepenuhnya adaptif terhadap mode gelap.
    -   Profil Pengguna (`ProfilePage.tsx`): Tab Status Alokasi Kuota Workspace (4 kartu indikator kuota Sesi WA, Rate Limit, Anggota Tim, Kunci API) kini terintegrasi penuh dengan palet gelap (`dark:bg-slate-900`, `dark:bg-slate-950/40`, `dark:border-slate-800`).
    -   Pengaturan Workspace (`SettingsPage.tsx`): Header banner pengaturan, bilah navigasi tab, kartu informasi workspace, seluruh kartu alokasi kuota gateway, tab Identitas & Nama, tab Data & Privasi (kartu kebijakan retensi dan katalog ekspor data), serta form Zona Bahaya kini mengadaptasi mode terang dan gelap secara konsisten.
    -   Tab Notifikasi & Alarm (`AlertsTab.tsx`, `AlertChannelsSection.tsx`, `AlertRulesSection.tsx`, `AlertDeliveriesSection.tsx`, `AlertChannelDrawer.tsx`):
        -   Banner penonaktifan operator, daftar kanal notifikasi, dan kontrol sakelar (toggle switch) mendukung tema gelap.
        -   Aturan notifikasi & ambang batas toleransi (threshold number input, cooldown, dan tombol pemilih kanal tujuan) berkontras tajam di kedua mode.
        -   Tabel riwayat pengiriman notifikasi (thead, tbody, badge status terkirim/menunggu/gagal) adaptif terhadap tema gelap.
        -   Panel slide-over konfigurasi kanal (`AlertChannelDrawer.tsx`) dan simulasi mockup pesan notifikasi (Telegram Bot & Slack Webhook) mendukung tema gelap secara elegan.
    -   Arsitektur CSS Tailwind v4 (`frontend/src/index.css`): Memperbarui definisi varian gelap menjadi `@custom-variant dark (&:is(.dark, .dark *))` untuk memberikan spesifisitas selektor (0, 2, 0) yang andal, mencegah utility kelas standar menimpa kelas bertanda `dark:` pada peralihan mode.

-   Baru: Standarisasi format notifikasi dan banner menggunakan badge status di seluruh halaman (`frontend/src/`):
    -   Banner Keamanan Akun Global (`SecurityBanners.tsx`): Menambahkan badge penanda visual proporsional (`Peringatan Akun`, `Peringatan Kritis`, `Anjuran Keamanan`) pada banner peringatan kode pemulihan dan anjuran 2 Owner di bagian atas aplikasi utama.
    -   Pengaturan Workspace (`SettingsPage.tsx`): Menambahkan badge status `Dikelola Platform` pada banner kuota hanya-baca dan badge `Kebijakan ADR-037` pada kotak peringatan penghapusan workspace di Zona Bahaya.
    -   Konsol Platform Operator (`PlatformBackupPage.tsx`, `PlatformDefaultsPage.tsx`, `PlatformWorkspaceDetailPage.tsx`): Seluruh banner status pencadangan kini dilengkapi badge penanda status (`Status Sehat`, `Belum Terpasang`, `Tidak Tersedia`, `Kritis (Stale)`), badge `Kebijakan Keamanan` pada ketentuan ADR-054, serta badge pill `Berhasil` pada toast alert mutasi kuota.
    -   Kanal & Aturan Notifikasi Alarm (`AlertChannelsSection.tsx`, `AlertRulesSection.tsx`): Melengkapi kotak disclaimer dan kuota kanal dengan badge penanda `Batas Kuota`, `Informasi Penting`, dan `Peringatan`.
    -   Halaman Kunci API, Tim, Profil, & Autentikasi (`ApiKeysPage.tsx`, `TeamPage.tsx`, `ProfilePage.tsx`, `LoginPage.tsx`, `PlatformLoginPage.tsx`): Mengganti teks peringatan mentah dengan badge pill terstruktur (`Tampil Sekali`, `Penting`, `Kewenangan Kuota`, `Galat`).

-   Baru: Pengaturan Tema Gelap / Terang (Dark / Light Mode) lintas peran (`ThemeContext.tsx`).
    -   Penyedia tema terpadu (`ThemeContext.tsx`) dengan 3 pilihan mode: Mode Terang (`light`), Mode Gelap (`dark`), dan Otomatis Ikuti Preferensi OS (`system`).
    -   Pengaturan tema tersedia untuk **seluruh peran pengguna** (`OWNER`, `MEMBER`, `VIEWER`) di aplikasi utama melalui tombol cepat Sun/Moon di Header dan kartu preferensi tampilan interaktif di [ProfilePage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/ProfilePage.tsx).
    -   Konsol Admin Platform (`PlatformLayout.tsx`):
        -   Tata letak Header kini sepenuhnya seragam dengan aplikasi utama (Breadcrumbs lengkap berikon Home + indikator status sesi memori RAM + tombol beralih tema).
        -   Tombol keluar mentah di header digantikan dengan **Dropdown Menu Avatar Operator** (lingkaran avatar bergradasi ungu `OP` dengan indikator status online, informasi akun, tautan navigasi cepat ke seluruh menu platform, dan tombol Logout terpadu).
        -   Harmonisasi tampilan Mode Terang dan Gelap menyeluruh pada seluruh menu platform (`PlatformWorkspacesPage.tsx`, `PlatformWorkspaceDetailPage.tsx`, `PlatformDefaultsPage.tsx`, `PlatformBackupPage.tsx`, `PlatformAuditPage.tsx`):
            -   Memperbaiki judul halaman `h1` yang sebelumnya menggunakan `text-white` statis sehingga tidak terbaca pada mode terang.
            -   Kartu metrik, panel filter, tabel data, serta seluruh modal dialog (Ubah Kuota, Tangguhkan, Aktifkan Kembali, Ubah Default) kini menggunakan kartu adaptif (`bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white`) dengan kontras tajam dan estetis di kedua mode.
    -   Penyempurnaan tema gelap untuk antarmuka **Pesan & Obrolan** (`ChatsPage.tsx`):
        -   Panel kanan viewport chat mengadopsi palet WhatsApp Web Dark Mode (`dark:bg-[#0b141a]` menggantikan warna krem hardcoded `#EFEAE2`).
        -   Gelembung pesan (bubble chat): pesan keluar (`dark:bg-[#005c4b]` dengan teks `#e9edef`) dan pesan masuk (`dark:bg-[#202c33]` dengan border gelap halus).
        -   Panel bawah pengetikan pesan (footer composer) dan bilah format cepat teks/emoji beralih ke warna gelap serasi (`dark:bg-[#111b21]`).
        -   Tampilan status kosong (empty state) "WhatsApp Gateway Messenger" dan panel drawer (Chat Baru & Detail Pesan) kini berkontras tajam dan nyaman di mata saat mode gelap aktif.
    -   Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *))` terpasang di `index.css` untuk reaktivitas CSS mulus tanpa reload halaman.

-   Baru (ADR-053): Peran tanpa ADMIN di seluruh aplikasi frontend (`frontend/src`).
    -   Tipe data peran disederhanakan menjadi tepat tiga nilai: `Role = 'OWNER' | 'MEMBER' | 'VIEWER'`.
    -   Seluruh penggunaan token `ADMIN` dan helper `isOwnerOrAdmin` dihapus sepenuhnya dari kode frontend.
    -   Gating hak administratif (kelola tim, kunci API, webhook, ekspor data, pengaturan workspace, alarm notifikasi) kini sepenuhnya eksklusif untuk peran `OWNER` (`isOwner`).
    -   Tabel matriks hak akses pada `ProfilePage.tsx` diperbarui hanya mencerminkan OWNER, MEMBER, dan VIEWER. Dropdown pemilihan peran di `TeamPage.tsx` bersih dari opsi ADMIN.
-   Baru (ADR-054): Perubahan di aplikasi pelanggan untuk kuota dan penangguhan workspace.
    -   Bilah kuota hanya-baca (`SettingsPage.tsx`): Formulir mutasi kuota dan fungsi pemanggil `PATCH /api/v1/tenant/settings` (`updateTenantSettings`) dihapus dari `api.ts`. Kuota ditampilkan sebagai kartu pemakaian hanya-baca (Read-Only) dengan progress bar dan banner informasi: *"Kuota diatur oleh pemilik platform. Hubungi pemilik platform untuk menambah atau mengubahnya."*.
    -   Penanganan penangguhan workspace pada login (`LoginPage.tsx`): Respons 403 `WORKSPACE_SUSPENDED` menampilkan pesan ramah: *"Workspace ditangguhkan. Hubungi pemilik platform."*.
    -   Audit log platform di pelanggan (`AuditLogsPage.tsx`): Entri dengan `actor.email === 'platform'` ditampilkan sebagai **"Pemilik platform"**, aksi platform diterjemahkan ke bahasa Indonesia ("Kuota diubah oleh pemilik platform", "Workspace ditangguhkan", "Workspace diaktifkan kembali"), dan `details.changes` ditampilkan dalam format visual `sebelum -> sesudah`.
-   Baru (ADR-054): Konsol Platform Admin di rute `/platform/*`.
    -   Klien API terisolasi (`frontend/src/services/platformApi.ts`):
        -   Sesi in-memory (`platformSession`): Token platform berumur pendek hanya disimpan di variabel memori RAM; dilarang keras menyentuh `localStorage`, `sessionStorage`, `document.cookie`, atau `indexedDB`.
        -   Pemisahan total dari auth pelanggan: Request menggunakan header `Authorization: Bearer <platform_token>`, `credentials: 'omit'`, `cache: 'no-store'`, tanpa menyertakan token pelanggan, cookie refresh, atau API key.
        -   12 fungsi API platform: `login`, `verify`, `me`, `listWorkspaces`, `getWorkspace`, `updateQuotas`, `suspend`, `activate`, `getDefaults`, `updateDefaults`, `listAudit`, `backupStatus`.
        -   Penanganan galat `ApiError`: Status 401 otomatis membersihkan token platform dan memanggil `unauthorizedHandler` satu kali tanpa percobaan ulang (no refresh). Ekstraksi `retryAfterSec` untuk status 429. Penanganan jaringan putus atau Cloudflare Access dengan kode `NETWORK_OR_ACCESS`.
    -   Halaman-halaman konsol operator (`frontend/src/pages/platform/`):
        -   `PlatformLoginPage.tsx`: Tata letak autentikasi dua kolom modern disamakan dengan halaman login pelanggan (`LoginPage.tsx`) — kolom kiri memuat Enterprise Hero Branding Platform Operator berlatar gelap & ambient glow ungu, dan kolom kanan memuat kartu form rounded elegan (Step 1 kredensial + Step 2 verifikasi TOTP/kode pemulihan) yang sepenuhnya adaptif mode terang dan gelap.
        -   `PlatformWorkspacesPage.tsx`: Manajemen seluruh workspace tenant dengan pencarian teks, filter status (`ACTIVE`, `SUSPENDED`, `DELETED`, `ALL`), metrik pemakaian sumber daya agregat, dan paginasi.
        -   `PlatformWorkspaceDetailPage.tsx`: Kartu batas & pemakaian kuota real-time, ringkasan akun pemilik & distribusi anggota per peran, riwayat audit internal workspace, modal Ubah Kuota (dengan validasi rentang dan pemakaian aktif), modal Penangguhan Workspace (suspend), dan modal Pengaktifan Kembali (activate) yang mewajibkan kode TOTP segar dan alasan perubahan.
        -   `PlatformDefaultsPage.tsx`: Pengawasan dan pembaruan kuota bawaan untuk workspace baru yang akan datang.
        -   `PlatformAuditPage.tsx`: Pengawasan jejak audit seluruh aktivitas platform dengan filter Tenant ID, filter kode aksi, dan penampil format transisi `sebelum -> sesudah`.
        -   `PlatformBackupPage.tsx`: Dasbor pemantauan kesehatan cadangan basis data PostgreSQL (baca-saja), usia cadangan, deteksi cadangan kedaluwarsa (stale), dan lokasi penyimpanan (`offsite`, `separate_disk`, `same_disk`).
    -   Tata letak khusus (`PlatformLayout.tsx`) & perlindungan rute:
        -   Header bertema operator gelap terpisah, tanpa memuat tautan atau menu pelanggan.
        -   Rute di `App.tsx` diproteksi secara independen oleh `platformSession.get()`. Navigasi/sidebar pelanggan dijamin bersih tanpa tautan ke `/platform`.

-   Baru (ADR-049): Tab "Notifikasi" pada halaman Pengaturan (`SettingsPage.tsx`, `?tab=notifications`) untuk mengelola kanal dan aturan notifikasi alarm per workspace.
    -   Klien API (`frontend/src/services/api.ts`): Penambahan 9 fungsi API alarm berbasis token di memori dan penanganan `ApiError`:
        -   `getAlertCatalog()` -> `GET /api/v1/alerts/catalog`
        -   `listAlertChannels()` -> `GET /api/v1/alerts/channels`
        -   `createAlertChannel(body)` -> `POST /api/v1/alerts/channels` (discriminated union: `{type: 'TELEGRAM', name, token, chat_id, password}` atau `{type: 'SLACK', name, url, password}`)
        -   `updateAlertChannel(id, body)` -> `PATCH /api/v1/alerts/channels/${id}`
        -   `deleteAlertChannel(id, password)` -> `DELETE /api/v1/alerts/channels/${id}` dengan body JSON `{password}`
        -   `testAlertChannel(id)` -> `POST /api/v1/alerts/channels/${id}/test`
        -   `listAlertRules()` -> `GET /api/v1/alerts/rules`
        -   `putAlertRule(code, body)` -> `PUT /api/v1/alerts/rules/${code}`
        -   `listAlertDeliveries(limit?)` -> `GET /api/v1/alerts/deliveries` (dengan query `?limit=n` hanya jika diberikan)
    -   Komponen Notifikasi Alarm (`frontend/src/components/alerts/`):
        -   `AlertsTab.tsx`: Komponen induk tab Notifikasi, menampilkan banner operator jika `catalog.enabled === false` (kontrol tulis dinonaktifkan tanpa menyembunyikan data), serta penanganan `ErrorState` jika katalog gagal dimuat tanpa angka atau daftar aturan cadangan (zero fallbacks).
        -   `AlertChannelsSection.tsx`: Menampilkan indikator kuota kanal dari katalog ("{n} dari {max_channels} kanal"), daftar kartu kanal (Telegram/Slack, nama, `target_hint` berakhiran ••••abcd, switch status aktif, penanganan `disabled_reason === 'AUTO_CONSECUTIVE_FAILURES'` dengan tombol aktifkan ulang), tombol uji kirim langsung dengan feedback status live berbasis `aria-live="polite"` (`ok: true` -> sukses; `ok: false` -> penjelasan galat; 429 membawa waktu tunggu `retryAfterSec`), tombol ganti target, dan hapus kanal.
        -   `AlertChannelDrawer.tsx`: Transformasi dialog modal menjadi panel Slide-Over Drawer modern (`AlertChannelDrawer.tsx`) dilengkapi dengan **Pratinjau Langsung (Live Preview)**: simulasi kartu kanal interaktif dan simulasi pesan notifikasi masuk (Telegram bot mockup & Slack webhook mockup) dengan opsi pemicu sampel (Sesi Keluar, Sesi Terputus, Webhook Dinonaktifkan). Menjaga kerahasiaan kredensial di form state sementara, membersihkan kata sandi di `finally`, auto-fokus kembali ke kolom kata sandi saat `INVALID_PASSWORD`, menampilkan `request_id` dengan tombol salin, serta penjebakan fokus keyboard (Tab/Shift+Tab).
        -   `AlertRulesSection.tsx`: Menampilkan seluruh 8 aturan kejadian gateway dari katalog server, sakelar aktif ber-`aria-checked`, konfigurasi ambang batas numerik (hanya untuk aturan berambang), jeda ulang cooldown menit (hanya untuk aturan berulang), pemilih kanal multi-select (maksimal 5), validasi UI mencegah aktivasi aturan tanpa kanal terpilih, serta banner peringatan jujur mengenai sifat notifikasi sebagai bantuan.
        -   `AlertDeliveriesSection.tsx`: Tabel riwayat 50 pengiriman pesan alarm terakhir (`listAlertDeliveries(50)`), pencocokan kode aturan dengan label katalog resmi, status badge (`SENT`, `PENDING`, `DEAD`), pemetaan kode galat ramah pengguna (`HTTP_401/403/404`, `RATE_CAPPED`, `CHANNEL_INACTIVE`), dan tombol muat ulang manual tanpa auto-polling agresif.
    -   Pembatasan Akses: Tab Notifikasi di `SettingsPage.tsx` hanya terlihat dan dapat diakses oleh peran `OWNER` dan `ADMIN` (`useAuth().role`); pengguna lain yang mengakses URL langsung disajikan layar "Akses Dibatasi".
    -   Penyederhanaan Menu: Mengganti nama menu "Pengaturan Kuota Workspace" / "Pengaturan Kuota" menjadi **"Pengaturan"** pada Sidebar navigasi, Header breadcrumb, dan judul halaman `SettingsPage.tsx`, serta mengaktifkan akses navigasi menu Pengaturan bagi peran OWNER dan ADMIN.
    -   Modal Konfirmasi Khusus (`ConfirmContext.tsx`): Menghilangkan seluruh penggunaan dialog bawaan peramban (`window.confirm` dan `window.alert`) di seluruh aplikasi (`SessionsPage`, `ApiKeysPage`, `WebhooksPage`, `TeamPage`, `MessagesPage`, `ProfilePage`, `SettingsPage`) dan menggantikannya dengan komponen modal konfirmasi modern `useConfirm()` yang terisolasi, responsif, bergaya visual konsisten (varian `danger`, `warning`, `primary`), beraksesibilitas keyboard lengkap (Escape untuk batal, fokus otomatis, penjebak fokus Tab/Shift+Tab), serta pengalihan notifikasi kesalahan ke `useToast()`.

## Unreleased --- Frontend perbaikan ekspor data (2026-11-20)

-   Perbaikan (ADR-048): Penjaminan kelengkapan berkas ekspor dan transparansi kebijakan privasi di frontend dashboard.
    -   Modul murni baru `frontend/src/utils/exportIntegrity.ts`: fungsi `verifyExportBlob()` berbasis `blob.stream()` dan `TextDecoder` bertahap tanpa memuat seluruh berkas ke memori; parser CSV sadar tanda kutip (CRLF/koma di dalam sel) mendeteksi berkas terpotong secara deterministik; parser NDJSON memvalidasi manifest akhir dan kecocokan baris data.
    -   Modul murni baru `frontend/src/utils/exportRange.ts`: fungsi `buildExportRange()` untuk validasi tanggal ketat, pencegahan NaN saat input kosong/tidak valid, kalkulasi milidetik anti-DST, serta pembuatan format ISO-8601 dengan offset zona waktu lokal akurat.
    -   Pembersihan angka cadangan (fallbacks): menghapus seluruh angka tebakan (`90`, `180`, `30`, `365`, `5`) di `ExportDrawer.tsx` dan `SettingsPage.tsx`; menampilkan keadaan memuat (`—`), galat, dan menonaktifkan tombol Mulai Ekspor sampai data kebijakan resmi berhasil diambil dari server.
    -   Keamanan kredensial: `setPassword('')` dipindahkan ke blok `finally` pada `handleSubmit` (selalu dikosongkan pada sukses, gagal, atau batal); auto-fokus kembali ke kolom kata sandi saat `INVALID_PASSWORD`.
    -   Penanganan galat & aksesibilitas: ekstraksi header `Retry-After` menjadi atribut `retryAfterSec` pada `ApiError` dengan hitung mundur detik untuk status 429; menampilkan `request_id` dengan tombol salin; menghubungkan seluruh `<label htmlFor>` dengan elemen kontrol; perbaikan keyboard navigation (penjebak fokus Tab/Shift+Tab dan pengembalian fokus ke pemicu saat drawer ditutup).
    -   Pembersihan kode: penghapusan komentar `/* method: ... */` di `api.ts`; penundaan `URL.revokeObjectURL` 1 detik untuk kompatibilitas peramban.

## Unreleased --- Frontend ekspor data workspace (2026-11-20)

-   Baru (ADR-048): UI Ekspor Data Workspace di frontend dashboard.
    -   Layanan API (`frontend/src/services/api.ts`): penambahan `getExportPolicy()` dan `exportData(type, body, { signal, onProgress })` dengan streaming `fetch`, kalkulasi progres byte bertahap (`getReader`), token auth memori, single-flight 401 refresh, dan penanganan galat `ApiError` terstandar.
    -   Komponen `ExportDrawer` (`frontend/src/components/export/ExportDrawer.tsx`): drawer slide-over modern untuk 6 jenis data ekspor (`messages`, `outbound`, `chats`, `contacts`, `audit-logs`, `members`), pilihan format CSV (dengan perlindungan anti-formula injection) atau NDJSON, pemilih rentang tanggal cepat (30 hari, bulan ini, bulan lalu, 7 hari) berbatas `max_span_days`, filter opsional per sesi/arah/status, input konfirmasi kata sandi akun aman, indikator unduhan byte dinamis, tombol Batal via `AbortController`, dan validasi integritas berkas (`_manifest` NDJSON dan pencocokan baris CSV terhadap header `X-Export-Rows`).
    -   Penempatan UI:
        -   Tab baru "Data & Privasi" (`?tab=data`) di `SettingsPage.tsx`: kartu informasi transparansi retensi data (`content_days`, `row_days`, `audit_days`) untuk seluruh pengguna, serta katalog 6 kartu ekspor bagi peran OWNER dan ADMIN.
        -   Banner rekomendasi ekspor data pada Zona Bahaya (`SettingsPage.tsx`) sebelum penghapusan workspace.
        -   Tombol kontekstual "Ekspor" terintegrasi di `ChatsPage.tsx` (`messages` & `outbound`), `ContactsPage.tsx` (`contacts`), `AuditLogsPage.tsx` (`audit-logs`), dan `TeamPage.tsx` (`members`).
    -   Verifikasi: `npm run build` frontend lulus 100% (1.13s), dan `backend/test/frontend-contract.test.ts` lulus penuh (semua path `/api/v1/exports/...` cocok dengan spesifikasi OpenAPI).

## Unreleased --- Prompt agent frontend untuk UI ekspor data (2026-11-20)

-   Baru: `docs/08_AI_AGENTS/FRONTEND_EXPORT_AGENT_PROMPT.md`: tugas, kontrak, penempatan UI, penanganan galat, cara verifikasi (build, tes kontrak frontend, uji manual), dan aturan agar agent frontend mengerjakan UI ekspor tanpa mengubah backend. Tidak ada perubahan kode.

## Unreleased --- Backend: ekspor data workspace (2026-11-20)

-   Baru (ADR-048): `POST /api/v1/exports/{messages|outbound|chats|contacts|audit-logs|members}` (CSV aman dari injeksi formula atau NDJSON dengan manifest, streaming berbatas) dan `GET /api/v1/exports/policy`. Hanya OWNER/ADMIN pengguna dashboard dengan konfirmasi kata sandi; 422 sebelum data bila melebihi batas; audit `data.exported`; saklar `EXPORT_ENABLED`. Konfigurasi baru `EXPORT_*`.
-   Database: migrasi 0019 (indeks `wa_messages (tenant_id, occurred_at, id)` dan `message_queue (tenant_id, created_at, id)`; `target_type` audit `export`).
-   Kode: `RateLimiter.blocked`, `identity.confirmPassword`; OpenAPI mendukung respons streaming (82 operasi). Tes: `export.test.ts` 18, `perf/export.perf.ts` 3. Runbook: playbook P15.

## Unreleased --- Rancangan ekspor data workspace (2026-11-20)

-   Diusulkan (ADR-048, `docs/02_BACKEND/DATA_EXPORT_DESIGN.md`): ekspor pesan, laporan pengiriman, chat, kontak, audit, dan anggota untuk OWNER/ADMIN dengan konfirmasi kata sandi, CSV/NDJSON streaming berbatas, dalam isolasi RLS tenant. Belum diimplementasikan.

## Unreleased --- Latihan pemulihan cadangan staging lulus (2026-11-20)

-   Bukti operasional: cadangan `wazap_staging` (27 tabel, 3.213 baris) dipulihkan ke database sementara dengan jumlah baris sama persis, RLS ENABLE+FORCE utuh pada semua tabel, 75 kebijakan, dan migrasi berurutan sampai 0018. Tidak ada perubahan kode.

## Unreleased --- Frontend masuk repo bersih, kontrak API, dan CI (2026-11-20)

-   Baru (ADR-047): frontend dibawa ke `clean/backend-v1` (commit tersendiri); `frontend/dist` dan arsip agent kit diabaikan git. CI: job `frontend` (typecheck + build) dan pagar hygiene arsip/`dist`/symlink.
-   Kontrak: `test/frontend-contract.test.ts` memeriksa semua panggilan `/api/v1` frontend terhadap `openapi.json` (66 dari 66 di `services/api.ts` cocok).
-   Dihapus: `frontend/src/api.ts`, klien prototipe lama yang tidak dipakai dan berisi endpoint yang sudah tidak ada.

## Unreleased --- Backend: runbook produksi, cadangan/pemulihan, latihan rotasi kunci (2026-11-20)

-   Baru (ADR-046): `docs/07_DEPLOYMENT/RUNBOOK.md` dan `BACKUP_RESTORE.md`; `deploy/ops/backup.sh`, `restore-drill.sh`, `setup-backup-role.sql`. Tidak ada perubahan kode aplikasi.
-   Temuan keamanan operasional: `pg_dump` oleh role biasa gagal dan meninggalkan berkas parsial di bawah FORCE RLS; cadangan harus lewat superuser atau role `BYPASSRLS` khusus (baca-saja).
-   Tes: `rotate-cli.test.ts` (CLI rotasi kunci sungguhan) dan `runbook-docs.test.ts` (dokumen operasi tidak boleh menyimpang dari kode).

## Unreleased --- Backend: spesifikasi OpenAPI dari kode dan mode kontrak (2026-11-20)

-   Baru (ADR-045): `docs/02_BACKEND/openapi.json` (OpenAPI 3.1, 75 operasi) dihasilkan dari skema Zod yang dipakai route dan metadata guard (`npm run openapi`). Tidak ada perubahan perilaku API.
-   Baru: mode kontrak `WAZAP_CONTRACT_CHECK=1` / `npm run test:contract`: setiap response asli di seluruh suite divalidasi terhadap skema terbit (dipakai CI). Tes: `openapi.test.ts` dan `contract.test.ts`, total 313 lulus.
-   Kode: tiap file route mengekspor `routeContracts`; guard ditempeli metadata (tanpa mengubah perilaku).

## Unreleased --- Backend: analisis dan tes perf auth state (2026-11-20)

-   Analisis (ADR-044): kekhawatiran skala `session_auth_state` (2,8 ribu baris per sesi) dibantah dengan pengukuran; penyimpanan malas, `open` konstan, 50 sesi bersamaan 6.900+ op/dtk tanpa galat. Tidak ada perubahan kode aplikasi.
-   Baru: `test/perf/auth-store.perf.ts` sebagai pagar regresi. Risiko tersisa dicatat (pool bersama lease/heartbeat pada DB berjarak, penyimpanan akun besar).

## Unreleased --- CI (2026-11-20)

-   Baru (ADR-043): `.github/workflows/ci.yml` (backend, deploy-config, hygiene, audit), `dependabot.yml`, `backend/scripts/ci-test.sh` dan `check-migrations.sh`. Action dipin ke SHA; hak `contents: read`.
-   Pagar: tes dilewati dianggap gagal (tanpanya DB mati = 251 tes dilewati tapi hijau), migrasi terapan tidak boleh diubah, XFF Nginx harus ditimpa.
-   Perbaikan: semua skrip shell kini tercatat executable di git (sebelumnya 100644 karena `core.fileMode=false` di partisi NTFS; clone mendapat "Permission denied").

## Unreleased --- Backend: hasil uji WhatsApp sungguhan di staging (2026-11-20)

-   Terbukti dengan nomor nyata dan topologi produksi: pairing, restart API/engine tanpa QR, putus perangkat, teks dan media dua arah, SSRF media (8 variasi), dan webhook (HMAC, retry, redirect, replay). Tidak ada perubahan kode di entri ini.
-   Baru: `deploy/staging/tools/webhook-receiver.mjs` (penerima uji yang memverifikasi tanda tangan, dapat disetel gagal/redirect/lambat). Dokumen: temuan untuk frontend di `FRONTEND_HANDOFF.md`, perilaku urutan webhook di `WEBHOOK_SPECIFICATION.md`.

## Unreleased --- Backend: body JSON kosong diterima (2026-11-20)

-   Perbaikan (ADR-042): POST tanpa body dengan `content-type: application/json` (cara browser/fetch) tidak lagi 400. Memulihkan konfirmasi kode pemulihan, logout, dan `connect`/`disconnect`/`reconnect` sesi dari dashboard. JSON rusak, prototype poisoning, dan batas ukuran tetap ditolak. Tes: `empty-body.test.ts` 4 baru, total 304 lulus.
-   Staging: `verify.sh` memakai sumber 127.0.0.2 agar tidak menghabiskan kuota login per-IP milik browser.

## Unreleased --- Backend: satu chat per kontak, JID nomor vs LID (2026-11-20)

-   Perbaikan (ADR-041, migrasi 0018): balasan WhatsApp datang dengan JID `@lid` sedangkan pesan keluar memakai JID nomor, sehingga satu kontak muncul sebagai dua obrolan. Kini satu fungsi `resolve_chat` menentukan chat untuk semua penulis; chat ganda yang sudah ada digabung otomatis (pesan utuh).
-   Kontrak: `jid` pada `/chats` kini JID nomor bila nomor diketahui; `id` chat yang digabung tidak berlaku lagi. Tes: `chat-identity.test.ts` 8 baru, total 300 lulus.

## Unreleased --- Frontend Perbaikan Tombol Putus Sesi WhatsApp & Penanganan Status Transisi (2026-11-20)

- **Perbaikan Aksi Putuskan Sesi ([SessionsPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/SessionsPage.tsx)):**
  - **Penanganan Status `DISCONNECTING` & State Race:** Memperbaiki bug di mana sesi yang sedang dalam transisi `DISCONNECTING` langsung jatuh ke kondisi *else* sehingga keliru menampilkan tombol hijau *"Hubungkan"*. Kini tombol merender status *"Memutuskan Sesi..."* dengan spinner aktif secara presisi.
  - **Dukungan Pembatalan Koneksi:** Menambahkan tombol putus sesi sekunder pada status `QR_REQUIRED`, `CONNECTING`, `RECONNECTING`, dan `ERROR` sehingga pengguna dapat membatalkan atau mereset handshake koneksi yang macet tanpa harus menunggu timeout.
  - **Konfirmasi & Umpan Balik Toast:** Menambahkan konfirmasi persetujuan pengguna sebelum memutuskan sesi, serta pesan toast notifikasi sukses dan penanganan galat `onError` yang transparan.
  - **Opsi Putus Sesi di Drawer QR:** Menyediakan tombol pemutusan sesi langsung di dalam laci modal QR jika sesi terdeteksi telah `CONNECTED` atau gagal pairing.
  - **Proteksi Akses Peran:** Menonaktifkan aksi pemutusan bagi peran `VIEWER` dengan atribut tooltip keterangan yang jelas.

## Unreleased --- Frontend Redesign Pengaturan Kuota & Workspace: Slider Interaktif & Manajemen Modular (2026-11-20)

- **Redesign Halaman Pengaturan Kuota & Workspace ([SettingsPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/SettingsPage.tsx)):**
  - Mengubah antarmuka pengaturan kuota menjadi lebih profesional dan ramah pengguna dengan sistem **Tab Segmented**:
    - **Tab 1: Alokasi Kuota Gateway (`?tab=quota`):**
      - Input kuota interaktif menggabungkan **Slider Penggeser (*Range Slider*)** dan input angka stepper yang tersinkronisasi mulus secara *real-time*.
      - Bilah progres (*Progress Bar*) pemakaian visual yang dinamis untuk Sesi WhatsApp, Throughput Rate Limit, Kunci REST API, dan Anggota Tim.
      - Deteksi validasi *real-time* sebelum submit: mencegah input di bawah kapasitas yang sedang aktif digunakan (`used`) dengan peringatan visual jelas.
      - Bilah aksi cerdas: tombol *"Terapkan Pengaturan Kuota"* dan *"Kembalikan Nilai"* yang otomatis aktif/nonaktif sesuai perubahan state form.
    - **Tab 2: Identitas & Nama Workspace (`?tab=general`):**
      - Formulir pembaruan nama resmi workspace yang langsung tersinkronisasi ke seluruh antarmuka dan navbar.
    - **Tab 3: Zona Bahaya (`?tab=danger`):**
      - Area terisolasi khusus Owner untuk penghapusan workspace permanen dengan ringkasan kebijakan masa tenggang pemulihan 30 hari (ADR-037), serta konfirmasi verifikasi ketik nama persis dan kata sandi pemilik.

## Unreleased --- Frontend Redesign Halaman Profil: Navigasi Tab Segmented & UX Lebih Profesional (2026-11-20)

- **Redesign Halaman Profil ([ProfilePage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/ProfilePage.tsx)):**
  - Mengganti tata letak vertikal bertumpuk yang panjang menjadi antarmuka **Tab Segmented** modern (*enterprise-grade*) yang bersih dan mudah digunakan:
    - **Tab 1: Profil & Identitas (`?tab=overview`):** Ringkasan kartu identitas akun, avatar inisial berstatus aktif, tombol salin instan *User ID* dan *Tenant ID*, informasi keamanan sesi (*In-Memory Token & HttpOnly Cookie*), daftar keanggotaan workspace, serta tabel matriks hak akses dan kewenangan peran aktif.
    - **Tab 2: Keamanan & Kredensial (`?tab=security`):** Panel indikator status 8 kode pemulihan akun (status konfirmasi dan sisa kode aktif dengan tanda peringatan interaktif jika $\le 2$), formulir pembaruan kata sandi (dengan visibilitas sandi & validasi $\ge 10$ karakter), pembaruan alamat email, penerbitan himpunan 8 kode baru via dialog modal reveal-once, dan tombol keluar dari semua perangkat (*Logout All*).
    - **Tab 3: Kuota Workspace (`?tab=quota`):** Status alokasi sumber daya gateway (Sesi WhatsApp, Throughput Rate Limit, Anggota Tim, Kunci API) dengan indikator progress visual yang proporsional, serta tombol navigasi langsung ke Pengaturan Kuota bagi Owner atau penjelas mode baca-saja bagi non-owner.
  - Integrasi navigasi tautan cerdas berbasis parameter URL `?tab=` pada [Header.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/components/layout/Header.tsx) dan [SecurityBanners.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/components/layout/SecurityBanners.tsx) sehingga pengguna langsung diarahkan ke tab yang relevan dalam satu kali klik.

## Unreleased --- Backend: staging TLS dengan Nginx dan API/worker terpisah (2026-11-20)

-   Baru: `deploy/staging/` (vhost Nginx TLS bertemplat, peluncur PM2, pembuat env acak, sertifikat staging, `verify.sh`). Tidak ada perubahan kode aplikasi atau kontrak API.
-   Perbaikan dokumentasi (keamanan, ADR-040): `X-Forwarded-For` di Nginx harus DITIMPA (`$remote_addr`), bukan ditambah; dengan `TRUST_PROXY=true` penambahan memungkinkan pemalsuan IP dan menghindari throttling login (terbukti 0/24 vs 24/24). PM2 tidak mendukung `env_file` (contoh lama dikoreksi).
-   Terbukti di staging lokal: TLS 1.2/1.3, cookie Secure/HttpOnly/SameSite, Socket.IO via WebSocket di balik TLS, restart API tidak menyentuh worker, restart worker rapi.

## Unreleased --- Backend: entrypoint proses pekerja terpisah (2026-11-20)

-   Baru: `npm run worker` / `node dist/worker.js` menjalankan engine WhatsApp, control-plane, webhook, dan retensi tanpa API (ADR-039). Produksi: API `ENABLE_EMBEDDED_*=false`.
-   Keamanan operasional: satu proses per `ENGINE_NODE_NAME` (kunci singleton); proses kedua dengan nama sama ditolak start-nya.
-   Konfigurasi baru: `WORKER_ROLES`, `WORKER_HEALTH_PORT`, `WORKER_HEALTH_HOST`. Tidak ada perubahan kontrak API. Tes: `worker.test.ts` 10 tes.

## Unreleased --- Backend: uji ketahanan dan perbaikan gangguan database (2026-11-20)

-   Perbaikan (ADR-038): koneksi DB yang diputus tidak lagi mematikan proses (listener `error` pada pool); leader control-plane memeriksa koneksinya dan kunci per schema; batas waktu koneksi `DB_CONNECT_TIMEOUT_MS`.
-   Perilaku API: database tidak tersedia kini `503 SERVICE_UNAVAILABLE` + `Retry-After: 2` (sebelumnya 500 `INTERNAL_ERROR`). Frontend: tampilkan "layanan sedang sibuk" dan coba lagi dengan backoff; ulangi kirim pesan dengan `Idempotency-Key` yang sama.
-   Tes: `resilience.test.ts` 12 tes baru; total 282 lulus.

## Unreleased --- Frontend Fase H4 Lanjutan: Pemulihan Workspace, Banner Kode Pemulihan & Banner 2 OWNER (2026-11-20)

- **Pemulihan Workspace Terhapus (`/restore-workspace` & `LoginPage.tsx` - ADR-037):**
  - Implementasi halaman publik [RestoreWorkspacePage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/RestoreWorkspacePage.tsx):
    - Formulir pencarian berbasis kredensial akun Pemilik (`POST /api/v1/auth/deleted-workspaces`).
    - Penampilan daftar workspace dalam masa tenggang pemulihan 30 hari dengan tanggal kadaluwarsa (`restorable_until`) dan slug.
    - Dialog konfirmasi pemulihan dengan peringatan keamanan tegas mengenai entitas yang harus dibuat ulang (`must_recreate`: sesi WhatsApp/scan QR, API key, webhook, undangan).
    - Eksekusi pemulihan via `POST /api/v1/auth/restore-workspace` dengan umpan balik sukses serta arahan login kembali.
  - Penanganan khusus error `403 NO_ACTIVE_TENANT` di [LoginPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/LoginPage.tsx) dengan tombol cepat menuju halaman pemulihan, serta tautan tambahan di footer form login.
- **Banner Peringatan Keamanan & Anjuran 2 OWNER (`SecurityBanners.tsx`):**
  - Implementasi komponen [SecurityBanners.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/components/layout/SecurityBanners.tsx) yang tersemat pada [MainLayout.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/components/layout/MainLayout.tsx):
    - **Banner Kode Belum Dikonfirmasi:** Peringatan warna amber saat `recovery.confirmed === false` yang mengarahkan user ke pengaturan akun untuk menyimpan dan mengonfirmasi 8 kode pemulihan.
    - **Banner Sisa Kode Rendah:** Peringatan warna rose saat `recovery.codes_remaining <= 2` untuk segera menerbitkan himpunan kode pemulihan baru.
    - **Banner Anjuran Minimal 2 Owner:** Peringatan warna biru informatif jika workspace aktif hanya memiliki 1 Owner aktif, guna mencegah risiko workspace terkunci tanpa pengelola cadangan, lengkap dengan tombol navigasi instan ke halaman Manajemen Tim.

## Unreleased --- Frontend Fase H3 & H4: Permintaan Bergabung, Kode Workspace, Pemulihan Mandiri & Keamanan Akun (2026-11-20)

- **Permintaan Bergabung & Kode Workspace (`/join` & `TeamPage.tsx` - ADR-036):**
  - Implementasi halaman publik [JoinPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/JoinPage.tsx): mengekstrak kode workspace dari fragment URL `#code=...`, langsung membersihkan fragment dari address bar (`history.replaceState`), dan menyimpannya murni di state memori komponen.
  - Form permohonan mandiri: kode workspace, email, dan kata sandi pilihan pemohon (`POST /api/v1/auth/join-requests`).
  - Penanganan status penolakan/antrean di login: pesan ramah untuk `403 JOIN_PENDING` dan `403 JOIN_REJECTED`.
  - Tab *Kode & Permintaan Bergabung* di [TeamPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/TeamPage.tsx): manajemen kode workspace (`PUT /team/join-code` untuk rotasi reveal-once, `DELETE /team/join-code` untuk nonaktifkan) dan daftar permohonan (`GET /team/join-requests`) dengan dialog persetujuan pemilihan peran (`MEMBER`, `VIEWER`, `ADMIN`, `OWNER`) serta penolakan.
- **Sistem Pemulihan Mandiri Tanpa Email & Reset Kata Sandi (`/forgot-password` - ADR-037):**
  - Implementasi halaman publik [ForgotPasswordPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/ForgotPasswordPage.tsx) untuk reset kata sandi mandiri via kode pemulihan (`POST /api/v1/auth/reset-password`) dengan umpan balik sisa kode pemulihan yang tersisa.
  - Komponen dialog reveal-once [RecoveryCodeModal.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/components/auth/RecoveryCodeModal.tsx): menampilkan 8 kode pemulihan rahasia dengan tombol salin clipboard, unduh berkas teks `.txt`, dan konfirmasi wajib bertanda centang sebelum melanjutkan.
  - Terintegrasi pada [RegisterPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/RegisterPage.tsx), [JoinPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/JoinPage.tsx), dan penerbitan ulang di profil.
- **Keamanan Akun & Kredensial Pengguna di Profil (`ProfilePage.tsx`):**
  - Pembaruan kata sandi akun (`POST /auth/change-password`): merotasi access token di memori dan mencabut sesi di perangkat lain.
  - Pembaruan alamat email akun (`POST /auth/change-email`) dengan konfirmasi kata sandi dan penanganan `409 EMAIL_TAKEN`.
  - Penerbitan 8 kode pemulihan baru (`POST /auth/recovery-codes`) dengan konfirmasi penerimaan (`POST /auth/recovery-codes/confirm`).
  - Logout dari seluruh perangkat (`POST /auth/logout-all`) yang seketika membersihkan sesi dan token aktif.
- **Siklus Hidup Workspace & Pembaruan Entitas:**
  - Pengubahan nama workspace (`PATCH /tenant`) dan zona bahaya penghapusan permanen (`DELETE /tenant`) dengan konfirmasi pengetikan nama persis dan kata sandi pemilik di [SettingsPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/SettingsPage.tsx).
  - Pengubahan nama sesi WhatsApp (`PATCH /sessions/:id`) via drawer geser di [SessionsPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/SessionsPage.tsx).
  - Pengubahan nama dan hak akses scopes API Key (`PATCH /api-keys/:id`) via drawer geser di [ApiKeysPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/ApiKeysPage.tsx).

## Unreleased --- Backend H4 lanjutan: 8 kode pemulihan, audit reset, pemulihan workspace (2026-11-20)

-   Berubah (kontrak): `recovery_code` menjadi `recovery_codes` (8 kode sekali pakai) pada register/join-request; `POST /auth/recovery-code` menjadi `POST /auth/recovery-codes` (+ `/confirm`); `reset-password` mengembalikan `remaining_recovery_codes`; `GET /auth/me` memuat `recovery`.
-   Baru: audit `account.password_reset` ke semua workspace anggota dan `join_request.created`; `POST /auth/deleted-workspaces` dan `POST /auth/restore-workspace` (OWNER, 30 hari). Migrasi 0017. Tes: 270 lulus.

## Unreleased --- Backend Fase H4: manajemen akun, kode pemulihan, ganti nama, hapus workspace (2026-11-20)

-   Baru: `POST /auth/change-password|change-email|recovery-code|reset-password|logout-all`, `PATCH /api-keys/:id`, `PATCH /sessions/:id`, `PATCH /tenant`, `DELETE /tenant`. Lupa kata sandi tanpa email lewat kode pemulihan (`recovery_code` pada register/join-request; alat operator `npm run admin:recovery-code`).
-   Keamanan: `token_version` mencabut access token seketika; kata sandi salah dijawab 403 (bukan 401); hapus workspace lunak lalu dihapus permanen setelah `RETENTION_TENANT_DAYS`. Hapus akun sendiri sengaja tidak ada. Migrasi 0016, ADR-037.
-   Tes: 267 lulus (15 baru di `test/account.test.ts`).

## Unreleased --- Frontend Logo Resmi Wazap & Redesign Halaman Login dan Register (2026-11-20)

- **Logo Resmi WAZAP (`logo-wazap.jpeg`):**
  - Mengintegrasikan logo resmi aplikasi dari [Logo Wazap.jpeg](file:///media/data/PROJECT/WAZAP/docs/Logo%20Wazap.jpeg) ke dalam aset frontend ([logo-wazap.jpeg](file:///media/data/PROJECT/WAZAP/frontend/public/logo-wazap.jpeg) dan [logo-wazap.jpeg](file:///media/data/PROJECT/WAZAP/frontend/src/assets/logo-wazap.jpeg)).
  - Menerapkan logo resmi pada navigasi utama [Sidebar.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/components/layout/Sidebar.tsx), menggantikan placeholder inisial teks lama.
  - Menerapkan logo pada form autentikasi ([LoginPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/LoginPage.tsx) dan [RegisterPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/RegisterPage.tsx)), serta kartu penerimaan undangan ([InviteAcceptPage.tsx](file:///media/data/PROJECT/WAZAP/frontend/src/pages/InviteAcceptPage.tsx)).
- **Redesign Halaman Login & Register (Split-Screen Enterprise Layout):**
  - Mengadopsi tata letak modern *split-screen* responsive:
    - **Kolom Kiri (Desktop Hero Branding):** Background gelap elegan (`bg-slate-950`) dengan efek ambient glow, tipografi modern, logo resmi beresolusi tajam, serta kartu nilai tambah keamanan (*Keamanan & Isolasi Tenant Ketat* dan *High Throughput & Anti-Ban Rate Limit*).
    - **Kolom Kanan (Form Masuk / Daftar Modern):** Kartu form yang bersih dengan border halus, efek hover/focus interaktif pada input email, kata sandi, dan nama workspace.
  - **Fitur Toggle Password Visibility:** Menambahkan tombol interaktif intip/sembunyikan kata sandi (`Eye` & `EyeOff`) pada kolom password di halaman login maupun registrasi.
  - **Validasi & Penanganan Pesan Error Terstruktur:** Menampilkan banner error utama serta penanda pesan kesalahan per-field jika validasi gagal.

## Unreleased --- Backend H3 lanjutan: batas antrean dan retensi permintaan bergabung (2026-11-20)

-   Baru: batas antrean `JOIN_MAX_PENDING` (default 50 per tenant; `409 JOIN_QUEUE_FULL`, akun tidak dibuat; batas eksak walau pengajuan serentak) dan retensi `RETENTION_JOIN_REQUEST_DAYS` (default 90). Migrasi 0015 (kebijakan RLS khusus hitung antrean, platform SELECT/DELETE, indeks).
-   Tes: 252 lulus (4 baru).

## Unreleased --- Frontend Transformasi Modal Dialog Menjadi Slide-Over Drawer Preview (2026-11-20)

- **Transformasi Modal Menjadi Drawer Preview (`Drawer Slide-Over`):**
  - Menggantikan dialog pop-up di tengah layar menjadi panel **Slide-Over Drawer** dari sisi kanan layar dengan animasi `slide-in-from-right` dan latar belakang transparan gelap (`backdrop-blur-xs`).
  - Seluruh alur kerja dan fungsi CRUD (validasi, mutasi simpan, update realtime, reveal-once secret, pemindaian QR code) dipertahankan 100% konsisten.
  - Modul yang diperbarui:
    - **Sesi WhatsApp (`SessionsPage.tsx`):** Drawer *Tambah Sesi Baru* dan Drawer *Ephemeral QR Code Pairing*.
    - **Pesan & Obrolan (`ChatsPage.tsx`):** Drawer *Mulai Chat Baru / Kirim Pesan* dan Drawer *Detail Teknis Pesan Gateway*.
    - **Kunci Akses REST API (`ApiKeysPage.tsx`):** Drawer *Buat API Key Baru* dan Drawer *Simpan API Key (Reveal-Once)*.
    - **Webhooks Event (`WebhooksPage.tsx`):** Drawer *Tambah Endpoint Webhook* dan Drawer *Simpan Webhook Secret*.
    - **Manajemen Tim (`TeamPage.tsx`):** Drawer *Undang Anggota Tim* dan Drawer *Bagikan Tautan Undangan (Link, QR, WhatsApp)*.
    - **Riwayat Pesan (`MessagesPage.tsx`):** Drawer *Detail Pesan Gateway*.

## Unreleased --- Frontend Filter Jumlah Data per Halaman pada Seluruh Paginasi (2026-11-20)

- **Filter Jumlah Data Dinamis (Page Size Selector):**
  - Menambahkan pemilih jumlah data yang ditampilkan per halaman pada seluruh modul yang menggunakan paginasi:
    - **Log Audit Keamanan (`AuditLogsPage.tsx`):** Opsi 10, 20, 50, dan 100 log per halaman.
    - **Direktori Kontak WhatsApp (`ContactsPage.tsx`):** Opsi 10, 20, 50, dan 100 kontak per halaman.
    - **Pesan & Obrolan WhatsApp Web (`ChatsPage.tsx`):** Opsi 10, 20, dan 50 data per halaman baik pada tab *Daftar Obrolan* maupun tab *Log Antrean Outbox Gateway*.
    - **Riwayat Pesan Gateway (`MessagesPage.tsx`):** Opsi 10, 15, 25, 50, dan 100 pesan per halaman.
    - **Manajemen Anggota Tim (`TeamPage.tsx`):** Opsi 10, 20, 50, dan 100 anggota per halaman.
  - Setiap perubahan jumlah data per halaman secara otomatis me-reset navigasi ke halaman 1 (*page 1*) untuk menjamin konsistensi query dan data.

## Unreleased --- Frontend Penyesuaian Margin Body Page & Responsivitas Mobile Penuh (2026-11-20)

- **Optimasi Margin & Lebar Body Page (`MainLayout.tsx` & `Header.tsx`):**
  - Menghilangkan pembatas `max-w-[1440px] mx-auto` yang menyisakan margin kosong canggung di batas kiri dan kanan layar lebar.
  - Mengadopsi padding adaptif yang lebih mepet dan efisien: `px-3.5 sm:px-5 lg:px-6 py-5 sm:py-6`.
  - Pada monitor desktop & laptop: Konten memanfaatkan lebar viewport secara luas dengan jarak batas tepi ke sidebar dan tepi kanan hanya 24px (`lg:px-6`), membuat workspace terasa lega dan nyaman.
  - Pada layar mobile (< 640px): Margin aman sebesar 14px (`px-3.5`) memastikan konten tidak menempel ke tepi layar ponsel dan nyaman untuk jempol.
- **Dukungan Responsif Mobile Drawer (`Sidebar.tsx`):**
  - Pada layar mobile (< 1024px), sidebar desktop disembunyikan agar body page dapat memanfaatkan 100% lebar layar ponsel.
  - Ditambahkan tombol *Hamburger Menu* di Header untuk membuka drawer navigasi geser (*slide-in drawer*) dengan latar belakang blur dan tombol tutup (*X*), yang otomatis menutup saat rute halaman diklik.

## Unreleased --- Backend Fase H3: permintaan bergabung dengan kode workspace (2026-11-20)

-   Baru: kode workspace (`GET|PUT|DELETE /team/join-code`), `POST /auth/join-requests` (publik; kata sandi dibuat pemohon saat mendaftar), `GET /team/join-requests`, `POST /team/join-requests/:id/approve|reject`.
    Login pemohon sebelum disetujui: `403 JOIN_PENDING` / `JOIN_REJECTED`. Migrasi 0014 (RLS), env `JOIN_REQUEST_TTL_DAYS`, ADR-036. Undangan tetap ada.
-   Tes: 248 lulus (10 baru di `test/join.test.ts`), termasuk serangan RLS langsung oleh pemohon.

## Unreleased --- Backend: perbaikan hasil verifikasi role DB di staging (2026-11-20)

-   Perbaikan: `npm run build` gagal dari checkout bersih (menyalin folder `legacy` yang tidak ada); migrator tidak lagi butuh hak CREATE pada database (cek `pg_namespace` sebelum `CREATE SCHEMA`).
-   Dokumen: `DB_ROLES.md` berstatus TERUJI (migrasi, `verify-db-roles.sh` 15/15, start `DB_ROLE_CHECK=enforce`, smoke test dengan role `wazap_app`); langkah REVOKE `schema_migrations` (default privileges ikut memberi hak app pada tabel itu).

## Unreleased --- Frontend Penyelarasan Lebar Kontainer Halaman Pengaturan Kuota & Profil (2026-11-20)

- **Penyelarasan Lebar Halaman Penuh (`SettingsPage.tsx` & `ProfilePage.tsx`):**
  - Menghilangkan pembatas sempit `max-w-4xl mx-auto` pada halaman *Pengaturan Kuota Workspace* dan *Profil Saya*.
  - Kedua halaman kini menggunakan kontainer standar `<div className="space-y-6">` yang serasi dengan halaman lainnya (Dashboard, Koneksi & API, Obrolan, Penggunaan, Anggota Tim, Log Audit) dan memanfaatkan lebar kontainer responsif `max-w-[1440px]` secara proporsional.
  - Grid identitas profil ditingkatkan menjadi 4 kolom adaptif (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`) agar nyaman dipandang pada layar lebar.

## Unreleased --- Frontend Profil & Peningkatan Tampilan Pengaturan Kuota (2026-11-20)

- **Sidebar Ramping & Menu Profil Baru (`Sidebar.tsx`):**
  - Tombol logout di bagian bawah (footer) sidebar telah dihilangkan secara bersih karena fungsi logout terpusat di dropdown avatar header.
  - Ditambahkan menu **Profil Saya** (`/profile`) di bagian kelompok menu *Konfigurasi & Akun*.
  - Menu *Pengaturan Kuota* ditampilkan secara dinamis hanya untuk pengguna dengan wewenang `OWNER`.
- **Desain Ulang Halaman Pengaturan Kuota Workspace (`SettingsPage.tsx`):**
  - Tampilan form ditingkatkan menjadi kartu interaktif dengan badge indikator batas sistem (`min - maks`) dan status pemakaian saat ini (`used`).
  - Dilengkapi tombol reset nilai (*Kembalikan Nilai*) dan proteksi validasi terhadap error `LIMIT_BELOW_USAGE`.
  - Aksesibilitas visual untuk peran non-owner dengan peringatan wewenang *Read-Only*.
- **Desain Halaman Profil & Status Kuota yang Komprehensif (`ProfilePage.tsx`):**
  - Kartu identitas pengguna dengan avatar besar, email, User ID (copyable 1-klik), Tenant ID, dan status sesi in-memory yang aman.
  - Kartu status kuota workspace yang menampilkan kapasitas pemakaian (Sesi WhatsApp, Rate limit, Anggota Tim, Kunci API) dengan progress bar dinamis.
  - Banner penjelasan wewenang peran yang mendidik dan tabel matriks izin 4 peran (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`).

## Unreleased --- Frontend Header Breadcrumbs & Minimalist 3-Menu Dropdown (2026-11-20)

- **Header Breadcrumb Dinamis (`Header.tsx`):**
  - Menggantikan tombol tenant dengan breadcrumb navigasi halaman yang bersih dan informatif (`Home / [Nama Halaman Aktif]`) menggunakan `useLocation()`.
- **Avatar Inisial Minimalis:**
  - Tombol profil pengguna di header disederhanakan: hanya menampilkan lingkaran inisial huruf pengguna (*user initial avatar*) dengan dot online tanpa teks email panjang.
- **Header Dropdown Minimalis (Hanya 3 Menu):**
  - **Profil (`/profile`):** Mengarahkan ke halaman profil baru yang menampilkan identitas pengguna, status sesi in-memory, serta status kuota & penggunaan alokasi workspace secara transparan.
  - **Pengaturan:** 
    - Untuk peran **`OWNER`**: Diarahkan langsung ke halaman *Pengaturan Kuota Workspace* (`/settings`) untuk mengelola limit alokasi.
    - Untuk peran non-owner (**`ADMIN`**, **`MEMBER`**, **`VIEWER`**): Diarahkan ke `/profile` yang menampilkan status kuota dalam mode *Read-Only* dengan penjelasan wewenang peran.
  - **Logout:** Tombol keluar yang aman membersihkan seluruh sesi dan cookie HttpOnly.
- **Halaman Profil & Status Kuota (`ProfilePage.tsx`):**
  - Menyajikan data identitas user (User ID copyable, Email, Workspace Aktif), ringkasan alokasi kuota pemakaian (Sesi WhatsApp, Rate Limit, Anggota Tim, API Key), dan penjelasan kewenangan peran aktif.

## Unreleased --- Frontend Header Dropdown Profesional & Perbaikan Modal QR (2026-11-20)

- **Perbaikan Ephemeral QR Pairing Modal (`SessionsPage.tsx`):**
  - Mengatasi galat keliru `"QR tidak tersedia pada status CONNECTED"` saat ponsel berhasil memindai QR code atau ketika sesi WhatsApp telah tersambung.
  - Alur status sesi kini diperiksa terlebih dahulu sebelum memanggil endpoint QR. Transisi status `CONNECTED` langsung menampilkan pesan sukses hijau (*"Perangkat WhatsApp Terhubung!"*) dengan animasi checklist, nama sesi, dan auto-close yang mulus.
  - Status `CONNECTING`, `INITIALIZING`, dan `RECONNECTING` kini menampilkan indikator penyambungan ramah (*"Menghubungkan ke WhatsApp..."*) tanpa memunculkan kotak merah galat.
- **Header Profesional & Dropdown Profil Pengguna (`Header.tsx`):**
  - Desain topbar modern elegan dengan sentuhan *glassmorphism* (`backdrop-blur-md`), penataan proporsional, dan penyesuaian visual status diagnostik sistem (Socket.IO, Database PostgreSQL, REST API).
  - Komponen Dropdown Profil Pengguna dengan avatar inisial, email aktif, User ID dengan tombol salin 1-klik, dan ringkasan status keamanan in-memory session.
  - **Status Kewenangan Workspace:** Kartu identitas peran aktif pengguna (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) lengkap dengan badge warna peran dan deskripsi wewenang operasionalnya di workspace tersebut.
  - **Menu Navigasi Pengaturan Berbasis Role:**
    - Tautan cepat ke *Pengaturan Kuota Workspace* (`/settings`) eksklusif untuk peran `OWNER`.
    - Tautan cepat ke *Manajemen Tim & Anggota* (`/team`) serta *Kunci API & Webhooks* (`/connections?tab=apikeys`) untuk `OWNER` dan `ADMIN`.
    - Tautan cepat ke *Perangkat WhatsApp* (`/connections?tab=sessions`) untuk semua peran operasional.
    - Tautan cepat ke *Log Audit Aktivitas* (`/audit-logs`) untuk `OWNER` dan `ADMIN`.
    - Tombol *Keluar dari Akun (Logout)* yang aman membersihkan sesi memori dan cookie HttpOnly.
  - **Modal "Profil & Matriks Hak Akses" (Role Permissions Matrix):**
    - Modal terfokus yang memvisualisasikan matriks hak akses 4 peran terhadap pengiriman pesan, pemindaian sesi QR, pembuatan API key & webhook, pengaturan kuota, dan audit log.
    - Menjelaskan kebijakan kepatuhan keamanan *zero-leakage* (Access token murni di memori, refresh token di HttpOnly cookie).

## Unreleased --- Backend: perbaikan hasil code-review (2026-11-20)

-   Perbaikan: `tz` offset di `/usage/messages` ditolak 400 (sebelumnya bergeser 14 jam); `reissue` undangan kedaluwarsa memeriksa kuota anggota; audit tidak lagi membuang `max_api_keys`;
    PATCH `/tenant/settings` mengabaikan nilai yang tidak berubah.
-   Perilaku baru (offboarding, ADR-035): hapus/keluar anggota mencabut API key buatannya; hapus/tangguhkan/turunkan peran mencabut undangan tertunda buatannya. `GET /api-keys` memuat `created_by`.
-   Kode: helper bersama `team/team-lock.ts`. Tes: 238 lulus (8 baru).

## Unreleased --- Frontend Penyatuan Menu Koneksi & Layout Ergonomis (2026-11-20)

- **Menu Terpadu "Koneksi & API" (`/connections`):**
  - Menggabungkan pengelolaan Sesi WhatsApp, Kunci Akses REST API, dan Webhooks ke dalam satu halaman terpadu dengan navigasi Tab elegan.
  - Sidebar dirapikan menjadi 3 kategori logis (*Aktivitas Utama*, *Integrasi & Gateway*, *Konfigurasi & Kepatuhan*).
  - Tautan lama (`/sessions`, `/api-keys`, `/webhooks`) tetap diarahkan otomatis (*auto-redirect*) ke tab yang sesuai untuk menjamin kompatibilitas tautan.
- **Layout Ergonomis & Responsif Proporsional:**
  - Menghilangkan jarak kosong canggung di monitor desktop/laptop lebar dengan kontainer dinamis `max-w-[1440px]` dan padding berjenjang (`px-4 sm:px-6 lg:px-8 py-6`).
  - Menyelaraskan batas kiri dan kanan antara Header dan Main Content secara presisi sehingga nyaman dipandang di semua resolusi layar (ponsel, tablet, laptop, dan monitor lebar).

## Unreleased --- Frontend Peningkatan UI/UX Interaktif 6 Tahap (2026-11-20)

- **Tahap 1 (Setup Wizard Dashboard):** Widget interaktif "Panduan Memulai Gateway" 4-langkah dengan progress bar persentase selesai, kalkulasi otomatis status kesiapan, tombol CTA langsung, dan opsi tampil/sembunyi.
- **Tahap 2 (Live WhatsApp Phone Preview):** Simulator layar ponsel WhatsApp interaktif di samping composer pesan (`/messages`), formatting toolbar interaktif (`*bold*`, `_italic_`, `~strike~`, ````code````, emoji picker), dan auto-formatting kode negara internasional (+62).
- **Tahap 3 (Visual Pairing Guide Modal):** Panduan visual 3 langkah terstruktur pada modal QR WhatsApp (`/sessions`) dengan tombol penyegaran manual dan indikator auto-refresh.
- **Tahap 4 (Pengalaman Obrolan WhatsApp Web):** Desain obrolan 2 kolom dengan wallpaper doodle WhatsApp klasik (`/chats`), bubble chat hijau muda/putih, status centang ganda biru/abu (`READ`/`DELIVERED`), pencarian chat instan, dan bar emoji quick-insert.
- **Tahap 5 (Developer Code Playground):** Tab cuplikan kode integrasi siap salin (`/api-keys`) yang mendukung bahasa cURL, Node.js (Fetch), PHP (cURL), dan Python (requests) dengan tombol 1-klik salin snippet.
- **Tahap 6 (Notifikasi Toast & Audio Feedback):** Sistem notifikasi mengambang (`ToastContext`) terintegrasi dengan event Socket.IO (`message.incoming`, `session.connected`), audio feedback nada lembut berbasis Web Audio API murni (tanpa aset eksternal), serta tombol toggle mute/suara di Header.

## Unreleased --- Frontend Integrasi Penuh Kontrak Backend Fase H2 (2026-11-20)

- **Penyelarasan Kontrak Backend Nyata (Zero Mock):**
  - Menghapus seluruh asumsi prototipe lama (kontrak login `{username, password}`, route `/messages/history` gabungan, mock palsu).
  - Mengintegrasikan seluruh halaman frontend React ke endpoint resmi backend Fase A–H2.
- **Autentikasi & Keamanan Ketat:**
  - Login dan Registrasi menggunakan format standar `{ email, password }` (dan `tenant_name` untuk pendaftaran).
  - Access token JWT disimpan **hanya di memori** (`tokenStore` di `services/api.ts`). Tidak ada token yang bocor ke `localStorage` maupun `sessionStorage`.
  - Refresh token dikelola via cookie browser `HttpOnly` (`credentials: 'include'`).
  - Mekanisme *single-flight refresh handler* dengan promise lock untuk mencegah race condition pencabutan refresh token pada request paralel yang mengembalikan HTTP 401.
  - Multi-tenant workspace switcher di header dengan auto-clear cache TanStack Query dan reconnect Socket.IO.
- **Sesi WhatsApp & Ephemeral QR:**
  - Dukungan lengkap untuk 13 status siklus hidup sesi WhatsApp: `CREATED`, `PENDING_ASSIGNMENT`, `INITIALIZING`, `QR_REQUIRED`, `CONNECTING`, `RECONNECTING`, `CONNECTED`, `DISCONNECTING`, `DISCONNECTED`, `LOGGED_OUT`, `ERROR`, `DELETING`, `DELETED`.
  - Aksi sesi: `createSession`, `connectSession`, `disconnectSession`, `reconnectSession`, `deleteSession`.
  - Modal pairing QR ephemeral via `GET /sessions/:id/qr` (`qr_data_url`) yang dibersihkan dari memori secara instan saat modal ditutup, komponen unmount, atau status sesi berubah menjadi `CONNECTED`.
- **Pengiriman & Riwayat Pesan:**
  - Header `Idempotency-Key` unik di-generate di sisi klien pada setiap pengiriman pesan untuk mencegah duplikasi.
  - Normalisasi visual nomor tujuan WhatsApp (deteksi awalan `08...` dengan opsi 1-klik `628...`).
  - Riwayat pesan terpaginasi dengan filter sesi, status (termasuk `UNKNOWN` dan `RECONCILIATION_REQUIRED`), rentang tanggal ISO, serta aksi `cancel` dan `retry` dengan konfirmasi risiko.
- **Chats & Kontak WhatsApp:**
  - Integrasi langsung ke endpoint `/api/v1/chats`, `/api/v1/chats/:id/messages`, dan `/api/v1/contacts`.
  - Antarmuka obrolan 2 kolom dengan timeline percakapan interaktif dan form balasan cepat.
  - Penanganan flag paginasi `meta.total_capped` ("10.000+").
- **Webhook & API Key:**
  - Webhook: CRUD endpoint, reveal-once dialog signing secret HMAC-SHA256, rotasi secret, toggle active, dan test ping per endpoint.
  - API Key: Pemilihan scope granular valid dari `VALID_API_KEY_SCOPES` (tanpa wildcard `*`), reveal-once plain-text key dialog, dan pencabutan kunci.
- **Kolaborasi Tim & Zero-Email Invites:**
  - Manajemen anggota tim: pembaruan peran (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`), mutasi status, dan penghapusan anggota.
  - Dialog berbagi undangan tanpa email: (1) Salin tautan undangan langsung, (2) Render QR Code di sisi klien menggunakan pustaka `qrcode`, (3) Kirim pesan undangan via tautan WhatsApp `wa.me` atau langsung melalui nomor WhatsApp Gateway yang aktif.
  - Tombol terbit ulang tautan (`reissue`) dan pembatalan undangan (`revoke`).
  - Halaman penerima undangan `/invite` (`InviteAcceptPage.tsx`) dengan registrasi anggota baru dan perpindahan workspace otomatis.
- **Analitik Penggunaan & Konfigurasi Kuota:**
  - Visualisasi ringkasan kuota dan throughput rate dari `/api/v1/usage/summary`.
  - Grafik batang deret waktu volume pesan per hari/jam dari `/api/v1/usage/messages` dengan parameter zona waktu `tz=Asia/Jakarta`.
  - Rincian performa sesi dari `/api/v1/usage/sessions`.
  - Formulir alokasi batas kuota tenant (`/settings`) khusus `OWNER`, dibatasi nilai `minimums` dan `ceilings` serta menangani kode galat `LIMIT_BELOW_USAGE`.
- **Log Audit Workspace:**
  - Halaman `/audit-logs` khusus `OWNER` dan `ADMIN` untuk memantau jejak audit aktivitas administratif, filter aksi, dan paginasi.
- **Sinkronisasi Realtime:**
  - Socket.IO terhubung ke path `/api/v1/realtime` dengan handshake token auth, auto-reconnect cache invalidation, dan penanganan event `auth.expired` serta `realtime.resync`.
- **Verifikasi Build:**
  - `npm --prefix frontend run build` sukses 100% dengan 0 kesalahan TypeScript.

## Unreleased --- Backend Fase H2 (2026-11-19)

-   Migrasi 0012--0013: `audit_logs` (append-only) dan pengetatan kebijakan pencatatan penerimaan undangan.
-   Endpoint baru: `GET /audit-logs`, `GET|PATCH /tenant/settings`, `POST /team/invitations/:id/reissue`. Respons undangan memuat `invite_url`. Kode galat baru: `LIMIT_BELOW_USAGE`.
-   Keputusan: undangan TANPA email (tautan/QR/WhatsApp via sesi tenant), audit log tim + kuota, kuota dapat diubah OWNER dalam batas atas global (`LIMIT_CEIL_*`).
-   `invite_url` memakai fragmen (`/invite#token=...`) agar token tidak masuk access log; `DASHBOARD_BASE_URL` divalidasi (http(s) tanpa kredensial/query/fragment; https di production).
-   Env baru: `DASHBOARD_BASE_URL`, `RETENTION_AUDIT_DAYS`, `LIMIT_CEIL_SESSIONS|API_KEYS|MEMBERS|MESSAGES_PER_MINUTE`.
-   Tes: 227 lulus (15 baru) + 9 validasi performa.

## Unreleased --- Backend Fase H (2026-11-19)

-   Migrasi 0011: `tenant_invitations`, `tenant_memberships.member_email`, `tenant_settings.max_members`, indeks `idx_wa_messages_tenant_in`.
-   Endpoint baru: `/team/members` (GET/PATCH/DELETE), `/team/invitations` (GET/POST/DELETE) + `/team/invitations/accept`, `POST /auth/switch-tenant`,
    `/usage/summary`, `/usage/messages`, `/usage/sessions`. `GET /messages` menerima `from`/`to` (rentang `created_at`, `from` inklusif, `to` eksklusif).
-   Kode galat baru: `INVALID_RANGE`, `CANNOT_MODIFY_SELF`, `INVALID_INVITATION`, `LAST_OWNER`, `ALREADY_MEMBER`, `INVITATION_EXISTS`. Env baru: `TEAM_INVITATION_TTL_HOURS`.
-   Frontend: mock `team`/`usage` dapat diganti endpoint nyata; lihat `docs/04_INTEGRATION/FRONTEND_HANDOFF.md` dan `docs/08_AI_AGENTS/FRONTEND_AGENT_PROMPT.md` (diperbarui).
-   Tes: 212 lulus (19 baru) + 8 validasi performa.

## Unreleased --- Frontend Dashboard Enterprise (2026-11-19)

- **Scaffold & Layout:** Implementasi dashboard React 19 + Vite + TypeScript + Tailwind CSS v4 sesuai spesifikasi `docs/03_FRONTEND/*`.
- **Navigasi & Routing:** Integrasi React Router v7 untuk 10 halaman workspace:
  - `Overview` (`/`): KPI aktif/terputus, metrik pesan hari ini, antrean, dan aktivitas terbaru.
  - `WhatsApp Sessions` (`/sessions`): Manajemen sesi multi-device, ephemeral QR flow modal (auto-refresh 2.5s, tidak disimpan di localStorage), aksi connect/disconnect/delete.
  - `Messages` (`/messages`): Composer pesan teks dengan validasi penerima, riwayat percakapan dengan filter arah (INBOUND/OUTBOUND), pencarian teks/nomor, dan status badge.
  - `Webhooks` (`/webhooks`): Endpoint CRUD, HMAC secret reveal-once, status filter, tes ping.
  - `API Keys` (`/api-keys`): Generator kredensial API key, reveal-once banner, penanda waktu terakhir digunakan, dan aksi pencabutan (revoke).
  - `Contacts` (`/contacts`), `Chat History` (`/chats`), `Usage & Limits` (`/usage`), `Team Members` (`/team`), `Settings` (`/settings`): Dilengkapi dengan banner `MockNotice` penanda typed mock untuk endpoint yang belum dirilis backend.
- **State & Realtime:**
  - Integrasi TanStack Query v5 untuk server state management, caching, dan automatic refetch.
  - Integrasi Socket.IO Client pada path `/api/v1/realtime` dengan automatic cache invalidation saat event `session.status` dan `message.incoming` diterima.
  - Header global dengan status badge real-time: Database (PostgreSQL), API Gateway, dan Socket.IO connection indicator.
- **Keamanan (Security):**
  - Token login disimpan secara eksklusif di `sessionStorage` (tidak di `localStorage`).
  - Halaman QR hanya tampil saat modal terbuka dan dibersihkan segera setelah sesi terhubung atau modal ditutup.
  - Route guard `ProtectedRoute` mengalihkan pengguna yang belum login ke `/login`.
- **Pengujian:** Kompilasi TypeScript strict dan production bundle Vite berhasil tanpa error (`npm run build`).


## Unreleased --- Backend Fase G (2026-11-19)

-   Migrasi 0009 (circuit breaker webhook) dan 0010 (indeks komposit outbox, hasil validasi EXPLAIN).
-   **Perilaku baru:** 429 `RATE_LIMITED` + `Retry-After` (per IP dan per tenant); header keamanan pada semua respons;
    `meta.total_capped` pada `GET /messages` dan `/chats` (total dibatasi 10000); webhook dinonaktifkan otomatis setelah 10 delivery
    DEAD berturut-turut (objek webhook + `consecutive_failures`, `disabled_at`, `disabled_reason`).
-   **Start server:** menolak start bila role DB superuser/BYPASSRLS di production (`DB_ROLE_CHECK`); peringatan bila role runtime pemilik schema.
-   Skrip baru: `npm run migrate`, `migrate:prod`, `keys:rotate`, `test:perf`. Env baru: `DB_MIGRATE_*`, `AUTO_MIGRATE`, `DB_ROLE_CHECK`,
    `API_RATE_LIMIT_*`, `TRUST_PROXY`, `REQUEST_TIMEOUT_MS`, `WEBHOOK_AUTO_DISABLE_AFTER`, `LIST_COUNT_CAP`.
-   **Belum teruji:** skrip pemisahan role DB (`docs/07_DEPLOYMENT/DB_ROLES.md`).
-   Tes: 193 lulus (21 baru) + 6 validasi performa.
-   Skrip `backend/scripts/verify-db-roles.sh` (verifikasi pemisahan role; teruji terhadap role dev). Dokumentasi Nginx/rahasia/topologi (ADR-029).

## Unreleased --- Backend Fase F (2026-11-19)

-   Migrasi 0005-0008: outbox_events, webhook_endpoints/deliveries/attempts, wa_chats,
    wa_messages, pesan media, retensi (kolom `content_purged_at`, nomor termasker).
-   Endpoint baru: `/webhooks` (+ `rotate-secret`, `test`, `deliveries`, `replay`),
    `/messages/send-media`, `/messages/bulk`, `/chats`, `/chats/:id/messages`, `/contacts`.
    Socket.IO di `/api/v1/realtime`.
-   Status pesan kini dapat `DELIVERED`/`READ`; objek pesan memuat `media` dan
    `content_purged`. Kode error baru: `INVALID_WEBHOOK_URL`, `INVALID_MEDIA_URL`,
    `DUPLICATE_ITEM`, `CONTENT_PURGED`.
-   **Perilaku berubah:** isi pesan & nomor penerima dihapus/dimasker 30 hari setelah status akhir,
    baris dihapus setelah 180 hari (dapat diatur env). `retry` pesan yang isinya sudah dihapus => 409.
-   Env baru: `ENABLE_EMBEDDED_WEBHOOK_WORKER`, `OUTBOX_POLL_MS`, `WEBHOOK_*`, `REALTIME_*`,
    `MEDIA_*`, `BULK_MAX_MESSAGES`, `ENABLE_EMBEDDED_RETENTION`, `RETENTION_*`.
    `WEBHOOK_ALLOW_PRIVATE_TARGETS`/`MEDIA_ALLOW_PRIVATE_TARGETS`/`*_ALLOW_HTTP` harus `false` di produksi.
-   Dependensi baru: `socket.io@4.8.4` (dev: `socket.io-client@4.8.4`).
-   Tes: 172 lulus (60 baru).

## Unreleased --- Backend Fase C (2026-11-19)

-   Migrasi 0002: engine_nodes, wa_sessions, wa_session_events,
    session_leases (fencing monoton via trigger), session_credentials.
-   Endpoint baru: `/sessions` (create/list/get/status/events/connect/
    disconnect/reconnect/delete) dengan role + scope.
-   Engine registry, penempatan weighted least-loaded, lease/fencing,
    control-plane (pemulihan, finalisasi, penempatan adil).
-   **Kontrak berubah / breaking:** `LEGACY_AUTH_ENABLED` default `false`
    (login admin env dan route prototipe nonaktif; frontend lama tidak
    berfungsi sampai dimigrasikan). `/api/v1/sessions` kini kontrak baru.
-   Env baru: `ENGINE_LEASE_TTL_SECONDS`, `ENGINE_HEARTBEAT_SECONDS`,
    `ENGINE_SUSPECT_AFTER_SECONDS`, `ENGINE_UNHEALTHY_AFTER_SECONDS`,
    `CONTROL_PLANE_INTERVAL_MS`, `ENABLE_EMBEDDED_CONTROL_PLANE`.

## Backend Fase B (2026-11-19)

-   Migrasi 0001 (schema `gateway`): identity, tenant, API key, refresh
    token, RLS FORCE, composite FK. Runner migrasi berversi.
-   Endpoint baru: `/auth/register|login|refresh|logout|me`,
    `/api-keys` (GET/POST/DELETE). Format envelope dan kode error stabil.
-   **Kontrak berubah:** auth dashboard memakai access token + refresh
    cookie HttpOnly; API key baru berformat `gwk_...`; login
    `{username,password}` tetap sebagai kompatibilitas sementara.
-   Route prototipe sessions/messages/webhooks hanya untuk principal
    legacy (501 untuk workspace baru) sampai Fase C-F.
-   Dependency: `@node-rs/argon2`, `@fastify/cookie` (pinned).

## Backend Fase A (2026-11-19)

-   Config environment tervalidasi Zod, fail-fast.
-   Endpoint `/health/live` dan `/health/ready` (kontrak: tidak ada
    perubahan pada `API_CONTRACT.md`; health berada di luar `/api/v1`).
    `/health` kini bisa mengembalikan 503.
-   Graceful shutdown dan redaksi secret pada log.
-   Dependency backend di-pin; `backend/data/` di-ignore git.

## 1.0.0 --- Initial AI Agent Development Kit

-   Menetapkan keputusan produk self-service, dynamic sessions,
    dashboard + API.
-   Menetapkan arsitektur multi-tenant dan engine pool.
-   Menetapkan PostgreSQL sebagai database.
-   Menetapkan Baileys adapter dengan risiko terdokumentasi.
-   Menetapkan queue PostgreSQL untuk tahap awal.
-   Menambahkan prompt Master, Backend, Frontend, Integration, QA.
-   Menambahkan aturan dokumentasi dan handoff antar-agent.

## Fase D --- Adapter, engine runtime, auth state terenkripsi (2026-11-19)

-   Dihapus: seluruh kode legacy prototipe (login admin, route legacy,
    session.manager, messaging/webhook prototipe, `database/legacy`) dan env
    terkait. Sesi prototipe harus dipasangkan ulang (ADR-013).
-   Ditambah: migrasi 0003 (`session_auth_state`, `session_qr`), enkripsi
    AES-256-GCM berkeyring (`security/credential-crypto.ts`), auth store
    berfencing, QR store, `SessionAdapter` + `BaileysAdapter`, `SessionRunner`,
    `EngineRuntime` (heartbeat, renew, recovery, reconnect backoff, shutdown
    rapi), `GET /sessions/:id/qr`.
-   Transisi lifecycle baru: `INITIALIZING -> RECONNECTING`,
    `QR_REQUIRED -> CONNECTED`.
-   Env baru: `ENABLE_EMBEDDED_ENGINE`, `ENGINE_NODE_NAME`, `ENGINE_MAX_SESSIONS`,
    `ENGINE_WEIGHT`, `ENGINE_MIN_FREE_MEM_MB`, `ENGINE_SYNC_INTERVAL_MS`,
    `RECONNECT_*`, `QR_TTL_SECONDS`, `CREDENTIAL_ENCRYPTION_KEYS`.
    Dihapus: `ADMIN_*`, `TOKEN_TTL_SECONDS`, `DEFAULT_TENANT_ID`,
    `SESSION_DATA_PATH`, `LEGACY_AUTH_ENABLED`.

## Fase E --- Antrean pesan & pengiriman (2026-11-19)

-   Ditambah: migrasi 0004 (`message_queue`, `message_attempts`), API
    `/messages/send|list|detail|status|cancel|retry`, idempotensi, batas
    pesan/menit, lane serial per sesi, retry berbackoff, rekonsiliasi hasil
    ambigu, `SessionAdapter.sendText` (+ `SendError`), pompa kirim di
    `SessionRunner`, reap pesan di control-plane.
-   Diperbaiki: penempatan sesi tidak lagi berhenti total saat satu sesi PENDING
    lease-nya masih dipegang pihak lain.
-   Env baru: `MESSAGE_*`, `MAX_PENDING_PER_TENANT`, `SEND_TIMEOUT_MS`,
    `SESSION_SEND_INTERVAL_MS`, `QUEUE_POLL_MS`, `VERIFY_RECIPIENT`.
