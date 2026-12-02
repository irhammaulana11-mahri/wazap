import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.PLATFORM_MAX_FAILED_OTP = '3';
process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { createPlatformNotifier, buildEventText } = await import('../src/modules/platform/platform.notifier.js');
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createPlatformService } = await import('../src/modules/platform/platform.service.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');
const { base32Decode, totpAt } = await import('../src/security/totp.js');

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw', CHAT = '-1001234567890';
const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));

// ---------- unit: teks pesan ----------
test('teks peristiwa: surel admin tersamar, workspace dinetralkan, tanpa kode/token/alasan; label dan catatan pembatas', () => {
  const at = new Date('2026-12-03T10:20:30Z');
  const login = buildEventText({ kind: 'login', adminEmail: 'pemilik.platform@gmail.com', method: 'totp', recoveryRemaining: 10, ip: '203.0.113.7' }, { at });
  assert.match(login, /🔐 Login konsol platform/); assert.match(login, /Admin: pe\*\*\*＠gmail\[\.\]com/); assert.match(login, /Metode: TOTP/); assert.match(login, /IP: 203\.0\.113\.7/); assert.match(login, /Waktu: 2026-12-03 10:20:30 UTC/); assert.doesNotMatch(login, /pemilik\.platform/);
  const rec = buildEventText({ kind: 'login', adminEmail: 'a@b.co', method: 'recovery', recoveryRemaining: 7 }, { at }); assert.match(rec, /KODE PEMULIHAN \(sisa 7\)/); assert.match(rec, /reset MFA/);
  assert.match(buildEventText({ kind: 'otp_failed', adminEmail: 'a@b.co', purpose: 'suspend', consecutive: 2 }, { at }), /Kode TOTP salah[^\n]*\(2x beruntun\)[\s\S]*Tujuan: suspend/);
  assert.doesNotMatch(buildEventText({ kind: 'login', adminEmail: 'a@b.co', method: 'totp', recoveryRemaining: 1, ip: '1.2.3.4 <script>\nHTTP/1.1' }, { at }), /script|HTTP\/1|<|\nHTTP/, 'IP disaring ketat (bukan dari pengguna, tetapi tetap disaring)');
  assert.match(buildEventText({ kind: 'locked', adminEmail: 'a@b.co', purpose: 'login' }, { at }), /🚨 Akun admin platform DIKUNCI/);
  const ch = buildEventText({ kind: 'change', adminEmail: 'a@b.co', action: 'quota', workspaceName: 'toko.com http://evil.example/x', tenantId: 'tid-1', detail: 'max_storage_mb 100->150', ip: '1.2.3.4' }, { at, consoleBase: 'https://wazap.example.org/', suppressed: 3 });
  assert.match(ch, /Perubahan konsol platform: Ubah kuota workspace/); assert.match(ch, /Workspace: toko\[\.\]com \[tautan\]/); assert.doesNotMatch(ch, /evil\.example/); assert.match(ch, /Rincian: max_storage_mb 100->150/); assert.match(ch, /Konsol: https:\/\/wazap\.example\.org\/platform\/workspaces\/tid-1/); assert.match(ch, /3 peristiwa sejenis/);
  assert.doesNotMatch(buildEventText({ kind: 'change', adminEmail: 'a@b.co', action: 'defaults', detail: 'max_sessions 3->5' }, { at }), /Konsol:|Workspace:/, 'kuota bawaan tidak punya workspace/tautan');
});

// ---------- unit: pembatas per kategori, flag keamanan, ketahanan ----------
test('pembatas per kategori: kelebihan tidak dikirim lalu disebut di jam berikutnya; kategori lain tidak terpengaruh; security:false menahan peristiwa tetapi bukan pendaftaran', async () => {
  const sent: string[] = []; let t = 1_700_000_000_000; const post = async (_u: string, b: string) => { sent.push(JSON.parse(b).text); return { statusCode: 200, durationMs: 1 }; };
  const n = createPlatformNotifier({ token: TOKEN, chatId: CHAT, post, now: () => t, retryDelaysMs: [0], caps: { otp_failed: 2 } });
  for (let i = 0; i < 5; i++) n.platformEvent({ kind: 'otp_failed', adminEmail: 'a@b.co', purpose: 'login', consecutive: i + 1 });
  n.platformEvent({ kind: 'locked', adminEmail: 'a@b.co', purpose: 'login' }); await tick();
  assert.equal(sent.filter((x) => /Kode TOTP salah/.test(x)).length, 2, 'otp_failed dibatasi 2'); assert.equal(sent.filter((x) => /DIKUNCI/.test(x)).length, 1, 'kategori locked terpisah');
  t += 3_600_001; n.platformEvent({ kind: 'otp_failed', adminEmail: 'a@b.co', purpose: 'login', consecutive: 1 }); await tick();
  assert.match(sent[sent.length - 1]!, /3 peristiwa sejenis pada jam sebelumnya/);
  const off: string[] = []; const m = createPlatformNotifier({ token: TOKEN, chatId: CHAT, security: false, post: async (_u, b) => { off.push(JSON.parse(b).text); return { statusCode: 200, durationMs: 1 }; }, retryDelaysMs: [0] });
  m.platformEvent({ kind: 'login', adminEmail: 'a@b.co', method: 'totp', recoveryRemaining: 10 }); m.registrationPending({ tenantId: 'x', tenantName: 'W', ownerEmail: 'o@x.co' }); await tick();
  assert.equal(off.length, 1); assert.match(off[0]!, /Pendaftaran workspace baru/);
  const none = createPlatformNotifier({ post: async () => { throw new Error('tidak boleh'); } }); assert.doesNotThrow(() => none.platformEvent({ kind: 'login', adminEmail: 'a@b.co', method: 'totp', recoveryRemaining: 1 }));
  const bad = createPlatformNotifier({ token: TOKEN, chatId: CHAT, post: async () => { throw new Error('boom'); }, retryDelaysMs: [0] }); assert.doesNotThrow(() => { bad.platformEvent({ kind: 'login', adminEmail: 'a@b.co', method: 'totp', recoveryRemaining: 1 }); bad.platformEvent(null as any); }); await tick();
});

// ---------- integrasi lewat konsol platform ----------
const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const t0 = skip ? null : await createTestDb(15); const db = t0?.db as any; let clock = 1_900_000_000;
const msgs: string[] = []; let hang = false, boom = false;
const notifier = createPlatformNotifier({ token: TOKEN, chatId: CHAT, dashboardBaseUrl: 'https://wazap.example.org', retryDelaysMs: [0], maxPerHour: 1000, caps: { login: 1000, otp_failed: 1000, locked: 1000, change: 1000 },
  post: async (_u: string, b: string) => { if (boom) throw new Error('boom'); if (hang) return new Promise<never>(() => {}); msgs.push(JSON.parse(b).text); return { statusCode: 200, durationMs: 1 }; } });
const platform = skip ? (null as any) : createPlatformService(db, { crypto: cr, now: () => clock, notifier });
const idOpen = skip ? (null as any) : createIdentityService(db, { registrationApproval: 'open' }), idReq = skip ? (null as any) : createIdentityService(db, { registrationApproval: 'required' });
const app = skip ? (null as any) : buildApp({ identity: idOpen, platform, platformNotifier: notifier, checkDb: async () => true, apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })() } as any);
after(async () => { await app?.close(); await t0?.drop(); });
let n = 0; const PW = 'kata-sandi-panjang-1';
const call = async (method: string, url: string, tok?: string, payload?: any) => { const r = await app.inject({ method, url: `/api/v1${url}`, headers: tok ? { authorization: `Bearer ${tok}` } : {}, payload }); let body: any; try { body = r.json(); } catch { body = null; } return { status: r.statusCode as number, body }; };
const drain = async () => { await tick(60); const out = msgs.splice(0); return out; };
async function newAdmin() {
  const email = `sec${++n}.admin@x.test`; await idOpen.register({ email, password: PW, tenantName: `Admin ${n}` }); const e = await platform.createAdmin(email); const secret = base32Decode(e.secretBase32);
  const code = () => totpAt(secret, clock); const step1 = async () => { clock += 30; return (await call('POST', '/platform/auth/login', undefined, { email, password: PW })).body.data.mfa_token as string; };
  const login = async () => { const m = await step1(); clock += 30; const v = await call('POST', '/platform/auth/verify', undefined, { mfa_token: m, code: code() }); return v.body.data.access_token as string; };
  return { email, code, step1, login, recovery: e.recoveryCodes as string[] };
}
const P = (tok: string, method: string, url: string, payload?: any) => call(method, `/platform${url}`, tok, payload);
const ws = async (name: string, required = false) => { const r = await (required ? idReq : idOpen)[required ? 'registerPending' : 'register']({ email: `sw${++n}@x.test`, password: PW, tenantName: name }); return r.tenant.id as string; };

test('login: TOTP memicu pesan login (surel tersamar, IP); kode pemulihan memicu pesan peringatan tanpa memuat kodenya', { skip }, async () => {
  const a = await newAdmin(); msgs.length = 0;
  await a.login(); const m1 = await drain(); assert.equal(m1.length, 1, JSON.stringify(m1)); assert.match(m1[0]!, /🔐 Login konsol platform/); assert.match(m1[0]!, /Admin: se\*\*\*＠x\[\.\]test/); assert.match(m1[0]!, /Metode: TOTP/); assert.match(m1[0]!, /IP: 127\.0\.0\.1/); assert.doesNotMatch(m1[0]!, /sec\d+\.admin/);
  const mfa = await a.step1(); clock += 30; const v = await call('POST', '/platform/auth/verify', undefined, { mfa_token: mfa, code: a.recovery[0] }); assert.equal(v.status, 200, JSON.stringify(v.body));
  const m2 = await drain(); assert.equal(m2.length, 1); assert.match(m2[0]!, /KODE PEMULIHAN \(sisa 9\)/); assert.ok(!m2[0]!.includes(a.recovery[0]!), 'kode pemulihan tidak boleh dikirim');
});

test('kode salah: pesan dengan hitungan beruntun dan tujuan, tanpa kode yang diketik; akun terkunci memicu pesan terkunci; login berhasil tidak dipicu', { skip }, async () => {
  const a = await newAdmin(); msgs.length = 0; const mfa = await a.step1();
  const bad = (code: string) => call('POST', '/platform/auth/verify', undefined, { mfa_token: mfa, code });
  assert.equal((await bad('000000')).status, 401); const m1 = await drain(); assert.equal(m1.length, 1); assert.match(m1[0]!, /Kode TOTP salah.*\(1x beruntun\)/); assert.match(m1[0]!, /Tujuan: login/); assert.doesNotMatch(m1[0]!, /000000/);
  assert.equal((await bad('111111')).status, 401); const m2 = await drain(); assert.match(m2[0]!, /\(2x beruntun\)/);
  assert.equal((await bad('222222')).status, 401); const m3 = await drain(); assert.equal(m3.length, 1); assert.match(m3[0]!, /🚨 Akun admin platform DIKUNCI/); assert.doesNotMatch(m3[0]!, /222222/);
  assert.equal((await bad(a.code())).status, 429, 'terkunci: kode benar pun ditolak'); assert.equal((await drain()).filter((x) => /Login konsol/.test(x)).length, 0, 'tidak ada pesan login');
});

test('perubahan: tiap aksi penting mengirim satu pesan SETELAH berhasil; nama workspace dinetralkan; alasan internal tidak pernah dikirim; rincian kuota ada', { skip }, async () => {
  const a = await newAdmin(); const tok = await a.login(); msgs.length = 0; const ids = { pend1: await ws('Toko.com http://phish.example/x', true), pend2: await ws('Toko Dua', true), act: await ws('Toko Aktif') };
  const op = async (url: string, extra: any) => { clock += 30; const r = await P(tok, 'POST', url, { otp: a.code(), ...extra }); assert.equal(r.status, 200, `${url}: ${JSON.stringify(r.body)}`); return drain(); };
  const ap = await op(`/workspaces/${ids.pend1}/approve`, { reason: 'RAHASIA-ALASAN-1' }); assert.equal(ap.length, 1); assert.match(ap[0]!, /Perubahan konsol platform: Setujui pendaftaran/); assert.match(ap[0]!, /Workspace: Toko\[\.\]com \[tautan\]/); assert.match(ap[0]!, new RegExp(`Konsol: https://wazap\\.example\\.org/platform/workspaces/${ids.pend1}`)); assert.doesNotMatch(ap[0]!, /phish\.example|RAHASIA-ALASAN/);
  const rj = await op(`/workspaces/${ids.pend2}/reject`, { reason: 'RAHASIA-ALASAN-2' }); assert.match(rj[0]!, /Tolak pendaftaran/); assert.match(rj[0]!, /Workspace: Toko Dua/); assert.doesNotMatch(rj[0]!, /RAHASIA-ALASAN/);
  const su = await op(`/workspaces/${ids.act}/suspend`, { reason: 'RAHASIA-ALASAN-3' }); assert.match(su[0]!, /Tangguhkan workspace/); assert.doesNotMatch(su[0]!, /RAHASIA/);
  const ac = await op(`/workspaces/${ids.act}/activate`, { reason: 'RAHASIA-ALASAN-4' }); assert.match(ac[0]!, /Aktifkan workspace/);
  clock += 30; const q = await P(tok, 'PATCH', `/workspaces/${ids.act}/quotas`, { max_storage_mb: 150, max_sessions: 4, reason: 'RAHASIA-ALASAN-5', otp: a.code() }); assert.equal(q.status, 200, JSON.stringify(q.body)); const qm = await drain();
  assert.equal(qm.length, 1); assert.match(qm[0]!, /Ubah kuota workspace/); assert.match(qm[0]!, /Rincian: .*max_storage_mb 100->150/); assert.match(qm[0]!, /max_sessions 3->4/); assert.doesNotMatch(qm[0]!, /RAHASIA/);
  clock += 30; const d = await P(tok, 'PATCH', '/defaults', { max_sessions: 4, reason: 'RAHASIA-ALASAN-6', otp: a.code() }); assert.equal(d.status, 200); const dm = await drain(); assert.equal(dm.length, 1); assert.match(dm[0]!, /Ubah kuota bawaan/); assert.match(dm[0]!, /max_sessions 3->4/); assert.doesNotMatch(dm[0]!, /Workspace:|Konsol:/);
  clock += 30; await P(tok, 'PATCH', '/defaults', { max_sessions: 3, reason: 'pulihkan', otp: a.code() }); await drain();
});

test('tidak ada pesan "perubahan" bila operasi gagal: kode salah, keadaan salah (409), validasi (400), dan token tanpa hak', { skip }, async () => {
  const a = await newAdmin(); const tok = await a.login(); const id = await ws('Toko Gagal'); msgs.length = 0;
  const wrong = await P(tok, 'POST', `/workspaces/${id}/suspend`, { otp: '999999', reason: 'uji gagal' }); assert.equal(wrong.status, 401); const m1 = await drain(); assert.equal(m1.length, 1); assert.match(m1[0]!, /Kode TOTP salah[\s\S]*Tujuan: suspend/); assert.ok(!m1.some((x) => /Perubahan konsol/.test(x)));
  clock += 30; const st = await P(tok, 'POST', `/workspaces/${id}/approve`, { otp: a.code() }); assert.equal(st.status, 409); assert.deepEqual(await drain(), [], 'sudah ACTIVE: 409 tanpa pesan');
  clock += 30; assert.equal((await P(tok, 'PATCH', `/workspaces/${id}/quotas`, { max_storage_mb: 99999999, reason: 'uji', otp: a.code() })).status, 400); assert.deepEqual(await drain(), [], 'validasi gagal tanpa pesan');
  assert.equal((await P('token-palsu', 'POST', `/workspaces/${id}/suspend`, { otp: '000000', reason: 'x' })).status, 401); assert.deepEqual(await drain(), [], 'tanpa autentikasi tidak ada pesan');
});

test('TIDAK memblokir dan tidak merusak: pengirim menggantung tidak menunda login; pengirim melempar tidak menggagalkan login atau perubahan', { skip }, async () => {
  const a = await newAdmin(); hang = true;
  try { const t = Date.now(); const tok = await a.login(); assert.ok(tok); assert.ok(Date.now() - t < 2000, 'login tidak menunggu pengiriman'); } finally { hang = false; }
  boom = true;
  try { const tok = await a.login(); const id = await ws('Toko Boom'); clock += 30; const r = await P(tok, 'POST', `/workspaces/${id}/suspend`, { otp: a.code(), reason: 'uji boom' }); assert.equal(r.status, 200, 'perubahan tetap berhasil walau notifikasi gagal'); } finally { boom = false; }
});
