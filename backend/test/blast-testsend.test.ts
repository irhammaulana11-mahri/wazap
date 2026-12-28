import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Task 4 (ADR-070): kirim uji template ke nomor sendiri.
process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createSessionService } = await import('../src/modules/sessions/sessions.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { createBlastService } = await import('../src/modules/blast/blast.service.js');
const { BLAST_PRIORITY } = await import('../src/modules/engine/blast-dispatcher.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blastt-'));
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const sent: any[] = [];
const fakeMessages = {
  send: async (_p: unknown, i: any) => { sent.push({ kind: 'text', ...i }); return { job_id: crypto.randomUUID() }; },
  sendMedia: async (_p: unknown, i: any) => { sent.push({ kind: 'media', ...i }); return { job_id: crypto.randomUUID() }; },
};
const identity = skip ? (null as any) : createIdentityService(db);
const sessions = skip ? (null as any) : createSessionService(db, { crypto: cr });
const app = skip ? (null as any) : buildApp({
  identity, sessions, media: createMediaService(db, { storage: createMediaStorage(dir) }), blast: createBlastService(db, { messages: fakeMessages as any }), checkDb: async () => true,
  apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
} as any);
after(async () => { await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0;
const plat = async (sql: string, args: unknown[] = []) => (await db.tx({ platform: true }, (c: any) => c.query(sql, args))).rows;
const call = (method: string, url: string, tok: string, payload?: object) => app.inject({ method, url: `/api/v1${url}`, headers: { authorization: `Bearer ${tok}` }, ...(payload ? { payload } : {}) });
async function setup(status = 'CONNECTED') {
  const r = await identity.register({ email: `bt${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BT ${n}` });
  const userId = (await plat('SELECT user_id FROM tenant_memberships WHERE tenant_id = $1', [r.tenant.id]))[0].user_id as string;
  const s = await sessions.create({ type: 'user', tenantId: r.tenant.id, userId, role: 'OWNER' }, { name: `s${++n}`, autoConnect: false });
  await plat(`UPDATE wa_sessions SET status = $2, desired_state = 'CONNECTED' WHERE id = $1`, [s.id, status]);
  const tok = r.accessToken as string;
  const tp = (await call('POST', '/blast/templates', tok, { name: `T${++n}`, message_type: 'TEXT', body: 'Halo {{name}}, {{phone}}' })).json().data.id as string;
  return { tok, tenantId: r.tenant.id as string, sid: s.id as string, tp };
}
const post = (x: { tok: string; tp: string }, body: object) => call('POST', `/blast/templates/${x.tp}/test-send`, x.tok, body);

test('kirim uji: mengantre satu pesan hasil render ke nomor tujuan, tanpa menyentuh kampanye atau penerima', { skip }, async () => {
  sent.length = 0;
  const x = await setup();
  await call('PUT', '/blast/settings', x.tok, { ...(await call('GET', '/blast/settings', x.tok)).json().data, updated_at: undefined, optout_hint: 'Balas STOP' });
  const r = await post(x, { to: '0812-3456-7890', session_id: x.sid, name: 'Budi' });
  assert.equal(r.statusCode, 202, r.body);
  assert.equal(r.json().data.preview, 'Halo Budi, 6281234567890\n\nBalas STOP');
  assert.ok(r.json().data.job_id);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].kind, sent[0].sessionId, sent[0].to, sent[0].priority, sent[0].text], ['text', x.sid, '6281234567890', BLAST_PRIORITY, 'Halo Budi, 6281234567890\n\nBalas STOP']);
  assert.ok(sent[0].idempotencyKey);
  assert.equal((await plat('SELECT count(*)::int n FROM blast_campaigns WHERE tenant_id = $1', [x.tenantId]))[0].n, 0);
  assert.equal((await plat('SELECT count(*)::int n FROM blast_recipients WHERE tenant_id = $1', [x.tenantId]))[0].n, 0);
  const a = (await plat(`SELECT action, details FROM audit_logs WHERE tenant_id = $1 AND action = 'blast.test_sent'`, [x.tenantId]))[0];
  assert.equal(a.details.phone_tail, '7890'); assert.equal(JSON.stringify(a.details).includes('6281234567890'), false, 'nomor lengkap tidak boleh masuk audit');
});

test('kirim uji: nomor tidak valid 400, sesi tidak tersambung 409, sesi/template tenant lain 404, key asing 400, VIEWER 403', { skip }, async () => {
  const x = await setup(); const y = await setup(); const off = await setup('DISCONNECTED');
  assert.equal((await post(x, { to: 'abc', session_id: x.sid })).json().error.code, 'INVALID_PHONE');
  assert.equal((await post(x, { to: '081234567890', session_id: x.sid, foo: 1 })).statusCode, 400);
  assert.equal((await post(x, { to: '081234567890', session_id: y.sid })).statusCode, 404);
  assert.equal((await call('POST', `/blast/templates/${y.tp}/test-send`, x.tok, { to: '081234567890', session_id: x.sid })).statusCode, 404);
  assert.equal((await post(off, { to: '081234567890', session_id: off.sid })).json().error.code, 'NO_CONNECTED_SESSION');
  await db.tx({ tenantId: x.tenantId }, (c: any) => c.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [x.tenantId]));
  assert.equal((await post(x, { to: '081234567890', session_id: x.sid })).statusCode, 403);
});

test('kirim uji: dibatasi 5 kali per 10 menit per workspace; template media dikirim sebagai media dengan keterangan', { skip }, async () => {
  const x = await setup();
  for (let i = 0; i < 5; i++) assert.equal((await post(x, { to: '081234567890', session_id: x.sid })).statusCode, 202);
  const over = await post(x, { to: '081234567890', session_id: x.sid });
  assert.equal(over.statusCode, 429); assert.equal(over.json().error.code, 'RATE_LIMITED');
  const other = await setup(); // workspace lain tidak terpengaruh
  assert.equal((await post(other, { to: '081234567890', session_id: other.sid })).statusCode, 202);

  // template media
  sent.length = 0;
  const z = await setup();
  const mid = crypto.randomUUID();
  await db.tx({ tenantId: z.tenantId }, (c: any) => c.query(`INSERT INTO media_files (id, tenant_id, kind, mimetype, filename, size_bytes, sha256) VALUES ($1,$2,'image','image/png','a.png',10,$3)`, [mid, z.tenantId, crypto.randomBytes(32).toString('hex')]));
  const mt = (await call('POST', '/blast/templates', z.tok, { name: 'M', message_type: 'MEDIA', media_id: mid, body: 'Cek {{name}}' })).json().data.id;
  const r = await call('POST', `/blast/templates/${mt}/test-send`, z.tok, { to: '081234567890', session_id: z.sid, name: 'Ani' });
  assert.equal(r.statusCode, 202, r.body);
  assert.deepEqual([sent[0].kind, sent[0].type, sent[0].mediaId, sent[0].caption], ['media', 'image', mid, 'Cek Ani']);
});
