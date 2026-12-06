# WAZAP --- Multi-Tenant WhatsApp Gateway

Platform self-service untuk menghubungkan akun WhatsApp, mengirim dan
menerima pesan, serta mengintegrasikan aplikasi lain lewat dashboard,
REST API, webhook, dan Socket.IO.

> WAZAP memakai Baileys (WhatsApp Web tidak resmi). Nomor dapat dibatasi
> atau diblokir oleh WhatsApp.

## Isi repositori

| Folder | Isi |
|---|---|
| `backend/` | API Fastify, worker/engine, migrasi, tes |
| `frontend/` | Dashboard React + Vite |
| `deploy/` | Skrip staging, produksi, dan operasi |
| `docs/` | Dokumentasi (Bahasa Indonesia) |

## Menjalankan di komputer pengembangan

Butuh Node.js 22 atau lebih baru dan PostgreSQL.

1.  Buat role dan database:

    ```sql
    CREATE ROLE wazap_user LOGIN PASSWORD 'ganti-ini';
    CREATE DATABASE wazap_db OWNER wazap_user;
    ```

2.  Siapkan konfigurasi:

    ```bash
    cd backend
    npm ci
    cp .env.example .env
    ```

    Isi di `.env`:

    -   `DB_PASSWORD`
    -   `JWT_SECRET` (minimal 32 karakter): `openssl rand -hex 32`
    -   `CREDENTIAL_ENCRYPTION_KEYS`, format `1:<base64 32 byte>`:
        `echo "1:$(openssl rand -base64 32)"`

3.  Jalankan backend (port 3000; migrasi otomatis, engine dan worker
    menyatu dalam satu proses):

    ```bash
    npm run dev
    ```

4.  Di terminal lain, jalankan dashboard (http://localhost:5173):

    ```bash
    cd frontend
    npm ci
    npm run dev
    ```

Konsol platform (`/platform`) butuh akun yang sudah terdaftar, lalu di
`backend/`: `npm run admin:platform-admin -- create --email <email>`.

## Tes

Di `backend/`:

| Perintah | Fungsi |
|---|---|
| `npm test` | seluruh suite; tes database memakai schema sementara dan dilewati bila PostgreSQL mati |
| `npm run test:contract` | suite + validasi response terhadap OpenAPI |
| `npm run typecheck` | pemeriksaan tipe |
| `npm run openapi` | menghasilkan ulang `docs/02_BACKEND/openapi.json` |

## Dokumentasi

-   Produk dan arsitektur: `docs/00_PROJECT/`
-   Kontrak API: `docs/02_BACKEND/API_CONTRACT.md`
-   Operasi: `docs/07_DEPLOYMENT/RUNBOOK.md` dan
    `deploy/production/README.md`
-   Kesiapan produksi: `docs/07_DEPLOYMENT/PRODUCTION_READINESS.md`

## Aturan untuk AI Agent

1.  Sebelum bekerja, baca `PROJECT_OVERVIEW.md`,
    `PRODUCT_REQUIREMENTS.md`, `ARCHITECTURE.md`, dan `DECISION_LOG.md`
    di `docs/00_PROJECT/`, serta
    `docs/08_AI_AGENTS/DOCUMENTATION_RULES.md`.
2.  Agent khusus juga membaca prompt dan dokumen domainnya.
3.  Jangan mengubah keputusan arsitektur tanpa mencatat proposal dan
    meminta persetujuan.
4.  Setiap pekerjaan memperbarui progress, changelog, dan kontrak
    terkait.
5.  Jangan mengklaim selesai sebelum menjalankan pemeriksaan yang
    relevan.
6.  Status pekerjaan: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `REVIEW`,
    `DONE`.

Dokumentasi adalah kontrak kerja. Jika implementasi dan dokumentasi
berbeda, laporkan perbedaannya dan perbarui dokumen setelah mendapat
persetujuan yang diperlukan.
