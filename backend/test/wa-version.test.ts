import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createWaVersionResolver, isValidVersion } = await import('../src/modules/whatsapp/wa-version.js');
const { loadConfig } = await import('../src/config/env.js');

const NEW = [2, 3000, 1056900488];
const mk = (fetcher: any, o: any = {}) => { let t = 1_000_000; const clock = { t: () => t, advance: (ms: number) => { t += ms; } };
  const calls = { n: 0 }; const f = (s: AbortSignal) => { calls.n++; return fetcher(s, calls.n); };
  const logs: any[] = []; const log = { info: (o: object, m?: string) => logs.push(['info', o, m]), warn: (o: object, m?: string) => logs.push(['warn', o, m]) };
  return { r: createWaVersionResolver({ mode: 'auto', ttlMs: 60_000, failTtlMs: 5_000, timeoutMs: 40, fetcher: f, now: clock.t, log, ...o }), clock, calls, logs }; };

test('auto: versi diambil sekali dan di-cache selama TTL; diambil ulang setelah TTL', async () => {
  const { r, clock, calls } = mk(async () => ({ version: NEW, isLatest: true }));
  for (let i = 0; i < 5; i++) assert.deepEqual(await r.get(), NEW);
  assert.equal(calls.n, 1);
  clock.advance(59_000); await r.get(); assert.equal(calls.n, 1, 'masih dalam TTL');
  clock.advance(2_000); await r.get(); assert.equal(calls.n, 2, 'TTL lewat: ambil ulang');
});

test('panggilan serentak berbagi satu permintaan (single-flight)', async () => {
  const { r, calls } = mk(async () => { await new Promise((res) => setTimeout(res, 10)); return { version: NEW, isLatest: true }; });
  const all = await Promise.all(Array.from({ length: 8 }, () => r.get()));
  assert.equal(calls.n, 1); assert.ok(all.every((v) => v === all[0]));
});

test('gagal tanpa versi sebelumnya: undefined (versi pustaka), tidak melempar, dan jeda sebelum mencoba lagi', async () => {
  const { r, clock, calls, logs } = mk(async () => { throw new Error('jaringan putus'); });
  assert.equal(await r.get(), undefined);
  assert.equal(await r.get(), undefined); assert.equal(calls.n, 1, 'sambung ulang beruntun tidak menunggu timeout lagi (jeda gagal)');
  clock.advance(6_000); await r.get(); assert.equal(calls.n, 2, 'setelah jeda: coba lagi');
  assert.ok(logs.some((l) => l[0] === 'warn' && /gagal mengambil versi/.test(l[2])));
});

test('gagal setelah pernah sukses: memakai versi sukses terakhir walau basi', async () => {
  let fail = false;
  const { r, clock } = mk(async () => { if (fail) throw new Error('x'); return { version: NEW, isLatest: true }; });
  assert.deepEqual(await r.get(), NEW); fail = true; clock.advance(120_000);
  assert.deepEqual(await r.get(), NEW, 'cadangan: versi terakhir yang berhasil');
});

test('isLatest=false (pustaka mengembalikan versi bawaan karena gagal membaca) dan versi cacat dianggap GAGAL, bukan hasil segar', async () => {
  const a = mk(async () => ({ version: [2, 3000, 1043857760], isLatest: false })); assert.equal(await a.r.get(), undefined);
  for (const bad of [[2, 3000], ['2', 3000, 1], [0, 1, 2], [2, 3000, -1], [2, 3000, 1e15], [2, 3000, 1.5]]) { const b = mk(async () => ({ version: bad as number[], isLatest: true })); assert.equal(await b.r.get(), undefined, JSON.stringify(bad)); }
  assert.equal(isValidVersion(NEW), true); assert.equal(isValidVersion([2, 3000]), false);
});

test('timeout: pengambilan yang menggantung tidak menahan sambungan lebih lama dari timeoutMs', async () => {
  const { r } = mk(() => new Promise(() => {}), { timeoutMs: 30 });
  const t0 = Date.now(); assert.equal(await r.get(), undefined); assert.ok(Date.now() - t0 < 500, 'kembali segera setelah timeout');
});

test('mode builtin dan versi dipatok tidak pernah memanggil jaringan', async () => {
  const b = mk(async () => ({ version: NEW }), { mode: 'builtin' }); assert.equal(await b.r.get(), undefined); assert.equal(b.calls.n, 0);
  const p = mk(async () => ({ version: NEW }), { mode: '2.3000.999' }); assert.deepEqual(await p.r.get(), [2, 3000, 999]); assert.equal(p.calls.n, 0);
});

test('config: WA_WEB_VERSION menerima auto/builtin/x.y.z dan menolak yang lain saat start; bawaan auto', () => {
  const base = { JWT_SECRET: 'x'.repeat(40) } as Record<string, string>; const L = (extra: Record<string, string>) => loadConfig({ ...base, ...extra } as NodeJS.ProcessEnv);
  assert.equal(L({}).WA_WEB_VERSION, 'auto'); assert.equal(L({ WA_WEB_VERSION: 'builtin' }).WA_WEB_VERSION, 'builtin'); assert.equal(L({ WA_WEB_VERSION: '2.3000.1056900488' }).WA_WEB_VERSION, '2.3000.1056900488');
  for (const bad of ['latest', '2.3000', '2.3000.abc', '2.3000.1; rm -rf', '']) assert.throws(() => L({ WA_WEB_VERSION: bad }), /WA_WEB_VERSION/, bad);
  assert.equal(L({}).WA_WEB_VERSION_TTL_MINUTES, 360);
});

test('adaptor Baileys benar-benar meneruskan versi ke makeWASocket dan menunggunya di connect() (pemindai sumber)', () => {
  const src = fs.readFileSync(new URL('../src/modules/whatsapp/baileys-adapter.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const conn = src.slice(src.indexOf('async connect()'), src.indexOf('sock.ev.on(', src.indexOf('async connect()')));
  assert.match(conn, /await this\.versions\.get\(\)/, 'connect() tidak menunggu versi');
  assert.match(conn, /makeWASocket\(\{[\s\S]*\.\.\.\(version \? \{ version \} : \{\}\)/, 'versi tidak diteruskan ke makeWASocket');
  const workers = fs.readFileSync(new URL('../src/runtime/workers.ts', import.meta.url), 'utf8');
  assert.match(workers, /createBaileysAdapterFactory\(\{ log \}\)/, 'worker harus memakai pabrik yang membawa logger');
});
