import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting fase 2 (ADR-069): template, pengaturan, proteksi media, audit, izin, isolasi tenant.
process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createSessionService } = await import('../src/modules/sessions/sessions.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { createBlastService } = await import('../src/modules/blast/blast.service.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');
const U = await import('../src/modules/blast/blast.util.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blast-'));
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const identity = skip ? (null as any) : createIdentityService(db);
const sessions = skip ? (null as any) : createSessionService(db, { crypto: cr });
const app = skip ? (null as any) : buildApp({
  identity, sessions, media: createMediaService(db, { storage: createMediaStorage(dir) }), blast: createBlastService(db), checkDb: async () => true,
  apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
} as any);
after(async () => { await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0;
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 0x41)]);
const bearer = (tok: string) => ({ authorization: `Bearer ${tok}` });
const call = (method: string, url: string, tok: string, payload?: object) => app.inject({ method, url: `/api/v1${url}`, headers: bearer(tok), ...(payload ? { payload } : {}) });
async function tenant() {
  const r = await identity.register({ email: `bl${++n}@x.test`, password: 'correct-horse-battery', tenantName: `Blast ${n}` });
  return { tok: r.accessToken as string, tenantId: r.tenant.id as string };
}
const upload = async (tok: string) => (await app.inject({ method: 'POST', url: `/api/v1/media?filename=a${++n}.png`, headers: { ...bearer(tok), 'content-type': 'application/octet-stream' }, payload: PNG })).json().data.id as string;
const session = async (x: { tenantId: string }) => (await sessions.create({ type: 'user', tenantId: x.tenantId, userId: (await db.tx({ platform: true }, (c: any) => c.query('SELECT user_id FROM tenant_memberships WHERE tenant_id = $1', [x.tenantId]))).rows[0].user_id, role: 'OWNER' }, { name: `s${++n}`, autoConnect: false })).id as string;
const audit = async (tenantId: string) => (await db.tx({ platform: true }, (c: any) => c.query(`SELECT action, target_type, target_id, details FROM audit_logs WHERE tenant_id = $1 AND action LIKE 'blast.%' ORDER BY id`, [tenantId]))).rows;
const settingsBody = (o: Record<string, unknown> = {}) => ({
  session_ids: [], template_ids: [], sender_strategy: 'ROUND_ROBIN', delay_min_sec: 10, delay_max_sec: 60, max_per_session_per_day: 100,
  max_recipients_per_campaign: 200, quiet_hours_enabled: true, send_window_start: '08:00', send_window_end: '20:00', timezone: 'Asia/Jakarta', ...o,
});

test('template: buat TEXT dan MEDIA, daftar, ubah, hapus; aturan jenis ditegakkan', { skip }, async () => {
  const a = await tenant();
  const text = await call('POST', '/blast/templates', a.tok, { name: 'Sapaan', message_type: 'TEXT', body: 'Halo {{name}}' });
  assert.equal(text.statusCode, 201);
  const tp = text.json().data;
  assert.deepEqual([tp.name, tp.message_type, tp.body, tp.media_id, tp.is_active], ['Sapaan', 'TEXT', 'Halo {{name}}', null, true]);
  const mid = await upload(a.tok);
  const med = (await call('POST', '/blast/templates', a.tok, { name: 'Brosur', message_type: 'MEDIA', media_id: mid, body: 'Lihat brosur' })).json().data;
  assert.deepEqual([med.message_type, med.media_id, med.body], ['MEDIA', mid, 'Lihat brosur']);
  const list = (await call('GET', '/blast/templates', a.tok)).json();
  assert.deepEqual([list.meta.total, list.data.map((x: any) => x.name)], [2, ['Brosur', 'Sapaan']]);
  // aturan jenis
  for (const bad of [
    { name: 'x', message_type: 'TEXT' }, { name: 'x', message_type: 'TEXT', body: '   ' }, { name: 'x', message_type: 'TEXT', body: 'b', media_id: mid },
    { name: 'x', message_type: 'MEDIA' }, { name: '', message_type: 'TEXT', body: 'b' }, { name: 'x', message_type: 'TEXT', body: 'b'.repeat(4097) }, { name: 'x', message_type: 'TEXT', body: 'b', asing: 1 },
  ]) assert.equal((await call('POST', '/blast/templates', a.tok, bad)).statusCode, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await call('POST', '/blast/templates', a.tok, { name: 'x', message_type: 'MEDIA', media_id: crypto.randomUUID() })).json().error.code, 'MEDIA_NOT_FOUND');
  // ubah
  const up = (await call('PATCH', `/blast/templates/${tp.id}`, a.tok, { name: 'Sapaan baru', is_active: false })).json().data;
  assert.deepEqual([up.name, up.is_active, up.body], ['Sapaan baru', false, 'Halo {{name}}']);
  assert.equal((await call('PATCH', `/blast/templates/${tp.id}`, a.tok, { body: null })).statusCode, 400, 'TEXT tidak boleh tanpa body');
  assert.equal((await call('PATCH', `/blast/templates/${tp.id}`, a.tok, { media_id: mid })).statusCode, 400, 'TEXT tidak boleh bermedia');
  assert.equal((await call('PATCH', `/blast/templates/${med.id}`, a.tok, { media_id: null })).statusCode, 400, 'MEDIA tidak boleh tanpa media');
  assert.equal((await call('PATCH', `/blast/templates/${med.id}`, a.tok, { body: null })).json().data.body, null, 'keterangan MEDIA boleh dikosongkan');
  assert.equal((await call('PATCH', `/blast/templates/${tp.id}`, a.tok, {})).statusCode, 400);
  assert.equal((await call('PATCH', `/blast/templates/${crypto.randomUUID()}`, a.tok, { name: 'x' })).statusCode, 404);
  // hapus
  assert.deepEqual((await call('DELETE', `/blast/templates/${tp.id}`, a.tok)).json().data, { id: tp.id, deleted: true });
  assert.equal((await call('DELETE', `/blast/templates/${tp.id}`, a.tok)).statusCode, 404);
  assert.deepEqual((await audit(a.tenantId)).map((r: any) => r.action), ['blast.template_created', 'blast.template_created', 'blast.template_updated', 'blast.template_updated', 'blast.template_deleted']);
});

test('media yang dipakai template tidak bisa dihapus (409 MEDIA_IN_USE) sampai templatenya dihapus', { skip }, async () => {
  const a = await tenant(); const mid = await upload(a.tok);
  const tpl = (await call('POST', '/blast/templates', a.tok, { name: 'Gambar', message_type: 'MEDIA', media_id: mid })).json().data;
  const del = await call('DELETE', `/media/${mid}`, a.tok);
  assert.deepEqual([del.statusCode, del.json().error.code], [409, 'MEDIA_IN_USE']);
  assert.equal((await call('DELETE', `/blast/templates/${tpl.id}`, a.tok)).statusCode, 200);
  assert.equal((await call('DELETE', `/media/${mid}`, a.tok)).statusCode, 200);
});

test('pengaturan: bawaan, simpan, ganti, batas, kepemilikan sesi dan template, hapus template melepasnya', { skip }, async () => {
  const a = await tenant(); const b = await tenant();
  const d = (await call('GET', '/blast/settings', a.tok)).json().data;
  assert.deepEqual([d.session_ids, d.template_ids, d.sender_strategy, d.delay_min_sec, d.delay_max_sec, d.max_per_session_per_day, d.max_recipients_per_campaign, d.quiet_hours_enabled, d.send_window_start, d.send_window_end, d.timezone, d.updated_at],
    [[], [], 'ROUND_ROBIN', 10, 60, 100, 200, true, '08:00', '20:00', 'Asia/Jakarta', null]);
  const sid = await session(a); const tpl = (await call('POST', '/blast/templates', a.tok, { name: 'T', message_type: 'TEXT', body: 'Halo' })).json().data.id;
  const put = await call('PUT', '/blast/settings', a.tok, settingsBody({ session_ids: [sid], template_ids: [tpl], sender_strategy: 'RANDOM', delay_min_sec: 15, delay_max_sec: 45, send_window_start: '09:00' }));
  assert.equal(put.statusCode, 200);
  const g = (await call('GET', '/blast/settings', a.tok)).json().data;
  assert.deepEqual([g.session_ids, g.template_ids, g.sender_strategy, g.delay_min_sec, g.delay_max_sec, g.send_window_start], [[sid], [tpl], 'RANDOM', 15, 45, '09:00']);
  assert.ok(g.updated_at);
  // batas
  for (const bad of [{ delay_min_sec: 9 }, { delay_min_sec: 30, delay_max_sec: 20 }, { delay_max_sec: 3601 }, { max_per_session_per_day: 0 }, { max_per_session_per_day: 1001 },
    { max_recipients_per_campaign: 2001 }, { send_window_start: '8:00' }, { send_window_end: '24:00' }, { sender_strategy: 'ACAK' }, { session_ids: ['bukan-uuid'] }, { asing: true }])
    assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody(bad))).statusCode, 400, JSON.stringify(bad));
  assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody({ send_window_start: '08:00', send_window_end: '08:00' }))).statusCode, 400);
  assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody({ timezone: 'Mars/Olympus' }))).statusCode, 400);
  assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody({ timezone: 'Asia/Makassar' }))).statusCode, 200);
  // kepemilikan: sesi dan template tenant lain ditolak
  const foreignSession = await session(b); const foreignTpl = (await call('POST', '/blast/templates', b.tok, { name: 'B', message_type: 'TEXT', body: 'x' })).json().data.id;
  assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody({ session_ids: [foreignSession] }))).json().error.code, 'SESSION_NOT_FOUND');
  assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody({ template_ids: [foreignTpl] }))).json().error.code, 'TEMPLATE_NOT_FOUND');
  // menghapus template melepasnya dari pengaturan tersimpan
  await call('PUT', '/blast/settings', a.tok, settingsBody({ session_ids: [sid], template_ids: [tpl] }));
  await call('DELETE', `/blast/templates/${tpl}`, a.tok);
  assert.deepEqual((await call('GET', '/blast/settings', a.tok)).json().data.template_ids, []);
  // audit tanpa isi pesan
  const rows = await audit(a.tenantId);
  assert.ok(rows.some((r: any) => r.action === 'blast.settings_updated' && r.target_type === 'blast_settings'));
  assert.ok(!JSON.stringify(rows).includes('Halo'), 'isi template tidak boleh masuk audit');
});

test('izin: VIEWER hanya membaca; API key sesuai scope; tenant lain tidak melihat data', { skip }, async () => {
  const a = await tenant(); const b = await tenant();
  const tpl = (await call('POST', '/blast/templates', a.tok, { name: 'Rahasia A', message_type: 'TEXT', body: 'x' })).json().data;
  assert.equal((await call('GET', '/blast/templates', b.tok)).json().meta.total, 0);
  assert.equal((await call('PATCH', `/blast/templates/${tpl.id}`, b.tok, { name: 'x' })).statusCode, 404);
  assert.equal((await call('DELETE', `/blast/templates/${tpl.id}`, b.tok)).statusCode, 404);
  const key = async (scopes: string[]) => (await call('POST', '/api-keys', a.tok, { name: 'k' + ++n, scopes })).json().data.key as string;
  const withKey = (k: string, method: string, url: string, payload?: object) => app.inject({ method, url: `/api/v1${url}`, headers: { 'x-api-key': k }, ...(payload ? { payload } : {}) });
  const ro = await key(['messages:read']), rw = await key(['messages:send']);
  assert.equal((await withKey(ro, 'GET', '/blast/templates')).statusCode, 200);
  assert.equal((await withKey(ro, 'POST', '/blast/templates', { name: 'x', message_type: 'TEXT', body: 'x' })).statusCode, 403);
  assert.equal((await withKey(ro, 'PUT', '/blast/settings', settingsBody())).statusCode, 403);
  const made = await withKey(rw, 'POST', '/blast/templates', { name: 'Lewat API', message_type: 'TEXT', body: 'x' });
  assert.equal(made.statusCode, 201);
  const entry = (await audit(a.tenantId)).find((r: any) => r.target_id === made.json().data.id);
  assert.equal(entry.action, 'blast.template_created');
  await db.tx({ tenantId: a.tenantId }, (c: any) => c.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await call('GET', '/blast/templates', a.tok)).statusCode, 200);
  assert.equal((await call('GET', '/blast/settings', a.tok)).statusCode, 200);
  assert.equal((await call('POST', '/blast/templates', a.tok, { name: 'x', message_type: 'TEXT', body: 'x' })).statusCode, 403);
  assert.equal((await call('PUT', '/blast/settings', a.tok, settingsBody())).statusCode, 403);
  assert.equal((await call('DELETE', `/blast/templates/${tpl.id}`, a.tok)).statusCode, 403);
});

test('util: jendela jam kirim (termasuk lewat tengah malam), kunci hari, nomor, impor manual, render template', () => {
  const w = (iso: string, o: object = {}) => U.inSendWindow(new Date(iso), { quiet_hours_enabled: true, send_window_start: '08:00', send_window_end: '20:00', timezone: 'Asia/Jakarta', ...o });
  assert.equal(w('2026-12-20T01:00:00Z'), true);   // 08:00 WIB tepat: masuk
  assert.equal(w('2026-12-20T00:59:00Z'), false);  // 07:59 WIB
  assert.equal(w('2026-12-20T12:59:00Z'), true);   // 19:59 WIB
  assert.equal(w('2026-12-20T13:00:00Z'), false);  // 20:00 WIB tepat: keluar
  assert.equal(w('2026-12-20T13:00:00Z', { quiet_hours_enabled: false }), true);
  assert.equal(w('2026-12-20T16:00:00Z', { send_window_start: '20:00', send_window_end: '06:00' }), true);  // 23:00 WIB
  assert.equal(w('2026-12-20T22:00:00Z', { send_window_start: '20:00', send_window_end: '06:00' }), true);  // 05:00 WIB
  assert.equal(w('2026-12-20T05:00:00Z', { send_window_start: '20:00', send_window_end: '06:00' }), false); // 12:00 WIB
  assert.equal(w('2026-12-20T01:00:00Z', { timezone: 'Asia/Makassar' }), true); // 09:00 WITA
  assert.equal(U.dayKey(new Date('2026-12-20T17:30:00Z'), 'Asia/Jakarta'), '2026-12-21'); // lewat tengah malam WIB
  assert.equal(U.dayKey(new Date('2026-12-20T17:30:00Z'), 'UTC'), '2026-12-20');
  for (const [raw, want] of [['081234567890', '6281234567890'], ['+62 812-3456-7890', '6281234567890'], ['6281234567890', '6281234567890'], ['81234567890', '6281234567890'], ['0062812345678', '62812345678'],
    ['+1 (415) 555-0132', '14155550132'], ['123', null], ['abc', null], ['', null], ['0812345678901234567', null], ['62812 abc', null]] as const) assert.equal(U.normalizePhone(raw), want, raw);
  const m = U.parseManual('081234567890,Dewi Lestari\n 6281111111111 ; Budi\n\n0822-3333-4444\n0811111111, 0822222222\nbukan nomor\n+14155550132\tAmy');
  assert.deepEqual(m.items, [
    { phone: '6281234567890', name: 'Dewi Lestari' }, { phone: '6281111111111', name: 'Budi' }, { phone: '6282233334444', name: null },
    { phone: '62811111111', name: null }, { phone: '62822222222', name: null }, { phone: '14155550132', name: 'Amy' }]);
  assert.equal(m.invalid, 1);
  assert.equal(U.renderTemplate('Halo {{ Name }}, pesananmu {{phone}} siap.', { name: 'Dewi', phone: '6281' }), 'Halo Dewi, pesananmu 6281 siap.');
  assert.equal(U.renderTemplate('Halo {{name}}, apa kabar?', { name: null, phone: '6281' }), 'Halo, apa kabar?');
  assert.equal(U.renderTemplate('{{name}} selamat datang', { name: null, phone: '6281' }), 'selamat datang');
});

test('composeMessage menyusun isi pesan dari template dan penerima (Task 0)', () => {
  assert.equal(U.composeMessage({ body: 'Halo {{name}}' }, { contact_name: 'Budi', phone: '6281' }), 'Halo Budi');
  assert.equal(U.composeMessage({ body: null }, { contact_name: 'Budi', phone: '6281' }), '');
  assert.equal(U.composeMessage({ body: 'Halo {{name}}, apa kabar' }, { contact_name: null, phone: '6281' }), 'Halo, apa kabar');
});

test('expandSpintax: pilih satu alternatif per grup, variabel utuh, tak seimbang dibiarkan, kosong dirapikan (Task 10)', () => {
  const one = () => 1, zero = () => 0;
  assert.equal(U.expandSpintax('{halo|hai} {{name}}', one), 'hai {{name}}');
  assert.equal(U.composeMessage({ body: '{halo|hai} {{name}}' }, { contact_name: 'Budi', phone: '1' }, { rnd: one }), 'hai Budi');
  assert.equal(U.expandSpintax('{a|b', one), '{a|b');
  assert.equal(U.expandSpintax('a|b}', one), 'a|b}');
  assert.equal(U.expandSpintax('{a|}x', one), 'x');
  assert.equal(U.expandSpintax('Halo {|kak} Budi', zero), 'Halo Budi');
  assert.equal(U.expandSpintax('{{a|b}}', one), '{{a|b}}'); // kurung ganda bukan spintax
  assert.equal(U.expandSpintax('{{name}}', one), '{{name}}');
  assert.equal(U.expandSpintax('tanpa grup {x}', one), 'tanpa grup {x}'); // tanpa | bukan spintax
  assert.equal(U.expandSpintax('{a|b} dan {c|d}', (n) => n - 1), 'b dan d');
  // nama penerima tidak ditafsirkan sebagai spintax
  assert.equal(U.composeMessage({ body: 'Halo {{name}}' }, { contact_name: '{x|y}', phone: '1' }, { rnd: one }), 'Halo {x|y}');
  // tanpa rnd (mis. pratinjau lama): isi tidak diubah
  assert.equal(U.composeMessage({ body: '{a|b}' }, { contact_name: null, phone: '1' }), '{a|b}');
  assert.deepEqual(U.spintaxStats('{a|b|c} {d|e} {f}'), { groups: 2, maxOptions: 3 });
});

test('toCsv: kutip, BOM, CRLF, dan netralisasi rumus spreadsheet (Task 3)', () => {
  const csv = U.toCsv([['nomor', 'nama'], ['=1+1', 'a,b'], ['+62', 'x"y'], ['-1', 'l1\nl2'], ['@SUM(A1)', ' ok'], ['\tTab', 'biasa']]);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.equal(csv.slice(1), 'nomor,nama\r\n\'=1+1,"a,b"\r\n\'+62,"x""y"\r\n\'-1,"l1\nl2"\r\n\'@SUM(A1), ok\r\n\'\tTab,biasa\r\n');
  assert.equal(U.csvFilenameSlug('Promo Akhir Bulan! 😀 (v2)'), 'promo-akhir-bulan-v2');
  assert.equal(U.csvFilenameSlug('😀'), 'kampanye');
});

test('parseCsv: BOM, pemisah otomatis, header berbeda, kutipan, tanpa header, baris tidak valid (Task 5)', () => {
  const a = U.parseCsv('\uFEFFNomor;Nama\r\n0812-2222-3333;Dewi\r\n081222233334;Andi\r\n\r\n');
  assert.deepEqual(a, { items: [{ phone: '6281222223333', name: 'Dewi' }, { phone: '6281222233334', name: 'Andi' }], invalid: 0, delimiter: ';' });
  const b = U.parseCsv('phone,name\n081200000001,"Budi, S.Kom"\n081200000002,"Si ""Bos"""\n"081200000003","Baris\nbaru"\n');
  assert.deepEqual(b.items.map((x) => x.name), ['Budi, S.Kom', 'Si "Bos"', 'Baris\nbaru']);
  assert.equal(b.delimiter, ',');
  const c = U.parseCsv('0811111111,Ani\nbukan nomor,X\n0822222222\n');
  assert.deepEqual([c.items.length, c.invalid, c.items[1]!.name], [2, 1, null]);
  const d = U.parseCsv('Nama\tHP\nIta\t0833333333\n');
  assert.deepEqual([d.delimiter, d.items], ['\t', [{ phone: '62833333333', name: 'Ita' }]]);
  assert.deepEqual(U.parseCsv(''), { items: [], invalid: 0, delimiter: ',' });
  assert.deepEqual(U.parseCsv('no_hp\n0844444444').items, [{ phone: '62844444444', name: null }]);
  const big = U.parseCsv(Array.from({ length: 5000 }, (_, i) => `0813${String(10000000 + i)}`).join('\n'));
  assert.equal(big.items.length, 5000);
});
