import type pg from 'pg';
import type { GroupInfo } from '../whatsapp/adapter.js';

/** Sinkron daftar grup (sisi engine; dipanggil dalam transaksi berfencing). */

/** Waktu permintaan yang belum dikerjakan, sebagai teks agar presisi mikrodetik tidak hilang; undefined bila tidak ada. */
export async function pendingGroupSync(c: pg.PoolClient, sessionId: string): Promise<string | undefined> {
  return (await c.query(
    `SELECT groups_sync_requested_at::text AS at FROM wa_sessions
     WHERE id = $1 AND groups_sync_requested_at IS NOT NULL AND (groups_synced_at IS NULL OR groups_synced_at < groups_sync_requested_at)`, [sessionId])).rows[0]?.at;
}

/** groups = undefined berarti pengambilan gagal: daftar lama dipertahankan dan galat dicatat. */
export async function applyGroupSync(c: pg.PoolClient, s: { tenantId: string; sessionId: string }, at: string, groups: GroupInfo[] | undefined): Promise<void> {
  if (groups) {
    const rows = JSON.stringify(groups.map((g) => ({ jid: g.jid.slice(0, 96), subject: g.subject?.slice(0, 200) ?? null, n: g.participantCount, announce: g.announceOnly, admin: g.isAdmin ?? null })));
    await c.query(
      `INSERT INTO wa_groups (tenant_id, session_id, group_jid, subject, participant_count, announce_only, is_admin)
       SELECT $1, $2, x.jid, x.subject, x.n, x.announce, x.admin FROM jsonb_to_recordset($3::jsonb) AS x(jid text, subject text, n int, announce boolean, admin boolean)
       ON CONFLICT (session_id, group_jid) DO UPDATE SET subject = EXCLUDED.subject, participant_count = EXCLUDED.participant_count,
         announce_only = EXCLUDED.announce_only, is_admin = EXCLUDED.is_admin, left_at = NULL`, [s.tenantId, s.sessionId, rows]);
    await c.query('UPDATE wa_groups SET left_at = now() WHERE session_id = $1 AND left_at IS NULL AND group_jid <> ALL($2::text[])',
      [s.sessionId, groups.map((g) => g.jid.slice(0, 96))]);
    await c.query('UPDATE wa_chats ch SET display_name = left(g.subject, 100) FROM wa_groups g WHERE ch.group_id = g.id AND g.session_id = $1', [s.sessionId]);
  }
  await c.query('UPDATE wa_sessions SET groups_synced_at = $2::timestamptz, groups_sync_error = $3 WHERE id = $1', [s.sessionId, at, groups ? null : 'GROUP_FETCH_FAILED']);
}
