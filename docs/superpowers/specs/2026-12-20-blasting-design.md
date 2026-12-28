# Spesifikasi Teknis: Fitur Blasting Multi-Sesi & Template Acak (Usulan ADR-069)

- **Tanggal:** 2026-12-20
- **Status Spesifikasi:** `APPROVED` (Disetujui pemilik produk 2026-12-20; ADR-069)
- **Dokumen Pelacak Progres:** `docs/superpowers/plans/2026-12-20-blasting-plan.md`

---

## 1. Tujuan & Ruang Lingkup

Menambahkan fitur **Blasting Pesan & Media** ke WAZAP dengan kemampuan:
1. Menyimpan beberapa **template pesan** (teks saja atau media dari Pustaka Media + caption, dengan variabel personalisasi `{{name}}` dan `{{phone}}`).
2. Memilih **template secara acak** untuk setiap penerima dari **2 sumber**: daftar **kontak tersimpan di WAZAP** (`contactsCte`, termasuk anggota grup bernomor telepon) dan/atau **input/tempel daftar nomor manual**.
3. Menerapkan **jeda pengiriman acak** (`delay_min_sec` – `delay_max_sec`, minimal **10 detik**, bawaan **10–60 detik**) per nomor pengirim.
4. Menegakkan **batasan jumlah kirim** (maks pesan per nomor pengirim per hari dan maks penerima per kampanye) serta **jam operasional pengiriman otomatis (*quiet hours*)** (mis. `08:00–20:00` di zona waktu terpilih, bawaan `Asia/Jakarta`; otomatis berhenti sementara di luar jam tersebut dan otomatis lanjut saat masuk jam kirim).
5. Mengirim melalui **lebih dari 1 nomor pengirim** (`wa_sessions` terpilih) dengan strategi `ROUND_ROBIN` atau `RANDOM`.
6. Menyimpan seluruh konfigurasi di atas dalam **Pengaturan Blasting** per workspace agar bisa digunakan ulang.

> **Risiko & Kepatuhan:** WAZAP menggunakan Baileys (WhatsApp Web tidak resmi). Variasi template, jeda acak, rotasi nomor, dan batas kirim hanya mengurangi pola massal—**tidak menjamin bebas blokir** jika penerima melaporkan pesan sebagai spam.

---

## 2. Arsitektur & Alur Eksekusi

Fitur ini menggunakan **Blast Dispatcher** bertahap (background poller ringan di dalam proses engine/worker yang sudah ada), bukan memasukkan seluruh target ke `message_queue` sekaligus:

1. **Dashboard (`/blast`)** mengelola Template, Pengaturan Blasting, dan Kampanye melalui REST API `/api/v1/blast/*`.
2. Saat kampanye berstatus `RUNNING`, **Blast Dispatcher** berjalan periodik (tiap 2–3 detik):
   - Mengambil kampanye `RUNNING` milik tenant `ACTIVE` (`FOR UPDATE SKIP LOCKED`).
   - Memeriksa **jam operasional (*quiet hours*)**: bila `quiet_hours_enabled = true` dan waktu lokal sekarang pada `timezone` berada di luar `[send_window_start, send_window_end)`, kampanye tetap `RUNNING` namun pengiriman ditunda otomatis hingga masuk jendela waktu berikutnya.
   - Memeriksa batas total kampanye (`max_send_limit`).
   - Menyaring `session_ids` yang berstatus `CONNECTED`, belum menyentuh `max_per_session_per_day`, dan telah melewati `next_send_at`.
   - Memilih 1 sesi pengirim (`ROUND_ROBIN` / `RANDOM`) dan 1 template aktif secara acak (`crypto.randomInt`).
   - Merender `{{name}}` / `{{phone}}`, lalu mengantrekan 1 pekerjaan ke `message_queue` via `messages.send()` (teks) atau `messages.sendMedia()` (media dengan `media_id`) memakai `idempotencyKey = "blast:${campaignId}:${recipientId}"`.
   - Menghitung `next_send_at = now() + randomInt(delay_min_sec, delay_max_sec + 1)` khusus untuk sesi pengirim terpilih.
3. **Engine WhatsApp existing** mengeksekusi `message_queue` seperti biasa (tetap mematuhi `messages_per_minute`, retensi 30 hari, dan pemblokiran tenant `SUSPENDED`).
4. Status akhir (`SENT`/`FAILED`) disinkronkan kembali ke `blast_recipients` dan counter `blast_campaigns`.

### Keunggulan Dispatcher Bertahap
- **Pause / Resume / Cancel instan** tanpa harus membatalkan ribuan job di `message_queue`.
- **Failover otomatis**: bila 1 nomor pengirim terputus (`DISCONNECTED`), pengiriman tetap berjalan lewat nomor lain yang masih `CONNECTED`. Jika semua nomor terputus -> kampanye otomatis `PAUSED` (`ALL_SESSIONS_DISCONNECTED`).
- **Jeda acak independen per nomor pengirim**: beberapa nomor pengirim dapat mengirim paralel sambil tetap menjaga jeda aman masing-masing.

---

## 3. Skema Database (`backend/src/database/migrations/0029_blasting.sql`)

Semua tabel memakai `tenant_id UUID NOT NULL REFERENCES tenants(id)` dan **Row-Level Security (RLS)** dengan kebijakan `tenant_id = current_setting('app.tenant_id', true)::uuid`.

### 3.1 `blast_templates`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `name TEXT NOT NULL` (1–120 karakter)
- `message_type TEXT NOT NULL CHECK (message_type IN ('TEXT','MEDIA'))`
- `body TEXT` (teks atau caption; wajib untuk `TEXT`, opsional untuk `MEDIA`)
- `media_id UUID REFERENCES media_files(id) ON DELETE RESTRICT` (wajib untuk `MEDIA`, `NULL` untuk `TEXT`)
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`
- `created_by UUID`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.2 `blast_settings`
- `tenant_id UUID PRIMARY KEY REFERENCES tenants(id)`
- `session_ids UUID[] NOT NULL DEFAULT '{}'`
- `template_ids UUID[] NOT NULL DEFAULT '{}'`
- `sender_strategy TEXT NOT NULL DEFAULT 'ROUND_ROBIN' CHECK (sender_strategy IN ('ROUND_ROBIN','RANDOM'))`
- `delay_min_sec INT NOT NULL DEFAULT 10 CHECK (delay_min_sec >= 10)`
- `delay_max_sec INT NOT NULL DEFAULT 60 CHECK (delay_max_sec >= delay_min_sec AND delay_max_sec <= 3600)`
- `max_per_session_per_day INT NOT NULL DEFAULT 100 CHECK (max_per_session_per_day BETWEEN 1 AND 1000)`
- `max_recipients_per_campaign INT NOT NULL DEFAULT 200 CHECK (max_recipients_per_campaign BETWEEN 1 AND 2000)`
- `quiet_hours_enabled BOOLEAN NOT NULL DEFAULT TRUE`
- `send_window_start TEXT NOT NULL DEFAULT '08:00'` (format `HH:MM`)
- `send_window_end TEXT NOT NULL DEFAULT '20:00'` (format `HH:MM`)
- `timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta'` (nama zona waktu IANA valid)
- `updated_by UUID`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.3 `blast_campaigns`
Menyimpan *snapshot* pengaturan saat kampanye dibuat agar perubahan `blast_settings` tidak memengaruhi kampanye berjalan.
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `name TEXT NOT NULL`
- `status TEXT NOT NULL CHECK (status IN ('DRAFT','RUNNING','PAUSED','COMPLETED','CANCELLED','FAILED'))`
- `session_ids UUID[] NOT NULL`
- `template_ids UUID[] NOT NULL`
- `sender_strategy TEXT NOT NULL`
- `delay_min_sec INT NOT NULL`
- `delay_max_sec INT NOT NULL`
- `max_per_session_per_day INT NOT NULL`
- `max_send_limit INT NOT NULL`
- `quiet_hours_enabled BOOLEAN NOT NULL DEFAULT TRUE`
- `send_window_start TEXT NOT NULL DEFAULT '08:00'`
- `send_window_end TEXT NOT NULL DEFAULT '20:00'`
- `timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta'`
- `session_state JSONB NOT NULL DEFAULT '{}'` (`{ rr_index, sessions: { [id]: { next_send_at, sent_today, day_key } } }`)
- `total_recipients INT NOT NULL DEFAULT 0`
- `queued_count INT NOT NULL DEFAULT 0`
- `sent_count INT NOT NULL DEFAULT 0`
- `failed_count INT NOT NULL DEFAULT 0`
- `skipped_count INT NOT NULL DEFAULT 0`
- `pause_reason TEXT`
- `created_by UUID`
- `started_at TIMESTAMPTZ`, `completed_at TIMESTAMPTZ`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.4 `blast_recipients`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `campaign_id UUID NOT NULL REFERENCES blast_campaigns(id) ON DELETE CASCADE`
- `phone TEXT NOT NULL` (`UNIQUE (campaign_id, phone)`)
- `contact_name TEXT`
- `status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','QUEUED','SENT','FAILED','SKIPPED'))`
- `assigned_session_id UUID`
- `assigned_template_id UUID`
- `queue_job_id UUID REFERENCES message_queue(id) ON DELETE SET NULL`
- `error_code TEXT`
- `processed_at TIMESTAMPTZ`

---

## 4. Integrasi Modul Existing

1. **Kontak (`contactsCte`, ADR-068) & Input Manual:** Target dapat berasal dari `GET /api/v1/contacts` (termasuk anggota grup bernomor telepon; kontak *LID-only* otomatis dilewati dengan keterangan jumlah yang dilewati) **dan/atau** input/tempel daftar nomor manual (dipisahkan baris baru/koma, opsional `nomor,nama`, dinormalisasi ke E.164 dan dideduplikasi).
2. **Pustaka Media (`media.service.ts`):** Pengecekan `409 MEDIA_IN_USE` di bawah `mediaLock` diperluas untuk menolak penghapusan media yang sedang dipakai `blast_templates` atau `blast_campaigns` (`RUNNING`/`PAUSED`).
3. **RBAC (`guard.ts`):** `OWNER` dan `MEMBER` boleh buat/ubah/jalankan blasting (`messages:send`); `VIEWER` hanya baca (`messages:read`).
4. **Audit Log (`audit.ts` & `AuditLogsPage.tsx`):** Aksi baru: `blast.settings_updated`, `blast.campaign_started`, `blast.campaign_paused`, `blast.campaign_cancelled`.
5. **Tenant Suspended:** Dispatcher hanya memproses kampanye milik tenant berstatus `ACTIVE`.

---

## 5. Kontrak REST API (`/api/v1/blast/*`)

| Method & Path | Scope / Role | Keterangan |
|---|---|---|
| `GET /api/v1/blast/templates` | `messages:read` (ALL) | Daftar template pesan (teks & media) |
| `POST /api/v1/blast/templates` | `messages:send` (OWNER, MEMBER) | Buat template baru |
| `PATCH /api/v1/blast/templates/:id` | `messages:send` (OWNER, MEMBER) | Ubah template |
| `DELETE /api/v1/blast/templates/:id` | `messages:send` (OWNER, MEMBER) | Hapus template (`409` jika dipakai kampanye aktif) |
| `GET /api/v1/blast/settings` | `messages:read` (ALL) | Ambil pengaturan blasting tersimpan |
| `PUT /api/v1/blast/settings` | `messages:send` (OWNER, MEMBER) | Simpan pengaturan blasting workspace |
| `GET /api/v1/blast/campaigns` | `messages:read` (ALL) | Daftar kampanye + ringkasan counter (paginasi) |
| `POST /api/v1/blast/campaigns` | `messages:send` (OWNER, MEMBER) | Buat kampanye (penerima + snapshot pengaturan) |
| `GET /api/v1/blast/campaigns/:id` | `messages:read` (ALL) | Detail kampanye + daftar penerima (paginasi) |
| `POST /api/v1/blast/campaigns/:id/start` | `messages:send` (OWNER, MEMBER) | Mulai / lanjutkan kampanye |
| `POST /api/v1/blast/campaigns/:id/pause` | `messages:send` (OWNER, MEMBER) | Jeda kampanye |
| `POST /api/v1/blast/campaigns/:id/cancel` | `messages:send` (OWNER, MEMBER) | Batalkan kampanye |

---

## 5.1 Bentuk Data (KONTRAK FINAL untuk frontend dan backend)

Semua respons memakai amplop yang sama dengan endpoint lain: `{ "success": true, "data": ..., "meta": ... }`; galat `{ "success": false, "error": { "code", "message", "details" }, "request_id" }`. Nama field `snake_case`. Waktu ISO 8601 UTC. Daftar memakai `?page=&page_size=` dan `meta: { page, page_size, total }`.

**Template** `{ id, name, message_type: 'TEXT'|'MEDIA', body: string|null, media_id: uuid|null, is_active: boolean, created_at, updated_at }`
- `POST` body: `{ name (1-120), message_type, body?, media_id?, is_active? }`. TEXT wajib `body` (maks 4096) tanpa `media_id`; MEDIA wajib `media_id` (milik workspace), `body` = caption opsional. `message_type` tidak dapat diubah lewat `PATCH`.
- `PATCH` body: sebagian dari `{ name, body, media_id, is_active }`.
- `DELETE` -> `{ id, deleted: true }`; `409 TEMPLATE_IN_USE` bila dipakai kampanye `RUNNING`/`PAUSED`; template yang masih ada di pengaturan tersimpan otomatis dilepas dari daftar itu.
- Variabel di `body`: `{{name}}` (nama kontak; kosong -> "" dengan spasi ganda dirapikan) dan `{{phone}}`.

**Pengaturan** `{ session_ids: uuid[], template_ids: uuid[], sender_strategy: 'ROUND_ROBIN'|'RANDOM', delay_min_sec, delay_max_sec, max_per_session_per_day, max_recipients_per_campaign, quiet_hours_enabled, send_window_start: 'HH:MM', send_window_end: 'HH:MM', timezone, updated_at: string|null }`
- `GET` tanpa data tersimpan mengembalikan nilai bawaan (`updated_at: null`): `[]`, `[]`, `ROUND_ROBIN`, 10, 60, 100, 200, true, `08:00`, `20:00`, `Asia/Jakarta`.
- `PUT` mengganti seluruh pengaturan (semua field kecuali `updated_at`). Batas: `delay_min_sec >= 10`, `delay_max_sec` antara min dan 3600, `max_per_session_per_day` 1-1000, `max_recipients_per_campaign` 1-2000, `timezone` nama IANA valid, `send_window_start != send_window_end`. `session_ids`/`template_ids` harus milik workspace (`422 SESSION_NOT_FOUND` / `422 TEMPLATE_NOT_FOUND`).

**Kampanye** `{ id, name, status: 'DRAFT'|'RUNNING'|'PAUSED'|'COMPLETED'|'CANCELLED'|'FAILED', session_ids, template_ids, sender_strategy, delay_min_sec, delay_max_sec, max_per_session_per_day, max_send_limit, quiet_hours_enabled, send_window_start, send_window_end, timezone, total_recipients, queued_count, sent_count, failed_count, skipped_count, pause_reason: null|'USER'|'ALL_SESSIONS_DISCONNECTED'|'DAILY_LIMIT_REACHED'|'NO_ACTIVE_TEMPLATE', in_send_window: boolean, started_at, completed_at, created_at, updated_at }`
- `in_send_window` dihitung server: `false` bila `quiet_hours_enabled` dan sekarang di luar jendela (kampanye `RUNNING` tetap `RUNNING`, menunggu jam kirim; UI menampilkan "Di luar jam operasional").
- Progres = `(sent_count + failed_count + skipped_count) / total_recipients`; `queued_count` = sudah diantrekan, belum final.
- `POST /blast/campaigns` body: `{ name, recipients: { all_contacts?: boolean, contacts?: string[], manual?: string }, session_ids?, template_ids?, ...(opsional menimpa pengaturan: sender_strategy, delay_min_sec, delay_max_sec, max_per_session_per_day, max_send_limit, quiet_hours_enabled, send_window_start, send_window_end, timezone) }`. Yang tidak diisi diambil dari pengaturan tersimpan (snapshot). `contacts` = daftar `phone` dari `GET /contacts`; `all_contacts` = semua kontak bernomor; `manual` = teks tempel, satu penerima per baris: `nomor` atau `nomor,nama` (juga `;` atau tab sebagai pemisah nama); baris berisi beberapa nomor dipisah koma dianggap beberapa penerima tanpa nama.
- Respons `201`: kampanye (status `DRAFT`) ditambah `import: { accepted, duplicates, invalid, skipped_lid_only, over_limit }` (jumlah per kategori). `422 NO_RECIPIENTS` bila `accepted = 0`; `422 NO_SENDER_SESSION` / `422 NO_TEMPLATE` bila tidak ada sesi/template terpilih. Penerima melebihi `max_send_limit` tidak ditolak: sisanya dihitung `over_limit` dan tidak dimasukkan.
- Nomor dinormalisasi ke digit E.164 tanpa `+` (mis. `081234567890` -> `6281234567890`, awalan `0` dianggap Indonesia).
- `POST .../start` (DRAFT atau PAUSED -> RUNNING), `.../pause` (RUNNING -> PAUSED, `pause_reason: 'USER'`), `.../cancel` (DRAFT/RUNNING/PAUSED -> CANCELLED; penerima belum diproses menjadi `SKIPPED`): respons = kampanye terbaru. Transisi lain `409 INVALID_STATE`. `start` menolak `409 NO_CONNECTED_SESSION` bila tak satu pun sesi terpilih `CONNECTED`.
- Kampanye `PAUSED` dengan `pause_reason` otomatis (`ALL_SESSIONS_DISCONNECTED`, `NO_ACTIVE_TEMPLATE`; batas harian tidak lagi menjeda, kampanye lanjut sendiri esok harinya) dilanjutkan dengan `start` (tidak lanjut sendiri). Nomor yang sedang tersambung ulang tidak memicu jeda. Penghitung harian per nomor dihitung saat pesan diantrekan, per hari lokal pada `timezone`. Pesan yang sudah masuk antrean tetap diproses setelah `cancel`. Audit tambahan: `blast.template_created|updated|deleted`, `blast.campaign_created`.
- `GET /blast/campaigns/:id?page=&page_size=&status=` -> `data`: daftar penerima `{ id, phone, name, status: 'PENDING'|'QUEUED'|'SENT'|'FAILED'|'SKIPPED', assigned_session_id, assigned_template_id, error_code, processed_at }`; `meta`: `{ page, page_size, total, campaign: Kampanye }`.
- `GET /blast/campaigns` -> `data`: daftar kampanye (terbaru dahulu).

**Izin:** baca `messages:read` (semua peran, termasuk VIEWER); tulis `messages:send` (OWNER dan MEMBER; VIEWER `403`). API key memakai scope yang sama.

---

## 6. Rancangan UI Frontend (`/blast`)

Halaman `frontend/src/pages/BlastPage.tsx` (responsif 360 px & mode gelap) dengan 3 tab:
1. **Kampanye**: Daftar kampanye + progress bar + indikator status jendela kirim (*Di luar jam operasional*) + tombol **Mulai / Jeda / Batalkan** + drawer detail penerima + wizard **Kampanye Baru** (Pilih Kontak Tersimpan dan/atau Tempel Nomor Manual -> Konfirmasi Template, Pengirim & Jam Operasional -> Ringkasan & Peringatan Risiko).
2. **Template Pesan**: CRUD template teks/media, pemilih berkas dari Pustaka Media (atau unggah baru), tombol sisip variabel `{{name}}`.
3. **Pengaturan Blasting**: Multi-pilih nomor pengirim (dengan status koneksi), strategi distribusi (`ROUND_ROBIN`/`RANDOM`), jeda acak min–maks (detik, min 10, bawaan 10–60), batas kirim harian per sesi & batas penerima per kampanye, pengaturan **Jam Operasional Kirim** (aktif/nonaktif, jam mulai–selesai mis. `08:00–20:00`, zona waktu `Asia/Jakarta`), serta template default untuk pengacakan.

---

## 7. Keputusan Terbuka (Sudah Dikonfirmasi 2026-12-20)

- [x] **Batas minimal jeda acak:** Minimal **10 detik**, bawaan **10–60 detik** per nomor pengirim.
- [x] **Jam operasional (*quiet hours*):** **Ya**, aktifkan opsi jam kirim otomatis (bawaan `08:00–20:00` `Asia/Jakarta`; otomatis tunda di luar jam tersebut dan otomatis lanjut saat masuk jam kirim).
- [x] **Sumber penerima v1:** Mendukung **2 sumber sekaligus** — kontak tersimpan di WAZAP (termasuk anggota grup bernomor telepon) **dan** input/tempel daftar nomor manual.
