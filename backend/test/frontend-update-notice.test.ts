// Pemberitahuan versi baru: tab yang terbuka sejak sebelum rilis tetap menjalankan kode lama sampai dimuat ulang.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bundleOf, isOutdated } from '../../frontend/src/utils/appVersion.js';

const src = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const page = (hash: string) => `<!doctype html><html><head><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head></html>`;

test('versi dikenali dari nama berkas bundel utama', () => {
  assert.equal(bundleOf(page('Ab_1-x')), '/assets/index-Ab_1-x.js');
  assert.equal(bundleOf('<html><body>502 Bad Gateway</body></html>'), null);
});

test('hanya dianggap usang bila server benar-benar menyajikan bundel lain', () => {
  assert.equal(isOutdated('/assets/index-lama.js', page('baru')), true);
  assert.equal(isOutdated('/assets/index-sama.js', page('sama')), false);
  assert.equal(isOutdated('/assets/index-lama.js', '<html>halaman galat</html>'), false, 'respons aneh bukan versi baru');
  assert.equal(isOutdated(null, page('baru')), false, 'mode pengembangan tidak memeriksa');
});

test('dipasang di akar aplikasi, tidak memuat ulang sendiri, dan mengambil index.html tanpa cache', () => {
  assert.match(fs.readFileSync(src + 'main.tsx', 'utf8'), /<UpdateNotice \/>/);
  const c = fs.readFileSync(src + 'components/layout/UpdateNotice.tsx', 'utf8');
  assert.match(c, /fetch\('\/index\.html', \{ cache: 'no-store' \}\)/);
  assert.match(c, /visibilitychange/);
  assert.equal(c.match(/location\.reload/g)!.length, 1);
  assert.match(c, /onClick=\{\(\) => window\.location\.reload\(\)\}/, 'muat ulang hanya atas klik');
});
