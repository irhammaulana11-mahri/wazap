import { config } from '../../config/env.js';
import { createWaVersionResolver, type WaVersionLog, type WaVersionResolver } from './wa-version.js';
import makeWASocket, { Browsers, DisconnectReason, normalizeMessageContent, type GroupMetadata, type proto, type WASocket } from '@whiskeysockets/baileys';
import pino from 'pino';
import { SendError, type AdapterContext, type AdapterFactory, type DisconnectKind, type GroupInfo, type GroupMemberInfo, type IncomingMessage, type IncomingType, type MediaPayload, type ReceiptUpdate, type SendOptions, type SessionAdapter } from './adapter.js';

const statusOf = (err: unknown): number | undefined => (err as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;

export function classifyDisconnect(code: number | undefined): DisconnectKind {
  switch (code) {
    case DisconnectReason.loggedOut:
      return 'logged_out';
    case DisconnectReason.restartRequired:
      return 'restart_required';
    case DisconnectReason.connectionReplaced:
      return 'replaced';
    case DisconnectReason.badSession:
      return 'bad_session';
    default:
      return 'connection_lost';
  }
}

const MAX_TEXT = 16_384;
const digits = (jid: string | undefined) => (jid && jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0]!.split(':')[0]!.replace(/\D/g, '') || undefined : undefined);

/**
 * Ekstrak pesan dari WAMessage (1:1 atau grup, termasuk pesan sendiri). Mengembalikan null untuk: status/broadcast/newsletter,
 * pesan sistem (reaksi, protokol, poll, dll.), dan pesan tanpa id/isi. Murni (tanpa I/O) agar mudah diuji.
 */
export function extractIncoming(m: proto.IWebMessageInfo & { key: proto.IMessageKey & { remoteJidAlt?: string; participantAlt?: string } }): IncomingMessage | null {
  const key = m.key;
  const jid = key?.remoteJid ?? undefined;
  if (!key || !key.id || !jid) return null;
  const group = jid.endsWith('@g.us');
  if (!(group || jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))) return null; // status, broadcast, newsletter
  const fromMe = key.fromMe === true;
  const c = normalizeMessageContent(m.message);
  if (!c) return null;
  let type: IncomingType; let text: string | undefined;
  if (c.conversation !== undefined && c.conversation !== null) { type = 'text'; text = c.conversation; }
  else if (c.extendedTextMessage) { type = 'text'; text = c.extendedTextMessage.text ?? undefined; }
  else if (c.imageMessage) { type = 'image'; text = c.imageMessage.caption ?? undefined; }
  else if (c.videoMessage) { type = 'video'; text = c.videoMessage.caption ?? undefined; }
  else if (c.audioMessage) type = 'audio';
  else if (c.documentMessage) { type = 'document'; text = c.documentMessage.caption ?? undefined; }
  else if (c.stickerMessage) type = 'sticker';
  else if (c.locationMessage || c.liveLocationMessage) type = 'location';
  else if (c.contactMessage || c.contactsArrayMessage) type = 'contact';
  else if (c.reactionMessage || c.protocolMessage || c.senderKeyDistributionMessage || c.pollUpdateMessage || c.editedMessage) return null;
  else type = 'other';
  const ts = Number((m.messageTimestamp as unknown) ?? 0);
  return {
    providerMessageId: key.id, jid, fromMe, group,
    // pushName pada pesan sendiri adalah nama pemilik nomor, bukan lawan bicara; di grup ia nama pengirim, bukan nama chat.
    phone: group ? undefined : digits(jid) ?? digits(key.remoteJidAlt),
    pushName: fromMe || group ? undefined : m.pushName?.slice(0, 100) || undefined,
    senderName: group && !fromMe ? m.pushName?.slice(0, 100) || undefined : undefined,
    senderPhone: group && !fromMe ? digits(key.participantAlt) ?? digits(key.participant ?? undefined) : undefined,
    type, text: text ? text.slice(0, MAX_TEXT) : undefined, timestamp: new Date(ts > 0 ? ts * 1000 : Date.now()),
  };
}

/** Status proto WebMessageInfo: 3 = DELIVERY_ACK, 4 = READ, 5 = PLAYED. Hanya untuk pesan KELUAR (fromMe). */
export function extractReceipt(u: { key: proto.IMessageKey; update: { status?: number | null } }): ReceiptUpdate | null {
  if (!u.key?.fromMe || !u.key.id || typeof u.update?.status !== 'number') return null;
  if (u.update.status === 3) return { providerMessageId: u.key.id, status: 'DELIVERED' };
  if (u.update.status === 4 || u.update.status === 5) return { providerMessageId: u.key.id, status: 'READ' };
  return null;
}

const bare = (jid: string | undefined) => jid?.replace(/:\d+@/, '@'); // buang nomor perangkat

/** Apakah nomor sesi admin grup. Anggota bisa disebut dengan nomor atau LID; undefined bila tidak ditemukan. */
export function selfAdmin(participants: { id?: string; phoneNumber?: string; lid?: string; admin?: string | null }[], me: { id?: string; lid?: string } | undefined): boolean | undefined {
  const mine = [bare(me?.id), bare(me?.lid)].filter(Boolean);
  const p = participants.find((x) => [x.id, x.phoneNumber, x.lid].some((j) => j && mine.includes(bare(j))));
  return p ? !!p.admin : undefined;
}

const MAX_MEMBERS = 3000;

/**
 * Anggota grup selain nomor sesi sendiri. Nomor diambil dari `phoneNumber` atau dari id berbentuk nomor; anggota yang hanya dikenal lewat LID
 * tetap dipertahankan dengan phone kosong. Murni (tanpa I/O) agar mudah diuji.
 */
export function extractMembers(
  participants: { id?: string; phoneNumber?: string; lid?: string; name?: string; notify?: string; admin?: string | null }[],
  me: { id?: string; lid?: string } | undefined,
): GroupMemberInfo[] {
  const myPhone = digits(bare(me?.id)); const myLid = bare(me?.lid);
  const out = new Map<string, GroupMemberInfo>();
  for (const p of participants) {
    const id = bare(p.id);
    if (!id) continue;
    const phone = digits(bare(p.phoneNumber)) ?? digits(id);
    const lidRaw = bare(p.lid) ?? (id.endsWith('@lid') ? id : undefined);
    const lid = lidRaw?.slice(0, 96);
    if (!phone && !lid) continue;
    if ((phone && phone === myPhone) || (lid && lid === myLid)) continue;
    if (out.has(id.slice(0, 96))) continue; // entri pertama dipertahankan
    if (out.size >= MAX_MEMBERS) break;
    out.set(id.slice(0, 96), { jid: id.slice(0, 96), phone: phone && phone.length <= 20 ? phone : undefined, lid, name: (p.name || p.notify)?.trim().slice(0, 100) || undefined, isAdmin: !!p.admin });
  }
  return [...out.values()].filter((m) => m.phone || m.lid);
}

const GROUP_CACHE_MS = 5 * 60_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

class BaileysSession implements SessionAdapter {
  private sock?: WASocket;
  private closed = false;
  private opened = false;
  /** Metadata grup untuk pemeriksaan kirim dan enkripsi Baileys; dibuang saat grup berubah. */
  private readonly groupCache = new Map<string, { meta: GroupMetadata; at: number }>();
  constructor(private readonly ctx: AdapterContext, private readonly versions: WaVersionResolver) {}

  async connect(): Promise<void> {
    const { auth, handlers } = this.ctx;
    const version = await this.versions.get();   // undefined = versi bawaan pustaka; versi lama ditolak WhatsApp (405)
    if (this.closed) return;                      // dimatikan selama menunggu versi
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: auth.state,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      cachedGroupMetadata: async (jid) => this.cachedGroup(jid),
      logger: pino({ level: 'silent' }), // log Baileys dapat memuat material sensitif
    });
    this.sock = sock;

    sock.ev.on('creds.update', () => {
      if (!this.closed) void auth.saveCreds().catch(() => {}); // kegagalan fencing ditangani engine lewat onFenced
    });
    sock.ev.on('groups.update', (ups) => { for (const u of ups) if (u.id) this.groupCache.delete(u.id); });
    sock.ev.on('group-participants.update', (u) => { this.groupCache.delete(u.id); });
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (this.closed || type !== 'notify') return; // 'append' = sinkronisasi riwayat: bukan pesan baru
      for (const m of messages) { const im = extractIncoming(m as any); if (im) handlers.onMessage(im); }
    });
    sock.ev.on('messages.update', (ups) => {
      if (this.closed) return;
      for (const u of ups) {
        const r = extractReceipt(u as any);
        if (r) handlers.onReceipt(r);
      }
    });
    sock.ev.on('connection.update', (u) => {
      if (this.closed) return;
      if (u.qr) handlers.onQr(u.qr);
      if (u.connection === 'open') {
        this.opened = true;
        const jid = sock.user?.id;
        handlers.onOpen({ phoneNumber: jid ? jid.split(':')[0].split('@')[0] : undefined });
      } else if (u.connection === 'close') {
        const code = statusOf(u.lastDisconnect?.error);
        this.closed = true;
        this.opened = false;
        handlers.onClose({ kind: classifyDisconnect(code), code });
      }
    });
  }

  async listGroups(membersFor?: ReadonlySet<string>): Promise<GroupInfo[]> {
    const s = this.sock;
    if (!s || this.closed || !this.opened) throw new Error('not_connected');
    const all = await withTimeout(s.groupFetchAllParticipating(), config.SEND_TIMEOUT_MS);
    return Object.values(all)
      .filter((g) => !g.isCommunity) // induk komunitas bukan ruang obrolan
      .map((g) => {
        this.groupCache.set(g.id, { meta: g, at: Date.now() });
        return { jid: g.id, subject: g.subject || undefined, participantCount: g.participants?.length ?? 0, announceOnly: g.announce === true, isAdmin: selfAdmin(g.participants ?? [], s.user),
          members: membersFor?.has(g.id) ? extractMembers(g.participants ?? [], s.user) : undefined };
      });
  }

  private cachedGroup(jid: string): GroupMetadata | undefined {
    const c = this.groupCache.get(jid);
    return c && Date.now() - c.at < GROUP_CACHE_MS ? c.meta : undefined;
  }

  /** Pengganti cek "nomor terdaftar" untuk grup: masih anggota dan boleh menulis. Dipanggil sebelum apa pun terkirim. */
  private async checkGroup(s: WASocket, jid: string, timeoutMs: number): Promise<void> {
    let meta = this.cachedGroup(jid);
    if (!meta) {
      try {
        meta = await withTimeout(s.groupMetadata(jid), timeoutMs);
      } catch (err) {
        const code = (err as { data?: unknown }).data;
        if (code === 401 || code === 403 || code === 404) throw new SendError('permanent', 'GROUP_NOT_MEMBER');
        throw new SendError('transient', 'GROUP_CHECK_FAILED');
      }
      this.groupCache.set(jid, { meta, at: Date.now() });
    }
    if (meta.announce && selfAdmin(meta.participants ?? [], s.user) === false) throw new SendError('permanent', 'GROUP_ADMIN_ONLY');
  }

  async sendText(to: string, text: string, opts: SendOptions): Promise<{ providerMessageId?: string }> {
    return this.deliver(to, { text }, opts);
  }

  async sendMedia(to: string, m: MediaPayload, opts: SendOptions): Promise<{ providerMessageId?: string }> {
    const content =
      m.kind === 'image' ? { image: m.data, mimetype: m.mimetype, caption: m.caption }
      : m.kind === 'video' ? { video: m.data, mimetype: m.mimetype, caption: m.caption }
      : m.kind === 'audio' ? { audio: m.data, mimetype: m.mimetype, ptt: false }
      : { document: m.data, mimetype: m.mimetype, fileName: m.filename ?? 'file', caption: m.caption };
    return this.deliver(to, content as any, opts);
  }

  private async deliver(to: string, content: any, opts: SendOptions): Promise<{ providerMessageId?: string }> {
    const s = this.sock;
    if (!s || this.closed || !this.opened) throw new SendError('not_connected', 'NOT_CONNECTED');
    const group = to.endsWith('@g.us');
    const jid = group ? to : `${to}@s.whatsapp.net`;
    if (group) await this.checkGroup(s, jid, opts.timeoutMs);
    else if (opts.verifyRecipient) {
      let exists: boolean | undefined;
      try {
        exists = (await withTimeout(s.onWhatsApp(jid), opts.timeoutMs))?.[0]?.exists;
      } catch {
        throw new SendError('transient', 'RECIPIENT_CHECK_FAILED'); // belum ada yang dikirim
      }
      if (!exists) throw new SendError('recipient_invalid', 'RECIPIENT_NOT_ON_WHATSAPP');
    }
    try {
      const res = await withTimeout(s.sendMessage(jid, content), opts.timeoutMs);
      return { providerMessageId: res?.key?.id ?? undefined };
    } catch {
      // Pesan mungkin sudah keluar (timeout/socket putus di tengah kirim): ambigu, bukan gagal pasti.
      throw new SendError('ambiguous', 'SEND_OUTCOME_UNKNOWN');
    }
  }

  private shutdown(): void {
    this.closed = true;
    const s = this.sock;
    this.sock = undefined;
    if (!s) return;
    try {
      s.ev.removeAllListeners('connection.update');
      s.ev.removeAllListeners('creds.update');
      s.ev.removeAllListeners('messages.upsert');
      s.ev.removeAllListeners('messages.update');
      s.ev.removeAllListeners('groups.update');
      s.ev.removeAllListeners('group-participants.update');
      s.end(undefined);
    } catch {
      /* socket sudah tertutup */
    }
  }

  async disconnect(): Promise<void> {
    this.shutdown();
  }

  async logout(): Promise<void> {
    const s = this.sock;
    if (s && !this.closed) {
      try {
        await s.logout();
      } catch {
        /* best effort: socket mungkin sudah putus */
      }
    }
    this.shutdown();
  }
}

export function createBaileysAdapterFactory(o: { log?: WaVersionLog; resolver?: WaVersionResolver } = {}): AdapterFactory {
  const versions = o.resolver ?? createWaVersionResolver({ mode: config.WA_WEB_VERSION, ttlMs: config.WA_WEB_VERSION_TTL_MINUTES * 60_000, log: o.log });
  return { name: 'baileys', version: '7.0.0', create: (ctx) => new BaileysSession(ctx, versions) };
}
export const baileysAdapterFactory: AdapterFactory = createBaileysAdapterFactory();
