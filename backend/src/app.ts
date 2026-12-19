import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { config } from './config/env.js';
import { sessionRoutes } from './modules/sessions/sessions.routes.js';
import { createSessionService, type SessionService } from './modules/sessions/sessions.service.js';
import { messageRoutes } from './modules/messaging/messages.routes.js';
import { mediaRoutes } from './modules/media/media.routes.js';
import { createMediaService, type MediaService } from './modules/media/media.service.js';
import { createMediaStorage } from './modules/media/storage.js';
import { createMessageService, type MessageService } from './modules/messaging/messages.service.js';
import { webhookRoutes } from './modules/webhooks/webhooks.routes.js';
import { createWebhookService, type WebhookService } from './modules/webhooks/webhooks.service.js';
import { chatRoutes } from './modules/chats/chats.routes.js';
import { createChatService, type ChatService } from './modules/chats/chats.service.js';
import { groupRoutes } from './modules/groups/groups.routes.js';
import { blastRoutes } from './modules/blast/blast.routes.js';
import { createBlastService, type BlastService } from './modules/blast/blast.service.js';
import { createGroupService, type GroupService } from './modules/groups/groups.service.js';
import { teamRoutes } from './modules/team/team.routes.js';
import { createTeamService, type TeamService } from './modules/team/team.service.js';
import { joinRoutes } from './modules/team/join.routes.js';
import { createJoinService, type JoinService } from './modules/team/join.service.js';
import { usageRoutes } from './modules/usage/usage.routes.js';
import { createUsageService, type UsageService } from './modules/usage/usage.service.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { createAuditService, type AuditService } from './modules/audit/audit.service.js';
import { settingsRoutes } from './modules/tenant/settings.routes.js';
import { tenantRoutes } from './modules/tenant/tenant.routes.js';
import { createTenantService, type TenantService } from './modules/tenant/tenant.service.js';
import { createSettingsService, type SettingsService } from './modules/tenant/settings.service.js';
import cookie from '@fastify/cookie';
import { randomUUID } from 'crypto';
import { createAuthenticate } from './modules/identity/guard.js';
import { createIdentityService, type IdentityService } from './modules/identity/identity.service.js';
import { identityRoutes } from './modules/identity/identity.routes.js';
import { RateLimiter } from './modules/identity/rate-limit.js';
import { tryGetCredentialCrypto } from './security/credential-crypto.js';
import { getGatewayDb } from './database/gateway.js';
import { installContractCheck } from './http/openapi/conformance.js';
import { createExportService, type ExportService } from './modules/export/export.service.js';
import { alertRoutes } from './modules/alerts/alerts.routes.js';
import { createAlertService, type AlertService } from './modules/alerts/alerts.service.js';
import { platformRoutes } from './modules/platform/platform.routes.js';
import { createPlatformNotifier, type PlatformNotifier } from './modules/platform/platform.notifier.js';
import { createPlatformService, type PlatformService } from './modules/platform/platform.service.js';
import { exportRoutes } from './modules/export/export.routes.js';
import { AppError, installErrorHandling } from './http/errors.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { docsRoutes } from './modules/docs/docs.routes.js';

import { APP_VERSION } from './version.js';
export { APP_VERSION };

const defaultCheckDb = async () => {
  try {
    return ((await getGatewayDb().pool.query('SELECT 1')).rowCount ?? 0) > 0;
  } catch {
    return false;
  }
};

export interface AppDeps {
  isShuttingDown?: () => boolean;
  checkDb?: () => Promise<boolean>;
  identity?: IdentityService;
  sessions?: SessionService;
  messages?: MessageService;
  webhooks?: WebhookService;
  chats?: ChatService;
  groups?: GroupService;
  blast?: BlastService;
  team?: TeamService;
  join?: JoinService;
  tenant?: TenantService;
  usage?: UsageService;
  audit?: AuditService;
  settings?: SettingsService;
  exports?: ExportService;
  alerts?: AlertService;
  platform?: PlatformService;
  /** Notifikasi pemilik platform (ADR-058); bawaan dari env PLATFORM_TELEGRAM_*. */
  platformNotifier?: PlatformNotifier;
  /** Pustaka media (ADR-059); bawaan: penyimpanan di MEDIA_STORAGE_DIR. */
  media?: MediaService;
  limiter?: RateLimiter;
  /** Pembatas laju API umum (IP + tenant). Default: instans baru dengan batas dari env. */
  apiLimiter?: RateLimiter;
  apiLimits?: { ipPerMinute: number; tenantPerMinute: number };
}

export function buildApp(deps: AppDeps = {}): FastifyInstance {
  const app = Fastify({
    genReqId: () => randomUUID(),
    bodyLimit: 1024 * 1024,
    trustProxy: config.TRUST_PROXY === 'true',
    requestTimeout: config.REQUEST_TIMEOUT_MS, // tutup request yang mengalir terlalu lambat (slowloris)
    logger: {
      level: config.LOG_LEVEL,
      // Jangan pernah mencatat kredensial/secret.
      redact: {
        paths: ['req.headers.authorization', 'req.headers["x-api-key"]', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        censor: '[REDACTED]',
      },
      transport:
        config.NODE_ENV === 'development'
          ? {
              target: 'pino-pretty',
              options: {
                colorize: true,
                translateTime: 'HH:MM:ss Z',
                ignore: 'pid,hostname',
              },
            }
          : undefined,
    },
  });

  // CORS: dashboard memakai proxy same-origin, jadi default menolak origin lain.
  // Isi CORS_ORIGINS (pisah koma) bila frontend di-host di domain berbeda.
  // Body JSON kosong diterima sebagai "tanpa body". Fastify menolak `content-type: application/json` + body kosong dengan 400, padahal
  // klien browser (fetch/axios) umumnya memasang header itu pada SEMUA permintaan, termasuk POST tanpa body (konfirmasi kode pemulihan,
  // logout, connect/disconnect sesi). Rute yang butuh body tetap menolak lewat validasi skema (400 VALIDATION_ERROR). JSON rusak dan
  // prototype poisoning tetap ditolak: memakai parser bawaan Fastify.
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    if (typeof body === 'string' && body.trim() === '') return done(null, undefined);
    parseJson(req, body as string, done);
  });
  app.register(cors, {
    origin: config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
  });
  app.register(cookie);
  installErrorHandling(app);
  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Request-Id', req.id);
    // Header keamanan dasar untuk API JSON (tidak ada konten aktif/ramai-ramai embed).
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    if (!reply.hasHeader('Content-Security-Policy')) reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (!reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
  });

  // Batas laju per IP SEBELUM autentikasi (brute force / banjir permintaan); batas per tenant ada di authenticate.
  const apiLimiter = deps.apiLimiter ?? new RateLimiter();
  const limits = deps.apiLimits ?? { ipPerMinute: config.API_RATE_LIMIT_IP_PER_MINUTE, tenantPerMinute: config.API_RATE_LIMIT_TENANT_PER_MINUTE };
  app.addHook('onRequest', async (req) => {
    if (limits.ipPerMinute <= 0 || !req.url.startsWith('/api/v1/')) return;
    const r = apiLimiter.check(`api:ip:${req.ip}`, limits.ipPerMinute, 60_000);
    if (!r.allowed) throw new AppError('RATE_LIMITED', 429, 'Terlalu banyak permintaan; coba lagi nanti', [], { 'Retry-After': String(r.retryAfterSec) });
  });

  // identity dibuat lazy agar tes health tidak memerlukan koneksi gateway DB
  const identity = deps.identity ?? createIdentityService(getGatewayDb());
  const authenticate = createAuthenticate(identity, { limiter: apiLimiter, perMinute: limits.tenantPerMinute });
  const media = deps.media ?? createMediaService(getGatewayDb(), { storage: createMediaStorage(config.MEDIA_STORAGE_DIR) });
  const messages = deps.messages ?? createMessageService(getGatewayDb());
  const webhooks = deps.webhooks ?? createWebhookService(getGatewayDb(), { crypto: tryGetCredentialCrypto(config) });
  const chats = deps.chats ?? createChatService(getGatewayDb());
  const groups = deps.groups ?? createGroupService(getGatewayDb());
  const blast = deps.blast ?? createBlastService(getGatewayDb());
  const team = deps.team ?? createTeamService(getGatewayDb());
  const join = deps.join ?? createJoinService(getGatewayDb());
  const tenant = deps.tenant ?? createTenantService(getGatewayDb());
  const usage = deps.usage ?? createUsageService(getGatewayDb());
  const audit = deps.audit ?? createAuditService(getGatewayDb());
  const settings = deps.settings ?? createSettingsService(getGatewayDb());
  const dataExport = deps.exports ?? createExportService(getGatewayDb());
  const alerts = deps.alerts ?? createAlertService(getGatewayDb(), { crypto: tryGetCredentialCrypto(config) });
  const notifier = deps.platformNotifier ?? createPlatformNotifier({ token: config.PLATFORM_TELEGRAM_BOT_TOKEN, chatId: config.PLATFORM_TELEGRAM_CHAT_ID, dashboardBaseUrl: config.DASHBOARD_BASE_URL, maxPerHour: config.PLATFORM_NOTIFY_MAX_PER_HOUR, security: config.PLATFORM_NOTIFY_SECURITY === 'true', log: app.log });
  const platform = deps.platform ?? createPlatformService(getGatewayDb(), { crypto: tryGetCredentialCrypto(config), notifier });
  const sessions = deps.sessions ?? createSessionService(getGatewayDb(), { crypto: tryGetCredentialCrypto(config) });

  // Dokumentasi pemakaian (publik, statis; ADR-063)
  app.register(docsRoutes);

  // Health (publik, tanpa detail internal)
  app.register(healthRoutes, {
    checkDb: deps.checkDb ?? defaultCheckDb,
    isShuttingDown: deps.isShuttingDown ?? (() => false),
    version: APP_VERSION,
  });

  // Shortcut /qr dihapus: QR adalah kredensial login WhatsApp, tidak boleh publik.
  // Gunakan dashboard (terautentikasi) atau GET /api/v1/sessions/:id/qr dengan token.

  // Identity (register/login/refresh/logout/me + api-keys) -- kontrak baru
  app.register(
    async (scope) => {
      await scope.register(identityRoutes, { identity, authenticate, limiter: deps.limiter, notifier });
      await scope.register(sessionRoutes, { sessions, authenticate });
      await scope.register(messageRoutes, { messages, authenticate });
      await scope.register(mediaRoutes, { media, authenticate });
      await scope.register(webhookRoutes, { webhooks, authenticate });
      await scope.register(chatRoutes, { chats, authenticate });
      await scope.register(groupRoutes, { groups, authenticate });
      await scope.register(blastRoutes, { blast, authenticate });
      await scope.register(teamRoutes, { team, authenticate });
      await scope.register(joinRoutes, { join, authenticate, limiter: deps.limiter });
      await scope.register(usageRoutes, { usage, authenticate });
      await scope.register(auditRoutes, { audit, authenticate });
      await scope.register(settingsRoutes, { settings, authenticate });
      await scope.register(exportRoutes, { exports: dataExport, identity, authenticate, limiter: deps.limiter });
      await scope.register(alertRoutes, { alerts, identity, authenticate, limiter: deps.limiter });
      await scope.register(platformRoutes, { platform, limiter: deps.limiter });
      await scope.register(tenantRoutes, { tenant, authenticate, limiter: deps.limiter });
    },
    { prefix: '/api/v1' }
  );

  // Mode kontrak (tes/CI): periksa tiap response terhadap skema OpenAPI. Tidak aktif tanpa env.
  if (process.env.WAZAP_CONTRACT_CHECK === '1') installContractCheck(app);

  return app;
}
