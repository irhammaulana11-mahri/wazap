# Log Eksekusi Audit

Diisi auditor pada setiap putaran audit.

## Putaran 1

- Tanggal: 2026-12-20 (Asia/Jakarta)
- Commit yang diaudit (`git rev-parse HEAD`): `d111ec5f2000ffa45a4385b5f04595110198c072`
- Auditor: Codex

### Perintah dan hasil

| Perintah | Hasil |
|---|---|
| `cd backend && npm run typecheck` | LULUS, `tsc --noEmit`, exit 0. |
| `cd backend && npm run test:contract` | GAGAL/tidak selesai dalam 60 detik. Pada 43 subtest yang tercatat: 41 `ok`, 2 `not ok` (`backup-flashdisk.test.ts` dan `diagnose-session.test.ts`). `diagnose-session.test.ts` gagal dengan `AssertionError: pg_ctl start gagal`; suite berhenti karena timeout lingkungan. Tidak ada ringkasan akhir Node test runner. |
| `cd backend && npm run openapi` (selisih `openapi.json`) | TIDAK TERVERIFIKASI. Runner `tsx` gagal membuat IPC pipe dengan `listen EPERM: operation not permitted /tmp/tsx-1000/*.pipe`, sehingga berkas pembanding tidak dihasilkan. Tidak menjalankan generator yang menulis ke `docs/02_BACKEND/openapi.json`. |
| `cd frontend && npm run build` | LULUS, TypeScript dan Vite exit 0. Vite menghasilkan 2.291 modul; chunk utama 1.155,17 kB dan memberi peringatan melewati 500 kB. |
| `node -e` uji perilaku Zod `object` vs `strictObject` | Terbukti `z.object()` membuang key `unexpected`, sedangkan `z.strictObject()` menghasilkan `unrecognized_keys`. |
| `rg` statis atas migrasi | Semua tabel yang terdeteksi memiliki `ENABLE ROW LEVEL SECURITY` dan `FORCE ROW LEVEL SECURITY` berdasarkan pemeriksaan tekstual; kebijakan dan implementasi rute diperiksa secara sampling luas. |

### Cakupan

| Area | Cakupan (penuh / sebagian / tidak) | Catatan |
|---|---|---|
| A Keamanan & isolasi tenant | sebagian | Memeriksa guard/rute, RLS tekstual seluruh migrasi, auth/realtime/media/SSRF, header dan beberapa query. Tidak menjalankan DB PostgreSQL nyata sehingga kebijakan RLS, role DB, dan IDOR tidak diuji end-to-end. Temuan AUD-002 terkonfirmasi dari kode. |
| B Kebenaran & ketahanan backend | sebagian | Memeriksa queue, idempotensi, session engine, group sync, blasting, webhook/retensi dan shutdown secara statis; sebagian suite kontrak berjalan. Tidak ada uji pairing/pengiriman WhatsApp nyata. Temuan AUD-001 terkonfirmasi dari alur cancel/dispatcher. |
| C Database | sebagian | Semua file migrasi dan tabel/policy/index/FK/CHECK diperiksa secara tekstual, terutama 0018, 0028, 0029. Tidak menjalankan migrasi pada database atau query EXPLAIN karena larangan menyentuh DB pengguna dan PostgreSQL/pg_ctl tidak tersedia. |
| D Frontend | sebagian | Semua source utama, API client, role gating, realtime, metadata publik, XSS sink, dan build diperiksa; tidak ada browser/viewport/accessibility audit interaktif. AUD-004 berasal dari output build. |
| E Deploy & operasional | sebagian | Skrip produksi, Nginx/PM2, backup, verify, release/rollback dibaca secara statis. Tidak menjalankan skrip produksi, Nginx produksi, SSH, host, atau service nyata. Tes backup flashdisk gagal dalam suite dan tidak dapat dipastikan sebagai bug produk tanpa lingkungan mount yang sesuai. |
| F Dokumen & kontrak | sebagian | README, aturan agent, ADR, progress, changelog, API/OpenAPI generator, dan migration log diperiksa. OpenAPI tidak dapat dibangkitkan karena EPERM IPC; AUD-003 terkonfirmasi. |
| G Kualitas tes | sebagian | Daftar suite, skip, assertion dan hasil `test:contract` diperiksa. Banyak tes DB/engine bergantung pada PostgreSQL; suite penuh tidak selesai karena dua kegagalan/ketergantungan lingkungan dan timeout. Tidak mengklaim area ini aman. |

### Batasan lingkungan

- PostgreSQL/`pg_ctl` tidak tersedia atau tidak dapat dijalankan di sandbox; `diagnose-session.test.ts` gagal pada `pg_ctl start gagal` dan tes flashdisk juga gagal sebelum suite selesai. Tidak menjalankan migrasi atau memakai database dev pengguna.
- `tsx` tidak dapat membuat named pipe IPC (`listen EPERM` di `/tmp/tsx-1000/*.pipe`), sehingga pemeriksaan generator OpenAPI tidak dapat dilakukan.
- Tidak ada peramban/alat audit visual interaktif; tidak ada uji responsive 360 px, fokus keyboard, kontras, atau alur produksi.
- Tidak ada akses SSH, host produksi, Cloudflare Tunnel, WhatsApp nyata, atau kredensial/isi `.env`; seluruh audit dilakukan pada source dan perintah lokal yang aman.
- Working tree awal bersih dan setelah audit hanya `docs/09_AUDIT/FINDINGS.md` serta `docs/09_AUDIT/AUDIT_RUN_LOG.md` diubah.
