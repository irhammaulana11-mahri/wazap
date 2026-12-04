import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.PLATFORM_MAX_FAILED_OTP = '20';

const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createTeamService } = await import('../src/modules/team/team.service.js');
const { createChatService } = await import('../src/modules/chats/chats.service.js');
const { createAuditService } = await import('../src/modules/audit/audit.service.js');
const { createPlatformService } = await import('../src/modules/platform/platform.service.js');
const { createPlatformNotifier } = await import('../src/modules/platform/platform.notifier.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');
const { base32Decode, totpAt } = await import('../src/security/totp.js');

const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const t = skip ? null : await createTestDb(20);
const db = t?.db as any;
let clock = 1_900_000_000;
const sent: string[] = [];
const notifier = createPlatformNotifier({ token: '123456:' + 'x'.repeat(35), chatId: '1', retryDelaysMs: [0], caps: { login: 1000, change: 1000 }, post: async (_u: string, body: string) => { sent.push(JSON.parse(body).text); return { statusCode: 200, durationMs: 1 }; } } as any);
const platform = skip ? (null as any) : createPlatformService(db, { crypto: cr, now: () => clock, notifier });
const app = skip ? (null as any) : buildApp({
  identity: createIdentityService(db), team: createTeamService(db), audit: createAuditService(db), chats: createChatService(db), platform,
  checkDb: async () => true, apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })(),
});
after(async () => { await app?.close(); await t?.drop(); });

let n = 0; const PW = 'kata-sandi-panjang-1';
const plat = (sql: string, args: any[] = []) => db.tx({ platform: true }, async (c: any) => (await c.query(sql, args)).rows);
const tq = (tenantId: string, sql: string, args: any[] = []) => db.tx({ tenantId }, async (c: any) => (await c.query(sql, args)).rows);
const call = async (method: string, url: string, tok?: string, payload?: any, cookies?: Record<string, string>) => {
  const r = await app.inject({ method, url: `/api/v1${url}`, headers: tok ? { authorization: `Bearer ${tok}` } : {}, payload, cookies });
  let body: any; try { body = r.json(); } catch { body = null; }
  return { status: r.statusCode as number, body, headers: r.headers, raw: r.body as string, cookie: (r.cookies as any[]).find((c) => c.name === 'wzp_rt')?.value as string };
};
interface U { tok: string; userId: string; email: string; tenantId: string; codes: string[]; refresh: string }
async function reg(): Promise<U> {
  const email = `po${++n}@pemilik.test`;
  const r = await call('POST', '/auth/register', undefined, { email, password: PW, tenant_name: `Milik ${n}` });
  assert.equal(r.status, 201, r.raw);
  return { tok: r.body.data.access_token, userId: r.body.data.user.id, email, tenantId: r.body.data.tenant.id, codes: r.body.data.recovery_codes, refresh: r.cookie };
}
const login = (email: string, password = PW, tenant_id?: string) => call('POST', '/auth/login', undefined, { email, password, ...(tenant_id ? { tenant_id } : {}) });
const refresh = (token: string) => call('POST', '/auth/refresh', undefined, undefined, { wzp_rt: token });
async function join(owner: U, role: string): Promise<U> {
  const u = await reg();
  const inv = await call('POST', '/team/invitations', owner.tok, { email: u.email, role });
  assert.equal((await call('POST', '/team/invitations/accept', u.tok, { token: inv.body.data.token })).status, 200);
  return u;
}

const ADMIN = skip ? (null as any) : await (async () => {
  const u = await reg(); const e = await platform.createAdmin(u.email); const secret = base32Decode(e.secretBase32);
  const code = () => totpAt(secret, clock);
  clock += 30; const l = await call('POST', '/platform/auth/login', undefined, { email: u.email, password: PW });
  const v = await call('POST', '/platform/auth/verify', undefined, { mfa_token: l.body.data.mfa_token, code: code() });
  return { u, code, tok: v.body.data.access_token as string };
})();
const P = (method: string, url: string, payload?: any) => call(method, `/platform${url}`, ADMIN.tok, payload);
type Act = 'disable' | 'enable' | 'recovery-codes';
const act = (tenantId: string, userId: string, a: Act, extra: any = {}) => { clock += 30; return P('POST', `/workspaces/${tenantId}/owners/${userId}/${a}`, { reason: 'pemilik minta lewat telepon', otp: ADMIN.code(), ...extra }); };
const accountOf = async (tenantId: string, userId: string) => (await P('GET', `/workspaces/${tenantId}`)).body.data.owner_accounts.find((o: any) => o.user_id === userId);

test('detail workspace: akun OWNER memuat status akun, jumlah workspace lain, dan penanda admin platform; tanpa rahasia', { skip }, async () => {
  const o = await reg();
  const r = await P('GET', `/workspaces/${o.tenantId}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.data.owner_accounts, [{ user_id: o.userId, email: o.email, status: 'ACTIVE', account_status: 'ACTIVE', other_workspaces: 0, platform_admin: false }]);
  assert.doesNotMatch(r.raw, /password|hash|RC-[A-Z0-9]{5}|token_version/i);
  assert.equal((await accountOf(ADMIN.u.tenantId, ADMIN.u.userId)).platform_admin, true);
});

test('nonaktifkan: masuk, access token, dan refresh berhenti; API key workspace tetap hidup; aktifkan memulihkan masuk tetapi sesi lama tetap mati', { skip }, async () => {
  const o = await reg(); const m = await join(o, 'MEMBER');
  const key = await call('POST', '/api-keys', o.tok, { name: 'kunci uji', scopes: ['messages:read'] });
  assert.equal(key.status, 201, key.raw);
  const r = await act(o.tenantId, o.userId, 'disable');
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual(r.body.data, { user_id: o.userId, account_status: 'DISABLED' });
  assert.equal((await login(o.email)).status, 401);
  assert.equal((await call('GET', '/auth/me', o.tok)).status, 401);
  assert.equal((await refresh(o.refresh)).status, 401);
  assert.equal((await call('POST', '/auth/reset-password', undefined, { email: o.email, recovery_code: o.codes[0], new_password: 'sandi-baru-panjang-2' })).status, 400, 'akun nonaktif tidak boleh mengatur ulang sandi');
  assert.equal((await call('GET', '/chats', key.body.data.key)).status, 200, 'API key milik workspace tidak ikut mati (batas yang didokumentasikan)');
  assert.equal((await login(m.email, PW, o.tenantId)).status, 200, 'anggota lain tidak terdampak');
  assert.equal((await accountOf(o.tenantId, o.userId)).account_status, 'DISABLED');

  const e = await act(o.tenantId, o.userId, 'enable');
  assert.equal(e.status, 200, e.raw);
  assert.deepEqual(e.body.data, { user_id: o.userId, account_status: 'ACTIVE' });
  assert.equal((await login(o.email)).status, 200);
  assert.equal((await call('GET', '/auth/me', o.tok)).status, 401, 'token lama tidak hidup kembali');
  assert.equal((await refresh(o.refresh)).status, 401);

  const pa = await plat(`SELECT action, reason, details FROM platform_audit_logs WHERE tenant_id = $1 ORDER BY id`, [o.tenantId]);
  assert.deepEqual(pa.map((x: any) => x.action), ['account.disabled', 'account.enabled']);
  assert.equal(pa[0].reason, 'pemilik minta lewat telepon'); assert.equal(pa[0].details.user_id, o.userId);
  const wa = await tq(o.tenantId, `SELECT action, actor_email, actor_user_id, target_id, target_email, details FROM audit_logs WHERE action LIKE 'account.%abled' ORDER BY created_at`);
  assert.deepEqual(wa.map((x: any) => x.action), ['account.disabled', 'account.enabled']);
  assert.equal(wa[0].actor_email, 'platform'); assert.equal(wa[0].actor_user_id, null); assert.equal(wa[0].target_id, o.userId); assert.equal(wa[0].target_email, o.email);
  assert.doesNotMatch(JSON.stringify(wa), /telepon/, 'alasan internal tidak boleh terlihat workspace');
});

test('akun yang juga anggota workspace lain: jumlahnya terlihat dan jejak ditulis di SEMUA workspace', { skip }, async () => {
  const other = await reg(); const o = await join(other, 'MEMBER');
  assert.equal((await accountOf(o.tenantId, o.userId)).other_workspaces, 1);
  assert.equal((await act(o.tenantId, o.userId, 'disable')).status, 200);
  assert.equal((await tq(other.tenantId, `SELECT 1 FROM audit_logs WHERE action = 'account.disabled' AND target_id = $1`, [o.userId])).length, 1);
});

test('kode pemulihan: 8 kode sekali tampil, kode lama hangus, kode baru dapat mengatur ulang sandi; kode tidak pernah tercatat', { skip }, async () => {
  const o = await reg(); sent.length = 0;
  const r = await act(o.tenantId, o.userId, 'recovery-codes');
  assert.equal(r.status, 200, r.raw);
  assert.equal(r.headers['cache-control'], 'no-store');
  const { recovery_codes: codes, ...rest } = r.body.data;
  assert.deepEqual(rest, { user_id: o.userId, email: o.email });
  assert.equal(codes.length, 8);
  const reset = (recovery_code: string) => call('POST', '/auth/reset-password', undefined, { email: o.email, recovery_code, new_password: 'sandi-baru-panjang-2' });
  assert.equal((await reset(o.codes[0]!)).status, 400, 'kode lama harus hangus');
  assert.equal((await call('GET', '/auth/me', o.tok)).status, 200, 'penerbitan kode saja tidak memutus sesi');
  assert.equal((await reset(codes[0])).status, 200);
  assert.equal((await login(o.email, 'sandi-baru-panjang-2')).status, 200);

  await new Promise((ok) => setTimeout(ok, 50));
  const logs = JSON.stringify([await plat(`SELECT * FROM platform_audit_logs WHERE tenant_id = $1`, [o.tenantId]), await tq(o.tenantId, `SELECT * FROM audit_logs`), sent]);
  for (const c of codes) assert.ok(!logs.includes(c) && !logs.includes(c.replace(/^RC-|-/g, '')), 'kode pemulihan bocor ke audit atau notifikasi');
  assert.equal((await tq(o.tenantId, `SELECT 1 FROM audit_logs WHERE action = 'account.recovery_issued' AND actor_email = 'platform'`)).length, 1);
  const msg = sent.find((s) => /kode pemulihan/i.test(s))!;
  assert.ok(msg, 'pemilik platform harus diberi tahu'); assert.ok(!msg.includes(o.email), 'surel harus tersamar');
});

test('nonaktifkan dan aktifkan memberi notifikasi ke pemilik platform dengan surel tersamar', { skip }, async () => {
  const o = await reg(); sent.length = 0;
  await act(o.tenantId, o.userId, 'disable'); await act(o.tenantId, o.userId, 'enable');
  await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(sent.some((s) => /Nonaktifkan akun/.test(s)) && sent.some((s) => /Aktifkan akun/.test(s)), sent.join('\n---\n'));
  assert.ok(sent.every((s) => !s.includes(o.email) && !s.includes('telepon')));
});

test('keadaan salah dan kode salah: 409/401, tidak ada yang berubah; keadaan salah tidak mengonsumsi kode', { skip }, async () => {
  const o = await reg();
  clock += 30; const otp = ADMIN.code();
  const body = { reason: 'uji keadaan', otp };
  const a = await P('POST', `/workspaces/${o.tenantId}/owners/${o.userId}/enable`, body);
  assert.equal(a.status, 409); assert.equal(a.body.error.code, 'INVALID_STATE');
  assert.equal((await P('POST', `/workspaces/${o.tenantId}/owners/${o.userId}/disable`, body)).status, 200, 'kode yang sama masih dapat dipakai');
  assert.equal((await act(o.tenantId, o.userId, 'disable')).status, 409);
  const rc = await act(o.tenantId, o.userId, 'recovery-codes');
  assert.equal(rc.status, 409, 'akun nonaktif: aktifkan dulu');
  const bad = await act(o.tenantId, o.userId, 'enable', { otp: '000000' });
  assert.equal(bad.status, 401); assert.equal(bad.body.error.code, 'INVALID_OTP');
  assert.equal((await accountOf(o.tenantId, o.userId)).account_status, 'DISABLED');
  for (const b of [{ otp: ADMIN.code() }, { reason: 'x', otp: ADMIN.code() }, { reason: 'alasan sah' }, { reason: 'alasan sah', otp: '123456', extra: 1 }]) {
    assert.equal((await P('POST', `/workspaces/${o.tenantId}/owners/${o.userId}/enable`, b)).status, 400, JSON.stringify(b));
  }
});

test('pagar: hanya akun OWNER workspace itu; akun admin platform dilindungi (termasuk diri sendiri); token workspace ditolak', { skip }, async () => {
  const o = await reg(); const other = await reg(); const m = await join(o, 'MEMBER');
  for (const a of ['disable', 'enable', 'recovery-codes'] as Act[]) {
    assert.equal((await act(o.tenantId, m.userId, a)).status, 404, `${a}: bukan OWNER`);
    assert.equal((await act(o.tenantId, other.userId, a)).status, 404, `${a}: OWNER workspace lain`);
    assert.equal((await act(o.tenantId, 'bukan-uuid', a)).status, 404);
    const self = await act(ADMIN.u.tenantId, ADMIN.u.userId, a);
    assert.equal(self.status, 409, `${a}: admin platform`); assert.equal(self.body.error.code, 'PROTECTED_ACCOUNT');
    clock += 30;
    assert.equal((await call('POST', `/platform/workspaces/${o.tenantId}/owners/${o.userId}/${a}`, o.tok, { reason: 'coba', otp: ADMIN.code() })).status, 401);
  }
  assert.equal((await login(o.email)).status, 200); assert.equal((await login(other.email)).status, 200);
  await plat(`UPDATE tenants SET status = 'DELETED', deleted_at = now() WHERE id = $1`, [o.tenantId]);
  assert.equal((await act(o.tenantId, o.userId, 'disable')).status, 404, 'workspace terhapus');
});
