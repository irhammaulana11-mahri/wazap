import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PLATFORM_MAX_FAILED_OTP = '20';
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { config } = await import('../src/config/env.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createSettingsService } = await import('../src/modules/tenant/settings.service.js');
const { createPlatformService } = await import('../src/modules/platform/platform.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { createCredentialCrypto, parseKeyring } = await import('../src/security/credential-crypto.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');
const { base32Decode, totpAt } = await import('../src/security/totp.js');

const cr = createCredentialCrypto(parseKeyring(`1:${crypto.randomBytes(32).toString('base64')}`));
const t = skip ? null : await createTestDb(15); const db = t?.db as any; let clock = 1_900_000_000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mq-'));
const platform = skip ? (null as any) : createPlatformService(db, { crypto: cr, now: () => clock });
const identity = skip ? (null as any) : createIdentityService(db);
const app = skip ? (null as any) : buildApp({ identity, settings: createSettingsService(db), platform, media: createMediaService(db, { storage: createMediaStorage(dir) }), checkDb: async () => true, apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 },
  limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })() } as any);
after(async () => { await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0; const PW = 'kata-sandi-panjang-1';
const call = async (method: string, url: string, tok?: string, payload?: any, headers: Record<string, string> = {}) => { const r = await app.inject({ method, url: `/api/v1${url}`, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, payload }); let body: any; try { body = r.json(); } catch { body = null; } return { status: r.statusCode as number, body }; };
const ADMIN = skip ? (null as any) : await (async () => {
  const email = `qa${++n}@x.test`; await identity.register({ email, password: PW, tenantName: 'Admin' }); const e = await platform.createAdmin(email); const secret = base32Decode(e.secretBase32); const code = () => totpAt(secret, clock);
  clock += 30; const l = await call('POST', '/platform/auth/login', undefined, { email, password: PW }); const v = await call('POST', '/platform/auth/verify', undefined, { mfa_token: l.body.data.mfa_token, code: code() });
  return { code, tok: v.body.data.access_token as string };
})();
const P = (method: string, url: string, payload?: any) => call(method, `/platform${url}`, ADMIN.tok, payload);
const quota = (id: string, body: any) => { clock += 30; return P('PATCH', `/workspaces/${id}/quotas`, { ...body, reason: 'uji kuota media', otp: ADMIN.code() }); };
const blob = (kb: number) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(kb * 1024 - 8, 0x41)]);
const upload = (tok: string, name: string, kb: number) => call('POST', `/media?filename=${name}`, tok, blob(kb), { 'content-type': 'application/octet-stream' });
async function ws() { const r = await identity.register({ email: `qw${++n}@x.test`, password: PW, tenantName: `Kuota ${n}` }); return { tok: r.accessToken as string, id: r.tenant.id as string }; }

test('konsol: pemakaian penyimpanan terlihat di daftar dan detail (byte persis, MB dibulatkan ke atas); nama berkas tidak pernah muncul', { skip }, async () => {
  const w = await ws(); await upload(w.tok, 'rahasia-pelanggan.png', 600);
  const d = (await P('GET', `/workspaces/${w.id}`)).body.data; assert.equal(d.used.storage_bytes, 600 * 1024); assert.equal(d.used.storage_mb, 1); assert.equal(d.limits.max_storage_mb, 100);
  const l = (await P('GET', `/workspaces?q=${encodeURIComponent(`Kuota`)}&status=ALL&page_size=100`)).body.data.find((x: any) => x.id === w.id); assert.equal(l.used.storage_bytes, 600 * 1024);
  assert.ok(!JSON.stringify([d, l]).includes('rahasia-pelanggan'), 'nama berkas tidak boleh tampil di konsol platform');
});

test('kuota: dapat diubah pemilik platform; di bawah pemakaian 409; di atas batas mutlak 400; berlaku seketika bagi unggahan berikutnya', { skip }, async () => {
  const w = await ws(); assert.equal((await upload(w.tok, 'a.png', 900)).status, 201); assert.equal((await upload(w.tok, 'b.png', 900)).status, 201);   // 1,8 MB terpakai
  const below = await quota(w.id, { max_storage_mb: 1 }); assert.equal(below.status, 409); assert.equal(below.body.error.code, 'LIMIT_BELOW_USAGE'); assert.match(below.body.error.message, /max_storage_mb/);
  const over = await quota(w.id, { max_storage_mb: config.LIMIT_CEIL_STORAGE_MB + 1 }); assert.equal(over.status, 400);
  assert.equal((await quota(w.id, { max_storage_mb: 2 })).status, 200);                                                        // tepat di atas pemakaian (1,8 MB -> 2 MB)
  assert.equal((await upload(w.tok, 'c.png', 400)).status, 409, 'kuota 2 MB: 1,8 + 0,4 melampaui');
  assert.equal((await quota(w.id, { max_storage_mb: 3 })).status, 200); assert.equal((await upload(w.tok, 'c.png', 400)).status, 201, 'setelah dinaikkan, muat');
  const s = (await call('GET', '/tenant/settings', w.tok)).body.data; assert.deepEqual([s.limits.max_storage_mb, s.used.storage_mb, s.editable], [3, 3, false]);
  const own = await call('PATCH', '/tenant/settings', w.tok, { max_storage_mb: 999 }); assert.equal(own.status, 403); assert.equal(own.body.error.code, 'QUOTA_MANAGED_BY_PLATFORM', 'OWNER tetap tidak dapat mengubah kuota sendiri');
});

test('kuota bawaan: platform mengubah max_storage_mb bawaan; hanya workspace BARU yang memakainya', { skip }, async () => {
  const before = await ws(); clock += 30;
  const r = await P('PATCH', '/defaults', { max_storage_mb: 250, reason: 'uji bawaan', otp: ADMIN.code() }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.data.limits.max_storage_mb, 250);
  try {
    const after2 = await ws(); assert.equal((await call('GET', '/tenant/settings', after2.tok)).body.data.limits.max_storage_mb, 250);
    assert.equal((await call('GET', '/tenant/settings', before.tok)).body.data.limits.max_storage_mb, 100, 'workspace lama tidak berubah');
  } finally { clock += 30; await P('PATCH', '/defaults', { max_storage_mb: 100, reason: 'pulihkan', otp: ADMIN.code() }); }
});
