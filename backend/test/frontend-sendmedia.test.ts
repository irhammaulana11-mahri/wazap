import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Penerimaan: kirim media dari dashboard (docs/08_AI_AGENTS/FRONTEND_SENDMEDIA_AGENT_PROMPT.md). AKTIF PERMANEN (dipindah dari test/pending/ pada 2026-12-04 setelah lulus dan build hijau): regresi frontend menggagalkan CI.
const ROOT = new URL('../../', import.meta.url).pathname;
const FE = process.env.FRONTEND_SRC ?? path.join(ROOT, 'frontend/src');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const read = (p: string) => strip(fs.readFileSync(path.join(FE, p), 'utf8'));
const walk = (d = ''): string[] => fs.readdirSync(path.join(FE, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
const ui = () => walk().filter((f) => !f.startsWith('services') && !f.startsWith('types') && !f.includes('MessagesPage') && !f.includes('platform')).map((f) => [f, read(f)] as const);

test('klien: sendMedia POST /messages/send-media dengan Idempotency-Key', () => {
  const api = read('services/api.ts'); const i = api.search(/sendMedia\s*[:(=]/); assert.ok(i >= 0, 'sendMedia tidak ada');
  const b = api.slice(i, i + 900); assert.match(b, /\/api\/v1\/messages\/send-media/); assert.match(b, /method:\s*['"]POST['"]/); assert.match(b, /Idempotency-Key/); assert.match(b, /media_id/);
});

test('halaman Chats: lampiran memakai sendMedia, pustaka dan unggah baru, caption', () => {
  const files = ui(); const chats = read('pages/ChatsPage.tsx'); const all = files.map(([, s]) => s).join('\n');
  assert.match(chats, /Lampirkan berkas/, 'tombol lampiran tidak ada di ChatsPage');
  assert.match(all, /sendMedia\(/); assert.match(all, /listMedia\(/); assert.match(all, /uploadMedia\(/); assert.match(all, /caption/i);
  assert.match(all, /audio[\s\S]{0,300}caption|caption[\s\S]{0,300}audio/i, 'caption harus dikecualikan untuk audio');
  assert.match(all, /2\s*\*\s*1024\s*\*\s*1024|2097152/, 'batas 2 MB tidak diperiksa di klien');
});

test('Pustaka Media punya aksi Kirim', () => {
  const m = read('pages/MediaPage.tsx'); assert.match(m, /sendMedia\(|<SendMedia\w*|<Attachment\w*Send|<SendFile\w*/, 'tidak ada aksi kirim di MediaPage'); assert.match(m, />\s*Kirim\b|title=["']Kirim|aria-label=["']Kirim/);
});

test('galat dijelaskan, kata "antrean" dipakai, VIEWER dibatasi', () => {
  const all = ui().map(([, s]) => s).join('\n');
  for (const c of ['SESSION_UNAVAILABLE', 'PAYLOAD_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE', 'QUOTA_EXCEEDED']) assert.match(all, new RegExp(c), `galat ${c} tidak ditangani`);
  assert.match(all, /antrean/i); assert.match(read('pages/ChatsPage.tsx'), /VIEWER/, 'peran VIEWER tidak dibatasi di ChatsPage');
});

test('berkas tidak disimpan di storage; pratinjau blob dilepas', () => {
  const all = ui().map(([, s]) => s).join('\n');
  assert.doesNotMatch(all, /(localStorage|sessionStorage)\.setItem\([^)]*(media|file|blob)/i); assert.match(all, /revokeObjectURL/); assert.doesNotMatch(all, /dangerouslySetInnerHTML/);
});

test('berpindah percakapan atau sesi mengosongkan lampiran, teks, nama berkas, dan kunci idempotensi (mencegah salah penerima)', () => {
  const chats = read('pages/ChatsPage.tsx');
  const effects = [...chats.matchAll(/useEffect\(\s*\(\)\s*=>\s*\{([\s\S]*?)\}\s*,\s*\[([^\]]*)\]\s*\)/g)].filter((m) => /selectedChat\?*\.id/.test(m[2]!));
  assert.ok(effects.length >= 1, 'tidak ada useEffect yang bergantung pada selectedChat?.id');
  const body = effects.map((m) => m[1]).join('\n');
  for (const call of [/setReplyMedia\(null\)/, /setReplyText\(''\)/, /setReplyDocFilename\(''\)/, /setReplyIdemKey\(/]) assert.match(body, call, `saat ganti percakapan harus memanggil ${call}`);
});

test('IDEMPOTENCY_CONFLICT dijelaskan dan tipe priority sesuai kontrak (angka)', () => {
  const all = ui().map(([, s]) => s).join('\n'); assert.match(all, /IDEMPOTENCY_CONFLICT/);
  const api = read('services/api.ts'); const b = api.slice(api.search(/sendMedia\s*[:(=]/)).slice(0, 600); assert.doesNotMatch(b, /'HIGH'|'NORMAL'|'LOW'/, 'priority backend = angka 0-9');
});
