# FRONTEND AI AGENT PROMPT --- Halaman privasi tidak lagi draf

Pemilik layanan sudah menyetujui isi `/privacy`. **Hanya ubah `frontend/src/pages/PrivacyPage.tsx`.** Jangan mengubah `backend/`, `docs/`, atau berkas tes; **jangan `git commit` atau `git push`**.

1.  Hapus lencana "Draf, belum ditinjau" di kanan atas (beserta impor `AlertTriangle` bila tidak dipakai lagi). Tautan "Kembali ke Halaman Masuk" tetap.
2.  Ganti baris "Status dokumen: Draf, belum ditinjau oleh pemilik layanan." dengan "Terakhir diperbarui: 4 Desember 2026".
3.  Isi lain **tidak boleh berubah**.

## Selesai bila
```bash
cd backend && npm run test:accept:privacy-final   # 2 tes
cd frontend && npm run build
```
Keduanya hijau dan tes frontend lain tetap lulus.
