// Tes penerimaan frontend: tampilan ponsel. Setelah lulus, pindahkan ke backend/test/ (sesuaikan jalur `here`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const src = (f: string) => fs.readFileSync(`${here}../../../frontend/src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('chat: tinggi kotak tidak dipotong di ponsel (komposer tetap terlihat)', () => {
  const p = src('pages/ChatsPage.tsx');
  assert.doesNotMatch(p, /(?<![\w:-])max-h-\[780px\]/, 'max-h tanpa awalan md: memotong komposer di ponsel');
});

test('chat: ponsel menampilkan daftar ATAU percakapan, dengan tombol kembali', () => {
  const p = src('pages/ChatsPage.tsx');
  assert.match(p, /selectedChat[^`'"}]*\?\s*['"`][^'"`]*\bhidden md:flex/, 'daftar harus tersembunyi di ponsel saat percakapan terbuka');
  assert.match(p, /aria-label=["']Kembali ke daftar obrolan["']/);
  assert.match(p, /setSelectedChat\(null\)/);
});

for (const page of ['pages/ContactsPage.tsx', 'pages/AuditLogsPage.tsx']) {
  test(`${page}: kartu di ponsel, tabel mulai md`, () => {
    const p = src(page);
    assert.match(p, /\bmd:hidden\b/, 'tampilan kartu khusus ponsel');
    assert.match(p, /\bhidden md:(block|table)\b/, 'tabel disembunyikan di ponsel');
  });
}

test('tim: tab dapat digeser dan labelnya tidak patah baris', () => {
  const p = src('pages/TeamPage.tsx');
  const tabs = p.slice(p.indexOf("setActiveTab('members')") - 300, p.indexOf("activeTab === 'members' && ("));
  assert.match(tabs, /overflow-x-auto/); assert.match(tabs, /whitespace-nowrap/);
});

test('angka lencana terbaca di mode gelap', () => {
  const p = src('pages/TeamPage.tsx'), css = fs.readFileSync(`${here}../../../frontend/src/index.css`, 'utf8');
  for (const c of ['amber', 'emerald']) {
    const re = new RegExp(`className="([^"]*\\brounded-full\\b[^"]*(?<![\\w:-])bg-${c}-100\\b[^"]*)"`, 'g');
    const ok = new RegExp(`\\.dark \\.bg-${c}-100\\b`).test(css) || [...p.matchAll(re)].every((m) => m[1]!.includes('dark:bg-'));
    assert.ok(ok, `lencana bg-${c}-100: teksnya menjadi terang di mode gelap tetapi latarnya tetap terang`);
  }
});
