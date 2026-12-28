import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Rilis E (ADR-070): temuan Minor M1-M19 dari ulasan akhir.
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
const { validTimezone } = await import('../src/modules/blast/blast.common.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blastm-'));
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
  const r = await identity.register({ email: `bm${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BM ${n}` });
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

test('M6 impor CSV: header lokal, kutip tak tertutup, CR saja, dan nomor desimal', () => {
  for (const h of ['Nama,Nomor WhatsApp', 'Nama,No. HP', 'Name,Phone Number', 'Nama;Nomor Telepon', 'Nama,Nomor HP'])
    assert.deepEqual(U.parseCsv(`${h}\nBudi${h.includes(';') ? ';' : ','}081234567890\n`).items, [{ phone: '6281234567890', name: 'Budi' }], h);
  assert.deepEqual(U.parseCsv('081234567890,Budi\r081234567891,Siti\r').items.map((x: any) => x.phone), ['6281234567890', '6281234567891']);
  const broken = U.parseCsv('081234567890,"Budi\n081234567891,Siti\n');
  assert.equal(broken.invalid, 1); assert.equal(broken.items.length, 0);
  assert.equal(U.normalizePhone('6281234567890.0'), '6281234567890');
});

test('M7 spintax: template teks yang bisa menghasilkan pesan kosong ditolak', { skip }, async () => {
  const x = await setup(1);
  const bad = await call('POST', '/blast/templates', x.tok, { name: 'K', message_type: 'TEXT', body: '{|Halo}' });
  assert.equal(bad.statusCode, 422, bad.body); assert.equal(bad.json().error.code, 'SPINTAX_EMPTY');
  assert.equal((await call('POST', '/blast/templates', x.tok, { name: 'K2', message_type: 'TEXT', body: '{|Halo} {{name}} apa kabar' })).statusCode, 201);
  assert.equal((await call('POST', '/blast/templates', x.tok, { name: 'K3', message_type: 'TEXT', body: '{Halo|Hai}' })).statusCode, 201);
});

test('M8 zona waktu berbentuk offset ditolak, nama IANA diterima', () => {
  assert.equal(validTimezone('+07:00'), false);
  assert.equal(validTimezone('UTC+7'), false);
  assert.equal(validTimezone('Asia/Jakarta'), true);
  assert.equal(validTimezone('UTC'), true);
});

test('M9 kunci bobot berhuruf besar dinormalkan dan bekerja', { skip }, async () => {
  const x = await setup(1);
  const t1 = (await get(x)).template_ids[0] as string; const t2 = await mkT(x, 'B');
  const r = await call('POST', '/blast/campaigns', x.tok, { name: 'W', session_ids: [x.sid], template_ids: [t1, t2], template_weights: { [t1.toUpperCase()]: 5, [t2]: 0 }, recipients: { manual: '628111000001' } });
  assert.equal(r.statusCode, 201, r.body);
  assert.deepEqual(r.json().data.template_weights, { [t1]: 5, [t2]: 0 });
});

test('M2 statistik: nomor yang berhenti jauh sesudah jendela balasan tetap dihitung membalas', { skip }, async () => {
  const x = await setup(2);
  const phones = (await plat('SELECT phone FROM blast_recipients WHERE campaign_id = $1 ORDER BY seq', [x.id])).map((r: any) => r.phone as string);
  await plat(`UPDATE blast_recipients SET status = 'SENT', processed_at = '2026-12-01T01:00:00Z', assigned_session_id = $2 WHERE campaign_id = $1`, [x.id, x.sid]);
  for (const ph of phones) {
    const chat = (await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone) VALUES ($1,$2,$3,$4) RETURNING id`, [x.tenantId, x.sid, `${ph}@s.whatsapp.net`, ph]))[0].id;
    await plat(`INSERT INTO wa_messages (tenant_id, session_id, chat_id, direction, message_type, body, status, occurred_at) VALUES ($1,$2,$3,'IN','text','ya','RECEIVED','2026-12-01T03:00:00Z')`, [x.tenantId, x.sid, chat]);
  }
  await plat(`INSERT INTO blast_optouts (tenant_id, phone, source, created_at) VALUES ($1,$2,'MANUAL','2026-12-20T00:00:00Z')`, [x.tenantId, phones[0]]); // 19 hari kemudian
  await plat(`INSERT INTO blast_optouts (tenant_id, phone, source, keyword, created_at) VALUES ($1,$2,'KEYWORD','STOP','2026-12-01T04:00:00Z')`, [x.tenantId, phones[1]]); // dalam jendela
  const d = (await call('GET', `/blast/campaigns/${x.id}/stats`, x.tok)).json().data;
  assert.deepEqual([d.sent, d.replied, d.opted_out], [2, 1, 1]);
});

test('M4 kirim uji: permintaan serentak tidak melewati batas 5 per 10 menit', { skip }, async () => {
  const x = await setup(1);
  const tp = (await get(x)).template_ids[0] as string;
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => call('POST', `/blast/templates/${tp}/test-send`, x.tok, { to: `62812000${String(1000 + i)}`, session_id: x.sid })));
  const ok = rs.filter((r: any) => r.statusCode === 202).length, limited = rs.filter((r: any) => r.statusCode === 429).length;
  assert.equal(ok, 5, rs.map((r: any) => r.statusCode).join());
  assert.equal(limited, 7);
});

test('M5 "aktif N hari": hanya yang membalas dalam N hari; kiriman keluar tidak dihitung', { skip }, async () => {
  const x = await setup(1);
  const mk = async (ph: string, dir: 'IN' | 'OUT', ago: string) => {
    const chat = (await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone, last_message_at) VALUES ($1,$2,$3,$4, now() - $5::interval) RETURNING id`, [x.tenantId, x.sid, `${ph}@s.whatsapp.net`, ph, ago]))[0].id;
    await plat(`INSERT INTO wa_messages (tenant_id, session_id, chat_id, direction, message_type, body, status, occurred_at) VALUES ($1,$2,$3,$4,'text','x',$5, now() - $6::interval)`, [x.tenantId, x.sid, chat, dir, dir === 'IN' ? 'RECEIVED' : 'SENT', ago]);
  };
  await mk('628130000001', 'IN', '1 day'); await mk('628130000002', 'OUT', '1 day'); await mk('628130000003', 'IN', '30 days');
  const tp = (await get(x)).template_ids[0] as string;
  const r = await call('POST', '/blast/campaigns', x.tok, { name: 'Aktif', session_ids: [x.sid], template_ids: [tp], recipients: { all_contacts: true, filter: { active_within_days: 7 } } });
  assert.equal(r.statusCode, 201, r.body);
  const phones = (await call('GET', `/blast/campaigns/${r.json().data.id}`, x.tok)).json().data.map((p: any) => p.phone);
  assert.deepEqual(phones, ['628130000001']);
});
