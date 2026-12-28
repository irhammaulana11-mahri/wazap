import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import { mediaLock } from '../media/media-lock.js';
import { composeMessage, spintaxCanBeEmpty, spintaxStats } from './blast.util.js';
import { auditBlast, ctxOf, notFound, UUID_RE, type BlastActor } from './blast.common.js';

export const MAX_BODY = 4096;
export interface TemplateInput { name: string; message_type: 'TEXT' | 'MEDIA'; body?: string | null; media_id?: string | null; is_active?: boolean }
export interface TemplatePatch { name?: string; body?: string | null; media_id?: string | null; is_active?: boolean }

const view = (r: any) => ({ id: r.id, name: r.name, message_type: r.message_type, body: r.body, media_id: r.media_id, is_active: r.is_active, created_at: r.created_at, updated_at: r.updated_at });
const bad = (m: string) => new AppError('VALIDATION_ERROR', 400, m);

/** Aturan isi menurut jenis (cermin CHECK basis data, agar pesan galat jelas): TEXT = body wajib tanpa media; MEDIA = media wajib, body = keterangan. */
function checkShape(t: { message_type: string; body: string | null; media_id: string | null }) {
  if (t.message_type === 'TEXT') {
    if (t.media_id) throw bad('Template TEXT tidak boleh memiliki media_id');
    if (!t.body || !t.body.trim()) throw bad('Template TEXT wajib memiliki body');
  } else if (!t.media_id) throw bad('Template MEDIA wajib memiliki media_id');
}

export const MAX_SPINTAX_GROUPS = 20;
export const MAX_SPINTAX_OPTIONS = 10;
function checkSpintax(body: string | null, type?: 'TEXT' | 'MEDIA') {
  if (!body) return;
  const s = spintaxStats(body);
  if (s.groups > MAX_SPINTAX_GROUPS || s.maxOptions > MAX_SPINTAX_OPTIONS)
    throw new AppError('SPINTAX_TOO_COMPLEX', 422, `Variasi {a|b} terlalu rumit: maksimal ${MAX_SPINTAX_GROUPS} grup dan ${MAX_SPINTAX_OPTIONS} pilihan per grup`);
  if (type === 'TEXT' && s.groups > 0 && spintaxCanBeEmpty(body))
    throw new AppError('SPINTAX_EMPTY', 422, 'Variasi ini bisa menghasilkan pesan kosong; beri teks tetap di luar kurung kurawal');
}

async function assertOwnMedia(c: any, tenantId: string, mediaId: string) {
  if (!UUID_RE.test(mediaId) || !(await c.query('SELECT 1 FROM media_files WHERE id = $1 AND tenant_id = $2', [mediaId, tenantId])).rows[0])
    throw new AppError('MEDIA_NOT_FOUND', 422, 'Media tidak ditemukan di workspace ini');
}

/** Template pesan blasting (teks atau media + keterangan). */
export function createTemplateService(db: GatewayDb) {
  return {
    async list(tenantId: string, q: { page: number; pageSize: number }) {
      return db.tx({ tenantId }, async (c) => {
        const total = (await c.query('SELECT count(*)::int n FROM blast_templates WHERE tenant_id = $1', [tenantId])).rows[0].n as number;
        const rows = (await c.query('SELECT * FROM blast_templates WHERE tenant_id = $1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3', [tenantId, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows: rows.map(view), total };
      });
    },

    /** Tiga contoh hasil render acak (variabel dan spintax) tanpa menyimpan apa pun. */
    preview(i: { body: string; name?: string | null; phone?: string | null }, rnd: (n: number) => number): { samples: string[] } {
      checkSpintax(i.body, 'TEXT');
      const rec = { contact_name: i.name?.trim() || 'Budi', phone: i.phone?.trim() || '6281234567890' };
      return { samples: [0, 1, 2].map(() => composeMessage({ body: i.body }, rec, { rnd })) };
    },

    async create(a: BlastActor, i: TemplateInput) {
      const t = { message_type: i.message_type, body: i.body?.trim() ? i.body : null, media_id: i.media_id ?? null };
      checkShape(t);
      checkSpintax(t.body, t.message_type);
      return db.tx(ctxOf(a), async (c) => {
        if (t.media_id) { await mediaLock(c, a.tenantId); await assertOwnMedia(c, a.tenantId, t.media_id); }
        const r = (await c.query(
          `INSERT INTO blast_templates (tenant_id, name, message_type, body, media_id, is_active, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [a.tenantId, i.name, t.message_type, t.body, t.media_id, i.is_active ?? true, a.userId ?? null])).rows[0];
        await auditBlast(c, a, 'blast.template_created', 'blast_template', r.id, { name: r.name, message_type: r.message_type });
        return view(r);
      });
    },

    async update(a: BlastActor, id: string, p: TemplatePatch) {
      if (!UUID_RE.test(id)) throw notFound('Template');
      return db.tx(ctxOf(a), async (c) => {
        if (p.media_id) await mediaLock(c, a.tenantId);
        const cur = (await c.query('SELECT * FROM blast_templates WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [id, a.tenantId])).rows[0];
        if (!cur) throw notFound('Template');
        const next = {
          name: p.name ?? cur.name,
          body: p.body === undefined ? cur.body : (p.body && p.body.trim() ? p.body : null),
          media_id: p.media_id === undefined ? cur.media_id : p.media_id,
          is_active: p.is_active ?? cur.is_active,
        };
        checkShape({ message_type: cur.message_type, ...next });
        checkSpintax(next.body, cur.message_type);
        if (next.media_id && next.media_id !== cur.media_id) await assertOwnMedia(c, a.tenantId, next.media_id);
        const r = (await c.query('UPDATE blast_templates SET name = $2, body = $3, media_id = $4, is_active = $5 WHERE id = $1 RETURNING *', [id, next.name, next.body, next.media_id, next.is_active])).rows[0];
        await auditBlast(c, a, 'blast.template_updated', 'blast_template', id, { name: r.name, is_active: r.is_active });
        return view(r);
      });
    },

    /** Hapus. 409 TEMPLATE_IN_USE bila dipakai kampanye SCHEDULED/RUNNING/PAUSED; dilepas otomatis dari pengaturan tersimpan. */
    async remove(a: BlastActor, id: string) {
      if (!UUID_RE.test(id)) throw notFound('Template');
      return db.tx(ctxOf(a), async (c) => {
        const cur = (await c.query('SELECT name FROM blast_templates WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [id, a.tenantId])).rows[0];
        if (!cur) throw notFound('Template');
        const used = (await c.query(`SELECT 1 FROM blast_campaigns WHERE tenant_id = $1 AND status IN ('SCHEDULED','RUNNING','PAUSED') AND $2::uuid = ANY(template_ids) LIMIT 1`, [a.tenantId, id])).rows[0];
        if (used) throw new AppError('TEMPLATE_IN_USE', 409, 'Template dipakai kampanye yang terjadwal, sedang berjalan, atau dijeda; batalkan atau tunggu kampanye selesai');
        await c.query('UPDATE blast_settings SET template_ids = array_remove(template_ids, $2::uuid) WHERE tenant_id = $1 AND $2::uuid = ANY(template_ids)', [a.tenantId, id]);
        await c.query('DELETE FROM blast_templates WHERE id = $1 AND tenant_id = $2', [id, a.tenantId]);
        await auditBlast(c, a, 'blast.template_deleted', 'blast_template', id, { name: cur.name });
        return { id, deleted: true as const };
      });
    },
  };
}
export type TemplateService = ReturnType<typeof createTemplateService>;
