# Migration Log

  --------------------------------------------------------------------------
  Version        Date           Change         Author/Agent   Status
  -------------- -------------- -------------- -------------- --------------
  0001           2026-11-19     Initial        Backend Agent  REVIEW
                                identity and                  
                                tenant schema                 

  0002           2026-11-19     Session and    Backend Agent  REVIEW
                                engine                        
                                registry                      

  0003           TBD            Messaging and  Backend Agent  NOT_STARTED
                                queue                         

  0004           TBD            Webhook,       Backend Agent  NOT_STARTED
                                outbox, audit,                
                                usage                         
  --------------------------------------------------------------------------

Each entry must link to migration filenames, test results, and any
manual deployment action.

## Entri

### 0001 --- `backend/src/database/migrations/0001_identity_tenant.sql`

-   Schema target: `gateway`. Tabel: tenants, users,
    tenant_memberships, tenant_settings, api_keys, refresh_tokens;
    fungsi set_updated_at, ctx_text, ctx_uuid; RLS ENABLE+FORCE.
-   Aksi manual deployment: `GRANT CREATE ON DATABASE <db> TO <app_role>`
    (sekali). Diterapkan ke dev `wazap_db` pada 2026-11-19.
-   Tes: `test/migrator.test.ts`, `test/rls.test.ts` (lihat
    BACKEND_PROGRESS). Rollback: forward-fix; dev `DROP SCHEMA gateway
    CASCADE`.
-   Catatan: migrasi prototipe lama dipindah ke
    `src/database/legacy/001_initial_schema.sql` (schema `public`, tetap
    dijalankan idempoten sampai dihapus di Fase C).

### 0002 --- `backend/src/database/migrations/0002_sessions_engines.sql`

-   Tabel: engine_nodes, wa_sessions, wa_session_events, session_leases,
    session_credentials; fungsi `is_platform()`, `enforce_fencing_monotonic()`;
    RLS ENABLE+FORCE; unique parsial nama/nomor.
-   Tidak ada aksi manual tambahan. Diterapkan ke dev `wazap_db` (schema
    `gateway`) 2026-11-19, dijalankan dua kali (idempoten).
-   Tes: `test/engine.test.ts`, `test/sessions.test.ts`, `test/lifecycle.test.ts`.
-   Rollback: forward-fix; dev saja `DROP SCHEMA gateway CASCADE`.

### 0003 --- `backend/src/database/migrations/0003_session_auth_state.sql`

-   Tabel: session_auth_state, session_qr; RLS ENABLE+FORCE (auth state
    platform-only; QR: SELECT tenant, tulis platform).
-   Aksi manual: set `CREDENTIAL_ENCRYPTION_KEYS` (`openssl rand -base64 32`,
    format `1:<base64>`). **Simpan master key di luar repo; tanpa key auth state
    tidak dapat dibaca.**
-   Diterapkan ke dev `wazap_db` (schema `gateway`) 2026-11-19, dijalankan dua
    kali (idempoten). Migrasi legacy (`public`) tidak lagi dijalankan; tabel
    `public.*` prototipe tetap ada (tidak dihapus otomatis).
-   Tes: `test/auth-store.test.ts`, `test/engine-runtime.test.ts`.
-   Rollback: forward-fix; dev `DROP TABLE session_qr, session_auth_state`.

### 0004 --- `backend/src/database/migrations/0004_message_queue.sql`

-   Tabel: message_queue, message_attempts; fungsi/trigger append-only
    attempts; RLS ENABLE+FORCE; kebijakan SELECT platform pada `tenant_settings`.
-   Tidak ada aksi manual. Diterapkan ke dev `wazap_db` (schema `gateway`)
    2026-11-19 lewat start server (idempoten pada start berikutnya).
-   Tes: `test/messages.test.ts` (20).
-   Rollback: forward-fix; dev `DROP TABLE message_attempts, message_queue;
    DROP POLICY tenant_settings_platform_select ON tenant_settings`.

### 0005 --- `backend/src/database/migrations/0005_outbox_webhooks.sql`

-   Tabel: outbox_events, webhook_endpoints, webhook_deliveries,
    webhook_delivery_attempts; trigger `outbox_from_session_event` (pada
    `wa_session_events`) dan `outbox_from_message_status` (pada
    `message_queue`); RLS ENABLE+FORCE (outbox: tenant hanya INSERT, baca/ubah/hapus
    platform; endpoint/delivery: tenant+platform; attempt: tenant SELECT, platform INSERT).
-   Tidak ada aksi manual (webhook butuh `CREDENTIAL_ENCRYPTION_KEYS`).
    Diterapkan ke dev `wazap_db` (schema `gateway`) 2026-11-19 lewat restart server.
-   Tes: `test/webhooks.test.ts` (20).
-   Rollback: forward-fix; dev `DROP TABLE webhook_delivery_attempts,
    webhook_deliveries, webhook_endpoints, outbox_events` + drop trigger.

### 0006 --- `backend/src/database/migrations/0006_chats_messages.sql`

-   Tabel: wa_chats, wa_messages; trigger `mirror_outbound_message` (cermin
    SENT/DELIVERED/READ) dan `outbox_from_incoming` (event `message.incoming`);
    index provider id pada `message_queue`; RLS (tenant SELECT, tulis platform).
-   Tidak ada aksi manual. Diterapkan ke dev 2026-11-19.
-   Tes: `test/inbox.test.ts` (9).
-   Rollback: forward-fix; dev `DROP TABLE wa_messages, wa_chats`.

### 0007 --- `backend/src/database/migrations/0007_media_messages.sql`

-   `message_queue.message_type` diperluas (image/video/audio/document); CHECK
    bentuk payload; trigger cermin memakai tipe & caption.
-   Tidak ada aksi manual. Diterapkan ke dev 2026-11-19.
-   Tes: `test/media.test.ts` (13).

### 0008 --- `backend/src/database/migrations/0008_retention.sql`

-   Kolom `message_queue.content_purged_at`; CHECK `recipient` mengizinkan bentuk
    termasker (`****1234`); CHECK konsistensi purge; index parsial penyapuan.
-   Tidak ada aksi manual. Diterapkan ke dev 2026-11-19.
-   Tes: `test/retention.test.ts` (7).
-   Catatan: setelah purge, nomor penerima pada baris antrean tidak dapat dipulihkan.

### 0009 --- `backend/src/database/migrations/0009_webhook_breaker.sql`

-   Kolom `webhook_endpoints.consecutive_failures`, `disabled_at`, `disabled_reason`; CHECK `disabled_at` hanya bila `active=false`.
-   Tidak ada aksi manual. Diterapkan ke dev 2026-11-19.
-   Tes: `test/webhook-breaker.test.ts` (4).

### 0010 --- `backend/src/database/migrations/0010_outbox_index.sql`

-   Ganti indeks parsial `idx_outbox_dispatched` dengan komposit `idx_outbox_status_dispatched (status, dispatched_at)`
    (penyapu retensi outbox: ~100 ms Seq Scan+Sort => ~0,6 ms Index Scan pada 200k baris).
-   Tidak ada aksi manual. Diterapkan ke dev 2026-11-19. Tes: `npm run test:perf`.
-   Catatan operasional: pada tabel `outbox_events` sangat besar, `CREATE INDEX` mengunci tulis selama pembuatan; di produksi
    pertimbangkan `CREATE INDEX CONCURRENTLY` di luar transaksi migrasi.

### 0011 --- `backend/src/database/migrations/0011_team_usage.sql`

-   `tenant_memberships.member_email` (+ backfill dari `users` dengan mematikan FORCE RLS sebentar di dalam transaksi migrasi); `tenant_settings.max_members`
    (default 10); tabel `tenant_invitations` (hanya hash token) dengan RLS; kebijakan INSERT `memberships_insert_invited`; indeks `idx_wa_messages_tenant_in`.
-   Tidak ada aksi manual. Diterapkan ke dev saat server restart berikutnya (idempoten). **Catatan produksi:** backfill membutuhkan pemilik tabel (role migrator);
    `ALTER TABLE ... NO FORCE` membutuhkan kepemilikan.
-   Tes: `test/team.test.ts` (10), `test/usage.test.ts` (9), `test/security.test.ts` (cakupan RLS otomatis), `npm run test:perf`.

### 0012 --- `backend/src/database/migrations/0012_audit_logs.sql`

-   Tabel `audit_logs` (append-only: trigger melarang UPDATE; DELETE hanya platform/cascade; RLS: tenant SELECT/INSERT, platform SELECT/DELETE, tanpa kebijakan UPDATE) + kebijakan
    INSERT `audit_insert_accept`. Indeks `(tenant_id, created_at DESC, id DESC)`, `(tenant_id, action, created_at DESC)`, `(created_at)`.
-   Diterapkan ke dev 2026-11-19. Tes: `test/audit.test.ts`, `test/security.test.ts` (cakupan RLS), `npm run test:perf`.

### 0013 --- `backend/src/database/migrations/0013_audit_accept_policy.sql`

-   Memperketat `audit_insert_accept`: selain token, email akun pencatat harus sama dengan email undangan (cegah pemegang token memalsukan catatan "undangan diterima").
    Migrasi baru karena 0012 sudah diterapkan (migrasi lama tidak boleh diedit). Tes: `test/audit.test.ts`.

### 0014 --- `backend/src/database/migrations/0014_join_requests.sql`

-   Tabel `tenant_join_codes` (satu kode aktif per tenant; hanya `code_hash`; `tenant_name` disalin untuk pemohon) dan `tenant_join_requests` (PENDING/APPROVED/REJECTED, `expires_at`, unik PENDING per tenant+pengguna). RLS ENABLE+FORCE, tanpa akses platform.
-   Kebijakan: pemohon membaca kode hanya lewat `app.join_hash`; membuat permintaan hanya dengan kode valid + email akunnya; menutup permintaan kedaluwarsa miliknya; memutuskan hanya lewat konteks tenant. `audit_logs.target_type` diperluas (`join_request`, `join_code`). ADR-036. Tes: `test/join.test.ts`.

### 0015 --- `backend/src/database/migrations/0015_join_queue_retention.sql`

-   Kebijakan `join_requests_queue_count` (SELECT: PENDING yang berlaku milik tenant pemilik kode di `app.join_hash`, hanya untuk menghitung antrean), kebijakan platform SELECT/DELETE untuk retensi, dan indeks `idx_join_requests_created`. ADR-036. Tes: `test/join.test.ts`.

### 0016 --- `backend/src/database/migrations/0016_account_management.sql`

-   `users`: `recovery_hash`, `token_version`, `password_changed_at`. `audit_logs.target_type` diperluas (`account`, `api_key`, `session`, `tenant`).
-   Kebijakan `memberships_sync_email` + trigger `tenant_memberships_guard` (sinkronisasi `member_email` lintas tenant saat ganti email; peran/status tidak dapat diubah di luar tenant aktif).
-   Kebijakan platform `tenants_platform_select` dan `tenants_platform_delete` (hanya status DELETED) untuk retensi workspace terhapus. ADR-037. Tes: `test/account.test.ts`.

### 0017 --- `backend/src/database/migrations/0017_recovery_codes_restore_audit.sql`

-   Kebijakan audit `audit_insert_reset` (reset kata sandi ke setiap workspace anggota) dan `audit_insert_join_request` (kode workspace valid). `tenants.deleted_at` (+ CHECK status DELETED) untuk masa tunggu pemulihan dan retensi.
-   Tabel `user_recovery_codes` (8 kode sekali pakai per pengguna; RLS pemilik, tanpa platform); `users.recovery_hash` dipindahkan ke tabel itu lalu dihapus; `users.recovery_confirmed_at`. ADR-037 (addendum). Teruji di staging dengan data dari 0016. Tes: `test/account.test.ts`.

### 0018 --- `backend/src/database/migrations/0018_chat_identity.sql`

-   `wa_chats.lid_jid` + indeks unik parsial `(session_id, lid_jid)` dan indeks `(session_id, contact_phone)`. Fungsi `resolve_chat(tenant, session, jid, phone, name, at)`: satu aturan identitas chat (JID nomor vs `@lid`), menggabungkan chat ganda tanpa kehilangan pesan, diserialkan kunci advisory. Trigger `mirror_outbound_message` (versi 0007) kini memakai fungsi itu.
-   Perbaikan data: blok `DO` menggabungkan duplikat yang sudah ada (konteks platform hanya di transaksi migrasi). Terbukti pada data staging: 2 chat (nomor dan LID) menjadi 1 dengan 4 pesan utuh. ADR-041. Tes: `test/chat-identity.test.ts`.

### 0019 --- `backend/src/database/migrations/0019_data_export.sql`

-   Indeks `idx_wa_messages_tenant_time (tenant_id, occurred_at, id)` dan `idx_message_queue_tenant_time (tenant_id, created_at, id)` untuk ekspor keyset (indeks antrean lama berurutan `created_at DESC` sehingga tidak cocok). `audit_logs.target_type` menerima `export` (aksi `data.exported` sudah sesuai pola CHECK aksi). ADR-048. Tes: `test/export.test.ts`, `test/perf/export.perf.ts` (EXPLAIN memakai indeks; mutasi tanpa indeks gagal).

## 0020_alerts (2026-11-20)

`alert_channels` (target terenkripsi), `alert_rules`, `alert_deliveries` (UNIQUE idempotensi), semua RLS ENABLE+FORCE; indeks evaluator pada `wa_session_events` dan `message_queue`; `audit_logs.target_type` ditambah `alert_channel` dan `alert_rule`. Tidak mengubah migrasi lama.

## 0021_remove_admin_role (2026-11-21)

Peran `ADMIN` dihapus (ADR-053). Konversi data `ADMIN` -> `MEMBER` pada `tenant_memberships.role`, `tenant_invitations.role`, `tenant_join_requests.decided_role`; CHECK lama (nama otomatis, ditemukan lewat `pg_constraint`) dibuang dan diganti `chk_memberships_role`, `chk_invitations_role`, `chk_join_requests_decided_role` (OWNER/MEMBER/VIEWER). Karena FORCE RLS dan trigger penjaga `trg_tenant_memberships_guard` (0016) menolak/menyembunyikan UPDATE lintas tenant dari migrasi, FORCE dan trigger dimatikan hanya untuk konversi dalam satu transaksi migrasi lalu dihidupkan kembali sebelum COMMIT (tes memastikan keduanya aktif lagi). Riwayat audit tidak diubah. Tidak dapat dibatalkan otomatis (ADMIN lama tidak dapat dipulihkan dari MEMBER); pemulihan hanya dari cadangan.

## 0022_platform_admin (2026-11-21)

`platform_admins` (rahasia TOTP terenkripsi, kode pemulihan ter-hash, penghitung gagal dan kunci), `platform_defaults` (satu baris kuota bawaan; dibaca konteks terautentikasi, ditulis platform), `platform_audit_logs` (append-only; trigger UPDATE/DELETE/TRUNCATE), kolom `tenants.suspended_at` dan `wa_sessions.resume_connect`, serta kebijakan platform sempit pada `tenants` (UPDATE), `tenant_settings` (ALL), `tenant_memberships` dan `api_keys` (SELECT), `audit_logs` (INSERT). Semua tabel baru RLS ENABLE+FORCE. Baris awal `platform_defaults` dibuat sebelum FORCE. Tidak ada konversi data.

## 0023_api_key_retention (2026-11-22)

Kebijakan `api_keys_platform_delete_revoked`: konteks platform (penyapu retensi) boleh MENGHAPUS baris `api_keys` hanya bila `revoked_at IS NOT NULL` (`USING (is_platform() AND revoked_at IS NOT NULL)`); kunci aktif tidak dapat dihapus lewat jalur ini. Tidak ada INSERT/UPDATE platform baru. Backward-compatible; tanpa perubahan data.

## 0024_registration_approval (2026-11-22)

`tenants.status` CHECK diperluas menjadi `PENDING|ACTIVE|SUSPENDED|DELETED|REJECTED` (constraint `tenants_status_check` diganti); kolom `tenants.decided_at` (waktu keputusan setuju/tolak terakhir); indeks parsial `idx_tenants_pending`. Kebijakan RLS tidak berubah (platform sudah boleh SELECT/UPDATE `tenants`). Backward-compatible: baris lama tidak berubah.

## 0025_media_library (2026-12-02)

Tabel `media_files` (metadata berkas pustaka media: `kind`, `mimetype`, `filename`, `size_bytes`, `sha256`, pembuat; RLS ENABLE+FORCE; kebijakan tenant SELECT/INSERT/DELETE, tanpa UPDATE; platform SELECT hanya untuk agregat pemakaian), kolom kuota `tenant_settings.max_storage_mb` dan `platform_defaults.max_storage_mb` (bawaan 100), dan CHECK `message_queue_payload_shape` diperluas: pesan media boleh memuat `url` ATAU `media_id`. Isi berkas ada di sistem berkas (`MEDIA_STORAGE_DIR`), bukan di basis data sehingga TIDAK ikut cadangan database. Backward-compatible.

## 0026_groups (2026-12-07, ADR-067)

Tabel `wa_groups` (RLS ENABLE+FORCE); `wa_chats.group_id`; `wa_messages.sender_name/sender_phone`; `wa_sessions.groups_sync_requested_at/groups_synced_at/groups_sync_error`; trigger `outbox_from_incoming` membedakan grup; jenis target audit `group`. Hanya menambah: aman untuk data yang ada.

## 0027_group_send (2026-12-07, ADR-067)

`message_queue.recipient` boleh NULL, kolom `group_id` (CHECK tepat satu tujuan); `wa_groups.is_admin`; trigger cermin keluar dan event status mengenal grup; mematikan/meninggalkan grup menggagalkan pesan antre. Data lama tidak berubah. Mundur ke kode sebelumnya setelah ada pesan grup antre tidak didukung (job tanpa nomor).

## 0028_group_members (2026-12-20, ADR-068)

Tabel `wa_group_members` (RLS ENABLE+FORCE; tenant SELECT/DELETE, tulis hanya platform/engine): `group_id` (FK cascade ke `wa_groups`), `member_jid`, `lid_jid`, `phone` (boleh NULL), `name`, `is_admin`; unik `(group_id, member_jid)`; CHECK `phone` atau `lid_jid` terisi. Hanya menambah tabel: aman untuk data yang ada; mundur ke kode sebelumnya membiarkan tabel tak terpakai.

## 0029_blasting (2026-12-20, ADR-069)

Tabel `blast_templates` (teks atau media; FK komposit ke `media_files` dengan `ON DELETE RESTRICT`), `blast_settings` (satu baris per tenant), `blast_campaigns` (snapshot pengaturan, status, penghitung, `session_state` jsonb) dan `blast_recipients` (kolom urutan `seq` identity = urutan kirim; unik `(campaign_id, phone)`, cascade dari kampanye, `queue_job_id` ke `message_queue` `SET NULL`). RLS ENABLE+FORCE dengan kebijakan tenant (platform/engine juga boleh, untuk dispatcher). Batas di basis data: jeda minimal 10 detik, maks >= min dan <= 3600, jendela `HH:MM`, batas harian 1-1000, batas kampanye 1-2000. Jenis target audit `blast_template`, `blast_settings`, `blast_campaign`. Hanya menambah: aman untuk data yang ada; mundur ke kode sebelumnya membiarkan tabel tak terpakai.

## 0030_blast_retry (2026-12-28, ADR-069)

`blast_recipients.attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0)`. Dipakai fitur kirim ulang penerima gagal: kunci idempotensi dispatcher menjadi `blast:<kampanye>:<penerima>:a<attempt>` bila `attempt > 0` (percobaan pertama tetap memakai kunci lama), agar job baru dibuat dan job lama yang gagal tidak dipakai ulang. Aditif dan aman diulang; tanpa perubahan kebijakan RLS.

## 0031_blast_optout (2026-12-28, ADR-070)

Tabel `blast_optouts` (RLS ENABLE+FORCE; `tenant_id`, `phone`, `source` KEYWORD/MANUAL, `keyword`, unik `(tenant_id, phone)`). Kolom `blast_settings.optout_keywords text[]` (bawaan STOP/BERHENTI/UNSUBSCRIBE, 1–10 kata), `blast_settings.optout_hint` dan `blast_campaigns.optout_hint` (catatan akhir pesan, maks 200). `audit_logs.target_type` ditambah `blast_optout`. Aman dijalankan pada data yang ada (hanya penambahan).

## 0032_blast_schedule (2026-12-28, ADR-070)

`blast_campaigns.status` ditambah `SCHEDULED`; kolom `scheduled_at timestamptz` dengan CHECK `(status = 'SCHEDULED') = (scheduled_at IS NOT NULL)`; indeks parsial `(scheduled_at) WHERE status = 'SCHEDULED'`. Dispatcher mengubah SCHEDULED yang jatuh tempo menjadi RUNNING. Aman pada data yang ada (semua baris lama bukan SCHEDULED, `scheduled_at` NULL).

## 0033_blast_warmup_weights (2026-12-28, ADR-070)

`blast_settings` dan `blast_campaigns` ditambah `warmup_enabled boolean DEFAULT false`, `warmup_start_per_day integer DEFAULT 20` (CHECK 1-1000), `warmup_step_per_day integer DEFAULT 10` (CHECK 1-500); `blast_campaigns.template_weights jsonb DEFAULT '{}'` (CHECK objek); indeks parsial `idx_blast_recipients_sender (tenant_id, assigned_session_id, processed_at) WHERE processed_at IS NOT NULL`. Aman pada data yang ada (semua bawaan = perilaku lama: warm-up mati, bobot kosong = merata). Rilis: jalankan `backup-run.sh` sebelum `release.sh`.

## 0034_blast_sender_days (2026-12-28, ADR-070)

Tabel `blast_sender_days (tenant_id, session_id, day date, sent int)`, PRIMARY KEY `(tenant_id, session_id, day)`, FK komposit ke `wa_sessions` (ON DELETE CASCADE), RLS ENABLE+FORCE. Terisi dari `blast_recipients` yang berstatus QUEUED/SENT dikelompokkan per nomor pengirim dan hari kalender zona kampanye. Dispatcher menambah hitungan saat pesan diantre; warm-up membaca hari pertama dan hitungan hari ini dari sini, sehingga menghapus kampanye atau kirim ulang tidak mereset riwayat. Aman pada data yang ada. Rilis: jalankan `backup-run.sh` sebelum `release.sh`.

## 0035_blast_recipient_message (2026-12-31, ADR-070)

Kolom `blast_recipients.message_body text` (NULL, CHECK 1-4096 karakter): teks pesan khusus penerima dari kolom `pesan` pada impor CSV. NULL = dispatcher memakai teks template; media selalu dari template kampanye. Aman pada data yang ada (semua NULL). Rilis: jalankan `backup-run.sh` sebelum `release.sh`.

## 0036_blast_own_content (2026-12-31, ADR-070)

`blast_campaigns`: cek `template_ids` minimal satu dicabut; kolom baru `own_content boolean NOT NULL DEFAULT false`, `media_id uuid` (FK `media_files` ON DELETE SET NULL), `fallback_body text` (1-4096). CHECK baru: mode CSV (`own_content`) = `template_ids` kosong; mode template = minimal satu template tanpa `media_id`/`fallback_body`. Data lama semuanya `own_content = false`, jadi aman. Rilis: jalankan `backup-run.sh` sebelum `release.sh`.
