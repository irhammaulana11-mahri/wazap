import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

process.env.JWT_SECRET ??= 'x'.repeat(40);
const { loadConfig } = await import('../src/config/env.js');
const SCRIPT = path.join(new URL('../../', import.meta.url).pathname, 'deploy/production/bin/platform-notify-setup.sh');
const TOKEN = '987654321:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw', CHAT = '-1009876543210';
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const mode = (f: string) => (fs.statSync(f).mode & 0o777).toString(8);

function sandbox(apiEnv = 'JWT_SECRET=abcdefabcdefabcdefabcdefabcdefabcdef\nPORT=3000\nREGISTRATION_APPROVAL=required\n', monitorEnv?: string) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-')); const envDir = path.join(home, 'env'); fs.mkdirSync(envDir, { mode: 0o700 });
  const api = path.join(envDir, 'api.env'); fs.writeFileSync(api, apiEnv, { mode: 0o600 });
  const mon = path.join(home, 'monitor.env'); if (monitorEnv !== undefined) fs.writeFileSync(mon, monitorEnv, { mode: 0o600 });
  const run = (env: Record<string, string> = {}, input = '') => {
    const r = spawnSync('bash', [SCRIPT], { encoding: 'utf8', input, env: { PATH: process.env.PATH ?? '', HOME: home, WAZAP_ENV_DIR: envDir, MONITOR_ENV: mon, MON_DRY_RUN: '1', ...env } });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return { home, api, mon, run, alerts: () => { try { return fs.readFileSync(path.join(home, '.local/state/wazap-monitor/alerts.log'), 'utf8'); } catch { return ''; } } };
}

test('FROM_MONITOR=1: salin token dan chat dari monitor.env ke api.env (0600), baris lain utuh, cadangan 0600, pesan uji dicatat, rahasia tidak tercetak', () => {
  const s = sandbox(undefined, `MON_API_URL=http://127.0.0.1:3000\nTELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=${CHAT}\n`);
  const before = fs.readFileSync(s.api, 'utf8');
  const r = s.run({ FROM_MONITOR: '1' }); assert.equal(r.code, 0, r.out);
  const after = fs.readFileSync(s.api, 'utf8');
  assert.ok(after.startsWith(before), 'baris lama tidak berubah'); assert.match(after, new RegExp(`^PLATFORM_TELEGRAM_BOT_TOKEN=${TOKEN}$`, 'm')); assert.match(after, new RegExp(`^PLATFORM_TELEGRAM_CHAT_ID=${CHAT}$`, 'm'));
  assert.equal(mode(s.api), '600');
  const baks = fs.readdirSync(path.dirname(s.api)).filter((f) => f.startsWith('api.env.bak-')); assert.equal(baks.length, 1); assert.equal(mode(path.join(path.dirname(s.api), baks[0]!)), '600'); assert.equal(fs.readFileSync(path.join(path.dirname(s.api), baks[0]!), 'utf8'), before);
  assert.ok(!r.out.includes(TOKEN) && !r.out.includes('AAHdqTcv'), 'token tidak boleh tercetak'); assert.match(r.out, /pm2 restart wazap-api --update-env/);
  assert.match(s.alerts(), /INFO \| Notifikasi pemilik platform WAZAP aktif/, 'pesan uji dikirim lewat notify.sh');
  assert.equal(fs.readdirSync(path.dirname(s.api)).filter((f) => f.startsWith('.api.env.')).length, 0, 'tidak ada berkas sementara tertinggal');
  // hasilnya benar-benar dapat dimuat konfigurasi backend
  const env: Record<string, string> = {}; for (const l of after.split('\n')) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i)] = l.slice(i + 1); }
  const c = loadConfig({ ...env, JWT_SECRET: 'x'.repeat(40) } as NodeJS.ProcessEnv); assert.equal(c.PLATFORM_TELEGRAM_BOT_TOKEN, TOKEN); assert.equal(c.PLATFORM_TELEGRAM_CHAT_ID, CHAT);
});

test('input tersembunyi (stdin): menulis nilai; placeholder kosong dari .env.example diganti, bukan digandakan', () => {
  const s = sandbox('JWT_SECRET=abcdefabcdefabcdefabcdefabcdefabcdef\nPLATFORM_TELEGRAM_BOT_TOKEN=\nPLATFORM_TELEGRAM_CHAT_ID=\nPORT=3000\n');
  const r = s.run({ SEND_TEST: '0' }, `${TOKEN}\n${CHAT}\n`); assert.equal(r.code, 0, r.out);
  const a = fs.readFileSync(s.api, 'utf8'); assert.equal((a.match(/^PLATFORM_TELEGRAM_BOT_TOKEN=/gm) ?? []).length, 1); assert.equal((a.match(/^PLATFORM_TELEGRAM_CHAT_ID=/gm) ?? []).length, 1);
  assert.match(a, new RegExp(`PLATFORM_TELEGRAM_BOT_TOKEN=${TOKEN}`)); assert.match(a, /^PORT=3000$/m); assert.ok(!r.out.includes(TOKEN)); assert.equal(s.alerts(), '', 'SEND_TEST=0: tidak ada pesan uji');
});

test('penolakan tanpa mengubah apa pun: token/chat salah bentuk, sudah terkonfigurasi, api.env hilang, monitor.env tanpa kunci', () => {
  const s = sandbox(); const h = sha(s.api);
  for (const input of [`bukan-token\n${CHAT}\n`, `${TOKEN}\nabc\n`, `\n\n`]) { const r = s.run({ SEND_TEST: '0' }, input); assert.equal(r.code, 2, r.out); assert.equal(sha(s.api), h, 'api.env tidak boleh berubah'); }
  assert.equal(fs.readdirSync(path.dirname(s.api)).filter((f) => f.includes('.bak-') || f.startsWith('.api.env.')).length, 0, 'tanpa cadangan/berkas sementara bila ditolak');
  const ok = s.run({ SEND_TEST: '0' }, `${TOKEN}\n${CHAT}\n`); assert.equal(ok.code, 0, ok.out);
  const h2 = sha(s.api); const again = s.run({ SEND_TEST: '0' }, `${TOKEN}\n${CHAT}\n`); assert.equal(again.code, 2); assert.match(again.out, /sudah memuat PLATFORM_TELEGRAM_\*: tidak ditimpa/); assert.equal(sha(s.api), h2);
  const m = sandbox(undefined, 'MON_API_URL=x\n'); const rm = m.run({ FROM_MONITOR: '1' }); assert.equal(rm.code, 2); assert.match(rm.out, /tidak memuat TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID/); assert.match(fs.readFileSync(m.api, 'utf8'), /^REGISTRATION_APPROVAL=required$/m); assert.ok(!/PLATFORM_TELEGRAM/.test(fs.readFileSync(m.api, 'utf8')));
  const miss = sandbox(); fs.rmSync(miss.api); const rr = miss.run({}, `${TOKEN}\n${CHAT}\n`); assert.equal(rr.code, 2); assert.match(rr.out, /api\.env tidak ada atau tidak dapat dibaca/);
});

test('DRY_RUN hanya mencetak rencana: tidak mengubah api.env dan tidak membuat berkas', () => {
  const s = sandbox(); const h = sha(s.api); const r = s.run({ DRY_RUN: '1' }); assert.equal(r.code, 0, r.out); assert.match(r.out, /\[dry-run\]/);
  assert.equal(sha(s.api), h); assert.equal(fs.readdirSync(path.dirname(s.api)).length, 1);
});
