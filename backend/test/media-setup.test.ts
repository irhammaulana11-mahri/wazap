import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

process.env.JWT_SECRET ??= 'x'.repeat(40);
const { loadConfig } = await import('../src/config/env.js');
const SCRIPT = path.join(new URL('../../', import.meta.url).pathname, 'deploy/production/bin/media-setup.sh');
const SHM = fs.existsSync('/dev/shm') ? '/dev/shm' : os.homedir();           // MEDIA_DIR tidak boleh di /tmp (skrip menolaknya)
const made: string[] = []; after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); const mode = (f: string) => (fs.statSync(f).mode & 0o777).toString(8);

function sandbox(o: { api?: string | null; worker?: string | null } = {}) {
  const env = fs.mkdtempSync(path.join(os.tmpdir(), 'mset-env-')); const base = fs.mkdtempSync(path.join(SHM, 'mset-media-')); made.push(env, base);
  const api = path.join(env, 'api.env'), worker = path.join(env, 'worker.env'); const L = 'JWT_SECRET=uji-bukan-rahasia\nPORT=3000\n';
  if (o.api !== null) fs.writeFileSync(api, o.api ?? L, { mode: 0o600 }); if (o.worker !== null) fs.writeFileSync(worker, o.worker ?? L, { mode: 0o600 });
  const media = path.join(base, 'wazap', 'media');
  const run = (extra: Record<string, string> = {}) => { const r = spawnSync('bash', [SCRIPT], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: env, WAZAP_ENV_DIR: env, MEDIA_DIR: media, ...extra } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  return { env, api, worker, media, base, run };
}
const val = (f: string) => /^MEDIA_STORAGE_DIR=(.*)$/m.exec(fs.readFileSync(f, 'utf8'))?.[1];

test('berhasil: folder 0700 dibuat, MEDIA_STORAGE_DIR ditulis ke api.env DAN worker.env (0600), baris lain utuh, cadangan 0600; hasil dapat dimuat konfigurasi backend', () => {
  const s = sandbox(); const a0 = fs.readFileSync(s.api, 'utf8'), w0 = fs.readFileSync(s.worker, 'utf8');
  const r = s.run(); assert.equal(r.code, 0, r.out);
  assert.ok(fs.statSync(s.media).isDirectory()); assert.equal(mode(s.media), '700');
  for (const [f, before] of [[s.api, a0], [s.worker, w0]] as const) {
    assert.equal(val(f), s.media); assert.ok(fs.readFileSync(f, 'utf8').startsWith(before)); assert.equal(mode(f), '600');
    const baks = fs.readdirSync(s.env).filter((x) => x.startsWith(path.basename(f) + '.bak-')); assert.equal(baks.length, 1); assert.equal(mode(path.join(s.env, baks[0]!)), '600'); assert.equal(fs.readFileSync(path.join(s.env, baks[0]!), 'utf8'), before);
  }
  assert.equal(fs.readdirSync(s.env).filter((x) => x.startsWith('.env.')).length, 0, 'tanpa berkas sementara'); assert.equal(fs.readdirSync(s.media).length, 0, 'tanpa berkas uji tersisa');
  assert.match(r.out, /pm2 restart wazap-api wazap-engine --update-env/); assert.match(r.out, /TIDAK ikut cadangan database/);
  const env: Record<string, string> = {}; for (const l of fs.readFileSync(s.api, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i)] = l.slice(i + 1); }
  assert.equal(loadConfig({ ...env, JWT_SECRET: 'x'.repeat(40) } as NodeJS.ProcessEnv).MEDIA_STORAGE_DIR, s.media);
});

test('idempoten: nilai sama tidak diubah (tanpa cadangan baru); nilai berbeda ditolak tanpa mengubah apa pun', () => {
  const s = sandbox(); assert.equal(s.run().code, 0); const ha = sha(s.api), hw = sha(s.worker); const nb = fs.readdirSync(s.env).length;
  const again = s.run(); assert.equal(again.code, 0, again.out); assert.match(again.out, /Tidak ada perubahan berkas env/); assert.equal(sha(s.api), ha); assert.equal(sha(s.worker), hw); assert.equal(fs.readdirSync(s.env).length, nb, 'tanpa cadangan baru');
  const other = path.join(s.base, 'lain'); const diff = s.run({ MEDIA_DIR: other }); assert.equal(diff.code, 2); assert.match(diff.out, /sudah memuat MEDIA_STORAGE_DIR=.*tidak ditimpa/); assert.equal(sha(s.api), ha); assert.ok(!fs.existsSync(other), 'folder baru tidak dibuat bila ditolak');
});

test('atomik: bila salah satu berkas env bermasalah, TIDAK ADA yang diubah (tidak ada folder, tidak ada setengah konfigurasi)', () => {
  const s = sandbox({ worker: null }); const ha = sha(s.api); const r = s.run(); assert.equal(r.code, 2); assert.match(r.out, /berkas env tidak ada/); assert.equal(sha(s.api), ha); assert.ok(!fs.existsSync(s.media), 'folder tidak dibuat'); assert.equal(fs.readdirSync(s.env).filter((x) => x.includes('.bak-')).length, 0);
  const t = sandbox({ api: 'JWT_SECRET=x\n', worker: 'JWT_SECRET=x\nMEDIA_STORAGE_DIR=/jalur/lain\n' }); const ha2 = sha(t.api); const r2 = t.run(); assert.equal(r2.code, 2); assert.equal(sha(t.api), ha2, 'api.env tidak diubah walau worker.env yang bermasalah'); assert.ok(!fs.existsSync(t.media));
});

test('penolakan jalur berbahaya: relatif, karakter khusus, di webroot, di /tmp, di dalam repo, mountpoint palsu', () => {
  const s = sandbox(); const h = sha(s.api);
  for (const [dir, re] of [['relatif/media', /jalur absolut/], ['/srv/media dengan spasi', /hanya boleh memuat/], ['/srv/$(id)', /hanya boleh memuat/], ['/var/www/wazap-web/media', /tidak boleh di dalam webroot/], ['/tmp/media', /tidak boleh di dalam webroot/],
    [path.join(new URL('../../', import.meta.url).pathname, 'data/media'), /tidak boleh di dalam webroot/]] as [string, RegExp][]) { const r = s.run({ MEDIA_DIR: dir }); assert.equal(r.code, 2, dir); assert.match(r.out, re, dir); }
  const m = s.run({ MEDIA_MOUNTPOINT: path.join(s.base, 'bukan-mount') }); assert.equal(m.code, 2); assert.match(m.out, /bukan titik mount aktif/);
  assert.equal(sha(s.api), h, 'semua penolakan tidak mengubah berkas');
  const isMount = spawnSync('mountpoint', ['-q', SHM]).status === 0;
  if (isMount) {                                                                                          // titik mount sungguhan: jalur di bawahnya diterima, di luarnya ditolak
    const ok = s.run({ MEDIA_MOUNTPOINT: SHM }); assert.equal(ok.code, 0, ok.out);
    const outside = sandbox(); const bad = outside.run({ MEDIA_MOUNTPOINT: SHM, MEDIA_DIR: path.join(os.homedir(), 'wazap-media-uji') }); assert.equal(bad.code, 2, bad.out); assert.match(bad.out, /harus berada di bawah MEDIA_MOUNTPOINT/); assert.ok(!fs.existsSync(path.join(os.homedir(), 'wazap-media-uji')));
  }
});

test('DRY_RUN hanya mencetak rencana; tidak membuat folder dan tidak mengubah berkas', () => {
  const s = sandbox(); const ha = sha(s.api), hw = sha(s.worker); const r = s.run({ DRY_RUN: '1' }); assert.equal(r.code, 0, r.out); assert.match(r.out, /\[dry-run\]/); assert.equal(sha(s.api), ha); assert.equal(sha(s.worker), hw); assert.ok(!fs.existsSync(s.media));
});

test('folder induk yang belum ada (mis. /srv/data/wazap) ikut dibuat 0700; DRY_RUN hanya menyebutkannya tanpa membuat', () => {
  const s = sandbox(); const parent = path.dirname(s.media); assert.ok(!fs.existsSync(parent));
  const d = s.run({ DRY_RUN: '1' }); assert.equal(d.code, 0, d.out); assert.ok(d.out.includes(`folder yang akan dibuat (0700): ${parent} ${s.media}`), d.out); assert.ok(!fs.existsSync(parent), 'dry-run tidak boleh membuat folder');
  const r = s.run(); assert.equal(r.code, 0, r.out); assert.equal(mode(parent), '700'); assert.equal(mode(s.media), '700');
  const again = s.run({ DRY_RUN: '1' }); assert.match(again.out, /sudah ada/);
});

test('mount milik root (folder induk tidak dapat ditulis): ditolak dengan perintah manual yang tepat, tanpa mengubah berkas env', { skip: process.getuid?.() === 0 && 'root dapat menulis ke mana saja' }, () => {
  const s = sandbox(); fs.mkdirSync(s.base, { recursive: true }); fs.chmodSync(s.base, 0o500);
  try {
    const a0 = sha(s.api), w0 = sha(s.worker); const r = s.run({ MEDIA_NO_SUDO: '1' });
    assert.equal(r.code, 2, r.out); assert.match(r.out, /tidak dapat membuat .* tanpa hak lebih/); assert.match(r.out, /sudo install -d -m 700 -o \S+ -g \S+ \S+/);
    assert.equal(sha(s.api), a0); assert.equal(sha(s.worker), w0); assert.equal(fs.readdirSync(s.env).filter((x) => x.includes('.bak-')).length, 0);
  } finally { fs.chmodSync(s.base, 0o700); }
});
