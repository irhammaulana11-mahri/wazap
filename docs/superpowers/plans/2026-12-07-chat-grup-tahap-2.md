# Chat grup tahap 2 (kirim teks) --- rencana

**Goal:** OWNER/MEMBER dan API key `messages:send` dapat mengirim teks ke grup yang diaktifkan.
**Spec:** `docs/superpowers/specs/2026-12-07-chat-grup-design.md` (disetujui). **Architecture:** antrean yang ada; tujuan nomor ATAU grup.

## Global Constraints
- `POST /messages/send` menerima `group_id` sebagai ganti `to` (tepat satu). Klien tidak pernah memakai JID.
- `send-media` dan `bulk` tetap menolak grup (media = tahap 3).
- Grup mati/ditinggalkan: pesan antre menjadi `FAILED`. Grup hanya-admin dan nomor bukan admin: ditolak.
- Tidak ada status DELIVERED/READ untuk pesan grup (di luar cakupan).
- Hash idempotensi untuk `to` tidak berubah.

## Review Focus
- Job grup sedang PROCESSING saat grup dimatikan lalu diulang: tidak boleh terkirim.
- Retry manual pada job gagal ke grup yang sudah mati: ditolak.
- Grup milik sesi atau workspace lain: ditolak.
- Nomor tidak dapat dikenali di daftar anggota (LID): jangan memblokir.
- Isi/tujuan job grup setelah retensi dan pada ekspor: tidak galat walau `recipient` kosong.

## Task 1: data dan API (`migrations/0027_group_send.sql`, `messaging/`)
- `message_queue`: `recipient` boleh NULL, kolom `group_id`, CHECK tepat satu. `wa_groups.is_admin boolean`.
- Trigger: cermin keluar menulis ke chat grup; event status memuat `group_id`; `wa_groups` dimatikan/ditinggalkan => PENDING `FAILED` (`GROUP_DISABLED`/`GROUP_LEFT`).
- Galat: `GROUP_NOT_FOUND` 422, `GROUP_NOT_ENABLED` 409, `GROUP_LEFT` 409, `GROUP_ADMIN_ONLY` 409.
- Tes: `test/groups-send.test.ts` (merah dulu).

## Task 2: engine dan adapter
- `claim()` mengembalikan JID grup sebagai `recipient` dan `blocked` (kode galat) bila grup tidak dapat dikirimi.
- `GroupInfo.isAdmin?: boolean`; Baileys: cache metadata (5 menit, dibuang saat `groups.update`/`group-participants.update`), pemeriksaan anggota/admin sebagai ganti `onWhatsApp`.
- `receipt()` mengabaikan job grup.

## Task 3: dashboard
- Chat membawa `group_reply_blocked` (`DISABLED`|`LEFT`|`ADMIN_ONLY`|null); composer teks saja untuk grup, keterangan bila terkunci.
- Log antrean menampilkan nama grup, bukan `+null`.

## Task 4: dokumen
ADR-067 (catatan tahap 2), API_CONTRACT, WEBHOOK_SPECIFICATION, MIGRATION_LOG, PRODUCT_REQUIREMENTS, PAGE_SPECIFICATION, openapi.json, `/privacy` bila perlu, CHANGELOG.
