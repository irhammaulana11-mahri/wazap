# FRONTEND AI AGENT PROMPT --- Perapihan tampilan ponsel

Anda melanjutkan frontend WAZAP (React/Vite/Tailwind). **Jangan** mengubah `backend/`, `docs/`, atau berkas tes; **jangan `git commit` atau `git push`**. Tampilan desktop (`md` ke atas) tidak boleh berubah. Uji pada lebar 360 px, mode terang dan gelap.

Temuan dari ponsel asli (Android, mode gelap):

## 1. Chats (`pages/ChatsPage.tsx`) --- paling penting
Daftar obrolan dan percakapan tersusun vertikal dalam satu kotak `max-h-[780px] overflow-hidden`, sehingga kolom balasan terpotong dan tidak terlihat.
-   Di bawah `md`: tampilkan **daftar ATAU percakapan**. Tanpa percakapan terpilih: daftar saja. Setelah dipilih: percakapan saja, dengan tombol kembali di header (`aria-label="Kembali ke daftar obrolan"`, `setSelectedChat(null)`).
-   Tinggi memakai `dvh` agar kolom balasan selalu terlihat, juga saat bilah alamat peramban muncul; batas `max-h` hanya mulai `md:`.
-   Header percakapan: nama dan lencana sesi tidak boleh saling mendesak (`min-w-0`, `truncate`).
-   Tab "Log Antrean" harus tetap bisa dipakai di ponsel.
-   Perilaku yang ada **harus tetap**: lampiran dan teks balasan direset saat pindah percakapan.

## 2. Kontak (`pages/ContactsPage.tsx`)
Tabel lebih lebar dari layar dan terpotong (`overflow-hidden`), kolom Aksi tidak terjangkau; nama patah tiga baris.
-   Di bawah `md`: daftar kartu (nama, nomor, pesan terakhir, aksi). Tabel `hidden md:block`.
-   Kotak cari selebar layar; tombol "Ekspor Kontak" di bawahnya atau sejajar tanpa patah baris.

## 3. Log Audit (`pages/AuditLogsPage.tsx`)
Email pelaku terpotong; kolom Aksi, Target, dan IP tidak terlihat.
-   Di bawah `md`: kartu per catatan berisi waktu, pelaku (`break-all`), aksi, target/detail, IP. Tabel `hidden md:block`.

## 4. Tim (`pages/TeamPage.tsx`)
-   Baris tab: `overflow-x-auto`, label `whitespace-nowrap`. Sekarang tab ketiga terpotong dan label patah baris.
-   Angka pada lencana "Undangan" **tidak terlihat** di mode gelap: `.dark .text-amber-800` di `index.css` membuat teks terang, sedangkan `bg-amber-100` tetap terang. Perbaiki (dan lencana `bg-emerald-100` yang sama). Periksa pola serupa di halaman lain.

## Sekalian diperiksa
Tabel di `ProfilePage.tsx` pada 360 px: tidak boleh ada kolom yang tidak terjangkau.

## Selesai bila
```bash
cd backend && npm run test:accept:mobile    # 6 tes
cd frontend && npm run build
```
Keduanya hijau, dan tes frontend lain tetap lulus. Tes ini hanya membaca kode, jadi lampirkan juga hasil uji di lebar 360 px. Bila sebuah tes tampak salah, hentikan dan laporkan alasannya.
