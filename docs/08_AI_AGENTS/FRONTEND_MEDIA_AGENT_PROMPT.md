# FRONTEND AI AGENT PROMPT --- Pustaka Media (unggah berkas, kuota penyimpanan, media_id)

Anda melanjutkan frontend WAZAP (React/Vite). Backend sudah selesai dan **terkunci**: jangan mengubah `backend/`, `docs/`, atau berkas tes. Semua aturan di `FRONTEND_AGENT_PROMPT.md` dan `FRONTEND_PLATFORM_AGENT_PROMPT.md` tetap berlaku (tanpa data tiruan, **jangan `git commit` atau `git push`**, klien platform terpisah dari klien pelanggan, token hanya di memori/mekanisme yang sudah ada, jangan menyentuh berkas di luar tugas ini).

## Konteks (backend ADR-059)

Pengguna dapat mengunggah berkas ke **Pustaka Media** workspace, mendapat `media_id`, lalu mengirim pesan media lewat API dengan `media_id` (bukan URL). Frontend dashboard saat ini **belum** mengirim media; tugas ini hanya mengelola pustaka dan kuotanya. Kontrak: `docs/02_BACKEND/API_CONTRACT.md` bagian "Pustaka media (ADR-059)" dan `docs/02_BACKEND/openapi.json`.

-   `POST /api/v1/media?filename=<nama>`: badan = **berkas mentah** (BUKAN JSON, BUKAN multipart/FormData). `Content-Type: application/octet-stream`; jenis berkas ditentukan server dari ISI. Respons `201 {id, kind, mimetype, filename, size_bytes, created_at}`. Galat: `413 PAYLOAD_TOO_LARGE` (melebihi batas), `415 UNSUPPORTED_MEDIA_TYPE` (jenis tidak didukung), `409 QUOTA_EXCEEDED` (kuota penyimpanan penuh), `400` (kosong/nama tidak valid), `503` (penyimpanan tidak tersedia).
-   `GET /api/v1/media?page&page_size`: `data[]` + `meta {page, page_size, total, used_bytes, limit_bytes, max_upload_bytes}` (`limit_bytes` bisa `null`).
-   `GET /api/v1/media/:id/content`: isi berkas (butuh header Authorization; **tidak ada URL publik**). `DELETE /api/v1/media/:id` -> `200 {id}`; `409 MEDIA_IN_USE` bila masih dipakai pesan yang belum terkirim.
-   Peran: OWNER dan MEMBER boleh mengunggah dan menghapus; VIEWER hanya melihat (backend menjawab 403 untuk VIEWER).
-   Kuota: `GET /api/v1/tenant/settings` kini memuat `limits.max_storage_mb`, `ceilings.max_storage_mb`, `minimums.max_storage_mb` (0), dan `used.storage_bytes` (persis) serta `used.storage_mb` (dibulatkan ke atas). Diatur HANYA oleh pemilik platform (konsol): `PATCH /api/v1/platform/workspaces/:id/quotas` dan `PATCH /api/v1/platform/defaults` menerima `max_storage_mb`; daftar/detail workspace memuat `limits.max_storage_mb` dan `used.storage_bytes/storage_mb`.
-   Riwayat pesan: `media` kini `{url: string | null, media_id: string | null, filename, mimetype}` (pesan dengan `media_id` memiliki `url: null`).
-   Jenis yang didukung: gambar JPEG/PNG/WebP/GIF, video MP4/3GP/MOV, audio OGG/MP3/AAC/M4A/WAV/AMR, dokumen PDF/DOC/DOCX/XLS/XLSX/PPT/PPTX/TXT/CSV. HTML/SVG/ZIP/EXE ditolak.

## Kriteria penerimaan

```bash
cd backend && FRONTEND_MEDIA_CHECK=1 node --import tsx --test test/frontend-media.test.ts test/frontend-contract.test.ts
cd frontend && npm run build
```
Semuanya harus hijau. **Jangan mengedit berkas tes**; bila sebuah tes tampak salah, hentikan dan laporkan alasannya. Tes `frontend-media` (6 tes) saat ini **gagal semua** pada frontend yang ada. Tes lain (`FRONTEND_ROLES_CHECK=1 FRONTEND_PLATFORM_CHECK=1 FRONTEND_APIKEYS_CHECK=1 FRONTEND_REGAPPROVAL_CHECK=1`) harus tetap lulus.

## Yang diminta

### 1. Klien API (`services/api.ts`) --- nama WAJIB persis
Tambahkan ke objek `api`:
-   `uploadMedia(file: File, filename?: string)`: `POST /api/v1/media?filename=${encodeURIComponent(filename ?? file.name)}` dengan `body: file`, `Content-Type: application/octet-stream`. **Jangan** memakai `FormData` dan jangan `JSON.stringify`. Pakai helper `request` yang ada (header Authorization, refresh 401 single-flight, penanganan galat); ia sudah tidak memaksa JSON bila `Content-Type` sudah diisi, tetapi pastikan badan `File` dikirim apa adanya.
-   `listMedia(page = 1, pageSize = 50)`: `GET /api/v1/media?page=..&page_size=..`; kembalikan `{ items, meta }` (butuh `meta.used_bytes`, `limit_bytes`, `max_upload_bytes`, `total`). Jangan membuang `meta`.
-   `deleteMedia(id)`: `DELETE /api/v1/media/${id}`.
-   `getMediaBlob(id)`: `GET /api/v1/media/${id}/content` dan kembalikan `Blob` (`response.blob()`), memakai token dan alur refresh 401 yang sama (perluas `request` secara minimal dengan opsi tipe respons, atau tulis fungsi pendamping yang memakai ulang logika token/refresh; jangan menduplikasi logika refresh). Dipakai untuk pratinjau dan unduhan karena tidak ada URL publik.
-   Tipe: `MediaItem {id, kind, mimetype, filename, size_bytes, created_at}` dan `MediaListMeta`.

### 2. Halaman "Pustaka Media" (`pages/MediaPage.tsx`, rute `/media`)
-   Daftarkan rute `/media` di `App.tsx` (area pelanggan, setelah login) dan tambahkan menu **"Pustaka Media"** di kelompok "Integrasi & Gateway" pada `components/layout/Sidebar.tsx` (setelah "Koneksi & API"; semua peran melihatnya). Perbarui judul header bila ada pemetaan (`Header.tsx`).
-   **Bilah pemakaian** di atas: "Terpakai X dari Y" (`used_bytes`/`limit_bytes`, format KB/MB), persentase, dan warna: normal; kuning bila >= 80%; merah bila >= 100%. Bila `limit_bytes` null tampilkan hanya terpakai. Jelaskan bahwa kuota diatur pemilik platform.
-   **Unggah:** tombol "Unggah berkas" dan area seret-lepas (drag and drop); boleh beberapa berkas berurutan. **Periksa di klien sebelum mengirim**: ukuran > `meta.max_upload_bytes` ditolak dengan pesan jelas ("Maksimal N MB per berkas") tanpa memanggil API; tampilkan indikator proses per berkas. Petakan galat server ke pesan ramah: `QUOTA_EXCEEDED` -> "Kuota penyimpanan penuh. Hapus berkas lama atau hubungi pemilik platform untuk menambah kuota."; `UNSUPPORTED_MEDIA_TYPE` -> "Jenis berkas tidak didukung" (sebut daftar jenis yang didukung); `PAYLOAD_TOO_LARGE` -> pesan ukuran; `SERVICE_UNAVAILABLE` (503) -> "Penyimpanan sementara tidak tersedia, coba lagi"; lainnya pesan umum. Setelah berhasil segarkan daftar dan bilah pemakaian.
-   **Daftar** (tabel atau kartu): ikon jenis, nama berkas, jenis, ukuran, tanggal, dan **media_id** dengan tombol salin. Untuk gambar tampilkan **pratinjau kecil** yang diambil lewat `api.getMediaBlob` (karena butuh Authorization) menjadi `URL.createObjectURL`; muat malas (hanya yang terlihat), **panggil `URL.revokeObjectURL`** saat komponen dibongkar atau daftar berubah (hindari kebocoran memori). Tombol **Unduh** memakai `getMediaBlob` lalu tautan sementara dengan atribut `download` (nama berkas asli), dan mencabut URL setelahnya.
-   **Hapus** dengan dialog konfirmasi jujur: "Berkas dihapus permanen dan tidak dapat dipulihkan; pesan yang sudah terkirim tidak terpengaruh." Tangani `MEDIA_IN_USE` ("Berkas masih dipakai pesan yang belum terkirim; tunggu sampai terkirim atau batalkan pesannya") dan `404` (anggap sudah terhapus, segarkan daftar tanpa galat merah).
-   **Peran:** sembunyikan/nonaktifkan "Unggah" dan "Hapus" untuk VIEWER (pakai mekanisme peran yang sudah dipakai halaman lain, mis. `role === 'VIEWER'`); VIEWER tetap dapat melihat, menyalin media_id, dan mengunduh.
-   **Salin media_id** memakai pola yang sama dengan penyalinan kunci API: `await navigator.clipboard.writeText(...)` di dalam `try/catch`; "Tersalin" hanya setelah berhasil; bila gagal tampilkan pesan dan biarkan teks media_id dapat dipilih.
-   Keadaan kosong ("Belum ada berkas") dengan penjelasan singkat cara memakai media_id di API (`POST /messages/send-media` dengan `media_id`), keadaan memuat, dan galat dengan tombol coba lagi.
-   **Jangan** menyimpan berkas, isi, atau token di `localStorage`/`sessionStorage`/IndexedDB; jangan mencatat isi berkas ke `console`.

### 3. Kuota penyimpanan di pengaturan pelanggan
-   Perbarui tipe di `types/index.ts` (limits/ceilings/minimums memuat `max_storage_mb`; `used` memuat `storage_bytes` dan `storage_mb`) dan `SettingsPage.tsx` (tab kuota): tambahkan kartu **"Penyimpanan Media"** hanya-baca: terpakai (`used.storage_mb` atau byte persis) dari `limits.max_storage_mb` MB, bilah dan warna seperti di atas, dengan tautan ke halaman Pustaka Media. Ikuti gaya empat kartu kuota yang ada (OWNER pun hanya-baca).
-   Bila `UsagePage`/`DashboardPage` menampilkan daftar kuota yang sama, tambahkan baris penyimpanan di sana bila datanya sudah tersedia dari respons yang dipakai; jika tidak, jangan menambah permintaan baru.

### 4. Konsol platform: kuota penyimpanan
Hanya di `services/platformApi.ts` dan `pages/platform/*`:
-   Tipe: `limits.max_storage_mb` dan `used.storage_bytes`/`storage_mb` pada workspace; payload kuota workspace dan kuota bawaan menerima `max_storage_mb?: number`. Metode yang menyusun `cleanBody` (ubah kuota workspace dan ubah kuota bawaan) harus **menyertakan** `max_storage_mb` bila terisi (field asing/undefined tetap dibuang seperti kuota lain).
-   `PlatformWorkspaceDetailPage.tsx`: tambahkan kolom **"Batas Penyimpanan Media (MB)"** pada formulir kuota (min `minimums.max_storage_mb` = 0, maks `ceilings.max_storage_mb` dari API) dan tampilkan pemakaian ("Penyimpanan: X MB dari Y MB"); galat `LIMIT_BELOW_USAGE` ditampilkan seperti kuota lain. `PlatformDefaultsPage.tsx`: tambahkan kolom yang sama untuk kuota bawaan. Daftar workspace boleh menampilkan ringkas pemakaian bila sudah ada kolom pemakaian lain. **Jangan** menampilkan nama atau isi berkas (platform memang tidak memilikinya).

### 5. Pesan dengan media_id
-   Di `types/index.ts` perbarui tipe pesan: `media` adalah `{ url: string | null; media_id: string | null; filename: string | null; mimetype: string | null } | null`. Telusuri semua tempat yang membaca `media.url` (mis. `ChatsPage.tsx`, `MessagesPage.tsx`) dan pastikan tidak membuat tautan/`<img src>` dari `url` yang `null`: untuk pesan ber-`media_id` tampilkan nama berkas dan jenisnya (tanpa tautan) atau tombol unduh lewat `getMediaBlob` bila berkasnya masih ada (404 = "Berkas sudah dihapus").

## Yang TIDAK boleh dilakukan
-   Jangan memakai `FormData`/multipart atau mengubah isi berkas di klien; jangan mengunggah ke layanan lain; jangan membuat URL publik atau tautan langsung ke `/api/v1/media/:id/content` tanpa Authorization (`<img src>`/`<a href>` langsung akan gagal 401).
-   Jangan menambahkan fitur kirim media dari dashboard, kompresi gambar, atau pratinjau video/PDF di tugas ini.
-   Jangan menyentuh halaman di luar yang disebut, dan jangan menambahkan tautan konsol platform di area pelanggan.

## Verifikasi manual yang dilaporkan (tanpa tangkapan layar berisi data pelanggan)
Unggah PNG kecil: muncul di daftar dengan pratinjau dan media_id yang dapat disalin; bilah pemakaian bertambah. Unggah berkas > batas: ditolak di klien tanpa panggilan jaringan. Unggah `.exe` atau HTML bernama `.png`: ditolak dengan pesan jenis tidak didukung. Isi sampai kuota (minta pemilik platform menurunkannya): pesan kuota penuh. Hapus berkas: hilang dari daftar dan pemakaian turun. Masuk sebagai VIEWER: tombol unggah dan hapus tidak tersedia, salin dan unduh tetap bisa. Di konsol platform ubah "Batas Penyimpanan Media" suatu workspace dan lihat berlaku di pengaturan pelanggan; menurunkan di bawah pemakaian menampilkan galat. Laporkan berkas yang diubah dan hasil kedua perintah penerimaan.
