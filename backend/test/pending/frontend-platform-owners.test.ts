// Tes penerimaan frontend: kelola akun pemilik di konsol platform (ADR-065). Setelah lulus, pindahkan ke backend/test/ (sesuaikan jalur `here`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../frontend/src/', import.meta.url));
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
