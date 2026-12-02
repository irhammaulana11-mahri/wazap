import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb, dbAvailable } from './helpers.js';
import { FakeAdapterFactory } from './fake-adapter.js';

const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createSessionService } = await import('../src/modules/sessions/sessions.service.js');
const { createMessageService } = await import('../src/modules/messaging/messages.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { createStoredMediaReader } = await import('../src/modules/engine/media-reader.js');
const { createEngineService } = await import('../src/modules/engine/engine.service.js');
const { createControlPlane } = await import('../src/modules/engine/control-plane.js');
const { createLeaseService } = await import('../src/modules/engine/lease.service.js');
const { createAuthStore } = await import('../src/modules/engine/auth-store.js');
const { createQrStore } = await import('../src/modules/engine/qr-store.js');
const { createMessageQueue } = await import('../src/modules/engine/message-queue.js');
const { createEngineRuntime } = await import('../src/modules/engine/engine-runtime.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const t = skip ? null : await createTestDb(25); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediasend-')); const storage = createMediaStorage(dir);
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const noLog = { info() {}, warn() {}, error: (o: any) => console.error('LOG ERROR', o) };
const engines = skip ? (null as any) : createEngineService(db), leases = skip ? (null as any) : createLeaseService(db);
const queue = skip ? (null as any) : createMessageQueue(db, leases, { retryBaseMs: 10, retryMaxMs: 40, random: () => 0 });
const cp = skip ? (null as any) : createControlPlane(db, engines, noLog), svc = skip ? (null as any) : createSessionService(db, { crypto: cr });
const msgs = skip ? (null as any) : createMessageService(db);
const app = skip ? (null as any) : buildApp({ identity: createIdentityService(db), sessions: svc, messages: msgs, media: createMediaService(db, { storage }), checkDb: async () => true, apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 },
  limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })() } as any);
const runtimes: any[] = [];
after(async () => { for (const r of runtimes) await r.crash().catch(() => {}); await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0; const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | false | undefined | null>, what: string, ms = 6000): Promise<T> { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout: ' + what); await sleep(15); } }
const bearer = (tok: string) => ({ authorization: `Bearer ${tok}` });
const q = (sql: string, args: any[] = []) => db.tx({ platform: true }, async (c: any) => (await c.query(sql, args)).rows);
async function newTenant() { const r = await createIdentityService(db).register({ email: `ms${++n}@x.test`, password: 'correct-horse-battery', tenantName: `T${n}` }); return { principal: { type: 'user', tenantId: r.tenant.id, userId: r.user.id, role: 'OWNER' } as any, tenantId: r.tenant.id as string, tok: r.accessToken as string }; }
async function newEngine() {
  await db.tx({ platform: true }, (c: any) => c.query(`UPDATE engine_nodes SET status = 'STOPPED'`));
  const adapters = new FakeAdapterFactory();
  const rt = createEngineRuntime({ db, engines, leases, authStore: createAuthStore({ db, leases, crypto: cr }), qrStore: createQrStore({ db, leases, crypto: cr }), queue, adapters, log: noLog, readMedia: createStoredMediaReader(db, storage),
    opts: { nodeName: `msend-${++n}`, version: 't', capacity: { maxSessions: 50 }, heartbeatSeconds: 1, syncIntervalMs: 10_000, reconnect: { baseMs: 5, maxMs: 20, maxAttempts: 3, random: () => 0 }, send: { intervalMs: 5, pollMs: 20, timeoutMs: 2000, verifyRecipient: false, random: () => 0 } } });
  await rt.start(); runtimes.push(rt); return { rt, adapters };
}
async function connected(tn: any, e: any) {
  const s = await svc.create(tn.principal, { name: `mss${++n}`, autoConnect: true }); await cp.reconcile(); await e.rt.tick();
  const fake = await waitFor(async () => e.adapters.last(s.id), 'adapter'); fake.open(`62${800000000 + n}`);
  await waitFor(async () => (await svc.get(tn.tenantId, s.id)).status === 'CONNECTED', 'CONNECTED'); return { id: s.id as string, fake };
}
const pad = (head: Buffer | string, n = 200) => Buffer.concat([Buffer.isBuffer(head) ? head : Buffer.from(head, 'latin1'), Buffer.alloc(n, 0x41)]);
const PNG = pad(Buffer.from('89504e470d0a1a0a', 'hex')), PDF = pad('%PDF-1.4\n');
const upload = async (tok: string, name: string, data: Buffer) => (await app.inject({ method: 'POST', url: `/api/v1/media?filename=${encodeURIComponent(name)}`, headers: { ...bearer(tok), 'content-type': 'application/octet-stream' }, payload: data })).json().data;
const post = (tok: string, url: string, payload: any, headers: any = {}) => app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { ...bearer(tok), ...headers }, payload });
const del = (tok: string, id: string) => app.inject({ method: 'DELETE', url: `/api/v1/media/${id}`, headers: bearer(tok) });
const job = async (id: string) => (await q('SELECT status, attempts, last_error_code FROM message_queue WHERE id = $1', [id]))[0];
const sendMedia = (tn: any, sid: string, extra: any, headers: any = {}) => post(tn.tok, '/messages/send-media', { session_id: sid, to: '6281234567890', type: 'image', ...extra }, headers);

test('kirim lewat media_id: engine membaca dari penyimpanan dan mengirim isi, caption, dan jenis yang benar; riwayat memuat media_id', { skip }, async () => {
  const tn = await newTenant(), e = await newEngine(), s = await connected(tn, e); const m = await upload(tn.tok, 'logo.png', PNG);
  const r = await sendMedia(tn, s.id, { media_id: m.id, caption: 'Promo hari ini' }); assert.equal(r.statusCode, 202, r.body);
  const jobId = r.json().data.job_id; await waitFor(async () => (await job(jobId)).status === 'SENT' || false, 'SENT');
  assert.equal(s.fake.media.length, 1); assert.deepEqual([s.fake.media[0].kind, s.fake.media[0].bytes, s.fake.media[0].caption, s.fake.media[0].mimetype], ['image', PNG.length, 'Promo hari ini', 'image/png']);
  const h = (await app.inject({ method: 'GET', url: `/api/v1/messages/${jobId}`, headers: bearer(tn.tok) })).json().data; assert.deepEqual([h.media.media_id, h.media.url], [m.id, null]);
  // dokumen: nama berkas bawaan dari pustaka, dapat ditimpa; jenis dari isi
  const d = await upload(tn.tok, 'Laporan Q3.pdf', PDF); const dj = (await sendMedia(tn, s.id, { type: 'document', media_id: d.id })).json().data.job_id;
  await waitFor(async () => (await job(dj)).status === 'SENT' || false, 'SENT doc'); assert.deepEqual([s.fake.media[1].filename, s.fake.media[1].mimetype, s.fake.media[1].kind], ['Laporan Q3.pdf', 'application/pdf', 'document']);
  const dj2 = (await sendMedia(tn, s.id, { type: 'document', media_id: d.id, filename: 'Ganti Nama.pdf' })).json().data.job_id; await waitFor(async () => (await job(dj2)).status === 'SENT' || false, 'SENT doc2');
  assert.equal(s.fake.media[2].filename, 'Ganti Nama.pdf');
});

test('validasi send-media: tepat satu dari url/media_id; media_id tidak ada, milik workspace lain, atau jenis tidak cocok ditolak 422; mimetype dilarang bersama media_id', { skip }, async () => {
  const a = await newTenant(), b = await newTenant(), e = await newEngine(), s = await connected(a, e); const m = await upload(a.tok, 'a.png', PNG); const other = await upload(b.tok, 'b.png', PNG);
  const code = async (r: any) => r.json().error?.code;
  assert.equal((await sendMedia(a, s.id, {})).statusCode, 400, 'tanpa url dan media_id');
  assert.equal((await sendMedia(a, s.id, { media_id: m.id, url: 'https://x.example/a.png' })).statusCode, 400, 'keduanya');
  assert.equal((await sendMedia(a, s.id, { media_id: m.id, mimetype: 'image/png' })).statusCode, 400, 'mimetype bersama media_id');
  assert.equal((await sendMedia(a, s.id, { media_id: 'bukan-uuid' })).statusCode, 400);
  const nf = await sendMedia(a, s.id, { media_id: crypto.randomUUID() }); assert.equal(nf.statusCode, 422); assert.equal(await code(nf), 'MEDIA_NOT_FOUND');
  const x = await sendMedia(a, s.id, { media_id: other.id }); assert.equal(x.statusCode, 422); assert.equal(await code(x), 'MEDIA_NOT_FOUND', 'berkas workspace lain tidak bocor dan tidak dapat dipakai');
  const mm = await sendMedia(a, s.id, { media_id: m.id, type: 'document' }); assert.equal(mm.statusCode, 422); assert.equal(await code(mm), 'MEDIA_TYPE_MISMATCH');
  assert.equal((await q('SELECT count(*)::int n FROM message_queue WHERE tenant_id = $1', [a.tenantId]))[0].n, 0, 'yang ditolak tidak mengantre');
  assert.equal(s.fake.media.length, 0);
});

test('idempotensi: kunci dan isi sama = job sama (replay); kunci sama dengan media_id berbeda = 422', { skip }, async () => {
  const tn = await newTenant(), e = await newEngine(), s = await connected(tn, e); const m1 = await upload(tn.tok, 'a.png', PNG), m2 = await upload(tn.tok, 'b.png', pad(Buffer.from('89504e470d0a1a0a', 'hex'), 300));
  const k = { 'idempotency-key': `idem-${Date.now()}` };
  const r1 = await sendMedia(tn, s.id, { media_id: m1.id }, k), r2 = await sendMedia(tn, s.id, { media_id: m1.id }, k);
  assert.equal(r1.statusCode, 202); assert.equal(r2.statusCode, 202); assert.equal(r2.headers['idempotent-replayed'], 'true'); assert.equal(r2.json().data.job_id, r1.json().data.job_id);
  const r3 = await sendMedia(tn, s.id, { media_id: m2.id }, k); assert.equal(r3.statusCode, 422); assert.equal(r3.json().error.code, 'IDEMPOTENCY_CONFLICT');
});

test('hapus dilindungi: media yang dirujuk pesan belum selesai = 409 MEDIA_IN_USE; setelah pesan selesai boleh dihapus', { skip }, async () => {
  const tn = await newTenant(), e = await newEngine(), s = await connected(tn, e); const m = await upload(tn.tok, 'a.png', PNG);
  const later = new Date(Date.now() + 3_600_000).toISOString(); const r = await sendMedia(tn, s.id, { media_id: m.id, scheduled_at: later }); assert.equal(r.statusCode, 202);
  const jobId = r.json().data.job_id; assert.equal((await job(jobId)).status, 'PENDING');
  const blocked = await del(tn.tok, m.id); assert.equal(blocked.statusCode, 409); assert.equal(blocked.json().error.code, 'MEDIA_IN_USE'); assert.ok(fs.existsSync(path.join(dir, tn.tenantId, m.id)), 'berkas tetap ada');
  await q(`UPDATE message_queue SET status = 'CANCELLED', completed_at = now() WHERE id = $1`, [jobId]);
  assert.equal((await del(tn.tok, m.id)).statusCode, 200); assert.ok(!fs.existsSync(path.join(dir, tn.tenantId, m.id)));
});

test('galat engine sebelum kirim bersifat PERMANEN dan tidak mengirim apa pun: berkas hilang, rusak, atau catatan hilang', { skip }, async () => {
  const tn = await newTenant(), e = await newEngine(), s = await connected(tn, e);
  const check = async (mk: (id: string) => Promise<void>, expect: string) => {
    const m = await upload(tn.tok, `x${++n}.png`, PNG); const later = new Date(Date.now() + 1500).toISOString();
    const jobId = (await sendMedia(tn, s.id, { media_id: m.id, scheduled_at: later })).json().data.job_id; await mk(m.id);
    const j = await waitFor(async () => { const x = await job(jobId); return ['FAILED', 'SENT'].includes(x.status) ? x : false; }, `selesai ${expect}`, 8000);
    assert.deepEqual([j.status, j.last_error_code, j.attempts], ['FAILED', expect, 1], `${expect}: gagal permanen, satu percobaan`);
  };
  await check(async (id) => { fs.rmSync(path.join(dir, tn.tenantId, id)); }, 'MEDIA_FILE_MISSING');
  await check(async (id) => { fs.writeFileSync(path.join(dir, tn.tenantId, id), Buffer.concat([PNG, Buffer.from('diubah')])); }, 'MEDIA_CORRUPT');
  await check(async (id) => { await db.tx({ tenantId: tn.tenantId }, (c: any) => c.query('DELETE FROM media_files WHERE id = $1', [id])); }, 'MEDIA_NOT_FOUND');
  assert.equal(s.fake.media.length, 0, 'tidak ada media yang terkirim');
});

test('balapan kirim vs hapus: tidak pernah keduanya berhasil (pesan diterima DAN berkas terhapus)', { skip }, async () => {
  const tn = await newTenant(), e = await newEngine(), s = await connected(tn, e); const later = new Date(Date.now() + 3_600_000).toISOString(); let both = 0, sendWon = 0, delWon = 0;
  for (let i = 0; i < 12; i++) {
    const m = await upload(tn.tok, `r${i}.png`, PNG);
    const [snd, dl] = await Promise.all([sendMedia(tn, s.id, { media_id: m.id, scheduled_at: later }), del(tn.tok, m.id)]);
    if (snd.statusCode === 202 && dl.statusCode === 200) both++;
    if (snd.statusCode === 202) { sendWon++; assert.equal(dl.statusCode, 409, 'pesan diterima => hapus harus ditolak'); } else { delWon++; assert.equal(snd.json().error.code, 'MEDIA_NOT_FOUND'); assert.equal(dl.statusCode, 200); }
  }
  assert.equal(both, 0, `invarian dilanggar: ${both} kali`); assert.equal(sendWon + delWon, 12);
});
