import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Blasting fase 3 (ADR-069): kampanye dan dispatcher. Jam dan acak disuntik; antrean pesan diperiksa langsung (tanpa engine WhatsApp).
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
const { createBlastDispatcher, BLAST_PRIORITY } = await import('../src/modules/engine/blast-dispatcher.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blastc-'));
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
let clock = new Date('2026-12-21T03:00:00Z'); // 10:00 WIB: di dalam jam operasional
const now = () => clock;
const advance = (sec: number) => { clock = new Date(clock.getTime() + sec * 1000); };
const identity = skip ? (null as any) : createIdentityService(db);
const sessions = skip ? (null as any) : createSessionService(db, { crypto: cr });
const messages = skip ? (null as any) : createMessageService(db);
const app = skip ? (null as any) : buildApp({
  identity, sessions, media: createMediaService(db, { storage: createMediaStorage(dir) }), messages, blast: createBlastService(db, { now }), checkDb: async () => true,
  apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
} as any);
let pick = (n: number) => 0; // acak terkendali: selalu indeks 0 kecuali diubah tes
const logs: any[] = [];
const dispatcher = skip ? (null as any) : createBlastDispatcher({ db, messages, now, randomInt: (n) => pick(n), log: { info: (o) => logs.push(o), warn: () => {}, error: (o) => { console.error('LOG ERROR', o); } } });
after(async () => { await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0;
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 0x41)]);
const plat = async (sql: string, args: unknown[] = []) => (await db.tx({ platform: true }, (c: any) => c.query(sql, args))).rows;
const call = (method: string, url: string, tok: string, payload?: object) => app.inject({ method, url: `/api/v1${url}`, headers: { authorization: `Bearer ${tok}` }, ...(payload ? { payload } : {}) });
async function tenant() {
  const r = await identity.register({ email: `bc${++n}@x.test`, password: 'correct-horse-battery', tenantName: `BC ${n}` });
  const userId = (await plat('SELECT user_id FROM tenant_memberships WHERE tenant_id = $1', [r.tenant.id]))[0].user_id as string;
  return { tok: r.accessToken as string, tenantId: r.tenant.id as string, userId };
}
const session = async (x: { tenantId: string; userId: string }, status = 'CONNECTED') => {
  const s = await sessions.create({ type: 'user', tenantId: x.tenantId, userId: x.userId, role: 'OWNER' }, { name: `s${++n}`, autoConnect: false });
  await setSession(s.id, status); return s.id as string;
};
const setSession = (id: string, status: string) => plat(`UPDATE wa_sessions SET status = $2, desired_state = 'CONNECTED' WHERE id = $1`, [id, status]);
const tpl = async (x: { tok: string }, body: string) => (await call('POST', '/blast/templates', x.tok, { name: `T${++n}`, message_type: 'TEXT', body })).json().data.id as string;
const campaignBody = (sessionIds: string[], templateIds: string[], o: Record<string, unknown> = {}) => ({
  name: 'Promo', session_ids: sessionIds, template_ids: templateIds, delay_min_sec: 10, delay_max_sec: 10, quiet_hours_enabled: true, ...o,
});
const create = async (x: { tok: string }, sessionIds: string[], templateIds: string[], recipients: object, o: Record<string, unknown> = {}) => {
  const r = await call('POST', '/blast/campaigns', x.tok, { ...campaignBody(sessionIds, templateIds, o), recipients });
  assert.equal(r.statusCode, 201, r.body); return r.json().data;
};
const start = (x: { tok: string }, id: string) => call('POST', `/blast/campaigns/${id}/start`, x.tok);
const campaign = async (x: { tok: string }, id: string) => (await call('GET', `/blast/campaigns/${id}`, x.tok)).json();
const queue = (campaignId: string) => plat(`SELECT q.*, r.phone FROM blast_recipients r JOIN message_queue q ON q.id = r.queue_job_id WHERE r.campaign_id = $1 ORDER BY r.seq`, [campaignId]);
const finish = (campaignId: string, status: string, code?: string) => plat(`UPDATE message_queue SET status = $2, last_error_code = $3, processing_expires_at = NULL WHERE id IN (SELECT queue_job_id FROM blast_recipients WHERE campaign_id = $1 AND queue_job_id IS NOT NULL)`, [campaignId, status, code ?? null]);
const reset = () => plat(`UPDATE blast_campaigns SET status = 'CANCELLED' WHERE status = 'RUNNING'`);
const manual = (lines: string[]) => ({ manual: lines.join('\n') });

test('buat kampanye: impor penerima (manual, kontak, duplikat, tidak valid, batas), nama kontak tersimpan, LID dilewati, snapshot pengaturan', { skip }, async () => {
  const a = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo {{name}}');
  // kontak tersimpan: satu dari chat 1:1, satu anggota grup bernomor, satu anggota grup hanya-LID
  await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone, display_name, last_message_at) VALUES ($1,$2,'6281000000001@s.whatsapp.net','6281000000001','Siti',now())`, [a.tenantId, sid]);
  const g = (await plat(`INSERT INTO wa_groups (tenant_id, session_id, group_jid, subject, enabled) VALUES ($1,$2,'120363@g.us','Tim',true) RETURNING id`, [a.tenantId, sid]))[0].id;
  await plat(`INSERT INTO wa_group_members (tenant_id, session_id, group_id, member_jid, phone, name) VALUES ($1,$2,$3,'6281000000002@s.whatsapp.net','6281000000002','Budi')`, [a.tenantId, sid, g]);
  await plat(`INSERT INTO wa_group_members (tenant_id, session_id, group_id, member_jid, lid_jid) VALUES ($1,$2,$3,'999@lid','999@lid')`, [a.tenantId, sid, g]);

  const all = await create(a, [sid], [tp], { all_contacts: true });
  assert.deepEqual(all.import, { accepted: 2, duplicates: 0, invalid: 0, skipped_lid_only: 1, over_limit: 0, opted_out: 0, groups_skipped: 0 });
  assert.deepEqual([all.status, all.total_recipients, all.pause_reason, all.in_send_window], ['DRAFT', 2, null, true]);

  const mixed = await create(a, [sid], [tp], { contacts: ['081000000001', '6281000000001'], ...manual(['0812-2222-3333,Dewi', '6281000000002', 'bukan nomor', '081222233334; Andi']) });
  assert.deepEqual(mixed.import, { accepted: 4, duplicates: 1, invalid: 1, skipped_lid_only: 0, over_limit: 0, opted_out: 0, groups_skipped: 0 });
  const rec = (await campaign(a, mixed.id)).data;
  assert.deepEqual(rec.map((r: any) => [r.phone, r.name, r.status]), [
    ['6281000000001', 'Siti', 'PENDING'], ['6281222223333', 'Dewi', 'PENDING'], ['6281000000002', 'Budi', 'PENDING'], ['6281222233334', 'Andi', 'PENDING']]);

  const capped = await create(a, [sid], [tp], manual(['0811111111', '0822222222', '0833333333']), { max_send_limit: 2 });
  assert.deepEqual([capped.import.accepted, capped.import.over_limit, capped.max_send_limit], [2, 1, 2]);

  // aturan dan galat
  const post = (b: object) => call('POST', '/blast/campaigns', a.tok, b);
  assert.equal((await post({ ...campaignBody([sid], [tp]), recipients: manual(['abc']) })).json().error.code, 'NO_RECIPIENTS');
  assert.equal((await post({ ...campaignBody([], [tp]), recipients: manual(['0811111111']) })).json().error.code, 'NO_SENDER_SESSION');
  assert.equal((await post({ ...campaignBody([sid], []), recipients: manual(['0811111111']) })).json().error.code, 'NO_TEMPLATE');
  assert.equal((await post({ ...campaignBody([crypto.randomUUID()], [tp]), recipients: manual(['0811111111']) })).json().error.code, 'SESSION_NOT_FOUND');
  assert.equal((await post({ ...campaignBody([sid], [tp], { delay_min_sec: 5 }), recipients: manual(['0811111111']) })).statusCode, 400);
  assert.equal((await post({ ...campaignBody([sid], [tp], { delay_min_sec: 30, delay_max_sec: 20 }), recipients: manual(['0811111111']) })).statusCode, 400);
  await call('PATCH', `/blast/templates/${tp}`, a.tok, { is_active: false });
  assert.equal((await post({ ...campaignBody([sid], [tp]), recipients: manual(['0811111111']) })).json().error.code, 'NO_TEMPLATE', 'semua template nonaktif');
  await call('PATCH', `/blast/templates/${tp}`, a.tok, { is_active: true });

  // tanpa isian: dipakai pengaturan tersimpan (snapshot); mengubah pengaturan sesudahnya tidak memengaruhi kampanye
  await call('PUT', '/blast/settings', a.tok, { session_ids: [sid], template_ids: [tp], sender_strategy: 'RANDOM', delay_min_sec: 20, delay_max_sec: 40, max_per_session_per_day: 7, max_recipients_per_campaign: 50,
    quiet_hours_enabled: false, send_window_start: '09:00', send_window_end: '17:00', timezone: 'Asia/Makassar' });
  const snap = (await call('POST', '/blast/campaigns', a.tok, { name: 'Dari pengaturan', recipients: manual(['0811111111']) })).json().data;
  assert.deepEqual([snap.session_ids, snap.template_ids, snap.sender_strategy, snap.delay_min_sec, snap.delay_max_sec, snap.max_per_session_per_day, snap.max_send_limit, snap.quiet_hours_enabled, snap.send_window_start, snap.timezone],
    [[sid], [tp], 'RANDOM', 20, 40, 7, 50, false, '09:00', 'Asia/Makassar']);
  await call('PUT', '/blast/settings', a.tok, { session_ids: [], template_ids: [], sender_strategy: 'ROUND_ROBIN', delay_min_sec: 10, delay_max_sec: 60, max_per_session_per_day: 100, max_recipients_per_campaign: 200,
    quiet_hours_enabled: true, send_window_start: '08:00', send_window_end: '20:00', timezone: 'Asia/Jakarta' });
  const again = (await call('GET', '/blast/campaigns', a.tok)).json();
  assert.equal(again.data.find((c: any) => c.id === snap.id).delay_min_sec, 20);
  assert.equal(again.meta.total, 4);
});

test('daur hidup: start butuh sesi tersambung; jeda, lanjut, batal; transisi tidak sah ditolak; batal mengabaikan penerima belum diproses', { skip }, async () => {
  const a = await tenant(); const sid = await session(a, 'DISCONNECTED'); const tp = await tpl(a, 'Halo');
  const c = await create(a, [sid], [tp], manual(['0811111111', '0822222222', '0833333333']));
  assert.equal((await start(a, c.id)).json().error.code, 'NO_CONNECTED_SESSION');
  assert.equal((await call('POST', `/blast/campaigns/${c.id}/pause`, a.tok)).json().error.code, 'INVALID_STATE');
  await setSession(sid, 'CONNECTED');
  const run = (await start(a, c.id)).json().data;
  assert.deepEqual([run.status, run.pause_reason, !!run.started_at], ['RUNNING', null, true]);
  assert.equal((await start(a, c.id)).json().error.code, 'INVALID_STATE');
  const paused = (await call('POST', `/blast/campaigns/${c.id}/pause`, a.tok)).json().data;
  assert.deepEqual([paused.status, paused.pause_reason], ['PAUSED', 'USER']);
  assert.equal((await start(a, c.id)).json().data.status, 'RUNNING');
  const cancelled = (await call('POST', `/blast/campaigns/${c.id}/cancel`, a.tok)).json().data;
  assert.deepEqual([cancelled.status, cancelled.skipped_count, cancelled.total_recipients, !!cancelled.completed_at], ['CANCELLED', 3, 3, true]);
  const d = await campaign(a, c.id);
  assert.deepEqual([...new Set(d.data.map((r: any) => r.status + ':' + r.error_code))], ['SKIPPED:CAMPAIGN_CANCELLED']);
  for (const act of ['start', 'pause', 'cancel']) assert.equal((await call('POST', `/blast/campaigns/${c.id}/${act}`, a.tok)).json().error.code, 'INVALID_STATE', act);
  assert.equal((await call('POST', `/blast/campaigns/${crypto.randomUUID()}/start`, a.tok)).statusCode, 404);
  assert.equal((await call('GET', `/blast/campaigns/${c.id}?status=SKIPPED&page_size=2`, a.tok)).json().meta.total, 3);
  assert.equal((await call('GET', `/blast/campaigns/${c.id}?status=SENT`, a.tok)).json().meta.total, 0);
  // template yang dipakai kampanye RUNNING/PAUSED tidak bisa dihapus; yang batal boleh
  const c2 = await create(a, [sid], [tp], manual(['0844444444'])); await start(a, c2.id);
  assert.equal((await call('DELETE', `/blast/templates/${tp}`, a.tok)).json().error.code, 'TEMPLATE_IN_USE');
  await call('POST', `/blast/campaigns/${c2.id}/cancel`, a.tok);
  assert.equal((await call('DELETE', `/blast/templates/${tp}`, a.tok)).statusCode, 200);
  assert.equal(logs.length, 0);
});

test('dispatcher: satu pesan per nomor per putaran, jeda acak, rotasi nomor, template acak, render nama, hasil antrean tersinkron, selesai', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a), s2 = await session(a);
  const t1 = await tpl(a, 'Halo {{name}}, ini T1'), t2 = await tpl(a, 'T2 untuk {{phone}}');
  const c = await create(a, [s1, s2], [t1, t2], manual(['081111111111,Ani', '082222222222', '083333333333,Cici', '084444444444', '085555555555,Eka']), { delay_min_sec: 10, delay_max_sec: 20 });
  await start(a, c.id);
  pick = (n) => 0; // template pertama, jeda minimal
  assert.equal(await dispatcher.runOnce(), 2);
  let q = await queue(c.id);
  assert.deepEqual(q.map((x: any) => [x.phone, x.session_id, x.status, x.priority, x.message_type]), [['6281111111111', s1, 'PENDING', BLAST_PRIORITY, 'text'], ['6282222222222', s2, 'PENDING', BLAST_PRIORITY, 'text']]);
  assert.equal(q[0].payload.text, 'Halo Ani, ini T1');
  assert.equal(q[1].payload.text, 'Halo, ini T1', 'nama kosong dirapikan');
  let d = await campaign(a, c.id);
  assert.deepEqual([d.meta.campaign.queued_count, d.data.filter((r: any) => r.status === 'QUEUED').length], [2, 2]);
  assert.equal(await dispatcher.runOnce(), 0, 'jeda belum lewat');
  advance(9); assert.equal(await dispatcher.runOnce(), 0);
  // putaran berikutnya: template kedua dipilih acak; rotasi lanjut dari nomor setelah yang terakhir (s1 lagi)
  pick = (n) => (n === 2 ? 1 : 0);
  advance(2); assert.equal(await dispatcher.runOnce(), 2);
  q = await queue(c.id);
  assert.deepEqual(q.slice(2).map((x: any) => [x.phone, x.session_id, x.payload.text]), [['6283333333333', s1, 'T2 untuk 6283333333333'], ['6284444444444', s2, 'T2 untuk 6284444444444']]);
  // hasil antrean: dua terkirim, satu gagal, satu belum
  await plat(`UPDATE message_queue SET status = 'SENT', processing_expires_at = NULL WHERE id = $1 OR id = $2`, [q[0].id, q[1].id]);
  await plat(`UPDATE message_queue SET status = 'FAILED', last_error_code = 'RECIPIENT_NOT_ON_WHATSAPP', processing_expires_at = NULL WHERE id = $1`, [q[2].id]);
  assert.equal(await dispatcher.runOnce(), 1);
  d = await campaign(a, c.id);
  assert.deepEqual([d.meta.campaign.sent_count, d.meta.campaign.failed_count, d.meta.campaign.queued_count, d.meta.campaign.status], [2, 1, 1, 'RUNNING']);
  assert.equal(d.data.find((r: any) => r.phone === '6283333333333').error_code, 'RECIPIENT_NOT_ON_WHATSAPP');
  // penerima terakhir, lalu semua selesai -> COMPLETED
  advance(25); assert.equal(await dispatcher.runOnce(), 1);
  await finish(c.id, 'DELIVERED'); await plat(`UPDATE message_queue SET status = 'FAILED', last_error_code = 'X' WHERE id = $1`, [q[2].id]);
  await dispatcher.runOnce();
  d = await campaign(a, c.id);
  assert.deepEqual([d.meta.campaign.status, d.meta.campaign.sent_count + d.meta.campaign.failed_count, d.meta.campaign.queued_count, !!d.meta.campaign.completed_at], ['COMPLETED', 5, 0, true]);
  assert.equal((await queue(c.id)).length, 5, 'tidak ada pesan ganda');
  assert.equal(await dispatcher.runOnce(), 0);
});

test('dispatcher: nomor pengirim acak (RANDOM) dan pemilihan nomor yang belum melewati jeda', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a), s2 = await session(a); const tp = await tpl(a, 'Halo');
  const c = await create(a, [s1, s2], [tp], manual(['081111111111', '082222222222', '083333333333']), { sender_strategy: 'RANDOM', delay_min_sec: 10, delay_max_sec: 10 });
  await start(a, c.id);
  pick = (n) => n - 1; // Fisher-Yates dengan j = i: urutan tidak berubah; hanya memastikan jalur RANDOM jalan
  assert.equal(await dispatcher.runOnce(), 2);
  assert.deepEqual((await queue(c.id)).map((x: any) => x.session_id).sort(), [s1, s2].sort());
  pick = () => 0;
  advance(11); assert.equal(await dispatcher.runOnce(), 1, 'tersisa satu penerima');
});

test('dispatcher: jam operasional menahan pengiriman tanpa mengubah status, lalu lanjut sendiri; zona waktu dihormati', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a); const tp = await tpl(a, 'Halo');
  const c = await create(a, [s1], [tp], manual(['081111111111', '082222222222']), { send_window_start: '08:00', send_window_end: '20:00', timezone: 'Asia/Jakarta', delay_min_sec: 10, delay_max_sec: 10 });
  await start(a, c.id);
  clock = new Date('2026-12-21T14:00:00Z'); // 21:00 WIB
  assert.equal(await dispatcher.runOnce(), 0);
  let v = (await campaign(a, c.id)).meta.campaign;
  assert.deepEqual([v.status, v.in_send_window, v.queued_count], ['RUNNING', false, 0]);
  clock = new Date('2026-12-21T01:00:00Z'); // 08:00 WIB
  assert.equal(await dispatcher.runOnce(), 1);
  v = (await campaign(a, c.id)).meta.campaign;
  assert.deepEqual([v.in_send_window, v.queued_count], [true, 1]);
  // kampanye tanpa jam operasional tetap jalan di tengah malam
  const c2 = await create(a, [s1], [tp], manual(['083333333333']), { quiet_hours_enabled: false });
  await start(a, c2.id); clock = new Date('2026-12-21T18:00:00Z');
  assert.equal(await dispatcher.runOnce(), 1);
  clock = new Date('2026-12-21T03:00:00Z');
});

test('dispatcher: batas harian per nomor menahan kampanye (tetap RUNNING) dan hari berikutnya melanjutkannya otomatis', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a); const tp = await tpl(a, 'Halo');
  clock = new Date('2026-12-21T03:00:00Z');
  const c = await create(a, [s1], [tp], manual(['081111111111', '082222222222', '083333333333']), { max_per_session_per_day: 2, delay_min_sec: 10, delay_max_sec: 10 });
  await start(a, c.id);
  assert.equal(await dispatcher.runOnce(), 1); advance(11);
  assert.equal(await dispatcher.runOnce(), 1); advance(11);
  assert.equal(await dispatcher.runOnce(), 0, 'batas tercapai: tidak ada yang dikirim');
  let v = (await campaign(a, c.id)).meta.campaign;
  assert.deepEqual([v.status, v.pause_reason, v.queued_count], ['RUNNING', null, 2]);
  assert.equal(await dispatcher.runOnce(), 0, 'masih hari yang sama');
  advance(24 * 3600); // hari berikutnya: lanjut sendiri tanpa start
  assert.equal(await dispatcher.runOnce(), 1);
  v = (await campaign(a, c.id)).meta.campaign;
  assert.equal(v.queued_count, 3);
  clock = new Date('2026-12-21T03:00:00Z');
});

test('dispatcher: semua nomor terputus menjeda kampanye; nomor yang sedang tersambung ulang tidak; nomor lain menggantikan yang putus', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a), s2 = await session(a); const tp = await tpl(a, 'Halo');
  const c = await create(a, [s1, s2], [tp], manual(['081111111111', '082222222222', '083333333333', '084444444444']), { delay_min_sec: 10, delay_max_sec: 10 });
  await start(a, c.id);
  await setSession(s1, 'DISCONNECTED');
  assert.equal(await dispatcher.runOnce(), 1, 'hanya s2 yang mengirim');
  assert.deepEqual((await queue(c.id)).map((x: any) => x.session_id), [s2]);
  await setSession(s2, 'RECONNECTING'); advance(11);
  assert.equal(await dispatcher.runOnce(), 0, 'tersambung ulang: tunggu');
  assert.equal((await campaign(a, c.id)).meta.campaign.status, 'RUNNING');
  await setSession(s2, 'DISCONNECTED');
  assert.equal(await dispatcher.runOnce(), 1);
  const v = (await campaign(a, c.id)).meta.campaign;
  assert.deepEqual([v.status, v.pause_reason], ['PAUSED', 'ALL_SESSIONS_DISCONNECTED']);
  assert.equal((await start(a, c.id)).json().error.code, 'NO_CONNECTED_SESSION');
  await setSession(s1, 'CONNECTED');
  assert.equal((await start(a, c.id)).json().data.status, 'RUNNING');
});

test('dispatcher: workspace ditangguhkan tidak dikirimi; template media dikirim sebagai media dengan keterangan; template nonaktif dilewati', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a);
  const mediaId = (await app.inject({ method: 'POST', url: `/api/v1/media?filename=brosur.png`, headers: { authorization: `Bearer ${a.tok}`, 'content-type': 'application/octet-stream' }, payload: PNG })).json().data.id;
  const tm = (await call('POST', '/blast/templates', a.tok, { name: 'Gambar', message_type: 'MEDIA', media_id: mediaId, body: 'Halo {{name}}, lihat ini' })).json().data.id;
  const off = await tpl(a, 'Template mati'); await call('PATCH', `/blast/templates/${off}`, a.tok, { is_active: false });
  const c = await create(a, [s1], [off, tm], manual(['081111111111,Rani']), { delay_min_sec: 10, delay_max_sec: 10 });
  await start(a, c.id);
  await plat(`UPDATE tenants SET status = 'SUSPENDED' WHERE id = $1`, [a.tenantId]);
  assert.equal(await dispatcher.runOnce(), 0);
  assert.equal((await queue(c.id)).length, 0);
  await plat(`UPDATE tenants SET status = 'ACTIVE' WHERE id = $1`, [a.tenantId]);
  pick = (n) => n - 1; // memilih template terakhir; yang nonaktif tak pernah ada di daftar
  assert.equal(await dispatcher.runOnce(), 1);
  pick = () => 0;
  const [j] = await queue(c.id);
  assert.deepEqual([j.message_type, j.payload.media_id, j.payload.caption], ['image', mediaId, 'Halo Rani, lihat ini']);
  const d = await campaign(a, c.id);
  assert.equal(d.data[0].assigned_template_id, tm);
  // media yang dipakai tidak dapat dihapus selama templatenya ada
  assert.equal((await call('DELETE', `/media/${mediaId}`, a.tok)).json().error.code, 'MEDIA_IN_USE');
});

test('dispatcher: pemulihan setelah terhenti di tengah (job sudah ada) memakai job yang sama, tidak ada pesan ganda', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a), s2 = await session(a); const tp = await tpl(a, 'Halo');
  const c = await create(a, [s1, s2], [tp], manual(['081111111111']), { delay_min_sec: 10, delay_max_sec: 10 });
  await start(a, c.id);
  const rec = (await plat('SELECT id FROM blast_recipients WHERE campaign_id = $1', [c.id]))[0].id;
  // percobaan sebelumnya mengantre lewat nomor dan teks yang berbeda lalu terhenti sebelum penerima ditandai
  const pre = await messages.send({ type: 'user', userId: a.userId, tenantId: a.tenantId, role: 'MEMBER' }, { sessionId: s2, to: '6281111111111', text: 'teks lain', priority: BLAST_PRIORITY, idempotencyKey: `blast:${c.id}:${rec}` });
  assert.equal(await dispatcher.runOnce(), 1);
  const rows = await plat(`SELECT queue_job_id, status FROM blast_recipients WHERE id = $1`, [rec]);
  assert.deepEqual([rows[0].queue_job_id, rows[0].status], [pre.job_id, 'QUEUED']);
  assert.equal((await plat('SELECT count(*)::int n FROM message_queue WHERE tenant_id = $1', [a.tenantId]))[0].n, 1);
});

test('izin dan isolasi kampanye: VIEWER hanya membaca, tenant lain tidak melihat', { skip }, async () => {
  const a = await tenant(); const b = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo');
  const c = await create(a, [sid], [tp], manual(['081111111111']));
  assert.equal((await call('GET', '/blast/campaigns', b.tok)).json().meta.total, 0);
  for (const [m, u] of [['GET', `/blast/campaigns/${c.id}`], ['POST', `/blast/campaigns/${c.id}/start`], ['POST', `/blast/campaigns/${c.id}/pause`], ['POST', `/blast/campaigns/${c.id}/cancel`]])
    assert.equal((await call(m, u, b.tok)).statusCode, 404, `${m} ${u}`);
  // kampanye dengan sesi atau template tenant lain ditolak
  const sb = await session(b); const tb = await tpl(b, 'B');
  assert.equal((await call('POST', '/blast/campaigns', a.tok, { ...campaignBody([sb], [tp]), recipients: manual(['0811111111']) })).json().error.code, 'SESSION_NOT_FOUND');
  assert.equal((await call('POST', '/blast/campaigns', a.tok, { ...campaignBody([sid], [tb]), recipients: manual(['0811111111']) })).json().error.code, 'TEMPLATE_NOT_FOUND');
  await db.tx({ tenantId: a.tenantId }, (cx: any) => cx.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await call('GET', `/blast/campaigns/${c.id}`, a.tok)).statusCode, 200);
  assert.equal((await call('GET', '/blast/campaigns', a.tok)).statusCode, 200);
  for (const [m, u] of [['POST', '/blast/campaigns'], ['POST', `/blast/campaigns/${c.id}/start`], ['POST', `/blast/campaigns/${c.id}/pause`], ['POST', `/blast/campaigns/${c.id}/cancel`]])
    assert.equal((await call(m, u, a.tok, m === 'POST' && u === '/blast/campaigns' ? { ...campaignBody([sid], [tp]), recipients: manual(['0811111111']) } : undefined)).statusCode, 403, `${m} ${u}`);
  const audit = await plat(`SELECT action FROM audit_logs WHERE tenant_id = $1 AND action LIKE 'blast.campaign%' ORDER BY id`, [a.tenantId]);
  assert.deepEqual(audit.map((r: any) => r.action), ['blast.campaign_created']);
});

test('batal: job antrean PENDING ikut dibatalkan (penerima SKIPPED); job yang sudah diklaim tidak ditarik dan mengikuti hasil antrean (AUD-001)', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a), s2 = await session(a), s3 = await session(a);
  const t1 = await tpl(a, 'Halo {{name}}');
  const c = await create(a, [s1, s2, s3], [t1], manual(['081111111111', '082222222222', '083333333333', '084444444444']));
  await start(a, c.id); pick = () => 0;
  assert.equal(await dispatcher.runOnce(), 3);
  const q = await queue(c.id);
  // satu job sudah diklaim engine (PROCESSING), dua masih PENDING, satu penerima belum diantrekan
  await plat(`UPDATE message_queue SET status = 'PROCESSING', processing_expires_at = now() + interval '5 minutes' WHERE id = $1`, [q[0].id]);
  const res = (await call('POST', `/blast/campaigns/${c.id}/cancel`, a.tok)).json().data;
  assert.equal(res.status, 'CANCELLED');
  const after = await queue(c.id);
  assert.deepEqual(after.map((x: any) => x.status), ['PROCESSING', 'CANCELLED', 'CANCELLED']);
  assert.equal(after[1].last_error_code, 'CANCELLED_BY_CLIENT');
  const d = await campaign(a, c.id);
  assert.deepEqual(d.data.map((r: any) => r.status), ['QUEUED', 'SKIPPED', 'SKIPPED', 'SKIPPED']);
  assert.deepEqual([d.meta.campaign.skipped_count, d.meta.campaign.queued_count], [3, 1]);
  // tidak ada pengantrean baru, dan job yang sudah diklaim tetap mengikuti hasilnya
  advance(60); assert.equal(await dispatcher.runOnce(), 0);
  await plat(`UPDATE message_queue SET status = 'SENT', processing_expires_at = NULL WHERE id = $1`, [q[0].id]);
  assert.equal(await dispatcher.runOnce(), 1);
  const d2 = await campaign(a, c.id);
  assert.deepEqual([d2.meta.campaign.status, d2.meta.campaign.sent_count, d2.meta.campaign.queued_count, d2.meta.campaign.skipped_count], ['CANCELLED', 1, 0, 3]);
  assert.equal((await queue(c.id)).length, 3, 'tidak ada job baru');
});

test('query dengan key asing ditolak 400 VALIDATION_ERROR di rute utama (AUD-002)', { skip }, async () => {
  const a = await tenant();
  for (const u of ['/blast/campaigns', '/blast/templates', '/sessions', '/messages', '/contacts', '/chats', '/media', '/api-keys', '/audit-logs', '/usage/summary', '/webhooks', '/team/members']) {
    const ok = await call('GET', u, a.tok); assert.notEqual(ok.statusCode, 400, `${u} tanpa key asing: ${ok.body}`);
    const r = await call('GET', `${u}?bogus_key=1`, a.tok);
    assert.equal(r.statusCode, 400, `${u}: ${r.body}`);
    assert.equal(r.json().error.code, 'VALIDATION_ERROR', u);
  }
});

test('ubah kampanye (PATCH): hanya DRAFT/PAUSED, validasi aturan, sesi/template tenant lain ditolak, VIEWER dan tenant lain ditolak, diaudit', { skip }, async () => {
  await reset();
  const a = await tenant(); const b = await tenant();
  const s1 = await session(a), s2 = await session(a); const t1 = await tpl(a, 'Halo'), t2 = await tpl(a, 'Hai');
  const c = await create(a, [s1], [t1], manual(['081111111111', '082222222222']));
  const patch = (tok: string, id: string, body: object) => call('PATCH', `/blast/campaigns/${id}`, tok, body);
  // DRAFT: ubah nama dan pengaturan; yang tidak dikirim tetap
  let r = await patch(a.tok, c.id, { name: 'Baru', session_ids: [s1, s2], template_ids: [t1, t2], delay_min_sec: 15, delay_max_sec: 30, sender_strategy: 'RANDOM' });
  assert.equal(r.statusCode, 200, r.body);
  let d = r.json().data;
  assert.deepEqual([d.name, d.session_ids, d.template_ids, d.delay_min_sec, d.delay_max_sec, d.sender_strategy, d.max_per_session_per_day], ['Baru', [s1, s2], [t1, t2], 15, 30, 'RANDOM', c.max_per_session_per_day]);
  assert.equal((await campaign(a, c.id)).meta.campaign.total_recipients, 2, 'penerima tidak berubah');
  // validasi: body kosong, key asing, jeda min > maks, jeda < 10, sesi/template tenant lain, daftar kosong
  assert.equal((await patch(a.tok, c.id, {})).statusCode, 400);
  assert.equal((await patch(a.tok, c.id, { status: 'RUNNING' })).statusCode, 400);
  assert.ok([400, 422].includes((await patch(a.tok, c.id, { delay_min_sec: 40 })).statusCode), 'min > maks ditolak');
  assert.equal((await patch(a.tok, c.id, { delay_min_sec: 5 })).statusCode, 400);
  const sb = await session(b); const tb = await tpl(b, 'B');
  assert.equal((await patch(a.tok, c.id, { session_ids: [sb] })).json().error.code, 'SESSION_NOT_FOUND');
  assert.equal((await patch(a.tok, c.id, { template_ids: [tb] })).json().error.code, 'TEMPLATE_NOT_FOUND');
  assert.equal((await patch(a.tok, c.id, { session_ids: [] })).json().error.code, 'NO_SENDER_SESSION');
  assert.equal((await patch(a.tok, c.id, { template_ids: [] })).json().error.code, 'NO_TEMPLATE');
  // tenant lain: 404
  assert.equal((await patch(b.tok, c.id, { name: 'X' })).statusCode, 404);
  // RUNNING: ditolak; PAUSED: boleh; CANCELLED: ditolak
  await start(a, c.id); pick = () => 0;
  assert.equal((await patch(a.tok, c.id, { name: 'X' })).json().error.code, 'INVALID_STATE');
  await call('POST', `/blast/campaigns/${c.id}/pause`, a.tok);
  assert.equal((await patch(a.tok, c.id, { max_per_session_per_day: 5 })).json().data.max_per_session_per_day, 5);
  // sesi baru yang ditambahkan saat PAUSED ikut dipakai dispatcher setelah dilanjutkan
  await patch(a.tok, c.id, { session_ids: [s2] });
  await start(a, c.id); assert.equal(await dispatcher.runOnce(), 1);
  assert.equal((await queue(c.id))[0].session_id, s2);
  await call('POST', `/blast/campaigns/${c.id}/cancel`, a.tok);
  assert.equal((await patch(a.tok, c.id, { name: 'X' })).json().error.code, 'INVALID_STATE');
  // VIEWER ditolak, audit tercatat
  const c2 = await create(a, [s1], [t1], manual(['083333333333']));
  await db.tx({ tenantId: a.tenantId }, (cx: any) => cx.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await patch(a.tok, c2.id, { name: 'X' })).statusCode, 403);
  assert.equal((await call('DELETE', `/blast/campaigns/${c2.id}`, a.tok)).statusCode, 403);
  const audit = await plat(`SELECT action FROM audit_logs WHERE tenant_id = $1 AND action = 'blast.campaign_updated'`, [a.tenantId]);
  assert.equal(audit.length, 3);
});

test('hapus kampanye (DELETE): RUNNING ditolak; penerima ikut terhapus; job PENDING dibatalkan; tenant lain 404; diaudit', { skip }, async () => {
  await reset();
  const a = await tenant(); const b = await tenant();
  const s1 = await session(a); const t1 = await tpl(a, 'Halo');
  const del = (tok: string, id: string) => call('DELETE', `/blast/campaigns/${id}`, tok);
  const c = await create(a, [s1], [t1], manual(['081111111111', '082222222222']));
  assert.equal((await del(b.tok, c.id)).statusCode, 404);
  await start(a, c.id); pick = () => 0;
  assert.equal(await dispatcher.runOnce(), 1);
  const jobId = (await queue(c.id))[0].id;
  assert.equal((await del(a.tok, c.id)).json().error.code, 'INVALID_STATE');
  await call('POST', `/blast/campaigns/${c.id}/pause`, a.tok);
  const r = await del(a.tok, c.id);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().data, { id: c.id, deleted: true });
  assert.equal((await call('GET', `/blast/campaigns/${c.id}`, a.tok)).statusCode, 404);
  assert.equal((await plat('SELECT count(*)::int n FROM blast_recipients WHERE campaign_id = $1', [c.id]))[0].n, 0);
  const job = (await plat('SELECT status, last_error_code FROM message_queue WHERE id = $1', [jobId]))[0];
  assert.deepEqual([job.status, job.last_error_code], ['CANCELLED', 'CANCELLED_BY_CLIENT'], 'job PENDING tidak boleh terkirim setelah kampanye dihapus');
  assert.equal(await dispatcher.runOnce(), 0);
  assert.equal((await del(a.tok, c.id)).statusCode, 404, 'hapus dua kali');
  // DRAFT dan CANCELLED boleh dihapus
  const d1 = await create(a, [s1], [t1], manual(['083333333333']));
  assert.equal((await del(a.tok, d1.id)).statusCode, 200);
  const d2 = await create(a, [s1], [t1], manual(['084444444444']));
  await call('POST', `/blast/campaigns/${d2.id}/cancel`, a.tok);
  assert.equal((await del(a.tok, d2.id)).statusCode, 200);
  assert.equal((await plat(`SELECT count(*)::int n FROM audit_logs WHERE tenant_id = $1 AND action = 'blast.campaign_deleted'`, [a.tenantId]))[0].n, 3);
});

test('kirim ulang yang gagal: FAILED/SKIPPED kembali PENDING dengan job baru; SENT tidak diulang; permanen dan tidak-pasti dikecualikan; hasil PAUSED', { skip }, async () => {
  await reset();
  const a = await tenant(); const b = await tenant();
  const s1 = await session(a), s2 = await session(a), s3 = await session(a); const t1 = await tpl(a, 'Halo');
  const c = await create(a, [s1, s2, s3], [t1], manual(['081111111111', '082222222222', '083333333333', '084444444444', '085555555555']));
  const retry = (tok: string, id: string, body?: object) => call('POST', `/blast/campaigns/${id}/retry-failed`, tok, body);
  assert.equal((await retry(a.tok, c.id)).json().error.code, 'INVALID_STATE', 'DRAFT ditolak');
  await start(a, c.id); pick = () => 0;
  assert.equal(await dispatcher.runOnce(), 3); advance(11); assert.equal(await dispatcher.runOnce(), 2);
  assert.equal((await retry(a.tok, c.id)).json().error.code, 'INVALID_STATE', 'RUNNING ditolak');
  const q = await queue(c.id);
  const set = (id: string, st: string, code: string | null) => plat(`UPDATE message_queue SET status = $2, last_error_code = $3, processing_expires_at = NULL WHERE id = $1`, [id, st, code]);
  await set(q[0].id, 'SENT', null); await set(q[1].id, 'DELIVERED', null);
  await set(q[2].id, 'FAILED', 'SEND_FAILED'); await set(q[3].id, 'FAILED', 'RECIPIENT_NOT_ON_WHATSAPP'); await set(q[4].id, 'UNKNOWN', null);
  await dispatcher.runOnce();
  let d = (await campaign(a, c.id)).meta.campaign;
  assert.deepEqual([d.status, d.sent_count, d.failed_count], ['COMPLETED', 2, 3]);
  // tenant lain 404
  assert.equal((await retry(b.tok, c.id)).statusCode, 404);
  // tanpa konfirmasi: hanya SEND_FAILED yang diulang
  let r = await retry(a.tok, c.id);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().data.retry, { reset: 1, excluded_uncertain: 1, excluded_permanent: 1 });
  assert.deepEqual([r.json().data.status, r.json().data.pause_reason, r.json().data.completed_at, r.json().data.sent_count, r.json().data.failed_count], ['PAUSED', 'USER', null, 2, 2]);
  assert.equal((await retry(a.tok, c.id)).json().error.code, 'NOTHING_TO_RETRY', 'tidak ada lagi yang dapat diulang');
  // lanjutkan: job BARU (kunci dengan :a1), pesan lain tidak terkirim ulang
  await start(a, c.id); advance(30);
  assert.equal(await dispatcher.runOnce(), 1);
  const q2 = await queue(c.id);
  assert.equal(q2.length, 5);
  const fresh = await plat(`SELECT q.id, q.idempotency_key, r.phone, r.attempt FROM blast_recipients r JOIN message_queue q ON q.id = r.queue_job_id WHERE r.campaign_id = $1 AND r.attempt > 0`, [c.id]);
  assert.equal(fresh.length, 1); assert.equal(fresh[0].phone, '6283333333333'); assert.match(fresh[0].idempotency_key, /:a1$/);
  assert.notEqual(fresh[0].id, q[2].id);
  assert.equal((await plat(`SELECT count(*)::int n FROM message_queue WHERE tenant_id = $1`, [a.tenantId]))[0].n, 6, 'tepat satu job tambahan');
  await set(fresh[0].id, 'SENT', null); await dispatcher.runOnce();
  d = (await campaign(a, c.id)).meta.campaign;
  assert.deepEqual([d.status, d.sent_count, d.failed_count], ['COMPLETED', 3, 2]);
  // konfirmasi risiko duplikat: hasil tidak pasti ikut diulang, nomor non-WhatsApp tetap tidak
  r = await retry(a.tok, c.id, { include_uncertain: true });
  assert.deepEqual(r.json().data.retry, { reset: 1, excluded_uncertain: 0, excluded_permanent: 1 });
  assert.equal((await retry(a.tok, c.id, { bogus: 1 })).statusCode, 400);
  // kampanye CANCELLED: penerima SKIPPED ikut diulang
  const c2 = await create(a, [s1], [t1], manual(['086666666666', '087777777777']));
  await start(a, c2.id); assert.equal(await dispatcher.runOnce(), 1);
  await call('POST', `/blast/campaigns/${c2.id}/cancel`, a.tok);
  r = await retry(a.tok, c2.id);
  assert.deepEqual([r.json().data.retry.reset, r.json().data.status, r.json().data.skipped_count], [2, 'PAUSED', 0], 'job PENDING yang dibatalkan oleh cancel dan penerima yang belum diproses sama-sama diulang');
  // VIEWER ditolak; audit tercatat
  await db.tx({ tenantId: a.tenantId }, (cx: any) => cx.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await retry(a.tok, c.id)).statusCode, 403);
  assert.equal((await plat(`SELECT count(*)::int n FROM audit_logs WHERE tenant_id = $1 AND action = 'blast.campaign_retried'`, [a.tenantId]))[0].n, 3);
});

test('duplikat kampanye: DRAFT baru dengan pengaturan sama dan semua penerima PENDING; sumber utuh; sesi terhapus dibuang', { skip }, async () => {
  await reset();
  const a = await tenant(); const b = await tenant();
  const s1 = await session(a), s2 = await session(a); const t1 = await tpl(a, 'Halo {{name}}');
  const src = await create(a, [s1, s2], [t1], manual(['081111111111,Ani', '082222222222']), { name: 'Promo Desember', delay_min_sec: 20, delay_max_sec: 40, sender_strategy: 'RANDOM', max_per_session_per_day: 7 });
  await start(a, src.id); pick = () => 0;
  assert.equal(await dispatcher.runOnce(), 2);
  await finish(src.id, 'SENT'); await dispatcher.runOnce();
  assert.equal((await campaign(a, src.id)).meta.campaign.status, 'COMPLETED');
  const dup = (tok: string, id: string, body?: object) => call('POST', `/blast/campaigns/${id}/duplicate`, tok, body);
  assert.equal((await dup(b.tok, src.id)).statusCode, 404);
  let r = await dup(a.tok, src.id);
  assert.equal(r.statusCode, 201, r.body);
  const n1 = r.json().data;
  assert.deepEqual([n1.status, n1.name, n1.total_recipients, n1.sent_count, n1.session_ids, n1.template_ids, n1.delay_min_sec, n1.delay_max_sec, n1.sender_strategy, n1.max_per_session_per_day],
    ['DRAFT', 'Promo Desember (salinan)', 2, 0, [s1, s2], [t1], 20, 40, 'RANDOM', 7]);
  const rec = (await campaign(a, n1.id)).data;
  assert.deepEqual(rec.map((x: any) => [x.phone, x.name, x.status]), [['6281111111111', 'Ani', 'PENDING'], ['6282222222222', null, 'PENDING']]);
  const old = (await campaign(a, src.id)).meta.campaign;
  assert.deepEqual([old.status, old.sent_count, old.total_recipients], ['COMPLETED', 2, 2]);
  // salinan dapat dijalankan dan mengirim ke semua penerima lagi (job baru)
  await start(a, n1.id); advance(60); assert.equal(await dispatcher.runOnce(), 2);
  // nama kustom; key asing ditolak; nama kosong ditolak
  assert.equal((await dup(a.tok, src.id, { name: 'Gelombang 2' })).json().data.name, 'Gelombang 2');
  assert.equal((await dup(a.tok, src.id, { x: 1 })).statusCode, 400);
  assert.equal((await dup(a.tok, src.id, { name: '  ' })).statusCode, 400);
  // sesi terhapus dibuang; semua terhapus -> 422
  await plat(`UPDATE wa_sessions SET status = 'DELETED', deleted_at = now() WHERE id = $1`, [s2]);
  assert.deepEqual((await dup(a.tok, src.id)).json().data.session_ids, [s1]);
  await plat(`UPDATE wa_sessions SET status = 'DELETED', deleted_at = now() WHERE id = $1`, [s1]);
  assert.equal((await dup(a.tok, src.id)).json().error.code, 'NO_SENDER_SESSION');
  // VIEWER ditolak; audit
  await db.tx({ tenantId: a.tenantId }, (cx: any) => cx.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await dup(a.tok, src.id)).statusCode, 403);
  assert.equal((await plat(`SELECT count(*)::int n FROM audit_logs WHERE tenant_id = $1 AND action = 'blast.campaign_duplicated'`, [a.tenantId]))[0].n, 3);
});

test('spintax: template terlalu kompleks ditolak 422, pratinjau memberi 3 contoh, dispatcher mengantre teks yang sudah dipilih (Task 10)', { skip }, async () => {
  const a = await tenant(); const sid = await session(a);
  const many = Array.from({ length: 21 }, () => '{a|b}').join(' ');
  const bad = await call('POST', '/blast/templates', a.tok, { name: 'X', message_type: 'TEXT', body: many });
  assert.deepEqual([bad.statusCode, bad.json().error.code], [422, 'SPINTAX_TOO_COMPLEX']);
  const wide = await call('POST', '/blast/templates', a.tok, { name: 'X', message_type: 'TEXT', body: `{${Array.from({ length: 11 }, (_, i) => `o${i}`).join('|')}}` });
  assert.equal(wide.json().error.code, 'SPINTAX_TOO_COMPLEX');
  const ok = await call('POST', '/blast/templates', a.tok, { name: 'Ok', message_type: 'TEXT', body: '{halo|hai} {{name}}' });
  assert.equal(ok.statusCode, 201, ok.body);

  const pv = await call('POST', '/blast/templates/preview', a.tok, { body: '{halo|hai} {{name}}, {{phone}}', name: 'Ani' });
  assert.equal(pv.statusCode, 200, pv.body);
  assert.equal(pv.json().data.samples.length, 3);
  for (const s of pv.json().data.samples) assert.match(s, /^(halo|hai) Ani, 6281234567890$/);
  assert.equal((await call('POST', '/blast/templates/preview', a.tok, { body: 'x', foo: 1 })).statusCode, 400);

  pick = (n) => n - 1; // alternatif terakhir
  const c = await create(a, [sid], [ok.json().data.id], { manual: '6281000000031' });
  await start(a, c.id); await dispatcher.runOnce();
  assert.equal((await plat(`SELECT payload->>'text' AS t FROM message_queue WHERE tenant_id = $1`, [a.tenantId]))[0].t, 'hai');
  pick = () => 0;
});

test('ekspor hasil kampanye ke CSV: kolom, filter status, rumus dinetralkan, berkas aman, tenant lain 404, VIEWER boleh membaca (Task 3)', { skip }, async () => {
  const a = await tenant(); const b = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo');
  const c = await create(a, [sid], [tp], manual(['6281000000041,=HYPERLINK("x")', '6281000000042,Budi', '6281000000043']), { name: 'Promo Akhir Bulan! (v2)' });
  await plat(`UPDATE blast_recipients SET status = 'SENT', assigned_session_id = $2, assigned_template_id = $3, processed_at = '2026-12-21T03:00:00Z' WHERE campaign_id = $1 AND phone = '6281000000041'`, [c.id, sid, tp]);
  await plat(`UPDATE blast_recipients SET status = 'FAILED', error_code = 'RECIPIENT_NOT_ON_WHATSAPP', contact_name = 'Budi, S.Kom' WHERE campaign_id = $1 AND phone = '6281000000042'`, [c.id]);
  const r = await call('GET', `/blast/campaigns/${c.id}/export`, a.tok);
  assert.equal(r.statusCode, 200, r.body);
  assert.match(String(r.headers['content-type']), /^text\/csv; charset=utf-8/);
  assert.match(String(r.headers['content-disposition']), /^attachment; filename="kampanye-promo-akhir-bulan-v2-\d{8}\.csv"$/);
  const lines = r.body.slice(1).split('\r\n').filter(Boolean);
  assert.equal(r.body.charCodeAt(0), 0xFEFF);
  assert.equal(lines[0], 'nomor,nama,status,kode_galat,nomor_pengirim,template,diproses_pada');
  assert.equal(lines.length, 4);
  assert.match(lines[1]!, /^6281000000041,"'=HYPERLINK\(""x""\)",SENT,,s\d+,T\d+,2026-12-21T03:00:00\.000Z$/);
  assert.match(lines[2]!, /^6281000000042,"Budi, S\.Kom",FAILED,RECIPIENT_NOT_ON_WHATSAPP,,,$/);
  const failed = await call('GET', `/blast/campaigns/${c.id}/export?status=FAILED`, a.tok);
  assert.equal(failed.body.slice(1).split('\r\n').filter(Boolean).length, 2);
  assert.equal((await call('GET', `/blast/campaigns/${c.id}/export?status=BUKAN`, a.tok)).statusCode, 400);
  assert.equal((await call('GET', `/blast/campaigns/${c.id}/export`, b.tok)).statusCode, 404);
  await db.tx({ tenantId: a.tenantId }, (x: any) => x.query(`UPDATE tenant_memberships SET role = 'VIEWER' WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal((await call('GET', `/blast/campaigns/${c.id}/export`, a.tok)).statusCode, 200);
});

test('impor CSV saat membuat kampanye: digabung dengan sumber lain, duplikat dan tidak valid dihitung, dipotong batas kirim (Task 5)', { skip }, async () => {
  const a = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo');
  const csv = '\uFEFFNomor;Nama\r\n0812-2222-3333;Dewi\r\n6281222223333;Dewi lagi\r\nbukan;X\r\n081222233335;Eko\r\n';
  const c = await create(a, [sid], [tp], { csv, manual: '081222233336,Fani' });
  assert.deepEqual(c.import, { accepted: 3, duplicates: 1, invalid: 1, skipped_lid_only: 0, over_limit: 0, opted_out: 0, groups_skipped: 0 });
  const rows = (await campaign(a, c.id)).data;
  assert.deepEqual(rows.map((r: any) => [r.phone, r.name]), [['6281222223333', 'Dewi'], ['6281222233335', 'Eko'], ['6281222233336', 'Fani']]);
  const big = Array.from({ length: 300 }, (_, i) => `0813${String(10000000 + i)}`).join('\n');
  const capped = await create(a, [sid], [tp], { csv: big }, { max_send_limit: 200 });
  assert.deepEqual([capped.import.accepted, capped.import.over_limit], [200, 100]);
  assert.equal((await call('POST', '/blast/campaigns', a.tok, { ...campaignBody([sid], [tp]), recipients: { csv: 'x'.repeat(800_001) } })).statusCode, 400);
});

test('penerima berfilter: sumber, keaktifan, dan grup pilihan (Task 6)', { skip }, async () => {
  const a = await tenant(); const b = await tenant(); const sid = await session(a); const tp = await tpl(a, 'Halo');
  const old = new Date(Date.now() - 30 * 86400_000).toISOString();
  await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone, display_name, last_message_at) VALUES ($1,$2,'6281000000051@s.whatsapp.net','6281000000051','Baru',now())`, [a.tenantId, sid]);
  await plat(`INSERT INTO wa_messages (tenant_id, session_id, chat_id, direction, message_type, body, status, occurred_at) SELECT tenant_id, session_id, id, 'IN', 'text', 'hai', 'RECEIVED', now() FROM wa_chats WHERE contact_phone = '6281000000051' AND tenant_id = $1`, [a.tenantId]); // aktif = pernah membalas
  await plat(`INSERT INTO wa_chats (tenant_id, session_id, remote_jid, contact_phone, display_name, last_message_at) VALUES ($1,$2,'6281000000052@s.whatsapp.net','6281000000052','Lama',$3)`, [a.tenantId, sid, old]);
  const g1 = (await plat(`INSERT INTO wa_groups (tenant_id, session_id, group_jid, subject, enabled) VALUES ($1,$2,'1@g.us','Tim A',true) RETURNING id`, [a.tenantId, sid]))[0].id;
  const g2 = (await plat(`INSERT INTO wa_groups (tenant_id, session_id, group_jid, subject, enabled) VALUES ($1,$2,'2@g.us','Tim B (mati)',false) RETURNING id`, [a.tenantId, sid]))[0].id;
  await plat(`INSERT INTO wa_group_members (tenant_id, session_id, group_id, member_jid, phone, name) VALUES ($1,$2,$3,'6281000000053@s.whatsapp.net','6281000000053','Anggota')`, [a.tenantId, sid, g1]);
  await plat(`INSERT INTO wa_group_members (tenant_id, session_id, group_id, member_jid, lid_jid) VALUES ($1,$2,$3,'777@lid','777@lid')`, [a.tenantId, sid, g1]);
  await plat(`INSERT INTO wa_group_members (tenant_id, session_id, group_id, member_jid, phone) VALUES ($1,$2,$3,'6281000000054@s.whatsapp.net','6281000000054')`, [a.tenantId, sid, g2]);
  const phones = async (id: string) => (await campaign(a, id)).data.map((r: any) => r.phone).sort();

  const chatOnly = await create(a, [sid], [tp], { all_contacts: true, filter: { source: 'chat' } });
  assert.deepEqual(await phones(chatOnly.id), ['6281000000051', '6281000000052']);
  const groupOnly = await create(a, [sid], [tp], { all_contacts: true, filter: { source: 'group' } });
  assert.deepEqual([await phones(groupOnly.id), groupOnly.import.skipped_lid_only], [['6281000000053'], 1]);
  const recent = await create(a, [sid], [tp], { all_contacts: true, filter: { active_within_days: 7 } });
  assert.deepEqual(await phones(recent.id), ['6281000000051']); // kontak tanpa chat dan chat lama tidak ikut

  // grup pilihan: hanya yang aktif dan milik workspace; grup tenant lain, tidak aktif, atau tidak ada dihitung groups_skipped
  const other = await session(b);
  const gx = (await plat(`INSERT INTO wa_groups (tenant_id, session_id, group_jid, subject, enabled) VALUES ($1,$2,'3@g.us','Asing',true) RETURNING id`, [b.tenantId, other]))[0].id;
  const byGroup = await create(a, [sid], [tp], { group_ids: [g1, g2, gx, crypto.randomUUID()], manual: '6281000000053,Dobel' });
  assert.deepEqual([byGroup.import.accepted, byGroup.import.duplicates, byGroup.import.groups_skipped, byGroup.import.skipped_lid_only], [1, 1, 3, 1]);
  assert.deepEqual(await phones(byGroup.id), ['6281000000053']);

  // aturan: filter tanpa all_contacts, nilai di luar batas, key asing
  const post = (recipients: object) => call('POST', '/blast/campaigns', a.tok, { ...campaignBody([sid], [tp]), recipients });
  assert.equal((await post({ filter: { source: 'chat' }, manual: '6281000000099' })).statusCode, 400);
  assert.equal((await post({ all_contacts: true, filter: { active_within_days: 0 } })).statusCode, 400);
  assert.equal((await post({ all_contacts: true, filter: { active_within_days: 366 } })).statusCode, 400);
  assert.equal((await post({ all_contacts: true, filter: { source: 'x' } })).statusCode, 400);
  assert.equal((await post({ group_ids: ['bukan-uuid'] })).statusCode, 400);
});

test('CSV dengan kolom pesan: teks berbeda per penerima, media satu untuk semua dari template, cadangan ke teks template, spintax dan {{name}} tetap bekerja, ikut terduplikasi', { skip }, async () => {
  const U = await import('../src/modules/blast/blast.util.js');
  // parser: kolom pesan dikenali dengan beberapa nama header; pesan kosong = null; pesan terlalu panjang = tidak valid
  const p = U.parseCsv('Nomor,Nama,Pesan\n081111111111,Ani,"Halo {{name}},\ntagihan Rp 100"\n082222222222,Budi,\n083333333333,Cici,' + 'x'.repeat(4097) + '\n');
  assert.deepEqual(p.items.map((x: any) => [x.phone, x.name, x.message]), [['6281111111111', 'Ani', 'Halo {{name}},\ntagihan Rp 100'], ['6282222222222', 'Budi', null]]);
  assert.equal(p.invalid, 1);
  assert.equal(U.parseCsv('phone;caption\n081111111111;Isi A\n').items[0]!.message, 'Isi A');
  assert.equal(U.parseCsv('081111111111,Ani\n').items[0]!.message ?? null, null, 'tanpa header: tidak ada kolom pesan');
  assert.equal(U.composeMessage({ body: 'Template' }, { contact_name: 'Ani', phone: '62811', message_body: 'Hai {Pak|Bu} {{name}}' } as any, { rnd: () => 0 }), 'Hai Pak Ani');
  assert.equal(U.composeMessage({ body: 'Template' }, { contact_name: 'Ani', phone: '62811', message_body: null } as any), 'Template');

  await reset();
  const a = await tenant(); const s1 = await session(a);
  const mediaId = (await app.inject({ method: 'POST', url: `/api/v1/media?filename=brosur.png`, headers: { authorization: `Bearer ${a.tok}`, 'content-type': 'application/octet-stream' }, payload: PNG })).json().data.id;
  const tm = (await call('POST', '/blast/templates', a.tok, { name: 'Gambar', message_type: 'MEDIA', media_id: mediaId, body: 'Teks cadangan' })).json().data.id;
  const csv = 'nomor,nama,pesan\n081111111111,Ani,"Halo {{name}}, tagihan Rp 100"\n082222222222,Budi,\n083333333333,Cici,{Selamat pagi|Hai} {{name}}\n';
  const c = await create(a, [s1], [tm], { csv });
  const rows = await plat('SELECT phone, message_body FROM blast_recipients WHERE campaign_id = $1 ORDER BY seq', [c.id]);
  assert.deepEqual(rows.map((r: any) => r.message_body), ['Halo {{name}}, tagihan Rp 100', null, '{Selamat pagi|Hai} {{name}}']);
  await start(a, c.id);
  pick = () => 0;
  for (let i = 0; i < 3; i++) { assert.equal(await dispatcher.runOnce(), 1); clock = new Date(clock.getTime() + 11_000); }
  const q = await queue(c.id);
  assert.deepEqual(q.map((x: any) => [x.message_type, x.payload.media_id, x.payload.caption]), [
    ['image', mediaId, 'Halo Ani, tagihan Rp 100'], ['image', mediaId, 'Teks cadangan'], ['image', mediaId, 'Selamat pagi Cici']]);
  const d = await call('POST', `/blast/campaigns/${c.id}/duplicate`, a.tok);
  assert.equal(d.statusCode, 201, d.body);
  assert.deepEqual((await plat('SELECT message_body FROM blast_recipients WHERE campaign_id = $1 ORDER BY seq', [d.json().data.id])).map((r: any) => r.message_body), ['Halo {{name}}, tagihan Rp 100', null, '{Selamat pagi|Hai} {{name}}']);
});

test('kampanye mode CSV: tanpa template, media opsional dan teks cadangan langsung di kampanye; start, duplikat, patch, statistik, dan media terlindungi', { skip }, async () => {
  await reset();
  const a = await tenant(); const s1 = await session(a);
  const mediaId = (await app.inject({ method: 'POST', url: `/api/v1/media?filename=brosur.png`, headers: { authorization: `Bearer ${a.tok}`, 'content-type': 'application/octet-stream' }, payload: PNG })).json().data.id;
  const post = (o: Record<string, unknown>, rec: object = { csv: 'nomor,nama,pesan\n081111111111,Ani,"Halo {{name}}, tagihan 100"\n082222222222,Budi,\n' }) =>
    call('POST', '/blast/campaigns', a.tok, { name: 'Mode CSV', session_ids: [s1], delay_min_sec: 10, delay_max_sec: 10, quiet_hours_enabled: false, recipients: rec, ...o });

  // pengaturan tersimpan berisi template: mode CSV tidak boleh ikut memakainya
  const tp = await tpl(a, 'Template pengaturan'); await call('PUT', '/blast/settings', a.tok, { session_ids: [s1], template_ids: [tp], sender_strategy: 'ROUND_ROBIN', delay_min_sec: 10, delay_max_sec: 10, max_per_session_per_day: 100, max_recipients_per_campaign: 1000, quiet_hours_enabled: false, send_window_start: '08:00', send_window_end: '20:00', timezone: 'Asia/Jakarta' });
  assert.equal((await post({ content: { body: 'x' }, template_ids: [tp] })).json().error.code, 'CONTENT_CONFLICT');
  assert.equal((await post({ content: {} }, { manual: '081111111111' })).json().error.code, 'EMPTY_CONTENT', 'ada penerima tanpa pesan, tanpa media, tanpa teks cadangan');
  assert.equal((await post({ content: { media_id: '11111111-1111-4111-8111-111111111111' } })).statusCode, 422, 'media bukan milik workspace');

  const r = await post({ content: { media_id: mediaId, body: 'Teks cadangan' } });
  assert.equal(r.statusCode, 201, r.body);
  const c = r.json().data;
  assert.deepEqual([c.own_content, c.media_id, c.fallback_body, c.template_ids], [true, mediaId, 'Teks cadangan', []]);
  assert.equal((await call('DELETE', `/media/${mediaId}`, a.tok)).json().error.code, 'MEDIA_IN_USE');
  assert.equal((await call('PATCH', `/blast/campaigns/${c.id}`, a.tok, { name: 'Ganti nama' })).statusCode, 200);
  assert.equal((await call('PATCH', `/blast/campaigns/${c.id}`, a.tok, { template_ids: [tp] })).statusCode, 422, 'kampanye mode CSV tidak memakai template');
  const dup = await call('POST', `/blast/campaigns/${c.id}/duplicate`, a.tok);
  assert.equal(dup.statusCode, 201, dup.body);
  assert.deepEqual([dup.json().data.own_content, dup.json().data.media_id, dup.json().data.fallback_body], [true, mediaId, 'Teks cadangan']);

  assert.equal((await start(a, c.id)).json().data.status, 'RUNNING');
  for (let i = 0; i < 2; i++) { assert.equal(await dispatcher.runOnce(), 1); clock = new Date(clock.getTime() + 11_000); }
  const q = await queue(c.id);
  assert.deepEqual(q.map((x: any) => [x.message_type, x.payload.media_id, x.payload.caption]), [['image', mediaId, 'Halo Ani, tagihan 100'], ['image', mediaId, 'Teks cadangan']]);
  assert.equal((await call('GET', `/blast/campaigns/${c.id}/stats`, a.tok)).statusCode, 200);
  await reset();

  // tanpa media: pesan teks biasa
  const t = (await post({ content: { body: 'Cadangan teks' } })).json().data;
  await start(a, t.id);
  for (let i = 0; i < 2; i++) { assert.equal(await dispatcher.runOnce(), 1); clock = new Date(clock.getTime() + 11_000); }
  assert.deepEqual((await queue(t.id)).map((x: any) => [x.message_type, x.payload.text]), [['text', 'Halo Ani, tagihan 100'], ['text', 'Cadangan teks']]);
});
