// Tes penerimaan frontend: /privacy tidak lagi draf. Setelah lulus, pindahkan ke backend/test/ (sesuaikan jalur `here`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const p = fs.readFileSync(`${here}../../../frontend/src/pages/PrivacyPage.tsx`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('tidak ada lagi label draf', () => {
  assert.doesNotMatch(p, /\bdraf\b|belum ditinjau/i);
});

test('tanggal pembaruan dicantumkan', () => {
  assert.match(p, /Terakhir diperbarui/);
  assert.match(p, /4 Desember 2026/);
});
