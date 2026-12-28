import type { IncomingMessage } from '../whatsapp/adapter.js';
import type { Lease, LeaseService } from './lease.service.js';
import { notifyEvents } from '../realtime/event-channel.js';
import { maybeRecordOptout } from '../blast/blast.optouts.service.js';

// eslint-disable-next-line no-control-regex
const clean = (s: string | undefined, n: number) => (s ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) || null : null);

/**
 * Penyimpanan pesan dari WhatsApp (sisi engine): masuk, dan yang diketik di ponsel (fromMe => keluar, tanpa job).
 * Idempoten: WhatsApp dapat mengirim ulang pesan yang sama saat reconnect, unik per (sesi, arah, provider id).
 * Ditulis dengan fencing; event message.incoming / message.group_incoming dibuat TRIGGER di transaksi yang sama.
 * Pesan grup hanya disimpan bila grupnya diaktifkan pemilik workspace.
 */
export function createInbox(leases: LeaseService) {
  return {
    /** true bila pesan baru tersimpan, false bila duplikat atau diabaikan. */
    record(lease: Lease, tenantId: string, m: IncomingMessage): Promise<boolean> {
      return leases.withFence(lease, async (c) => {
        const jid = m.jid.slice(0, 96);
        const providerId = m.providerMessageId.slice(0, 128);
        let chatId: string;
        if (m.group) {
          const g = (await c.query('SELECT id, subject FROM wa_groups WHERE session_id = $1 AND group_jid = $2 AND enabled FOR SHARE', [lease.sessionId, jid])).rows[0];
          if (!g) return false;
          chatId = (await c.query(
            `INSERT INTO wa_chats (tenant_id, session_id, remote_jid, group_id, display_name, last_message_at) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (session_id, remote_jid) DO UPDATE SET group_id = EXCLUDED.group_id, display_name = EXCLUDED.display_name,
               last_message_at = GREATEST(wa_chats.last_message_at, EXCLUDED.last_message_at)
             RETURNING id`, [tenantId, lease.sessionId, jid, g.id, clean(g.subject, 100), m.timestamp])).rows[0].id;
        } else {
          // Satu aturan identitas chat untuk jalur masuk dan keluar: SQL resolve_chat (JID nomor vs LID => chat yang sama; 0018).
          chatId = (await c.query('SELECT resolve_chat($1,$2,$3,$4,$5,$6) AS id',
            [tenantId, lease.sessionId, jid, m.phone ?? null, m.fromMe ? null : clean(m.pushName, 100), m.timestamp])).rows[0].id;
        }
        // Gema kiriman WAZAP sendiri sudah dicerminkan dari antrean: jangan dicatat lagi.
        if (m.fromMe && (await c.query('SELECT 1 FROM message_queue WHERE session_id = $1 AND provider_message_id = $2 LIMIT 1', [lease.sessionId, providerId])).rowCount) return false;
        const ins = await c.query(
          `INSERT INTO wa_messages (tenant_id, session_id, chat_id, direction, provider_message_id, message_type, body, status, occurred_at, sender_name, sender_phone)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (session_id, direction, provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING
           RETURNING id`,
          [tenantId, lease.sessionId, chatId, m.fromMe ? 'OUT' : 'IN', providerId, m.type, m.text ?? null, m.fromMe ? 'SENT' : 'RECEIVED', m.timestamp,
            clean(m.senderName, 100), m.senderPhone?.slice(0, 20) ?? null]
        );
        if (ins.rowCount !== 1) return false;
        // Daftar berhenti blasting (ADR-070): pesan 1:1 masuk berisi kata kunci persis.
        if (!m.fromMe && !m.group) {
          // Chat LID yang nomornya sudah dikenal (resolve_chat menggabungkannya) tetap dapat berhenti walau pesan ini tanpa nomor.
          const phone = m.phone ?? (m.text && m.text.length <= 40 ? await phoneOfChat(c, chatId) : null);
          if (phone) await maybeRecordOptout(c, tenantId, phone, m.text);
        }
        // Hanya realtime (dashboard), TANPA outbox: pesan dari ponsel tidak memicu webhook.
        if (m.fromMe) {
          await notifyEvents(c, [{ tenantId, id: ins.rows[0].id, event: 'message.phone_sent', occurredAt: m.timestamp.toISOString(),
            data: { message_id: ins.rows[0].id, session_id: lease.sessionId, chat_id: chatId, type: m.type } }]);
        }
        return true;
      });
    },
  };
}
export type Inbox = ReturnType<typeof createInbox>;

/** Nomor yang tersimpan pada chat 1:1 (null bila belum dikenal). */
export async function phoneOfChat(c: { query: (sql: string, args: unknown[]) => Promise<{ rows: any[] }> }, chatId: string): Promise<string | null> {
  return (await c.query('SELECT contact_phone FROM wa_chats WHERE id = $1', [chatId])).rows[0]?.contact_phone ?? null;
}
