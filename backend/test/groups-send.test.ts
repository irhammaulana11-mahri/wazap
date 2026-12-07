// Chat grup tahap 2 (ADR-067): kirim teks ke grup yang diaktifkan.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createTestDb, dbAvailable } from './helpers.js';
import { FakeAdapterFactory } from './fake-adapter.js';

const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createSessionService } = await import('../src/modules/sessions/sessions.service.js');
const { createMessageService } = await import('../src/modules/messaging/messages.service.js');
const { createChatService } = await import('../src/modules/chats/chats.service.js');
const { createGroupService } = await import('../src/modules/groups/groups.service.js');
const { createEngineService } = await import('../src/modules/engine/engine.service.js');
const { createControlPlane } = await import('../src/modules/engine/control-plane.js');
const { createLeaseService } = await import('../src/modules/engine/lease.service.js');
const { createAuthStore } = await import('../src/modules/engine/auth-store.js');
const { createQrStore } = await import('../src/modules/engine/qr-store.js');
const { createMessageQueue } = await import('../src/modules/engine/message-queue.js');
const { createEngineRuntime } = await import('../src/modules/engine/engine-runtime.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { createRetention } = await import('../src/modules/engine/retention.js');
const { SendError } = await import('../src/modules/whatsapp/adapter.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const t = skip ? null : await createTestDb(20);
const db = t?.db as any;
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const noLog = { info() {}, warn() {}, error: (o: any) => console.error('LOG ERROR', o) };
const engines = skip ? (null as any) : createEngineService(db);
const leases = skip ? (null as any) : createLeaseService(db);
const queue = skip ? (null as any) : createMessageQueue(db, leases, { retryBaseMs: 300, retryMaxMs: 300, random: () => 0 });
const cp = skip ? (null as any) : createControlPlane(db, engines, noLog);
const svc = skip ? (null as any) : createSessionService(db, { crypto: cr });
const msgs = skip ? (null as any) : createMessageService(db, { resolve: async () => ['93.184.216.34'] });
const app = skip ? (null as any) : buildApp({
  identity: createIdentityService(db), sessions: svc, messages: msgs, chats: createChatService(db), groups: createGroupService(db), checkDb: async () => true,
  limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
});
const runtimes: any[] = [];
after(async () => { for (const r of runtimes) await r.crash().catch(() => {}); await app?.close(); await t?.drop(); });

let n = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | false | undefined | null> | T | false | undefined | null, what: string, ms = 6000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() > end) throw new Error('timeout: ' + what); await sleep(15); }
}
const q = (sql: string, args: any[] = []) => db.tx({ platform: true }, async (c: any) => (await c.query(sql, args)).rows);
const outbox = (tenantId: string, type: string) => q('SELECT payload FROM outbox_events WHERE tenant_id = $1 AND event_type = $2 ORDER BY created_at, id', [tenantId, type]);

async function setup(groups: { subject: string; announceOnly?: boolean; isAdmin?: boolean }[] = [{ subject: 'Tim' }]) {
  const label = `gk${++n}`;
  const reg = await createIdentityService(db).register({ email: `${label}@x.test`, password: 'correct-horse-battery', tenantName: `T ${label}` });
  const principal = { type: 'user', tenantId: reg.tenant.id, userId: reg.user.id, role: 'OWNER' } as any;
  const headers = { authorization: `Bearer ${reg.accessToken}` };
  const post = (url: string, payload: object, extra: object = {}) => app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { ...headers, ...extra }, payload });
  const get = async (url: string) => (await app.inject({ url: `/api/v1${url}`, headers })).json();
  await db.tx({ platform: true }, (c: any) => c.query(`UPDATE engine_nodes SET status = 'STOPPED'`));
  const adapters = new FakeAdapterFactory();
  const rt = createEngineRuntime({
    db, engines, leases, authStore: createAuthStore({ db, leases, crypto: cr }), qrStore: createQrStore({ db, leases, crypto: cr }), queue, adapters, log: noLog,
    fetchMedia: async () => ({ data: Buffer.from('gambar'), mimetype: 'image/png' }),
    opts: {
      nodeName: `gkeng-${++n}`, version: 't', capacity: { maxSessions: 50 }, heartbeatSeconds: 1, syncIntervalMs: 10_000,
      reconnect: { baseMs: 5, maxMs: 20, maxAttempts: 3, random: () => 0 },
      send: { intervalMs: 5, pollMs: 20, timeoutMs: 2000, verifyRecipient: false, random: () => 0 },
    },
  });
  await rt.start(); runtimes.push(rt);
  const s = await svc.create(principal, { name: `gks${++n}`, autoConnect: true });
  await cp.reconcile(); await rt.tick();
  const fake = await waitFor<any>(() => adapters.last(s.id), 'adapter');
  fake.groups = groups.map((g, i) => ({ jid: `1203630000${n}${i}@g.us`, subject: g.subject, participantCount: 5, announceOnly: g.announceOnly ?? false, isAdmin: g.isAdmin }));
  fake.open(`62${810000000 + n}`);
  await waitFor(async () => (await svc.get(principal.tenantId, s.id)).status === 'CONNECTED', 'CONNECTED');
  assert.equal((await post(`/sessions/${s.id}/groups/sync`, {})).statusCode, 202);
  const list = await waitFor<any[]>(async () => { const r = await get(`/sessions/${s.id}/groups`); return r.data.length === groups.length && r.data; }, 'daftar grup', 8000);
  const byName = (name: string) => list.find((g) => g.name === name);
  const enable = async (name: string, enabled = true) => {
    const r = await app.inject({ method: 'PATCH', url: `/api/v1/groups/${byName(name).id}`, headers, payload: { enabled } });
    assert.equal(r.statusCode, 200, r.body);
  };
  const send = (groupId: string, message = 'halo grup', extra: object = {}, body: object = {}) =>
    post('/messages/send', { session_id: s.id, group_id: groupId, type: 'text', message, ...body }, extra);
  const job = async (id: string) => (await get(`/messages/${id}`)).data;
  const jidOf = (name: string) => fake.groups.find((g: any) => g.subject === name).jid as string;
  return { principal, tenantId: principal.tenantId as string, sessionId: s.id as string, fake, rt, post, get, send, job, byName, enable, jidOf };
}
const status = (s: Awaited<ReturnType<typeof setup>>, id: string, want: string) =>
  waitFor<any>(async () => { const j = await s.job(id); return j.status === want && j; }, `status ${want}`);

test('teks terkirim ke JID grup, tercatat di chat grup, event memuat group_id, tanpa status terkirim/dibaca', { skip }, async () => {
  const s = await setup(); await s.enable('Tim');
  const g = s.byName('Tim');
  const r = await s.send(g.id);
  assert.equal(r.statusCode, 202, r.body);
  const done = await status(s, r.json().data.job_id, 'SENT');
  assert.deepEqual(s.fake.sent, [{ to: s.jidOf('Tim'), text: 'halo grup' }]);
  assert.equal(done.to, null); assert.equal(done.group_id, g.id); assert.equal(done.group_name, 'Tim');
  const chats = (await s.get(`/chats?session_id=${s.sessionId}`)).data;
  assert.equal(chats.length, 1);
  assert.equal(chats[0].type, 'group'); assert.equal(chats[0].name, 'Tim'); assert.equal(chats[0].phone, null); assert.equal(chats[0].group_reply_blocked, null);
  const m = (await s.get(`/chats/${chats[0].id}/messages`)).data;
  assert.equal(m.length, 1); assert.equal(m[0].direction, 'OUT'); assert.equal(m[0].text, 'halo grup');
  const [ev] = await outbox(s.tenantId, 'message.sent');
  assert.equal(ev.payload.group_id, g.id); assert.equal(ev.payload.to, null);
  // Receipt dari satu anggota bukan berarti seluruh grup menerima.
  s.fake.receipt(done.provider_message_id, 'READ');
  await sleep(200);
  assert.equal((await s.job(r.json().data.job_id)).status, 'SENT');
  assert.equal((await s.get('/contacts')).data.length, 0, 'grup bukan kontak');
});

test('validasi: tepat satu tujuan, grup harus aktif dan milik sesi serta workspace ini; massal menolak grup', { skip }, async () => {
  const s = await setup([{ subject: 'Tim' }, { subject: 'Lain' }]);
  const g = s.byName('Tim');
  const off = await s.send(g.id);
  assert.equal(off.statusCode, 409); assert.equal(off.json().error.code, 'GROUP_NOT_ENABLED');
  await s.enable('Tim');
  assert.equal((await s.send(g.id, 'x', {}, { to: '6281234567890' })).statusCode, 400, 'dua tujuan');
  assert.equal((await s.post('/messages/send', { session_id: s.sessionId, type: 'text', message: 'x' })).statusCode, 400, 'tanpa tujuan');
  assert.equal((await s.send(crypto.randomUUID())).json().error.code, 'GROUP_NOT_FOUND');
  const other = await setup();
  await other.enable('Tim');
  assert.equal((await s.send(other.byName('Tim').id)).json().error.code, 'GROUP_NOT_FOUND', 'grup workspace lain');
  assert.equal((await s.post('/messages/bulk', { session_id: s.sessionId, messages: [{ group_id: g.id, message: 'x' }] })).statusCode, 400);
});

test('idempotensi: kunci sama dan grup sama = job sama; grup beda = konflik', { skip }, async () => {
  const s = await setup([{ subject: 'Tim' }, { subject: 'Lain' }]);
  await s.enable('Tim'); await s.enable('Lain');
  const key = { 'idempotency-key': 'grup-1' };
  const a = await s.send(s.byName('Tim').id, 'sama', key);
  const b = await s.send(s.byName('Tim').id, 'sama', key);
  assert.equal(b.json().data.job_id, a.json().data.job_id);
  assert.equal((await s.send(s.byName('Lain').id, 'sama', key)).json().error.code, 'IDEMPOTENCY_CONFLICT');
});

test('hanya-admin: ditolak bila nomor bukan admin; diterima bila admin atau tidak diketahui', { skip }, async () => {
  const s = await setup([
    { subject: 'Bukan', announceOnly: true, isAdmin: false },
    { subject: 'Admin', announceOnly: true, isAdmin: true },
    { subject: 'Tidak tahu', announceOnly: true },
  ]);
  for (const name of ['Bukan', 'Admin', 'Tidak tahu']) await s.enable(name);
  const no = await s.send(s.byName('Bukan').id);
  assert.equal(no.statusCode, 409); assert.equal(no.json().error.code, 'GROUP_ADMIN_ONLY');
  assert.equal(s.byName('Bukan').can_send, false);
  assert.equal((await s.send(s.byName('Admin').id)).statusCode, 202);
  assert.equal((await s.send(s.byName('Tidak tahu').id)).statusCode, 202);
});

test('mematikan grup menggagalkan pesan antre, dan kirim ulang ditolak', { skip }, async () => {
  const s = await setup(); await s.enable('Tim');
  const g = s.byName('Tim');
  const r = await s.send(g.id, 'nanti', {}, { scheduled_at: new Date(Date.now() + 3_600_000).toISOString() });
  await s.enable('Tim', false);
  const j = await status(s, r.json().data.job_id, 'FAILED');
  assert.equal(j.last_error_code, 'GROUP_DISABLED');
  const retry = await s.post(`/messages/${j.id}/retry`, {});
  assert.equal(retry.statusCode, 409); assert.equal(retry.json().error.code, 'GROUP_NOT_ENABLED');
  assert.equal(s.fake.sent.length, 0);
});

test('grup dimatikan saat job sedang diproses: percobaan ulang tidak mengirim', { skip }, async () => {
  const s = await setup(); await s.enable('Tim');
  s.fake.sendScript = [{ delayMs: 150, then: new SendError('transient', 'X') }];
  const r = await s.send(s.byName('Tim').id);
  await status(s, r.json().data.job_id, 'PROCESSING');
  await s.enable('Tim', false);
  const j = await status(s, r.json().data.job_id, 'FAILED');
  assert.equal(j.last_error_code, 'GROUP_DISABLED');
  assert.equal(s.fake.sent.length, 0);
});

test('keluar dari grup menggagalkan pesan antre; chat menandai balasan terkunci', { skip }, async () => {
  const s = await setup(); await s.enable('Tim');
  const g = s.byName('Tim');
  const first = await s.send(g.id);
  await status(s, first.json().data.job_id, 'SENT');
  const later = await s.send(g.id, 'nanti', {}, { scheduled_at: new Date(Date.now() + 3_600_000).toISOString() });
  s.fake.groups = [];
  await s.post(`/sessions/${s.sessionId}/groups/sync`, {});
  const j = await status(s, later.json().data.job_id, 'FAILED');
  assert.equal(j.last_error_code, 'GROUP_LEFT');
  assert.equal((await s.send(g.id)).json().error.code, 'GROUP_LEFT');
  assert.equal((await s.get(`/chats?session_id=${s.sessionId}`)).data[0].group_reply_blocked, 'LEFT');
});

test('retensi memproses job grup (tanpa nomor) tanpa galat', { skip }, async () => {
  const s = await setup(); await s.enable('Tim');
  const r = await s.send(s.byName('Tim').id);
  const id = r.json().data.job_id;
  await status(s, id, 'SENT');
  await q(`UPDATE message_queue SET completed_at = now() - interval '60 days' WHERE id = $1`, [id]);
  await createRetention(db).runOnce();
  const j = await s.job(id);
  assert.equal(j.content_purged, true); assert.equal(j.to, null); assert.equal(j.message, null);
});

test('media ke grup: terkirim dengan caption, tercatat di chat grup, aturan grup dan idempotensi berlaku', { skip }, async () => {
  const s = await setup([{ subject: 'Tim' }, { subject: 'Mati' }]); await s.enable('Tim');
  const media = (groupId: string, extra: object = {}, body: object = {}) =>
    s.post('/messages/send-media', { session_id: s.sessionId, group_id: groupId, type: 'image', url: 'https://example.com/a.png', caption: 'foto', ...body }, extra);
  const key = { 'idempotency-key': 'media-grup' };
  const r = await media(s.byName('Tim').id, key);
  assert.equal(r.statusCode, 202, r.body);
  await status(s, r.json().data.job_id, 'SENT');
  assert.deepEqual(s.fake.media.map((m: any) => [m.to, m.kind, m.caption]), [[s.jidOf('Tim'), 'image', 'foto']]);
  const chat = (await s.get(`/chats?session_id=${s.sessionId}`)).data[0];
  const [m] = (await s.get(`/chats/${chat.id}/messages`)).data;
  assert.equal(m.type, 'image'); assert.equal(m.text, 'foto'); assert.equal(chat.type, 'group');
  assert.equal((await media(s.byName('Tim').id, key)).json().data.job_id, r.json().data.job_id);
  assert.equal((await media(s.byName('Mati').id)).json().error.code, 'GROUP_NOT_ENABLED');
  assert.equal((await media(s.byName('Tim').id, {}, { to: '6281234567890' })).statusCode, 400, 'dua tujuan');
  assert.equal((await s.post('/messages/send-media', { session_id: s.sessionId, type: 'image', url: 'https://example.com/a.png' })).statusCode, 400, 'tanpa tujuan');
});

// ---------- adapter Baileys dengan socket tiruan ----------
const { createBaileysAdapterFactory, selfAdmin } = await import('../src/modules/whatsapp/baileys-adapter.js');
const GJ = '120363000000000001@g.us';
const opts = { timeoutMs: 1000, verifyRecipient: true };
function baileys(meta: () => Promise<any>) {
  const calls: string[] = [];
  const adapter = createBaileysAdapterFactory({ resolver: { get: async () => undefined } as any }).create({ sessionId: 's', auth: {} as any, handlers: {} as any }) as any;
  adapter.opened = true;
  adapter.sock = {
    user: { id: '628111:7@s.whatsapp.net', lid: '999888:7@lid' },
    groupMetadata: async () => { calls.push('metadata'); return meta(); },
    onWhatsApp: async () => { calls.push('onWhatsApp'); return [{ exists: true }]; },
    sendMessage: async (jid: string) => { calls.push(`send ${jid}`); return { key: { id: 'X1' } }; },
  };
  return { adapter, calls };
}

test('admin sendiri dikenali lewat nomor atau LID; tidak dikenali = tidak diketahui', () => {
  const me = { id: '628111:7@s.whatsapp.net', lid: '999888:7@lid' };
  assert.equal(selfAdmin([{ id: '628111@s.whatsapp.net', admin: 'admin' }], me), true);
  assert.equal(selfAdmin([{ id: '999888@lid', admin: null }], me), false);
  assert.equal(selfAdmin([{ id: '111@lid', phoneNumber: '628111@s.whatsapp.net', admin: 'superadmin' }], me), true);
  assert.equal(selfAdmin([{ id: '555@lid' }], me), undefined);
});

test('adapter: grup memakai JID apa adanya, tanpa cek nomor, metadata di-cache', async () => {
  const b = baileys(async () => ({ id: GJ, announce: false, participants: [] }));
  assert.equal((await b.adapter.sendText(GJ, 'a', opts)).providerMessageId, 'X1');
  await b.adapter.sendText(GJ, 'b', opts);
  assert.deepEqual(b.calls, ['metadata', `send ${GJ}`, `send ${GJ}`]);
});

test('adapter: bukan anggota atau hanya-admin = gagal permanen; cek gagal = aman diulang; tidak ada yang terkirim', async () => {
  const fail = async (meta: () => Promise<any>) => {
    const b = baileys(meta);
    const err = await b.adapter.sendText(GJ, 'a', opts).then(() => assert.fail('harus gagal'), (e: any) => e);
    assert.ok(!b.calls.some((c) => c.startsWith('send')), 'tidak mengirim');
    return [err.kind, err.code];
  };
  assert.deepEqual(await fail(async () => { throw Object.assign(new Error('forbidden'), { data: 403 }); }), ['permanent', 'GROUP_NOT_MEMBER']);
  assert.deepEqual(await fail(async () => { throw new Error('timeout'); }), ['transient', 'GROUP_CHECK_FAILED']);
  assert.deepEqual(await fail(async () => ({ id: GJ, announce: true, participants: [{ id: '628111@s.whatsapp.net', admin: null }] })), ['permanent', 'GROUP_ADMIN_ONLY']);
});
