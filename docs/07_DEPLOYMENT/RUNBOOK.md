# Runbook operasional produksi

> **STATUS (2026-11-20):** disusun dari perilaku yang terbukti di staging (uji ketahanan, uji WhatsApp sungguhan, uji lama, latihan rotasi kunci dan cadangan). Perintah, kode galat, dan teks log di sini diperiksa otomatis (`test/runbook-docs.test.ts`).
> **Belum terbukti:** semua ini di server produksi nyata; ambang alarm final (menunggu uji lama dan rancangan pemantauan); latihan pemulihan penuh pada data produksi (lihat BACKUP_RESTORE.md).

## 0. Yang harus diisi tim sebelum produksi (tidak dapat saya ketahui)
Kontak on-call dan eskalasi, lokasi salinan cadangan (host/lokasi berbeda), domain dan penyedia sertifikat, siapa pemegang kunci master dan salinan offlinenya, ambang alarm final, kebijakan RPO/RTO yang disetujui bisnis.

## 1. Peta sistem

| Komponen | Proses | Health | Catatan |
|---|---|---|---|
| API | `wazap-api` (PM2, `dist/server.js`), `127.0.0.1:$PORT` di belakang Nginx TLS | `GET /health/live` (selalu 200), `GET /health/ready` (503 bila DB mati/sedang shutdown) | **satu instans** (batas laju di memori) |
| Worker (engine WhatsApp, control-plane, webhook, retensi) | `wazap-engine-NN` (PM2, `dist/worker.js`) | `127.0.0.1:$WORKER_HEALTH_PORT/health/ready` (loopback saja) | satu proses per `ENGINE_NODE_NAME` (kunci singleton) |
| Database | PostgreSQL, schema `gateway`, role terpisah migrator/aplikasi | `pg_isready` | RLS `ENABLE`+`FORCE` pada semua tabel |
| Tepi | Nginx TLS | `nginx -t` | X-Forwarded-For HARUS ditimpa; API hanya di loopback |

Log: `pm2 logs <nama>` (JSON pino: `level` 30 info, 40 warn, 50 error, 60 fatal; `reqId`, `proc`). Rahasia tidak pernah dicatat (kredensial, header otorisasi, cookie disamarkan).

## 2. Rutinitas
-   **Harian:** `pm2 list` (tidak ada restart tak terduga), cadangan terakhir sukses (exit 0, berkas baru, checksum), `GET /health/ready` API dan worker, jumlah sesi `CONNECTED` sesuai harapan, tidak ada lonjakan `DEAD` webhook.
-   **Mingguan:** ukuran tabel besar (`session_auth_state`, `message_queue`, `wa_messages`, `outbox_events`, `webhook_deliveries`, `audit_logs`) dan pertumbuhan disk/WAL; sisa masa berlaku sertifikat; log galat level 50+.
-   **Bulanan:** **latihan pemulihan** (BACKUP_RESTORE.md); tinjau Dependabot dan `npm audit`; tinjau pengguna dengan peran OWNER dan API key yang tidak dipakai.
-   **Tahunan / saat dicurigai bocor:** rotasi kunci master (bagian 6) dan `JWT_SECRET`.

## 3. Deploy dan rollback
Urutan (tidak boleh diubah): `git pull` → `npm ci` → `npm run build` → `npm run migrate:prod` (role migrator) → `pm2 restart` worker → `pm2 restart` API → `deploy/staging/bin/verify.sh`-setara (health, login, WebSocket) → pantau 10 menit.
-   Restart worker memutus sesi WhatsApp sekitar 10-15 detik lalu **kembali sendiri tanpa QR** (terbukti 11 dtk); lakukan di jam sepi. `kill_timeout` PM2 harus lebih besar dari `SHUTDOWN_TIMEOUT_MS` (15000).
-   Worker menolak start bila schema belum dimigrasi (jangan mulai worker sebelum `migrate:prod`).
-   **Rollback kode** hanya aman bila migrasi yang baru diterapkan bersifat aditif. Migrasi terapan tidak boleh diubah (CI menolaknya); perubahan destruktif dilakukan dua rilis (tambah, lalu hapus setelah kode lama tidak ada). Rollback skema = migrasi BARU yang membalik, bukan menyunting yang lama.
-   Jangan: `AUTO_MIGRATE=true` di produksi, mode cluster PM2 untuk API, dua worker bernama sama, menjalankan `verify.sh` dari IP yang sama dengan pengguna (menghabiskan kuota login; staging memakai `127.0.0.2`).

## 4. Indikator kesehatan (baseline terukur di staging, satu sesi)
| Indikator | Normal | Perhatikan |
|---|---|---|
| Sisa lease (`session_leases.lease_expires_at`) | 20-29 dtk (TTL 30, pembaruan tiap 10 dtk) | < 10 dtk berulang |
| Heartbeat engine (`engine_nodes.heartbeat_at`) | < 10 dtk | > 30 dtk |
| `session_leases.fencing_token` | stabil | naik tanpa restart/deploy = failover |
| RSS worker / API | ~127 MB / ~135 MB | tren naik terus (kebocoran) |
| Koneksi DB aplikasi | 5-6 (pool maks 10 per proses) | mendekati batas / `idle in transaction` |
Ambang alarm final ditetapkan setelah uji lama selesai dan rancangan pemantauan.

## 5. Playbook insiden
Format: gejala → cek → tindakan → verifikasi → jangan.

### P1. API menjawab 503 `SERVICE_UNAVAILABLE`
**Cek:** `pg_isready`; `GET /health/ready` (503 = DB tak terjangkau); log `DB_CONNECT_TIMEOUT_MS`/`ECONNREFUSED`. **Tindakan:** pulihkan PostgreSQL (disk penuh? `max_connections`? jaringan?). Proses API dan worker **tetap hidup** dan pulih sendiri (koneksi disambung ulang, leader control-plane memilih ulang, realtime mengirim `realtime.resync`). Klien mengulang dengan backoff (`Retry-After: 2`; pengiriman dengan `Idempotency-Key` sama). **Verifikasi:** `/health/ready` 200, sesi `CONNECTED`, antrean berjalan. **Jangan:** me-restart API/worker karena DB mati (tidak perlu, dan memutus sesi); mematikan proses karena `/health/ready` 503.

### P2. Worker crash loop (PM2 restart berulang, exit 1)
Baca log terakhir: 
-   `Schema "gateway" belum dimigrasi (tabel hilang: ...)` → jalankan `npm run migrate:prod`.
-   `Menolak start: role DB tidak aman (DB_ROLE_CHECK=enforce)` → role runtime superuser/`BYPASSRLS`/pemilik schema; pakai `wazap_app` (DB_ROLES.md), jalankan `backend/scripts/verify-db-roles.sh`.
-   `Engine "<nama>" sudah berjalan di proses lain` → dua proses `ENGINE_NODE_NAME` sama; `pm2 list`/`ps` cari yang kedua, beri nama unik. Jangan menghapus kunci advisory manual.
-   `engine: kunci singleton hilang dan tidak dapat direbut kembali` → koneksi DB terputus lama atau proses kedua merebut; worker berhenti rapi (kode 1) agar tidak ada dua pemilik; periksa DB lalu biarkan PM2 memulai ulang.
-   `WORKER_ROLES` salah / `CREDENTIAL_ENCRYPTION_KEYS belum diset` → perbaiki env.
**Jangan** menaikkan `max_restarts` untuk "menyembuhkan" loop; baca penyebabnya. Pasang alarm pada exit 1 berulang.

### P3. Sesi `LOGGED_OUT`
Dicabut dari ponsel (Perangkat tertaut → Keluar) atau oleh WhatsApp. Sistem: `status=LOGGED_OUT`, `desired_state=DISCONNECTED`, kredensial dan auth state **dihapus**, riwayat utuh, tidak ada reconnect berulang. **Tindakan:** pemilik menekan Hubungkan di dashboard dan memindai QR baru. **Jangan** mencoba memulihkan dari cadangan (sesi sudah dicabut di sisi WhatsApp). Lonjakan `LOGGED_OUT` banyak sesi sekaligus = kemungkinan pembatasan oleh WhatsApp: hentikan pengiriman massal, kurangi laju.

### P4. Sesi tidak kembali `CONNECTED` setelah restart/deploy
**Cek:** `GET /sessions/:id/events` (urutan status), `session_leases` (engine pemilik, kedaluwarsa), log worker (`gagal menempatkan sesi`, `gagal memulihkan sesi dengan lease kedaluwarsa`, `auth_state_unavailable`). **Penyebab umum:** control-plane belum menjadi leader (tunggu satu putaran, ~5 dtk), kapasitas engine penuh (`ENGINE_MAX_SESSIONS`), kunci master tidak sama (auth state tidak terbaca → pair ulang), nomor sudah dipakai sesi lain (`duplicate_phone_number`). **Tindakan:** tunggu 1-2 menit; bila `ERROR`, `POST /sessions/:id/reconnect`.

### P5. Dugaan dua pemilik satu sesi / failover tak terduga
Tanda: `fencing_token` naik tanpa deploy, sesi bolak-balik, pesan ganda. Fencing mencegah penulisan persisten oleh pemilik lama, tetapi bukan soket. **Cek:** `engine_nodes` (dua node HEALTHY), `ENGINE_NODE_NAME` ganda, jam server (NTP), jeda DB panjang (lease habis). **Tindakan:** hentikan engine yang tidak seharusnya; pastikan nama node unik; periksa NTP; biarkan lease lama kedaluwarsa (30 dtk). Verifikasi satu `engine_id` memegang sesi.

### P6. Pesan `UNKNOWN` atau `RECONCILIATION_REQUIRED`
Artinya hasil kirim tidak pasti (proses mati saat mengirim). Sistem **tidak** mengirim ulang otomatis (mencegah pesan ganda). **Tindakan:** periksa di ponsel/riwayat chat apakah pesan sampai; bila belum, kirim ulang lewat `POST /messages/:id/retry` dengan `confirm_duplicate_risk: true` (operator menerima risiko ganda). **Jangan** menulis massal status di DB.

### P7. Webhook gagal terus / endpoint dinonaktifkan otomatis
`active=false` dengan `disabled_reason=AUTO_CONSECUTIVE_FAILURES` setelah `WEBHOOK_AUTO_DISABLE_AFTER` (10) pengiriman `DEAD` berturut-turut; percobaan ulang eksponensial hingga `WEBHOOK_MAX_ATTEMPTS` (8). **Tindakan:** perbaiki penerima, `PATCH /webhooks/:id {active:true}`, lalu replay yang `DEAD` (`POST /webhooks/:id/deliveries/:deliveryId/replay`; `event_id` tetap sama, penerima wajib idempoten dan tidak bergantung pada urutan). Penerima dengan alamat privat/redirect ditolak oleh kebijakan SSRF (bukan bug).

### P8. Pengguna melihat "Terlalu banyak percobaan" (429)
Batas per proses API (di memori): login 20 per 5 menit per IP dan 8 per 15 menit per email, register 5 per jam per IP, reset kata sandi 10 per jam per IP, API umum 600 per menit per IP dan 1.200 per menit per tenant. **Cek:** log Nginx `429` per jalur dan IP. **Penyebab umum:** `TRUST_PROXY` belum diset (semua pengguna dianggap satu IP), skrip uji dari IP yang sama, penyerangan. **Tindakan:** tunggu jendela habis (otomatis); darurat: `pm2 restart` API mereset penghitung (satu-satunya cara; berdampak pada semua pengguna, sesi WhatsApp tidak terganggu). **Jangan** menaikkan batas tanpa memahami penyebabnya.

### P9. Pengguna kehilangan kata sandi dan semua kode pemulihan
`RECOVERY_SOP.md` (`npm run admin:recovery-code -- --email <email>`). Verifikasi identitas pemohon di luar sistem terlebih dahulu.

### P10. Kunci master `CREDENTIAL_ENCRYPTION_KEYS` hilang atau bocor
-   **Hilang** (semua salinan): auth state tidak terbaca; semua sesi harus dipair ulang; rahasia webhook tidak terbaca (rotasi lewat `POST /webhooks/:id/rotate-secret` dan beri tahu penerima). Data pesan/tenant tidak hilang.
-   **Bocor (atau cadangan DB bocor bersama kuncinya):** anggap auth state terbuka. Buat kunci baru, tambahkan sebagai versi baru, rotasi (bagian 6) lalu pensiunkan kunci lama, dan **cabut perangkat tertaut dari ponsel / pair ulang** (kunci Signal yang bocor dapat membajak sesi walau database dirotasi).

### P11. `JWT_SECRET` bocor
Ganti nilainya dan restart API dan worker: semua access token lama (masa berlaku 15 menit) tidak valid; refresh token acak di database tidak terpengaruh sehingga klien menukar token lagi tanpa login ulang. Untuk mencabut pengguna tertentu seketika: ganti kata sandinya/`logout-all` (menaikkan `token_version`).

### P12. Disk penuh atau tabel membengkak
**Cek:** `df -h`, ukuran WAL, `pg_total_relation_size` tabel besar. **Tindakan:** bebaskan ruang (arsip WAL, cadangan lama); retensi berjalan tiap `RETENTION_INTERVAL_MINUTES` (60) dengan default konten 30 hari, baris 180, outbox 7, delivery webhook 30, audit 365, tenant terhapus 30, permintaan bergabung 90 (semua dapat diubah lewat env `RETENTION_*`). Disk penuh membuat DB menolak tulis: ikuti P1. **Jangan** menghapus baris tabel manual (RLS dan integritas).

### P13. Sertifikat TLS hampir/sudah kedaluwarsa
Cek: `echo | openssl s_client -connect <host>:443 -servername <host> 2>/dev/null | openssl x509 -noout -enddate`. Perbarui (`certbot renew`), `nginx -t`, `nginx -s reload`. Pasang pemeriksaan kedaluwarsa (alarm 21 hari). Sertifikat staging self-signed berlaku 365 hari sejak dibuat.

### P14. Cadangan gagal atau rusak
`backup.sh` keluar kode 1 dengan penyebab di log (role tanpa BYPASSRLS, `pg_dump` gagal, tabel tanpa entri data). Perbaiki dan jalankan ulang segera; jangan menunggu jadwal berikutnya. Cadangan yang checksumnya tidak cocok dibuang. Lakukan latihan pemulihan (BACKUP_RESTORE.md) setelah memperbaiki.

### P15. Ekspor data: lonjakan, penyalahgunaan, atau keluhan "ekspor ditolak"
**Cek:** audit `data.exported` per workspace (`GET /audit-logs` oleh OWNER, atau DB; `details.rows`, `bytes`, `outcome`, `ip`); beban API (`pm2`, `/health/ready`). **Penolakan wajar:** `422 EXPORT_TOO_LARGE` (persempit rentang; batas `EXPORT_MAX_ROWS`/`EXPORT_MAX_SPAN_DAYS`), `409 EXPORT_IN_PROGRESS` (satu ekspor per workspace), `429 RATE_LIMITED` (jatah `EXPORT_PER_USER_PER_HOUR`, atau `EXPORT_MAX_CONCURRENT` per proses), `403 INVALID_PASSWORD` (5 salah per 15 menit mengunci).
**Dugaan penyalahgunaan (sesi pengguna dibajak):** hentikan SEMUA ekspor seketika dengan `EXPORT_ENABLED=false` lalu `pm2 restart` API (ekspor menjawab 503 `NOT_CONFIGURED`; fitur lain tidak terganggu); cabut sesi pengguna (`logout-all` / ganti kata sandi, menaikkan `token_version`); tinjau audit `data.exported` untuk data yang sudah keluar. Aktifkan kembali setelah akun diamankan.
**Beban:** ekspor berjalan di proses API (satu instans) dengan batch pendek; bila API melambat saat ekspor besar, turunkan `EXPORT_MAX_CONCURRENT`/`EXPORT_MAX_ROWS`. **Jangan** menaikkan batas tanpa mengukur ulang (`test/perf/export.perf.ts`).

### P16. Notifikasi alarm workspace: pelanggan tidak menerima, atau banjir
**Cek:** `GET /alerts/deliveries` oleh OWNER (atau tabel `alert_deliveries`): `status` dan `last_error_code`. `HTTP_401/403/404` = token bot dicabut atau chat hilang (pelanggan perbarui target); `RATE_CAPPED` = melewati `ALERTS_MAX_PER_CHANNEL_PER_HOUR`; `CHANNEL_INACTIVE` = kanal dinonaktifkan (otomatis setelah `ALERTS_AUTO_DISABLE_AFTER` kegagalan beruntun; audit `alert_channel.disabled`); `DNS_FAILED`/`TIMEOUT`/`TLS_ERROR`/`CONNECTION_FAILED` = masalah jaringan ke Telegram/Slack (bukan penolakan kredensial; UI lama menyebutnya "server menolak"). Tiap percobaan gagal dicatat di log worker sebagai `pengiriman alarm gagal` (deliveryId, kanal, aturan, percobaan, hasil, errorCode; tanpa token/target), jadi kegagalan sesaat yang berhasil pada percobaan ulang tetap terlihat. Sambungan jauh (RTT > 250 ms, mis. Telegram dari Indonesia) dulu gagal acak karena batas "happy eyeballs" Node 250 ms per alamat lalu jatuh ke IPv6 yang tidak terjangkau; `postJson` kini memakai `autoSelectFamilyAttemptTimeout` 1-5 dtk. Tidak ada baris sama sekali: periksa aturan aktif, kanal aktif, `ALERTS_ENABLED`, dan bahwa worker (peran webhook) hidup (poller `alert-evaluator`); kejadian saat worker mati lebih lama dari `ALERTS_LOOKBACK_MINUTES` tidak dikirim.
**Banjir:** matikan semua dengan `ALERTS_ENABLED=false` lalu `pm2 restart` API dan worker (konfigurasi tetap); periksa aturan berulang (`cooldown_minutes`) dan kanal yang diminta menurunkan ambang. **Jangan** menghapus baris `alert_deliveries` untuk "menghentikan" kiriman (idempotensi bergantung padanya); nonaktifkan kanal atau aturan.

### P17. URL publik tidak terjangkau (alarm A27), tetapi API lokal sehat
**Artinya:** jalur Cloudflare, tunnel, Nginx bermasalah; API dan worker tidak. **Cek urut:** `systemctl status cloudflared` (mati? `sudo systemctl restart cloudflared`; log: `journalctl -u cloudflared -n 50`); Cloudflare Zero Trust, Tunnels: status tunnel (Healthy/Down) dan Public Hostname masih menunjuk `http://localhost:80`; `curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: wazap.bolinggo.org' http://127.0.0.1/health/live` (harus 200; bukan 200 berarti Nginx atau vhost: `sudo nginx -t`, `systemctl status nginx`); 403 dari perintah itu hanya bila bukan dari loopback. **IP pengunjung semua 127.0.0.1** di `/var/log/nginx/wazap-access.log` berarti cloudflared tidak meneruskan `CF-Connecting-IP` (throttling per-IP jadi bersama): periksa versi cloudflared dan konfigurasi tunnel. Jangan membuka akses langsung ke API (port 3000) sebagai jalan pintas.

## 6. Prosedur rotasi kunci master (terbukti dengan CLI sungguhan, `test/rotate-cli.test.ts`)
1.  Buat kunci baru: `openssl rand -base64 32`; tambahkan sebagai versi baru **tanpa menghapus yang lama**: `CREDENTIAL_ENCRYPTION_KEYS="1:<lama>,2:<baru>"`, `CREDENTIAL_ACTIVE_KEY_VERSION=2`. Cadangkan nilai itu ke password manager + salinan offline SEBELUM melanjutkan.
2.  Restart SEMUA proses (API dan setiap worker) agar semuanya menulis dengan versi 2.
3.  `cd backend && npm run keys:rotate -- --dry-run` (tidak mengubah; laporan `rotated`/`failed`; `failed` harus 0).
4.  `npm run keys:rotate` (nyata). Keluar 0 dan `retireReady: true` = semua baris sudah versi aktif. Keluar **2** = ada baris gagal didekripsi atau kunci lama belum aman dipensiunkan: JANGAN hapus kunci lama.
5.  Hanya bila `retireReady: true`: hapus versi lama dari env dan restart. Verifikasi: `npm run keys:rotate -- --dry-run` dengan kunci baru saja harus `failed: 0`, `rotated: 0`.
6.  Rotasi webhook secret tidak perlu (ikut dirotasi CLI); penerima tidak terpengaruh.
Terbukti: dry-run tidak mengubah apa pun; pensiun dini keluar 2 tanpa membocorkan rahasia atau kunci; konfigurasi salah keluar 1 dengan pesan jelas; idempoten.

### P18. Platform admin: daftar, MFA hilang, atau terkunci (ADR-054)
**Daftar admin pertama** (di server, terminal pribadi; pengguna harus SUDAH terdaftar lewat dashboard): `cd /var/www/wazap/backend && ( set -a; . /var/lib/wazap/env/api.env; set +a; node dist/runtime/platform-admin-cli.js create --email pemilik@contoh.id )` (subshell: memuat `api.env` ke shell interaktif mengekspor `NODE_ENV=production` dan merusak `npm ci` berikutnya; `node dist/...` tidak membutuhkan `tsx`/paket dev di server; `npm run admin:platform-admin` hanya untuk mesin pengembangan). Kunci setup TOTP dan 10 kode pemulihan dicetak SEKALI: masukkan ke aplikasi autentikator dan password manager, jangan dialihkan ke berkas atau ditempel ke chat. **MFA hilang atau kode pemulihan habis:** `... -- reset-mfa --email ...` (kode lama hangus). **Akun terkunci** (kesalahan beruntun): tunggu `PLATFORM_LOCK_MINUTES`, atau `reset-mfa`. **Cabut hak:** `... -- revoke --email ...`. **Daftar:** `... -- list`. **Matikan seluruh konsol segera:** `PLATFORM_ENABLED=false` di `api.env` lalu `pm2 restart wazap-api` (semua `/platform/*` menjadi 404; data tidak berubah). Setiap pembuatan, reset, pencabutan, login, dan kegagalan tercatat di `platform_audit_logs`.

### P19. Tangguhkan atau aktifkan workspace (platform admin, ADR-054)

Lewat konsol platform (`POST /platform/workspaces/:id/suspend` dan `/activate`, kode TOTP segar dan alasan wajib). **Efek tangguhkan:** akses HTTP, API key, refresh, dan realtime berhenti (realtime paling lama `REALTIME_REVALIDATE_SECONDS`, bawaan 30 dtk); sesi WhatsApp diputus lewat jalur putus biasa dan kredensialnya utuh; pengiriman webhook dan alarm ditahan (tidak dibuang); data tidak berubah. **Efek aktifkan:** akses pulih seketika; sesi yang tadinya berniat tersambung tersambung lagi otomatis tanpa scan QR (sesi yang sengaja diputus pengguna, `LOGGED_OUT`, atau `CREATED` tidak ikut). **Pemeriksaan:** `GET /platform/workspaces/:id` (status, `suspended_at`, pemakaian), `GET /platform/audit?tenant_id=...`; di DB sesi berstatus `DISCONNECTED` dengan `status_reason='tenant_suspended'` saat ditangguhkan dan `PENDING_ASSIGNMENT`/`CONNECTED` dengan `tenant_reactivated` setelah diaktifkan. **Bila sesi tidak menyambung kembali:** periksa `wa_sessions.resume_connect` (harus `false` setelah aktivasi), engine hidup (`/health/ready` worker), dan kapasitas engine (`noCapacity`). **Jangan** mengubah `tenants.status` langsung lewat SQL: jejak audit platform dan penandaan `resume_connect` dilewati. Penangguhan bukan penghapusan: untuk menghapus data tetap lewat jalur hapus workspace oleh OWNER.

### P20. Persetujuan pendaftaran workspace baru (platform admin, ADR-056)

**Mengaktifkan** (server produksi lama yang `api.env`-nya dibuat sebelum fitur ini; `make-env.sh` baru sudah menyertakannya): `grep -q '^REGISTRATION_APPROVAL=' /var/lib/wazap/env/api.env || echo 'REGISTRATION_APPROVAL=required' >> /var/lib/wazap/env/api.env`, lalu `pm2 restart wazap-api --update-env`. Cek: daftarkan akun uji di halaman daftar; respons harus 202 (pendaftar tidak masuk otomatis). **Menyetujui atau menolak:** konsol platform, daftar workspace dengan filter status *PENDING* (lencana jumlah menunggu): buka detail, **Setujui** (alasan opsional) atau **Tolak** (alasan wajib), keduanya dengan kode TOTP segar. Tanpa notifikasi otomatis (P4): buka konsol berkala. **Pendaftar melapor "menunggu" atau "ditolak":** `REGISTRATION_PENDING`/`REGISTRATION_REJECTED` pada login; cek status di konsol (`status=ALL`, cari surel pemilik). Yang ditolak dapat disetujui kemudian (tombol Setujui pada status REJECTED); surelnya tidak dapat mendaftar ulang. **Mematikan persetujuan** (kembali ke pendaftaran terbuka): `REGISTRATION_APPROVAL=open` lalu restart API; workspace PENDING yang sudah ada tetap PENDING sampai disetujui. **Kuota workspace baru:** ubah kuota bawaan (Defaults) atau kuota workspace itu sebelum menyetujui.

### P21. QR WhatsApp tidak muncul atau sesi macet (diagnosa)

**Langkah pertama (tanpa sudo, hanya membaca):** `deploy/ops/diagnose-session.sh` (semua sesi) atau `deploy/ops/diagnose-session.sh <ID_SESI>`. Jalankan sebagai pengguna yang menjalankan PM2. Akses basis data memakai role cadangan read-only (`~/.config/wazap-backup/backup.env`); bila tidak ada: `PSQL_CMD="sudo -u postgres psql -d wazap_prod" deploy/ops/diagnose-session.sh`. Keluaran tidak memuat nomor telepon, isi QR, atau kredensial (angka panjang disamarkan); nama sesi tampil. Kode keluar: 0 tanpa masalah berat, 1 ada masalah berat, 2 salah konfigurasi. Bagian keluaran: 1 PM2, 2 kesehatan API/worker, 3 engine (heartbeat <= 60 dtk dan kapasitas), 4 status tiap sesi dengan penjelasan, 5 riwayat transisi, 6 jaringan keluar ke WhatsApp (termasuk IPv4 vs IPv6), 7 catatan OOM, 8 baris penting log worker, lalu kesimpulan.

**Alur normal:** Hubungkan -> `PENDING_ASSIGNMENT` -> `INITIALIZING` -> `QR_REQUIRED` (QR berlaku `QR_TTL_SECONDS`=60 dtk dan disegarkan engine; sinyal `session.qr`; dashboard mengambil `GET /sessions/:id/qr`, dijawab `409 QR_NOT_AVAILABLE` bila status bukan `QR_REQUIRED` atau QR kedaluwarsa) -> dipindai -> `CONNECTING` -> `CONNECTED`.

| Label di keluaran | Arti dan tindakan |
|---|---|
| `[VERSI-WA]` | **WhatsApp menolak koneksi dengan kode 405 dan QR tidak pernah dibuat**: versi klien WhatsApp Web yang dipakai Baileys kedaluwarsa (ADR-057). Pastikan backend memakai `WA_WEB_VERSION=auto` (bawaan; `grep WA_WEB_VERSION /var/lib/wazap/env/*.env`, nilai `builtin` adalah penyebabnya), rilis backend terbaru (`release.sh`) lalu Hubungkan ulang. Bila `auto` tetap 405 (jaringan ke `web.whatsapp.com/sw.js` terblokir atau format berubah): patok versi dari mesin lain, `WA_WEB_VERSION=2.3000.<revisi>` di `worker.env`, `pm2 restart wazap-engine --update-env`. Uji tanpa akun: `npm run test:live` (di mesin pengembangan). |
| `[QR-TIMEOUT]` | **Paling umum untuk "QR hilang setelah beberapa lama".** QR dibuat tetapi tidak dipindai tepat waktu; WhatsApp berhenti menyegarkan QR setelah sekitar 1 sampai 2 menit lalu sesi `ERROR` (`qr_timeout`). Tekan Hubungkan lagi dan pindai dalam 1 menit. Bukan kerusakan. |
| `[PENEMPATAN]` | Menunggu penempatan > 60 dtk: worker mati, heartbeat engine basi, atau kapasitas penuh. Lihat bagian 2 dan 3; `pm2 status`, `pm2 logs wazap-engine`; naikkan `capacity_config.max_sessions` bila `[KAPASITAS]`. |
| `[INISIALISASI]` | Macet > 90 dtk saat `INITIALIZING`: engine tidak mencapai WhatsApp (jaringan keluar, DNS, IPv6, memori). Lihat bagian 6 sampai 8. |
| `[QR-KEDALUWARSA]` atau `[QR-HILANG]` | Status menunggu QR tetapi baris QR kedaluwarsa atau tidak ada: engine berhenti menyegarkan QR. Cek log worker; tekan Hubungkan ulang; bila berulang, restart worker (di bawah). |
| `[JARINGAN]` | Server tidak dapat mencapai WhatsApp, atau koneksi bawaan gagal tetapi IPv4 berhasil (IPv6 rusak). Perbaiki IPv6/DNS/firewall keluar; semua sesi terdampak. |
| `[RECONNECT]` | Koneksi ke WhatsApp putus berulang (`max_reconnect_attempts` bila sudah menyerah). Cek jaringan; Hubungkan ulang; setelah restart atau deploy lihat juga P4. |
| `[LOGGED_OUT]` | Perangkat dicabut dari ponsel atau oleh WhatsApp; kredensial dihapus. Hubungkan lalu pindai QR baru (lihat P3). |
| `[DIGANTI]` atau `[SESI-RUSAK]` | Akun dipakai di tempat lain, atau kredensial rusak: tutup yang lain, atau hapus sesi lalu buat ulang. |
| `[WORKSPACE]` | Workspace bukan `ACTIVE` (`PENDING`, `REJECTED`, `SUSPENDED`): semua akses ditolak; aktifkan atau setujui di konsol platform (P19, P20). |
| `[PM2]`, `[WORKER]`, `[API]`, `[ENGINE]` | Proses tidak ada atau tidak online, endpoint tidak siap, atau tidak ada engine sehat. `[PM2] ... tidak ada di PM2 pengguna ini` biasanya berarti proses dijalankan dengan sudo di PM2 milik root (README produksi, aturan 1). |
| `[DB]` | Worker mencatat `ECONNREFUSED` ke PostgreSQL (127.0.0.1:5432). Skrip menampilkan **waktu terakhir dan umurnya**: log PM2 menyimpan baris lama dari sebelum restart, jadi kejadian > 30 menit hanya INFO (sudah tidak terjadi), sedangkan yang baru berarti PostgreSQL sempat mati/restart atau koneksi habis. Cek: `sudo -u postgres psql -Atc "select pg_postmaster_start_time(), now()"` (waktu mulai terakhir PostgreSQL), `systemctl status postgresql`, `sudo journalctl -u postgresql --since '2 days ago' | tail -30`, dan `max_connections`. Worker menyambung kembali sendiri (tanda: log 'koneksi kunci singleton putus' lalu 'direbut kembali'); sesi yang sedang menyambung bisa terganggu. Pesan `engine: gagal memulihkan sesi yatim ... Lease hilang atau fencing token tidak valid` setelah putusnya koneksi biasanya sisa sesi yang sudah dihapus atau berpindah; periksa bahwa ID sesi itu tidak ada di bagian 4. |
| `[OOM]` | Kernel mematikan proses karena memori (server bersama aplikasi lain). Catat waktu, periksa pemakai memori terbesar (`pm2 status`, `ps`), pertimbangkan `max_memory_restart` atau menambah RAM. |

**Pemulihan terakhir bila engine terbukti macet:** `pm2 restart wazap-engine` (sesi terhubung putus sekitar 10 sampai 15 detik lalu kembali sendiri tanpa QR; lakukan di jam sepi), lalu Hubungkan ulang sesi yang bermasalah. **Batas diagnosa:** skrip tidak membuktikan kondisi di sisi WhatsApp (pembatasan akun atau IP data center tidak terdeteksi langsung; gejalanya `[RECONNECT]` atau `[INISIALISASI]` dengan jaringan OK); catatan OOM yang tidak terbaca bukan bukti tidak ada OOM (journalctl/dmesg dapat butuh izin). **Menyerahkan hasil untuk bantuan:** tempel keluaran skrip (aman dibagikan: tanpa rahasia, nomor disamarkan).

### P22. Notifikasi pendaftaran ke pemilik platform tidak masuk, atau banjir (ADR-058)

**Mengaktifkan** (sekali; tanpa sudo; token tidak ditempel ke chat): `FROM_MONITOR=1 deploy/production/bin/platform-notify-setup.sh` (memakai bot dan obrolan yang sama dengan alarm server dari `monitor.env`) atau tanpa `FROM_MONITOR` untuk input tersembunyi; `DRY_RUN=1` melihat rencana dulu. Skrip menambahkan `PLATFORM_TELEGRAM_BOT_TOKEN` dan `PLATFORM_TELEGRAM_CHAT_ID` ke `api.env` (0600, cadangan `api.env.bak-<waktu>`) dan mengirim pesan uji. Lalu `pm2 restart wazap-api --update-env`. **Memeriksa:** daftarkan akun uji (mode `REGISTRATION_APPROVAL=required`); pesan "Pendaftaran workspace baru menunggu persetujuan" masuk dalam beberapa detik dengan nama workspace, surel tersamar, dan tautan konsol. **Tidak masuk:** (1) `grep -c '^PLATFORM_TELEGRAM_' /var/lib/wazap/env/api.env` harus 2 dan API sudah direstart dengan `--update-env`; (2) API menolak start dengan galat konfigurasi bila hanya satu dari keduanya diisi atau formatnya salah (lihat `pm2 logs wazap-api`; pesan tidak memuat nilainya); (3) log `platform_notify_failed` dengan `statusCode` 401/403/404 berarti token dicabut atau bot belum dimulai (`/start`) atau tidak ada di grup, `429`/`errorCode` berarti jaringan keluar ke `api.telegram.org` (uji `curl -sI https://api.telegram.org`; kasus IPv6 pernah terjadi); (4) bot yang sama dipakai alarm server: bila alarm server masuk tetapi ini tidak, periksa langkah 1 sampai 3. **Banjir pendaftaran:** dibatasi `PLATFORM_NOTIFY_MAX_PER_HOUR` (20); kelebihan tidak dikirim dan dihitung pada pesan jam berikutnya. Banyak pendaftaran palsu: tolak di konsol (P20) atau tutup sementara pendaftaran lewat Nginx/`REGISTRATION_APPROVAL`; batas laju pendaftaran 5 per jam per IP tetap berlaku. **Peristiwa keamanan konsol (ADR-060)**, ke obrolan yang sama: `🔐 Login konsol platform` (surel tersamar, metode, IP), `⚠️ Login ... KODE PEMULIHAN (sisa N)`, `⚠️ Kode TOTP salah (Nx beruntun)`, `🚨 Akun admin platform DIKUNCI`, dan `🛠 Perubahan konsol platform: <aksi>` (setujui/tolak, tangguhkan/aktifkan, kuota, kuota bawaan). **Bila bukan Anda:** login asing atau kode pemulihan terpakai tanpa Anda: segera `cd backend && ( set -a; . /var/lib/wazap/env/api.env; set +a; node dist/runtime/platform-admin-cli.js reset-mfa --email EMAIL )` (kode lama hangus), ganti kata sandi akun itu, lalu periksa `GET /platform/audit` untuk semua yang dilakukan; kode TOTP salah berulang berarti kata sandi mungkin diketahui orang lain (ganti kata sandi); perubahan yang tidak dikenali: telusuri audit platform (waktu, admin, workspace) dan pulihkan lewat konsol (tangguhkan/aktifkan, kuota). Pembatas per jam per kategori (login 30, kode salah 10, terkunci 10, perubahan 60) menahan banjir; yang tertahan dihitung di pesan berikutnya. **Mematikan hanya pesan keamanan:** `PLATFORM_NOTIFY_SECURITY=false` di `api.env` dan `pm2 restart wazap-api --update-env` (pesan pendaftaran tetap). **Tidak diberitahukan:** kata sandi salah pada langkah 1 (hanya dibatasi laju login) dan aksi CLI admin di server (ada di audit platform). **Mematikan semuanya:** hapus kedua baris `PLATFORM_TELEGRAM_*` dari `api.env`, `pm2 restart wazap-api --update-env`. **Batas:** pesan yang gagal tidak dikirim ulang setelah API restart; tidak ada pengingat berkala (lencana jumlah menunggu di konsol adalah cadangan).

### P23. Pustaka media: menyiapkan, ruang disk, unggah/kirim gagal (ADR-059)

**Menyiapkan** (sekali; folder khusus WAZAP di drive; skrip MEMBUAT `/srv/data/wazap` dan `/srv/data/wazap/media` bila belum ada, dengan sudo satu kali per folder hanya bila mount milik root, lalu kepemilikan diserahkan ke pengguna aplikasi; `MEDIA_NO_SUDO=1` mematikan jalan sudo dan mencetak perintah manualnya): `MEDIA_DIR=/srv/data/wazap/media MEDIA_MOUNTPOINT=/srv/data DRY_RUN=1 deploy/production/bin/media-setup.sh`, lalu tanpa `DRY_RUN`. Skrip membuat folder (0700), memeriksa dapat ditulis dan ruang bebas, menulis `MEDIA_STORAGE_DIR` ke `api.env` DAN `worker.env` (cadangan 0600; atomik: bila salah satu bermasalah tidak ada yang diubah), menolak jalur di webroot, `/tmp`, atau repo. Lalu `pm2 restart wazap-api wazap-engine --update-env` (restart worker memutus sesi WhatsApp 10 sampai 15 dtk; kembali sendiri tanpa QR; jam sepi). **Memeriksa:** `ls -ld /srv/data/wazap/media` (0700, milik pengguna aplikasi), unggah berkas kecil lewat dashboard, lalu `ls /srv/data/wazap/media/*/` memuat berkas ber-nama UUID. **Gejala dan tindakan:** (1) `503` saat unggah: folder tidak dapat ditulis (drive tidak ter-mount, izin, penuh); periksa `findmnt /srv/backup-data`, `df -h /srv/backup-data`, `pm2 logs wazap-api`; unggahan yang gagal tidak meninggalkan baris. (2) `409 QUOTA_EXCEEDED`: kuota penyimpanan workspace penuh; pemilik platform menaikkan `max_storage_mb` di konsol (P18/P19) atau pengguna menghapus berkas. (3) `415`: jenis di luar daftar putih (HTML/SVG/zip/exe ditolak sengaja); `413`: lebih dari `MEDIA_UPLOAD_MAX_BYTES` (naikkan di `api.env` dan restart API bila diputuskan). (4) Pesan media gagal dengan `MEDIA_FILE_MISSING`/`MEDIA_CORRUPT`/`MEDIA_NOT_FOUND` (permanen, tidak ada yang terkirim): berkas fisik hilang/diubah atau catatannya terhapus; unggah ulang dan kirim ulang; periksa apakah folder media pernah dipindah atau drive diganti. (5) `GET /media/:id/content` menjawab `500`: isi tidak cocok sha256 (rusak di disk); hapus dan unggah ulang. (6) **Berkas yatim** (tanpa baris; sisa unggahan terputus, workspace yang dibersihkan) disapu otomatis oleh retensi setelah 1 jam (maks 500 per putaran); berkas bernama asing tidak disentuh. **Ruang disk:** kuota hanyalah janji logis; jumlah kuota semua workspace dapat melebihi ruang nyata; pantau `df` (alarm disk `MON_DISK_PATHS` sudah memuat `/srv/backup-data`). **Cadangan:** media TIDAK ikut `backup-run.sh` (database saja); salin folder media secara terpisah bila perlu (mis. saat salinan flashdisk mingguan: `rsync -a /srv/data/wazap/media/ /mnt/fd/media/`), dan ingat media dan cadangan database satu drive fisik. **Memindahkan folder:** hentikan unggahan, salin isi (`rsync -a`), ubah `MEDIA_STORAGE_DIR` di KEDUA env, restart API dan worker; berkas yang tidak ikut tersalin menjadi `MEDIA_FILE_MISSING`.

### P24. Salinan cadangan ke flashdisk (terenkripsi), pengingat, dan pemulihan (ADR-061)

**Membuat salinan** (manual, mis. tiap minggu; tanpa sudo): colokkan dan mount flashdisk (mis. `/mnt/fd`; periksa `findmnt /mnt/fd`), lalu `FD_MOUNT=/mnt/fd GPG_PASSPHRASE_FILE=$HOME/.config/wazap-backup/fd.pass deploy/production/bin/backup-flashdisk.sh` (`DRY_RUN=1` melihat rencana). **Frasa sandi:** buat sekali sebagai berkas 0600 (`install -m 600 /dev/null ~/.config/wazap-backup/fd.pass` lalu tulis frasa >= 12 karakter dengan editor; JANGAN lewat `echo` di terminal bersama) ATAU jalankan di terminal tanpa `GPG_PASSPHRASE_FILE` untuk input tersembunyi (dua kali). **Simpan frasa di password manager**: tanpanya cadangan TIDAK dapat dibuka dan tidak ada pemulihan. Skrip menyalin cadangan database terbaru dan folder media (`MEDIA_STORAGE_DIR` dari `api.env`, otomatis bila ada isinya), mengenkripsi, **memverifikasi dengan mendekripsi ulang**, dan baru menyatakan selesai; lalu `sync && umount /mnt/fd` dan **simpan flashdisk di tempat lain** (flashdisk yang tetap tercolok bukan salinan luar host). **Isi set:** `set-<waktu>/db/<dump>.gpg` (+ `.sha256` asli), `media-<waktu>.tar.gpg`, `MANIFEST.txt`, `LANGKAH-PEMULIHAN.txt`. **Pengingat:** tambahkan `MON_FLASHDISK_MAX_AGE_D=8` ke `~/.config/wazap-monitor/monitor.env` (alarm A28, WARN harian bila salinan terakhir lebih tua dari 8 hari atau belum pernah; berkas status `~/.local/state/wazap-backup/flashdisk.last` hanya diperbarui saat salinan terbukti utuh). **Pemulihan:** `gpg -d db/<dump>.gpg > <dump>` (frasa diminta), `sha256sum -c <dump>.sha256`, lalu buktikan dapat dipulihkan dengan `deploy/ops/restore-drill.sh <dump>` (RUNBOOK P14, BACKUP_RESTORE.md); media: `mkdir media-pulih && gpg -d media-<waktu>.tar.gpg | tar -C media-pulih -xf -`, salin ke `MEDIA_STORAGE_DIR` (nama berkas = UUID). **Kunci master (`CREDENTIAL_ENCRYPTION_KEYS`) TIDAK ada di salinan** (sengaja): tanpanya sesi WhatsApp harus dipair ulang walau database pulih. **Gejala:** `GAGAL (konfigurasi): ... bukan titik mount aktif` = flashdisk belum ter-mount (jangan menulis ke folder biasa di disk server); `satu perangkat dengan ...` = yang dipakai bukan perangkat terpisah; `checksum cadangan terbaru ... tidak cocok` = cadangan sumber rusak (periksa P14, jangan salin); `VERIFIKASI GAGAL` = flashdisk bermasalah (coba flashdisk lain; set tidak dibuat dan status tidak berubah); `ruang flashdisk kurang` = pangkas set lama atau pakai yang lebih besar; `folder media ... melebihi FD_MAX_MEDIA_MB` = naikkan batas atau `INCLUDE_MEDIA=0`. **Latihan:** minimal tiap kuartal lakukan pemulihan penuh dari flashdisk (bukan hanya cadangan di server) ke basis data sementara; verifikasi hanya membuktikan keutuhan saat penulisan.

### P25. Menaikkan versi Baileys (prosedur berulang, ADR-062)

**Mengapa hati-hati:** Baileys adalah pustaka tidak resmi; versi baru dapat mengubah perilaku koneksi. Jangan menaikkan bersamaan dengan perubahan lain. **Prosedur (di mesin pengembangan):** (1) pasang versi baru di folder SEMENTARA terpisah (`npm install --ignore-scripts @whiskeysockets/baileys@X` di folder kosong), (2) bandingkan `lib/` dengan versi terpasang (`diff -rq`; abaikan `.map`), bandingkan dependensi dan daftar ekspor, baca perubahan di berkas yang menyangkut koneksi, enkripsi, pesan, media; (3) bila kode jalur kita (adaptor `baileys-adapter.ts`) tersentuh, berhenti dan nilai manual; (4) `npm install --save-exact @whiskeysockets/baileys@X` di `backend/` (lockfile hanya boleh berubah pada entri Baileys dan dependensi barunya), ubah string versi di adaptor, `npx tsc --noEmit`, `npm test`; (5) uji langsung tanpa akun: `npm run test:live` (mode `auto` WAJIB QR). **Rilis ke produksi:** `git pull`, `backup-run.sh`, `release.sh` (restart worker memutus sesi WhatsApp 10 sampai 15 dtk lalu kembali sendiri tanpa QR; jam sepi). **Verifikasi manual setelah rilis (wajib, tidak dapat diotomatiskan):** `deploy/ops/diagnose-session.sh` tanpa masalah berat; kirim satu pesan teks ke nomor uji lewat API dan pastikan sampai; balas dari ponsel dan pastikan pesan masuk tercatat (riwayat/webhook); sesi tetap `CONNECTED` setelah satu jam. **Pembatalan bila ada masalah:** `git revert <commit-upgrade>`, `git pull`, `release.sh` (menjalankan `npm ci` sehingga versi lama kembali). Auth state sesi tidak berubah oleh upgrade ini, jadi tidak perlu pair ulang pada pembatalan.

### P26. Mengganti nama titik mount drive data: `/srv/backup-data` -> `/srv/data` (ADR-064)

**Tata letak tujuan:** satu drive, satu folder per aplikasi: `/srv/data/wazap/{media,backups}`, `/srv/data/distriva/...`, `/srv/data/bimbel-reng-kraksaan/...` (media, berkas, cadangan masing-masing). WAZAP hanya memakai `/srv/data/wazap`; JANGAN menyentuh folder aplikasi lain. Tidak ada jalur mount yang tertulis mati di kode: semuanya dibaca dari `api.env`/`worker.env` (`MEDIA_STORAGE_DIR`), `backup.env` (`BACKUP_DIR`, `BACKUP_MOUNTPOINT`), dan `monitor.env` (`MON_BACKUP_DIR`, `MON_DISK_PATHS`).

**Peringatan:** drive ini DIPAKAI BERSAMA aplikasi lain (mis. Distriva). Mengganti nama titik mount memutus jalur mereka sampai konfigurasi mereka juga diubah. Jadwalkan bersama pemilik aplikasi tersebut (jam sepi), jangan sepihak.

**Urutan (tiap langkah diperiksa sebelum lanjut):**
1. **Catat keadaan awal** (hanya baca): `findmnt /srv/backup-data`, `grep -n backup-data /etc/fstab`, `ls -la /srv/backup-data`, `crontab -l | grep backup-data`. Rekam hasilnya; langkah 4 butuh nama perangkat/UUID.
2. **Hentikan penulis ke drive:** WAZAP: `pm2 stop wazap-api wazap-engine` (sesi WhatsApp putus sementara; kembali sendiri tanpa QR) dan pastikan tidak ada cadangan yang berjalan (`pgrep -f backup-run`). Aplikasi lain dihentikan oleh pemiliknya.
3. **Lepas mount lama:** `sudo umount /srv/backup-data` (gagal "target is busy" = masih ada proses yang memakainya: cari dengan `sudo lsof +f -- /srv/backup-data`; JANGAN `umount -l`/`-f`).
4. **Ganti nama:** `sudo mkdir -p /srv/data`, ubah entri di `/etc/fstab` (atau unit `.mount` systemd) dari `/srv/backup-data` menjadi `/srv/data` (pakai UUID, bukan `/dev/sdX`), lalu `sudo systemctl daemon-reload && sudo mount /srv/data`. Periksa: `findmnt /srv/data` dan `ls /srv/data` memperlihatkan isi yang sama seperti sebelumnya. Bila fstab salah, `mount -a` memberi tahu SEBELUM reboot: jangan reboot sebelum benar. Folder `/srv/backup-data` kosong yang tersisa boleh dihapus dengan `sudo rmdir`.
5. **Rapikan folder per aplikasi** (hanya milik WAZAP): isi lama `wazap/` tetap di tempat; folder `wazap/media` dan `wazap/backups` sudah ada. Folder Distriva/Bimbel dibuat dan dipindahkan oleh pemiliknya masing-masing.
6. **Ubah konfigurasi WAZAP:** `DRY_RUN=1 deploy/production/bin/data-mount-migrate.sh`, periksa baris `->` yang ditampilkan, lalu jalankan tanpa `DRY_RUN`. Skrip menolak bila `/srv/data` bukan titik mount aktif atau folder tujuan tidak ada, membuat cadangan `*.bak-<waktu>` (0600), dan melaporkan baris crontab yang masih memuat nama lama (ubah dengan `crontab -e`).
7. **Hidupkan lagi dan verifikasi:** `pm2 start wazap-api wazap-engine --update-env` (atau `pm2 restart ... --update-env`), `DRY_RUN=1 deploy/production/bin/backup-run.sh`, `deploy/production/bin/verify.sh`, lalu unggah satu gambar kecil lewat dashboard dan unduh kembali (membuktikan media terbaca di jalur baru); periksa satu pesan teks dari sesi (`diagnose-session.sh`).
8. **Pemantau:** `monitor.env` ikut diubah skrip (`MON_DISK_PATHS`). Setelah itu pastikan alarm disk tidak memberi pesan "jalur tidak ada".

**Pembatalan:** `umount /srv/data`, kembalikan fstab, mount di nama lama, lalu salin balik berkas `*.bak-<waktu>` ke nama aslinya (`mv`), restart. Tidak ada data yang dipindah atau dihapus oleh WAZAP, jadi pembatalan hanya mengembalikan nama dan konfigurasi.

### P27. Pemilik kehilangan akses, atau akunnya diambil alih (ADR-065)

**Lupa kata sandi dan kehilangan kode pemulihan:**
1. **Pastikan identitas pemohon di luar sistem** (telepon ke nomor yang sudah Anda kenal, atau tatap muka). Jangan percaya permintaan yang hanya lewat chat atau email. Kode pemulihan = kunci akun.
2. Konsol `/platform` -> detail workspace -> akun pemilik -> **Terbitkan kode pemulihan** (alasan + TOTP). Perhatikan "anggota di N workspace lain": kode berlaku untuk seluruh akun.
3. Serahkan SATU kode lewat kanal terverifikasi; pemilik memakainya di halaman lupa kata sandi, lalu menyimpan kode pemulihan baru dari profilnya.
4. Cadangan lewat server (konsol mati): `npm run admin:recovery-code -- --email <email>` (lihat RECOVERY_SOP.md).

**Akun diambil alih:**
1. **Nonaktifkan akun** (memutus semua sesi login).
2. **Tangguhkan workspace** juga: API key, sesi WhatsApp, dan webhook TIDAK ikut mati bila hanya akunnya yang nonaktif.
3. Periksa log audit workspace (anggota, undangan, API key, webhook baru). Setelah identitas pemilik pasti: aktifkan akun, terbitkan kode pemulihan, pemilik mengganti kata sandi dan mencabut API key serta webhook asing, lalu aktifkan workspace.

**Akun admin platform** tidak dapat diubah dari konsol; gunakan CLI di server (P18).

### P28. Salinan harian pustaka media ke disk sistem (ADR-066)

`backup-run.sh` menyalin media setelah cadangan database, hanya bila `MEDIA_BACKUP_DIR` diisi. Aktifkan SETELAH halaman `/privacy` yang menyebut cadangan media tayang.

**Memasang** (sekali, sebagai pengguna pemilik cron cadangan):
```bash
sudo install -d -m 700 -o "$(id -un)" -g "$(id -gn)" /var/backups/wazap-media
printf 'MEDIA_BACKUP_SOURCE=/srv/data/wazap/media\nMEDIA_BACKUP_DIR=/var/backups/wazap-media\n' >> ~/.config/wazap-backup/backup.env
deploy/production/bin/backup-run.sh; echo "kode $?"; tail -n 5 ~/.local/state/wazap-backup/backup.log
find /srv/data/wazap/media -type f ! -name '*.tmp-*' | wc -l; find /var/backups/wazap-media/current -type f | wc -l
```
Kode 0 dan kedua jumlah sama = berhasil.

**Bila ada alarm "salinan media gagal"** (cadangan database tetap jadi; tidak ada salinan yang dihapus):
- *sumber media kosong padahal salinan berisi*: periksa drive (`mountpoint /srv/data`) dan folder media. Kosongkan `current/` HANYA bila semua berkas memang dihapus pelanggan.
- *tidak dapat dibaca* / *tidak dapat ditulis*: periksa pemilik dan izin folder.
- *ruang bebas*: periksa `df -h /`.

**Memulihkan** (drive data rusak, setelah drive pengganti ter-mount di `/srv/data`):
```bash
deploy/production/bin/media-setup.sh
rsync -a /var/backups/wazap-media/current/ /srv/data/wazap/media/
```
Jalankan sebagai pengguna aplikasi. Jangan menjalankan `backup-run.sh` sebelum berkas dikembalikan. Bila database dipulihkan ke cadangan yang lebih lama, ambil berkas yang diperlukan dari `/var/backups/wazap-media/deleted/<tanggal>/`. Salinan ini tidak melindungi dari kehilangan seluruh server.
