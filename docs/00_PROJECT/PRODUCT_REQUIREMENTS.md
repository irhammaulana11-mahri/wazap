# Product Requirements

## 1. Aktor

-   Visitor: melihat halaman publik dan mendaftar.
-   OWNER: pemilik workspace. Satu workspace boleh punya beberapa OWNER;
    OWNER terakhir tidak dapat diturunkan atau dikeluarkan.
-   MEMBER (agent): mengoperasikan sesi, pesan, dan media.
-   VIEWER: hanya membaca.
-   Platform admin: pemilik platform, mengelola semua workspace lewat
    konsol `/platform` dengan TOTP; akunnya hanya dibuat lewat CLI di
    server (ADR-054).

Peran Admin dan Operator dari rancangan awal sudah tidak ada (ADR-053).

| Kemampuan | OWNER | MEMBER | VIEWER |
|---|---|---|---|
| Lihat sesi, chat, kontak, pesan, media, pemakaian | ya | ya | ya |
| Kelola sesi dan QR, kirim pesan, unggah/hapus media | ya | ya | tidak |
| Lihat daftar API key | ya | ya | ya |
| Kelola API key, webhook, notifikasi alarm | ya | tidak | tidak |
| Kelola tim, lihat audit log, ekspor data | ya | tidak | tidak |
| Ganti nama atau hapus workspace | ya | tidak | tidak |

## 2. Modul produk

### Identity dan tenant

-   Registrasi, login, logout, refresh token.
-   Pembuatan tenant otomatis saat registrasi.
-   Keanggotaan tenant dan role; undangan dan permintaan bergabung.
-   Persetujuan pendaftaran workspace oleh platform admin (opsional,
    `REGISTRATION_APPROVAL`).
-   Kode pemulihan, ganti kata sandi/email, hapus dan pulihkan
    workspace.
-   API key per tenant dengan scopes dan revoke.

### WhatsApp sessions

-   Membuat, melihat, menghubungkan, memutuskan, reconnect, dan
    menghapus session.
-   QR/pairing hanya dapat dilihat oleh user berizin.
-   Status dan event lifecycle.
-   Satu owner engine aktif untuk satu session.

### Messaging

-   Kirim teks dan media sesuai kemampuan adapter.
-   Terima pesan dan event yang didukung.
-   Riwayat chat dan pesan, termasuk pesan yang diketik di ponsel.
-   Grup yang diaktifkan satu per satu oleh OWNER: baca dan balas dengan teks
    atau media (ADR-067).
-   Pustaka media: unggah sekali, kirim lewat `media_id`, dengan kuota
    penyimpanan.
-   Job asynchronous, status, attempt, retry terkontrol.
-   Idempotency key pada endpoint pengiriman.
-   Status `UNKNOWN` untuk hasil pengiriman ambigu.

### Integrasi

-   REST API versioned.
-   Webhook dengan HMAC signature, timestamp, retry, delivery log.
-   Socket.IO untuk dashboard realtime.

### Operasional

-   Usage metrics.
-   Audit log.
-   Health check dan worker heartbeat.
-   Backup dan restore.
-   Ekspor data workspace dan notifikasi alarm (Telegram/Slack).
-   Blasting pesan & media multi-sesi (template acak, jeda acak minimal 10 detik, jam operasional otomatis, batas kirim, dan pengaturan tersimpan; ADR-069).
-   Konsol platform: persetujuan, penangguhan, kuota, dan akun OWNER.
-   Monitoring resource dan queue.

## 3. Persyaratan non-fungsional

-   Tenant isolation by design.
-   Password hashing dengan algoritma modern yang sesuai.
-   API key hanya disimpan dalam bentuk hash; secret ditampilkan sekali
    saat dibuat.
-   Session credentials dienkripsi dan tidak pernah dikirim ke frontend.
-   Semua endpoint memiliki validasi input dan otorisasi.
-   Pagination untuk daftar dan riwayat.
-   Structured logging tanpa secret atau isi sensitif yang tidak
    diperlukan.
-   Rate limiting per tenant, API key, dan session.
-   Job claim aman terhadap pemrosesan ganda.
-   Graceful shutdown dan recovery.
-   Tidak ada klaim exactly-once delivery; gunakan at-least-once job
    processing dengan idempotency dan rekonsiliasi status.

## 4. Prinsip batas penggunaan

Batas session, pesan, concurrency, dan kapasitas harus dikonfigurasi dan
dapat diubah tanpa mengubah source code. Kuota workspace diatur
platform admin; OWNER hanya dapat melihatnya. Default awal harus konservatif
dan tidak boleh dianggap sebagai kapasitas produksi sebelum load test.

Pengiriman harus mengikuti kebijakan WhatsApp dan hukum yang berlaku.
Hindari spam, unsolicited bulk messaging, dan pola yang meningkatkan
risiko pembatasan akun.
