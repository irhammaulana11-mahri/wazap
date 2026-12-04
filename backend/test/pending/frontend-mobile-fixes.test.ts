// Tes penerimaan frontend: sisa tampilan ponsel. Setelah lulus, pindahkan ke backend/test/ (sesuaikan jalur `here`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const src = (f: string) => fs.readFileSync(`${here}../../../frontend/src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('chat: bilah pilihan sesi dan tombol melipat di ponsel', () => {
  assert.match(src('pages/ChatsPage.tsx'), /className="[^"]*\bflex-wrap\b[^"]*">\s*(?:\{\}\s*)?<div className="[^"]*">\s*<Smartphone/);
});

test('profil: email panjang tidak melebarkan halaman', () => {
  assert.match(src('pages/ProfilePage.tsx'), /<h1 className="[^"]*\b(break-all|truncate)\b[^"]*">\s*\{user\?\.email\}/);
});

test('audit: kartu ponsel menampilkan rincian perubahan seperti tabel', () => {
  const p = src('pages/AuditLogsPage.tsx');
  const kartu = p.slice(p.indexOf('md:hidden'), p.indexOf('hidden md:block'));
  assert.match(kartu, /details\??\.changes|<AuditDetails\b/);
});
