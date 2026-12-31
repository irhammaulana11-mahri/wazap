import { z, type ZodType } from 'zod';
import * as S from './schemas.js';
import { MEDIA_MIMETYPES } from '../../modules/media/sniff.js';

export interface Operation {
  tag: string;
  summary: string;
  description?: string;
  /** Status sukses -> skema body (null = tanpa body, mis. 204). */
  responses: Record<number, ZodType | null>;
  /** Status galat khusus operasi (di luar yang diturunkan otomatis dari guard/skema). */
  errors?: number[];
  /** Header yang dibaca/ditulis lewat cookie refresh (bukan body). */
  cookie?: 'sets-refresh' | 'reads-refresh';
  /** Operasi dihentikan: diberi `deprecated: true` di OpenAPI. Hanya operasi bertanda ini yang boleh tanpa respons sukses (selalu menjawab galat). */
  deprecated?: boolean;
  /** Hanya pengguna dashboard (API key ditolak 403 oleh handler walau guard hanya `authenticate`). */
  userOnly?: boolean;
  /** Menerima header Idempotency-Key. */
  idempotency?: boolean;
  /** Respons sukses 200 berupa aliran non-JSON (mis. ekspor CSV/NDJSON): hanya status, Content-Type, dan header diperiksa, bukan isi. */
  stream?: { contentTypes: string[]; description?: string; headers?: Record<string, { description: string; schema: { type: string } }> };
  /** Badan permintaan berupa berkas mentah (bukan JSON): didokumentasikan sebagai application/octet-stream dan jenis berkas yang didukung. */
  rawBody?: { description: string; contentTypes: string[] };
}

const ok = S.okOf, list = S.listOf;
const PLATFORM_NOTE = 'Konsol pemilik platform (ADR-054), BUKAN bagian API pelanggan: token platform berbeda dari token workspace dan API key, MFA TOTP wajib, dan rute ini dijawab 404 bila PLATFORM_ENABLED=false atau diakses lewat host API publik. Respons tidak pernah di-cache.';
const EXPORT_STREAM = { contentTypes: ['text/csv', 'application/x-ndjson'] };
const EXPORT_NOTE = 'Hanya OWNER pengguna dashboard (API key ditolak), dengan konfirmasi kata sandi di body. Respons berupa berkas (Content-Disposition: attachment; X-Export-Rows = jumlah baris). Ekspor yang melebihi batas ditolak 422 EXPORT_TOO_LARGE SEBELUM data dikirim; jenis berentang waktu wajib from dan to. CSV: UTF-8 BOM, sel teks yang diawali = + - @ diberi awalan kutip tunggal (anti injeksi formula); NDJSON: baris terakhir adalah manifest.';
const ALERT_NOTE = 'Hanya OWNER pengguna dashboard (API key ditolak). Target kanal (token bot / URL webhook) dienkripsi dan tidak pernah dikembalikan. Notifikasi tidak memuat nomor telepon pelanggan akhir maupun isi pesan.';
const O = (tag: string, summary: string, responses: Operation['responses'], extra: Partial<Operation> = {}): Operation => ({ tag, summary, responses, ...extra });

/** Kunci: `METHOD /path` persis seperti didaftarkan di Fastify, tanpa awalan /api/v1 (kecuali /health*). Kelengkapan dijaga test/openapi.test.ts. */
export const OPERATIONS: Record<string, Operation> = {
  // ---- Pustaka media (ADR-059) ----
  'POST /media': O('Pustaka media', 'Unggah berkas ke pustaka media (berkas mentah; mengembalikan media_id)', { 201: ok(S.MediaFile) },
    { errors: [409, 413, 415], rawBody: { description: 'Isi berkas mentah (bukan JSON/multipart), maksimal MEDIA_UPLOAD_MAX_BYTES (bawaan 2 MB). Jenis berkas ditentukan dari ISI, bukan header.', contentTypes: ['application/octet-stream', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'audio/mpeg', 'application/pdf'] },
      description: 'Query `filename` wajib (nama tampilan, tanpa path). Didukung: gambar JPEG/PNG/WebP/GIF, video MP4/3GP/MOV, audio OGG/MP3/AAC/M4A/WAV/AMR, dokumen PDF/DOC/DOCX/XLS/XLSX/PPT/PPTX/TXT/CSV; selain itu 415. 409 QUOTA_EXCEEDED bila kuota penyimpanan workspace tercapai (diatur pemilik platform). Peran OWNER/MEMBER atau API key ber-scope messages:send.' }),
  'GET /media': O('Pustaka media', 'Daftar berkas pustaka media beserta pemakaian dan kuota penyimpanan', { 200: list(S.MediaFile, S.MediaListMeta) }, { description: '`meta.used_bytes`, `meta.limit_bytes` (kuota penyimpanan workspace), dan `meta.max_upload_bytes` (batas satu unggahan). Semua peran; API key butuh scope messages:read.' }),
  'GET /media/:id': O('Pustaka media', 'Metadata satu berkas', { 200: ok(S.MediaFile) }),
  'GET /media/:id/content': O('Pustaka media', 'Unduh isi berkas', {}, { stream: { contentTypes: [...MEDIA_MIMETYPES], description: 'Isi berkas; Content-Type = jenis hasil pemeriksaan isi saat unggah (salah satu dari daftar jenis yang didukung)', headers: { 'Content-Disposition': { description: 'attachment; filename="<nama>"; filename*=UTF-8\'\'<nama>', schema: { type: 'string' } } } }, description: 'Isi diverifikasi terhadap sha256 sebelum disajikan. Hanya lewat permintaan terautentikasi; tidak ada URL publik.' }),
  'DELETE /media/:id': O('Pustaka media', 'Hapus berkas', { 200: ok(S.MediaDeleted) }, { errors: [409], description: '409 MEDIA_IN_USE bila masih dirujuk pesan yang belum selesai (PENDING/PROCESSING). Permanen; tidak ada pemulihan.' }),

  // ---- Kesehatan (di luar /api/v1, publik) ----
  'GET /health/live': O('Kesehatan', 'Liveness: proses hidup', { 200: S.Health }),
  'GET /health/ready': O('Kesehatan', 'Readiness: database terjangkau dan tidak sedang shutdown', { 200: S.Health, 503: S.Health }),
  'GET /health': O('Kesehatan', 'Alias readiness', { 200: S.Health, 503: S.Health }),

  // ---- Autentikasi ----
  'POST /auth/register': O('Autentikasi', 'Daftar akun dan workspace baru (OWNER)', { 201: ok(S.AuthSessionWithCodes), 202: ok(S.RegistrationPending) },
    { description: 'Mode open (bawaan): 201, mengembalikan access token dan 8 kode pemulihan (sekali tampil); refresh token dikirim sebagai cookie HttpOnly. Mode REGISTRATION_APPROVAL=required (ADR-056): 202 `{status:"PENDING_APPROVAL", user, tenant, recovery_codes}` TANPA token dan TANPA cookie; workspace menunggu persetujuan pemilik platform, dan login menjawab 403 REGISTRATION_PENDING (menunggu) atau REGISTRATION_REJECTED (ditolak) setelah kata sandi benar.', cookie: 'sets-refresh', errors: [409] }),
  'POST /auth/login': O('Autentikasi', 'Login dengan email dan kata sandi', { 200: ok(S.AuthSession) }, { cookie: 'sets-refresh', errors: [403] }),
  'POST /auth/refresh': O('Autentikasi', 'Tukar cookie refresh dengan access token baru', { 200: ok(S.AuthSession) }, { cookie: 'reads-refresh' }),
  'POST /auth/logout': O('Autentikasi', 'Keluar (mencabut refresh token)', { 204: null }, { cookie: 'reads-refresh' }),
  'POST /auth/logout-all': O('Autentikasi', 'Keluar dari semua perangkat', { 204: null }),
  'POST /auth/switch-tenant': O('Autentikasi', 'Pindah workspace aktif', { 200: ok(S.AuthSession) }, { cookie: 'sets-refresh' }),
  'GET /auth/me': O('Autentikasi', 'Profil, keanggotaan, dan status kode pemulihan', { 200: ok(S.Me) }, { userOnly: true }),
  'POST /auth/change-password': O('Autentikasi', 'Ganti kata sandi (mencabut sesi lain)', { 200: ok(S.AuthSession) }, { cookie: 'sets-refresh' }),
  'POST /auth/change-email': O('Autentikasi', 'Ganti email akun', { 200: ok(S.ChangedEmail) }, { errors: [409] }),
  'POST /auth/recovery-codes': O('Autentikasi', 'Terbitkan 8 kode pemulihan baru (kode lama hangus)', { 200: ok(S.RecoveryCodes) }),
  'POST /auth/recovery-codes/confirm': O('Autentikasi', 'Nyatakan kode pemulihan sudah disimpan', { 200: ok(S.Confirmed) }),
  'POST /auth/reset-password': O('Autentikasi', 'Reset kata sandi dengan kode pemulihan (publik)', { 200: ok(S.ResetResult) }),
  'POST /auth/join-requests': O('Autentikasi', 'Ajukan bergabung ke workspace dengan kode workspace (publik)', { 201: ok(S.JoinSubmitted) }, { errors: [409] }),
  'POST /auth/deleted-workspaces': O('Autentikasi', 'Daftar workspace terhapus yang dapat dipulihkan (publik, kredensial OWNER)', { 200: ok(S.DeletedWorkspace.array()) }),
  'POST /auth/restore-workspace': O('Autentikasi', 'Pulihkan workspace terhapus (publik, kredensial OWNER)', { 200: ok(S.Restored) }),

  // ---- API key ----
  'GET /api-keys': O('API key', 'Daftar API key', { 200: list(S.ApiKey) }),
  'POST /api-keys': O('API key', 'Buat API key (nilai tampil sekali)', { 201: ok(S.ApiKeyCreated) }, { errors: [409] }),
  'PATCH /api-keys/:keyId': O('API key', 'Ubah nama dan scope API key', { 200: ok(S.ApiKey) }),
  'DELETE /api-keys/:keyId': O('API key', 'Cabut API key', { 200: ok(S.KeyRevoked) }),

  // ---- Sesi WhatsApp ----
  'POST /sessions': O('Sesi', 'Buat sesi WhatsApp', { 201: ok(S.Session) }, { errors: [409] }),
  'GET /sessions': O('Sesi', 'Daftar sesi', { 200: list(S.Session) }),
  'GET /sessions/:sessionId': O('Sesi', 'Detail sesi', { 200: ok(S.Session) }),
  'PATCH /sessions/:sessionId': O('Sesi', 'Ganti nama sesi', { 200: ok(S.Session) }),
  'GET /sessions/:sessionId/status': O('Sesi', 'Status ringkas sesi', { 200: ok(S.SessionStatus) }),
  'GET /sessions/:sessionId/events': O('Sesi', 'Riwayat perubahan status sesi', { 200: list(S.SessionEvent) }),
  'GET /sessions/:sessionId/qr': O('Sesi', 'QR untuk pairing (hanya saat QR_REQUIRED)', { 200: ok(S.SessionQr) }, { errors: [409] }),
  'POST /sessions/:sessionId/connect': O('Sesi', 'Hubungkan sesi', { 202: ok(S.Session) }, { errors: [409] }),
  'POST /sessions/:sessionId/disconnect': O('Sesi', 'Putuskan sesi (kredensial dipertahankan)', { 202: ok(S.Session) }, { errors: [409] }),
  'POST /sessions/:sessionId/reconnect': O('Sesi', 'Sambung ulang sesi', { 202: ok(S.Session) }, { errors: [409] }),
  'DELETE /sessions/:sessionId': O('Sesi', 'Hapus sesi (kredensial dihapus)', { 202: ok(S.Session) }),

  // ---- Pesan ----
  'POST /messages/send': O('Pesan', 'Kirim pesan teks (diantrekan) ke nomor (`to`) atau grup aktif (`group_id`); isi tepat satu', { 202: ok(S.Job) }, { idempotency: true, errors: [409] }),
  'POST /messages/send-media': O('Pesan', 'Kirim media (gambar, video, audio, dokumen) dari URL https publik ke nomor (`to`) atau grup aktif (`group_id`)', { 202: ok(S.Job) }, { idempotency: true, errors: [409, 422] }),
  'POST /messages/bulk': O('Pesan', 'Kirim banyak pesan teks', { 202: ok(S.BulkResult) }, { idempotency: true, errors: [409] }),
  'GET /messages': O('Pesan', 'Riwayat antrean/kirim', { 200: list(S.Message) }),
  'GET /messages/:messageId': O('Pesan', 'Detail pesan beserta riwayat percobaan', { 200: ok(S.MessageDetail) }),
  'GET /messages/:messageId/status': O('Pesan', 'Status ringkas pesan', { 200: ok(S.MessageStatusView) }),
  'POST /messages/:messageId/cancel': O('Pesan', 'Batalkan pesan yang belum terkirim', { 200: ok(S.Message) }, { errors: [409] }),
  'POST /messages/:messageId/retry': O('Pesan', 'Kirim ulang pesan gagal/tidak pasti', { 202: ok(S.Message) }, { errors: [409] }),

  // ---- Chat dan kontak ----
  'GET /chats': O('Chat', 'Daftar chat (satu kontak = satu chat per sesi)', { 200: list(S.Chat) }),
  'GET /chats/:chatId/messages': O('Chat', 'Riwayat pesan sebuah chat', { 200: list(S.ChatMessage, S.PageMeta.extend({ chat: S.Chat })) }),
  'GET /contacts': O('Chat', 'Daftar kontak (digabung lintas sesi; termasuk anggota grup yang diaktifkan)', { 200: list(S.Contact) }, { description: 'source: chat (lawan bicara 1:1), group (anggota grup yang diaktifkan), both. Anggota yang nomornya tidak diungkap WhatsApp tampil dengan phone null dan lid terisi.' }),

  // ---- Grup (ADR-067) ----
  'GET /sessions/:sessionId/groups': O('Chat', 'Daftar grup WhatsApp sebuah sesi beserta status sinkron', { 200: list(S.Group, S.PageMeta.extend({ sync_pending: z.boolean(), synced_at: z.iso.datetime().nullable(), sync_error: z.string().nullable() })) }),
  'POST /sessions/:sessionId/groups/sync': O('Chat', 'Minta pengambilan ulang daftar grup (hanya OWNER; sesi harus CONNECTED)', { 202: ok(z.looseObject({ sync_pending: z.boolean() })) }, { errors: [409] }),
  'PATCH /groups/:groupId': O('Chat', 'Aktifkan atau matikan penyimpanan pesan sebuah grup (hanya OWNER)', { 200: ok(S.Group) }),

  // ---- Blasting (ADR-069) ----
  'GET /blast/templates': O('Blasting', 'Daftar template pesan blasting (teks dan media)', { 200: list(S.BlastTemplate) }),
  'POST /blast/templates': O('Blasting', 'Buat template. TEXT wajib body; MEDIA wajib media_id (body = keterangan). Variabel {{name}} dan {{phone}}; variasi {a|b|c} dipilih acak per penerima (maks 20 grup, 10 pilihan)', { 201: ok(S.BlastTemplate) }, { errors: [422], description: 'OWNER/MEMBER (scope messages:send). 422 MEDIA_NOT_FOUND bila media bukan milik workspace.' }),
  'POST /blast/templates/preview': O('Blasting', 'Pratinjau tiga contoh hasil render template (variabel {{name}}/{{phone}} dan variasi {a|b}) tanpa menyimpan', { 200: ok(S.BlastTemplatePreview) }, { errors: [422], description: '422 SPINTAX_TOO_COMPLEX bila lebih dari 20 grup atau 10 pilihan per grup.' }),
  'PATCH /blast/templates/:id': O('Blasting', 'Ubah template (jenis tidak dapat diubah)', { 200: ok(S.BlastTemplate) }, { errors: [422] }),
  'POST /blast/templates/:id/test-send': O('Blasting', 'Kirim uji satu pesan template ke nomor tertentu lewat nomor pengirim yang tersambung (tidak membuat kampanye/penerima)', { 202: ok(S.BlastTestSend) }, { errors: [400, 404, 409, 429], description: '400 INVALID_PHONE; 409 NO_CONNECTED_SESSION; 429 RATE_LIMITED (maks 5 per 10 menit per workspace). Variabel dan catatan berhenti dirender seperti pengiriman nyata.' }),
  'DELETE /blast/templates/:id': O('Blasting', 'Hapus template', { 200: ok(S.Deleted) }, { errors: [409], description: '409 TEMPLATE_IN_USE bila dipakai kampanye SCHEDULED/RUNNING/PAUSED. Template dilepas otomatis dari pengaturan tersimpan.' }),
  'GET /blast/settings': O('Blasting', 'Pengaturan blasting workspace (nilai bawaan bila belum disimpan; updated_at null)', { 200: ok(S.BlastSettings) }),
  'PUT /blast/settings': O('Blasting', 'Simpan pengaturan blasting (isian opsional `optout_keywords`, `optout_hint`, `warmup_*` dipertahankan bila tidak dikirim; lainnya diganti)', { 200: ok(S.BlastSettings) }, { errors: [422], description: 'Jeda minimal 10 dtk, maks >= min dan <= 3600; 422 SESSION_NOT_FOUND / TEMPLATE_NOT_FOUND bila bukan milik workspace.' }),

  'GET /blast/optouts': O('Blasting', 'Daftar nomor berhenti (opt-out) workspace, terbaru dahulu', { 200: list(S.BlastOptout) }),
  'POST /blast/optouts': O('Blasting', 'Tambah nomor ke daftar berhenti secara manual (nomor dinormalkan; sudah ada = 200 dengan baris yang ada)', { 201: ok(S.BlastOptout), 200: ok(S.BlastOptout) }, { errors: [400], description: '400 INVALID_PHONE. Nomor juga masuk otomatis saat pesan masuk 1:1 berisi kata kunci berhenti persis (default STOP, BERHENTI, UNSUBSCRIBE).' }),
  'DELETE /blast/optouts/:id': O('Blasting', 'Hapus nomor dari daftar berhenti', { 200: ok(S.Deleted) }, { errors: [404] }),
  'GET /blast/campaigns': O('Blasting', 'Daftar kampanye blasting (terbaru dahulu) dengan penghitung', { 200: list(S.BlastCampaign) }),
  'POST /blast/campaigns': O('Blasting', 'Buat kampanye (DRAFT) dengan penerima dari kontak tersimpan dan/atau nomor tempel; pengaturan tersimpan menjadi snapshot', { 201: ok(S.BlastCampaignCreated) }, { errors: [422],
    description: 'recipients: all_contacts (opsional `filter` {source: chat|group, active_within_days 1-365: pernah membalas}), contacts (nomor), manual (satu per baris: "nomor" atau "nomor,nama"), csv (string maks 800.000 karakter; header dan pemisah dikenali; kolom opsional `pesan`/`message`/`teks`/`caption` = teks khusus penerima, maks 4096 karakter, menggantikan teks template sementara media tetap dari template kampanye; sel kosong = pakai teks template; spintax dan {{name}} tetap berlaku), group_ids (maks 50 grup aktif). Hasil impor di `import` (accepted, duplicates, invalid, skipped_lid_only, over_limit, opted_out, groups_skipped). Mode CSV: kirim `content` {media_id?, body?} sebagai pengganti template_ids (bersama keduanya 422 CONTENT_CONFLICT); media opsional dari Pustaka Media, body = teks cadangan untuk penerima tanpa teks sendiri; tanpa media dan tanpa teks cadangan, setiap penerima wajib punya teks sendiri (422 EMPTY_CONTENT); 422 MEDIA_NOT_FOUND. Kampanye mode CSV: own_content true, template_ids kosong. Opsional: warmup_*, template_weights (id template ke 0-100), optout_hint. 422 NO_RECIPIENTS / NO_SENDER_SESSION / NO_TEMPLATE / SESSION_NOT_FOUND / TEMPLATE_NOT_FOUND / INVALID_TEMPLATE_WEIGHT.' }),
  'GET /blast/campaigns/:id': O('Blasting', 'Detail kampanye: data = penerima (paginasi, filter status), meta.campaign = kampanye', { 200: list(S.BlastRecipient, S.PageMeta.extend({ campaign: S.BlastCampaign })) }),
  'GET /blast/campaigns/:id/stats': O('Blasting', 'Statistik balasan kampanye: terkirim, membalas, persentase, berhenti, dan rincian per template dan per nomor pengirim', { 200: ok(S.BlastCampaignStats) }, { errors: [404],
    description: 'Hanya penerima SENT. reply_rate dalam persen 0-100 (satu desimal). Balasan = pesan masuk chat pribadi dari nomor penerima dalam 72 jam setelah waktu pesan diantre (window_hours); riwayat pesan dihapus oleh retensi (bawaan 180 hari), jadi angka kampanye lama dapat menyusut. Nomor yang masuk daftar berhenti dalam jendela yang sama dihitung opted_out, bukan replied.' }),
  'GET /blast/campaigns/:id/export': O('Blasting', 'Unduh hasil kampanye sebagai CSV (nomor, nama, status, kode_galat, nomor_pengirim, template, diproses_pada); query status opsional', {}, { stream: { contentTypes: ['text/csv'] }, errors: [404], description: 'Berkas UTF-8 dengan BOM, maks 2000 baris. Sel yang diawali = + - @ diberi awalan apostrof (anti injeksi rumus). Header Content-Disposition attachment dan X-Export-Rows.' }),
  'PATCH /blast/campaigns/:id': O('Blasting', 'Ubah nama/pengaturan kampanye saat DRAFT atau PAUSED', { 200: ok(S.BlastCampaign) }, { errors: [409, 422] }),
  'DELETE /blast/campaigns/:id': O('Blasting', 'Hapus kampanye selain RUNNING (penerima terhapus cascade)', { 200: ok(S.Deleted) }, { errors: [409] }),
  'POST /blast/campaigns/:id/retry-failed': O('Blasting', 'Kirim ulang penerima FAILED/SKIPPED (COMPLETED/PAUSED/CANCELLED -> PAUSED; lanjutkan lewat start)', { 200: ok(S.BlastCampaign) }, { errors: [409, 422],
    description: 'SENT dan QUEUED tidak disentuh. Dikecualikan: RECIPIENT_NOT_ON_WHATSAPP dan hasil tidak pasti (UNKNOWN/RECONCILIATION_REQUIRED) kecuali include_uncertain=true (menerima risiko duplikat). Respons memuat `retry` {reset, excluded_uncertain, excluded_permanent}. 409 INVALID_STATE; 422 NOTHING_TO_RETRY.' }),
  'POST /blast/campaigns/:id/duplicate': O('Blasting', 'Salin kampanye menjadi DRAFT baru (pengaturan sama, semua penerima PENDING)', { 201: ok(S.BlastCampaign) }, { errors: [422],
    description: 'name opsional (bawaan "<nama> (salinan)"). Sesi/template yang sudah dihapus dibuang; 422 NO_SENDER_SESSION / NO_TEMPLATE bila tidak tersisa.' }),
  'POST /blast/campaigns/:id/schedule': O('Blasting', 'Jadwalkan kampanye (DRAFT/PAUSED -> SCHEDULED); dijalankan otomatis saat waktunya tiba, jam operasional tetap berlaku', { 200: ok(S.BlastCampaign) }, { errors: [409, 422], description: 'scheduled_at ISO-8601 dengan zona, 1 menit sampai 60 hari ke depan (422 SCHEDULE_IN_PAST / SCHEDULE_TOO_FAR). Ubah kampanye saat SCHEDULED: batalkan jadwal dulu.' }),
  'POST /blast/campaigns/:id/unschedule': O('Blasting', 'Batalkan jadwal (SCHEDULED -> DRAFT, atau PAUSED bila kampanye pernah berjalan)', { 200: ok(S.BlastCampaign) }, { errors: [409] }),
  'POST /blast/campaigns/:id/start': O('Blasting', 'Mulai atau lanjutkan kampanye (DRAFT/PAUSED/SCHEDULED -> RUNNING; SCHEDULED = mulai sekarang)', { 200: ok(S.BlastCampaign) }, { errors: [409, 422], description: '409 INVALID_STATE; 409 NO_CONNECTED_SESSION; 422 NO_TEMPLATE.' }),
  'POST /blast/campaigns/:id/pause': O('Blasting', 'Jeda kampanye (RUNNING -> PAUSED)', { 200: ok(S.BlastCampaign) }, { errors: [409] }),
  'POST /blast/campaigns/:id/cancel': O('Blasting', 'Batalkan kampanye; penerima yang belum diproses menjadi SKIPPED', { 200: ok(S.BlastCampaign) }, { errors: [409], description: 'Pesan yang sudah masuk antrean pengiriman tetap diproses engine.' }),

  // ---- Webhook ----
  'POST /webhooks': O('Webhook', 'Daftarkan endpoint webhook (secret tampil sekali)', { 201: ok(S.WebhookWithSecret) }, { errors: [409, 422] }),
  'GET /webhooks': O('Webhook', 'Daftar endpoint webhook', { 200: list(S.Webhook) }),
  'PATCH /webhooks/:webhookId': O('Webhook', 'Ubah endpoint (URL, langganan event, aktif/nonaktif)', { 200: ok(S.Webhook) }, { errors: [422] }),
  'DELETE /webhooks/:webhookId': O('Webhook', 'Hapus endpoint', { 200: ok(S.Deleted) }),
  'POST /webhooks/:webhookId/rotate-secret': O('Webhook', 'Putar secret (secret baru tampil sekali)', { 200: ok(S.WebhookWithSecret) }),
  'POST /webhooks/:webhookId/test': O('Webhook', 'Kirim event webhook.test', { 202: ok(S.WebhookDelivery) }),
  'GET /webhooks/:webhookId/deliveries': O('Webhook', 'Riwayat pengiriman', { 200: list(S.WebhookDelivery) }),
  'GET /webhooks/:webhookId/deliveries/:deliveryId': O('Webhook', 'Detail pengiriman beserta riwayat percobaan', { 200: ok(S.WebhookDeliveryDetail) }),
  'POST /webhooks/:webhookId/deliveries/:deliveryId/replay': O('Webhook', 'Kirim ulang event (event_id sama)', { 202: ok(S.WebhookDelivery) }, { errors: [409] }),

  // ---- Tim ----
  'GET /team/members': O('Tim', 'Daftar anggota', { 200: list(S.Member) }),
  'PATCH /team/members/:userId': O('Tim', 'Ubah peran/status anggota', { 200: ok(S.Member) }, { errors: [409] }),
  'DELETE /team/members/:userId': O('Tim', 'Keluarkan anggota atau keluar sendiri', { 200: ok(S.MemberRemoved) }, { errors: [409] }),
  'POST /team/invitations': O('Tim', 'Buat undangan (token tampil sekali)', { 201: ok(S.InvitationIssued) }, { errors: [409] }),
  'GET /team/invitations': O('Tim', 'Daftar undangan', { 200: list(S.Invitation) }),
  'DELETE /team/invitations/:invitationId': O('Tim', 'Cabut undangan', { 200: ok(S.Invitation) }),
  'POST /team/invitations/:invitationId/reissue': O('Tim', 'Terbitkan ulang tautan undangan', { 200: ok(S.InvitationIssued) }, { errors: [409] }),
  'POST /team/invitations/accept': O('Tim', 'Terima undangan', { 200: ok(S.Accepted) }, { errors: [409] }),
  'GET /team/join-code': O('Tim', 'Status kode workspace', { 200: ok(S.JoinCodeState) }),
  'PUT /team/join-code': O('Tim', 'Buat/putar kode workspace (tampil sekali)', { 200: ok(S.JoinCodeIssued) }, { description: '`join_url` null bila DASHBOARD_BASE_URL belum dikonfigurasi di server; kode tetap berlaku.' }),
  'DELETE /team/join-code': O('Tim', 'Nonaktifkan kode workspace', { 200: ok(S.JoinCodeState) }),
  'GET /team/join-requests': O('Tim', 'Daftar permintaan bergabung', { 200: list(S.JoinRequest) }),
  'POST /team/join-requests/:requestId/approve': O('Tim', 'Setujui permintaan bergabung', { 200: ok(S.JoinRequest) }, { errors: [409] }),
  'POST /team/join-requests/:requestId/reject': O('Tim', 'Tolak permintaan bergabung', { 200: ok(S.JoinRequest) }, { errors: [409] }),

  // ---- Workspace ----
  'PATCH /tenant': O('Workspace', 'Ganti nama workspace', { 200: ok(S.Tenant) }),
  'DELETE /tenant': O('Workspace', 'Hapus workspace (masa pemulihan)', { 200: ok(S.TenantDeleted) }),
  'GET /tenant/settings': O('Workspace', 'Kuota, batas atas, dan pemakaian', { 200: ok(S.TenantSettings) }),
  'PATCH /tenant/settings': O('Workspace', 'DIHENTIKAN: kuota diatur pemilik platform (selalu 403 QUOTA_MANAGED_BY_PLATFORM untuk OWNER)', {}, { deprecated: true, errors: [403], description: 'Sejak ADR-054 OWNER tidak dapat mengubah kuota; hanya pemilik platform (konsol platform). Rute dipertahankan agar klien lama mendapat jawaban yang jelas. Gunakan GET /tenant/settings untuk melihat kuota dan pemakaian (editable=false).' }),

  // ---- Ekspor data (ADR-048) ----
  'POST /exports/messages': O('Ekspor', 'Ekspor riwayat pesan masuk dan keluar (CSV atau NDJSON, streaming)', {}, { stream: EXPORT_STREAM, errors: [409, 422, 503], description: EXPORT_NOTE }),
  'POST /exports/outbound': O('Ekspor', 'Ekspor laporan pengiriman (antrean keluar) (CSV atau NDJSON, streaming)', {}, { stream: EXPORT_STREAM, errors: [409, 422, 503], description: EXPORT_NOTE }),
  'POST /exports/chats': O('Ekspor', 'Ekspor daftar chat (CSV atau NDJSON, streaming)', {}, { stream: EXPORT_STREAM, errors: [409, 422, 503], description: EXPORT_NOTE }),
  'POST /exports/contacts': O('Ekspor', 'Ekspor kontak (digabung per nomor) (CSV atau NDJSON, streaming)', {}, { stream: EXPORT_STREAM, errors: [409, 422, 503], description: EXPORT_NOTE }),
  'POST /exports/audit-logs': O('Ekspor', 'Ekspor log audit (CSV atau NDJSON, streaming)', {}, { stream: EXPORT_STREAM, errors: [409, 422, 503], description: EXPORT_NOTE }),
  'POST /exports/members': O('Ekspor', 'Ekspor anggota tim (CSV atau NDJSON, streaming)', {}, { stream: EXPORT_STREAM, errors: [409, 422, 503], description: EXPORT_NOTE }),
  'POST /platform/auth/login': O('Platform', 'Platform admin langkah 1: email dan kata sandi -> token MFA berumur pendek', { 200: ok(S.PlatformMfaChallenge) }, { errors: [429], description: PLATFORM_NOTE }),
  'POST /platform/auth/verify': O('Platform', 'Platform admin langkah 2: kode TOTP atau kode pemulihan -> token platform', { 200: ok(S.PlatformSession) }, { errors: [429], description: PLATFORM_NOTE }),
  'GET /platform/workspaces': O('Platform', 'Daftar workspace dengan kuota, pemakaian agregat, dan surel OWNER (tanpa data pelanggan)', { 200: list(S.PlatformWorkspace) }, { description: PLATFORM_NOTE + ' Bawaan: status ACTIVE dan SUSPENDED; status=DELETED atau ALL untuk yang lain. q mencari nama, slug, atau surel OWNER.' }),
  'GET /platform/workspaces/:id': O('Platform', 'Detail workspace: kuota, pemakaian, akun OWNER, dan 20 perubahan platform terakhir', { 200: ok(S.PlatformWorkspaceDetail) }, { description: PLATFORM_NOTE + ' Tidak memuat isi pesan, kontak, kredensial, atau kunci API.' }),
  'PATCH /platform/workspaces/:id/quotas': O('Platform', 'Atur kuota satu workspace (kode TOTP segar dan alasan wajib)', { 200: ok(S.TenantSettings) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Nilai dalam [minimum, batas mutlak LIMIT_CEIL_*] dan tidak di bawah pemakaian saat ini (409 LIMIT_BELOW_USAGE); 409 NO_CHANGE bila tidak ada perubahan; 401 INVALID_OTP, 429 ACCOUNT_LOCKED. Tercatat di audit platform dan, tanpa alasan, di audit workspace.' }),
  'POST /platform/workspaces/:id/suspend': O('Platform', 'Tangguhkan workspace (dapat dipulihkan; TOTP segar dan alasan wajib)', { 200: ok(S.PlatformSuspension) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Akses HTTP, realtime, API key, dan refresh langsung berhenti; sesi WhatsApp diputus lewat jalur putus biasa (kredensial utuh); webhook dan alarm ditahan. Semua data tetap. 409 INVALID_STATE bila sudah ditangguhkan.' }),
  'POST /platform/workspaces/:id/activate': O('Platform', 'Aktifkan kembali workspace ditangguhkan (TOTP segar dan alasan wajib)', { 200: ok(S.PlatformSuspension) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Akses pulih seketika; sesi yang berniat tersambung disambungkan lagi (yang sengaja diputus pengguna tidak ikut); webhook dan alarm yang tertahan lanjut. 409 INVALID_STATE bila tidak sedang ditangguhkan.' }),
  'POST /platform/workspaces/:id/approve': O('Platform', 'Setujui pendaftaran workspace baru (PENDING atau REJECTED -> ACTIVE; TOTP segar, alasan opsional)', { 200: ok(S.PlatformDecision) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Akses pemilik pulih seketika. 409 INVALID_STATE bila workspace tidak menunggu persetujuan.' }),
  'POST /platform/workspaces/:id/reject': O('Platform', 'Tolak pendaftaran workspace baru (hanya PENDING; TOTP segar dan alasan wajib)', { 200: ok(S.PlatformDecision) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Pendaftar yang masuk menerima 403 REGISTRATION_REJECTED; dapat disetujui kemudian. 409 INVALID_STATE bila bukan PENDING.' }),
  'POST /platform/workspaces/:id/owners/:userId/disable': O('Platform', 'Nonaktifkan akun OWNER (TOTP segar dan alasan wajib)', { 200: ok(S.PlatformOwnerStatus) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Akun tidak dapat masuk dan semua sesinya dicabut, di SEMUA workspace tempat ia anggota. API key, sesi WhatsApp, dan webhook workspace TETAP berjalan (tangguhkan workspace bila perlu). 404 bila bukan OWNER workspace itu; 409 PROTECTED_ACCOUNT untuk akun admin platform; 409 INVALID_STATE bila sudah nonaktif.' }),
  'POST /platform/workspaces/:id/owners/:userId/enable': O('Platform', 'Aktifkan kembali akun OWNER (TOTP segar dan alasan wajib)', { 200: ok(S.PlatformOwnerStatus) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Pemilik dapat masuk lagi; sesi lama tetap mati. 409 INVALID_STATE bila sudah aktif.' }),
  'POST /platform/workspaces/:id/owners/:userId/recovery-codes': O('Platform', 'Terbitkan kode pemulihan baru untuk akun OWNER (sekali tampil)', { 200: ok(S.PlatformRecoveryCodes) }, { errors: [409, 429], description: PLATFORM_NOTE + ' Kode lama hangus; kode baru hanya ada di respons ini dan dipakai di POST /auth/reset-password. Pemegang kode dapat mengambil alih akun: pastikan identitas pemohon di luar sistem. 409 INVALID_STATE untuk akun nonaktif; 409 PROTECTED_ACCOUNT untuk admin platform.' }),
  'GET /platform/defaults': O('Platform', 'Kuota bawaan untuk workspace baru', { 200: ok(S.PlatformDefaults) }, { description: PLATFORM_NOTE }),
  'PATCH /platform/defaults': O('Platform', 'Ubah kuota bawaan workspace BARU (kode TOTP segar dan alasan wajib; tidak mengubah workspace yang ada)', { 200: ok(S.PlatformDefaults) }, { errors: [409, 429], description: PLATFORM_NOTE }),
  'GET /platform/audit': O('Platform', 'Jejak audit platform (login, kegagalan, perubahan), terbaru dulu', { 200: list(S.PlatformAuditRow) }, { description: PLATFORM_NOTE }),
  'GET /platform/backup-status': O('Platform', 'Status cadangan (hanya-baca) dari berkas yang ditulis backup-run.sh', { 200: ok(S.PlatformBackupStatus) }, { description: PLATFORM_NOTE + ' Tidak ada tombol jalankan atau pulihkan (ADR-052).' }),
  'GET /platform/me': O('Platform', 'Identitas platform admin yang sedang masuk', { 200: ok(S.PlatformMe) }, { description: PLATFORM_NOTE }),
  'GET /alerts/catalog': O('Notifikasi', 'Daftar aturan alarm, batas, dan status fitur (untuk UI)', { 200: ok(S.AlertCatalog) }),
  'GET /alerts/channels': O('Notifikasi', 'Daftar kanal notifikasi (target tidak pernah dikembalikan; hanya petunjuk 4 karakter)', { 200: ok(z.array(S.AlertChannel)) }),
  'POST /alerts/channels': O('Notifikasi', 'Buat kanal Telegram atau Slack-compatible (memerlukan kata sandi)', { 201: ok(S.AlertChannel) }, { errors: [409, 422, 429, 503], description: ALERT_NOTE }),
  'PATCH /alerts/channels/:channelId': O('Notifikasi', 'Ubah nama/aktif, atau ganti target (target memerlukan kata sandi)', { 200: ok(S.AlertChannel) }, { errors: [422, 429, 503], description: ALERT_NOTE }),
  'DELETE /alerts/channels/:channelId': O('Notifikasi', 'Hapus kanal (memerlukan kata sandi)', { 200: ok(S.Deleted) }, { errors: [429], description: ALERT_NOTE }),
  'POST /alerts/channels/:channelId/test': O('Notifikasi', 'Kirim pesan uji sinkron dan kembalikan hasilnya', { 200: ok(S.AlertTestResult) }, { errors: [429, 503], description: ALERT_NOTE }),
  'GET /alerts/rules': O('Notifikasi', 'Daftar aturan alarm beserta pengaturannya', { 200: ok(z.array(S.AlertRule)) }),
  'PUT /alerts/rules/:code': O('Notifikasi', 'Atur satu aturan alarm (aktif, ambang, jeda ulang, kanal)', { 200: ok(S.AlertRule) }, { errors: [503] }),
  'GET /alerts/deliveries': O('Notifikasi', 'Riwayat pengiriman notifikasi terbaru', { 200: ok(z.array(S.AlertDelivery)) }),
  'GET /exports/policy': O('Ekspor', 'Batas ekspor dan retensi data (untuk UI)', { 200: ok(S.ExportPolicy) }),

  // ---- Penggunaan dan audit ----
  'GET /usage/summary': O('Penggunaan', 'Ringkasan penggunaan dan kuota', { 200: ok(S.UsageSummary) }),
  'GET /usage/messages': O('Penggunaan', 'Deret waktu pesan (jam/hari, zona waktu IANA)', { 200: list(S.UsagePoint, S.UsageSeriesMeta) }),
  'GET /usage/sessions': O('Penggunaan', 'Pemakaian per sesi', { 200: ok(S.UsageSession.array()) }),
  'GET /audit-logs': O('Audit', 'Log audit (hanya OWNER)', { 200: list(S.AuditLog) }),
};
