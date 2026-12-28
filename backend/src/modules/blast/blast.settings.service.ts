import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import { auditBlast, ctxOf, validTimezone, type BlastActor } from './blast.common.js';
import { normalizeKeyword } from './blast.util.js';

export interface BlastSettings {
  session_ids: string[]; template_ids: string[]; sender_strategy: 'ROUND_ROBIN' | 'RANDOM';
  delay_min_sec: number; delay_max_sec: number; max_per_session_per_day: number; max_recipients_per_campaign: number;
  quiet_hours_enabled: boolean; send_window_start: string; send_window_end: string; timezone: string;
  optout_keywords?: string[]; optout_hint?: string | null;
  warmup_enabled?: boolean; warmup_start_per_day?: number; warmup_step_per_day?: number;
}
export const DEFAULT_SETTINGS: BlastSettings = {
  session_ids: [], template_ids: [], sender_strategy: 'ROUND_ROBIN', delay_min_sec: 10, delay_max_sec: 60,
  max_per_session_per_day: 100, max_recipients_per_campaign: 200, quiet_hours_enabled: true, send_window_start: '08:00', send_window_end: '20:00', timezone: 'Asia/Jakarta',
  optout_keywords: ['STOP', 'BERHENTI', 'UNSUBSCRIBE'], optout_hint: null,
  warmup_enabled: false, warmup_start_per_day: 20, warmup_step_per_day: 10,
};

const view = (r: any) => ({
  session_ids: r.session_ids, template_ids: r.template_ids, sender_strategy: r.sender_strategy, delay_min_sec: r.delay_min_sec, delay_max_sec: r.delay_max_sec,
  max_per_session_per_day: r.max_per_session_per_day, max_recipients_per_campaign: r.max_recipients_per_campaign, quiet_hours_enabled: r.quiet_hours_enabled,
  send_window_start: r.send_window_start, send_window_end: r.send_window_end, timezone: r.timezone,
  optout_keywords: r.optout_keywords, optout_hint: r.optout_hint ?? null,
  warmup_enabled: r.warmup_enabled, warmup_start_per_day: r.warmup_start_per_day, warmup_step_per_day: r.warmup_step_per_day, updated_at: r.updated_at ?? null,
});

/** Aturan yang tidak dapat dinyatakan skema bentuk saja; dipakai juga oleh pembuatan kampanye. */
export function checkRules(s: Pick<BlastSettings, 'delay_min_sec' | 'delay_max_sec' | 'send_window_start' | 'send_window_end' | 'timezone'>) {
  const bad = (m: string) => new AppError('VALIDATION_ERROR', 400, m);
  if (s.delay_max_sec < s.delay_min_sec) throw bad('delay_max_sec tidak boleh lebih kecil dari delay_min_sec');
  if (s.send_window_start === s.send_window_end) throw bad('send_window_start dan send_window_end tidak boleh sama');
  if (!validTimezone(s.timezone)) throw bad('timezone bukan nama zona waktu IANA yang valid');
}

/** Pastikan semua id milik workspace (sesi tidak dihapus; template ada). Dipakai pengaturan dan kampanye. */
export async function assertOwnSessionsAndTemplates(c: import('pg').PoolClient, tenantId: string, sessionIds: string[], templateIds: string[]) {
  if (sessionIds.length) {
    const n = (await c.query(`SELECT count(*)::int n FROM wa_sessions WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status <> 'DELETED'`, [tenantId, sessionIds])).rows[0].n;
    if (n !== sessionIds.length) throw new AppError('SESSION_NOT_FOUND', 422, 'Ada sesi pengirim yang tidak ditemukan di workspace ini');
  }
  if (templateIds.length) {
    const n = (await c.query('SELECT count(*)::int n FROM blast_templates WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, templateIds])).rows[0].n;
    if (n !== templateIds.length) throw new AppError('TEMPLATE_NOT_FOUND', 422, 'Ada template yang tidak ditemukan di workspace ini');
  }
}

/** Pengaturan blasting tersimpan per workspace. */
export function createSettingsService(db: GatewayDb) {
  return {
    async get(tenantId: string) {
      return db.tx({ tenantId }, async (c) => {
        const r = (await c.query('SELECT * FROM blast_settings WHERE tenant_id = $1', [tenantId])).rows[0];
        return r ? view(r) : { ...DEFAULT_SETTINGS, updated_at: null };
      });
    },

    async put(a: BlastActor, s: BlastSettings) {
      checkRules(s);
      const sessionIds = [...new Set(s.session_ids)], templateIds = [...new Set(s.template_ids)];
      return db.tx(ctxOf(a), async (c) => {
        await assertOwnSessionsAndTemplates(c, a.tenantId, sessionIds, templateIds);
        // kata kunci/catatan berhenti opsional pada PUT: tidak diisi = pertahankan nilai tersimpan (klien lama tidak menghapusnya)
        const cur = (await c.query('SELECT optout_keywords, optout_hint, warmup_enabled, warmup_start_per_day, warmup_step_per_day FROM blast_settings WHERE tenant_id = $1', [a.tenantId])).rows[0];
        const wu = {
          enabled: s.warmup_enabled ?? cur?.warmup_enabled ?? false,
          start: s.warmup_start_per_day ?? cur?.warmup_start_per_day ?? 20,
          step: s.warmup_step_per_day ?? cur?.warmup_step_per_day ?? 10,
        };
        const keywords = s.optout_keywords ? [...new Set(s.optout_keywords.map(normalizeKeyword).filter(Boolean))] : (cur?.optout_keywords ?? DEFAULT_SETTINGS.optout_keywords!);
        if (keywords.length < 1 || keywords.length > 10) throw new AppError('VALIDATION_ERROR', 400, 'optout_keywords harus berisi 1 sampai 10 kata');
        const hint = s.optout_hint === undefined ? (cur?.optout_hint ?? null) : (s.optout_hint?.trim() || null);
        const r = (await c.query(
          `INSERT INTO blast_settings (tenant_id, session_ids, template_ids, sender_strategy, delay_min_sec, delay_max_sec, max_per_session_per_day, max_recipients_per_campaign,
                                       quiet_hours_enabled, send_window_start, send_window_end, timezone, optout_keywords, optout_hint, warmup_enabled, warmup_start_per_day, warmup_step_per_day, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (tenant_id) DO UPDATE SET session_ids = EXCLUDED.session_ids, template_ids = EXCLUDED.template_ids, sender_strategy = EXCLUDED.sender_strategy,
             delay_min_sec = EXCLUDED.delay_min_sec, delay_max_sec = EXCLUDED.delay_max_sec, max_per_session_per_day = EXCLUDED.max_per_session_per_day,
             max_recipients_per_campaign = EXCLUDED.max_recipients_per_campaign, quiet_hours_enabled = EXCLUDED.quiet_hours_enabled,
             send_window_start = EXCLUDED.send_window_start, send_window_end = EXCLUDED.send_window_end, timezone = EXCLUDED.timezone,
             optout_keywords = EXCLUDED.optout_keywords, optout_hint = EXCLUDED.optout_hint,
             warmup_enabled = EXCLUDED.warmup_enabled, warmup_start_per_day = EXCLUDED.warmup_start_per_day, warmup_step_per_day = EXCLUDED.warmup_step_per_day, updated_by = EXCLUDED.updated_by
           RETURNING *`,
          [a.tenantId, sessionIds, templateIds, s.sender_strategy, s.delay_min_sec, s.delay_max_sec, s.max_per_session_per_day, s.max_recipients_per_campaign,
           s.quiet_hours_enabled, s.send_window_start, s.send_window_end, s.timezone, keywords, hint, wu.enabled, wu.start, wu.step, a.userId ?? null])).rows[0];
        await auditBlast(c, a, 'blast.settings_updated', 'blast_settings', a.tenantId, {
          sessions: sessionIds.length, templates: templateIds.length, sender_strategy: s.sender_strategy, delay_sec: [s.delay_min_sec, s.delay_max_sec],
          max_per_session_per_day: s.max_per_session_per_day, max_recipients_per_campaign: s.max_recipients_per_campaign,
          quiet_hours: s.quiet_hours_enabled ? `${s.send_window_start}-${s.send_window_end} ${s.timezone}` : 'off',
        });
        return view(r);
      });
    },
  };
}
export type SettingsService = ReturnType<typeof createSettingsService>;
