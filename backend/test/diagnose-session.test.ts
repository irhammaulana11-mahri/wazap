import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import pg from 'pg';

/**
 * Uji PERILAKU deploy/ops/diagnose-session.sh pada klaster PostgreSQL SEMENTARA (initdb; superuser, jadi RLS tidak menyaring seperti role cadangan BYPASSRLS di produksi).
 * Dilewati bila initdb/pg_ctl/psql tidak ada. Membuktikan: tiap kondisi sesi dikenali dengan label yang benar, engine mati/basi terdeteksi, skrip HANYA membaca,
 * dan keluaran tidak memuat nomor telepon maupun isi QR.
 */
const bins = [...(process.env.PATH ?? '').split(':'), ...(fs.existsSync('/usr/lib/postgresql') ? fs.readdirSync('/usr/lib/postgresql').sort().reverse().map((v) => `/usr/lib/postgresql/${v}/bin`) : [])];
const bin = (n: string) => bins.map((d) => path.join(d, n)).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } });
const [INITDB, PGCTL] = [bin('initdb'), bin('pg_ctl')];
const skip = (!INITDB || !PGCTL || !bin('psql') || !fs.existsSync('/bin/bash')) && 'initdb/pg_ctl/psql tidak tersedia';
const ROOT = new URL('../../', import.meta.url).pathname;
const SCRIPT = path.join(ROOT, 'deploy/ops/diagnose-session.sh');
const { migrate } = await import('../src/database/migrator.js');

const dir = skip ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'dg-'));
const sock = path.join(dir, 's'); const port = 50000 + Math.floor(Math.random() * 10000);
let pool: pg.Pool | undefined;
const sh = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8' });
if (!skip) {
  fs.mkdirSync(sock);
  assert.equal(sh(INITDB!, ['-D', path.join(dir, 'd'), '-U', 'postgres', '--auth=trust', '-E', 'UTF8']).status, 0, 'initdb gagal');
  assert.equal(sh(PGCTL!, ['-D', path.join(dir, 'd'), '-l', path.join(dir, 'log'), '-o', `-p ${port} -k ${sock} -c listen_addresses=''`, '-w', 'start']).status, 0, 'pg_ctl start gagal');
  const admin = new pg.Pool({ host: sock, port, user: 'postgres', database: 'postgres' }); await admin.query('CREATE DATABASE diag'); await admin.end();
  pool = new pg.Pool({ host: sock, port, user: 'postgres', database: 'diag' });
  await migrate(pool, 'gateway');
}
after(async () => { await pool?.end(); if (!skip) { sh(PGCTL!, ['-D', path.join(dir, 'd'), '-m', 'immediate', 'stop']); fs.rmSync(dir, { recursive: true, force: true }); } });

const PHONE = '6281234567890'; const QRSECRET = 'RAHASIAQRXYZ';
const uuid = () => crypto.randomUUID();
const T_OK = uuid(), T_SUS = uuid(); const id: Record<string, string> = {};
const run = (args: string[] = [], env: Record<string, string> = {}) => {
  const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: dir, SKIP_PM2: '1', SKIP_HEALTH: '1', SKIP_NET: '1', SKIP_OOM: '1', SKIP_LOGS: '1', MAX_SESSIONS: '50',
    PSQL_CMD: `psql -h ${sock} -p ${port} -U postgres -d diag`, ...env } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const snapshot = async () => (await pool!.query(`SELECT md5(string_agg(id::text||status||updated_at::text, ',' ORDER BY id)) h, count(*)::int n FROM gateway.wa_sessions`)).rows[0];

test('persiapan data: tenant, engine sehat, dan sesi pada tiap kondisi', { skip }, async () => {
  await pool!.query(`INSERT INTO gateway.tenants (id, name, slug, status) VALUES ($1,'Aktif','aktif-uji','ACTIVE'), ($2,'Ditangguhkan','tangguh-uji','SUSPENDED')`, [T_OK, T_SUS]);
  await pool!.query(`INSERT INTO gateway.engine_nodes (node_name, hostname, status, version, heartbeat_at, capacity_config) VALUES ('engine-uji-1','h','HEALTHY','1', now(), '{"max_sessions":5}')`);
  const mk = async (key: string, tenant: string, status: string, o: { reason?: string; desired?: string; ageSec?: number; phone?: string } = {}) => {
    id[key] = uuid();
    await pool!.query(`INSERT INTO gateway.wa_sessions (id, tenant_id, session_name, status, status_reason, desired_state, phone_number, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7, now() - make_interval(secs => $8))`, [id[key], tenant, `sesi-${key}`, status, o.reason ?? null, o.desired ?? 'CONNECTED', o.phone ?? null, o.ageSec ?? 5]);
  };
  await mk('pending', T_OK, 'PENDING_ASSIGNMENT', { ageSec: 600 });
  await mk('init', T_OK, 'INITIALIZING', { ageSec: 400 });
  await mk('qrok', T_OK, 'QR_REQUIRED');
  await mk('qrexp', T_OK, 'QR_REQUIRED');
  await mk('qrnone', T_OK, 'QR_REQUIRED');
  await mk('timeout', T_OK, 'ERROR', { reason: 'qr_timeout', desired: 'DISCONNECTED' });
  await mk('maxrec', T_OK, 'ERROR', { reason: 'max_reconnect_attempts', desired: 'DISCONNECTED' });
  await mk('loggedout', T_OK, 'LOGGED_OUT', { desired: 'DISCONNECTED' });
  await mk('connected', T_OK, 'CONNECTED', { phone: PHONE });
  await mk('suspended', T_SUS, 'DISCONNECTED', { reason: 'tenant_suspended', desired: 'DISCONNECTED' });
  await mk('v405', T_OK, 'RECONNECTING', { reason: 'connection_lost', ageSec: 30 });
  const qr = (sid: string, tenant: string, secs: number) => pool!.query(`INSERT INTO gateway.session_qr (session_id, tenant_id, ciphertext, encryption_key_version, expires_at) VALUES ($1,$2,$3,1, now() + make_interval(secs => $4))`, [sid, tenant, Buffer.from(QRSECRET), secs]);
  await qr(id.qrok!, T_OK, 45); await qr(id.qrexp!, T_OK, -30);
  await pool!.query(`INSERT INTO gateway.wa_session_events (tenant_id, session_id, event_type, from_status, to_status, actor, payload) VALUES ($1,$2,'session.status_changed','INITIALIZING','RECONNECTING','ENGINE','{"code":405,"kind":"connection_lost","reason":"connection_lost"}')`, [T_OK, id.v405]);
  await pool!.query(`INSERT INTO gateway.wa_session_events (tenant_id, session_id, event_type, from_status, to_status, actor, payload) VALUES
    ($1,$2,'status_changed','INITIALIZING','QR_REQUIRED','ENGINE','{"reason":"qr_generated"}'), ($1,$2,'status_changed','QR_REQUIRED','ERROR','ENGINE','{"reason":"qr_timeout","kind":"connection_lost","note":"hubungi 6281234567890"}')`, [T_OK, id.timeout]);
});

test('semua sesi: setiap kondisi dikenali dengan label yang benar; keluar 1 (ada masalah berat)', { skip }, () => {
  const { code, out } = run();
  assert.equal(code, 1, out);
  for (const tag of ['[PENEMPATAN]', '[INISIALISASI]', '[QR-KEDALUWARSA]', '[QR-HILANG]', '[QR-TIMEOUT]', '[RECONNECT]', '[LOGGED_OUT]', '[WORKSPACE]', '[VERSI-WA]']) assert.ok(out.includes(tag), `label ${tag} tidak muncul:\n${out}`);
  assert.match(out, /QR tersedia \(berlaku \d+s lagi\)/, 'sesi dengan QR sah dilaporkan OK');
  assert.match(out, /sesi-connected\s+CONNECTED/); assert.match(out, /OK\s+sesi [0-9a-f]{8} terhubung/);
  assert.match(out, /engine-uji-1: HEALTHY, heartbeat \d+s lalu, sesi 0\/5/);
  assert.match(out, /Total: \d+ masalah, \d+ perhatian/);
  const v = id.v405!.slice(0, 8);
  assert.ok(out.includes(`[VERSI-WA] sesi ${v}`), 'kode 405 harus dikenali sebagai versi klien WhatsApp kedaluwarsa');
  assert.ok(!out.includes(`[RECONNECT] sesi ${v}`), 'sesi berkode 405 tidak boleh hanya dilabeli RECONNECT umum');
  assert.match(out, /WA_WEB_VERSION=auto/, 'perbaikan disebut');
});

test('satu sesi qr_timeout: hanya peringatan (keluar 0), penjelasan "tidak dipindai", riwayat transisi tampil dan nomor dalam payload disamarkan', { skip }, () => {
  const { code, out } = run([id.timeout!]);
  assert.equal(code, 0, out);
  assert.match(out, /PERHATIAN \[QR-TIMEOUT\].*tidak dipindai tepat waktu/); assert.doesNotMatch(out, /MASALAH/);
  assert.match(out, /status_changed\s+INITIALIZING -> QR_REQUIRED/); assert.match(out, /QR_REQUIRED -> ERROR\s+oleh ENGINE/); assert.match(out, /qr_timeout/);
  assert.doesNotMatch(out, new RegExp(PHONE), 'nomor telepon di payload harus disamarkan');
});

test('sesi sehat: tidak ada temuan; PRIVASI: tidak ada nomor telepon atau isi QR di keluaran mana pun', { skip }, () => {
  const ok = run([id.connected!]); assert.equal(ok.code, 0, ok.out); assert.match(ok.out, /Tidak ada temuan/);
  for (const o of [ok.out, run().out, run([id.qrok!]).out]) { assert.doesNotMatch(o, new RegExp(PHONE), 'nomor telepon bocor'); assert.doesNotMatch(o, new RegExp(QRSECRET), 'isi QR bocor'); assert.doesNotMatch(o, /\\x[0-9a-f]{8}/i, 'bytea mentah bocor'); }
});

test('HANYA MEMBACA: menjalankan skrip berkali-kali tidak mengubah satu baris pun', { skip }, async () => {
  const before = await snapshot(); run(); run([id.timeout!]); run([id.qrok!]); const after_ = await snapshot();
  assert.deepEqual(after_, before);
});

test('PM2 dan log (pm2 palsu): restart berulang, ECONNREFUSED ke PostgreSQL terdeteksi; baris rutin dan sisa HTML tidak ditampilkan; nomor disamarkan', { skip }, () => {
  const bindir = path.join(dir, 'fakebin'); fs.mkdirSync(bindir, { recursive: true });
  const up = Date.now() - 1_000_000;
  fs.writeFileSync(path.join(bindir, 'pm2'), `#!/bin/bash
case "$1" in
  jlist) echo '[{"name":"wazap-api","pm2_env":{"status":"online","restart_time":0,"pm_uptime":${up}}},{"name":"wazap-engine","pm2_env":{"status":"online","restart_time":7,"pm_uptime":${up}}}]' ;;
  logs) cat <<'LOG'
7|wazap-en | {"level":30,"proc":"worker","leasesExpired":0,"assigned":1,"msg":"tick"}
7|wazap-en | {"level":50,"time":${Date.now() - 600_000},"proc":"worker","err":{"message":"connect ECONNREFUSED 127.0.0.1:5432"},"msg":"gagal"}
7|wazap-en | {"level":50,"time":${Date.now() - 120_000},"proc":"worker","err":{"message":"connect ECONNREFUSED 127.0.0.1:5432"},"msg":"gagal"}
Log in to WhatsApp Web for simple, reliable and private messaging on your desktop.
7|wazap-en | {"level":40,"proc":"worker","msg":"peringatan untuk 6281234567890"}
LOG
  ;;
esac
`, { mode: 0o755 });
  const r = run([id.connected!], { PATH: `${bindir}:${process.env.PATH}`, SKIP_PM2: '0', SKIP_LOGS: '0' });
  assert.match(r.out, /\[PM2\] wazap-engine sering restart \(7 kali\)/);
  assert.match(r.out, /OK\s+wazap-api online, restart 0/);
  assert.match(r.out, /\[DB\] worker mencatat 2 kali ECONNREFUSED ke PostgreSQL.*TERAKHIR \d\d-\d\d \d\d:\d\d:\d\d UTC \(2 menit lalu, masih baru\)/);
  assert.match(r.out, /\d\d-\d\d \d\d:\d\d:\d\d UTC 7\|wazap-en \| \{"level":50,"time":#/, 'baris log diberi waktu dibaca manusia dan epoch disamarkan');
  assert.doesNotMatch(r.out, /leasesExpired/, 'baris rutin penyapu tidak boleh tampil'); assert.doesNotMatch(r.out, /Log in to WhatsApp Web/, 'sisa halaman HTML tidak boleh tampil');
  assert.match(r.out, /peringatan untuk #/); assert.doesNotMatch(r.out, new RegExp(PHONE));
  // kejadian lama (3 jam lalu): hanya INFO, bukan temuan; log tanpa kolom waktu: tetap peringatan
  const old = Date.now() - 3 * 3600_000;
  fs.writeFileSync(path.join(bindir, 'pm2'), `#!/bin/bash
case "$1" in
  jlist) echo '[{"name":"wazap-api","pm2_env":{"status":"online","restart_time":0,"pm_uptime":${up}}},{"name":"wazap-engine","pm2_env":{"status":"online","restart_time":0,"pm_uptime":${up}}}]' ;;
  logs) echo '7|wazap-en | {"level":50,"time":${old},"err":{"message":"connect ECONNREFUSED 127.0.0.1:5432"}}' ;;
esac
`, { mode: 0o755 });
  const o2 = run([id.connected!], { PATH: `${bindir}:${process.env.PATH}`, SKIP_PM2: '0', SKIP_LOGS: '0' });
  assert.equal(o2.code, 0, o2.out); assert.match(o2.out, /INFO\s+\[DB\] 1 kali ECONNREFUSED.*\(18\d menit lalu\), tidak terjadi lagi sejak itu/); assert.doesNotMatch(o2.out, /PERHATIAN \[DB\]/);
  fs.writeFileSync(path.join(bindir, 'pm2'), `#!/bin/bash
case "$1" in
  jlist) echo '[{"name":"wazap-api","pm2_env":{"status":"online","restart_time":0,"pm_uptime":${up}}},{"name":"wazap-engine","pm2_env":{"status":"online","restart_time":0,"pm_uptime":${up}}}]' ;;
  logs) echo '7|wazap-en | {"level":50,"err":{"message":"connect ECONNREFUSED 127.0.0.1:5432"}}' ;;
esac
`, { mode: 0o755 });
  const o3 = run([id.connected!], { PATH: `${bindir}:${process.env.PATH}`, SKIP_PM2: '0', SKIP_LOGS: '0' });
  assert.match(o3.out, /PERHATIAN \[DB\].*waktu tidak terbaca/);
  // proses hilang (mis. dijalankan dengan sudo di PM2 milik root)
  fs.writeFileSync(path.join(bindir, 'pm2'), '#!/bin/bash\n[ "$1" = jlist ] && echo "[]"\n', { mode: 0o755 });
  const g = run([id.connected!], { PATH: `${bindir}:${process.env.PATH}`, SKIP_PM2: '0', SKIP_LOGS: '1' });
  assert.equal(g.code, 1, g.out); assert.match(g.out, /\[PM2\] wazap-api tidak ada di PM2 pengguna ini/);
});

test('engine: tanpa engine, atau heartbeat basi/UNHEALTHY -> [ENGINE] masalah berat; kapasitas penuh -> peringatan', { skip }, async () => {
  await pool!.query(`UPDATE gateway.engine_nodes SET heartbeat_at = now() - interval '1 hour'`);
  let r = run([id.connected!]); assert.equal(r.code, 1, r.out); assert.match(r.out, /\[ENGINE\] engine-uji-1: status HEALTHY, heartbeat \d+s lalu/); assert.match(r.out, /\[ENGINE\] tidak ada engine sehat/);
  await pool!.query(`UPDATE gateway.engine_nodes SET heartbeat_at = now(), status = 'UNHEALTHY'`);
  r = run([id.connected!]); assert.equal(r.code, 1, r.out); assert.match(r.out, /status UNHEALTHY/);
  await pool!.query(`UPDATE gateway.engine_nodes SET status = 'HEALTHY', capacity_config = '{"max_sessions":1}'`);
  await pool!.query(`UPDATE gateway.wa_sessions SET engine_id = (SELECT id FROM gateway.engine_nodes LIMIT 1) WHERE id IN ($1,$2)`, [id.connected, id.qrok]);
  r = run([id.connected!]); assert.equal(r.code, 0, r.out); assert.match(r.out, /\[KAPASITAS\] engine-uji-1 penuh \(2\/1\)/);
  await pool!.query(`DELETE FROM gateway.session_qr; DELETE FROM gateway.wa_session_events; DELETE FROM gateway.wa_sessions WHERE tenant_id = $1; `, [T_OK]).catch(() => {});
  await pool!.query(`DELETE FROM gateway.engine_nodes`);
  r = run([id.connected!]); assert.equal(r.code, 1, r.out); assert.match(r.out, /\[ENGINE\] tidak ada engine terdaftar/);
});

test('salah konfigurasi: ID sesi bukan UUID dan basis data tidak terjangkau -> keluar 2 dengan pesan jelas', { skip }, () => {
  const a = run(['bukan-uuid']); assert.equal(a.code, 2, a.out); assert.match(a.out, /ID sesi harus UUID/);
  const m = run([], { MAX_SESSIONS: '0' }); assert.equal(m.code, 2, m.out); assert.match(m.out, /MAX_SESSIONS harus 1-200/);
  const b = run([], { PSQL_CMD: `psql -h ${sock} -p ${port + 1} -U postgres -d diag` }); assert.equal(b.code, 2, b.out); assert.match(b.out, /Tidak dapat terhubung ke basis data/);
  const c = run([], { PSQL_CMD: '', BACKUP_ENV: path.join(dir, 'tidak-ada.env') }); assert.equal(c.code, 2, c.out); assert.match(c.out, /Tidak ada akses basis data/);
});
