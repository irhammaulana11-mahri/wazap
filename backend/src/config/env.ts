import dotenv from 'dotenv';
import { z } from 'zod';

const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  HOST: z.string().min(1).default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Database: DB_* ; DATABASE_URL opsional dan menimpa DB_* bila diisi.
  DATABASE_URL: z.string().default(''),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
  DB_DATABASE: z.string().default('wazap_db'),
  DB_USERNAME: z.string().default('postgres'),
  DB_PASSWORD: z.string().default(''),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
  /** Batas menunggu koneksi dari pool/DB sebelum galat (ms). */
  DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
  DB_SCHEMA: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/).default('gateway'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET wajib diisi (minimal 32 karakter)'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(2592000),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  // Engine/lease/control-plane
  ENGINE_LEASE_TTL_SECONDS: z.coerce.number().int().min(5).default(30),
  ENGINE_HEARTBEAT_SECONDS: z.coerce.number().int().min(1).default(10),
  ENGINE_SUSPECT_AFTER_SECONDS: z.coerce.number().int().min(5).default(30),
  ENGINE_UNHEALTHY_AFTER_SECONDS: z.coerce.number().int().min(10).default(60),
  CONTROL_PLANE_INTERVAL_MS: z.coerce.number().int().min(250).default(5000),
  ENABLE_EMBEDDED_CONTROL_PLANE: z.enum(['true', 'false']).default('true'),
  // Fase D: engine + kredensial
  ENABLE_EMBEDDED_ENGINE: z.enum(['true', 'false']).default('true'),
  ENGINE_NODE_NAME: z.string().min(1).max(100).optional(),
  ENGINE_MAX_SESSIONS: z.coerce.number().int().min(1).default(10),
  ENGINE_WEIGHT: z.coerce.number().positive().default(1),
  ENGINE_MIN_FREE_MEM_MB: z.coerce.number().int().min(0).optional(),
  ENGINE_SYNC_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
  RECONNECT_BASE_MS: z.coerce.number().int().min(1).default(1000),
  RECONNECT_MAX_MS: z.coerce.number().int().min(1).default(60000),
  RECONNECT_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(10),
  QR_TTL_SECONDS: z.coerce.number().int().min(5).default(60),
  // Format "versi:base64(32 byte)", dipisah koma. Diperlukan bila engine aktif. Generate: openssl rand -base64 32
  CREDENTIAL_ENCRYPTION_KEYS: z.string().optional(),
  CREDENTIAL_ACTIVE_KEY_VERSION: z.coerce.number().int().min(1).optional(),
  // Fase E: antrean & pengiriman
  MESSAGE_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  MESSAGE_RETRY_BASE_MS: z.coerce.number().int().min(1).default(5000),
  MESSAGE_RETRY_MAX_MS: z.coerce.number().int().min(1).default(300000),
  MESSAGE_PROCESSING_TIMEOUT_SECONDS: z.coerce.number().int().min(5).default(120),
  MESSAGE_TTL_SECONDS: z.coerce.number().int().min(10).default(86400),
  MESSAGE_MAX_LENGTH: z.coerce.number().int().min(1).max(65000).default(4096),
  MAX_PENDING_PER_TENANT: z.coerce.number().int().min(1).default(1000),
  SEND_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  SESSION_SEND_INTERVAL_MS: z.coerce.number().int().min(0).default(1500),
  QUEUE_POLL_MS: z.coerce.number().int().min(50).default(1000),
  VERIFY_RECIPIENT: z.enum(['true', 'false']).default('true'),
  // Fase F1: webhook
  ENABLE_EMBEDDED_WEBHOOK_WORKER: z.enum(['true', 'false']).default('true'),
  OUTBOX_POLL_MS: z.coerce.number().int().min(50).default(500),
  /** Jarak antar putaran pengirim kampanye blasting (ADR-069). */
  BLAST_POLL_MS: z.coerce.number().int().min(100).default(2000),
  WEBHOOK_POLL_MS: z.coerce.number().int().min(50).default(1000),
  WEBHOOK_BATCH: z.coerce.number().int().min(1).max(200).default(20),
  WEBHOOK_TIMEOUT_MS: z.coerce.number().int().min(500).default(10000),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(8),
  WEBHOOK_RETRY_BASE_MS: z.coerce.number().int().min(1).default(10000),
  WEBHOOK_RETRY_MAX_MS: z.coerce.number().int().min(1).default(3600000),
  // Nonaktifkan endpoint otomatis setelah N delivery DEAD berturut-turut (0 = mati). Aktifkan ulang lewat PATCH active=true.
  WEBHOOK_AUTO_DISABLE_AFTER: z.coerce.number().int().min(0).default(10),
  WEBHOOK_MAX_ENDPOINTS: z.coerce.number().int().min(1).default(10),
  // Default AMAN: hanya https ke alamat publik. Aktifkan hanya untuk dev/lab internal.
  WEBHOOK_ALLOW_HTTP: z.enum(['true', 'false']).default('false'),
  WEBHOOK_ALLOW_PRIVATE_TARGETS: z.enum(['true', 'false']).default('false'),
  // Fase F2: realtime
  REALTIME_MAX_SOCKETS_PER_TENANT: z.coerce.number().int().min(1).default(50),
  REALTIME_REVALIDATE_SECONDS: z.coerce.number().int().min(1).default(30),
  // Fase F4: media & bulk
  MEDIA_MAX_BYTES: z.coerce.number().int().min(1024).max(100 * 1024 * 1024).default(16 * 1024 * 1024),
  MEDIA_FETCH_TIMEOUT_MS: z.coerce.number().int().min(1000).default(20000),
  MEDIA_ALLOW_HTTP: z.enum(['true', 'false']).default('false'),
  MEDIA_ALLOW_PRIVATE_TARGETS: z.enum(['true', 'false']).default('false'),
  BULK_MAX_MESSAGES: z.coerce.number().int().min(1).max(1000).default(100),
  // Fase F5: retensi (ADR-019). CONTENT <= ROW dipaksakan saat job dibuat.
  ENABLE_EMBEDDED_RETENTION: z.enum(['true', 'false']).default('true'),
  RETENTION_CONTENT_DAYS: z.coerce.number().int().min(1).default(30),
  RETENTION_ROW_DAYS: z.coerce.number().int().min(1).default(180),
  RETENTION_OUTBOX_DAYS: z.coerce.number().int().min(1).default(7),
  RETENTION_WEBHOOK_DELIVERY_DAYS: z.coerce.number().int().min(1).default(30),
  RETENTION_INTERVAL_MINUTES: z.coerce.number().int().min(1).default(60),
  RETENTION_BATCH: z.coerce.number().int().min(10).max(5000).default(500),
  // Fase G: pemisahan role DB. Bila DB_MIGRATE_USERNAME diisi, migrasi memakai kredensial ini (pemilik schema)
  // sedangkan runtime memakai DB_USERNAME (hak DML saja). Lihat docs/07_DEPLOYMENT/DB_ROLES.md.
  DB_MIGRATE_USERNAME: z.string().optional(),
  DB_MIGRATE_PASSWORD: z.string().optional(),
  // false di produksi: migrasi dijalankan terpisah (`npm run migrate:prod`) sebelum deploy.
  AUTO_MIGRATE: z.enum(['true', 'false']).default('true'),
  // enforce = tolak start bila role runtime superuser/BYPASSRLS; warn = hanya peringatan. Default: enforce di production.
  DB_ROLE_CHECK: z.enum(['enforce', 'warn', 'off']).optional(),
  // Fase G: pembatasan laju API (per menit; 0 = mati). IP dinilai sebelum autentikasi, tenant sesudahnya.
  API_RATE_LIMIT_IP_PER_MINUTE: z.coerce.number().int().min(0).default(600),
  API_RATE_LIMIT_TENANT_PER_MINUTE: z.coerce.number().int().min(0).default(1200),
  // true hanya bila di belakang reverse proxy tepercaya (agar req.ip = IP klien sebenarnya, bukan IP proxy).
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  // Batas hitungan `meta.total` pada daftar besar (pesan, chat): count eksak O(n) per halaman tidak skalabel. Di atas batas: total = batas + total_capped=true.
  LIST_COUNT_CAP: z.coerce.number().int().min(100).default(10000),
  // Fase H: tim
  TEAM_INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  // Fase H3: permintaan bergabung dengan kode workspace; permintaan tertunda yang lewat masa ini tidak dapat disetujui.
  JOIN_REQUEST_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  // Batas permintaan bergabung yang masih menunggu (belum kedaluwarsa) per tenant; di atasnya pemohon baru ditolak (409 JOIN_QUEUE_FULL).
  JOIN_MAX_PENDING: z.coerce.number().int().min(1).max(1000).default(50),
  // Hari setelah diputuskan (atau setelah kedaluwarsa bila tidak pernah diputuskan): baris permintaan bergabung dihapus (memuat email pemohon).
  // Hari setelah workspace dihapus (status DELETED): barisnya dan seluruh datanya dihapus permanen (cascade).
  RETENTION_TENANT_DAYS: z.coerce.number().int().min(7).default(30),
  RETENTION_JOIN_REQUEST_DAYS: z.coerce.number().int().min(7).default(90),
  // Notifikasi Telegram untuk PEMILIK PLATFORM saat pendaftaran workspace baru menunggu persetujuan (ADR-058). Keduanya harus diisi bersamaan; kosong = nonaktif.
  PLATFORM_TELEGRAM_BOT_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{5,15}:[A-Za-z0-9_-]{30,64}$/, 'format token bot tidak valid').optional()),
  PLATFORM_TELEGRAM_CHAT_ID: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/, 'harus angka atau @namakanal').optional()),
  PLATFORM_NOTIFY_MAX_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(20),
  // Pesan Telegram peristiwa keamanan konsol (login, kode salah, akun terkunci, perubahan penting; ADR-060). Hanya berlaku bila token/chat terisi; pesan pendaftaran tidak terpengaruh.
  PLATFORM_NOTIFY_SECURITY: z.enum(['true', 'false']).default('true'),
  // Versi klien WhatsApp Web untuk Baileys (ADR-057): `auto` mengambil dari web.whatsapp.com (cache), `builtin` memakai versi pustaka, atau `x.y.z` (mis. 2.3000.1056900488) mematok.
  // Versi bawaan pustaka membusuk dan ditolak WhatsApp dengan kode 405 (QR tidak pernah muncul).
  WA_WEB_VERSION: z.string().trim().regex(/^(auto|builtin|\d{1,4}\.\d{1,6}\.\d{1,12})$/i, 'harus auto, builtin, atau x.y.z').default('auto'),
  WA_WEB_VERSION_TTL_MINUTES: z.coerce.number().int().min(1).max(10080).default(360),
  // Persetujuan pendaftaran workspace baru (ADR-056). `open` (bawaan, perilaku lama): pendaftar langsung aktif. `required`: pendaftar menunggu persetujuan pemilik platform (konsol platform).
  REGISTRATION_APPROVAL: z.enum(['open', 'required']).default('open'),
  // Hari setelah dicabut: baris API key dihapus permanen (hash, nama, scope). Kunci yang dicabut sudah tidak berlaku dan disembunyikan dari daftar; tidak ada pemulihan.
  RETENTION_API_KEY_DAYS: z.coerce.number().int().min(1).default(1),
  // Fase H2: undangan tanpa email (tautan), audit, dan batas atas kuota yang boleh diatur OWNER (operator mengubah lewat env).
  // Alamat dashboard (frontend) yang dibuka pengguna di browser: skema + host (+ port bila bukan standar, + subpath bila di-host di subpath).
  // Bukan alamat API/backend. Tanpa kredensial, query, atau fragment; di production wajib https (token ada di tautan).
  DASHBOARD_BASE_URL: z.string().url().refine((v) => {
    try { // refine tetap berjalan walau .url() gagal: jangan biarkan TypeError mentah lolos (pesan galat harus menyebut variabelnya)
      const u = new URL(v);
      return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !u.search && !u.hash;
    } catch { return false; }
  }, 'DASHBOARD_BASE_URL harus http(s)://host[:port][/subpath] tanpa kredensial/query/fragment').optional(),
  RETENTION_AUDIT_DAYS: z.coerce.number().int().min(30).default(365),
  LIMIT_CEIL_SESSIONS: z.coerce.number().int().min(1).default(10),
  LIMIT_CEIL_API_KEYS: z.coerce.number().int().min(1).default(50),
  LIMIT_CEIL_MEMBERS: z.coerce.number().int().min(1).default(50),
  LIMIT_CEIL_MESSAGES_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  LIMIT_CEIL_STORAGE_MB: z.coerce.number().int().min(1).default(10240),
  // Pustaka media (ADR-059): folder penyimpanan berkas pelanggan (di luar webroot; produksi: /srv/data/wazap/media), batas satu unggahan.
  MEDIA_STORAGE_DIR: z.string().trim().min(1).default('./data/media'),
  MEDIA_UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(100 * 1024 * 1024).default(2 * 1024 * 1024),
  CORS_ORIGINS: z.string().default(''),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  // Proses pekerja terpisah (src/worker.ts). Peran: engine, control-plane, webhook, retention (pisah koma).
  WORKER_ROLES: z.string().default('engine,control-plane,webhook,retention'),
  /** 0 = nonaktif. Default hanya loopback: health pekerja tidak untuk internet. */
  WORKER_HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(8001),
  WORKER_HEALTH_HOST: z.string().min(1).default('127.0.0.1'),
  // Ekspor data workspace (ADR-048). Ekspor yang melebihi batas ditolak 422 SEBELUM data dikirim (tidak pernah memotong diam-diam).
  /** Saklar mati operator: false => semua ekspor 503 NOT_CONFIGURED (respons insiden tanpa deploy kode). */
  ALERTS_ENABLED: z.enum(['true', 'false']).default('true'),
  ALERTS_MAX_CHANNELS: z.coerce.number().int().min(1).max(5).default(5),
  ALERTS_TEST_PER_HOUR: z.coerce.number().int().min(1).max(100).default(10),
  ALERTS_EVAL_INTERVAL_MS: z.coerce.number().int().min(1000).default(60000),
  ALERTS_LOOKBACK_MINUTES: z.coerce.number().int().min(2).max(240).default(15),
  ALERTS_SEND_POLL_MS: z.coerce.number().int().min(100).default(2000),
  ALERTS_TIMEOUT_MS: z.coerce.number().int().min(500).default(10000),
  ALERTS_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  ALERTS_RETRY_BASE_MS: z.coerce.number().int().min(1).default(15000),
  ALERTS_MAX_PER_CHANNEL_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(30),
  ALERTS_AUTO_DISABLE_AFTER: z.coerce.number().int().min(0).default(5),
  // Platform admin (ADR-054). PLATFORM_ENABLED=false mematikan seluruh /platform/* (404) tanpa deploy kode. Token platform berumur pendek tanpa refresh.
  PLATFORM_ENABLED: z.enum(['true', 'false']).default('true'),
  PLATFORM_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(3600).default(1800),
  PLATFORM_MFA_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(600).default(300),
  PLATFORM_MAX_FAILED_OTP: z.coerce.number().int().min(3).max(20).default(5),
  PLATFORM_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  /** Berkas status cadangan (JSON) yang ditulis backup-run.sh; dibaca HANYA-BACA oleh konsol platform. Kosong = fitur status cadangan mati. */
  PLATFORM_BACKUP_STATUS_FILE: z.string().max(500).optional(),
  /** Cadangan dianggap basi (merah di konsol) bila sukses terakhir lebih tua dari ini. Sejalan dengan MON_BACKUP_MAX_AGE_H pemantau. */
  PLATFORM_BACKUP_MAX_AGE_HOURS: z.coerce.number().min(1).max(720).default(26),
  EXPORT_ENABLED: z.enum(['true', 'false']).default('true'),
  EXPORT_MAX_ROWS: z.coerce.number().int().min(1).max(5_000_000).default(200_000),
  EXPORT_MAX_SPAN_DAYS: z.coerce.number().int().min(1).max(3650).default(92),
  EXPORT_BATCH_ROWS: z.coerce.number().int().min(10).max(5000).default(1000),
  EXPORT_MAX_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  EXPORT_PER_USER_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(5),
  EXPORT_MAX_CONCURRENT: z.coerce.number().int().min(1).max(50).default(2),
});

const schema = baseSchema.superRefine((c, ctx) => {
  if (!!c.PLATFORM_TELEGRAM_BOT_TOKEN !== !!c.PLATFORM_TELEGRAM_CHAT_ID) {
    ctx.addIssue({ code: 'custom', path: [c.PLATFORM_TELEGRAM_BOT_TOKEN ? 'PLATFORM_TELEGRAM_CHAT_ID' : 'PLATFORM_TELEGRAM_BOT_TOKEN'], message: 'PLATFORM_TELEGRAM_BOT_TOKEN dan PLATFORM_TELEGRAM_CHAT_ID harus diisi bersamaan' });
  }
  if (c.NODE_ENV === 'production' && c.DASHBOARD_BASE_URL && !c.DASHBOARD_BASE_URL.startsWith('https://')) {
    ctx.addIssue({ code: 'custom', path: ['DASHBOARD_BASE_URL'], message: 'wajib https di production (tautan undangan memuat token)' });
  }
});

export type AppConfig = z.infer<typeof schema>;

/** Parse + validasi environment. Fail fast dengan pesan yang tidak membocorkan nilai. */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Konfigurasi environment tidak valid: ${issues}`);
  }
  return result.data;
}

dotenv.config({ quiet: true });
export const config: AppConfig = loadConfig(process.env);
