import type { GatewayDb } from '../../database/gateway.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.js';
import { readMembership } from '../team/team-lock.js';
import { groupBlock } from './group-send.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = (what: string) => new AppError('NOT_FOUND', 404, `${what} tidak ditemukan`);
const view = (r: any) => ({
  id: r.id, session_id: r.session_id, name: r.subject, participant_count: r.participant_count, announce_only: r.announce_only,
  enabled: r.enabled, left: r.left_at !== null, can_send: groupBlock(r) === null, updated_at: r.updated_at,
});
const SESSION = `SELECT status, groups_sync_requested_at, groups_synced_at, groups_sync_error,
    (groups_sync_requested_at IS NOT NULL AND (groups_synced_at IS NULL OR groups_synced_at < groups_sync_requested_at)) AS pending
  FROM wa_sessions WHERE id = $1 AND tenant_id = $2 AND status <> 'DELETED'`;

export interface GroupActor { tenantId: string; userId: string; ip?: string; requestId?: string }

/** Daftar grup per sesi dan saklar aktif (jalur tenant, RLS). Isi daftar ditulis engine saat sinkron. */
export function createGroupService(db: GatewayDb) {
  return {
    async requestSync(tenantId: string, sessionId: string): Promise<{ sync_pending: true }> {
      if (!UUID_RE.test(sessionId)) throw notFound('Sesi');
      return db.tx({ tenantId }, async (c) => {
        const s = (await c.query(SESSION, [sessionId, tenantId])).rows[0];
        if (!s) throw notFound('Sesi');
        if (s.status !== 'CONNECTED') throw new AppError('SESSION_NOT_CONNECTED', 409, 'Sesi harus tersambung untuk mengambil daftar grup');
        await c.query('UPDATE wa_sessions SET groups_sync_requested_at = clock_timestamp() WHERE id = $1', [sessionId]);
        return { sync_pending: true as const };
      });
    },

    async list(tenantId: string, sessionId: string, q: { page: number; pageSize: number }) {
      if (!UUID_RE.test(sessionId)) throw notFound('Sesi');
      return db.tx({ tenantId }, async (c) => {
        const s = (await c.query(SESSION, [sessionId, tenantId])).rows[0];
        if (!s) throw notFound('Sesi');
        const total = (await c.query('SELECT count(*)::int n FROM wa_groups WHERE session_id = $1 AND tenant_id = $2', [sessionId, tenantId])).rows[0].n as number;
        // Aktif dahulu, lalu yang masih diikuti, urut nama.
        const rows = (await c.query(
          `SELECT * FROM wa_groups WHERE session_id = $1 AND tenant_id = $2
           ORDER BY enabled DESC, (left_at IS NOT NULL), lower(subject) NULLS LAST, id LIMIT $3 OFFSET $4`,
          [sessionId, tenantId, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows: rows.map(view), total, sync: { sync_pending: s.pending as boolean, synced_at: s.groups_synced_at, sync_error: s.groups_sync_error as string | null } };
      });
    },

    async setEnabled(a: GroupActor, groupId: string, enabled: boolean) {
      if (!UUID_RE.test(groupId)) throw notFound('Grup');
      return db.tx({ tenantId: a.tenantId, userId: a.userId }, async (c) => {
        const g = (await c.query('SELECT * FROM wa_groups WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [groupId, a.tenantId])).rows[0];
        if (!g) throw notFound('Grup');
        if (g.enabled === enabled) return view(g);
        const updated = (await c.query('UPDATE wa_groups SET enabled = $2 WHERE id = $1 RETURNING *', [groupId, enabled])).rows[0];
        // Anggota hanya diambil untuk grup aktif (ADR-068): nonaktif = hapus; aktif = minta engine menyinkronkan agar anggota terambil.
        if (!enabled) await c.query('DELETE FROM wa_group_members WHERE group_id = $1', [groupId]);
        else await c.query(`UPDATE wa_sessions SET groups_sync_requested_at = clock_timestamp() WHERE id = $1 AND status = 'CONNECTED'`, [g.session_id]);
        const m = await readMembership(c, a.tenantId, a.userId);
        await recordAudit(c, {
          tenantId: a.tenantId, actor: { userId: a.userId, email: m?.email ?? null, role: m?.role }, action: enabled ? 'group.enabled' : 'group.disabled',
          targetType: 'group', targetId: groupId, details: { name: g.subject, session_id: g.session_id }, ip: a.ip, requestId: a.requestId,
        });
        return view(updated);
      });
    },
  };
}
export type GroupService = ReturnType<typeof createGroupService>;
