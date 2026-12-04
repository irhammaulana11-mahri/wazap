# FRONTEND AI AGENT PROMPT --- Sisa perapihan tampilan ponsel

Perbaikan ponsel sebelumnya sudah diterima. Diukur dengan peramban pada lebar 360 px, tersisa tiga hal. **Jangan** mengubah `backend/`, `docs/`, atau berkas tes; **jangan `git commit` atau `git push`**. Desktop tidak boleh berubah.

1.  **`ChatsPage.tsx`, bilah atas** (pilihan sesi, Ekspor, Chat Baru): tidak melipat, sehingga halaman selebar 433 px di layar 360 px dan tombol "Chat Baru" di luar layar (juga di 412 px). Beri `flex-wrap` pada wadahnya; pilihan sesi dengan nama panjang tidak boleh mendorong lebar (`min-w-0`, `max-w-full`).
2.  **`ProfilePage.tsx`, judul email**: email 26 karakter membuat halaman selebar 423 px. Beri `break-all` pada `h1` dan `min-w-0` pada wadah induknya.
3.  **`AuditLogsPage.tsx`, kartu ponsel**: hanya menampilkan `details.name` dan `details.reason`. Tabel desktop juga menampilkan `details.changes` (nilai lama -> baru) dan isi `details` lainnya. Jadikan satu komponen `AuditDetails` yang dipakai kartu dan tabel supaya isinya sama. Sekalian: label peran `[OWNER]` jangan patah di tengah kata (`whitespace-nowrap`).

## Selesai bila
```bash
cd backend && npm run test:accept:mobile-fixes   # 3 tes
cd frontend && npm run build
```
Keduanya hijau dan tes frontend lain tetap lulus. Pada 360 px, `document.documentElement.scrollWidth` di `/chats` dan `/profile` harus 360. Bila sebuah tes tampak salah, hentikan dan laporkan alasannya.
