import type { GatewayDb } from '../../database/gateway.js';
import { contactsCte } from './contacts-sql.js';
import { AppError } from '../../http/errors.js';
import { config } from '../../config/env.js';
import { groupBlock } from '../groups/group-send.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new AppError('NOT_FOUND', 404, 'Chat tidak ditemukan');

const chatView = (r: any) => ({ id: r.id, session_id: r.session_id, type: r.group_id ? 'group' : 'private', group_id: r.group_id, jid: r.remote_jid, phone: r.contact_phone, name: r.display_name, last_message_at: r.last_message_at, created_at: r.created_at,
  group_reply_blocked: r.group_id ? groupBlock({ enabled: r.enabled, left_at: r.left_at, announce_only: r.announce_only, is_admin: r.is_admin }) : null });
const CHATS = `SELECT ch.*, g.enabled, g.left_at, g.announce_only, g.is_admin FROM wa_chats ch LEFT JOIN wa_groups g ON g.id = ch.group_id`;
const msgView = (r: any) => ({
  id: r.id, direction: r.direction, type: r.message_type, text: r.body, text_purged: r.body_purged_at !== null, status: r.status,
  provider_message_id: r.provider_message_id, job_id: r.queue_id, occurred_at: r.occurred_at, sender_name: r.sender_name, sender_phone: r.sender_phone,
});

/** Layanan baca chat/kontak (jalur tenant, RLS). Penulisan hanya oleh engine. */
export function createChatService(db: GatewayDb, opts: { countCap?: number } = {}) {
  return {
    async listChats(tenantId: string, q: { page: number; pageSize: number; sessionId?: string }) {
      return db.tx({ tenantId }, async (c) => {
        const where = `tenant_id = $1 AND ($2::uuid IS NULL OR session_id = $2)`;
        const args = [tenantId, q.sessionId ?? null];
        const cap = opts.countCap ?? config.LIST_COUNT_CAP;
        const n = (await c.query(`SELECT count(*)::int n FROM (SELECT 1 FROM wa_chats WHERE ${where} LIMIT $3) x`, [...args, cap + 1])).rows[0].n;
        const rows = (await c.query(
          `${CHATS} WHERE ch.tenant_id = $1 AND ($2::uuid IS NULL OR ch.session_id = $2) ORDER BY ch.last_message_at DESC NULLS LAST, ch.id LIMIT $3 OFFSET $4`,
          [...args, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows: rows.map(chatView), total: Math.min(n, cap), capped: n > cap };
      });
    },

    async chatMessages(tenantId: string, chatId: string, q: { page: number; pageSize: number }) {
      if (!UUID_RE.test(chatId)) throw notFound();
      return db.tx({ tenantId }, async (c) => {
        const chat = (await c.query(`${CHATS} WHERE ch.id = $1 AND ch.tenant_id = $2`, [chatId, tenantId])).rows[0];
        if (!chat) throw notFound();
        const total = (await c.query('SELECT count(*)::int n FROM wa_messages WHERE chat_id = $1 AND tenant_id = $2', [chatId, tenantId])).rows[0].n;
        const rows = (await c.query(
          `SELECT * FROM wa_messages WHERE chat_id = $1 AND tenant_id = $2 ORDER BY occurred_at DESC, id LIMIT $3 OFFSET $4`,
          [chatId, tenantId, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { chat: chatView(chat), rows: rows.map(msgView), total };
      });
    },

    /** Kontak = lawan bicara 1:1 digabung anggota grup yang diaktifkan, digabung lintas sesi dan per nomor (ADR-068). */
    async listContacts(tenantId: string, q: { page: number; pageSize: number; source?: 'chat' | 'group' }) {
      // source=chat mencakup chat dan both; source=group mencakup group dan both
      const where = q.source ? `WHERE source IN ($2, 'both')` : '';
      const args: unknown[] = q.source ? [tenantId, q.source] : [tenantId];
      return db.tx({ tenantId }, async (c) => {
        const total = (await c.query(`${contactsCte('$1')} SELECT count(*)::int n FROM ct ${where}`, args)).rows[0].n;
        const rows = (await c.query(
          `${contactsCte('$1')} SELECT phone, lid, name, last_message_at, chats, source FROM ct ${where}
           ORDER BY last_message_at DESC NULLS LAST, k LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
          [...args, q.pageSize, (q.page - 1) * q.pageSize])).rows;
        return { rows, total };
      });
    },
  };
}
export type ChatService = ReturnType<typeof createChatService>;
