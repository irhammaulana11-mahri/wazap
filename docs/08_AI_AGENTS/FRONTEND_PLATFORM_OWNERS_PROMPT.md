# FRONTEND AI AGENT PROMPT --- Kelola akun pemilik di konsol platform (ADR-065)

Anda melanjutkan frontend WAZAP. Backend sudah siap. **Jangan** mengubah `backend/`, `docs/`, atau berkas tes; **jangan `git commit` atau `git push`**. Ikuti pola modal alasan + TOTP yang sudah dipakai untuk Tangguhkan/Aktifkan di `pages/platform/PlatformWorkspaceDetailPage.tsx`, dan pastikan rapi di 360 px serta mode gelap.

## API (`services/platformApi.ts`)
`GET /api/v1/platform/workspaces/:id` kini memberi per `owner_accounts[]`: `user_id`, `email`, `status` (keanggotaan), `account_status` (`ACTIVE`|`DISABLED`), `other_workspaces` (angka), `platform_admin` (boolean).

| Fungsi | Metode dan jalur | Respons `data` |
|---|---|---|
| `disableOwner` | `POST /api/v1/platform/workspaces/${id}/owners/${userId}/disable` | `{ user_id, account_status }` |
| `enableOwner` | `POST .../owners/${userId}/enable` | `{ user_id, account_status }` |
| `issueOwnerRecovery` | `POST .../owners/${userId}/recovery-codes` | `{ user_id, email, recovery_codes: string[] }` |

Body ketiganya tepat `{ reason, otp }` (alasan 3-500 karakter; field lain ditolak).

Galat: `404` akun bukan pemilik workspace ini; `409 PROTECTED_ACCOUNT`; `409 INVALID_STATE` (status sudah berubah: muat ulang detail); `401 INVALID_OTP`; `429` (pakai penanganan yang sudah ada).

## Halaman detail workspace, daftar akun pemilik
-   Tampilkan lencana status akun (Aktif/Nonaktif) dan, bila `other_workspaces > 0`, "anggota di N workspace lain".
-   Tombol per akun: **Nonaktifkan akun** (bila aktif), **Aktifkan akun** (bila nonaktif), **Terbitkan kode pemulihan** (hanya bila aktif).
-   Bila `platform_admin`: tanpa tombol; tulis "Akun admin platform, dikelola lewat server".
-   Teks di modal **sebelum** konfirmasi:
    -   Nonaktifkan: "Akun tidak dapat masuk dan semua sesi login dicabut, di semua workspace akun ini. API key, sesi WhatsApp, dan webhook workspace tetap berjalan; tangguhkan workspace bila perlu."
    -   Terbitkan kode: "Pemegang kode dapat mengambil alih akun ini. Pastikan identitas pemohon lewat jalur lain (misalnya telepon) sebelum melanjutkan. Kode lama akan hangus." Sertakan kotak centang "Saya sudah memastikan identitas pemohon" yang wajib dicentang.

## Setelah kode terbit
-   Tampilkan 8 kode di modal yang tidak tertutup oleh klik di luar atau tombol Esc, dengan tombol salin dan tombol "Sudah saya serahkan". Tulis bahwa kode hanya tampil sekali.
-   Simpan **hanya di state komponen**; kosongkan saat modal ditutup. Dilarang: `localStorage`/`sessionStorage`, `console`, cache React Query (jangan `setQueryData`; panggil mutasi dengan `gcTime: 0`).

## Label audit
Tambahkan `account.disabled` ("Akun pemilik dinonaktifkan"), `account.enabled` ("Akun pemilik diaktifkan"), `account.recovery_issued` ("Kode pemulihan diterbitkan") di halaman audit platform, riwayat di detail workspace, dan `AuditLogsPage.tsx` milik workspace (tabel dan kartu ponsel, serta pilihan filter).

## Selesai bila
```bash
cd backend && npm run test:accept:owners   # 5 tes
cd frontend && npm run build
```
Keduanya hijau dan tes frontend lain tetap lulus. Bila sebuah tes tampak salah, hentikan dan laporkan alasannya.
