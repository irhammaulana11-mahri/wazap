import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Pola .gitignore yang luas (mis. `media/`) pernah mengabaikan kode sumber: lulus di mesin pengembang, tetapi build gagal di server dan CI.
test('tidak ada kode sumber atau aset yang diabaikan .gitignore', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const r = spawnSync('git', ['ls-files', '-o', '-i', '--exclude-standard', '--', 'frontend/src', 'frontend/public', 'backend/src', 'backend/test', 'backend/public', 'deploy'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return;                                                              // bukan checkout git: tidak dapat diperiksa
  const hidden = r.stdout.split('\n').filter((f) => /\.(tsx?|jsx?|css|sql|sh|html|tpl|json|png|jpe?g|ico|svg|txt|xml|webmanifest)$/.test(f));
  assert.deepEqual(hidden, [], `berkas sumber diabaikan git: ${hidden.join(', ')}`);
});
