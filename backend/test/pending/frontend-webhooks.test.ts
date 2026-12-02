import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Penerimaan frontend: riwayat pengiriman webhook, detail percobaan, kirim ulang, dan tautan dokumentasi (docs/08_AI_AGENTS/FRONTEND_WEBHOOKS_AGENT_PROMPT.md).
 * Berada di test/pending/ (BUKAN di glob `npm test`) karena frontend belum mengerjakannya dan CI menggagalkan tes yang gagal/dilewati.
 * Jalankan: `npm run test:accept:webhooks` (di backend/). Setelah lulus, pindahkan ke test/ agar menjadi pagar permanen (perbarui impor bila perlu).
 * FRONTEND_SRC dapat menunjuk salinan frontend/src lain.
 */
const ROOT = new URL('../../../', import.meta.url).pathname;
const FE = process.env.FRONTEND_SRC ?? path.join(ROOT, 'frontend/src');
// komentar dibuang sebelum diperiksa: syarat tidak boleh dipenuhi hanya dengan menulis komentar
const read = (p: string) => fs.readFileSync(path.join(FE, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const allSrc = (dir = ''): string[] => fs.readdirSync(path.join(FE, dir), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? allSrc(path.join(dir, e.name)) : /\.(tsx?|jsx?)$/.test(e.name) ? [path.join(dir, e.name)] : []);

test('klien API: daftar pengiriman (status, halaman), detail, dan kirim ulang memakai endpoint backend yang benar', () => {
  const api = read('services/api.ts');
  assert.match(api, /\/webhooks\/\$\{[^}]+\}\/deliveries\b/, 'klien daftar pengiriman tidak ada');
  assert.match(api, /page_size/, 'daftar pengiriman tidak memakai paginasi (page/page_size)');
  assert.match(api, /status=|['"]status['"]|\bstatus\b\s*[:=?]/, 'filter status tidak didukung klien');
  assert.match(api, /\/deliveries\/\$\{[^}]+\}`/, 'klien detail pengiriman tidak ada');
  const replay = api.slice(api.search(/\/deliveries\/\$\{[^}]+\}\/replay/));
  assert.ok(api.search(/\/deliveries\/\$\{[^}]+\}\/replay/) >= 0, 'klien kirim ulang tidak ada');
  assert.match(replay.slice(0, 220), /method:\s*['"]POST['"]/, 'kirim ulang harus POST');
});

test('tipe: WebhookDelivery memuat kolom kontrak dan attempt_history', () => {
  const t = allSrc('types').map((f) => read(f)).join('\n');
  const block = t.slice(t.search(/interface\s+WebhookDelivery\b/));
  assert.ok(t.search(/interface\s+WebhookDelivery\b/) >= 0, 'tipe WebhookDelivery tidak ada');
  for (const f of ['event_id', 'status', 'attempts', 'max_attempts', 'last_status_code', 'last_error_code', 'last_duration_ms', 'next_attempt_at', 'attempt_history', 'duration_ms', 'outcome']) assert.match(block, new RegExp(`\\b${f}\\b`), `tipe pengiriman tidak memuat ${f}`);
  assert.match(block, /PENDING/, 'status PENDING'); assert.match(block, /DELIVERED/, 'status DELIVERED'); assert.match(block, /DEAD/, 'status DEAD');
});

test('halaman Webhooks: riwayat dengan filter status, detail percobaan, dan kirim ulang untuk DEAD dengan penanganan 409', () => {
  const page = allSrc().filter((f) => /webhook/i.test(f)).map((f) => read(f)).join('\n');
  for (const s of ['PENDING', 'DELIVERED', 'DEAD']) assert.match(page, new RegExp(s), `filter/penanda status ${s} tidak ada`);
  assert.match(page, /attempt_history/, 'detail percobaan (attempt_history) tidak ditampilkan');
  for (const f of ['status_code', 'duration_ms', 'error_code']) assert.match(page, new RegExp(f), `percobaan harus menampilkan ${f}`);
  assert.match(page, /replayWebhookDelivery|replayDelivery|Kirim [Uu]lang/, 'tombol kirim ulang tidak ada');
  assert.match(page, /409|INVALID_STATE/, 'galat 409 saat kirim ulang tidak ditangani');
  assert.match(page, /DEAD[\s\S]{0,400}(Kirim [Uu]lang|replay)|(Kirim [Uu]lang|replay)[\s\S]{0,400}DEAD/, 'kirim ulang harus terkait pengiriman DEAD');
});

test('endpoint nonaktif otomatis: petunjuk aktifkan lagi lalu kirim ulang', () => {
  const page = allSrc().filter((f) => /webhook/i.test(f)).map((f) => read(f)).join('\n');
  assert.match(page, /AUTO_CONSECUTIVE_FAILURES/);
  assert.match(page, /consecutive_failures/, 'jumlah kegagalan beruntun tidak ditampilkan');
  assert.match(page, /[Aa]ktifkan[\s\S]{0,200}[Kk]irim [Uu]lang|[Kk]irim [Uu]lang[\s\S]{0,200}[Aa]ktifkan/, 'petunjuk "aktifkan lagi lalu kirim ulang" tidak ada');
});

test('tautan Dokumentasi API: relatif /docs, tab baru, rel noopener, tanpa alamat tertulis mati', () => {
  const files = allSrc().map((f) => [f, read(f)] as const);
  const hit = files.filter(([, s]) => /href=["'{`]+\s*["'`]?\/docs["'`]?/.test(s) || /href=\{?["'`]\/docs/.test(s));
  assert.ok(hit.length >= 1, 'tidak ada tautan ke /docs');
  const src = hit.map(([, s]) => s).join('\n');
  const tag = src.slice(src.search(/<a[^>]*\/docs/), src.search(/<a[^>]*\/docs/) + 400);
  assert.match(tag, /target=["']_blank["']/); assert.match(tag, /rel=["'][^"']*noopener/);
  assert.ok(!files.some(([, s]) => /https?:\/\/api-wazap\.bolinggo\.org\/docs/.test(s)), 'alamat produksi tidak boleh tertulis mati');
});

test('keamanan: riwayat pengiriman tidak disimpan di storage/console dan tidak ada permintaan ke endpoint lain yang tidak ada', () => {
  const page = allSrc().filter((f) => /webhook/i.test(f)).map((f) => read(f)).join('\n');
  assert.doesNotMatch(page, /(localStorage|sessionStorage)\.setItem\([^)]*(deliver|secret)/i);
  assert.doesNotMatch(page, /console\.(log|info|debug)\([^)]*(secret|deliver)/i);
  assert.doesNotMatch(page, /\/deliveries\/(export|retry|logs)\b|\/webhooks\/logs|\/events\/logs/, 'endpoint yang tidak ada di backend');
});
