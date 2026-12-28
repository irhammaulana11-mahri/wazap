# Frontend Progress

| Work item | Status | Owner | Evidence / PR / commit | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Vite/React scaffold & Design system | DONE | Frontend Agent | `frontend/vite.config.ts`, `frontend/package.json` | React 19, Vite, TypeScript, Tailwind CSS, Lucide Icons |
| Strict In-Memory Auth & Refresh Flow | DONE | Frontend Agent | `frontend/src/services/api.ts`, `AuthContext.tsx` | In-memory token store, single-flight 401 refresh via HttpOnly cookie, multi-tenant workspace switch |
| Register, Login, & Invite Accept Page | DONE | Frontend Agent | `LoginPage.tsx`, `RegisterPage.tsx`, `InviteAcceptPage.tsx` | Email + password (>=10) + tenant_name, alur terima undangan `/invite` dengan auto switch workspace |
| Dashboard & Real Usage Overview | DONE | Frontend Agent | `DashboardPage.tsx` | KPI real-time dari `/usage/summary`, status sesi aktif, antrean throughput, ringkasan pesan |
| WhatsApp Sessions & Ephemeral QR | DONE | Frontend Agent | `SessionsPage.tsx` | Mendukung 13 status sesi backend, aksi connect/disconnect/reconnect/delete, penanganan transisi `DISCONNECTING`, opsi batal koneksi, ephemeral QR clean on unmount/connect |
| Messages with Idempotency & History | DONE | Frontend Agent | `MessagesPage.tsx` | Pengiriman ber-Idempotency-Key, normalisasi nomor tujuan, filter sesi/status/tanggal, aksi cancel & retry |
| WhatsApp Chats & Interactive Messaging | DONE | Frontend Agent | `ChatsPage.tsx` | Nyata dari `/api/v1/chats` dan `/api/v1/chats/:id/messages`, balasan pesan langsung dari antarmuka chat |
| WhatsApp Contacts Directory | DONE | Frontend Agent | `ContactsPage.tsx` | Nyata dari `/api/v1/contacts`, pencarian instan, paginasi, aksi cepat kirim pesan |
| Webhooks Integration & Secret Lifecycle | DONE | Frontend Agent | `WebhooksPage.tsx` | Reveal-once signing secret dialog, rotasi secret, toggle active, test per endpoint, warning auto-consecutive failure |
| API Key Management & Scopes Matrix | DONE | Frontend Agent | `ApiKeysPage.tsx` | Scope granular valid tanpa wildcard `*`, reveal-once plain API key, revoke kunci |
| Team Collaboration & Zero-Email Invites | DONE | Frontend Agent | `TeamPage.tsx` | Matriks peran OWNER/MEMBER/VIEWER, dialog undang tanpa email: salin tautan, QR code klien (`qrcode`), kirim pesan WA |
| Usage Analytics & Time-Series Buckets | DONE | Frontend Agent | `UsagePage.tsx` | Visualisasi bar chart deret waktu `/usage/messages` (tz=Asia/Jakarta), kartu progress kuota, performa sesi |
| Tenant Quota Allocation Settings | DONE | Frontend Agent | `SettingsPage.tsx` | Redesign antarmuka kuota dengan slider interaktif, progress bar pemakaian, validasi limit di atas usage secara real-time, tab identitas & tab zona bahaya terisolasi |
| Workspace Audit Logs | DONE | Frontend Agent | `AuditLogsPage.tsx` | Khusus OWNER, pencatatan jejak audit aksi tim dan kuota, filter aksi dan pagination |
| Realtime Reconnection & State Sync | DONE | Frontend Agent | `SocketContext.tsx` | Socket.IO path `/api/v1/realtime`, auth token handshake, auto invalidasi cache saat reconnect/resync |
| Workspace Join Program & Public /join | DONE | Frontend Agent | `JoinPage.tsx`, `TeamPage.tsx`, `api.ts` | Pendaftaran via kode workspace `#code=`, sanitasi URL fragment, rotasi/disable kode di TeamPage, persetujuan/penolakan berjenjang |
| Zero-Email Recovery Code & /forgot-password | DONE | Frontend Agent | `ForgotPasswordPage.tsx`, `RecoveryCodeModal.tsx` | Sistem pemulihan akun tanpa email mandiri (`RC-XXXXX-...`), reset password aman, dialog unduh/salin kode sekali tampil |
| Account Security & Workspace Lifecycle | DONE | Frontend Agent | `ProfilePage.tsx`, `SettingsPage.tsx`, `SessionsPage.tsx`, `ApiKeysPage.tsx` | Ganti sandi, ganti email, buat recovery code baru, logout all, ganti nama workspace/sesi/API key, hapus workspace oleh OWNER |
| Profile Page Segmented Tab Redesign | DONE | Frontend Agent | `ProfilePage.tsx`, `Header.tsx`, `SecurityBanners.tsx` | Redesign antarmuka Profil dengan tab segmented terorganisir (Profil & Identitas, Keamanan & Kredensial, Kuota Workspace), routing URL `?tab=`, indikator alert recovery code |
| Workspace Restore & Disaster Recovery | DONE | Frontend Agent | `RestoreWorkspacePage.tsx`, `LoginPage.tsx` | Pemulihan mandiri workspace terhapus dalam masa tenggang 30 hari via `POST /auth/deleted-workspaces` dan `POST /auth/restore-workspace`, peringatan `must_recreate`, penanganan `403 NO_ACTIVE_TENANT` |
| Security Banners (Recovery & 2 OWNER) | DONE | Frontend Agent | `SecurityBanners.tsx`, `MainLayout.tsx` | Banner peringatan konfirmasi kode pemulihan (`confirmed=false`), sisa kode rendah (`<=2`), dan banner anjuran minimal 2 Owner untuk stabilitas tata kelola |
| Workspace Data Export (ADR-048) | DONE | Frontend Agent | `ExportDrawer.tsx`, `exportIntegrity.ts`, `exportRange.ts`, `SettingsPage.tsx`, `ChatsPage.tsx`, `ContactsPage.tsx`, `AuditLogsPage.tsx`, `TeamPage.tsx`, `api.ts` | Ekspor streaming CSV & NDJSON untuk 6 jenis data (`messages`, `outbound`, `chats`, `contacts`, `audit-logs`, `members`), verifikasi kelengkapan berkas via `verifyExportBlob` (sadar kutip/CRLF & manifest NDJSON), modul rentang anti-DST `buildExportRange`, tanpa angka cadangan kebijakan, `setPassword` di finally, penanganan 429 `retryAfterSec`, tampilan `request_id`, dan aksesibilitas fokus |
| Workspace Alert Notifications (ADR-049) | DONE | Frontend Agent | `AlertsTab.tsx`, `AlertChannelsSection.tsx`, `AlertChannelModal.tsx`, `AlertRulesSection.tsx`, `AlertDeliveriesSection.tsx`, `SettingsPage.tsx`, `api.ts` | Pengelolaan kanal (Telegram & Slack) dengan proteksi kata sandi, indikator kuota dinamis, uji kirim langsung live feedback, 8 aturan alarm katalog dengan ambang & cooldown, riwayat 50 pengiriman (DEAD error mapping), isolasi hak akses OWNER, zero policy fallbacks, dan proteksi rahasia token/URL |
| Roles Without ADMIN (ADR-053) | DONE | Frontend Agent | `types/index.ts`, `TeamPage.tsx`, `ProfilePage.tsx`, `Sidebar.tsx`, `Header.tsx`, `SettingsPage.tsx`, `AuditLogsPage.tsx`, `ConnectionsPage.tsx` | Penghapusan peran ADMIN di seluruh frontend (`Role = 'OWNER' \| 'MEMBER' \| 'VIEWER'`); token ADMIN dan `isOwnerOrAdmin` dibersihkan 100%; hak administratif eksklusif OWNER |
| Read-Only Quotas & Suspended State | DONE | Frontend Agent | `SettingsPage.tsx`, `LoginPage.tsx`, `AuditLogsPage.tsx`, `api.ts` | Penghapusan form mutasi kuota & `updateTenantSettings`; bilah kuota hanya-baca dikelola platform; pesan login 403 `WORKSPACE_SUSPENDED`; label "Pemilik platform" & format transisi `sebelum -> sesudah` di AuditLogs |
| Platform Admin Console SPA (ADR-054) | DONE | Frontend Agent | `platformApi.ts`, `PlatformLayout.tsx`, `PlatformLoginPage.tsx`, `PlatformWorkspacesPage.tsx`, `PlatformWorkspaceDetailPage.tsx`, `PlatformDefaultsPage.tsx`, `PlatformAuditPage.tsx`, `PlatformBackupPage.tsx`, `App.tsx` | SPA terpisah di `/platform/*` dengan autentikasi 2-langkah (email/password + TOTP), sesi in-memory tanpa disk/cookie, 12 method API platform, manajemen workspace, kuota, penangguhan, kuota default, audit log, dan status cadangan (baca-saja) |
| Frontend Verification & Build | DONE | Frontend Agent | `npm run build` | TypeScript strict check + Vite production bundle 100% clean (0 errors) |

## Latest update

- **Date:** 2026-11-20
- **Completed:**
  - Migrasi menyeluruh dari kontrak mock/prototipe lama ke kontrak backend NYATA Fase A–H2 sesuai `FRONTEND_HANDOFF.md`.
  - Penyatuan halaman WhatsApp Sessions, API Keys, dan Webhooks ke dalam rute terpadu `/connections` ("Koneksi & API") dengan tab navigasi intuitif.
  - Penyatuan menu Kirim Pesan dan Percakapan Chats ke dalam rute `/chats` ("Pesan & Obrolan") dengan tampilan split-panel autentik ala WhatsApp Web:
    - Panel kiri: Daftar obrolan aktif, pencarian pesan/kontak, switcher tab "Log Antrean Gateway" untuk monitoring pesan outbox, dan modal "Chat Baru / Kirim Pesan" ke nomor baru.
    - Panel kanan: Header kontak, wallpaper doodle WhatsApp autentik, bubble chat `#DCF8C6` (outbound) dan putih (inbound), centang status WhatsApp (sent, delivered, read), bar formatting cepat, dan pengiriman pesan via Enter.
  - Perbaikan proporsionalitas layout: Mengatur kontainer Header dan Main Content dengan lebar maksimal `max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6` yang terpusat dan ergonomis tanpa ruang kosong canggung di batas kiri dan kanan pada monitor lebar.
  - Rampingkan navigasi Sidebar menjadi 3 kelompok terstruktur: Aktivitas Utama, Integrasi & Gateway, serta Konfigurasi & Kepatuhan.
  - Penghapusan seluruh dependensi localStorage untuk credential dan QR code. Access token disimpan eksklusif di memori (`tokenStore`), refresh token menggunakan HttpOnly cookie (`credentials: 'include'`).
  - Implementasi single-flight lock refresh handler untuk mencegah race condition pencabutan refresh token pada request paralel 401.
  - Implementasi halaman `InviteAcceptPage.tsx` untuk menangani alur penerimaan undangan tenant dengan validasi token dan perpindahan workspace otomatis.
  - Implementasi visualisasi QR undangan di sisi klien menggunakan library `qrcode` dan integrasi tombol pengiriman undangan instan via WhatsApp gateway.
  - Penambahan halaman `AuditLogsPage.tsx` untuk pemantauan jejak audit kepatuhan oleh OWNER.
- **In progress:**
  - Pemantauan stabilitas koneksi WebSocket saat sesi gateway Baileys melakukan pairing QR fisik.
- **Blocked:** -
- **API assumptions:**
  - Semua endpoint backend `/api/v1/*` aktif dan terhubung ke database PostgreSQL `wazap_db`.
  - Backend berjalan di `http://127.0.0.1:3000` dan diproxy melalui Vite dev server.
- **Documents updated:**
  - `docs/03_FRONTEND/FRONTEND_PROGRESS.md`
  - `docs/03_FRONTEND/FRONTEND_ARCHITECTURE.md`
  - `docs/03_FRONTEND/PAGE_SPECIFICATION.md`
  - `docs/03_FRONTEND/UI_UX_SPECIFICATION.md`
  - `docs/04_INTEGRATION/INTEGRATION_CONTRACT.md`
  - `CHANGELOG.md`
- **Tests executed and results:**
  - `npm --prefix frontend run build`: Kompilasi TypeScript strict dan bundling produksi Vite sukses tanpa error (0 errors).
  - Endpoint `POST /api/v1/auth/register` dan `GET /health` terverifikasi berfungsi sempurna terhadap backend server.

## 2026-12-20 — Asal Kontak & Penanganan Nomor Disembunyikan di Halaman Kontak (Lanjutan ADR-068)
- **Status:** `REVIEW` (Build & tes statis lulus; menunggu pemeriksaan visual di peramban dengan data 3 jenis `source` + `phone = null`)
- **Files created/changed:**
  - `frontend/src/types/index.ts` (`ContactItem`: `phone: string | null`, `lid: string | null`, `name: string | null`, `source: 'chat' | 'group' | 'both'`)
  - `frontend/src/services/api.ts` (`getContacts(page, page_size, source?)`)
  - `frontend/src/pages/ContactsPage.tsx` (lencana asal, filter API + URL `?source=`, penanganan `phone = null`, tombol aksi nonaktif untuk tanpa nomor, teks bantu grup kosong)
  - `frontend/src/pages/BlastPage.tsx` (penjelasan kontak tanpa nomor tidak dapat dipilih)
  - `backend/test/frontend-contacts-source.test.ts` (4 tes penerimaan)
- **Commands/tests executed and results:**
  - `cd frontend && npm run build`: lulus (0 errors).
  - `cd backend && node --import tsx --test test/frontend-*.test.ts test/docs.test.ts`: lulus.
- **Known limitations:** Pemeriksaan visual langsung di peramban (desktop & 360 px, mode terang/gelap) dengan data nyata 3 jenis `source` + `phone = null` belum dilakukan dari lingkungan sandbox.
- **Blockers:** Tidak ada.
- **Next recommended task:** Pemeriksaan visual di peramban lalu commit/rilis.

## 2026-12-20 — Fitur Blasting Pesan & Media Multi-Sesi (Fase 5–6, ADR-069)
- **Status:** `REVIEW` (Fase 5 `DONE`, audit & perbaikan F1–F4 selesai; menunggu uji visual peramban & 1 uji kirim nyata untuk menutup Fase 6)
- **Files created/changed:**
  - `frontend/src/types/index.ts`
  - `frontend/src/services/api.ts`
  - `frontend/src/pages/BlastPage.tsx`
  - `frontend/src/App.tsx`
  - `frontend/src/components/layout/Sidebar.tsx`
  - `frontend/src/components/layout/Header.tsx`
  - `frontend/src/pages/AuditLogsPage.tsx`
  - `backend/test/frontend-blast.test.ts`
- **Implementation summary:**
  - Menambahkan halaman `/blast` dengan 3 tab (Kampanye, Template Pesan, Pengaturan Blasting), wizard kampanye 3 langkah (kontak tersimpan berpaginasi + tempel nomor manual, snapshot pengaturan, estimasi durasi & peringatan risiko Baileys), drawer detail penerima dengan filter status & paginasi, indikator "Di luar jam operasional", polling berhenti saat tab tersembunyi, kontrol peran `VIEWER`, dukungan 360 px & mode gelap, zona waktu IANA kustom, serta 8 label aksi audit `blast.*`.
- **Commands/tests executed and results:**
  - `cd backend && npm run typecheck`: lulus (0 errors).
  - `cd frontend && npm run build`: lulus (0 errors).
  - `cd backend && node --import tsx --test test/frontend-*.test.ts`: **98/98 lulus** (termasuk `frontend-blast.test.ts` dan `frontend-contract.test.ts`).
- **Known limitations:** Belum dirilis ke produksi.
- **Blockers:** Tidak ada.
- **Next recommended task:** Commit & rilis (migrasi 0028 & 0029 + build frontend/backend).

### 2026-12-28 — Blasting lanjutan Rilis B: Variasi Pesan, Ekspor CSV, Impor CSV (dikerjakan Claude Code, ADR-070)
- **Status:** `REVIEW` (build dan tes otomatis hijau; uji nyata dan tampilan 360 px/gelap menunggu pemilik produk).
- **Perubahan:** `BlastPage.tsx` (bantuan variasi + "Lihat contoh", tombol Ekspor CSV di rincian, sumber 3 Impor Berkas CSV di wizard), `services/api.ts`, `types/index.ts`; tes `frontend-blast.test.ts`.
- **Uji manual:** buat template `{halo|hai} {{name}}` lalu klik Lihat contoh; ekspor CSV kampanye dan buka di spreadsheet; impor CSV 2 kolom (nomor;nama) saat membuat kampanye.

### 2026-12-28 — Blasting lanjutan Rilis A: Daftar Berhenti, Jadwal Kirim, Kirim Uji (dikerjakan Claude Code, ADR-070)
- **Status:** `REVIEW` (build dan tes otomatis hijau; pemeriksaan tampilan peramban 360 px/gelap dan uji nyata menunggu pemilik produk).
- **Perubahan:** komponen baru `components/blast/OptoutTab.tsx`, `ScheduleModal.tsx`, `TestSendModal.tsx`; `BlastPage.tsx` (tab Daftar Berhenti, isian kata kunci dan catatan akhir pesan di Pengaturan dan wizard, status Terjadwal + tombol Jadwalkan/Batalkan Jadwal/Mulai Sekarang, tombol Kirim uji di kartu template, penghitung dilewati karena berhenti), `services/api.ts`, `types/index.ts`, `AuditLogsPage.tsx`; tes `frontend-blast.test.ts`.
- **Uji manual yang menunggu pemilik:** balas "STOP" dari nomor penerima lalu cek tab Daftar Berhenti; jadwalkan kampanye 2–3 menit ke depan; kirim uji ke nomor sendiri.

### 2026-12-28 — Blasting: Kirim Ulang yang Gagal dan Duplikat Kampanye (dikerjakan Claude Code atas izin pemilik produk)
- **Status:** `DONE` (dirilis 2026-12-28 dengan migrasi 0030; uji kirim nyata dan tampilan dikonfirmasi pemilik produk).
- **Perubahan:** `BlastPage.tsx` (tombol "Kirim Ulang Gagal" untuk COMPLETED/PAUSED/CANCELLED yang punya penerima Gagal/Dilewati; "Duplikat"; konfirmasi risiko duplikat bertahap untuk hasil tidak pasti), `services/api.ts`, `types/index.ts`, `AuditLogsPage.tsx` (2 label aksi), tes `frontend-blast.test.ts`.
- **Perilaku:** VIEWER tidak melihat tombol; setelah kirim ulang kampanye berstatus Dijeda dan dilanjutkan manual lewat Lanjutkan.

### 2026-12-28 — Blasting lanjutan Rilis C: filter penerima, warm-up, statistik, bobot template (dikerjakan Claude Code, ADR-070)
- **Status:** `REVIEW` (build dan tes otomatis hijau; uji nyata dan tampilan 360 px/gelap menunggu pemilik produk).
- **Perubahan:** `BlastPage.tsx` (filter asal/keaktifan dan "1b. Anggota Grup Pilihan" di langkah penerima; saklar warm-up di Pengaturan dan wizard; bobot template; kartu Statistik balasan di rincian), `services/api.ts`, `types/index.ts`.
- **Uji manual yang menunggu pemilik:** buat kampanye dengan filter "Dari chat" dan "aktif 30 hari"; pilih satu grup aktif; aktifkan warm-up lalu lihat batas harian; pakai 2 template dengan bobot 70/30; buka rincian kampanye selesai dan cek statistik.
