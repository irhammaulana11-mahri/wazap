import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createTestDb, dbAvailable } from './helpers.js';
import { FakeAdapterFactory } from './fake-adapter.js';

const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { extractIncoming, extractReceipt, extractMembers } = await import('../src/modules/whatsapp/baileys-adapter.js');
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
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const t = skip ? null : await createTestDb(20);
const db = t?.db as any;
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const noLog = { info() {}, warn() {}, error: (o: any) => console.error('LOG ERROR', o) };
const engines = skip ? (null as any) : createEngineService(db);
const leases = skip ? (null as any) : createLeaseService(db);
const queue = skip ? (null as any) : createMessageQueue(db, leases, { retryBaseMs: 10, retryMaxMs: 40, random: () => 0 });
const cp = skip ? (null as any) : createControlPlane(db, engines, noLog);
const svc = skip ? (null as any) : createSessionService(db, { crypto: cr });
const msgs = skip ? (null as any) : createMessageService(db);
const app = skip ? (null as any) : buildApp({
  identity: createIdentityService(db), sessions: svc, messages: msgs, chats: createChatService(db), groups: createGroupService(db), checkDb: async () => true,
  limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
});
const runtimes: any[] = [];
after(async () => { for (const r of runtimes) await r.crash().catch(() => {}); await app?.close(); await t?.drop(); });

let n = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | false | undefined | null>, what: string, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout: ' + what); await sleep(15); }
}
const bearer = (tok: string) => ({ authorization: `Bearer ${tok}` });
async function newTenant() {
  const label = `g${++n}`;
  const reg = await createIdentityService(db).register({ email: `${label}@x.test`, password: 'correct-horse-battery', tenantName: `T ${label}` });
  return { principal: { type: 'user', tenantId: reg.tenant.id, userId: reg.user.id, role: 'OWNER' } as any, tenantId: reg.tenant.id as string, tok: reg.accessToken as string };
}
const stopAll = () => db.tx({ platform: true }, (c: any) => c.query(`UPDATE engine_nodes SET status = 'STOPPED'`));
async function newEngine() {
  await stopAll(); // engine dari tes lain masih HEALTHY dan bisa mengambil sesi baru
  const adapters = new FakeAdapterFactory();
  const rt = createEngineRuntime({
    db, engines, leases, authStore: createAuthStore({ db, leases, crypto: cr }), qrStore: createQrStore({ db, leases, crypto: cr }), queue, adapters, log: noLog,
    opts: {
      nodeName: `geng-${++n}`, version: 't', capacity: { maxSessions: 50 }, heartbeatSeconds: 1, syncIntervalMs: 10_000,
      reconnect: { baseMs: 5, maxMs: 20, maxAttempts: 3, random: () => 0 },
      send: { intervalMs: 5, pollMs: 20, timeoutMs: 2000, verifyRecipient: false, random: () => 0 },
    },
  });
  await rt.start(); runtimes.push(rt);
  return { rt, adapters };
}
async function connected(tn: any, e: any) {
  const s = await svc.create(tn.principal, { name: `gs${++n}`, autoConnect: true });
  await cp.reconcile(); await e.rt.tick();
  const fake = await waitFor(async () => e.adapters.last(s.id), 'adapter');
  fake.open(`62${800000000 + n}`);
  await waitFor(async () => (await svc.get(tn.tenantId, s.id)).status === 'CONNECTED', 'CONNECTED');
  return { id: s.id as string, fake };
}
const q = (sql: string, args: any[] = []) => db.tx({ platform: true }, async (c: any) => (await c.query(sql, args)).rows);
const outbox = (tenantId: string, type: string) => q('SELECT payload FROM outbox_events WHERE tenant_id = $1 AND event_type = $2 ORDER BY created_at, id', [tenantId, type]);
const get = (tok: string, url: string) => app.inject({ url: `/api/v1${url}`, headers: bearer(tok) });


const GROUP = '120363000000000001@g.us';
const send = (tok: string, method: string, url: string, payload?: object) => app.inject({ method, url: `/api/v1${url}`, headers: bearer(tok), ...(payload ? { payload } : {}) });
const grp = (m: Record<string, unknown> = {}) => ({ jid: GROUP, group: true, phone: undefined, senderName: 'Sari', senderPhone: '6285500001111', ...m });
const count = async (tenantId: string, table: string) => (await q(`SELECT count(*)::int n FROM ${table} WHERE tenant_id = $1`, [tenantId]))[0].n as number;

/** Sesi tersambung dengan satu grup yang sudah tersinkron (belum aktif). */
async function withGroup() {
  const tn = await newTenant(); const e = await newEngine(); const s = await connected(tn, e);
  s.fake.groups = [{ jid: GROUP, subject: 'Tim Lapangan', participantCount: 7, announceOnly: false }];
  assert.equal((await send(tn.tok, 'POST', `/sessions/${s.id}/groups/sync`)).statusCode, 202);
  const group = await waitFor(async () => (await get(tn.tok, `/sessions/${s.id}/groups`)).json().data[0], 'grup tersinkron');
  return { tn, e, s, group };
}
const enable = (tok: string, id: string, enabled = true) => send(tok, 'PATCH', `/groups/${id}`, { enabled });

test('extractIncoming: grup membawa pengirim; pesan sendiri ditandai tanpa nama kontak; status/broadcast tetap diabaikan', () => {
  const g = extractIncoming({ key: { id: 'a', remoteJid: GROUP, participant: '99@lid', participantAlt: '6285500001111@s.whatsapp.net' }, message: { conversation: 'x' }, pushName: 'Sari' } as any)!;
  assert.deepEqual([g.group, g.jid, g.phone, g.pushName, g.senderName, g.senderPhone, g.fromMe], [true, GROUP, undefined, undefined, 'Sari', '6285500001111', false]);
  const mine = extractIncoming({ key: { id: 'b', remoteJid: '6281234567890@s.whatsapp.net', fromMe: true }, message: { conversation: 'x' }, pushName: 'Saya Sendiri' } as any)!;
  assert.deepEqual([mine.fromMe, mine.pushName, mine.phone], [true, undefined, '6281234567890']);
  const mineGroup = extractIncoming({ key: { id: 'c', remoteJid: GROUP, fromMe: true }, message: { conversation: 'x' }, pushName: 'Saya' } as any)!;
  assert.deepEqual([mineGroup.fromMe, mineGroup.senderName, mineGroup.senderPhone], [true, undefined, undefined]);
  assert.equal(extractIncoming({ key: { id: 'd', remoteJid: 'status@broadcast' }, message: { conversation: 'x' } } as any), null);
});

test('sinkron: grup muncul nonaktif; pesan grup nonaktif atau tak dikenal tidak menyimpan apa pun', { skip }, async () => {
  const { tn, s, group } = await withGroup();
  assert.deepEqual([group.name, group.participant_count, group.enabled, group.left], ['Tim Lapangan', 7, false, false]);
  s.fake.incoming(grp({ providerMessageId: 'G1' }));
  s.fake.incoming(grp({ providerMessageId: 'G2', jid: '120363999@g.us' }));
  s.fake.incoming(grp({ providerMessageId: 'G3', fromMe: true }));
  s.fake.incoming({ providerMessageId: 'P1' }); // penanda: antrean runner sudah memproses yang di atas
  await waitFor(async () => (await count(tn.tenantId, 'wa_messages')) === 1, 'penanda');
  assert.equal(await count(tn.tenantId, 'wa_chats'), 1);
});

test('grup aktif: tersimpan dengan pengirim, event terpisah, message.incoming tidak terpicu, bukan kontak', { skip }, async () => {
  const { tn, s, group } = await withGroup();
  assert.equal((await enable(tn.tok, group.id)).statusCode, 200);
  s.fake.incoming(grp({ providerMessageId: 'G1', text: 'laporan selesai' }));
  await waitFor(async () => (await outbox(tn.tenantId, 'message.group_incoming')).length, 'event grup');
  const [ev] = await outbox(tn.tenantId, 'message.group_incoming');
  assert.deepEqual([ev.payload.group_id, ev.payload.group_name, ev.payload.from, ev.payload.from_name, ev.payload.text], [group.id, 'Tim Lapangan', '6285500001111', 'Sari', 'laporan selesai']);
  assert.equal((await outbox(tn.tenantId, 'message.incoming')).length, 0);
  const [chat] = (await get(tn.tok, '/chats')).json().data;
  assert.deepEqual([chat.type, chat.group_id, chat.name, chat.phone], ['group', group.id, 'Tim Lapangan', null]);
  const [msg] = (await get(tn.tok, `/chats/${chat.id}/messages`)).json().data;
  assert.deepEqual([msg.direction, msg.sender_name, msg.sender_phone], ['IN', 'Sari', '6285500001111']);
  assert.equal((await get(tn.tok, '/contacts')).json().data.length, 0);
});

test('mematikan grup menghentikan pesan baru; riwayat tetap; perubahan tercatat di audit', { skip }, async () => {
  const { tn, s, group } = await withGroup();
  await enable(tn.tok, group.id); s.fake.incoming(grp({ providerMessageId: 'G1' }));
  await waitFor(async () => (await count(tn.tenantId, 'wa_messages')) === 1, 'tersimpan');
  assert.equal((await enable(tn.tok, group.id, false)).json().data.enabled, false);
  s.fake.incoming(grp({ providerMessageId: 'G2' })); s.fake.incoming({ providerMessageId: 'P1' });
  await waitFor(async () => (await count(tn.tenantId, 'wa_messages')) === 2, 'penanda');
  assert.equal((await q(`SELECT 1 FROM wa_messages WHERE provider_message_id = 'G2' AND tenant_id = $1`, [tn.tenantId])).length, 0);
  const actions = (await q(`SELECT action FROM audit_logs WHERE tenant_id = $1 AND action LIKE 'group.%' ORDER BY id`, [tn.tenantId])).map((r: any) => r.action);
  assert.deepEqual(actions, ['group.enabled', 'group.disabled']);
});

test('pesan dari ponsel (1:1): tampil sebagai keluar, tanpa webhook, nama kontak tidak tertimpa', { skip }, async () => {
  const tn = await newTenant(); const e = await newEngine(); const s = await connected(tn, e);
  s.fake.incoming({ providerMessageId: 'IN1', pushName: 'Budi' });
  await waitFor(async () => (await count(tn.tenantId, 'wa_messages')) === 1, 'masuk');
  s.fake.incoming({ providerMessageId: 'HP1', fromMe: true, text: 'siap, pak' });
  await waitFor(async () => (await count(tn.tenantId, 'wa_messages')) === 2, 'dari ponsel');
  const [chat] = (await get(tn.tok, '/chats')).json().data;
  assert.deepEqual([chat.type, chat.name], ['private', 'Budi']);
  const mine = (await get(tn.tok, `/chats/${chat.id}/messages`)).json().data.find((m: any) => m.provider_message_id === 'HP1');
  assert.deepEqual([mine.direction, mine.status, mine.job_id, mine.text], ['OUT', 'SENT', null, 'siap, pak']);
  assert.equal((await outbox(tn.tenantId, 'message.incoming')).length, 1);
});

test('gema kiriman WAZAP sendiri tidak tercatat ganda', { skip }, async () => {
  const tn = await newTenant(); const e = await newEngine(); const s = await connected(tn, e);
  await msgs.send(tn.principal, { sessionId: s.id, to: '6281111111111', text: 'dari api', priority: 5 });
  await waitFor(async () => (await count(tn.tenantId, 'wa_messages')) === 1, 'terkirim');
  s.fake.incoming({ providerMessageId: 'PM-1', fromMe: true, text: 'dari api' }); s.fake.incoming({ providerMessageId: 'P1' });
  await waitFor(async () => (await q(`SELECT 1 FROM wa_messages WHERE tenant_id = $1 AND provider_message_id = 'P1'`, [tn.tenantId])).length, 'penanda');
  assert.equal(await count(tn.tenantId, 'wa_messages'), 2);
});

test('izin: VIEWER membaca tetapi tidak mengubah; API key hanya membaca; tenant lain 404', { skip }, async () => {
  const { tn, s, group } = await withGroup(); const other = await newTenant();
  assert.equal((await get(other.tok, `/sessions/${s.id}/groups`)).statusCode, 404);
  assert.equal((await send(other.tok, 'POST', `/sessions/${s.id}/groups/sync`)).statusCode, 404);
  assert.equal((await enable(other.tok, group.id)).statusCode, 404);
  const key = (await send(tn.tok, 'POST', '/api-keys', { name: 'kunci grup', scopes: ['messages:read', 'messages:send', 'sessions:write'] })).json().data.key as string;
  assert.equal((await app.inject({ url: `/api/v1/sessions/${s.id}/groups`, headers: { 'x-api-key': key } })).statusCode, 200);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/v1/groups/${group.id}`, headers: { 'x-api-key': key }, payload: { enabled: true } })).statusCode, 403);
  await db.tx({ tenantId: tn.tenantId }, (c: any) => c.query(`UPDATE tenant_memberships SET role = 'MEMBER' WHERE tenant_id = $1`, [tn.tenantId]));
  assert.equal((await enable(tn.tok, group.id)).statusCode, 403);
  assert.equal((await get(tn.tok, `/sessions/${s.id}/groups`)).statusCode, 200);
});

test('sinkron ulang: nama diperbarui, grup yang ditinggalkan ditandai; kegagalan dilaporkan tanpa memutus sesi', { skip }, async () => {
  const { tn, s, group } = await withGroup(); await enable(tn.tok, group.id);
  const sync = () => send(tn.tok, 'POST', `/sessions/${s.id}/groups/sync`);
  const list = async () => (await get(tn.tok, `/sessions/${s.id}/groups`)).json();
  s.fake.groups = [{ jid: '120363000000000002@g.us', subject: 'Gudang', participantCount: 3, announceOnly: true }];
  await sync();
  const after = await waitFor(async () => { const l = await list(); return l.data.length === 2 && !l.meta.sync_pending && l; }, 'sinkron kedua');
  assert.equal(after.data.find((g: any) => g.id === group.id).left, true);
  s.fake.groupsError = new Error('boom'); await sync();
  const failed = await waitFor(async () => { const l = await list(); return !l.meta.sync_pending && l.meta.sync_error && l; }, 'galat dilaporkan');
  assert.equal(failed.data.length, 2);
  assert.equal((await svc.get(tn.tenantId, s.id)).status, 'CONNECTED');
});

test('sinkron ditolak 409 bila sesi tidak tersambung', { skip }, async () => {
  const tn = await newTenant(); const sess = await svc.create(tn.principal, { name: 'mati', autoConnect: false });
  const r = await send(tn.tok, 'POST', `/sessions/${sess.id}/groups/sync`);
  assert.equal(r.statusCode, 409); assert.equal(r.json().error.code, 'SESSION_NOT_CONNECTED');
});

test('extractMembers: nomor dari phoneNumber atau id; hanya-LID tetap ada tanpa nomor; sesi sendiri dan duplikat dibuang', () => {
  const me = { id: '6281234567890:12@s.whatsapp.net', lid: '111@lid' };
  const m = extractMembers([
    { id: '6285500001111@s.whatsapp.net', name: 'Sari', admin: 'admin' },
    { id: '222@lid', phoneNumber: '6285500002222@s.whatsapp.net', notify: 'Budi' },
    { id: '333@lid', notify: 'Tanpa Nomor' },
    { id: '6281234567890@s.whatsapp.net' }, // nomor sesi sendiri
    { id: '111@lid' },                       // LID sesi sendiri
    { id: '6285500001111@s.whatsapp.net' },  // duplikat
    { id: 'aneh@broadcast' },                // tanpa nomor maupun LID
  ], me);
  assert.deepEqual(m.map((x) => [x.jid, x.phone, x.lid, x.name, x.isAdmin]), [
    ['6285500001111@s.whatsapp.net', '6285500001111', undefined, 'Sari', true],
    ['222@lid', '6285500002222', '222@lid', 'Budi', false],
    ['333@lid', undefined, '333@lid', 'Tanpa Nomor', false],
  ].map((r) => r) as any);
});

test('anggota grup (ADR-068): hanya grup aktif; digabung ke /contacts dengan source; tanpa nomor tetap tampil; nonaktif menghapus', { skip }, async () => {
  const { tn, s, group } = await withGroup();
  s.fake.groups[0]!.members = [
    { jid: '6285500001111@s.whatsapp.net', phone: '6285500001111', name: 'Sari Grup', isAdmin: true },
    { jid: '6285500004444@s.whatsapp.net', phone: '6285500004444', name: 'Candra', isAdmin: false },
    { jid: '333@lid', lid: '333@lid', name: 'Tanpa Nomor', isAdmin: false },
  ];
  // Belum aktif: tidak ada anggota tersimpan, tidak ada kontak.
  assert.equal(await count(tn.tenantId, 'wa_group_members'), 0);
  // Chat 1:1 untuk salah satu anggota => source "both".
  s.fake.incoming({ providerMessageId: 'P1', phone: '6285500001111', pushName: 'Sari Chat' });
  await waitFor(async () => (await get(tn.tok, '/contacts')).json().data.length === 1, 'kontak 1:1');
  assert.equal((await enable(tn.tok, group.id)).statusCode, 200);
  const rows = await waitFor(async () => { const d = (await get(tn.tok, '/contacts')).json().data; return d.length === 3 && d; }, 'anggota masuk kontak');
  const by = (p: string | null) => rows.find((r: any) => r.phone === p);
  assert.deepEqual([by('6285500001111').source, by('6285500001111').name, by('6285500001111').chats], ['both', 'Sari Chat', 1]);
  assert.deepEqual([by('6285500004444').source, by('6285500004444').name, by('6285500004444').chats, by('6285500004444').last_message_at], ['group', 'Candra', 0, null]);
  assert.deepEqual([by(null).source, by(null).lid, by(null).name], ['group', '333@lid', 'Tanpa Nomor']);
  // Filter source: group = group + both; chat = chat + both; nilai asing ditolak.
  const grp = (await get(tn.tok, '/contacts?source=group')).json();
  assert.deepEqual([grp.meta.total, grp.data.length, grp.data.map((r: any) => r.source).sort()], [3, 3, ['both', 'group', 'group']]);
  const cht = (await get(tn.tok, '/contacts?source=chat')).json();
  assert.deepEqual([cht.meta.total, cht.data.map((r: any) => r.phone)], [1, ['6285500001111']]);
  assert.equal((await get(tn.tok, '/contacts?source=lainnya')).statusCode, 400);
  // Anggota yang keluar dari grup hilang pada sinkron berikutnya.
  s.fake.groups[0]!.members = s.fake.groups[0]!.members!.filter((m: any) => m.phone !== '6285500004444');
  assert.equal((await send(tn.tok, 'POST', `/sessions/${s.id}/groups/sync`)).statusCode, 202);
  await waitFor(async () => (await get(tn.tok, '/contacts')).json().data.length === 2, 'anggota keluar hilang');
  // Menonaktifkan grup menghapus anggotanya; kontak 1:1 tetap.
  assert.equal((await enable(tn.tok, group.id, false)).statusCode, 200);
  assert.equal(await count(tn.tenantId, 'wa_group_members'), 0);
  const left = (await get(tn.tok, '/contacts')).json().data;
  assert.deepEqual(left.map((r: any) => [r.phone, r.source]), [['6285500001111', 'chat']]);
});

test('anggota grup: tenant lain tidak melihatnya', { skip }, async () => {
  const { tn, s, group } = await withGroup();
  s.fake.groups[0]!.members = [{ jid: '6285500004444@s.whatsapp.net', phone: '6285500004444', isAdmin: false }];
  await enable(tn.tok, group.id);
  await waitFor(async () => (await get(tn.tok, '/contacts')).json().data.length === 1, 'anggota tersimpan');
  const other = await newTenant();
  assert.equal((await get(other.tok, '/contacts')).json().meta.total, 0);
});
