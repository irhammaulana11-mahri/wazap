import type pg from 'pg';
import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import { auditBlast, ctxOf, notFound, UUID_RE, type BlastActor } from './blast.common.js';
import { recountCampaign } from './blast.campaigns.service.js';
import { isOptoutKeyword, normalizeKeyword, normalizePhone } from './blast.util.js';

/** Pesan kampanye yang sudah diantre (QUEUED, job masih PENDING) untuk nomor yang baru berhenti dibatalkan dan penerimanya dilewati. */
export async function cancelQueuedForPhone(c: pg.PoolClient, tenantId: string, phone: string): Promise<number> {
  const rows = (await c.query(
    `WITH pulled AS (
       UPDATE message_queue q SET status = 'CANCELLED', last_error_code = 'OPTED_OUT', completed_at = now()
        WHERE q.tenant_id = $1 AND q.status = 'PENDING'
          AND q.id IN (SELECT queue_job_id FROM blast_recipients WHERE tenant_id = $1 AND phone = $2 AND status = 'QUEUED' AND queue_job_id IS NOT NULL)
        RETURNING q.id)
     UPDATE blast_recipients SET status = 'SKIPPED', error_code = 'OPTED_OUT', processed_at = now()
      WHERE tenant_id = $1 AND queue_job_id IN (SELECT id FROM pulled) RETURNING campaign_id`, [tenantId, phone])).rows;
  for (const id of new Set(rows.map((r) => r.campaign_id as string))) await recountCampaign(c, id);
  return rows.length;
}

export const DEFAULT_OPTOUT_KEYWORDS = ['STOP', 'BERHENTI', 'UNSUBSCRIBE'];
/** Pesan lebih panjang dari ini tidak mungkin berupa kata kunci: dilewati tanpa query (jalur pesan masuk tetap murah). */
const MAX_KEYWORD_TEXT = 40;

const view = (r: any) => ({ id: r.id, phone: r.phone, source: r.source, keyword: r.keyword, created_at: r.created_at });

/**
 * Dipanggil engine di transaksi penyimpanan pesan masuk 1:1: bila isi pesan sama persis dengan kata kunci berhenti workspace, nomor masuk daftar.
 * `phone` kosong (chat yang hanya dikenal lewat LID) tidak dapat dipetakan: diabaikan. Mengembalikan true hanya bila baris baru dibuat.
 */
export async function maybeRecordOptout(c: pg.PoolClient, tenantId: string, phone: string | undefined | null, text: string | undefined | null): Promise<boolean> {
  if (!phone || !text || text.length > MAX_KEYWORD_TEXT) return false;
  const row = (await c.query('SELECT optout_keywords FROM blast_settings WHERE tenant_id = $1', [tenantId])).rows[0];
  const keywords: string[] = row?.optout_keywords ?? DEFAULT_OPTOUT_KEYWORDS;
  if (!isOptoutKeyword(text, keywords)) return false;
  const r = await c.query(
    `INSERT INTO blast_optouts (tenant_id, phone, source, keyword) VALUES ($1,$2,'KEYWORD',$3) ON CONFLICT (tenant_id, phone) DO NOTHING`,
    [tenantId, phone.slice(0, 24), normalizeKeyword(text).slice(0, 32)]);
  const created = (r.rowCount ?? 0) > 0;
  if (created) await cancelQueuedForPhone(c, tenantId, phone.slice(0, 24));
  return created;
}

/** Daftar berhenti per workspace: baca, tambah manual, hapus. */
export function createOptoutService(db: GatewayDb) {
  return {
    async list(tenantId: string, q: { page: number; pageSize: number }) {
      return db.tx({ tenantId }, async (c) => {
        const total = (await c.query('SELECT count(*)::int n FROM blast_optouts WHERE tenant_id = $1', [tenantId])).rows[0].n as number;
        const rows = (await c.query('SELECT * FROM blast_optouts WHERE tenant_id = $1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3', [tenantId, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows: rows.map(view), total };
      });
    },

    /** Tambah manual. Nomor yang sudah ada mengembalikan baris yang ada (`created: false`). */
    async add(a: BlastActor, rawPhone: string) {
      const phone = normalizePhone(rawPhone);
      if (!phone) throw new AppError('INVALID_PHONE', 400, 'Nomor telepon tidak valid');
      return db.tx(ctxOf(a), async (c) => {
        const ins = (await c.query(
          `INSERT INTO blast_optouts (tenant_id, phone, source, created_by) VALUES ($1,$2,'MANUAL',$3) ON CONFLICT (tenant_id, phone) DO NOTHING RETURNING *`,
          [a.tenantId, phone, a.userId ?? null])).rows[0];
        if (ins) { await cancelQueuedForPhone(c, a.tenantId, phone); await auditBlast(c, a, 'blast.optout_added', 'blast_optout', ins.id, { phone_tail: phone.slice(-4), source: 'MANUAL' }); return { created: true, optout: view(ins) }; }
        return { created: false, optout: view((await c.query('SELECT * FROM blast_optouts WHERE tenant_id = $1 AND phone = $2', [a.tenantId, phone])).rows[0]) };
      });
    },

    async remove(a: BlastActor, id: string) {
      if (!UUID_RE.test(id)) throw notFound('Nomor berhenti');
      return db.tx(ctxOf(a), async (c) => {
        const r = (await c.query('DELETE FROM blast_optouts WHERE id = $1 AND tenant_id = $2 RETURNING phone', [id, a.tenantId])).rows[0];
        if (!r) throw notFound('Nomor berhenti');
        await auditBlast(c, a, 'blast.optout_removed', 'blast_optout', id, { phone_tail: String(r.phone).slice(-4) });
        return { id, deleted: true as const };
      });
    },
  };
}
export type OptoutService = ReturnType<typeof createOptoutService>;
