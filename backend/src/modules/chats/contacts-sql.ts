/**
 * Kontak = lawan bicara 1:1 yang nomornya diketahui (wa_chats) DIGABUNG dengan anggota grup yang diaktifkan (wa_group_members), per nomor (ADR-068).
 * Anggota tanpa nomor (hanya LID) menjadi baris sendiri dengan phone kosong. Satu sumber untuk GET /contacts dan ekspor contacts.
 * `tenant` adalah penanda parameter ($n) berisi id workspace. Kolom hasil: phone, lid, name, last_message_at, chats, source ('chat'|'group'|'both'), k (kunci urut unik).
 */
export const contactsCte = (tenant: string): string => `
  WITH ch AS (
    SELECT contact_phone AS phone,
           (array_agg(display_name ORDER BY last_message_at DESC NULLS LAST) FILTER (WHERE display_name IS NOT NULL))[1] AS name,
           max(last_message_at) AS last_message_at, count(*)::int AS chats
      FROM wa_chats WHERE tenant_id = ${tenant} AND contact_phone IS NOT NULL GROUP BY contact_phone),
  mb AS (
    SELECT m.phone, CASE WHEN m.phone IS NULL THEN m.lid_jid END AS lid,
           (array_agg(m.name ORDER BY m.updated_at DESC) FILTER (WHERE m.name IS NOT NULL))[1] AS name
      FROM wa_group_members m JOIN wa_groups g ON g.tenant_id = m.tenant_id AND g.id = m.group_id
     WHERE m.tenant_id = ${tenant} AND g.enabled AND g.left_at IS NULL
     GROUP BY m.phone, CASE WHEN m.phone IS NULL THEN m.lid_jid END),
  ct AS (
    SELECT COALESCE(ch.phone, mb.phone) AS phone, mb.lid, COALESCE(ch.name, mb.name) AS name, ch.last_message_at, COALESCE(ch.chats, 0) AS chats,
           CASE WHEN mb.phone IS NULL AND mb.lid IS NULL THEN 'chat' WHEN ch.phone IS NULL THEN 'group' ELSE 'both' END AS source,
           COALESCE(ch.phone, mb.phone, 'lid:' || mb.lid) AS k
      FROM ch FULL JOIN mb ON ch.phone = mb.phone)`;
