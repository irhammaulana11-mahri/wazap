// Kontak dan penjelasan pihak ketiga di /privacy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const file = here + '../../frontend/src/pages/PrivacyPage.tsx';
const p = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('penanggung jawab dan email kontak terisi, tanpa placeholder', () => {
  assert.doesNotMatch(p, /\[NAMA PENANGGUNG JAWAB\]|\[EMAIL KONTAK\]/);
  assert.match(p, /['">]Irham['"<]/);
  assert.match(p, /irhammaulana11@gmail\.com/);
  assert.match(p, /mailto:/, 'email kontak harus dapat diklik');
});

test('penjelasan Telegram sesuai yang benar-benar dikirim', () => {
  assert.doesNotMatch(p, /hanya memuat/, 'kalimat lama tidak akurat');
  assert.match(p, /alamat IP pengelola/i);
  assert.match(p, /nama workspace/i);
  assert.match(p, /alarm[\s\S]{0,200}(tujuan|Telegram)/i, 'alarm yang diatur pengguna workspace harus disebut');
});

test('cadangan berkas media disebut (ADR-066): berkas yang dihapus masih ada hingga 14 hari', () => {
  assert.match(p, /berkas media yang (sudah )?dihapus[\s\S]{0,120}cadangan[\s\S]{0,80}14 hari/i);
});
