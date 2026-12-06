import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Uji PERILAKU backup-media.sh dan pemanggilannya dari backup-run.sh. Sumber diletakkan di /dev/shm agar perangkatnya berbeda dari tujuan (/tmp),
 * seperti drive data vs disk sistem di produksi. Dilewati bila rsync atau /dev/shm tidak tersedia.
 */
const has = (b: string) => spawnSync('bash', ['-c', `command -v ${b}`]).status === 0;
const SHM = '/dev/shm';
const skip = (!has('rsync') || !fs.existsSync(SHM) || fs.statSync(SHM).dev === fs.statSync(os.tmpdir()).dev) && 'rsync atau /dev/shm (perangkat lain) tidak tersedia';
const BIN = path.resolve(import.meta.dirname, '../../deploy/production/bin');
const made: string[] = []; after(() => { for (const d of made) { spawnSync('chmod', ['-R', 'u+rwx', d]); fs.rmSync(d, { recursive: true, force: true }); } });
const TENANT = '11111111-2222-4333-8444-555555555555';
const day = (ago: number) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10).replaceAll('-', '');

function box() {
  const src = fs.mkdtempSync(path.join(SHM, 'media-src-')); const root = fs.mkdtempSync(path.join(os.tmpdir(), 'media-bk-')); made.push(src, root);
  const dest = path.join(root, 'salinan');
  const put = (name: string, body = name) => { fs.mkdirSync(path.join(src, TENANT), { recursive: true }); fs.writeFileSync(path.join(src, TENANT, name), body, { mode: 0o600 }); };
  const run = (env: Record<string, string> = {}) => {
    const r = spawnSync('bash', [path.join(BIN, 'backup-media.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', MEDIA_BACKUP_SOURCE: src, MEDIA_BACKUP_DIR: dest, BACKUP_MIN_FREE_MB: '1', ...env } });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const cur = (name: string) => path.join(dest, 'current', TENANT, name);
  return { src, root, dest, put, run, cur };
}

test('salinan pertama: isi sama, folder tujuan 0700, berkas sementara dilewati', { skip }, () => {
  const b = box(); b.put('a', 'isi-a'); b.put('b.tmp-0011', 'setengah-jadi');
  const r = b.run(); assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(b.cur('a'), 'utf8'), 'isi-a');
  assert.equal(fs.existsSync(b.cur('b.tmp-0011')), false);
  assert.equal(fs.statSync(b.dest).mode & 0o777, 0o700);
});

test('berkas yang dihapus di sumber pindah ke deleted/<tanggal>, tidak hilang', { skip }, () => {
  const b = box(); b.put('a', 'isi-a'); b.put('b'); assert.equal(b.run().code, 0);
  fs.rmSync(path.join(b.src, TENANT, 'a')); const r = b.run(); assert.equal(r.code, 0, r.out);
  assert.equal(fs.existsSync(b.cur('a')), false);
  assert.equal(fs.readFileSync(path.join(b.dest, 'deleted', day(0), TENANT, 'a'), 'utf8'), 'isi-a');
});

test('retensi: deleted/ berumur 13 hari atau lebih dibuang (paling lama 14 hari sejak dihapus); yang lebih muda dan nama asing tetap', { skip }, () => {
  const b = box(); b.put('a'); assert.equal(b.run().code, 0);
  for (const n of [day(30), day(13), day(12), 'catatan-operator']) fs.mkdirSync(path.join(b.dest, 'deleted', n), { recursive: true });
  const r = b.run(); assert.equal(r.code, 0, r.out);
  assert.deepEqual(fs.readdirSync(path.join(b.dest, 'deleted')).sort(), [day(12), 'catatan-operator'].sort());
});

test('pagar: sumber hilang atau mendadak kosong tidak menghapus salinan', { skip }, () => {
  const b = box(); b.put('a'); assert.equal(b.run().code, 0);
  fs.rmSync(path.join(b.src, TENANT, 'a')); const empty = b.run(); assert.equal(empty.code, 1); assert.match(empty.out, /sumber media kosong/);
  assert.ok(fs.existsSync(b.cur('a')));
  const gone = b.run({ MEDIA_BACKUP_SOURCE: path.join(b.src, 'tidak-ada') }); assert.equal(gone.code, 1); assert.match(gone.out, /sumber media tidak ada/);
  assert.ok(fs.existsSync(b.cur('a')));
});

test('pagar: sumber kosong yang memang belum pernah berisi = berhasil', { skip }, () => {
  const b = box(); const r = b.run(); assert.equal(r.code, 0, r.out);
});

test('pagar: subfolder tak terbaca = gagal dan salinan utuh', { skip: skip || (process.getuid?.() === 0 && 'root mengabaikan izin') }, () => {
  const b = box(); b.put('a'); assert.equal(b.run().code, 0);
  fs.chmodSync(path.join(b.src, TENANT), 0o000);
  const r = b.run(); fs.chmodSync(path.join(b.src, TENANT), 0o700);
  assert.equal(r.code, 1); assert.match(r.out, /tidak dapat dibaca/); assert.ok(fs.existsSync(b.cur('a')));
});

test('pagar: tujuan satu perangkat dengan sumber, ruang kurang, dan konfigurasi tidak lengkap ditolak', { skip }, () => {
  const b = box(); b.put('a');
  const same = path.join(SHM, path.basename(b.root)); made.push(same);
  const s = b.run({ MEDIA_BACKUP_DIR: same }); assert.equal(s.code, 1); assert.match(s.out, /satu perangkat/);
  const full = b.run({ BACKUP_MIN_FREE_MB: '999999999' }); assert.equal(full.code, 1); assert.match(full.out, /ruang bebas/);
  const nosrc = b.run({ MEDIA_BACKUP_SOURCE: '' }); assert.equal(nosrc.code, 1); assert.match(nosrc.out, /MEDIA_BACKUP_SOURCE/);
  const rel = b.run({ MEDIA_BACKUP_DIR: 'relatif' }); assert.equal(rel.code, 1); assert.match(rel.out, /jalur absolut/);
});

/** backup-run.sh sungguhan; backup.sh diganti tiruan yang hanya menulis berkas dump. */
function runBox(media: boolean) {
  const b = box(); const dir = path.join(b.root, 'run'); const ops = path.join(dir, 'ops'); const bk = path.join(dir, 'dumps'); fs.mkdirSync(ops, { recursive: true }); fs.mkdirSync(bk);
  fs.writeFileSync(path.join(ops, 'backup.sh'), '#!/usr/bin/env bash\necho x > "$BACKUP_DIR/wazap-$PGDATABASE-gateway-20261207T000000Z.dump"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(ops, 'notify.sh'), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${dir}/notif"\n`, { mode: 0o755 });
  const conf = path.join(dir, 'backup.env'); const status = path.join(dir, 'status.json');
  fs.writeFileSync(conf, [`PGDATABASE=uji`, `BACKUP_DIR=${bk}`, `STATUS_FILE=${status}`, `BACKUP_MIN_FREE_MB=1`, ...(media ? [`MEDIA_BACKUP_SOURCE=${b.src}`, `MEDIA_BACKUP_DIR=${b.dest}`] : [])].join('\n') + '\n', { mode: 0o600 });
  const run = () => spawnSync('bash', [path.join(BIN, 'backup-run.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: dir, WAZAP_BACKUP_ENV: conf, WAZAP_BACKUP_LOGDIR: path.join(dir, 'log'), WAZAP_OPS_DIR: ops } }).status;
  const read = (f: string) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  return { ...b, run, read };
}

test('backup-run.sh: tanpa MEDIA_BACKUP_DIR perilaku lama (media tidak disalin)', { skip }, () => {
  const b = runBox(false); b.put('a'); assert.equal(b.run(), 0, b.read('log/backup.log'));
  assert.equal(fs.existsSync(b.dest), false);
});

test('backup-run.sh: menyalin media; kegagalan salinan = kode 1, alarm, dan dump database tetap ada', { skip }, () => {
  const b = runBox(true); b.put('a'); assert.equal(b.run(), 0, b.read('log/backup.log'));
  assert.ok(fs.existsSync(b.cur('a')));
  fs.rmSync(path.join(b.src, TENANT), { recursive: true });
  assert.equal(b.run(), 1);
  assert.match(b.read('notif'), /salinan media gagal.*sumber media kosong/);
  assert.match(b.read('status.json'), /"last_failure_reason":"salinan media gagal/);
  assert.ok(fs.readdirSync(path.join(b.root, 'run/dumps')).length > 0);
});
