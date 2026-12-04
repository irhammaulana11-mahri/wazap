# FRONTEND AI AGENT PROMPT --- Perbaikan hasil review kirim media dan halaman privasi

Aturan sama dengan `FRONTEND_SENDMEDIA_AGENT_PROMPT.md` (jangan ubah `backend/`, `docs/`, tes; jangan `git commit`/`push`). Kerjakan semua butir; butir 1 paling penting.

## 1. (PENTING) Lampiran terbawa ke percakapan lain
`pages/ChatsPage.tsx` tidak mereset apa pun saat `selectedChat` berubah. Pengguna melampirkan berkas di percakapan A, mengklik percakapan B, lalu menekan Kirim: **berkas terkirim ke B** (kebocoran ke penerima yang salah). Tambahkan `useEffect` dengan dependensi `[selectedChat?.id]` yang memanggil `setReplyMedia(null)`, `setReplyText('')`, `setReplyDocFilename('')`, dan `setReplyIdemKey(crypto.randomUUID())`; tutup juga pemilih lampiran bila sedang terbuka untuk balasan. Pastikan mengganti sesi (yang mengosongkan `selectedChat`) ikut tercakup.

## 2. Nomor berawalan `+` diberi kode negara kedua kali
Pada laci Chat Baru dan dialog Kirim di `MediaPage.tsx`: `+60 12...` dengan pilihan negara 62 menjadi `626012...` (nomor lain). Bila masukan diawali `+` atau `00`, pakai kode negara dari masukan (jangan tambahkan pilihan). Tampilkan "Akan dikirim ke: <nomor akhir>" di bawah kolom nomor sebelum tombol Kirim.

## 3. Galat dan tipe
-   `mapSendMediaError`: tambahkan `IDEMPOTENCY_CONFLICT` ("Isi berubah setelah percobaan sebelumnya. Tekan Kirim sekali lagi.") lalu buat kunci idempotensi baru agar percobaan berikutnya berhasil. Buat kunci baru juga saat nomor, sesi, caption, atau lampiran berubah.
-   `services/api.ts` `sendMedia`: `priority?: number` (0-9), bukan `'HIGH' | 'NORMAL' | 'LOW'`.

## 4. Halaman privasi (lengkapi, jangan mengarang)
Tambahkan yang kini terlewat: nama kontak/pengirim pesan masuk; alamat IP pada log keamanan dan server; pemberitahuan keamanan ke pengelola lewat **Telegram** (pihak ketiga; memuat email yang disamarkan dan nama workspace); data diteruskan ke URL webhook yang didaftarkan pengguna sendiri. Placeholder `[NAMA PENANGGUNG JAWAB]` dan `[EMAIL KONTAK]` serta label "Draf, belum ditinjau" TETAP.

## 5. Bersih-bersih
`public/logo-icon.png` (~648 KB) tidak lagi dirujuk: hapus.

## Kriteria penerimaan
`cd backend && node --import tsx --test test/pending/frontend-sendmedia.test.ts test/pending/frontend-webpolish.test.ts` dan `cd frontend && npm run build` hijau.
Uji manual: lampirkan berkas di percakapan A, klik percakapan B: lampiran dan teks harus hilang.
