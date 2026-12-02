import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

/**
 * Uji PERILAKU backup-flashdisk.sh dan alarm A28: enkripsi dan verifikasi dekripsi, penolakan flashdisk yang bukan perangkat lain, frasa sandi, retensi set, kegagalan verifikasi
 * (gpg dirusak sengaja), serta alarm umur salinan. "Flashdisk" = /dev/shm (titik mount sungguhan dengan ID perangkat berbeda dari / dan /tmp). Dilewati bila gpg/mountpoint tidak ada.
 */
const has = (b: string) => spawnSync('bash', ['-c', `command -v ${b}`]).status === 0;
const SHM = '/dev/shm';
const skip = (!has('gpg') || !has('mountpoint') || !fs.existsSync(SHM) || spawnSync('mountpoint', ['-q', SHM]).status !== 0) && 'gpg, mountpoint, atau /dev/shm tidak tersedia';
const ROOT = new URL('../../', import.meta.url).pathname;
const SCRIPT = path.join(ROOT, 'deploy/production/bin/backup-flashdisk.sh'), MONITOR = path.join(ROOT, 'deploy/ops/monitor-check.sh');
const made: string[] = []; after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const PASS = 'frasa-sandi-uji-yang-panjang-1'; const SECRET_MARK = 'ISI-DUMP-RAHASIA-XYZ-123';
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

function box(o: { media?: boolean; backupInShm?: boolean } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-home-')); const gnupg = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-')); fs.chmodSync(gnupg, 0o700);
  const bkRoot = o.backupInShm ? SHM : os.tmpdir(); const bk = fs.mkdtempSync(path.join(bkRoot, 'fd-bk-')); const fdDir = `uji-${crypto.randomBytes(4).toString('hex')}`; const fdPath = path.join(SHM, fdDir);
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-media-')); made.push(home, gnupg, bk, media, fdPath);
  const dump = Buffer.concat([Buffer.from(`PGDMP-${SECRET_MARK}`), crypto.randomBytes(4096)]); const dumpName = 'wazap-wazap_prod-gateway-20261203T020000Z.dump';
  fs.writeFileSync(path.join(bk, dumpName), dump); fs.writeFileSync(path.join(bk, `${dumpName}.sha256`), `${sha(dump)}  ${dumpName}\n`);
  const files: Record<string, Buffer> = {};
  if (o.media !== false) for (const n of ['a1b2c3', 'd4e5f6']) { const t = path.join(media, '11111111-2222-4333-8444-555555555555'); fs.mkdirSync(t, { recursive: true }); files[n] = crypto.randomBytes(3000); fs.writeFileSync(path.join(t, n), files[n]!); }
  const pass = path.join(home, 'fd.pass'); fs.writeFileSync(pass, PASS + '\n', { mode: 0o600 });
  const run = (env: Record<string, string> = {}, input = '') => {
    const r = spawnSync('bash', [SCRIPT], { encoding: 'utf8', input, env: { PATH: process.env.PATH ?? '', HOME: home, GNUPGHOME: gnupg, FD_MOUNT: SHM, FD_DIR: fdDir, BACKUP_DIR: bk, MEDIA_DIR: media, GPG_PASSPHRASE_FILE: pass, NOTIFY: path.join(home, 'tidak-ada'), ...env } });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const sets = () => (fs.existsSync(fdPath) ? fs.readdirSync(fdPath).filter((x) => x.startsWith('set-')).sort() : []);
  const dec = (f: string, pw = PASS) => { const pf = path.join(home, 'dec.pass'); fs.writeFileSync(pf, pw, { mode: 0o600 }); return spawnSync('gpg', ['--batch', '--quiet', '--pinentry-mode', 'loopback', '--passphrase-file', pf, '--decrypt', f], { env: { PATH: process.env.PATH ?? '', HOME: home, GNUPGHOME: gnupg }, maxBuffer: 1 << 26 }); };
  return { home, gnupg, bk, media, fdPath, dump, dumpName, files, pass, run, sets, dec, state: path.join(home, '.local/state/wazap-backup/flashdisk.last') };
}

test('berhasil: set terenkripsi (tanpa teks asli), dapat didekripsi sama persis dengan frasa benar, media terarsip, manifest dan langkah pemulihan ada; frasa tidak tercetak', { skip }, () => {
  const b = box(); const r = b.run(); assert.equal(r.code, 0, r.out);
  const [set] = b.sets(); assert.equal(b.sets().length, 1); const dir = path.join(b.fdPath, set!);
  assert.equal(fs.existsSync(`${dir}.partial`), false, 'tidak ada folder sementara'); assert.ok(fs.existsSync(path.join(dir, 'MANIFEST.txt'))); assert.match(fs.readFileSync(path.join(dir, 'LANGKAH-PEMULIHAN.txt'), 'utf8'), /restore-drill\.sh/);
  const enc = fs.readFileSync(path.join(dir, 'db', `${b.dumpName}.gpg`)); assert.ok(!enc.includes(Buffer.from(SECRET_MARK)), 'teks asli tidak boleh terbaca di berkas terenkripsi'); assert.ok(!fs.readdirSync(path.join(dir, 'db')).includes(b.dumpName), 'tidak ada dump polos');
  const d = b.dec(path.join(dir, 'db', `${b.dumpName}.gpg`)); assert.equal(d.status, 0); assert.ok(d.stdout.equals(b.dump), 'hasil dekripsi sama persis dengan aslinya');
  assert.equal(b.dec(path.join(dir, 'db', `${b.dumpName}.gpg`), 'frasa-salah-salah-salah').status === 0, false, 'frasa salah tidak dapat membuka');
  const mf = fs.readdirSync(dir).find((x) => x.startsWith('media-'))!; const m = b.dec(path.join(dir, mf)); assert.equal(m.status, 0);
  const tar = spawnSync('tar', ['-tf', '-'], { input: m.stdout, encoding: 'utf8' }); assert.equal(tar.status, 0); assert.match(tar.stdout, /a1b2c3/); assert.match(tar.stdout, /d4e5f6/);
  const man = fs.readFileSync(path.join(dir, 'MANIFEST.txt'), 'utf8'); assert.match(man, new RegExp(sha(b.dump))); assert.doesNotMatch(man, new RegExp(PASS));
  assert.ok(!r.out.includes(PASS), 'frasa sandi tidak boleh tercetak'); assert.match(r.out, /umount/); assert.match(fs.readFileSync(b.state, 'utf8'), new RegExp(`^\\d{4}-\\d\\d-\\d\\dT[\\d:]+Z ${set}\\n$`)); assert.equal((fs.statSync(b.state).mode & 0o777).toString(8), '600');
  assert.equal(fs.readdirSync(SHM).filter((x) => x.startsWith('.wazap-fd.')).length, 0, 'berkas frasa sementara dihapus');
});

test('tanpa media: set hanya berisi database; INCLUDE_MEDIA=0 melewati media; batas FD_MAX_MEDIA_MB menolak dengan pesan jelas', { skip }, () => {
  const a = box({ media: false }); assert.equal(a.run().code, 0); assert.ok(!fs.readdirSync(path.join(a.fdPath, a.sets()[0]!)).some((x) => x.startsWith('media-')));
  const b = box(); assert.equal(b.run({ INCLUDE_MEDIA: '0' }).code, 0); assert.ok(!fs.readdirSync(path.join(b.fdPath, b.sets()[0]!)).some((x) => x.startsWith('media-')));
  const c = box(); fs.writeFileSync(path.join(c.media, 'besar'), Buffer.alloc(2 * 1048576 + 10)); const r = c.run({ FD_MAX_MEDIA_MB: '1' }); assert.equal(r.code, 1); assert.match(r.out, /melebihi FD_MAX_MEDIA_MB/); assert.equal(c.sets().length, 0);
});

test('penolakan tanpa menulis apa pun ke flashdisk: bukan titik mount, satu perangkat dengan cadangan, frasa bermasalah, cadangan rusak/hilang', { skip }, () => {
  const b = box(); const cases: [string, Record<string, string>, RegExp, number][] = [
    ['FD_MOUNT kosong', { FD_MOUNT: '' }, /FD_MOUNT wajib/, 2], ['bukan titik mount', { FD_MOUNT: path.join(os.tmpdir(), 'bukan-mount') }, /bukan titik mount aktif/, 2],
    ['frasa berizin longgar', {}, /harus berizin 600/, 2], ['frasa pendek', {}, /minimal 12 karakter/, 2], ['berkas frasa hilang', { GPG_PASSPHRASE_FILE: path.join(b.home, 'tidak-ada.pass') }, /tidak ada/, 2],
  ];
  fs.chmodSync(b.pass, 0o644); const loose = b.run(); assert.equal(loose.code, 2); assert.match(loose.out, /harus berizin 600/); fs.chmodSync(b.pass, 0o600);
  fs.writeFileSync(b.pass, 'pendek\n', { mode: 0o600 }); const short = b.run(); assert.equal(short.code, 2); assert.match(short.out, /minimal 12 karakter/); fs.writeFileSync(b.pass, PASS + '\n', { mode: 0o600 });
  for (const [name, env, re, code] of cases.filter((c) => !['frasa berizin longgar', 'frasa pendek'].includes(c[0]))) { const r = b.run(env); assert.equal(r.code, code, `${name}: ${r.out}`); assert.match(r.out, re, name); }
  const same = box({ backupInShm: true }); const rs = same.run(); assert.equal(rs.code, 2); assert.match(rs.out, /satu perangkat dengan folder cadangan/); assert.equal(same.sets().length, 0);
  const bad = box(); fs.writeFileSync(path.join(bad.bk, bad.dumpName), Buffer.from('dump-yang-rusak')); const rb = bad.run(); assert.equal(rb.code, 1); assert.match(rb.out, /checksum cadangan terbaru .* tidak cocok/); assert.equal(bad.sets().length, 0, 'cadangan rusak tidak disebarkan');
  const none = box(); fs.rmSync(path.join(none.bk, none.dumpName)); fs.rmSync(path.join(none.bk, `${none.dumpName}.sha256`)); const rn = none.run(); assert.equal(rn.code, 1); assert.match(rn.out, /tidak ada berkas cadangan/);
  assert.equal(b.sets().length, 0, 'tidak ada set tertulis pada semua penolakan');
});

test('retensi: hanya set milik skrip yang dipangkas (KEEP_SETS); folder asing di flashdisk tidak disentuh; status diperbarui', { skip }, () => {
  const b = box(); fs.mkdirSync(path.join(b.fdPath, 'catatan-saya'), { recursive: true }); fs.writeFileSync(path.join(b.fdPath, 'catatan-saya', 'penting.txt'), 'jangan hapus');
  fs.mkdirSync(path.join(b.fdPath, 'set-tulisan-sendiri')); const seen: string[] = [];
  for (let i = 0; i < 5; i++) { const r = b.run({ KEEP_SETS: '3', INCLUDE_MEDIA: '0' }); assert.equal(r.code, 0, r.out); seen.push(...b.sets().filter((x) => /^set-\d{8}T\d{6}Z/.test(x))); }
  const kept = b.sets().filter((x) => /^set-\d{8}T\d{6}Z(-\d+)?$/.test(x)); assert.equal(kept.length, 3, `tersisa ${kept.join(',')}`); assert.deepEqual(kept, [...kept].sort());
  assert.equal(fs.readFileSync(path.join(b.fdPath, 'catatan-saya', 'penting.txt'), 'utf8'), 'jangan hapus'); assert.ok(fs.existsSync(path.join(b.fdPath, 'set-tulisan-sendiri')), 'nama yang bukan format set tidak disentuh');
  assert.match(fs.readFileSync(b.state, 'utf8'), new RegExp(kept[kept.length - 1]!));
});

test('VERIFIKASI menangkap berkas rusak: gpg dirusak sengaja (keluaran dipotong) membuat skrip gagal, tanpa set, tanpa folder sementara, status tidak berubah', { skip }, () => {
  const b = box(); assert.equal(b.run({ INCLUDE_MEDIA: '0' }).code, 0); const before = fs.readFileSync(b.state, 'utf8'); const setsBefore = b.sets();
  const bin = path.join(b.home, 'bin'); fs.mkdirSync(bin); const real = spawnSync('bash', ['-c', 'command -v gpg'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(path.join(bin, 'gpg'), `#!/bin/bash\n"${real}" "$@"; rc=$?\nfor a in "$@"; do last="$a"; done\nprev=""; for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done\n[ -n "\${out:-}" ] && [ -f "$out" ] && truncate -s -10 "$out"\nexit $rc\n`, { mode: 0o755 });
  const r = b.run({ PATH: `${bin}:${process.env.PATH}`, INCLUDE_MEDIA: '0' }); assert.equal(r.code, 1, r.out); assert.match(r.out, /VERIFIKASI GAGAL|enkripsi.*gagal/);
  assert.deepEqual(b.sets(), setsBefore, 'tidak ada set baru'); assert.equal(fs.readdirSync(b.fdPath).filter((x) => x.endsWith('.partial')).length, 0); assert.equal(fs.readFileSync(b.state, 'utf8'), before, 'status tidak berubah');
});

test('DRY_RUN hanya mencetak rencana: tidak menulis ke flashdisk dan tidak membuat berkas status', { skip }, () => {
  const b = box(); const r = b.run({ DRY_RUN: '1' }); assert.equal(r.code, 0, r.out); assert.match(r.out, /\[dry-run\]/); assert.match(r.out, /checksum cocok/); assert.equal(b.sets().length, 0); assert.ok(!fs.existsSync(b.state)); assert.ok(!fs.existsSync(b.fdPath) || fs.readdirSync(b.fdPath).length === 0);
});

test('alarm A28 (opt-in): nonaktif tanpa MON_FLASHDISK_MAX_AGE_D; WARN bila belum pernah atau lebih tua dari batas; diam bila segar', { skip }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-')); const state = fs.mkdtempSync(path.join(os.tmpdir(), 'mons-')); made.push(home, state);
  const log = path.join(home, 'notif.log'); const stub = path.join(home, 'notify.sh'); fs.writeFileSync(stub, `#!/bin/bash\necho "$1|$2" >> "${log}"\n`, { mode: 0o755 });
  const fdState = path.join(home, 'flashdisk.last');
  const run = (env: Record<string, string>) => { fs.rmSync(log, { force: true }); fs.rmSync(path.join(state, 'alarm.A28'), { force: true }); spawnSync('bash', [MONITOR], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: home, NOTIFY: stub, MON_STATE_DIR: state, MON_ENV_FILE: path.join(home, 'tidak-ada.env'), MON_API_URL: 'http://127.0.0.1:9', MON_FLASHDISK_STATE: fdState, ...env } }); return fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''; };
  assert.doesNotMatch(run({}), /flashdisk/i, 'tanpa MON_FLASHDISK_MAX_AGE_D: nonaktif');
  assert.match(run({ MON_FLASHDISK_MAX_AGE_D: '8' }), /WARN\|Salinan flashdisk belum pernah dibuat/);
  fs.writeFileSync(fdState, 'x'); assert.doesNotMatch(run({ MON_FLASHDISK_MAX_AGE_D: '8' }), /flashdisk/i, 'segar: diam');
  const old = new Date(Date.now() - 12 * 86400_000); fs.utimesSync(fdState, old, old); assert.match(run({ MON_FLASHDISK_MAX_AGE_D: '8' }), /WARN\|Salinan flashdisk terakhir 12 hari lalu \(batas 8\)/);
  assert.doesNotMatch(run({ MON_FLASHDISK_MAX_AGE_D: '30' }), /flashdisk/i, '12 hari < batas 30: diam');
});
