# FRONTEND AI AGENT PROMPT --- Kelengkapan web: 404, meta, ikon, robots/sitemap, privasi, loading

Anda melanjutkan frontend WAZAP (React/Vite). **Jangan mengubah** `backend/`, `docs/`, `deploy/`, atau berkas tes. Aturan `FRONTEND_AGENT_PROMPT.md` berlaku (**jangan `git commit`/`git push`**, tanpa data tiruan). WAZAP adalah **aplikasi privat di balik login**, bukan situs pemasaran: halaman publik hanya `/login`, `/register`, `/forgot-password`, `/privacy` (baru).

## Hasil pemeriksaan (2026-12-04)

| # | Item | Keadaan sekarang |
|---|---|---|
| 1 | Halaman 404 | **Tidak ada.** `App.tsx`: `path="*"` mengalih ke `/` |
| 2 | CTA di atas lipatan | Tidak ada halaman arahan; wajah publik = login/daftar. Belum diperiksa visual |
| 3 | Judul tiap halaman | **Tidak ada**: satu `<title>` statis |
| 4 | Meta description | **Tidak ada** |
| 5 | Gambar Open Graph | **Tidak ada** |
| 6 | Favicon lengkap | **Sebagian**: `favicon.ico` ada; `logo-icon.png` 748x748 (~648 KB) dipakai sebagai ikon 32x32 dan apple-touch; tanpa manifest, 192/512, `theme-color` |
| 7 | robots.txt | **Tidak ada** (`/robots.txt` di produksi mengembalikan HTML aplikasi) |
| 8 | sitemap.xml | **Tidak ada** (sama, mengembalikan HTML) |
| 9 | Alt text | **Sudah**: 16 dari 16 `<img>` punya `alt` tidak kosong. Pertahankan |
| 10 | Loading states | **Sebagian besar ada**; `ProfilePage.tsx` memakai `useQuery` tanpa indikator memuat |
| 11 | Kebijakan privasi | **Tidak ada** |
| 12 | Analytics | **Tidak ada** (sengaja tidak diminta di tugas ini, lihat bawah) |

## Yang diminta
1.  **404:** `pages/NotFoundPage.tsx` untuk `path="*"` (judul jelas, tombol kembali ke beranda/login, `<meta name="robots" content="noindex">` saat tampil). Jangan lagi mengalih diam-diam. Rute pengalihan lama (`/sessions`, `/api-keys`, `/webhooks`, `/messages`) tetap ada.
2.  **CTA:** pada 375x667 dan 1366x768, tombol utama login dan daftar harus terlihat tanpa menggulir; laporkan hasil pemeriksaan. Jangan membuat halaman arahan baru.
3.  **Judul dan 4. deskripsi:** hook `usePageMeta(title, description)` (tanpa dependensi baru) dipanggil di setiap halaman termasuk platform; bentuk `"<Halaman> · WAZAP"`; deskripsi berbahasa Indonesia, unik, 50-160 karakter. `index.html` memuat deskripsi bawaan. Jangan memasukkan data pengguna/workspace/nomor ke judul.
5.  **Open Graph:** `public/og-image.png` 1200x630 (< 300 KB, dari logo resmi) dan meta `og:title`, `og:description`, `og:type`, `og:image` (URL absolut `https://wazap.bolinggo.org/og-image.png`), `og:url`, `twitter:card` di `index.html`. (Perayap tidak menjalankan JavaScript: meta OG cukup yang statis.)
6.  **Ikon:** buat `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, `site.webmanifest`, `<meta name="theme-color">`; perbarui `index.html`. Kecilkan `logo-wazap.jpeg` (2816x1536, ~1,4 MB) ke ukuran tampil (< 100 KB) tanpa merusak rujukan.
7.  **robots.txt** (`public/`): izinkan `/login`, `/register`, `/privacy`; larang `/api/`, `/platform`, `/invite`, `/join`; sertakan baris `Sitemap:`. Ingat: robots.txt **bukan** pengaman, jangan mencantumkan jalur rahasia.
8.  **sitemap.xml** (`public/`): hanya `/login`, `/register`, `/privacy` dengan URL absolut.
10. **Loading:** indikator memuat dan galat di `ProfilePage.tsx` memakai `components/ui/LoadingState`/`ErrorState`.
11. **Privasi:** `pages/PrivacyPage.tsx` di `/privacy` (publik, tanpa login), ditautkan dari login dan daftar. Tandai jelas **"Draf, belum ditinjau"** dan sediakan konstanta untuk nama penanggung jawab dan email kontak berisi placeholder yang kasatmata (`[NAMA PENANGGUNG JAWAB]`, `[EMAIL KONTAK]`): **jangan mengarang nama, alamat, email, atau klaim hukum/sertifikasi.** Fakta yang boleh ditulis (bawaan sistem; pemilik wajib memverifikasi): data yang diproses = email dan nama akun, nomor tujuan dan isi pesan, berkas media, log audit, kredensial sesi WhatsApp (terenkripsi); isi pesan dibersihkan setelah 30 hari, baris pesan 180 hari, riwayat webhook 30 hari, permintaan bergabung 90 hari, workspace terhapus 30 hari, audit 365 hari; media disimpan sampai dihapus pengguna; cadangan database 14 hari; pesan diteruskan lewat jaringan WhatsApp (pihak ketiga); lalu lintas melewati Cloudflare.

## Analytics (butir 12): JANGAN dipasang dulu
Menunggu keputusan pemilik. Alasan: halaman `/invite` dan `/join` membawa token di fragmen URL, dan aplikasi memuat nomor telepon serta isi pesan; skrip pihak ketiga di sini berisiko membocorkannya. Jangan menambahkan skrip eksternal apa pun, termasuk font atau CDN baru.

## Kriteria penerimaan
```bash
cd backend && node --import tsx --test test/pending/frontend-webpolish.test.ts
cd frontend && npm run build
```
Jangan mengedit berkas tes. Laporkan: pemeriksaan CTA pada dua ukuran layar, ukuran berkas gambar baru, dan daftar placeholder yang harus diisi pemilik.
