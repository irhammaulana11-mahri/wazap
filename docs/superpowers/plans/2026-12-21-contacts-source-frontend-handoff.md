# Perintah untuk Antigravity: Asal Kontak di Halaman Kontak (lanjutan ADR-068)

> Ditulis oleh Claude Code (backend) untuk Antigravity (frontend). Salin bagian "Perintah" ke Antigravity.

## Latar belakang
ADR-068: kontak kini juga diambil dari anggota grup WhatsApp yang diaktifkan (menu **Koneksi & API -> Sesi -> tombol "Grup WhatsApp" -> aktifkan grup**). `GET /api/v1/contacts` sudah menggabungkannya, tetapi frontend belum menyesuaikan: tipe `ContactItem` tidak memuat `source`/`lid`, dan halaman Kontak menampilkan `+{phone}` untuk semua baris (anggota tanpa nomor akan tampil `+null`).

## Kontrak backend (final, sudah teruji; jangan diubah dari frontend)
`GET /api/v1/contacts?page=&page_size=&source=` (semua opsional; key lain ditolak 400):
- `source=chat` -> kontak yang pernah berchat 1:1 (nilai `chat` dan `both`); `source=group` -> anggota grup aktif (nilai `group` dan `both`); tanpa `source` -> semua.
- Item: `{ phone: string|null, lid: string|null, name: string|null, last_message_at: string|null, chats: number, source: 'chat'|'group'|'both' }`.
- `phone = null` berarti WhatsApp tidak mengungkap nomor anggota grup itu (hanya `lid`). Meta: `{ page, page_size, total }`.
- Referensi: `docs/02_BACKEND/API_CONTRACT.md` (bagian Contacts) dan `docs/02_BACKEND/openapi.json`.

## Perintah
Batas kerja: hanya `frontend/` dan tes penerimaan `backend/test/frontend-contacts-source.test.ts` (baru; pola sama dengan `frontend-groups.test.ts`). **Jangan mengubah kode backend lain.** Bila kontrak kurang, catat sebagai permintaan perubahan kontrak, jangan ubah sendiri.

1. `frontend/src/types/index.ts`: `ContactItem` -> `phone: string | null; lid: string | null; name: string | null; source: 'chat' | 'group' | 'both'` (tetap `last_message_at`, `chats`).
2. `frontend/src/services/api.ts` `getContacts(page, page_size, source?)`: kirim `source` hanya bila diisi.
3. `frontend/src/pages/ContactsPage.tsx`:
   - Lencana asal per baris: `chat` = "Chat", `group` = "Grup", `both` = "Chat & Grup" (warna berbeda, kontras baik di mode terang/gelap, teks bukan hanya warna).
   - Filter asal (Semua / Chat / Grup) yang memakai parameter `source` ke API (bukan menyaring halaman yang sudah dimuat), mereset ke halaman 1 saat berganti, dan tercermin di URL (`?source=`).
   - Baris `phone = null`: jangan tampilkan `+null`; tampilkan "Nomor disembunyikan WhatsApp" (gaya redup) dan nama bila ada; avatar tidak boleh bergantung pada `phone` (gunakan nama, atau ikon pengguna). Pencarian klien yang sudah ada harus tetap aman terhadap `phone`/`name` null.
   - Teks bantu/keadaan kosong: bila filter Grup kosong, arahkan ke "Koneksi & API -> Grup WhatsApp untuk mengaktifkan grup".
   - Tombol aksi yang butuh nomor (mis. kirim/buka chat) dinonaktifkan untuk `phone = null`.
   - Pertahankan: paginasi, loading/error/kosong, 360 px, mode gelap, bahasa Indonesia.
4. `frontend/src/pages/BlastPage.tsx` (wizard langkah 1, "pilih dari kontak"): jangan menampilkan kontak `phone = null` sebagai bisa dipilih (backend melewati LID); sebut "N kontak tanpa nomor tidak dapat dipilih". Opsional: pakai `source` bila filter asal berguna di sana.
5. Pemakai `getContacts`/`ContactItem` lain (mis. `ChatsPage`, ekspor): cek dengan `grep -rn "ContactItem\|getContacts" frontend/src` dan pastikan tidak ada yang memakai `phone` tanpa penanganan `null`.
6. Tes penerimaan `backend/test/frontend-contacts-source.test.ts` (baca sumber seperti `frontend-blast.test.ts`): tipe memuat `source`/`lid` dan `phone: string | null`; `getContacts` mengirim `source` hanya bila ada; ContactsPage memuat lencana tiga nilai, filter yang memanggil API, dan penanganan `phone` null (tidak ada `+${...phone}` tanpa penjaga); BlastPage menyaring kontak tanpa nomor.
7. Verifikasi sebelum menandai selesai: `cd frontend && npm run build`; `cd backend && node --import tsx --test test/frontend-*.test.ts test/docs.test.ts`; periksa tampilan di peramban (desktop dan 360 px, terang/gelap) dengan data yang memuat ketiga jenis `source` dan satu kontak `phone = null`. Jangan klaim selesai tanpa menjalankannya.
8. Perbarui: `docs/03_FRONTEND/FRONTEND_PROGRESS.md`, `docs/03_FRONTEND/PAGE_SPECIFICATION.md` (halaman Kontak), `CHANGELOG.md`. **Jangan commit atau push**; pemilik produk yang memutuskan. Jangan menyentuh berkas di luar lingkup di atas.
