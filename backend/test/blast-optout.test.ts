import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting lanjutan Task 1 (ADR-070): daftar berhenti (opt-out).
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
const { maybeRecordOptout } = await import('../src/modules/blast/blast.optouts.service.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');
const U = await import('../src/modules/blast/blast.util.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blasto-'));
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
let clock = new Date('2026-12-21T03:00:00Z');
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
async function tenant() {
  const r = await identity.register({ email: `bo${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BO ${n}` });
  const userId = (await plat('SELECT user_id FROM tenant_memberships WHERE tenant_id = $1', [r.tenant.id]))[0].user_id as string;
  return { tok: r.accessToken as string, tenantId: r.tenant.id as string, userId };
}
const session = async (x: { tenantId: string; userId: string }) => {
  const s = await sessions.create({ type: 'user', tenantId: x.tenantId, userId: x.userId, role: 'OWNER' }, { name: `s${++n}`, autoConnect: false });
  await plat(`UPDATE wa_sessions SET status = 'CONNECTED', desired_state = 'CONNECTED' WHERE id = $1`, [s.id]); return s.id as string;
};
const tpl = async (x: { tok: string }, body: string) => (await call('POST', '/blast/templates', x.tok, { name: `T${++n}`, message_type: 'TEXT', body })).json().data.id as string;
const create = async (x: { tok: string }, sid: string, tp: string, lines: string[], o: Record<string, unknown> = {}) => {
  const r = await call('POST', '/blast/campaigns', x.tok, { name: 'Promo', session_ids: [sid], template_ids: [tp], delay_min_sec: 10, delay_max_sec: 10, recipients: { manual: lines.join('\n') }, ...o });
  assert.equal(r.statusCode, 201, r.body); return r.json().data;
};
const recipients = async (x: { tok: string }, id: string) => (await call('GET', `/blast/campaigns/${id}`, x.tok)).json().data as any[];

test('isOptoutKeyword: cocok persis (tanpa beda huruf dan tanda baca di ujung), bukan kalimat panjang', () => {
  const kw = ['STOP', 'BERHENTI', 'UNSUBSCRIBE'];
  for (const s of ['stop', ' STOP. ', 'Berhenti!', 'unsubscribe', '"stop"']) assert.equal(U.isOptoutKeyword(s, kw), true, s);
  for (const s of ['jangan stop dulu', 'stop dong', '', '   ', 'stopp']) assert.equal(U.isOptoutKeyword(s, kw), false, s);
  assert.equal(U.isOptoutKeyword(null, kw), false);
  assert.equal(U.composeMessage({ body: 'Halo' }, { contact_name: null, phone: '1' }, { optoutHint: 'Balas STOP untuk berhenti' }), 'Halo\n\nBalas STOP untuk berhenti');
  assert.equal(U.composeMessage({ body: null }, { contact_name: null, phone: '1' }, { optoutHint: 'x' }), '');
});

test('maybeRecordOptout: kata kunci workspace, satu baris per nomor, chat tanpa nomor diabaikan', { skip }, async () => {
  const a = await tenant();
  const rec = (phone: string | undefined, text: string | undefined) => db.tx({ platform: true }, (c: any) => maybeRecordOptout(c, a.tenantId, phone, text));
  assert.equal(await rec('6281000000001', 'STOP'), true);
  assert.equal(await rec('6281000000001', 'stop'), false); // sudah ada
  assert.equal(await rec('6281000000002', 'jangan stop dulu ya'), false);
  assert.equal(await rec(undefined, 'STOP'), false); // LID tanpa nomor: tidak dapat dipetakan, tanpa galat
  assert.equal(await rec('6281000000003', undefined), false);
  const rows = await plat('SELECT phone, source, keyword FROM blast_optouts WHERE tenant_id = $1', [a.tenantId]);
  assert.deepEqual(rows, [{ phone: '6281000000001', source: 'KEYWORD', keyword: 'STOP' }]);
  // kata kunci kustom
  assert.equal((await call('PUT', '/blast/settings', a.tok, { ...(await call('GET', '/blast/settings', a.tok)).json().data, updated_at: undefined, optout_keywords: ['jangan kirim'] })).statusCode, 200);
  assert.equal(await rec('6281000000004', 'Jangan Kirim'), true);
  assert.equal(await rec('6281000000005', 'STOP'), false); // bawaan diganti
});

test('API daftar berhenti: tambah manual (normalisasi), duplikat, daftar, hapus, audit, isolasi tenant, VIEWER ditolak', { skip }, async () => {
  const a = await tenant(); const b = await tenant();
  const add = await call('POST', '/blast/optouts', a.tok, { phone: '0812-3456-7890' });
  assert.equal(add.statusCode, 201, add.body);
  assert.deepEqual([add.json().data.phone, add.json().data.source], ['6281234567890', 'MANUAL']);
  const dup = await call('POST', '/blast/optouts', a.tok, { phone: '081234567890' });
  assert.equal(dup.statusCode, 200); assert.equal(dup.json().data.id, add.json().data.id);
  assert.equal((await call('POST', '/blast/optouts', a.tok, { phone: 'abc' })).json().error.code, 'INVALID_PHONE');
  assert.equal((await call('POST', '/blast/optouts', a.tok, { phone: '0812', extra: 1 })).statusCode, 400);
  const list = (await call('GET', '/blast/optouts', a.tok)).json();
  assert.deepEqual([list.data.length, list.meta.total], [1, 1]);
  assert.equal((await call('GET', '/blast/optouts', b.tok)).json().meta.total, 0);
  assert.equal((await call('DELETE', `/blast/optouts/${add.json().data.id}`, b.tok)).statusCode, 404);
  assert.equal((await call('DELETE', `/blast/optouts/${add.json().data.id}`, a.tok)).statusCode, 200);
  assert.equal((await call('GET', '/blast/optouts', a.tok)).json().meta.total, 0);
  const actions = (await plat(`SELECT action FROM audit_logs WHERE tenant_id = $1 AND action LIKE 'blast.optout%' ORDER BY created_at`, [a.tenantId])).map((r: any) => r.action);
  assert.deepEqual(actions, ['blast.optout_added', 'blast.optout_removed']);
  // VIEWER: baca boleh, tulis ditolak
  await db.tx({ tenantId: a.tenantId }, (c: any) => c.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await call('GET', '/blast/optouts', a.tok)).statusCode, 200);
  assert.equal((await call('POST', '/blast/optouts', a.tok, { phone: '081200000000' })).statusCode, 403);
});

test('kampanye: penerima yang berhenti disaring saat dibuat, dilewati dispatcher, dan tidak ikut kirim ulang kecuali dihapus dari daftar', { skip }, async () => {
  const a = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo {{name}}');
  await call('POST', '/blast/optouts', a.tok, { phone: '6281000000001' });
  const c1 = await create(a, sid, tp, ['6281000000001', '6281000000002', '6281000000003']);
  assert.deepEqual([c1.import.accepted, c1.import.opted_out, c1.total_recipients], [2, 1, 2]);
  // semua penerima berhenti => NO_RECIPIENTS
  const none = await call('POST', '/blast/campaigns', a.tok, { name: 'X', session_ids: [sid], template_ids: [tp], recipients: { manual: '6281000000001' } });
  assert.equal(none.json().error.code, 'NO_RECIPIENTS');

  // berhenti SETELAH kampanye dibuat: dispatcher melewati
  const c2 = await create(a, sid, tp, ['6281000000010', '6281000000011']);
  await call('POST', '/blast/optouts', a.tok, { phone: '6281000000010' });
  assert.equal((await call('POST', `/blast/campaigns/${c2.id}/start`, a.tok)).statusCode, 200);
  await dispatcher.runOnce();
  const rows = await recipients(a, c2.id);
  assert.deepEqual(rows.map((r: any) => [r.phone, r.status, r.error_code]), [['6281000000010', 'SKIPPED', 'OPTED_OUT'], ['6281000000011', 'QUEUED', null]]);
  assert.equal((await plat(`SELECT count(*)::int n FROM message_queue WHERE tenant_id = $1`, [a.tenantId]))[0].n, 1);
  // selesaikan job lalu kampanye selesai
  await plat(`UPDATE message_queue SET status = 'SENT', processing_expires_at = NULL WHERE tenant_id = $1`, [a.tenantId]);
  await dispatcher.runOnce();
  assert.equal((await call('GET', `/blast/campaigns/${c2.id}`, a.tok)).json().meta.campaign.status, 'COMPLETED');

  // kirim ulang: nomor yang masih berhenti tidak direset
  const nothing = await call('POST', `/blast/campaigns/${c2.id}/retry-failed`, a.tok, {});
  assert.equal(nothing.json().error.code, 'NOTHING_TO_RETRY');
  // dihapus dari daftar => ikut direset
  const id = (await call('GET', '/blast/optouts', a.tok)).json().data.find((o: any) => o.phone === '6281000000010').id;
  await call('DELETE', `/blast/optouts/${id}`, a.tok);
  const retry = await call('POST', `/blast/campaigns/${c2.id}/retry-failed`, a.tok, {});
  assert.equal(retry.statusCode, 200, retry.body); assert.equal(retry.json().data.retry.reset, 1);
});

test('catatan akhir pesan: disalin dari pengaturan, ditambahkan ke pesan terkirim, dibawa duplikat', { skip }, async () => {
  const a = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo');
  const s = (await call('GET', '/blast/settings', a.tok)).json().data;
  const put = await call('PUT', '/blast/settings', a.tok, { ...s, updated_at: undefined, optout_hint: 'Balas STOP untuk berhenti' });
  assert.equal(put.statusCode, 200, put.body); assert.equal(put.json().data.optout_hint, 'Balas STOP untuk berhenti');
  assert.deepEqual(put.json().data.optout_keywords, ['STOP', 'BERHENTI', 'UNSUBSCRIBE']);
  const c1 = await create(a, sid, tp, ['6281000000021']);
  assert.equal(c1.optout_hint, 'Balas STOP untuk berhenti');
  await call('POST', `/blast/campaigns/${c1.id}/start`, a.tok); await dispatcher.runOnce();
  const text = (await plat(`SELECT payload->>'text' AS t FROM message_queue WHERE tenant_id = $1`, [a.tenantId]))[0].t;
  assert.equal(text, 'Halo\n\nBalas STOP untuk berhenti');
  const c2 = await create(a, sid, tp, ['6281000000022'], { optout_hint: null });
  assert.equal(c2.optout_hint, null);
  const dup = (await call('POST', `/blast/campaigns/${c1.id}/duplicate`, a.tok, {})).json().data;
  assert.equal(dup.optout_hint, 'Balas STOP untuk berhenti');
  assert.equal((await call('PUT', '/blast/settings', a.tok, { ...s, updated_at: undefined, optout_keywords: [] })).statusCode, 400);
});
