import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Task 8 (ADR-070): statistik balasan kampanye.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blasts-'));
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


async function seedChat(x: { tenantId: string; sid: string }, phone: string, opts: { group?: boolean } = {}) {
  let groupId: string | null = null;
  if (opts.group) {
    groupId = (await plat(`INSERT INTO wa_groups (tenant_id, session_id, group_jid, subject, enabled) VALUES ($1,$2,$3,'G',true) RETURNING id`, [x.tenantId, x.sid, `${phone}-g@g.us`]))[0].id;
  }
  return (await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone, group_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [x.tenantId, x.sid, opts.group ? `${phone}-g@g.us` : `${phone}@s.whatsapp.net`, phone, groupId]))[0].id as string;
}
const inMsg = (x: { tenantId: string; sid: string }, chat: string, at: string) =>
  plat(`INSERT INTO wa_messages (tenant_id, session_id, chat_id, direction, message_type, body, status, occurred_at) VALUES ($1,$2,$3,'IN','text','ya','RECEIVED',$4)`, [x.tenantId, x.sid, chat, at]);

test('statistik: balasan dalam 72 jam, di luar jendela, grup, berhenti, dan penerima bukan SENT (Task 8)', { skip }, async () => {
  const x = await setup(6);
  const sentAt = '2026-12-21T01:00:00Z';
  const phones = (await plat('SELECT phone FROM blast_recipients WHERE campaign_id = $1 ORDER BY seq', [x.id])).map((r: any) => r.phone as string);
  await plat(`UPDATE blast_recipients SET status = 'SENT', processed_at = $2, assigned_session_id = $3, assigned_template_id = (SELECT template_ids[1] FROM blast_campaigns WHERE id = $1) WHERE campaign_id = $1 AND phone = ANY($4)`, [x.id, sentAt, x.sid, phones.slice(0, 5)]);
  // 0: membalas 2 jam sesudahnya; 1: membalas 73 jam sesudahnya (di luar); 2: hanya membalas di grup; 3: membalas lalu STOP; 4: membalas SEBELUM kiriman; 5: FAILED
  await inMsg(x, await seedChat(x, phones[0]), '2026-12-21T03:00:00Z');
  await inMsg(x, await seedChat(x, phones[1]), '2026-12-24T02:00:00Z');
  await inMsg(x, await seedChat(x, phones[2], { group: true }), '2026-12-21T03:00:00Z');
  await inMsg(x, await seedChat(x, phones[3]), '2026-12-21T02:00:00Z');
  await plat(`INSERT INTO blast_optouts (tenant_id, phone, source, keyword, created_at) VALUES ($1,$2,'KEYWORD','STOP','2026-12-21T02:00:00Z')`, [x.tenantId, phones[3]]);
  await inMsg(x, await seedChat(x, phones[4]), '2026-12-20T23:00:00Z');
  const r = await call('GET', `/blast/campaigns/${x.id}/stats`, x.tok);
  assert.equal(r.statusCode, 200, r.body);
  const d = r.json().data;
  assert.deepEqual([d.sent, d.replied, d.opted_out, d.reply_rate, d.window_hours], [5, 1, 1, 20, 72]);
  assert.equal(d.by_template.length, 1);
  assert.deepEqual([d.by_template[0].sent, d.by_template[0].replied, d.by_template[0].reply_rate], [5, 1, 20]);
  assert.equal(d.by_session[0].session_id, x.sid);
  assert.equal(d.by_session[0].replied, 1);
});

test('statistik: tanpa penerima terkirim = nol; kampanye lain tenant = 404 (Task 8)', { skip }, async () => {
  const x = await setup(2);
  const d = (await call('GET', `/blast/campaigns/${x.id}/stats`, x.tok)).json().data;
  assert.deepEqual([d.sent, d.replied, d.reply_rate, d.by_template.length], [0, 0, 0, 0]);
  const y = await setup(1);
  assert.equal((await call('GET', `/blast/campaigns/${x.id}/stats`, y.tok)).statusCode, 404);
  assert.equal((await call('GET', '/blast/campaigns/not-a-uuid/stats', x.tok)).statusCode, 404);
});

test('pickWeighted: bobot, tanpa bobot, dan semua nol (Task 9)', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(U.pickWeighted(ids, { a: 0, b: 0, c: 5 }, (n) => n - 1), 'c');
  assert.equal(U.pickWeighted(ids, { a: 3, b: 1 }, () => 0), 'a');
  assert.equal(U.pickWeighted(ids, { a: 3, b: 1 }, () => 3), 'b'); // total 3+1+1(c tanpa bobot)=5; r=3 -> b
  assert.equal(U.pickWeighted(ids, { a: 3, b: 1 }, () => 4), 'c');
  assert.equal(U.pickWeighted(ids, { a: 0, b: 0, c: 0 }, () => 1), 'b'); // semua nol = merata
  assert.equal(U.pickWeighted(['x'], {}, () => 0), 'x');
});

test('bobot template: validasi kunci, tersimpan, diubah, disalin ke duplikat, dan dipakai dispatcher (Task 9)', { skip }, async () => {
  const x = await setup(40);
  const camp0 = (await call('GET', `/blast/campaigns/${x.id}`, x.tok)).json().meta.campaign;
  const t1 = camp0.template_ids[0] as string;
  const t2 = (await call('POST', '/blast/templates', x.tok, { name: 'B', message_type: 'TEXT', body: 'Hai B' })).json().data.id as string;
  const mk = (extra: object) => call('POST', '/blast/campaigns', x.tok, { name: 'W', session_ids: [x.sid], template_ids: [t1, t2], delay_min_sec: 10, delay_max_sec: 10, max_per_session_per_day: 100, quiet_hours_enabled: false, recipients: { manual: '628111000001\n628111000002\n628111000003\n628111000004' }, ...extra });
  assert.equal((await mk({ template_weights: { [crypto.randomUUID()]: 5 } })).statusCode, 422);
  assert.equal((await mk({ template_weights: { [t1]: 101 } })).statusCode, 400);
  const ok = await mk({ template_weights: { [t1]: 0, [t2]: 10 } });
  assert.equal(ok.statusCode, 201, ok.body);
  const id = ok.json().data.id as string;
  assert.deepEqual(ok.json().data.template_weights, { [t1]: 0, [t2]: 10 });
  assert.equal((await mk({})).json().data.template_weights && Object.keys((await mk({})).json().data.template_weights).length, 0);
  const dup = (await call('POST', `/blast/campaigns/${id}/duplicate`, x.tok, {})).json().data;
  assert.deepEqual(dup.template_weights, { [t1]: 0, [t2]: 10 });
  const upd = await call('PATCH', `/blast/campaigns/${id}`, x.tok, { template_weights: { [t1]: 10, [t2]: 0 } });
  assert.deepEqual(upd.json().data.template_weights, { [t1]: 10, [t2]: 0 });
  assert.equal((await call('PATCH', `/blast/campaigns/${id}`, x.tok, { template_ids: [t1], template_weights: { [t2]: 1 } })).statusCode, 422);
  // dispatcher: bobot t1=10, t2=0 -> semua penerima memakai t1
  await call('POST', `/blast/campaigns/${id}/start`, x.tok);
  await drain({ id, tenantId: x.tenantId });
  const used = await plat('SELECT DISTINCT assigned_template_id AS t FROM blast_recipients WHERE campaign_id = $1 AND assigned_template_id IS NOT NULL', [id]);
  assert.deepEqual(used.map((r: any) => r.t), [t1]);
});
