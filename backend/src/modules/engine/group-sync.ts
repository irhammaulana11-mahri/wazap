import type pg from 'pg';
import type { GroupInfo } from '../whatsapp/adapter.js';

/** Sinkron daftar grup (sisi engine; dipanggil dalam transaksi berfencing). */

/** Waktu permintaan yang belum dikerjakan, sebagai teks agar presisi mikrodetik tidak hilang; undefined bila tidak ada. */
export async function pendingGroupSync(c: pg.PoolClient, sessionId: string): Promise<string | undefined> {
  return (await c.query(
    `SELECT groups_sync_requested_at::text AS at FROM wa_sessions
     WHERE id = $1 AND groups_sync_requested_at IS NOT NULL AND (groups_synced_at IS NULL OR groups_synced_at < groups_sync_requested_at)`, [sessionId])).rows[0]?.at;
}

/** JID grup yang diaktifkan pengguna: hanya anggota grup-grup ini yang diambil (ADR-068). */
export async function enabledGroupJids(c: pg.PoolClient, sessionId: string): Promise<Set<string>> {
  return new Set((await c.query('SELECT group_jid FROM wa_groups WHERE session_id = $1 AND enabled AND left_at IS NULL', [sessionId])).rows.map((r) => r.group_jid as string));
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
    await applyMembers(c, s, groups);
    await c.query('UPDATE wa_chats ch SET display_name = left(g.subject, 100) FROM wa_groups g WHERE ch.group_id = g.id AND g.session_id = $1', [s.sessionId]);
  }
  await c.query('UPDATE wa_sessions SET groups_synced_at = $2::timestamptz, groups_sync_error = $3 WHERE id = $1', [s.sessionId, at, groups ? null : 'GROUP_FETCH_FAILED']);
}

/** Anggota grup aktif: daftar diganti seluruhnya (yang keluar hilang); grup tanpa `members` (tidak aktif atau tidak diminta) dikosongkan. */
async function applyMembers(c: pg.PoolClient, s: { tenantId: string; sessionId: string }, groups: GroupInfo[]): Promise<void> {
  const rows = JSON.stringify(groups.filter((g) => g.members).flatMap((g) => g.members!.map((m) => ({
    g: g.jid.slice(0, 96), jid: m.jid, lid: m.lid ?? null, phone: m.phone ?? null, name: m.name ?? null, admin: m.isAdmin }))));
  await c.query(
    `INSERT INTO wa_group_members (tenant_id, session_id, group_id, member_jid, lid_jid, phone, name, is_admin)
     SELECT $1, $2, g.id, x.jid, x.lid, x.phone, x.name, x.admin
       FROM jsonb_to_recordset($3::jsonb) AS x(g text, jid text, lid text, phone text, name text, admin boolean)
       JOIN wa_groups g ON g.session_id = $2 AND g.group_jid = x.g AND g.enabled AND g.left_at IS NULL
     ON CONFLICT (group_id, member_jid) DO UPDATE SET lid_jid = EXCLUDED.lid_jid, phone = EXCLUDED.phone, name = EXCLUDED.name, is_admin = EXCLUDED.is_admin`,
    [s.tenantId, s.sessionId, rows]);
  // Hapus yang tidak lagi tercantum, dan semua anggota grup yang tidak aktif atau sudah ditinggalkan.
  await c.query(
    `DELETE FROM wa_group_members m USING wa_groups g
      WHERE g.id = m.group_id AND g.session_id = $1
        AND (NOT g.enabled OR g.left_at IS NOT NULL
             OR NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(g text, jid text) WHERE x.g = g.group_jid AND x.jid = m.member_jid))`,
    [s.sessionId, rows]);
}
