import type pg from 'pg';
import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import { contactsCte } from '../chats/contacts-sql.js';
import { REPLY_WINDOW_HOURS, auditBlast, ctxOf, notFound, UUID_RE, type BlastActor } from './blast.common.js';
import { assertOwnSessionsAndTemplates, checkRules, DEFAULT_SETTINGS } from './blast.settings.service.js';
import { csvFilenameSlug, inSendWindow, normalizePhone, parseCsv, parseManual, toCsv } from './blast.util.js';

export interface CampaignInput {
  name: string;
  recipients: {
    all_contacts?: boolean; contacts?: string[]; manual?: string; csv?: string;
    filter?: { source?: 'chat' | 'group'; active_within_days?: number };
    group_ids?: string[];
  };
  template_weights?: Record<string, number>;
  /** Mode CSV: media (opsional) dan teks cadangan langsung di kampanye; tidak bersama template_ids. */
  content?: { media_id?: string | null; body?: string | null };
  session_ids?: string[]; template_ids?: string[]; sender_strategy?: 'ROUND_ROBIN' | 'RANDOM';
  delay_min_sec?: number; delay_max_sec?: number; max_per_session_per_day?: number; max_send_limit?: number;
  quiet_hours_enabled?: boolean; send_window_start?: string; send_window_end?: string; timezone?: string;
  optout_hint?: string | null;
  warmup_enabled?: boolean; warmup_start_per_day?: number; warmup_step_per_day?: number;
}

export interface CampaignPatch {
  name?: string;
  template_weights?: Record<string, number>;
  session_ids?: string[]; template_ids?: string[]; sender_strategy?: 'ROUND_ROBIN' | 'RANDOM';
  delay_min_sec?: number; delay_max_sec?: number; max_per_session_per_day?: number; max_send_limit?: number;
  quiet_hours_enabled?: boolean; send_window_start?: string; send_window_end?: string; timezone?: string;
  optout_hint?: string | null;
  warmup_enabled?: boolean; warmup_start_per_day?: number; warmup_step_per_day?: number;
}

export const campaignView = (r: any, now: Date) => ({
  id: r.id, name: r.name, status: r.status, session_ids: r.session_ids, template_ids: r.template_ids, own_content: r.own_content ?? false, media_id: r.media_id ?? null, fallback_body: r.fallback_body ?? null, template_weights: r.template_weights ?? {}, sender_strategy: r.sender_strategy,
  delay_min_sec: r.delay_min_sec, delay_max_sec: r.delay_max_sec, max_per_session_per_day: r.max_per_session_per_day, max_send_limit: r.max_send_limit,
  quiet_hours_enabled: r.quiet_hours_enabled, send_window_start: r.send_window_start, send_window_end: r.send_window_end, timezone: r.timezone, optout_hint: r.optout_hint ?? null,
  warmup_enabled: r.warmup_enabled, warmup_start_per_day: r.warmup_start_per_day, warmup_step_per_day: r.warmup_step_per_day,
  total_recipients: r.total_recipients, queued_count: r.queued_count, sent_count: r.sent_count, failed_count: r.failed_count, skipped_count: r.skipped_count,
  pause_reason: r.pause_reason, scheduled_at: r.scheduled_at ?? null, in_send_window: inSendWindow(now, r), started_at: r.started_at, completed_at: r.completed_at, created_at: r.created_at, updated_at: r.updated_at,
});
const recipientView = (r: any) => ({ id: r.id, phone: r.phone, name: r.contact_name, status: r.status, assigned_session_id: r.assigned_session_id, assigned_template_id: r.assigned_template_id, error_code: r.error_code, processed_at: r.processed_at });

const MIN_SCHEDULE_AHEAD_MS = 60_000;
const MAX_SCHEDULE_AHEAD_MS = 60 * 24 * 3600_000;

/** Hitung ulang penghitung kampanye dari penerima (sumber kebenaran tunggal; idempoten). */
export async function recountCampaign(c: pg.PoolClient, campaignId: string): Promise<void> {
  await c.query(
    `UPDATE blast_campaigns SET
       queued_count = x.q, sent_count = x.s, failed_count = x.f, skipped_count = x.k
     FROM (SELECT count(*) FILTER (WHERE status = 'QUEUED')::int q, count(*) FILTER (WHERE status = 'SENT')::int s,
                  count(*) FILTER (WHERE status = 'FAILED')::int f, count(*) FILTER (WHERE status = 'SKIPPED')::int k
             FROM blast_recipients WHERE campaign_id = $1) x
     WHERE id = $1`, [campaignId]);
}

/** Kampanye blasting: buat (dengan impor penerima), mulai, jeda, batal, daftar, detail. Pengiriman dilakukan dispatcher. */
export function createCampaignService(db: GatewayDb, o: { now?: () => Date } = {}) {
  const now = o.now ?? (() => new Date());

  async function lockCampaign(c: pg.PoolClient, tenantId: string, id: string) {
    if (!UUID_RE.test(id)) throw notFound('Kampanye');
    const r = (await c.query('SELECT * FROM blast_campaigns WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [id, tenantId])).rows[0];
    if (!r) throw notFound('Kampanye');
    return r;
  }
  const invalidState = (r: any, what: string) => new AppError('INVALID_STATE', 409, `Kampanye berstatus ${r.status}: tidak dapat ${what}`);

  /** Kunci bobot harus template yang dipilih kampanye; hasilnya hanya memuat kunci itu. */
  const checkWeights = (w: Record<string, number> | undefined, ids: string[]) => {
    const out: Record<string, number> = {};
    const known = ids.map((x) => x.toLowerCase());
    for (const [raw, v] of Object.entries(w ?? {})) {
      const k = raw.toLowerCase();
      if (!known.includes(k)) throw new AppError('INVALID_TEMPLATE_WEIGHT', 422, 'Bobot hanya boleh untuk template yang dipilih kampanye');
      out[k] = v;
    }
    return out;
  };

  return {
    async create(a: BlastActor, i: CampaignInput) {
      return db.tx(ctxOf(a), async (c) => {
        const saved = (await c.query('SELECT * FROM blast_settings WHERE tenant_id = $1', [a.tenantId])).rows[0] ?? { ...DEFAULT_SETTINGS, max_recipients_per_campaign: DEFAULT_SETTINGS.max_recipients_per_campaign };
        const cfg = {
          session_ids: [...new Set(i.session_ids ?? saved.session_ids)] as string[], template_ids: [...new Set(i.template_ids ?? saved.template_ids)] as string[],
          sender_strategy: i.sender_strategy ?? saved.sender_strategy, delay_min_sec: i.delay_min_sec ?? saved.delay_min_sec, delay_max_sec: i.delay_max_sec ?? saved.delay_max_sec,
          max_per_session_per_day: i.max_per_session_per_day ?? saved.max_per_session_per_day, max_send_limit: i.max_send_limit ?? saved.max_recipients_per_campaign,
          quiet_hours_enabled: i.quiet_hours_enabled ?? saved.quiet_hours_enabled, send_window_start: i.send_window_start ?? saved.send_window_start,
          send_window_end: i.send_window_end ?? saved.send_window_end, timezone: i.timezone ?? saved.timezone,
        };
        // Mode CSV (own_content): isi pesan dari kampanye sendiri, bukan template; template pengaturan tersimpan tidak ikut.
        const own = i.content !== undefined;
        const ownBody = i.content?.body?.trim() || null;
        const ownMedia = i.content?.media_id ?? null;
        if (own) {
          if ((i.template_ids?.length ?? 0) > 0 || Object.keys(i.template_weights ?? {}).length > 0) throw new AppError('CONTENT_CONFLICT', 422, 'Mode CSV tidak memakai template: kirim content atau template_ids, bukan keduanya');
          cfg.template_ids = [];
        }
        checkRules(cfg);
        if (cfg.session_ids.length === 0) throw new AppError('NO_SENDER_SESSION', 422, 'Pilih minimal satu nomor pengirim (atau simpan di pengaturan blasting)');
        let weights: Record<string, number> = {};
        if (own) {
          await assertOwnSessionsAndTemplates(c, a.tenantId, cfg.session_ids, []);
          if (ownMedia && !(await c.query('SELECT 1 FROM media_files WHERE id = $1 AND tenant_id = $2', [ownMedia, a.tenantId])).rows[0]) throw new AppError('MEDIA_NOT_FOUND', 422, 'Media tidak ditemukan di Pustaka Media');
        } else {
          if (cfg.template_ids.length === 0) throw new AppError('NO_TEMPLATE', 422, 'Pilih minimal satu template (atau simpan di pengaturan blasting)');
          weights = checkWeights(i.template_weights, cfg.template_ids);
          await assertOwnSessionsAndTemplates(c, a.tenantId, cfg.session_ids, cfg.template_ids);
          if (!(await c.query('SELECT 1 FROM blast_templates WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND is_active LIMIT 1', [a.tenantId, cfg.template_ids])).rows[0])
            throw new AppError('NO_TEMPLATE', 422, 'Semua template terpilih nonaktif');
        }

        // ---- kumpulkan penerima (urutan = urutan kirim; yang pertama menang) ----
        const found = new Map<string, string | null>();
        const imp = { accepted: 0, duplicates: 0, invalid: 0, skipped_lid_only: 0, over_limit: 0, opted_out: 0, groups_skipped: 0 };
        const messages = new Map<string, string>(); // teks per penerima dari kolom `pesan` CSV (yang pertama menang)
        const add = (phone: string, name: string | null, message?: string | null) => {
          if (found.has(phone)) { imp.duplicates++; if (!found.get(phone) && name) found.set(phone, name); } else found.set(phone, name);
          if (message && !messages.has(phone)) messages.set(phone, message);
        };
        const r = i.recipients;
        if (r.all_contacts) {
          const args: unknown[] = [a.tenantId]; const where: string[] = [];
          const f = r.filter;
          if (f?.source) { args.push(f.source); where.push(`source IN ($${args.length}, 'both')`); }
          if (f?.active_within_days) {
            // "Aktif" = pernah membalas (pesan masuk 1:1) dalam N hari; kiriman keluar, termasuk blasting, tidak dihitung.
            args.push(f.active_within_days);
            where.push(`EXISTS (SELECT 1 FROM wa_messages wm JOIN wa_chats wc ON wc.tenant_id = wm.tenant_id AND wc.id = wm.chat_id
                                 WHERE wm.tenant_id = $1 AND wc.group_id IS NULL AND wc.contact_phone = ct.phone AND wm.direction = 'IN'
                                   AND wm.occurred_at >= now() - make_interval(days => $${args.length}::int))`);
          }
          const rows = (await c.query(`${contactsCte('$1')} SELECT phone, name FROM ct ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY last_message_at DESC NULLS LAST, k`, args)).rows;
          for (const x of rows) { if (x.phone) add(x.phone, x.name); else imp.skipped_lid_only++; }
        }
        if (r.group_ids?.length) {
          // hanya grup milik workspace yang aktif dan belum ditinggalkan; sisanya dihitung groups_skipped, bukan galat
          const wanted = [...new Set(r.group_ids)];
          const valid = (await c.query('SELECT id FROM wa_groups WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND enabled AND left_at IS NULL', [a.tenantId, wanted])).rows.map((x) => x.id as string);
          imp.groups_skipped = wanted.length - valid.length;
          if (valid.length) {
            const members = (await c.query(
              `SELECT m.phone, m.name FROM wa_group_members m WHERE m.tenant_id = $1 AND m.group_id = ANY($2::uuid[]) ORDER BY m.group_id, m.created_at, m.id`, [a.tenantId, valid])).rows;
            for (const x of members) { if (x.phone) add(x.phone, x.name); else imp.skipped_lid_only++; }
          }
        }
        for (const raw of r.contacts ?? []) { const p = normalizePhone(raw); if (p) add(p, null); else imp.invalid++; }
        if (r.csv) { const m = parseCsv(r.csv); imp.invalid += m.invalid; for (const x of m.items) add(x.phone, x.name, x.message); }
        if (r.manual) { const m = parseManual(r.manual); imp.invalid += m.invalid; for (const x of m.items) add(x.phone, x.name); }
        // nama kontak tersimpan untuk nomor yang belum bernama
        const nameless = [...found].filter(([, n]) => !n).map(([p]) => p);
        if (nameless.length) {
          for (const x of (await c.query(`${contactsCte('$1')} SELECT phone, name FROM ct WHERE phone = ANY($2::text[]) AND name IS NOT NULL`, [a.tenantId, nameless])).rows) found.set(x.phone, x.name);
        }
        // nomor yang sudah berhenti tidak ikut (ADR-070)
        if (found.size) {
          for (const x of (await c.query('SELECT phone FROM blast_optouts WHERE tenant_id = $1 AND phone = ANY($2::text[])', [a.tenantId, [...found.keys()]])).rows) { found.delete(x.phone); imp.opted_out++; }
        }
        let list = [...found];
        if (list.length > cfg.max_send_limit) { imp.over_limit = list.length - cfg.max_send_limit; list = list.slice(0, cfg.max_send_limit); }
        imp.accepted = list.length;
        if (imp.accepted === 0) throw new AppError('NO_RECIPIENTS', 422, 'Tidak ada penerima yang valid', [imp]);
        if (own && !ownMedia && !ownBody) {
          const bare = list.filter(([p]) => !messages.has(p)).length;
          if (bare > 0) throw new AppError('EMPTY_CONTENT', 422, `${bare} penerima tidak punya pesan: isi kolom pesan di CSV, atau beri teks cadangan atau media`, [imp]);
        }

        const optoutHint = i.optout_hint === undefined ? (saved.optout_hint ?? null) : (i.optout_hint?.trim() || null);
        const wu = {
          enabled: i.warmup_enabled ?? saved.warmup_enabled ?? false,
          start: i.warmup_start_per_day ?? saved.warmup_start_per_day ?? 20,
          step: i.warmup_step_per_day ?? saved.warmup_step_per_day ?? 10,
        };
        const camp = (await c.query(
          `INSERT INTO blast_campaigns (tenant_id, name, session_ids, template_ids, sender_strategy, delay_min_sec, delay_max_sec, max_per_session_per_day, max_send_limit,
             quiet_hours_enabled, send_window_start, send_window_end, timezone, total_recipients, created_by, optout_hint, warmup_enabled, warmup_start_per_day, warmup_step_per_day, template_weights,
             own_content, media_id, fallback_body)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22,$23) RETURNING *`,
          [a.tenantId, i.name, cfg.session_ids, cfg.template_ids, cfg.sender_strategy, cfg.delay_min_sec, cfg.delay_max_sec, cfg.max_per_session_per_day, cfg.max_send_limit,
           cfg.quiet_hours_enabled, cfg.send_window_start, cfg.send_window_end, cfg.timezone, imp.accepted, a.userId ?? null, optoutHint, wu.enabled, wu.start, wu.step, JSON.stringify(weights),
           own, own ? ownMedia : null, own ? ownBody : null])).rows[0];
        await c.query(
          `INSERT INTO blast_recipients (tenant_id, campaign_id, phone, contact_name, message_body) SELECT $1, $2, t.p, t.n, t.m FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS t(p, n, m, o) ORDER BY t.o`,
          [a.tenantId, camp.id, list.map(([p]) => p), list.map(([, n]) => (n ? n.slice(0, 120) : null)), list.map(([p]) => messages.get(p) ?? null)]);
        await auditBlast(c, a, 'blast.campaign_created', 'blast_campaign', camp.id, { name: i.name, recipients: imp.accepted, sessions: cfg.session_ids.length, templates: cfg.template_ids.length });
        return { ...campaignView(camp, now()), import: imp };
      });
    },

    async list(tenantId: string, q: { page: number; pageSize: number }) {
      return db.tx({ tenantId }, async (c) => {
        const total = (await c.query('SELECT count(*)::int n FROM blast_campaigns WHERE tenant_id = $1', [tenantId])).rows[0].n as number;
        const rows = (await c.query('SELECT * FROM blast_campaigns WHERE tenant_id = $1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3', [tenantId, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows: rows.map((r) => campaignView(r, now())), total };
      });
    },

    async detail(tenantId: string, id: string, q: { page: number; pageSize: number; status?: string }) {
      if (!UUID_RE.test(id)) throw notFound('Kampanye');
      return db.tx({ tenantId }, async (c) => {
        const camp = (await c.query('SELECT * FROM blast_campaigns WHERE id = $1 AND tenant_id = $2', [id, tenantId])).rows[0];
        if (!camp) throw notFound('Kampanye');
        const args: unknown[] = [id, tenantId]; let where = 'campaign_id = $1 AND tenant_id = $2';
        if (q.status) { args.push(q.status); where += ` AND status = $${args.length}`; }
        const total = (await c.query(`SELECT count(*)::int n FROM blast_recipients WHERE ${where}`, args)).rows[0].n as number;
        const rows = (await c.query(`SELECT * FROM blast_recipients WHERE ${where} ORDER BY seq LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows: rows.map(recipientView), total, campaign: campaignView(camp, now()) };
      });
    },

    /** DRAFT atau PAUSED -> RUNNING. Perlu minimal satu sesi terpilih CONNECTED dan satu template aktif. */
    /** Hasil kampanye sebagai CSV (maks 2000 baris, jadi tanpa streaming). `status` opsional menyaring penerima. */
    async exportCsv(tenantId: string, id: string, status?: string) {
      if (!UUID_RE.test(id)) throw notFound('Kampanye');
      return db.tx({ tenantId }, async (c) => {
        const camp = (await c.query('SELECT id, name FROM blast_campaigns WHERE id = $1 AND tenant_id = $2', [id, tenantId])).rows[0];
        if (!camp) throw notFound('Kampanye');
        const args: unknown[] = [id, tenantId]; let where = 'r.campaign_id = $1 AND r.tenant_id = $2';
        if (status) { args.push(status); where += ` AND r.status = $${args.length}`; }
        const rows = (await c.query(
          `SELECT r.phone, r.contact_name, r.status, r.error_code, s.phone_number AS sender_phone, s.session_name, t.name AS template_name, r.processed_at
             FROM blast_recipients r
             LEFT JOIN wa_sessions s ON s.id = r.assigned_session_id AND s.tenant_id = r.tenant_id
             LEFT JOIN blast_templates t ON t.id = r.assigned_template_id AND t.tenant_id = r.tenant_id
            WHERE ${where} ORDER BY r.seq`, args)).rows;
        const csv = toCsv([
          ['nomor', 'nama', 'status', 'kode_galat', 'nomor_pengirim', 'template', 'diproses_pada'],
          ...rows.map((x) => [x.phone, x.contact_name ?? '', x.status, x.error_code ?? '', x.sender_phone ?? x.session_name ?? '', x.template_name ?? '', x.processed_at ? new Date(x.processed_at).toISOString() : '']),
        ]);
        const day = now().toISOString().slice(0, 10).replace(/-/g, '');
        return { csv, filename: `kampanye-${csvFilenameSlug(camp.name)}-${day}.csv`, rows: rows.length };
      });
    },

    /** Statistik balasan: hanya penerima SENT. Nomor yang berhenti (daftar berhenti sesudah kiriman) dihitung opted_out, bukan replied. */
    async stats(tenantId: string, id: string) {
      if (!UUID_RE.test(id)) throw notFound('Kampanye');
      return db.tx({ tenantId }, async (c) => {
        if (!(await c.query('SELECT 1 FROM blast_campaigns WHERE id = $1 AND tenant_id = $2', [id, tenantId])).rows[0]) throw notFound('Kampanye');
        const rows = (await c.query(
          `WITH x AS (
             SELECT r.assigned_template_id AS tid, r.assigned_session_id AS sid,
                    EXISTS (SELECT 1 FROM blast_optouts o WHERE o.tenant_id = r.tenant_id AND o.phone = r.phone AND o.created_at >= r.processed_at AND o.created_at <= r.processed_at + make_interval(hours => $3::int)) AS opted,
                    EXISTS (SELECT 1 FROM wa_messages m JOIN wa_chats ch ON ch.tenant_id = m.tenant_id AND ch.id = m.chat_id
                             WHERE m.tenant_id = r.tenant_id AND m.direction = 'IN' AND ch.group_id IS NULL AND ch.contact_phone = r.phone
                               AND m.occurred_at > r.processed_at AND m.occurred_at <= r.processed_at + make_interval(hours => $3::int)) AS got
               FROM blast_recipients r
              WHERE r.campaign_id = $1 AND r.tenant_id = $2 AND r.status = 'SENT' AND r.processed_at IS NOT NULL)
           SELECT x.tid, x.sid, t.name AS template_name, s.session_name, s.phone_number,
                  count(*)::int AS sent,
                  count(*) FILTER (WHERE x.opted)::int AS opted_out,
                  count(*) FILTER (WHERE x.got AND NOT x.opted)::int AS replied
             FROM x LEFT JOIN blast_templates t ON t.id = x.tid AND t.tenant_id = $2
                    LEFT JOIN wa_sessions s ON s.id = x.sid AND s.tenant_id = $2
            GROUP BY x.tid, x.sid, t.name, s.session_name, s.phone_number`, [id, tenantId, REPLY_WINDOW_HOURS])).rows;
        const rate = (r: number, s: number) => (s > 0 ? Math.round((r / s) * 1000) / 10 : 0);
        const fold = (key: 'tid' | 'sid', label: (r: any) => Record<string, unknown>) => {
          const m = new Map<string, any>();
          for (const r of rows) {
            const k = (r[key] as string | null) ?? '';
            const e = m.get(k) ?? { ...label(r), sent: 0, replied: 0, opted_out: 0 };
            e.sent += r.sent; e.replied += r.replied; e.opted_out += r.opted_out; m.set(k, e);
          }
          return [...m.values()].map((e) => ({ ...e, reply_rate: rate(e.replied, e.sent) })).sort((a, b) => b.sent - a.sent);
        };
        const sent = rows.reduce((n, r) => n + r.sent, 0), replied = rows.reduce((n, r) => n + r.replied, 0), opted = rows.reduce((n, r) => n + r.opted_out, 0);
        return {
          sent, replied, reply_rate: rate(replied, sent), opted_out: opted, window_hours: REPLY_WINDOW_HOURS,
          by_template: fold('tid', (r) => ({ template_id: r.tid ?? null, template_name: r.template_name ?? null })),
          by_session: fold('sid', (r) => ({ session_id: r.sid ?? null, session_name: r.session_name ?? null, phone_number: r.phone_number ?? null })),
        };
      });
    },

    async start(a: BlastActor, id: string) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (r.status !== 'DRAFT' && r.status !== 'PAUSED' && r.status !== 'SCHEDULED') throw invalidState(r, 'dimulai');
        const live = (await c.query(`SELECT count(*)::int n FROM wa_sessions WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status = 'CONNECTED' AND desired_state = 'CONNECTED'`, [a.tenantId, r.session_ids])).rows[0].n;
        if (!live) throw new AppError('NO_CONNECTED_SESSION', 409, 'Tidak ada nomor pengirim terpilih yang sedang tersambung');
        if (!r.own_content && !(await c.query('SELECT 1 FROM blast_templates WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND is_active LIMIT 1', [a.tenantId, r.template_ids])).rows[0])
          throw new AppError('NO_TEMPLATE', 422, 'Tidak ada template aktif pada kampanye ini');
        const u = (await c.query(`UPDATE blast_campaigns SET status = 'RUNNING', pause_reason = NULL, scheduled_at = NULL, started_at = COALESCE(started_at, now()) WHERE id = $1 RETURNING *`, [id])).rows[0];
        await auditBlast(c, a, 'blast.campaign_started', 'blast_campaign', id, { name: r.name, resumed: r.status === 'PAUSED', from_schedule: r.status === 'SCHEDULED' });
        return campaignView(u, now());
      });
    },

    /** DRAFT/PAUSED -> SCHEDULED: dijalankan dispatcher saat `scheduled_at` tiba (jam operasional tetap berlaku). */
    async schedule(a: BlastActor, id: string, when: Date) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (r.status !== 'DRAFT' && r.status !== 'PAUSED') throw invalidState(r, 'dijadwalkan');
        const ahead = when.getTime() - now().getTime();
        if (!(ahead >= MIN_SCHEDULE_AHEAD_MS)) throw new AppError('SCHEDULE_IN_PAST', 422, 'Waktu jadwal harus paling cepat 1 menit dari sekarang');
        if (ahead > MAX_SCHEDULE_AHEAD_MS) throw new AppError('SCHEDULE_TOO_FAR', 422, 'Waktu jadwal paling jauh 60 hari ke depan');
        if (!r.own_content && !(await c.query('SELECT 1 FROM blast_templates WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND is_active LIMIT 1', [a.tenantId, r.template_ids])).rows[0])
          throw new AppError('NO_TEMPLATE', 422, 'Tidak ada template aktif pada kampanye ini');
        if (!(await c.query(`SELECT 1 FROM wa_sessions WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status <> 'DELETED' LIMIT 1`, [a.tenantId, r.session_ids])).rows[0])
          throw new AppError('NO_SENDER_SESSION', 422, 'Semua nomor pengirim kampanye ini sudah dihapus');
        const u = (await c.query(`UPDATE blast_campaigns SET status = 'SCHEDULED', scheduled_at = $2, pause_reason = NULL WHERE id = $1 RETURNING *`, [id, when])).rows[0];
        await auditBlast(c, a, 'blast.campaign_scheduled', 'blast_campaign', id, { name: r.name, scheduled_at: when.toISOString() });
        return campaignView(u, now());
      });
    },

    /** SCHEDULED -> DRAFT (belum pernah berjalan) atau PAUSED (pernah berjalan; dilanjutkan manual lewat `start`). */
    async unschedule(a: BlastActor, id: string) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (r.status !== 'SCHEDULED') throw invalidState(r, 'dibatalkan jadwalnya');
        const back = r.started_at ? "status = 'PAUSED', pause_reason = 'USER'" : "status = 'DRAFT'";
        const u = (await c.query(`UPDATE blast_campaigns SET ${back}, scheduled_at = NULL WHERE id = $1 RETURNING *`, [id])).rows[0];
        await auditBlast(c, a, 'blast.campaign_unscheduled', 'blast_campaign', id, { name: r.name });
        return campaignView(u, now());
      });
    },

    async pause(a: BlastActor, id: string) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (r.status !== 'RUNNING') throw invalidState(r, 'dijeda');
        const u = (await c.query(`UPDATE blast_campaigns SET status = 'PAUSED', pause_reason = 'USER' WHERE id = $1 RETURNING *`, [id])).rows[0];
        await auditBlast(c, a, 'blast.campaign_paused', 'blast_campaign', id, { name: r.name });
        return campaignView(u, now());
      });
    },

    /**
     * DRAFT/RUNNING/PAUSED -> CANCELLED. Penerima yang belum diproses menjadi SKIPPED. Job antrean yang masih PENDING (belum diklaim engine)
     * ikut dibatalkan atomik (sama seperti `POST /messages/:id/cancel`) dan penerimanya SKIPPED; job yang sudah diklaim/diserahkan tidak bisa
     * ditarik kembali dan mengikuti hasil antrean (ADR-016).
     */
    async cancel(a: BlastActor, id: string) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (!['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'].includes(r.status)) throw invalidState(r, 'dibatalkan');
        await c.query(
          `WITH pulled AS (
             UPDATE message_queue q SET status = 'CANCELLED', last_error_code = 'CANCELLED_BY_CLIENT', completed_at = now()
              WHERE q.tenant_id = $2 AND q.status = 'PENDING' AND q.id IN (SELECT queue_job_id FROM blast_recipients WHERE campaign_id = $1 AND status = 'QUEUED' AND queue_job_id IS NOT NULL)
              RETURNING q.id)
           UPDATE blast_recipients SET status = 'SKIPPED', error_code = 'CAMPAIGN_CANCELLED', processed_at = now()
            WHERE campaign_id = $1 AND (status = 'PENDING' OR queue_job_id IN (SELECT id FROM pulled))`, [id, a.tenantId]);
        await recountCampaign(c, id);
        const u = (await c.query(`UPDATE blast_campaigns SET status = 'CANCELLED', pause_reason = NULL, scheduled_at = NULL, completed_at = now() WHERE id = $1 RETURNING *`, [id])).rows[0];
        await auditBlast(c, a, 'blast.campaign_cancelled', 'blast_campaign', id, { name: r.name, skipped: u.skipped_count });
        return campaignView(u, now());
      });
    },

    /** Ubah pengaturan/nama kampanye saat DRAFT atau PAUSED. */
    async update(a: BlastActor, id: string, p: CampaignPatch) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (r.status !== 'DRAFT' && r.status !== 'PAUSED') throw invalidState(r, 'diubah');
        if (r.own_content && ((p.template_ids?.length ?? 0) > 0 || Object.keys(p.template_weights ?? {}).length > 0)) throw new AppError('CONTENT_CONFLICT', 422, 'Kampanye mode CSV tidak memakai template');
        const cfg = {
          session_ids: [...new Set(p.session_ids ?? r.session_ids)] as string[],
          template_ids: r.own_content ? [] : [...new Set(p.template_ids ?? r.template_ids)] as string[],
          sender_strategy: p.sender_strategy ?? r.sender_strategy,
          delay_min_sec: p.delay_min_sec ?? r.delay_min_sec,
          delay_max_sec: p.delay_max_sec ?? r.delay_max_sec,
          max_per_session_per_day: p.max_per_session_per_day ?? r.max_per_session_per_day,
          max_send_limit: p.max_send_limit ?? r.max_send_limit,
          quiet_hours_enabled: p.quiet_hours_enabled ?? r.quiet_hours_enabled,
          send_window_start: p.send_window_start ?? r.send_window_start,
          send_window_end: p.send_window_end ?? r.send_window_end,
          timezone: p.timezone ?? r.timezone,
        };
        checkRules(cfg);
        if (cfg.session_ids.length === 0) throw new AppError('NO_SENDER_SESSION', 422, 'Pilih minimal satu nomor pengirim');
        if (!r.own_content && cfg.template_ids.length === 0) throw new AppError('NO_TEMPLATE', 422, 'Pilih minimal satu template');
        const weights = p.template_weights !== undefined
          ? checkWeights(p.template_weights, cfg.template_ids)
          : Object.fromEntries(Object.entries((r.template_weights ?? {}) as Record<string, number>).filter(([k]) => cfg.template_ids.includes(k)));
        await assertOwnSessionsAndTemplates(c, a.tenantId, cfg.session_ids, cfg.template_ids);
        if (!r.own_content && !(await c.query('SELECT 1 FROM blast_templates WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND is_active LIMIT 1', [a.tenantId, cfg.template_ids])).rows[0])
          throw new AppError('NO_TEMPLATE', 422, 'Semua template terpilih nonaktif');
        const nextName = p.name ?? r.name;
        const u = (await c.query(
          `UPDATE blast_campaigns SET
             name = $2, session_ids = $3, template_ids = $4, sender_strategy = $5,
             delay_min_sec = $6, delay_max_sec = $7, max_per_session_per_day = $8, max_send_limit = $9,
             quiet_hours_enabled = $10, send_window_start = $11, send_window_end = $12, timezone = $13, optout_hint = $14,
             warmup_enabled = $15, warmup_start_per_day = $16, warmup_step_per_day = $17, template_weights = $18::jsonb
           WHERE id = $1 RETURNING *`,
          [id, nextName, cfg.session_ids, cfg.template_ids, cfg.sender_strategy, cfg.delay_min_sec, cfg.delay_max_sec,
           cfg.max_per_session_per_day, cfg.max_send_limit, cfg.quiet_hours_enabled, cfg.send_window_start, cfg.send_window_end, cfg.timezone,
           p.optout_hint === undefined ? (r.optout_hint ?? null) : (p.optout_hint?.trim() || null),
           p.warmup_enabled ?? r.warmup_enabled, p.warmup_start_per_day ?? r.warmup_start_per_day, p.warmup_step_per_day ?? r.warmup_step_per_day, JSON.stringify(weights)]
        )).rows[0];
        await auditBlast(c, a, 'blast.campaign_updated', 'blast_campaign', id, { name: nextName });
        return campaignView(u, now());
      });
    },

    /**
     * Kirim ulang penerima yang belum terkirim pada kampanye COMPLETED/PAUSED/CANCELLED: FAILED dan SKIPPED kembali PENDING (percobaan + 1);
     * SENT dan QUEUED tidak disentuh, jadi tidak ada pesan ganda. Dikecualikan: nomor yang bukan pengguna WhatsApp (permanen) dan hasil tidak pasti
     * (UNKNOWN/RECONCILIATION_REQUIRED, pesan MUNGKIN sudah terkirim) kecuali `includeUncertain` (konfirmasi risiko duplikat).
     * Kampanye menjadi PAUSED (dilanjutkan manual lewat `start`, supaya jam operasional dan pengirim diperiksa dahulu).
     */
    async retryFailed(a: BlastActor, id: string, o: { includeUncertain?: boolean } = {}) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (!['COMPLETED', 'PAUSED', 'CANCELLED'].includes(r.status)) throw invalidState(r, 'dikirim ulang');
        const uncertain = ['UNKNOWN', 'RECONCILIATION_REQUIRED'];
        const permanent = ['RECIPIENT_NOT_ON_WHATSAPP'];
        const excluded = (await c.query(
          `SELECT count(*) FILTER (WHERE error_code = ANY($2::text[]))::int AS uncertain, count(*) FILTER (WHERE error_code = ANY($3::text[]))::int AS permanent
             FROM blast_recipients WHERE campaign_id = $1 AND status = 'FAILED'`, [id, uncertain, permanent])).rows[0];
        const reset = (await c.query(
          `UPDATE blast_recipients SET status = 'PENDING', error_code = NULL, queue_job_id = NULL, assigned_session_id = NULL, assigned_template_id = NULL,
                  processed_at = NULL, attempt = attempt + 1
            WHERE campaign_id = $1 AND tenant_id = $2
              AND ((status = 'SKIPPED' AND (COALESCE(error_code, '') <> 'OPTED_OUT' OR NOT EXISTS (SELECT 1 FROM blast_optouts o WHERE o.tenant_id = blast_recipients.tenant_id AND o.phone = blast_recipients.phone)))
                   OR (status = 'FAILED' AND COALESCE(error_code, '') <> ALL($3::text[]) AND ($4 OR COALESCE(error_code, '') <> ALL($5::text[]))))`,
          [id, a.tenantId, permanent, o.includeUncertain === true, uncertain])).rowCount ?? 0;
        if (reset === 0) throw new AppError('NOTHING_TO_RETRY', 422, 'Tidak ada penerima yang dapat dikirim ulang', [{ excluded_uncertain: excluded.uncertain, excluded_permanent: excluded.permanent }]);
        await recountCampaign(c, id);
        const u = (await c.query(`UPDATE blast_campaigns SET status = 'PAUSED', pause_reason = 'USER', completed_at = NULL WHERE id = $1 RETURNING *`, [id])).rows[0];
        const retry = { reset, excluded_uncertain: o.includeUncertain ? 0 : excluded.uncertain, excluded_permanent: excluded.permanent };
        await auditBlast(c, a, 'blast.campaign_retried', 'blast_campaign', id, { name: r.name, ...retry, include_uncertain: o.includeUncertain === true });
        return { ...campaignView(u, now()), retry };
      });
    },

    /** Salin kampanye apa pun (sumber tidak berubah) menjadi DRAFT baru: pengaturan sama dan seluruh penerima PENDING. Sesi/template yang sudah dihapus dibuang. */
    async duplicate(a: BlastActor, id: string, o: { name?: string } = {}) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        // urutan asli dipertahankan (rotasi ROUND_ROBIN bergantung padanya); hanya yang masih ada yang dipakai
        const aliveS = new Set((await c.query(`SELECT id FROM wa_sessions WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status <> 'DELETED'`, [a.tenantId, r.session_ids])).rows.map((x) => x.id as string));
        const aliveT = new Set((await c.query('SELECT id FROM blast_templates WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [a.tenantId, r.template_ids])).rows.map((x) => x.id as string));
        const sessionIds = (r.session_ids as string[]).filter((x) => aliveS.has(x));
        const templateIds = (r.template_ids as string[]).filter((x) => aliveT.has(x));
        if (sessionIds.length === 0) throw new AppError('NO_SENDER_SESSION', 422, 'Semua nomor pengirim kampanye ini sudah dihapus; pilih nomor lain lewat kampanye baru');
        if (!r.own_content && templateIds.length === 0) throw new AppError('NO_TEMPLATE', 422, 'Semua template kampanye ini sudah dihapus; pilih template lain lewat kampanye baru');
        const name = (o.name ?? `${r.name} (salinan)`).slice(0, 120);
        const camp = (await c.query(
          `INSERT INTO blast_campaigns (tenant_id, name, session_ids, template_ids, sender_strategy, delay_min_sec, delay_max_sec, max_per_session_per_day, max_send_limit,
             quiet_hours_enabled, send_window_start, send_window_end, timezone, total_recipients, created_by, optout_hint, warmup_enabled, warmup_start_per_day, warmup_step_per_day, template_weights, own_content, media_id, fallback_body)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,0,$14,$15,$16,$17,$18,$19::jsonb,$20,$21,$22) RETURNING *`,
          [a.tenantId, name, sessionIds, templateIds, r.sender_strategy, r.delay_min_sec, r.delay_max_sec, r.max_per_session_per_day, r.max_send_limit,
           r.quiet_hours_enabled, r.send_window_start, r.send_window_end, r.timezone, a.userId ?? null, r.optout_hint ?? null, r.warmup_enabled, r.warmup_start_per_day, r.warmup_step_per_day,
           JSON.stringify(Object.fromEntries(Object.entries((r.template_weights ?? {}) as Record<string, number>).filter(([k]) => templateIds.includes(k)))),
           r.own_content ?? false, r.media_id ?? null, r.fallback_body ?? null])).rows[0];
        await c.query(
          `INSERT INTO blast_recipients (tenant_id, campaign_id, phone, contact_name, message_body)
           SELECT tenant_id, $2, phone, contact_name, message_body FROM blast_recipients WHERE campaign_id = $1 AND tenant_id = $3 ORDER BY seq`, [id, camp.id, a.tenantId]);
        const total = (await c.query('UPDATE blast_campaigns SET total_recipients = (SELECT count(*)::int FROM blast_recipients WHERE campaign_id = $1) WHERE id = $1 RETURNING *', [camp.id])).rows[0];
        await auditBlast(c, a, 'blast.campaign_duplicated', 'blast_campaign', camp.id, { name, source_campaign_id: id, recipients: total.total_recipients });
        return campaignView(total, now());
      });
    },

    /**
     * Hapus kampanye (kecuali RUNNING). Penerima terhapus cascade. Job antrean yang masih PENDING dibatalkan lebih dulu (seperti `cancel`)
     * agar kampanye PAUSED yang punya penerima QUEUED tidak tetap mengirim setelah dihapus; job yang sudah diklaim engine tidak bisa ditarik.
     */
    async remove(a: BlastActor, id: string) {
      return db.tx(ctxOf(a), async (c) => {
        const r = await lockCampaign(c, a.tenantId, id);
        if (r.status === 'RUNNING') throw invalidState(r, 'dihapus (jeda atau batalkan lebih dulu)');
        await c.query(
          `UPDATE message_queue SET status = 'CANCELLED', last_error_code = 'CANCELLED_BY_CLIENT', completed_at = now()
            WHERE tenant_id = $2 AND status = 'PENDING' AND id IN (SELECT queue_job_id FROM blast_recipients WHERE campaign_id = $1 AND status = 'QUEUED' AND queue_job_id IS NOT NULL)`, [id, a.tenantId]);
        await c.query('DELETE FROM blast_campaigns WHERE id = $1 AND tenant_id = $2', [id, a.tenantId]);
        await auditBlast(c, a, 'blast.campaign_deleted', 'blast_campaign', id, { name: r.name });
        return { id, deleted: true as const };
      });
    },
  };
}
export type CampaignService = ReturnType<typeof createCampaignService>;
