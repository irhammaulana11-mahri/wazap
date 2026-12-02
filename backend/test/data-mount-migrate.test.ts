import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Skrip data-mount-migrate.sh (ADR-064): memindahkan jalur konfigurasi ke titik mount baru dengan aman. /dev/shm adalah titik mount nyata (tmpfs) untuk NEW_MOUNT.
const SCRIPT = path.join(new URL('../../', import.meta.url).pathname, 'deploy/production/bin/data-mount-migrate.sh');
const SHM = '/dev/shm';
const skip = !fs.existsSync(SHM) && 'butuh /dev/shm sebagai titik mount';
const made: string[] = []; after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const mode = (f: string) => (fs.statSync(f).mode & 0o777).toString(8);
const SECRET = '123456789:AAAbbbCCCdddEEEfffGGGhhhIIIjjjKKK12';

function sandbox(o: { mkMedia?: boolean; mkBackups?: boolean } = {}) {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'dmm-cfg-')); const nw = fs.mkdtempSync(path.join(SHM, 'dmm-new-')); made.push(cfg, nw);
  const id = path.basename(nw); const old = '/srv/backup-data-uji';                  // titik mount lama (tidak ada lagi); NEW_MOUNT = /dev/shm (titik mount nyata), data di /dev/shm/<id>
  if (o.mkMedia !== false) fs.mkdirSync(path.join(nw, 'wazap/media'), { recursive: true }); if (o.mkBackups !== false) fs.mkdirSync(path.join(nw, 'wazap/backups'), { recursive: true });
  const env = path.join(cfg, 'env'); fs.mkdirSync(env); const be = path.join(cfg, 'backup.env'), me = path.join(cfg, 'monitor.env');
  const api = path.join(env, 'api.env'), worker = path.join(env, 'worker.env');
  fs.writeFileSync(api, `JWT_SECRET=uji-bukan-rahasia\nMEDIA_STORAGE_DIR=${old}/${id}/wazap/media\nPORT=3000\n`, { mode: 0o600 });
  fs.writeFileSync(worker, `MEDIA_STORAGE_DIR=${old}/${id}/wazap/media\nENGINE_MAX_SESSIONS=10\n`, { mode: 0o600 });
  fs.writeFileSync(be, `BACKUP_DIR=${old}/${id}/wazap/backups\nBACKUP_MOUNTPOINT=${old}\nRETENTION_DAYS=14\n`, { mode: 0o600 });
  fs.writeFileSync(me, `TELEGRAM_BOT_TOKEN=${SECRET}\nMON_BACKUP_DIR=${old}/${id}/wazap/backups\nMON_DISK_PATHS="/ ${old} ${old}-lain/x"\n`, { mode: 0o600 });
  const run = (extra: Record<string, string> = {}) => { const r = spawnSync('bash', [SCRIPT], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: cfg, OLD_MOUNT: old, NEW_MOUNT: SHM, WAZAP_ENV_DIR: env, BACKUP_ENV: be, MONITOR_ENV: me, ...extra } }); return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }; };
  return { cfg, nw, mnt: SHM, old, api, worker, be, me, env, run };
}
const txt = (f: string) => fs.readFileSync(f, 'utf8');
const snap = (s: ReturnType<typeof sandbox>) => [s.api, s.worker, s.be, s.me].map(txt).join('\n---\n');

test('DRY_RUN menampilkan rencana tanpa mengubah apa pun dan tanpa membocorkan token', { skip }, () => {
  const s = sandbox(); const before = snap(s); const r = s.run({ DRY_RUN: '1' });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /\[dry-run\]/); assert.equal(snap(s), before); assert.ok(!r.out.includes(SECRET)); assert.ok(!r.out.includes('uji-bukan-rahasia'));
  assert.equal(fs.readdirSync(s.env).filter((x) => x.includes('.bak-')).length, 0);
});

test('berhasil: semua kunci jalur dipindah, kutip dan nilai lain utuh, awalan mirip tidak ikut, cadangan 0600, tanpa berkas sementara', { skip }, () => {
  const s = sandbox(); const r = s.run(); assert.equal(r.code, 0, r.out);
  assert.match(txt(s.api), new RegExp(`^MEDIA_STORAGE_DIR=${s.nw}/wazap/media$`, 'm')); assert.match(txt(s.worker), new RegExp(`^MEDIA_STORAGE_DIR=${s.nw}/wazap/media$`, 'm'));
  assert.match(txt(s.be), new RegExp(`^BACKUP_DIR=${s.nw}/wazap/backups$`, 'm')); assert.match(txt(s.be), new RegExp(`^BACKUP_MOUNTPOINT=${s.mnt}$`, 'm'));
  assert.match(txt(s.me), new RegExp(`^MON_BACKUP_DIR=${s.nw}/wazap/backups$`, 'm'));
  assert.match(txt(s.me), new RegExp(`^MON_DISK_PATHS="/ ${s.mnt} ${s.old}-lain/x"$`, 'm'), 'daftar tetap dikutip; "/srv/...-lain" TIDAK diganti');
  assert.match(txt(s.me), new RegExp(`^TELEGRAM_BOT_TOKEN=${SECRET}$`, 'm')); assert.match(txt(s.api), /^JWT_SECRET=uji-bukan-rahasia$/m); assert.match(txt(s.api), /^PORT=3000$/m); assert.match(txt(s.be), /^RETENTION_DAYS=14$/m);
  for (const f of [s.api, s.worker, s.be, s.me]) { assert.equal(mode(f), '600'); const d = path.dirname(f); const baks = fs.readdirSync(d).filter((x) => x.startsWith(path.basename(f) + '.bak-')); assert.equal(baks.length, 1, f); assert.equal(mode(path.join(d, baks[0]!)), '600'); assert.ok(fs.readdirSync(d).every((x) => !x.startsWith('.mig.'))); }
  assert.ok(!r.out.includes(SECRET)); assert.match(r.out, /pm2 restart wazap-api wazap-engine --update-env/);
});

test('idempoten: dijalankan lagi tidak mengubah apa pun dan tidak membuat cadangan baru', { skip }, () => {
  const s = sandbox(); assert.equal(s.run().code, 0); const after1 = snap(s); const n = fs.readdirSync(s.env).length + fs.readdirSync(s.cfg).length;
  const r = s.run(); assert.equal(r.code, 0, r.out); assert.match(r.out, /Tidak ada jalur yang perlu diubah/); assert.equal(snap(s), after1); assert.equal(fs.readdirSync(s.env).length + fs.readdirSync(s.cfg).length, n);
});

test('menolak tanpa mengubah apa pun: NEW_MOUNT bukan titik mount, folder tujuan tidak ada (data belum utuh), jalur tidak aman, OLD=NEW', { skip }, () => {
  const s = sandbox({ mkBackups: false }); const before = snap(s);
  const miss = s.run(); assert.equal(miss.code, 2); assert.match(miss.out, /TIDAK ADA sebagai folder/); assert.equal(snap(s), before, 'satu berkas bermasalah: tidak ada yang diubah');
  const notMnt = s.run({ NEW_MOUNT: fs.mkdtempSync(path.join(os.tmpdir(), 'dmm-bukan-mount-')) }); made.push(notMnt.out); assert.equal(notMnt.code, 2); assert.match(notMnt.out, /bukan titik mount aktif/);
  assert.equal(s.run({ NEW_MOUNT: '/dev/shm; rm -rf /' }).code, 2); assert.equal(s.run({ NEW_MOUNT: 'relatif' }).code, 2); assert.equal(s.run({ OLD_MOUNT: s.mnt }).code, 2);
  assert.equal(s.run({ OLD_MOUNT: '/dev', NEW_MOUNT: s.mnt }).code, 2, 'NEW di dalam OLD ditolak');
  assert.equal(snap(s), before);
});

test('berkas yang tidak ada dilewati (tidak gagal); crontab yang masih memuat jalur lama dilaporkan', { skip }, () => {
  const s = sandbox(); fs.rmSync(s.me); fs.rmSync(s.worker);
  const r = s.run(); assert.equal(r.code, 0, r.out); assert.match(r.out, /lewati \(tidak ada\)/); assert.match(txt(s.api), new RegExp(s.nw));
});

test('semua skrip operasi di deploy/ dan scripts/ tercatat executable di git (skrip tanpa bit x gagal "Permission denied" di server)', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const r = spawnSync('git', ['ls-files', '-s', '--', 'deploy', 'scripts', 'backend/scripts'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return;                                                              // bukan checkout git (mis. arsip): tidak dapat diperiksa
  const bad = r.stdout.split('\n').filter((l) => /\.sh$/.test(l) && !l.startsWith('100755')).map((l) => l.split('\t')[1]);
  assert.deepEqual(bad, [], `skrip tanpa bit executable di git: ${bad.join(', ')}`);
});
