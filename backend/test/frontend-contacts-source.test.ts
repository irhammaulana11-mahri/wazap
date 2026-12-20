// Asal kontak di halaman Kontak & pemilih kontak Blasting (lanjutan ADR-068).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const read = (f: string) =>
  fs
    .readFileSync(src + f, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

test('tipe ContactItem memuat source, lid, dan phone nullable', () => {
  const types = read('types/index.ts');
  const m = types.match(/export interface ContactItem\s*\{[\s\S]*?\}/);
  assert.ok(m, 'ContactItem tidak ditemukan');
  assert.match(m[0], /phone:\s*string\s*\|\s*null/);
  assert.match(m[0], /lid:\s*string\s*\|\s*null/);
  assert.match(m[0], /source:\s*(ContactSource|'chat'\s*\|\s*'group'\s*\|\s*'both')/);
});

test('api.getContacts mengirim parameter source hanya bila diisi', () => {
  const api = read('services/api.ts');
  const block = api.slice(api.indexOf('getContacts:'), api.indexOf('getWebhooks:'));
  assert.match(block, /source\?:\s*'chat'\s*\|\s*'group'/);
  assert.match(block, /if\s*\(\s*source\s*\)\s*q\.set\(\s*'source'\s*,\s*source\s*\)/);
});

test('ContactsPage memuat lencana 3 nilai, filter API + URL ?source=, penanganan phone null, dan teks bantu grup', () => {
  const p = read('pages/ContactsPage.tsx');
  for (const label of ["'Chat'", "'Grup'", "'Chat & Grup'"]) {
    assert.ok(p.includes(label), `lencana ${label} tidak ditemukan`);
  }
  assert.match(p, /useSearchParams/);
  assert.match(p, /api\.getContacts\(\s*page\s*,\s*pageSize\s*,\s*sourceFilter\s*\|\|\s*undefined\s*\)/);
  assert.match(p, /setPage\(1\)/);
  assert.match(p, /Nomor disembunyikan WhatsApp/);
  assert.match(p, /Koneksi & API/);
  assert.match(p, /<button[^>]*\bdisabled\b[\s\S]{0,600}Kirim Pesan/);
  // Pastikan tidak ada +{c.phone} tanpa penjaga c.phone ? ...
  for (const m of p.matchAll(/\+\{\s*c\.phone\s*\}/g)) {
    const before = p.slice(Math.max(0, m.index! - 300), m.index!);
    assert.match(before, /c\.phone\s*\?/, 'ditemukan +{c.phone} tanpa penjaga null');
  }
});

test('BlastPage menyaring kontak tanpa nomor (phone null) agar tidak dapat dipilih', () => {
  const b = read('pages/BlastPage.tsx');
  assert.match(b, /filter\(\(c\)\s*=>\s*Boolean\(c\.phone/);
  assert.match(b, /kontak tanpa nomor tidak dapat dipilih/i);
});
