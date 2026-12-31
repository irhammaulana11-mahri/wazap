import crypto from 'node:crypto';
import type pg from 'pg';
import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import type { Principal } from '../identity/principal.js';
import type { MessageService } from '../messaging/messages.service.js';
import { recountCampaign } from '../blast/blast.campaigns.service.js';
import { BLAST_PRIORITY } from '../blast/blast.common.js';
import { composeMessage, dayKey, daysBetweenKeys, inSendWindow, pickWeighted, warmupLimit } from '../blast/blast.util.js';

export { BLAST_PRIORITY };
const RECOVERING = ['PENDING_ASSIGNMENT', 'INITIALIZING', 'CONNECTING', 'RECONNECTING'];

interface SessionState { next_send_at?: string | null; sent_today?: number; day_key?: string }
interface CampaignState { rr_index?: number; sessions?: Record<string, SessionState> }
interface Log { info: (o: any, m?: string) => void; warn: (o: any, m?: string) => void; error: (o: any, m?: string) => void }

export interface BlastDispatcherOpts {
  db: GatewayDb;
  messages: MessageService;
  log: Log;
  now?: () => Date;
  /** Bilangan bulat acak di [0, n). Bawaan crypto.randomInt; disuntik agar tes deterministik. */
  randomInt?: (n: number) => number;
  /** Batas kampanye diproses per putaran. */
  maxCampaigns?: number;
}

/**
 * Pengirim bertahap kampanye blasting (ADR-069). Satu putaran: (1) sinkronkan hasil pengiriman dari antrean ke penerima dan penghitung,
 * (2) untuk tiap kampanye RUNNING milik workspace ACTIVE: hormati jam operasional, pilih nomor pengirim yang tersambung, belum melewati batas harian
 * dan sudah lewat jeda acaknya; pilih template acak; antrekan SATU pesan per nomor pengirim per putaran lewat layanan pesan biasa.
 * Idempoten: kunci `blast:<kampanye>:<penerima>` membuat pengantrean ulang setelah gagal-di-tengah menghasilkan job yang sama.
 * Mengembalikan jumlah perubahan (untuk poller: > 0 berarti ulangi segera).
 */
export function createBlastDispatcher(o: BlastDispatcherOpts) {
  const { db, messages, log } = o;
  const now = o.now ?? (() => new Date());
  const rnd = o.randomInt ?? ((n: number) => crypto.randomInt(n));

  /** Hasil antrean -> penerima -> penghitung; kampanye RUNNING yang tidak punya sisa pekerjaan menjadi COMPLETED. */
  async function syncResults(): Promise<number> {
    return db.tx({ platform: true }, async (c) => {
      const touched = (await c.query(
        `WITH done AS (
           UPDATE blast_recipients r SET
             status = CASE WHEN q.status IN ('SENT','DELIVERED','READ') THEN 'SENT' ELSE 'FAILED' END,
             error_code = CASE WHEN q.status IN ('SENT','DELIVERED','READ') THEN NULL ELSE COALESCE(q.last_error_code, q.status) END
           FROM message_queue q
           WHERE r.queue_job_id = q.id AND r.status = 'QUEUED' AND q.status IN ('SENT','DELIVERED','READ','FAILED','CANCELLED','UNKNOWN','RECONCILIATION_REQUIRED')
           RETURNING r.campaign_id),
         lost AS (
           UPDATE blast_recipients SET status = 'FAILED', error_code = 'QUEUE_JOB_MISSING' WHERE status = 'QUEUED' AND queue_job_id IS NULL RETURNING campaign_id)
         SELECT DISTINCT campaign_id FROM (SELECT campaign_id FROM done UNION ALL SELECT campaign_id FROM lost) x`)).rows.map((r) => r.campaign_id as string);
      for (const id of touched) { await recountCampaign(c, id); await completeIfDone(c, id); }
      return touched.length;
    });
  }

  async function completeIfDone(c: pg.PoolClient, id: string): Promise<boolean> {
    const r = await c.query(
      `UPDATE blast_campaigns SET status = 'COMPLETED', completed_at = now()
        WHERE id = $1 AND status = 'RUNNING' AND NOT EXISTS (SELECT 1 FROM blast_recipients WHERE campaign_id = $1 AND status IN ('PENDING','QUEUED'))`, [id]);
    return (r.rowCount ?? 0) > 0;
  }

  const pause = (c: pg.PoolClient, id: string, reason: string) =>
    c.query(`UPDATE blast_campaigns SET status = 'PAUSED', pause_reason = $2 WHERE id = $1`, [id, reason]);

  /** Pengantrean satu pesan; galat izin/antrean dipetakan ke hasil, bukan dilempar. */
  async function enqueue(p: Principal, camp: any, rec: any, sessionId: string, tpl: any): Promise<{ jobId: string } | { skipSession: true } | { stop: true } | { fail: string }> {
    // percobaan > 0 (kirim ulang yang gagal) memakai kunci berbeda agar job baru dibuat, bukan job lama yang gagal
    const key = rec.attempt > 0 ? `blast:${camp.id}:${rec.id}:a${rec.attempt}` : `blast:${camp.id}:${rec.id}`;
    const text = composeMessage(tpl, rec, { optoutHint: camp.optout_hint, rnd });
    try {
      const r = tpl.message_type === 'MEDIA'
        ? await messages.sendMedia(p, { sessionId, to: rec.phone, type: tpl.media_kind, mediaId: tpl.media_id, caption: text || undefined, priority: BLAST_PRIORITY, idempotencyKey: key })
        : await messages.send(p, { sessionId, to: rec.phone, text, priority: BLAST_PRIORITY, idempotencyKey: key });
      return { jobId: r.job_id };
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      if (e.code === 'IDEMPOTENCY_CONFLICT') {
        // Pengantrean sebelumnya sempat berhasil (proses terhenti sebelum penerima ditandai) dengan pilihan acak lain: pakai job yang sudah ada.
        const ex = (await db.tx({ tenantId: camp.tenant_id }, (c) => c.query('SELECT id FROM message_queue WHERE tenant_id = $1 AND idempotency_key = $2', [camp.tenant_id, key]))).rows[0];
        if (ex) return { jobId: ex.id as string };
      }
      if (e.code === 'SESSION_UNAVAILABLE' || e.code === 'NOT_FOUND') return { skipSession: true };
      if (e.code === 'QUEUE_FULL') return { stop: true };
      if (e.status >= 400 && e.status < 500) return { fail: e.code };
      throw e;
    }
  }

  /** Kampanye SCHEDULED yang waktunya tiba (juga yang terlewat lama saat server mati) menjadi RUNNING; workspace tidak aktif ditahan. */
  async function promoteDue(): Promise<number> {
    return db.tx({ platform: true }, async (c) => (await c.query(
      `UPDATE blast_campaigns c SET status = 'RUNNING', scheduled_at = NULL, pause_reason = NULL, started_at = COALESCE(c.started_at, $1)
        FROM tenants t WHERE t.id = c.tenant_id AND t.status = 'ACTIVE' AND c.status = 'SCHEDULED' AND c.scheduled_at <= $1`, [now()])).rowCount ?? 0);
  }

  async function processCampaign(id: string): Promise<number> {
    return db.tx({ platform: true }, async (c) => {
      const camp = (await c.query(`SELECT * FROM blast_campaigns WHERE id = $1 AND status = 'RUNNING' FOR UPDATE SKIP LOCKED`, [id])).rows[0];
      if (!camp) return 0;
      const at = now();
      if (!inSendWindow(at, camp)) return 0; // di luar jam operasional: tetap RUNNING, menunggu jendela berikutnya
      let changed = 0;

      // Nomor yang berhenti sesudah kampanye dibuat tidak boleh dikirimi (ADR-070); satu pernyataan, memakai UNIQUE (tenant_id, phone).
      const skipped = (await c.query(
        `UPDATE blast_recipients r SET status = 'SKIPPED', error_code = 'OPTED_OUT', processed_at = now()
          WHERE r.campaign_id = $1 AND r.status = 'PENDING' AND EXISTS (SELECT 1 FROM blast_optouts o WHERE o.tenant_id = r.tenant_id AND o.phone = r.phone)`, [id])).rowCount ?? 0;
      if (skipped) { changed += skipped; await recountCampaign(c, id); }

      const sess = (await c.query('SELECT id, status, desired_state FROM wa_sessions WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [camp.tenant_id, camp.session_ids])).rows;
      const alive = new Set<string>(sess.filter((s) => s.status === 'CONNECTED' && s.desired_state === 'CONNECTED').map((s) => s.id));
      if (alive.size === 0) {
        if (sess.some((s) => s.desired_state === 'CONNECTED' && RECOVERING.includes(s.status))) return 0; // sedang tersambung ulang: tunggu, jangan jeda
        await pause(c, id, 'ALL_SESSIONS_DISCONNECTED'); log.info({ campaignId: id }, 'blast: kampanye dijeda (semua sesi terputus)');
        return 1;
      }

      const state: CampaignState = camp.session_state ?? {};
      state.sessions ??= {};
      const today = dayKey(at, camp.timezone);
      for (const sid of camp.session_ids as string[]) {
        const s = (state.sessions[sid] ??= { next_send_at: null, sent_today: 0, day_key: today });
        if (s.day_key !== today) { s.day_key = today; s.sent_today = 0; }
      }
      // Warm-up: batas efektif per nomor naik menurut hari sejak kiriman blasting pertamanya; hitungan hari ini mencakup semua kampanye workspace.
      const capOf = new Map<string, number>(); const usedToday = new Map<string, number>();
      if (camp.warmup_enabled) {
        const hist = (await c.query(
          `SELECT session_id AS sid, min(day)::text AS first, COALESCE(sum(sent) FILTER (WHERE day = $3::date), 0)::int AS today
             FROM blast_sender_days WHERE tenant_id = $1 AND session_id = ANY($2::uuid[]) GROUP BY session_id`,
          [camp.tenant_id, [...alive], today])).rows;
        const byS = new Map<string, any>(hist.map((h) => [h.sid as string, h]));
        for (const sid of alive) {
          const h = byS.get(sid);
          const days = h?.first ? daysBetweenKeys(h.first as string, today) : 0;
          capOf.set(sid, Math.min(camp.max_per_session_per_day, warmupLimit(days, { start: camp.warmup_start_per_day, step: camp.warmup_step_per_day, max: camp.max_per_session_per_day })));
          usedToday.set(sid, h?.today ?? 0);
        }
      }
      const usedOf = (sid: string) => Math.max(state.sessions![sid]!.sent_today ?? 0, usedToday.get(sid) ?? 0);
      const underLimit = [...alive].filter((sid) => usedOf(sid) < (capOf.get(sid) ?? camp.max_per_session_per_day));
      if (underLimit.length === 0) {
        // Tanpa penerima PENDING, batas harian tidak menahan apa pun: biarkan RUNNING agar hasil antrean menutup kampanye (COMPLETED).
        const pending = (await c.query(`SELECT 1 FROM blast_recipients WHERE campaign_id = $1 AND status = 'PENDING' LIMIT 1`, [id])).rows[0];
        if (!pending) { if (changed) await recountCampaign(c, id); if (await completeIfDone(c, id)) changed++; return changed; }
        // Masih ada penerima: tetap RUNNING dan menunggu hari kalender berikutnya (zona kampanye); batas harian dan warm-up dihitung ulang sendiri, tanpa dilanjutkan manual.
        return changed;
      }

      const ready = (camp.session_ids as string[]).filter((sid) => underLimit.includes(sid) && (!state.sessions![sid]!.next_send_at || new Date(state.sessions![sid]!.next_send_at!) <= at));
      if (ready.length) {
        // Mode CSV (own_content): satu "template" sintetis dari media dan teks cadangan kampanye; tanpa bobot dan tanpa jeda NO_ACTIVE_TEMPLATE.
        const tpls = camp.own_content
          ? [{ id: null, message_type: camp.media_id ? 'MEDIA' : 'TEXT', body: camp.fallback_body ?? null, media_id: camp.media_id ?? null,
               media_kind: camp.media_id ? ((await c.query('SELECT kind FROM media_files WHERE id = $1 AND tenant_id = $2', [camp.media_id, camp.tenant_id])).rows[0]?.kind ?? null) : null }]
          : (await c.query(
          `SELECT t.id, t.message_type, t.body, t.media_id, m.kind AS media_kind FROM blast_templates t LEFT JOIN media_files m ON m.id = t.media_id AND m.tenant_id = t.tenant_id
            WHERE t.tenant_id = $1 AND t.id = ANY($2::uuid[]) AND t.is_active ORDER BY t.created_at, t.id`, [camp.tenant_id, camp.template_ids])).rows;
        if (tpls.length === 0) { await pause(c, id, 'NO_ACTIVE_TEMPLATE'); return 1; }
        // Template berbobot 0 berarti "tidak dipakai": bila semua yang aktif berbobot 0 padahal ada yang berbobot lebih dari 0 (nonaktif/dihapus), jeda, jangan jatuh ke merata.
        const tw = (camp.template_weights ?? {}) as Record<string, number>;
        const wOf = (tid: string) => tw[tid] ?? 1;
        if (!camp.own_content && tpls.every((t) => wOf(t.id as string) === 0) && (camp.template_ids as string[]).some((tid) => wOf(tid) > 0)) { await pause(c, id, 'NO_ACTIVE_TEMPLATE'); return 1; }

        // urutan nomor pengirim: ROUND_ROBIN mulai dari rr_index, RANDOM diacak
        const order = [...ready];
        if (camp.sender_strategy === 'RANDOM') for (let i = order.length - 1; i > 0; i--) { const j = rnd(i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
        else { const all = camp.session_ids as string[]; const rr = (state.rr_index ?? 0) % all.length; order.sort((x, y) => ((all.indexOf(x) - rr + all.length) % all.length) - ((all.indexOf(y) - rr + all.length) % all.length)); }

        const principal: Principal = camp.created_by
          ? { type: 'user', userId: camp.created_by, tenantId: camp.tenant_id, role: 'MEMBER' }
          : { type: 'apikey', apiKeyId: 'blast', tenantId: camp.tenant_id, scopes: ['messages:send'] };
        for (const sid of order) {
          const rec = (await c.query(`SELECT * FROM blast_recipients WHERE campaign_id = $1 AND status = 'PENDING' ORDER BY seq LIMIT 1 FOR UPDATE SKIP LOCKED`, [id])).rows[0];
          if (!rec) break;
          const tpl = camp.own_content ? tpls[0]! : tpls.find((t) => t.id === pickWeighted(tpls.map((x) => x.id as string), (camp.template_weights ?? {}) as Record<string, number>, rnd))!;
          const r = await enqueue(principal, camp, rec, sid, tpl);
          if ('stop' in r) break;
          if ('skipSession' in r) continue;
          if ('fail' in r) {
            await c.query(`UPDATE blast_recipients SET status = 'FAILED', error_code = $2, assigned_session_id = $3, assigned_template_id = $4, processed_at = now() WHERE id = $1`, [rec.id, r.fail, sid, tpl.id]);
            changed++; continue;
          }
          await c.query(`UPDATE blast_recipients SET status = 'QUEUED', queue_job_id = $2, assigned_session_id = $3, assigned_template_id = $4, processed_at = now() WHERE id = $1`, [rec.id, r.jobId, sid, tpl.id]);
          await c.query(
            `INSERT INTO blast_sender_days (tenant_id, session_id, day, sent) VALUES ($1,$2,$3::date,1)
             ON CONFLICT (tenant_id, session_id, day) DO UPDATE SET sent = blast_sender_days.sent + 1`, [camp.tenant_id, sid, today]);
          const gap = camp.delay_min_sec + rnd(camp.delay_max_sec - camp.delay_min_sec + 1);
          const s = state.sessions![sid]!;
          s.sent_today = (s.sent_today ?? 0) + 1; s.next_send_at = new Date(at.getTime() + gap * 1000).toISOString();
          state.rr_index = ((camp.session_ids as string[]).indexOf(sid) + 1) % (camp.session_ids as string[]).length;
          changed++;
        }
      }
      await c.query('UPDATE blast_campaigns SET session_state = $2::jsonb WHERE id = $1', [id, JSON.stringify(state)]);
      if (changed) await recountCampaign(c, id);
      if (await completeIfDone(c, id)) changed++;
      return changed;
    });
  }

  return {
    async runOnce(): Promise<number> {
      let n = await syncResults();
      n += await promoteDue();
      const ids = (await db.tx({ platform: true }, (c) => c.query(
        `SELECT c.id FROM blast_campaigns c JOIN tenants t ON t.id = c.tenant_id AND t.status = 'ACTIVE' WHERE c.status = 'RUNNING' ORDER BY c.updated_at, c.id LIMIT $1`, [o.maxCampaigns ?? 50]))).rows;
      for (const r of ids) {
        try { n += await processCampaign(r.id); } catch (err) { log.error({ err, campaignId: r.id }, 'blast: kampanye gagal diproses'); }
      }
      return n;
    },
  };
}
export type BlastDispatcher = ReturnType<typeof createBlastDispatcher>;
