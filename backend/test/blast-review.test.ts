import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Rilis D (ADR-070): perbaikan temuan ulasan akhir I1-I8.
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
const { maybeRecordOptout } = await import('../src/modules/blast/blast.optouts.service.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blastd-'));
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
  const r = await identity.register({ email: `bd${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BD ${n}` });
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


const mkT = async (x: { tok: string }, body: string) => (await call('POST', '/blast/templates', x.tok, { name: `T${++n}`, message_type: 'TEXT', body })).json().data.id as string;

test('I3 spintax: variabel {{name}} di dalam pilihan tetap utuh dan tidak bocor mentah', () => {
  const body = '{Halo {{name}}|Hai Kak}, promo';
  assert.equal(U.expandSpintax(body, () => 0), 'Halo {{name}}, promo');
  assert.equal(U.expandSpintax(body, () => 1), 'Hai Kak, promo');
  assert.deepEqual(U.spintaxStats(body), { groups: 1, maxOptions: 2 });
  assert.equal(U.composeMessage({ body }, { phone: '6281', contact_name: 'Budi' }, { rnd: () => 0 }), 'Halo Budi, promo');
  assert.equal(U.expandSpintax('{a|b} {{name}}', () => 1), 'b {{name}}');
});

test('I8 CSV: rumus setelah ; tab atau baris baru di dalam sel ikut dinetralkan', () => {
  const csv = U.toCsv([['a;=1+1', 'x\t@cmd', 'ok', '=SUM(A1)', 'p;-2', 'a-b;c']]);
  assert.match(csv, /a;'=1\+1/);
  assert.match(csv, /x\t'@cmd/);
  assert.match(csv, /,'=SUM\(A1\),/);
  assert.match(csv, /p;'-2/);
  assert.match(csv, /a-b;c/); // tanda hubung di tengah kata aman
});

test('I1 opt-out: chat yang sudah dikenal nomornya tercatat walau pesan berasal dari JID LID tanpa nomor', { skip }, async () => {
  const x = await setup(1);
  const chat = (await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone, lid_jid) VALUES ($1,$2,'6281100001@s.whatsapp.net','6281100001','998877@lid') RETURNING id`, [x.tenantId, x.sid]))[0].id;
  assert.ok(chat);
  const { createInbox } = await import('../src/modules/engine/inbox.js');
  void createInbox; // jalur nyata diuji di inbox.test.ts; di sini cukup fungsi pencarian nomor chat
  const { phoneOfChat } = await import('../src/modules/engine/inbox.js');
  const ph = await db.tx({ platform: true }, (c: any) => phoneOfChat(c, chat));
  assert.equal(ph, '6281100001');
});

test('I2 opt-out: pesan yang sudah QUEUED dibatalkan dan penerima dilewati (STOP dan tambah manual)', { skip }, async () => {
  const x = await setup(3);
  await call('POST', `/blast/campaigns/${x.id}/start`, x.tok);
  const phones = (await plat('SELECT phone FROM blast_recipients WHERE campaign_id = $1 ORDER BY seq', [x.id])).map((r: any) => r.phone as string);
  clock = new Date(clock.getTime() + 11_000); await dispatcher.runOnce();
  const q1 = (await plat(`SELECT r.phone, r.queue_job_id FROM blast_recipients r WHERE campaign_id = $1 AND status = 'QUEUED'`, [x.id]));
  assert.equal(q1.length, 1);
  const ph = q1[0].phone as string;
  // STOP lewat jalur pesan masuk
  await db.tx({ platform: true }, (c: any) => maybeRecordOptout(c, x.tenantId, ph, 'STOP'));
  const job = (await plat('SELECT status FROM message_queue WHERE id = $1', [q1[0].queue_job_id]))[0];
  assert.equal(job.status, 'CANCELLED');
  const rec = (await plat('SELECT status, error_code FROM blast_recipients WHERE campaign_id = $1 AND phone = $2', [x.id, ph]))[0];
  assert.deepEqual([rec.status, rec.error_code], ['SKIPPED', 'OPTED_OUT']);
  assert.equal((await get(x)).skipped_count, 1);
  // tambah manual untuk nomor berikutnya yang sudah QUEUED
  clock = new Date(clock.getTime() + 11_000); await dispatcher.runOnce();
  const q2 = (await plat(`SELECT r.phone, r.queue_job_id FROM blast_recipients r WHERE campaign_id = $1 AND status = 'QUEUED'`, [x.id]));
  assert.equal(q2.length, 1);
  assert.equal((await call('POST', '/blast/optouts', x.tok, { phone: q2[0].phone })).statusCode, 201);
  assert.equal((await plat('SELECT status FROM message_queue WHERE id = $1', [q2[0].queue_job_id]))[0].status, 'CANCELLED');
  assert.ok(phones.length === 3);
});

test('I4 kampanye yang penerimanya habis tepat di batas harian tetap RUNNING lalu COMPLETED, tidak macet PAUSED', { skip }, async () => {
  const x = await setup(3, { max_per_session_per_day: 3 });
  await call('POST', `/blast/campaigns/${x.id}/start`, x.tok);
  for (let i = 0; i < 6; i++) { clock = new Date(clock.getTime() + 11_000); await dispatcher.runOnce(); } // hasil antrean belum datang
  assert.equal((await get(x)).status, 'RUNNING');
  await plat(`UPDATE message_queue SET status = 'SENT', processing_expires_at = NULL WHERE tenant_id = $1 AND status <> 'SENT'`, [x.tenantId]);
  await dispatcher.runOnce();
  const c = await get(x);
  assert.deepEqual([c.status, c.sent_count], ['COMPLETED', 3]);
});

test('I5 riwayat warm-up tidak hilang saat kampanye dihapus (batas harian tetap berlaku lintas kampanye)', { skip }, async () => {
  const x = await setup(6, { warmup_enabled: true, warmup_start_per_day: 3, warmup_step_per_day: 1 });
  await call('POST', `/blast/campaigns/${x.id}/start`, x.tok);
  assert.equal(await drain(x), 3);
  assert.equal((await call('POST', `/blast/campaigns/${x.id}/cancel`, x.tok)).statusCode, 200);
  assert.equal((await call('DELETE', `/blast/campaigns/${x.id}`, x.tok)).statusCode, 200);
  const tp = (await call('POST', '/blast/templates', x.tok, { name: `R${++n}`, message_type: 'TEXT', body: 'Halo' })).json().data.id;
  const c2 = (await call('POST', '/blast/campaigns', x.tok, { name: 'Lagi', session_ids: [x.sid], template_ids: [tp], delay_min_sec: 10, delay_max_sec: 10, max_per_session_per_day: 100, quiet_hours_enabled: false, warmup_enabled: true, warmup_start_per_day: 3, warmup_step_per_day: 1, recipients: { manual: '628122000001\n628122000002\n628122000003' } })).json().data;
  await call('POST', `/blast/campaigns/${c2.id}/start`, x.tok);
  assert.equal(await drain({ id: c2.id, tenantId: x.tenantId }), 0, 'sudah 3 hari ini');
});

test('I6 PATCH hanya template_ids menyaring bobot lama, tidak 422', { skip }, async () => {
  const x = await setup(2);
  const t1 = (await get(x)).template_ids[0] as string;
  const t2 = await mkT(x, 'B');
  const mk = await call('POST', '/blast/campaigns', x.tok, { name: 'W', session_ids: [x.sid], template_ids: [t1, t2], template_weights: { [t1]: 100, [t2]: 0 }, recipients: { manual: '628111000001' } });
  const id = mk.json().data.id as string;
  const r = await call('PATCH', `/blast/campaigns/${id}`, x.tok, { template_ids: [t1] });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().data.template_weights, { [t1]: 100 });
  assert.equal((await call('PATCH', `/blast/campaigns/${id}`, x.tok, { template_ids: [t1], template_weights: { [t2]: 1 } })).statusCode, 422);
});

test('I7 template berbobot 0 tidak dipakai walau template lain dinonaktifkan: kampanye dijeda NO_ACTIVE_TEMPLATE', { skip }, async () => {
  const x = await setup(3);
  const t1 = (await get(x)).template_ids[0] as string;
  const t2 = await mkT(x, 'B');
  const id = (await call('POST', '/blast/campaigns', x.tok, { name: 'W', session_ids: [x.sid], template_ids: [t1, t2], template_weights: { [t1]: 100, [t2]: 0 }, delay_min_sec: 10, delay_max_sec: 10, quiet_hours_enabled: false, recipients: { manual: '628111000001\n628111000002' } })).json().data.id as string;
  await plat('UPDATE blast_templates SET is_active = false WHERE id = $1', [t1]);
  await call('POST', `/blast/campaigns/${id}/start`, x.tok);
  clock = new Date(clock.getTime() + 11_000); await dispatcher.runOnce();
  const c = (await call('GET', `/blast/campaigns/${id}`, x.tok)).json().meta.campaign;
  assert.deepEqual([c.status, c.pause_reason], ['PAUSED', 'NO_ACTIVE_TEMPLATE']);
  assert.equal((await plat(`SELECT count(*)::int n FROM blast_recipients WHERE campaign_id = $1 AND assigned_template_id IS NOT NULL`, [id]))[0].n, 0);
});
