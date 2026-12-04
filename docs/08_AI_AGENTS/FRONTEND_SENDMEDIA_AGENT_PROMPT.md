# FRONTEND AI AGENT PROMPT --- Kirim gambar dan berkas dari dashboard

Anda melanjutkan frontend WAZAP (React/Vite). Backend sudah siap dan **terkunci**: jangan mengubah `backend/`, `docs/`, atau berkas tes. Semua aturan di `FRONTEND_AGENT_PROMPT.md` tetap berlaku (tanpa data tiruan, **jangan `git commit` atau `git push`**, tanpa data sensitif di storage atau `console`).

## Konteks (sudah diperiksa di kode)
-   Menu **Pustaka Media** (`pages/MediaPage.tsx`) hanya mengunggah, melihat, menghapus, dan menyalin `media_id`. **Tidak ada tempat di dashboard untuk mengirim gambar/berkas.**
-   Pengiriman teks ada di `pages/ChatsPage.tsx` (komposer percakapan dan laci "Chat Baru / Kirim Pesan"). Rute `/messages` mengalih ke `/chats`; `pages/MessagesPage.tsx` diimpor tetapi **tidak dirender di mana pun**, jadi jangan menaruh fitur di sana.
-   Klien sudah punya `uploadMedia`, `listMedia`, `getMediaBlob`, `sendMessage` (`services/api.ts`). Belum ada `sendMedia`.

## Kontrak API
`POST /api/v1/messages/send-media` (OWNER/MEMBER) -> `202 {data:{job_id,status}}`. Header `Idempotency-Key` (UUID baru per tindakan kirim; sama saat percobaan ulang tindakan yang sama).

| Field | Aturan |
|---|---|
| `session_id`, `to` | wajib; `to` 8-15 digit dengan kode negara |
| `type` | `image` \| `video` \| `audio` \| `document` (sesuaikan dengan `kind` berkas pustaka) |
| `media_id` | dari pustaka. **Jangan** kirim `url` bersamaan |
| `caption` | opsional, maks 1024; **tidak boleh** untuk `audio` |
| `filename` | opsional, hanya `document` |
| `priority`, `scheduled_at` | opsional, sama seperti teks |

Body ketat: field tak dikenal = 400. Unggah: `POST /api/v1/media?filename=` (berkas mentah, maks 2 MB).

Galat yang harus diberi pesan jelas: `SESSION_UNAVAILABLE` 409 (sesi belum terhubung), `PAYLOAD_TOO_LARGE` 413 (lebih dari 2 MB), `UNSUPPORTED_MEDIA_TYPE` 415, `QUOTA_EXCEEDED` 409 (kuota penyimpanan penuh), `QUEUE_FULL`/`RATE_LIMITED` 429 (hormati `Retry-After`), `VALIDATION_ERROR` 400 (tampilkan rinciannya), `NOT_FOUND` (berkas sudah dihapus: segarkan daftar).

## Yang diminta
1.  `services/api.ts`: `sendMedia({session_id, to, type, media_id, caption?, filename?}, idempotencyKey?)` memakai klien `request` yang sama.
2.  Komponen **pemilih lampiran** yang dipakai ulang: tab "Pustaka" (pilih dari `listMedia`, tampilkan nama, jenis, ukuran, pratinjau gambar lewat `getMediaBlob`; `URL.revokeObjectURL` setelah dipakai) dan tab "Unggah baru" (cek ukuran maks 2 MB di klien sebelum unggah, lalu `uploadMedia`). Sebutkan bahwa berkas yang diunggah tersimpan di pustaka sampai dihapus dan dihitung ke kuota.
3.  `ChatsPage.tsx`: tombol lampiran (ikon klip, `aria-label="Lampirkan berkas"`) pada komposer percakapan **dan** pada laci kirim pesan baru. Sebelum kirim: pratinjau, caption (disembunyikan untuk audio), nama berkas (dokumen).
4.  `MediaPage.tsx`: aksi **Kirim** pada setiap berkas, membuka dialog pilih sesi `CONNECTED`, nomor tujuan, dan caption.
5.  Status: tombol nonaktif dan indikator saat unggah/kirim (cegah klik ganda); setelah `202` tampilkan "Dimasukkan ke antrean" (BUKAN "terkirim") dan segarkan percakapan.
6.  Peran `VIEWER` tidak melihat tombol kirim/lampiran (backend juga menolak).

## Yang TIDAK boleh
-   Jangan menyimpan berkas atau pratinjau di `localStorage`/`sessionStorage`; jangan mencatat nomor tujuan atau isi berkas ke `console`.
-   Jangan merender berkas pengguna sebagai HTML (SVG/HTML tidak boleh dipratinjau); pratinjau hanya `<img>`/`<video>`/`<audio>` dari blob.
-   Jangan mengubah konsol platform atau `backend/`.

## Kriteria penerimaan
```bash
cd backend && node --import tsx --test test/pending/frontend-sendmedia.test.ts
cd frontend && npm run build
```
Jangan mengedit berkas tes; bila sebuah tes tampak salah, hentikan dan laporkan. Tes frontend lama harus tetap lulus.

## Verifikasi manual yang dilaporkan
Kirim satu gambar dengan caption dari percakapan, satu dokumen dari Pustaka Media, coba berkas 3 MB (pesan jelas, tidak terunggah), dan coba saat sesi terputus (pesan `SESSION_UNAVAILABLE`). Sertakan hasil `npm run build`.
