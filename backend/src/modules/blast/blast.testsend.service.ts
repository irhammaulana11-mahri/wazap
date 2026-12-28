import crypto from 'node:crypto';
import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import type { Principal } from '../identity/principal.js';
import type { MessageService } from '../messaging/messages.service.js';
import { auditBlast, BLAST_PRIORITY, ctxOf, notFound, UUID_RE, type BlastActor } from './blast.common.js';
import { composeMessage, normalizePhone } from './blast.util.js';

/** Batas kirim uji: 5 kali per 10 menit per workspace (dihitung dari jejak audit). */
export const TEST_SEND_LIMIT = 5;
const TEST_SEND_WINDOW_MIN = 10;

/** Kirim uji: satu pesan template ke nomor yang diketik pengguna, lewat layanan pesan biasa; tidak menyentuh kampanye maupun penerima. */
export function createTestSendService(db: GatewayDb, o: { messages: Pick<MessageService, 'send' | 'sendMedia'> }) {
  return {
    async send(a: BlastActor, templateId: string, i: { to: string; sessionId: string; name?: string | null }) {
      const phone = normalizePhone(i.to);
      if (!phone) throw new AppError('INVALID_PHONE', 400, 'Nomor telepon tidak valid');
      if (!UUID_RE.test(templateId) || !UUID_RE.test(i.sessionId)) throw notFound('Template');

      const { tpl, hint } = await db.tx(ctxOf(a), async (c) => {
        const t = (await c.query(
          `SELECT t.id, t.message_type, t.body, t.media_id, m.kind AS media_kind FROM blast_templates t
             LEFT JOIN media_files m ON m.id = t.media_id AND m.tenant_id = t.tenant_id WHERE t.id = $1 AND t.tenant_id = $2`, [templateId, a.tenantId])).rows[0];
        if (!t) throw notFound('Template');
        const s = (await c.query(`SELECT status, desired_state FROM wa_sessions WHERE id = $1 AND tenant_id = $2 AND status <> 'DELETED'`, [i.sessionId, a.tenantId])).rows[0];
        if (!s) throw notFound('Sesi');
        if (s.status !== 'CONNECTED' || s.desired_state !== 'CONNECTED') throw new AppError('NO_CONNECTED_SESSION', 409, 'Nomor pengirim yang dipilih sedang tidak tersambung');
        // Kunci per workspace: permintaan serentak diperiksa satu per satu dan jejak audit dicatat sebelum kirim, jadi batas tidak bisa ditembus.
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`blast-test:${a.tenantId}`]);
        const used = (await c.query(
          `SELECT count(*)::int n FROM audit_logs WHERE tenant_id = $1 AND action = 'blast.test_sent' AND created_at > now() - make_interval(mins => $2)`, [a.tenantId, TEST_SEND_WINDOW_MIN])).rows[0].n as number;
        if (used >= TEST_SEND_LIMIT) throw new AppError('RATE_LIMITED', 429, `Kirim uji dibatasi ${TEST_SEND_LIMIT} kali per ${TEST_SEND_WINDOW_MIN} menit; coba lagi nanti`, [], { 'Retry-After': '60' });
        const h = (await c.query('SELECT optout_hint FROM blast_settings WHERE tenant_id = $1', [a.tenantId])).rows[0]?.optout_hint ?? null;
        await auditBlast(c, a, 'blast.test_sent', 'blast_template', templateId, { phone_tail: phone.slice(-4), session_id: i.sessionId });
        return { tpl: t, hint: h as string | null };
      });

      const text = composeMessage(tpl, { contact_name: i.name?.trim() || null, phone }, { optoutHint: hint, rnd: (n) => crypto.randomInt(n) });
      const p: Principal = a.userId
        ? { type: 'user', userId: a.userId, tenantId: a.tenantId, role: 'MEMBER' }
        : { type: 'apikey', apiKeyId: 'blast', tenantId: a.tenantId, scopes: ['messages:send'] };
      const key = `blast-test:${crypto.randomUUID()}`;
      const r = tpl.message_type === 'MEDIA'
        ? await o.messages.sendMedia(p, { sessionId: i.sessionId, to: phone, type: tpl.media_kind, mediaId: tpl.media_id, caption: text || undefined, priority: BLAST_PRIORITY, idempotencyKey: key })
        : await o.messages.send(p, { sessionId: i.sessionId, to: phone, text, priority: BLAST_PRIORITY, idempotencyKey: key });
      return { job_id: r.job_id as string, preview: text };
    },
  };
}
export type TestSendService = ReturnType<typeof createTestSendService>;
