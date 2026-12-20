# Log Eksekusi Audit

Diisi auditor pada setiap putaran audit.

## Putaran 1

- Tanggal:
- Commit yang diaudit (`git rev-parse HEAD`):
- Auditor:

### Perintah dan hasil

| Perintah | Hasil |
|---|---|
| `cd backend && npm run typecheck` | |
| `cd backend && npm run test:contract` | |
| `cd backend && npm run openapi` (selisih `openapi.json`) | |
| `cd frontend && npm run build` | |

### Cakupan

| Area | Cakupan (penuh / sebagian / tidak) | Catatan |
|---|---|---|
| A Keamanan & isolasi tenant | | |
| B Kebenaran & ketahanan backend | | |
| C Database | | |
| D Frontend | | |
| E Deploy & operasional | | |
| F Dokumen & kontrak | | |
| G Kualitas tes | | |

### Batasan lingkungan

(mis. PostgreSQL tidak tersedia, tidak ada peramban, dsb.)
