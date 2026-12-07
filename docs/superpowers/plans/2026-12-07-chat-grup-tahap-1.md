# Chat grup tahap 1 (baca) --- Rencana

**Goal:** pesan grup aktif dan pesan dari ponsel tersimpan dan terbaca lewat API.
**Spec:** `docs/superpowers/specs/2026-12-07-chat-grup-design.md`
**Eksekusi:** langsung di sesi (disetujui pemilik 2026-12-07). Frontend dikerjakan terpisah setelah backend.

1.  Migrasi 0026: `wa_groups`, `wa_chats.group_id`, pengirim di `wa_messages`, permintaan sinkron di `wa_sessions`,
    event `message.group_incoming`.
2.  Adapter: `extractIncoming` mengenali grup dan pesan sendiri; `listGroups()`.
3.  Engine: inbox (grup aktif saja, pesan ponsel), sinkron daftar grup.
4.  API: `POST /sessions/:id/groups/sync`, `GET /sessions/:id/groups`, `PATCH /groups/:id`; chat memuat jenis dan pengirim.
5.  Webhook/realtime, OpenAPI, dokumen, ADR-067. Tes: `backend/test/groups.test.ts`.

## Review Focus
Grup nonaktif tidak menyimpan apa pun; `message.incoming` tidak terpicu oleh grup/ponsel; kiriman API tidak
tercatat ganda; isolasi tenant; sinkron gagal tidak menghentikan sesi.
