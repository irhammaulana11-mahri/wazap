import { test, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skipDb = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { createPlatformNotifier, buildRegistrationText, maskEmail, neutralize } = await import('../src/modules/platform/platform.notifier.js');
const { loadConfig } = await import('../src/config/env.js');
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw', CHAT = '-1001234567890';
const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const mk = (post: any, o: any = {}) => {
  const logs: any[] = []; let t = 1_700_000_000_000;
  const n = createPlatformNotifier({ token: TOKEN, chatId: CHAT, dashboardBaseUrl: 'https://wazap.example.org/', retryDelaysMs: [0, 1, 1], post, now: () => t, log: { warn: (a: object, m?: string) => logs.push([a, m]) }, ...o });
  return { n, logs, advance: (ms: number) => { t += ms; } };
};
const reg = (n: any, name = 'Toko Uji', email = 'budi.santoso@gmail.com', id = 'aaaaaaaa-0000-4000-8000-000000000001') => n.registrationPending({ tenantId: id, tenantName: name, ownerEmail: email });
const ok = async () => ({ statusCode: 200, durationMs: 1 });

test('pesan: nama, surel TERSAMAR, waktu, dan tautan konsol; tanpa surel lengkap, token, atau IP', () => {
  const sent: any[] = []; const { n } = mk(async (url: string, body: string) => { sent.push({ url, body: JSON.parse(body) }); return { statusCode: 200, durationMs: 1 }; });
  reg(n); return tick().then(() => {
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
    assert.equal(sent[0].body.chat_id, CHAT); assert.equal(sent[0].body.disable_web_page_preview, true); assert.equal(sent[0].body.parse_mode, undefined, 'teks polos, bukan Markdown/HTML');
    const text: string = sent[0].body.text;
    assert.match(text, /Pendaftaran workspace baru menunggu persetujuan/); assert.match(text, /Workspace: Toko Uji/); assert.match(text, /Pemilik: bu\*\*\*\uFF20gmail\[\.\]com/);
    assert.match(text, /Konsol: https:\/\/wazap\.example\.org\/platform\/workspaces\/aaaaaaaa-0000-4000-8000-000000000001/); assert.match(text, /Waktu: \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC/);
    assert.doesNotMatch(text, /budi\.santoso/, 'surel lengkap tidak boleh dikirim'); assert.doesNotMatch(text, new RegExp(TOKEN));
  });
});

test('pembersihan teks pengguna: URL, domain, sebut-pengguna, karakter kontrol/arah, dan panjang', () => {
  assert.equal(neutralize('Lihat http://evil.example/x sekarang'), 'Lihat [tautan] sekarang');
  assert.equal(neutralize('toko.com'), 'toko[.]com'); assert.equal(neutralize('PT. Maju Jaya'), 'PT. Maju Jaya', 'titik biasa dipertahankan');
  assert.ok(!neutralize('@admin tolong').includes('@'), 'sebut-pengguna dinetralkan');
  assert.equal(neutralize('a\u202Eb\u0000c\nd'), 'a b c d', 'kontrol dan pengarah arah diganti spasi');
  assert.equal(neutralize('x'.repeat(200)).length, 60);
  assert.equal(maskEmail('ab@x.org'), 'a***\uFF20x[.]org'); assert.ok(!maskEmail('budi@evil.example').includes('budi'));
  const t = buildRegistrationText({ tenantId: 'id', tenantName: 'spam http://phish.example/login', ownerEmail: 'a@b.co', at: new Date(0) });
  assert.doesNotMatch(t, /phish\.example/, 'tautan phishing di nama workspace tidak boleh lolos');
});

test('dinonaktifkan tanpa token atau chat: tidak ada pengiriman dan tidak melempar', async () => {
  let calls = 0; for (const o of [{ token: undefined }, { chatId: undefined }, { token: '', chatId: '' }]) { const { n } = mk(async () => { calls++; return { statusCode: 200, durationMs: 1 }; }, o); assert.equal(n.enabled, false); reg(n); }
  await tick(); assert.equal(calls, 0);
});

test('percobaan ulang: gagal dua kali lalu sukses = 3 pengiriman; 429/5xx diulang; 401/403 permanen = 1 pengiriman', async () => {
  let n1 = 0; const a = mk(async () => (++n1 < 3 ? { errorCode: 'TIMEOUT', durationMs: 1 } : { statusCode: 200, durationMs: 1 })); reg(a.n); await tick(60); assert.equal(n1, 3); assert.equal(a.logs.length, 0, 'berhasil: tanpa log galat');
  let n2 = 0; const b = mk(async () => (++n2 === 1 ? { statusCode: 429, durationMs: 1 } : { statusCode: 200, durationMs: 1 })); reg(b.n); await tick(40); assert.equal(n2, 2);
  for (const sc of [401, 403, 400, 404]) { let c = 0; const x = mk(async () => { c++; return { statusCode: sc, durationMs: 1 }; }); reg(x.n); await tick(40); assert.equal(c, 1, `status ${sc} permanen`); assert.equal(x.logs.length, 1); }
});

test('gagal terus: dicatat SEKALI tanpa token, surel, nama workspace, atau isi pesan; pengirim yang melempar tidak merusak apa pun', async () => {
  const { n, logs } = mk(async () => { throw new Error(`boom https://api.telegram.org/bot${TOKEN}/sendMessage budi.santoso@gmail.com`); });
  reg(n, 'Rahasia Corp', 'budi.santoso@gmail.com'); await tick(60);
  assert.equal(logs.length, 1); const dump = JSON.stringify(logs);
  for (const bad of [TOKEN, 'budi', 'Rahasia', 'gmail', CHAT]) assert.ok(!dump.includes(bad), `log tidak boleh memuat ${bad}`);
  assert.equal(logs[0][0].event, 'platform_notify_failed'); assert.equal(logs[0][0].errorCode, 'EXCEPTION');
});

test('TIDAK memblokir: pengirim yang menggantung tidak menahan pemanggil, dan panggilan tidak pernah melempar', () => {
  const { n } = mk(() => new Promise(() => {}));
  const t0 = Date.now(); reg(n); reg(n); assert.ok(Date.now() - t0 < 50, 'kembali segera');
  assert.doesNotThrow(() => n.registrationPending(null as any));
});

test('pembatas per jam: kelebihan tidak dikirim, dihitung, dan disebut pada pesan jam berikutnya', async () => {
  const sent: string[] = []; const { n, advance } = mk(async (_u: string, body: string) => { sent.push(JSON.parse(body).text); return { statusCode: 200, durationMs: 1 }; }, { maxPerHour: 2 });
  for (let i = 0; i < 5; i++) reg(n, `WS ${i}`); await tick(); assert.equal(sent.length, 2, '2 terkirim, 3 ditahan');
  advance(3_600_001); reg(n, 'WS baru'); await tick(); assert.equal(sent.length, 3);
  assert.match(sent[2]!, /3 pendaftaran lain pada jam sebelumnya tidak diberitahukan/); assert.doesNotMatch(sent[0]!, /tidak diberitahukan/);
  reg(n, 'WS lagi'); await tick(); assert.doesNotMatch(sent[3] ?? '', /tidak diberitahukan/, 'catatan hanya sekali');
});

test('config: token dan chat harus diisi bersamaan dan berformat benar; kosong keduanya = nonaktif; nilai tidak bocor di pesan galat', () => {
  const base = { JWT_SECRET: 'x'.repeat(40) } as Record<string, string>; const L = (e: Record<string, string>) => loadConfig({ ...base, ...e } as NodeJS.ProcessEnv);
  assert.equal(L({}).PLATFORM_TELEGRAM_BOT_TOKEN, undefined); assert.equal(L({ PLATFORM_TELEGRAM_BOT_TOKEN: '', PLATFORM_TELEGRAM_CHAT_ID: '' }).PLATFORM_TELEGRAM_CHAT_ID, undefined);
  const both = L({ PLATFORM_TELEGRAM_BOT_TOKEN: TOKEN, PLATFORM_TELEGRAM_CHAT_ID: CHAT }); assert.equal(both.PLATFORM_TELEGRAM_BOT_TOKEN, TOKEN); assert.equal(both.PLATFORM_NOTIFY_MAX_PER_HOUR, 20);
  assert.equal(L({ PLATFORM_TELEGRAM_BOT_TOKEN: TOKEN, PLATFORM_TELEGRAM_CHAT_ID: '@kanal_uji' }).PLATFORM_TELEGRAM_CHAT_ID, '@kanal_uji');
  assert.throws(() => L({ PLATFORM_TELEGRAM_BOT_TOKEN: TOKEN }), /harus diisi bersamaan/); assert.throws(() => L({ PLATFORM_TELEGRAM_CHAT_ID: CHAT }), /harus diisi bersamaan/);
  for (const [k, v] of [['PLATFORM_TELEGRAM_BOT_TOKEN', 'bukan-token'], ['PLATFORM_TELEGRAM_CHAT_ID', 'abc'], ['PLATFORM_NOTIFY_MAX_PER_HOUR', '0']] as const) {
    assert.throws(() => L({ PLATFORM_TELEGRAM_BOT_TOKEN: TOKEN, PLATFORM_TELEGRAM_CHAT_ID: CHAT, [k]: v }), (e: Error) => e.message.includes(k) && !e.message.includes(TOKEN) && !e.message.includes(v === '0' ? '\u0000' : v));
  }
});

// ---- integrasi lewat rute pendaftaran ----
const t = skipDb ? null : await createTestDb(10); const db = t?.db as any;
const spy = () => { const calls: any[] = []; return { calls, notifier: { enabled: true, registrationPending: (i: any) => { calls.push(i); } } }; };
const mkApp = (mode: 'open' | 'required', notifier: any) => buildApp({ identity: createIdentityService(db, { registrationApproval: mode }), platformNotifier: notifier, checkDb: async () => true, apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 }, limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })() } as any);
after(async () => { await t?.drop(); });
const post = (app: any, email: string, name = 'WS Uji') => app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email, password: 'kata-sandi-panjang-1', tenant_name: name } });

test('integrasi: pendaftaran PENDING memanggil notifikasi tepat sekali dengan id, nama, dan surel; open dan EMAIL_TAKEN tidak', { skip: skipDb }, async () => {
  const s = spy(); const app = mkApp('required', s.notifier); const email = `ntf${Date.now()}@x.test`;
  const r = await post(app, email, 'Toko Notif'); assert.equal(r.statusCode, 202); assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0], { tenantId: r.json().data.tenant.id, tenantName: 'Toko Notif', ownerEmail: email });
  const dup = await post(app, email); assert.equal(dup.statusCode, 409); assert.equal(s.calls.length, 1, 'gagal (EMAIL_TAKEN) tidak memberi notifikasi');
  await app.close();
  const s2 = spy(); const open = mkApp('open', s2.notifier); const o = await post(open, `open${Date.now()}@x.test`); assert.equal(o.statusCode, 201); assert.equal(s2.calls.length, 0, 'mode open tidak memberi notifikasi'); await open.close();
});

test('integrasi: notifikasi yang melempar atau menggantung tidak menggagalkan atau menunda pendaftaran', { skip: skipDb }, async () => {
  const bad = mkApp('required', { enabled: true, registrationPending: () => { throw new Error('boom'); } });
  const r = await post(bad, `thr${Date.now()}@x.test`); assert.equal(r.statusCode, 202); assert.equal(r.json().data.status, 'PENDING_APPROVAL'); await bad.close();
  const hang = createPlatformNotifier({ token: TOKEN, chatId: CHAT, post: () => new Promise(() => {}) }); const slow = mkApp('required', hang);
  const t0 = Date.now(); const r2 = await post(slow, `hng${Date.now()}@x.test`); assert.equal(r2.statusCode, 202); assert.ok(Date.now() - t0 < 3000, 'pendaftaran tidak menunggu pengiriman'); await slow.close();
});
