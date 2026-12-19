# Perintah untuk Antigravity: Frontend Blasting (Fase 5, ADR-069)

> Ditulis oleh Claude Code (backend) untuk Antigravity (frontend). Salin bagian "Perintah" ke Antigravity.

## Pembagian kerja
- **Claude Code:** seluruh backend (Fase 2-4): modul `backend/src/modules/blast/`, dispatcher, OpenAPI, tes. Fase 1 (migrasi `0029`) sudah selesai dan teruji.
- **Antigravity:** frontend saja (Fase 5): jangan mengubah apa pun di `backend/` selain menambah tes penerimaan frontend `backend/test/frontend-blast.test.ts` (pola sama dengan `frontend-groups.test.ts`).

## Perintah
Kerjakan **Fase 5** di `docs/superpowers/plans/2026-12-20-blasting-plan.md`: halaman `/blast` di dashboard.

1. Baca dahulu: `docs/superpowers/specs/2026-12-20-blasting-design.md` (terutama **Bagian 5.1 "Bentuk Data": itu kontrak final, jangan menebak field**), rencana Fase 5, dan `docs/08_AI_AGENTS/DOCUMENTATION_RULES.md`.
2. Backend (Fase 2-4) sudah selesai dan teruji; `docs/02_BACKEND/openapi.json` memuat endpoint `/blast/*` (tag Blasting) dan perilaku ringkasnya ada di `docs/02_BACKEND/API_CONTRACT.md` bagian Blasting. Bangun terhadap kontrak Bagian 5.1. Bila Bagian 5.1 ternyata tidak cukup atau bertentangan dengan UI, **jangan ubah kontrak sendiri**: catat di "Log Pengerjaan & Handoff" bagian "Permintaan perubahan kontrak" dan lanjutkan dengan asumsi sementara yang jelas.
3. Berkas yang dibuat/diubah (sesuai rencana): tipe di `frontend/src/types/index.ts`; klien API di `frontend/src/services/api.ts`; `frontend/src/pages/BlastPage.tsx` (3 tab); rute `/blast` di `App.tsx`; menu di `Sidebar.tsx`; judul di `Header.tsx`; label aksi audit baru di `AuditLogsPage.tsx` (`blast.settings_updated`, `blast.template_created`, `blast.template_updated`, `blast.template_deleted`, `blast.campaign_created`, `blast.campaign_started`, `blast.campaign_paused`, `blast.campaign_cancelled`).
4. **Tab Kampanye:** daftar + progress bar (rumus di 5.1) + lencana status; tampilkan "Di luar jam operasional" bila `status = RUNNING` dan `in_send_window = false`; tombol Mulai/Lanjutkan (DRAFT dan PAUSED), Jeda (RUNNING), Batalkan (konfirmasi dahulu); drawer detail penerima (paginasi, filter status); wizard "Kampanye Baru" 3 langkah: (1) penerima: pilih dari kontak (`GET /contacts`, hanya baris ber-`phone`; sediakan "pilih semua") dan/atau tempel nomor manual, tampilkan hasil `import` (diterima/duplikat/tidak valid/LID dilewati/melebihi batas) setelah dibuat; (2) template, pengirim, jam operasional (nilai awal dari `GET /blast/settings`); (3) ringkasan estimasi durasi (jumlah penerima x rata-rata jeda / jumlah sesi) dan **peringatan risiko blokir WhatsApp** (Baileys tidak resmi; variasi/jeda hanya mengurangi pola, tidak menjamin aman). Daftar diperbarui berkala (polling ringan, hentikan saat tab tersembunyi) selama ada kampanye `RUNNING`.
5. **Tab Template Pesan:** CRUD; tipe TEXT/MEDIA; pemilih berkas dari Pustaka Media (`GET /media`); tombol sisip `{{name}}`/`{{phone}}`; tangani `409 TEMPLATE_IN_USE`.
6. **Tab Pengaturan Blasting:** form sesuai `Pengaturan` di 5.1 (multi-pilih sesi dengan status koneksi, template default, strategi, jeda min-maks min 10, batas harian dan per kampanye, jam operasional + zona waktu); validasi sisi klien cermin dari batas di 5.1; simpan dengan `PUT`.
7. **Peran:** VIEWER hanya melihat (semua tombol tulis nonaktif/tersembunyi, pola sama halaman lain). Tampilan: 360 px, mode gelap, bahasa Indonesia, pola komponen dan gaya yang sudah ada. Galat API ditampilkan dengan pesan yang berguna (kode di 5.1).
8. **Jangan** menyimpan data pribadi di log/konsol; nomor penerima hanya tampil di layar.
9. Verifikasi sebelum menandai selesai: `cd frontend && npm run build`; tes penerimaan frontend baru + yang lama (`cd backend && node --import tsx --test test/frontend-*.test.ts`); periksa tampilan di peramban (desktop dan 360 px, mode terang/gelap). Jangan klaim selesai tanpa menjalankannya.
10. Perbarui: rencana (Fase 5 dan log), `docs/03_FRONTEND/FRONTEND_PROGRESS.md`, `docs/03_FRONTEND/PAGE_SPECIFICATION.md`, `CHANGELOG.md`. **Jangan commit atau push** kecuali pemilik produk meminta; jangan menyentuh berkas di luar lingkup di atas.
