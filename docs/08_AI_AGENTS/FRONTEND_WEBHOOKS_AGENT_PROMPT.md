# FRONTEND AI AGENT PROMPT --- Riwayat pengiriman webhook, detail percobaan, kirim ulang, dan tautan dokumentasi

Anda melanjutkan frontend WAZAP (React/Vite). Backend sudah siap dan **terkunci**: jangan mengubah `backend/`, `docs/`, atau berkas tes. Semua aturan di `FRONTEND_AGENT_PROMPT.md` tetap berlaku (tanpa data tiruan, **jangan `git commit` atau `git push`**, jangan menyimpan data sensitif di storage atau `console`).

## Konteks

Halaman Webhooks (`pages/WebhooksPage.tsx`) saat ini hanya punya tombol **Test Ping** (`api.testWebhook`). Backend sudah menyediakan riwayat pengiriman, detail per percobaan, dan kirim ulang, tetapi belum ada tampilannya. Akibatnya pengguna tidak bisa melihat mengapa webhook mereka gagal, dan tidak bisa mengirim ulang event yang `DEAD`. Pengguna integrasi juga belum punya jalan ke dokumentasi pemakaian yang kini tersedia di `/docs`.

Perilaku backend yang perlu dipahami (lihat `docs/04_INTEGRATION/WEBHOOK_SPECIFICATION.md`):

-   Pengiriman berstatus `PENDING` (menunggu/retry), `DELIVERED` (penerima menjawab 2xx), atau `DEAD` (gagal setelah semua percobaan, atau langsung gagal: URL internal terblokir, endpoint nonaktif).
-   Setelah 10 pengiriman `DEAD` berturut-turut endpoint **dinonaktifkan otomatis** (`disabled_reason = AUTO_CONSECUTIVE_FAILURES`). Pengiriman tertunda menjadi `DEAD` dan baru dapat dikirim ulang **setelah endpoint diaktifkan lagi**.
-   Jaminan *at-least-once*, urutan tidak dijamin; kirim ulang memakai `event_id` dan `delivery_id` yang sama (di mata penerima sama dengan retry).
-   Body respons penerima **tidak disimpan**; yang ada hanya kode HTTP, kode galat, dan durasi. Riwayat dihapus otomatis setelah 30 hari.

## Kontrak API (semua memakai klien `request` yang sudah ada: header otorisasi dan penanganan 401/refresh)

| Kebutuhan | Endpoint | Catatan |
|---|---|---|
| Daftar pengiriman | `GET /api/v1/webhooks/:id/deliveries?page=&page_size=&status=` | `status` ∈ `PENDING\|DELIVERED\|DEAD`; `page_size` bawaan 20, maks 100; respons `{data: WebhookDelivery[], meta:{page,page_size,total,total_capped}}`; `total_capped=true` berarti jumlahnya lebih besar dari `total` |
| Detail | `GET /api/v1/webhooks/:id/deliveries/:deliveryId` | `{data: WebhookDelivery & {attempt_history: Attempt[]}}` |
| Kirim ulang | `POST /api/v1/webhooks/:id/deliveries/:deliveryId/replay` | `202` + pengiriman; `409` bila masih `PENDING` atau endpoint nonaktif; `404` bila sudah terhapus (retensi) |

```ts
interface WebhookDelivery {
  id: string; endpoint_id: string; event: string; event_id: string;
  status: 'PENDING' | 'DELIVERED' | 'DEAD';
  attempts: number; max_attempts: number;
  next_attempt_at: string | null; delivered_at: string | null;
  last_status_code: number | null; last_error_code: string | null; last_duration_ms: number | null;
  created_at: string;
  attempt_history?: { attempt_number: number; started_at: string; duration_ms: number | null; status_code: number | null; error_code: string | null; outcome: string | null }[]; // hanya pada detail
}
```

## Yang diminta

### 1. Klien dan tipe
-   `types`: tambahkan `WebhookDelivery` (di atas) dan tipe respons berpaginasi bila belum ada.
-   `services/api.ts`: `getWebhookDeliveries(webhookId, { status?, page?, pageSize? })` (selalu kirim `page` dan `page_size`; teruskan `meta`), `getWebhookDelivery(webhookId, deliveryId)`, `replayWebhookDelivery(webhookId, deliveryId)` (`POST`). Jangan memanggil endpoint lain: **tidak ada** endpoint log, ekspor, atau retry selain tiga di atas.

### 2. Riwayat pengiriman per endpoint (halaman Webhooks)
-   Pada setiap endpoint tambahkan aksi **Riwayat pengiriman** (panel yang dapat dibuka, drawer, atau modal; pilih yang konsisten dengan halaman).
-   Tabel/daftar: waktu, event, status (lencana warna: `DELIVERED` hijau, `PENDING` kuning, `DEAD` merah), jumlah percobaan (`attempts/max_attempts`), kode HTTP terakhir, kode galat terakhir, durasi terakhir. Untuk `PENDING` tampilkan kapan percobaan berikutnya (`next_attempt_at`).
-   Filter status (Semua, `PENDING`, `DELIVERED`, `DEAD`) dan paginasi memakai `meta`. Jangan memuat semua halaman sekaligus. Bila `meta.total_capped`, tampilkan "lebih dari {total}".
-   Keadaan kosong ("Belum ada pengiriman"), memuat, dan galat (dengan tombol coba lagi) harus ada. Tombol **Segarkan** manual (tanpa polling agresif; bila ada polling, minimal 15 detik dan berhenti saat panel ditutup).

### 3. Detail percobaan
-   Klik satu pengiriman membuka detail: `event`, `event_id` (dapat disalin), status, dan tabel `attempt_history`: nomor percobaan, waktu mulai, durasi (`duration_ms`), kode HTTP (`status_code`), kode galat (`error_code`), dan hasil (`outcome`).
-   Beri penjelasan ramah untuk kode galat yang umum, dan tampilkan kode aslinya bila tidak dikenal (jangan menyembunyikannya). Contoh: `HTTP_ERROR` = penerima menjawab non-2xx atau mengalihkan (redirect tidak diikuti); `ENDPOINT_INACTIVE` = endpoint nonaktif; kode timeout/jaringan = penerima tidak terjangkau.
-   Jangan menampilkan atau menjanjikan isi body respons penerima (tidak disimpan). Tampilkan catatan singkat bahwa riwayat disimpan 30 hari.

### 4. Kirim ulang
-   Tombol **Kirim ulang** hanya pada pengiriman `DEAD`. Konfirmasi singkat dulu: penerima akan menerima `event_id` yang sama, jadi penerima harus idempoten.
-   Sukses: pesan "Dijadwalkan ulang" dan segarkan daftar. `409`: pesan jelas bahwa pengiriman masih berjalan atau endpoint nonaktif (arahkan mengaktifkan endpoint dulu). `404`: "Pengiriman sudah dihapus (riwayat disimpan 30 hari)" lalu segarkan. Jangan tampilkan galat mentah.
-   Cegah klik ganda (nonaktifkan tombol saat permintaan berjalan).

### 5. Endpoint nonaktif otomatis
-   `WebhooksPage.tsx` sudah membedakan `AUTO_CONSECUTIVE_FAILURES` (kartu merah). Lengkapi: tampilkan `consecutive_failures` dan teks petunjuk: "Perbaiki penerima, **aktifkan** endpoint lagi, lalu **kirim ulang** pengiriman yang gagal dari Riwayat pengiriman." Sediakan jalan pintas dari kartu itu ke Riwayat dengan filter `DEAD`.

### 6. Tautan Dokumentasi API
-   Tambahkan tautan **Dokumentasi API** di dashboard (sidebar bagian bawah atau halaman Koneksi & API; satu tempat cukup, pilih yang paling mudah ditemukan). Bentuk: `<a href="/docs" target="_blank" rel="noopener noreferrer">`. Gunakan jalur **relatif** `/docs` (Nginx meneruskannya ke API di kedua host); **jangan** menulis alamat produksi di kode.
-   Pada halaman Webhooks tambahkan tautan bantuan ke `/docs#webhook` dan `/docs#verifikasi` ("Cara memverifikasi tanda tangan").

## Yang TIDAK boleh dilakukan
-   Jangan menampilkan, menyimpan, atau mencatat `secret` webhook (hanya muncul sekali saat dibuat atau diputar; alur itu sudah ada, jangan ubah).
-   Jangan menyimpan riwayat pengiriman di `localStorage`/`sessionStorage` atau mencatatnya ke `console`.
-   Jangan menyentuh konsol platform (`pages/platform/*`, `services/platformApi.ts`), halaman lain di luar Webhooks dan satu tempat tautan dokumentasi, atau `backend/`.
-   Jangan menambah dependensi baru tanpa alasan kuat.

## Kriteria penerimaan

```bash
cd backend && npm run test:accept:webhooks     # 6 tes; saat ini 5 gagal pada frontend yang ada
cd frontend && npm run build
```
Semuanya harus hijau. **Jangan mengedit berkas tes** (`backend/test/pending/frontend-webhooks.test.ts`); bila sebuah tes tampak salah, hentikan dan laporkan alasannya. Tes ini membaca kode sumber (komentar dibuang), jadi syarat tidak dapat dipenuhi hanya dengan menulis komentar. Tes frontend lain yang sudah ada harus tetap lulus.

## Verifikasi manual yang dilaporkan (tanpa tangkapan layar rahasia)
Buat endpoint ke alamat yang menjawab 500, kirim Test Ping, lalu buka Riwayat: muncul pengiriman `PENDING` dengan percobaan berikutnya, lalu `DEAD`; buka detail dan lihat tiap percobaan. Perbaiki penerima, klik Kirim ulang: pengiriman menjadi `DELIVERED`. Kirim ulang pengiriman yang masih `PENDING`: pesan `409` yang jelas. Tautan Dokumentasi API terbuka di tab baru dari kedua host.
