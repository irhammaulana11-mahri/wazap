import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Task 7 (ADR-070): pemanasan nomor pengirim (warm-up).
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
const U = await import('../src/modules/blast/blast.util.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blastw-'));
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
let clock = new Date('2026-12-21T03:00:00Z'); // 10:00 WIB
const now = () => clock;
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
async function setup(count: number, cfg: Record<string, unknown> = {}) {
  clock = new Date('2026-12-21T03:00:00Z'); // 10:00 WIB; tiap tes mulai dari hari yang sama
  const r = await identity.register({ email: `bw${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BW ${n}` });
  const userId = (await plat('SELECT user_id FROM tenant_memberships WHERE tenant_id = $1', [r.tenant.id]))[0].user_id as string;
  const s = await sessions.create({ type: 'user', tenantId: r.tenant.id, userId, role: 'OWNER' }, { name: `s${++n}`, autoConnect: false });
  await plat(`UPDATE wa_sessions SET status = 'CONNECTED', desired_state = 'CONNECTED' WHERE id = $1`, [s.id]);
  const tok = r.accessToken as string;
  const tp = (await call('POST', '/blast/templates', tok, { name: `T${++n}`, message_type: 'TEXT', body: 'Halo' })).json().data.id as string;
  const lines = Array.from({ length: count }, (_, i) => `62811${String(100000 + i)}`).join('\n');
  const c = await call('POST', '/blast/campaigns', tok, { name: 'Warm', session_ids: [s.id], template_ids: [tp], delay_min_sec: 10, delay_max_sec: 10, max_per_session_per_day: 100, quiet_hours_enabled: false, recipients: { manual: lines }, ...cfg });
  assert.equal(c.statusCode, 201, c.body);
  return { tok, tenantId: r.tenant.id as string, sid: s.id as string, id: c.json().data.id as string };
}
const get = async (x: { tok: string; id: string }) => (await call('GET', `/blast/campaigns/${x.id}`, x.tok)).json().meta.campaign;
/** Jalankan dispatcher sampai kampanye berhenti mengantre; kembalikan jumlah pesan yang diantre. */
async function drain(x: { id: string; tenantId: string }) {
  for (let i = 0; i < 60; i++) {
    const before = (await plat('SELECT count(*)::int n FROM blast_recipients WHERE campaign_id = $1 AND status = \'QUEUED\'', [x.id]))[0].n;
    clock = new Date(clock.getTime() + 11_000);
    await dispatcher.runOnce();
    await plat(`UPDATE message_queue SET status = 'SENT', processing_expires_at = NULL WHERE tenant_id = $1 AND status <> 'SENT'`, [x.tenantId]);
    await dispatcher.runOnce();
    const after = (await plat('SELECT count(*)::int n FROM blast_recipients WHERE campaign_id = $1 AND processed_at IS NOT NULL', [x.id]))[0].n;
    const camp = (await plat('SELECT status FROM blast_campaigns WHERE id = $1', [x.id]))[0].status;
    if (camp !== 'RUNNING') return after;
    void before;
  }
  return (await plat('SELECT count(*)::int n FROM blast_recipients WHERE campaign_id = $1 AND processed_at IS NOT NULL', [x.id]))[0].n;
}

test('warmupLimit: naik bertahap dan tertahan batas harian (Task 7)', () => {
  const o = { start: 20, step: 10, max: 100 };
  assert.deepEqual([0, 1, 3, 8, 9, 20].map((d) => U.warmupLimit(d, o)), [20, 30, 50, 100, 100, 100]);
  assert.equal(U.warmupLimit(-5, o), 20);
  assert.equal(U.warmupLimit(0, { start: 500, step: 1, max: 100 }), 100);
});

test('warm-up: nomor tanpa riwayat hanya mengirim batas awal; kampanye tanpa warm-up tidak berubah (Task 7)', { skip }, async () => {
  const x = await setup(30, { warmup_enabled: true, warmup_start_per_day: 5, warmup_step_per_day: 5 });
  const c0 = await get(x);
  assert.deepEqual([c0.warmup_enabled, c0.warmup_start_per_day, c0.warmup_step_per_day], [true, 5, 5]);
  assert.equal((await call('POST', `/blast/campaigns/${x.id}/start`, x.tok)).statusCode, 200);
  const sent = await drain(x);
  assert.equal(sent, 5);
  const c = await get(x);
  assert.deepEqual([c.status, c.pause_reason], ['RUNNING', null]);
  // hari berikutnya (WIB): batas naik (5 + 5) dan kampanye lanjut sendiri
  clock = new Date(clock.getTime() + 24 * 3600_000);
  assert.equal(await drain(x) - sent, 10);

  const y = await setup(30); // tanpa warm-up: batas harian 100 tidak menahan 30 penerima
  await call('POST', `/blast/campaigns/${y.id}/start`, y.tok);
  assert.equal(await drain(y), 30);
  assert.equal((await get(y)).status, 'COMPLETED');
});

test('warm-up: batas naik menurut hari sejak kiriman blasting pertama nomor itu, memakai hari kalender zona kampanye (Task 7)', { skip }, async () => {
  // riwayat: nomor pengirim pertama kali mengirim blasting 2 hari kalender WIB lalu => 5 + 5 x 2 = 15
  const x = await setup(40, { warmup_enabled: true, warmup_start_per_day: 5, warmup_step_per_day: 5 });
  await plat(`INSERT INTO blast_sender_days (tenant_id, session_id, day, sent) VALUES ($1,$2,'2026-12-19',1)`, [x.tenantId, x.sid]);
  await call('POST', `/blast/campaigns/${x.id}/start`, x.tok);
  // 21 Des 10:00 WIB; hari pertama 19 Des (WIB) = 2 hari kalender lalu (bukan 3 menurut UTC 18 Des) => 5 + 5 x 2 = 15 (dikurangi 0 terkirim hari ini)
  const sent = await drain(x);
  assert.equal(sent, 15);
});

test('warm-up: validasi nilai dan pengaturan tersimpan disalin ke kampanye dan duplikat (Task 7)', { skip }, async () => {
  const x = await setup(2);
  const s = (await call('GET', '/blast/settings', x.tok)).json().data;
  assert.deepEqual([s.warmup_enabled, s.warmup_start_per_day, s.warmup_step_per_day], [false, 20, 10]);
  const put = await call('PUT', '/blast/settings', x.tok, { ...s, updated_at: undefined, warmup_enabled: true, warmup_start_per_day: 7, warmup_step_per_day: 3 });
  assert.equal(put.statusCode, 200, put.body);
  assert.equal((await call('PUT', '/blast/settings', x.tok, { ...s, updated_at: undefined, warmup_start_per_day: 0 })).statusCode, 400);
  assert.equal((await call('PUT', '/blast/settings', x.tok, { ...s, updated_at: undefined, warmup_step_per_day: 501 })).statusCode, 400);
  const tp = (await call('GET', `/blast/campaigns/${x.id}`, x.tok)).json().meta.campaign.template_ids[0];
  const c = await call('POST', '/blast/campaigns', x.tok, { name: 'Salin', session_ids: [x.sid], template_ids: [tp], recipients: { manual: '628111000001' } });
  assert.deepEqual([c.json().data.warmup_enabled, c.json().data.warmup_start_per_day, c.json().data.warmup_step_per_day], [true, 7, 3]);
  const dup = (await call('POST', `/blast/campaigns/${c.json().data.id}/duplicate`, x.tok, {})).json().data;
  assert.deepEqual([dup.warmup_enabled, dup.warmup_start_per_day, dup.warmup_step_per_day], [true, 7, 3]);
  const upd = await call('PATCH', `/blast/campaigns/${c.json().data.id}`, x.tok, { warmup_enabled: false, warmup_start_per_day: 50 });
  assert.deepEqual([upd.json().data.warmup_enabled, upd.json().data.warmup_start_per_day], [false, 50]);
});
