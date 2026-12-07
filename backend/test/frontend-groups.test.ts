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

test('chat grup dibalas dengan teks atau lampiran lewat group_id, terkunci bila tidak boleh; tidak pernah "+null"', () => {
  assert.match(read('services/api.ts'), /session_id, group_id, type: 'text'/);
  const c = read('pages/ChatsPage.tsx');
  assert.match(c, /if \(group\) \{[\s\S]{0,200}api\.sendGroupMessage/, 'grup tidak memakai jalur nomor');
  assert.doesNotMatch(c, /selectedChat\.type !== 'group' && \(\s*<button/, 'lampiran tersedia juga untuk grup');
  assert.match(c, /api\.sendMedia\([\s\S]{0,160}group_id: selectedChat\.group_id/);
  assert.match(c, /useEffect\(\(\) => \{\s*setReplyMedia\(null\)[\s\S]{0,300}selectedChat\?\.id/, 'lampiran direset saat pindah chat');
  assert.match(read('services/api.ts'), /group_id: payload\.group_id \? |\{ group_id: payload\.group_id \}/);
  assert.match(c, /isViewer \|\| replyBlocked\) return/);
  assert.match(c, /GROUP_BLOCKED_TEXT\[replyBlocked\]/);
  assert.match(c, /msg\.sender_name/);
  assert.doesNotMatch(c, /\|\| `\+\$\{(chat|selectedChat)\.phone\}` \|\|/);
  for (const f of ['pages/ChatsPage.tsx', 'pages/DashboardPage.tsx']) assert.doesNotMatch(read(f), /\+\{(msg|detailMessage)\.to\}/, f);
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
