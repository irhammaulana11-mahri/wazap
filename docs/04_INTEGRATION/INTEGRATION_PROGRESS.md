# Integration Progress

Diperbarui 2026-12-07.

| Work item | Status | Owner | Evidence | Notes |
|---|---|---|---|---|
| OpenAPI contract | DONE | Backend | `docs/02_BACKEND/openapi.json`, `openapi.test.ts` | Dihasilkan dari kode: `npm run openapi` (ADR-045) |
| Typed frontend client | DONE | Frontend | `frontend/src/services/api.ts`, `platformApi.ts`, `frontend-contract.test.ts` | Tipe ditulis tangan, bukan digenerasi; tes memeriksa path dan method, bukan bentuk data |
| Socket event schemas | DONE | Integration | `SOCKET_EVENTS.md`, `realtime.test.ts` | `queue.updated` tidak diimplementasikan; pakai `message.status` |
| Webhook signing | DONE | Backend | `webhooks.test.ts`, `WEBHOOK_SPECIFICATION.md` | Contoh verifikasi penerima ada di `/docs` |
| Contract tests | DONE | QA | `contract.test.ts`, `npm run test:contract` | Response asli divalidasi terhadap skema terbit |
| Python client example | NOT_STARTED | Integration | | Baru ada contoh penerima webhook (Flask) di `/docs`, belum contoh klien pengirim |
| End-to-end test | DONE | QA | `e2e.test.ts` | Memakai adapter WhatsApp tiruan; uji dengan WhatsApp nyata dilakukan manual |

## Latest update

-   Date: 2026-12-07
-   Completed: status disesuaikan dengan kode.
-   Blocked: CI GitHub belum berjalan (penagihan akun; ditunda).
-   Contract changes: tidak ada.
-   Tests: `openapi`, `frontend-contract`, `contract`, `e2e`, `realtime`, `webhooks` --- 43 lulus, 0 gagal, 0 dilewati.
