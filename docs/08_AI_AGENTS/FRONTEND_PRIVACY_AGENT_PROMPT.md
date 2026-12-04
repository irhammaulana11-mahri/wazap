# FRONTEND AI AGENT PROMPT --- Kontak dan pihak ketiga di halaman privasi

Anda melanjutkan frontend WAZAP. **Hanya ubah `frontend/src/pages/PrivacyPage.tsx`.** Jangan mengubah `backend/`, `docs/`, atau berkas tes, dan **jangan `git commit` atau `git push`**.

## Perubahan

1.  `RESPONSIBLE_NAME` menjadi `Irham`.
2.  `CONTACT_EMAIL` menjadi `irhammaulana11@gmail.com`, ditampilkan sebagai tautan `mailto:`. Pemilik layanan sudah menyetujui alamat ini tampil publik.
3.  Pada bagian "Pemrosesan oleh Pihak Ketiga", ganti butir Telegram (kalimat "hanya memuat ..." tidak akurat) dengan dua butir:
    -   "Pemberitahuan kepada pengelola layanan (pendaftaran workspace baru, peristiwa keamanan, dan perubahan di konsol pengelola) dikirim melalui **Telegram** (pihak ketiga). Isinya dapat memuat alamat email yang disamarkan, nama workspace, alamat IP pengelola, dan rincian perubahan."
    -   "Bila pengguna workspace mengatur alarm, ringkasan alarm dikirim ke tujuan yang mereka pilih (Telegram atau alamat webhook)."
4.  Label "Draf, belum ditinjau" **tetap ada**.

## Selesai bila

```bash
cd backend && npm run test:accept:privacy   # 3 tes
cd frontend && npm run build
```

Keduanya hijau. Bila sebuah tes tampak salah, hentikan dan laporkan alasannya.
