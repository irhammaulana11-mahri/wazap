// Kelola akun pemilik di konsol platform (ADR-065): kontrak frontend.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
const api = strip(fs.readFileSync(`${root}services/platformApi.ts`, 'utf8'));
// Halaman detail beserta komponen platform (bila dipecah).
const ui = walk(root).filter((f) => /pages\/platform\/PlatformWorkspaceDetailPage|components\/platform\//.test(f)).map((f) => strip(fs.readFileSync(f, 'utf8'))).join('\n');

test('klien platform memanggil tiga endpoint akun pemilik dengan reason dan otp', () => {
  for (const p of ['disable', 'enable', 'recovery-codes']) assert.match(api, new RegExp(`/owners/\\$\\{[^}]+\\}/${p}`), p);
  for (const f of ['account_status', 'other_workspaces', 'platform_admin', 'recovery_codes']) assert.match(api, new RegExp(`\\b${f}\\b`), f);
});

test('detail workspace menampilkan status akun, workspace lain, perlindungan admin, dan ketiga tindakan', () => {
  for (const f of ['account_status', 'other_workspaces', 'platform_admin']) assert.match(ui, new RegExp(`\\.${f}\\b`), f);
  for (const t of [/Nonaktifkan akun/i, /Aktifkan akun/i, /Terbitkan kode pemulihan/i]) assert.match(ui, t);
});

test('peringatan penting ditampilkan sebelum bertindak', () => {
  assert.match(ui, /identitas/i, 'pastikan identitas pemohon sebelum menerbitkan kode');
  assert.match(ui, /API key[\s\S]{0,120}(tetap|tidak ikut)/i, 'menonaktifkan akun tidak mematikan API key');
  assert.match(ui, /PROTECTED_ACCOUNT|\.platform_admin\b/);
});

test('kode pemulihan sekali tampil: tidak disimpan di peramban, tidak dicatat, tidak di-cache kueri', () => {
  const all = api + ui;
  assert.doesNotMatch(all, /(localStorage|sessionStorage)[^\n]*recovery|recovery[^\n]*(localStorage|sessionStorage)/i);
  assert.doesNotMatch(all, /console\.\w+\([^)]*(recovery|codes)/i);
  assert.doesNotMatch(all, /setQueryData\([^)]*recovery/i);
  assert.match(ui, /sekali/i, 'beri tahu bahwa kode hanya tampil sekali');
});

test('label jejak audit baru dikenal di halaman audit', () => {
  const pages = walk(`${root}pages`).map((f) => strip(fs.readFileSync(f, 'utf8'))).join('\n');
  for (const a of ['account.disabled', 'account.enabled', 'account.recovery_issued']) assert.ok(pages.includes(a), a);
});

// ---- Putaran perbaikan hasil tinjauan (render konsol di lebar 360 px) ----
test('TOTP salah (401 INVALID_OTP) tidak membuang sesi platform; 401 lain tetap membuangnya', async () => {
  const mod = await import(`${root}services/platformApi.ts`);
  const asli = globalThis.fetch;
  const jawab = (code: string) => { globalThis.fetch = (async () => new Response(JSON.stringify({ success: false, error: { code, message: 'x' } }), { status: 401 })) as typeof fetch; };
  const panggil = () => mod.platformApi.disableOwner('w', 'u', { reason: 'alasan', otp: '000000' });
  try {
    mod.platformSession.set('token-uji'); jawab('INVALID_OTP');
    await assert.rejects(panggil);
    assert.equal(mod.platformSession.get(), 'token-uji', 'salah ketik TOTP tidak boleh mengeluarkan operator');
    jawab('UNAUTHORIZED');
    await assert.rejects(panggil);
    assert.equal(mod.platformSession.get(), null, 'sesi yang benar-benar berakhir tetap dibuang');
  } finally { globalThis.fetch = asli; mod.platformSession.clear(); }
});

test('pesan TOTP salah hanya untuk INVALID_OTP, bukan semua status 401', () => {
  assert.doesNotMatch(ui, /status\s*===\s*401\s*\|\|[^)]*INVALID_OTP/);
});

test('modal kode pemulihan muat di layar pendek dan dapat digulir (tombol tutup terjangkau)', () => {
  const i = ui.indexOf('{issuedRecovery && (');
  assert.ok(i >= 0, 'modal kode pemulihan');
  const modal = ui.slice(i, i + 1500);
  assert.match(modal, /max-h-/);
  assert.match(modal, /overflow-y-auto/);
});

test('kode dibuang juga dari state mutasi saat modal ditutup', () => {
  assert.match(ui, /issueRecoveryMutation\.reset\(\)/);
});
