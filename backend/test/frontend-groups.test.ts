// Chat grup tahap 1 di dashboard (ADR-067): pengaturan grup, tampilan chat, realtime, webhook, audit, dan privasi.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const read = (f: string) => fs.readFileSync(src + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('klien API memakai tiga endpoint grup dan halaman sesi membuka pengaturannya', () => {
  const api = read('services/api.ts');
  assert.match(api, /\/api\/v1\/sessions\/\$\{[^}]+\}\/groups\?page=/);
  assert.match(api, /\/api\/v1\/sessions\/\$\{[^}]+\}\/groups\/sync/);
  assert.match(api, /\/api\/v1\/groups\/\$\{[^}]+\}/);
  assert.match(read('pages/SessionsPage.tsx'), /<GroupsDrawer/);
});

test('pengaturan grup: hanya OWNER yang mengubah, dan mengaktifkan meminta konfirmasi soal data anggota', () => {
  const d = read('components/groups/GroupsDrawer.tsx');
  assert.match(d, /role === 'OWNER'/);
  assert.match(d, /confirm\(/);
  assert.match(d, /anggota grup/i);
});

test('chat grup tidak dapat dibalas, menampilkan pengirim, dan tidak pernah "+null"', () => {
  const c = read('pages/ChatsPage.tsx');
  assert.match(c, /if \(!selectedChat \|\| selectedChat\.type === 'group'\) return/, 'mutasi kirim menolak grup');
  assert.match(c, /Membalas di grup belum tersedia/);
  assert.match(c, /msg\.sender_name/);
  assert.doesNotMatch(c, /\|\| `\+\$\{(chat|selectedChat)\.phone\}` \|\|/);
});

test('realtime, webhook, dan label audit mengenal grup', () => {
  const s = read('context/SocketContext.tsx');
  assert.match(s, /'message\.group_incoming'/); assert.match(s, /'message\.phone_sent'/);
  assert.match(read('pages/WebhooksPage.tsx'), /message\.group_incoming/);
});

test('privasi menyebut pesan dari ponsel dan data anggota grup yang diaktifkan', () => {
  const p = read('pages/PrivacyPage.tsx');
  assert.match(p, /diketik (langsung )?di ponsel/i);
  assert.match(p, /grup[\s\S]{0,200}diaktifkan[\s\S]{0,200}(nama|nomor)/i);
});
