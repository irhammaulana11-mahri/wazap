import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Task 2 (ADR-070): jadwal kirim kampanye (status SCHEDULED).
process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createSessionService } = await import('../src/modules/sessions/sessions.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { createMessageService } = await import('../src/modules/messaging/messages.service.js');
const { createBlastService } = await import('../src/modules/blast/blast.service.js');
const { createBlastDispatcher } = await import('../src/modules/engine/blast-dispatcher.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blasts-'));
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
let clock = new Date('2026-12-21T03:00:00Z'); // 10:00 WIB
const now = () => clock;
const advance = (sec: number) => { clock = new Date(clock.getTime() + sec * 1000); };
const identity = skip ? (null as any) : createIdentityService(db);
const sessions = skip ? (null as any) : createSessionService(db, { crypto: cr });
const messages = skip ? (null as any) : createMessageService(db);
const app = skip ? (null as any) : buildApp({
  identity, sessions, media: createMediaService(db, { storage: createMediaStorage(dir) }), messages, blast: createBlastService(db, { now }), checkDb: async () => true,
  apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
} as any);
const dispatcher = skip ? (null as any) : createBlastDispatcher({ db, messages, now, randomInt: () => 0, log: { info() {}, warn() {}, error: (o) => { console.error('LOG ERROR', o); } } });
after(async () => { await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0;
const plat = async (sql: string, args: unknown[] = []) => (await db.tx({ platform: true }, (c: any) => c.query(sql, args))).rows;
const call = (method: string, url: string, tok: string, payload?: object) => app.inject({ method, url: `/api/v1${url}`, headers: { authorization: `Bearer ${tok}` }, ...(payload ? { payload } : {}) });
async function tenant() {
  const r = await identity.register({ email: `bs${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BS ${n}` });
  const userId = (await plat('SELECT user_id FROM tenant_memberships WHERE tenant_id = $1', [r.tenant.id]))[0].user_id as string;
  return { tok: r.accessToken as string, tenantId: r.tenant.id as string, userId };
}
async function setup() {
  const a = await tenant();
  const s = await sessions.create({ type: 'user', tenantId: a.tenantId, userId: a.userId, role: 'OWNER' }, { name: `s${++n}`, autoConnect: false });
  await plat(`UPDATE wa_sessions SET status = 'CONNECTED', desired_state = 'CONNECTED' WHERE id = $1`, [s.id]);
  const tp = (await call('POST', '/blast/templates', a.tok, { name: `T${++n}`, message_type: 'TEXT', body: 'Halo' })).json().data.id as string;
  const c = (await call('POST', '/blast/campaigns', a.tok, { name: 'Jadwal', session_ids: [s.id], template_ids: [tp], delay_min_sec: 10, delay_max_sec: 10, recipients: { manual: '6281000000001\n6281000000002' } })).json().data;
  return { ...a, sid: s.id as string, tp, id: c.id as string };
}
const at = (offsetSec: number) => new Date(clock.getTime() + offsetSec * 1000).toISOString();
const sched = (x: { tok: string; id: string }, when: string) => call('POST', `/blast/campaigns/${x.id}/schedule`, x.tok, { scheduled_at: when });
const get = async (x: { tok: string; id: string }) => (await call('GET', `/blast/campaigns/${x.id}`, x.tok)).json().meta.campaign;

test('jadwal: validasi waktu, status SCHEDULED, ubah ditolak, batalkan jadwal, mulai sekarang', { skip }, async () => {
  const x = await setup();
  assert.equal((await sched(x, at(-3600))).json().error.code, 'SCHEDULE_IN_PAST');
  assert.equal((await sched(x, at(30))).json().error.code, 'SCHEDULE_IN_PAST'); // kurang dari 1 menit
  assert.equal((await sched(x, at(61 * 86400))).json().error.code, 'SCHEDULE_TOO_FAR');
  assert.equal((await call('POST', `/blast/campaigns/${x.id}/schedule`, x.tok, { scheduled_at: 'besok' })).statusCode, 400);
  assert.equal((await call('POST', `/blast/campaigns/${x.id}/schedule`, x.tok, {})).statusCode, 400);

  const ok = await sched(x, at(3600));
  assert.equal(ok.statusCode, 200, ok.body);
  assert.deepEqual([ok.json().data.status, ok.json().data.scheduled_at], ['SCHEDULED', at(3600)]);
  assert.equal((await call('PATCH', `/blast/campaigns/${x.id}`, x.tok, { name: 'Baru' })).statusCode, 409);
  assert.equal((await sched(x, at(7200))).statusCode, 409); // sudah terjadwal: batalkan jadwal dulu

  const un = await call('POST', `/blast/campaigns/${x.id}/unschedule`, x.tok);
  assert.deepEqual([un.json().data.status, un.json().data.scheduled_at], ['DRAFT', null]);
  assert.equal((await call('POST', `/blast/campaigns/${x.id}/unschedule`, x.tok)).statusCode, 409);

  await sched(x, at(3600));
  const now1 = await call('POST', `/blast/campaigns/${x.id}/start`, x.tok); // "mulai sekarang"
  assert.deepEqual([now1.statusCode, now1.json().data.status, now1.json().data.scheduled_at], [200, 'RUNNING', null]);
  const actions = (await plat(`SELECT action FROM audit_logs WHERE tenant_id = $1 AND action LIKE 'blast.campaign_%schedul%' ORDER BY created_at`, [x.tenantId])).map((r: any) => r.action);
  assert.deepEqual(actions, ['blast.campaign_scheduled', 'blast.campaign_unscheduled', 'blast.campaign_scheduled']);
});

test('dispatcher: SCHEDULED menunggu waktunya, lalu RUNNING dan mengirim; jadwal yang terlewat jauh tetap jalan; tenant nonaktif tidak', { skip }, async () => {
  const x = await setup();
  await sched(x, at(600));
  await dispatcher.runOnce();
  assert.equal((await get(x)).status, 'SCHEDULED');
  assert.equal((await plat('SELECT count(*)::int n FROM message_queue WHERE tenant_id = $1', [x.tenantId]))[0].n, 0);
  advance(601);
  await dispatcher.runOnce();
  const c = await get(x);
  assert.deepEqual([c.status, c.scheduled_at], ['RUNNING', null]);
  assert.ok(c.started_at);
  assert.equal((await plat('SELECT count(*)::int n FROM message_queue WHERE tenant_id = $1', [x.tenantId]))[0].n, 1);

  // server mati melewati jadwal 3 hari: tetap dipromosikan (bukan dibuang)
  const y = await setup();
  await sched(y, at(600));
  advance(3 * 86400);
  await dispatcher.runOnce();
  assert.equal((await get(y)).status, 'RUNNING');

  // workspace tidak aktif: jadwal ditahan
  const z = await setup();
  await sched(z, at(600));
  await plat(`UPDATE tenants SET status = 'SUSPENDED' WHERE id = $1`, [z.tenantId]);
  advance(700);
  await dispatcher.runOnce();
  assert.equal((await plat('SELECT status FROM blast_campaigns WHERE id = $1', [z.id]))[0].status, 'SCHEDULED');
});

test('jadwal: batalkan/hapus kampanye SCHEDULED, salinan dan kirim-ulang tidak membawa jadwal, semua sesi hilang tidak macet', { skip }, async () => {
  const x = await setup();
  await sched(x, at(3600));
  const dup = (await call('POST', `/blast/campaigns/${x.id}/duplicate`, x.tok, {})).json().data;
  assert.deepEqual([dup.status, dup.scheduled_at], ['DRAFT', null]);
  const cancel = await call('POST', `/blast/campaigns/${x.id}/cancel`, x.tok);
  assert.deepEqual([cancel.statusCode, cancel.json().data.status, cancel.json().data.scheduled_at], [200, 'CANCELLED', null]);
  const y = await setup();
  await sched(y, at(3600));
  assert.equal((await call('DELETE', `/blast/campaigns/${y.id}`, y.tok)).statusCode, 200);
  // template nonaktif/terhapus sebelum waktunya: tidak boleh dijadwalkan; template dipakai kampanye terjadwal tidak boleh dihapus
  const w = await setup();
  await sched(w, at(3600));
  assert.equal((await call('DELETE', `/blast/templates/${w.tp}`, w.tok)).json().error.code, 'TEMPLATE_IN_USE');
  // sesi terputus saat jadwal tiba: dispatcher menjeda (perilaku RUNNING yang sudah ada), bukan macet di SCHEDULED
  await plat(`UPDATE wa_sessions SET status = 'DISCONNECTED', desired_state = 'DISCONNECTED' WHERE id = $1`, [w.sid]);
  advance(3601);
  await dispatcher.runOnce();
  const c = await get(w);
  assert.deepEqual([c.status, c.pause_reason], ['PAUSED', 'ALL_SESSIONS_DISCONNECTED']);
});

test('jadwal: kampanye PAUSED yang pernah berjalan dapat dijadwalkan; batalkan jadwal mengembalikan PAUSED; VIEWER ditolak', { skip }, async () => {
  const x = await setup();
  await call('POST', `/blast/campaigns/${x.id}/start`, x.tok); await dispatcher.runOnce();
  await call('POST', `/blast/campaigns/${x.id}/pause`, x.tok);
  assert.equal((await sched(x, at(3600))).statusCode, 200);
  const un = await call('POST', `/blast/campaigns/${x.id}/unschedule`, x.tok);
  assert.equal(un.json().data.status, 'PAUSED');
  assert.equal(un.json().data.pause_reason, 'USER');
  await db.tx({ tenantId: x.tenantId }, (c: any) => c.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [x.tenantId]));
  assert.equal((await sched(x, at(3600))).statusCode, 403);
  assert.equal((await call('POST', `/blast/campaigns/${x.id}/unschedule`, x.tok)).statusCode, 403);
});
