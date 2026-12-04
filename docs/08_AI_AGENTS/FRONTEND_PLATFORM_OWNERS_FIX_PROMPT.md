# Prompt perbaikan: kelola akun pemilik di konsol platform (ADR-065)

Pekerjaan Anda sebelumnya lulus tes penerimaan, tetapi render konsol pada lebar 360 px dengan API tiruan menemukan cacat berikut. Perbaiki hanya di `frontend/`. Jangan mengubah backend, tes, atau kontrak API.

## 1. Satu TOTP salah ketik mengeluarkan operator (penting)

`requestPlatform` di `src/services/platformApi.ts` memanggil `platformSession.clear()` untuk SEMUA status 401. Backend menjawab 401 `INVALID_OTP` bila kode TOTP salah, padahal sesi masih sah.

Yang terjadi sekarang: operator salah ketik TOTP, token dibuang diam-diam, percobaan kedua dengan kode benar terkirim TANPA token, dan layar tetap menampilkan "Kode TOTP tidak valid". Operator tidak bisa tahu bahwa ia sudah keluar.

Perbaikan:
- Baca badan respons dulu; pada 401, buang sesi hanya bila `error.code !== 'INVALID_OTP'`. Bila badan bukan JSON, 401 tetap membuang sesi.
- Ini berlaku untuk semua tindakan ber-TOTP (kuota, tangguhkan, aktifkan, setujui, tolak, akun pemilik).
- Di `formatOwnerMutationError`, pesan "Kode TOTP tidak valid" hanya untuk `err.code === 'INVALID_OTP'`. Hapus syarat `err.status === 401`.

## 2. Sesi benar-benar berakhir tidak mengarahkan ke login

`setPlatformUnauthorizedHandler` tidak dipanggil di mana pun. Daftarkan di konsol platform (misalnya di `PlatformLayout`) agar 401 selain `INVALID_OTP` mengarahkan ke `/platform/login`.

## 3. Modal kode pemulihan terpotong di ponsel

Pada 360×740 judul terpotong di atas dan tombol "Sudah saya serahkan" terpotong di bawah. Modal tidak bisa digulir dan memang tidak bisa ditutup dengan Esc atau klik latar, sehingga di layar yang lebih pendek operator terjebak.

Perbaikan: batasi tinggi modal (misalnya `max-h-[calc(100dvh-2rem)] flex flex-col`), jadikan bagian isi `flex-1 min-h-0 overflow-y-auto`, dan biarkan tajuk serta tombol selalu terlihat. Dua kolom kode di ponsel boleh dipakai bila muat. Tetap tidak boleh tertutup lewat latar atau Esc.

## 4. Kecil

- Saat menekan "Sudah saya serahkan", panggil juga `issueRecoveryMutation.reset()`. Sekarang kode masih tersimpan di `issueRecoveryMutation.data` setelah modal ditutup.
- 429 dengan `code` `ACCOUNT_LOCKED` berarti akun admin terkunci karena TOTP salah berulang. Tampilkan itu, jangan "Terlalu banyak permintaan".

## Verifikasi

    cd backend && npm run test:accept:owners
    cd frontend && npm run build

Semua tes penerimaan harus lulus. Uji manual di lebar 360 px: salah ketik TOTP lalu masukkan yang benar (harus berhasil tanpa login ulang).
