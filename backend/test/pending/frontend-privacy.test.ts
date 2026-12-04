// Tes penerimaan frontend: kontak dan penjelasan pihak ketiga di /privacy. Setelah lulus, pindahkan ke backend/test/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Berkas ini berjalan dari test/pending/ maupun (setelah dipindah) dari test/.
const here = fileURLToPath(new URL('.', import.meta.url));
const file = ['../../../frontend/src/pages/PrivacyPage.tsx', '../../frontend/src/pages/PrivacyPage.tsx'].map((r) => here + r).find((f) => fs.existsSync(f))!;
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

test('tetap ditandai draf', () => { assert.match(p, /Draf/); });
