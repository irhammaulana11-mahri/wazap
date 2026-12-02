import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Penerimaan frontend untuk ADR-059 (Pustaka Media). TIDAK AKTIF secara bawaan agar CI tidak merah selama frontend belum diperbarui; aktifkan dengan FRONTEND_MEDIA_CHECK=1
 * (docs/08_AI_AGENTS/FRONTEND_MEDIA_AGENT_PROMPT.md). Setelah frontend selesai dan terverifikasi, hapus penjaga `skip`. FRONTEND_SRC mengarah ke salinan lain (uji mutasi).
 * Pemindaian statis atas kode TANPA komentar: tidak membuktikan tampilan di browser (karena itu ada verifikasi manual).
 */
const ROOT = new URL('../../', import.meta.url).pathname;
const FE = process.env.FRONTEND_SRC ?? path.join(ROOT, 'frontend/src');
const skip = (process.env.FRONTEND_MEDIA_CHECK !== '1' && 'dinonaktifkan sampai frontend diperbarui (FRONTEND_MEDIA_CHECK=1)') || (!fs.existsSync(FE) && 'frontend tidak ada');
const exists = (p: string) => fs.existsSync(path.join(FE, p));
const read = (p: string) => (exists(p) ? fs.readFileSync(path.join(FE, p), 'utf8') : '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const block = (s: string, from: RegExp, len = 900) => { const m = from.exec(s); return m ? s.slice(m.index, m.index + len) : ''; };

test('klien API: uploadMedia mengirim BERKAS MENTAH (bukan FormData/JSON) ke /media?filename=; listMedia menyimpan meta; getMediaBlob memakai /content; deleteMedia DELETE', { skip }, () => {
  const api = read('services/api.ts');
  const up = block(api, /uploadMedia\s*[:=]/);
  assert.ok(up.length > 40, 'api.uploadMedia tidak ada');
  assert.match(up, /\/api\/v1\/media\?filename=/); assert.match(up, /encodeURIComponent/); assert.match(up, /method:\s*'POST'/); assert.match(up, /application\/octet-stream/);
  assert.doesNotMatch(up, /FormData/, 'unggah tidak boleh multipart'); assert.doesNotMatch(up, /JSON\.stringify/, 'badan unggah tidak boleh di-JSON-kan'); assert.match(up, /body:\s*file\b/, 'badan harus berkas apa adanya');
  const list = block(api, /listMedia\s*[:=]/); assert.ok(list.length > 40, 'api.listMedia tidak ada'); assert.match(list, /\/api\/v1\/media\?/); assert.match(list, /\bmeta\b/, 'meta (used_bytes/limit_bytes/max_upload_bytes) tidak boleh dibuang');
  const blob = block(api, /getMediaBlob\s*[:=]/, 1400); assert.ok(blob.length > 40, 'api.getMediaBlob tidak ada'); assert.match(blob, /\/content/); assert.match(blob + api, /\.blob\(\)/, 'respons biner harus dibaca sebagai Blob');
  const del = block(api, /deleteMedia\s*[:=]/, 400); assert.ok(del.length > 20, 'api.deleteMedia tidak ada'); assert.match(del, /method:\s*'DELETE'/);
});

test('halaman dan navigasi: MediaPage ada, rute /media di App, menu "Pustaka Media" di Sidebar', { skip }, () => {
  assert.ok(exists('pages/MediaPage.tsx'), 'pages/MediaPage.tsx tidak ada');
  const app = read('App.tsx'); assert.match(app, /MediaPage/); assert.match(app, /path="\/media"/, 'rute /media tidak terdaftar');
  const side = read('components/layout/Sidebar.tsx'); assert.match(side, /to:\s*'\/media'/, 'menu /media tidak ada'); assert.match(side, /Pustaka Media/);
});

test('MediaPage: pemakaian dan kuota, batas unggah di klien, galat server dipetakan, peran VIEWER, salin media_id jujur, tanpa kebocoran URL objek atau storage', { skip }, () => {
  const p = read('pages/MediaPage.tsx'); assert.ok(p.length > 200, 'MediaPage kosong');
  for (const k of ['used_bytes', 'limit_bytes', 'max_upload_bytes']) assert.match(p, new RegExp(k), `MediaPage tidak memakai ${k}`);
  for (const c of ['QUOTA_EXCEEDED', 'MEDIA_IN_USE', 'UNSUPPORTED_MEDIA_TYPE']) assert.match(p, new RegExp(c), `galat ${c} tidak ditangani`);
  assert.match(p, /\bVIEWER\b/, 'tombol unggah/hapus tidak dibatasi menurut peran (VIEWER)');
  assert.match(p, /max_upload_bytes[\s\S]{0,400}(size|\.size)|file\.size[\s\S]{0,300}max_upload_bytes/, 'ukuran berkas tidak diperiksa terhadap max_upload_bytes sebelum mengunggah');
  assert.match(p, /await\s+navigator\.clipboard\.writeText\(/); assert.match(p, /catch/, 'kegagalan clipboard tidak ditangani');
  assert.match(p, /URL\.createObjectURL/); assert.match(p, /URL\.revokeObjectURL/, 'URL objek pratinjau tidak dicabut (kebocoran memori)');
  assert.doesNotMatch(p, /localStorage|sessionStorage|indexedDB/i, 'berkas/isi tidak boleh disimpan di storage browser'); assert.match(p, /getMediaBlob/, 'pratinjau/unduhan harus lewat getMediaBlob (butuh Authorization)');
  assert.doesNotMatch(p, /(src|href)=\{?[`"'][^`"']*\/api\/v1\/media\/[^`"']*\/content/, 'jangan membuat <img src>/<a href> langsung ke /content (tanpa Authorization akan 401)');
});

test('kuota pelanggan: tipe memuat max_storage_mb dan storage_mb; SettingsPage menampilkan kartu penyimpanan', { skip }, () => {
  const t = read('types/index.ts'); assert.match(t, /max_storage_mb/); assert.match(t, /storage_mb/); assert.match(t, /storage_bytes/);
  const s = read('pages/SettingsPage.tsx'); assert.match(s, /max_storage_mb/, 'SettingsPage tidak menampilkan kuota penyimpanan'); assert.match(s, /Penyimpanan Media/);
});

test('konsol platform: max_storage_mb ada di tipe dan di KEDUA cleanBody (kuota workspace dan kuota bawaan); kolom di detail dan bawaan; pemakaian ditampilkan', { skip }, () => {
  const api = read('services/platformApi.ts'); assert.ok((api.match(/cleanBody\.max_storage_mb/g) ?? []).length >= 2, 'cleanBody harus menyertakan max_storage_mb pada ubah kuota workspace DAN kuota bawaan');
  assert.match(api, /max_storage_mb\??:\s*number/); assert.match(api, /storage_(bytes|mb)/, 'tipe pemakaian penyimpanan tidak ada');
  const d = read('pages/platform/PlatformWorkspaceDetailPage.tsx'); assert.match(d, /max_storage_mb/); assert.match(d, /Penyimpanan Media/); assert.match(d, /storage_(mb|bytes)/, 'pemakaian penyimpanan tidak ditampilkan');
  const f = read('pages/platform/PlatformDefaultsPage.tsx'); assert.match(f, /max_storage_mb/, 'kuota bawaan tidak memuat penyimpanan');
  for (const [file, src] of [['detail', d], ['defaults', f]] as const) assert.doesNotMatch(src, /filename|mimetype/i, `konsol (${file}) tidak boleh menyebut nama/jenis berkas`);
});

test('pesan ber-media_id: tipe media memuat media_id dan url yang boleh null; tidak ada tautan/gambar dari media.url tanpa penjaga', { skip }, () => {
  const t = read('types/index.ts'); assert.match(t, /media_id/, 'tipe pesan tidak memuat media_id'); assert.match(t, /url:\s*string\s*\|\s*null/, 'media.url harus boleh null');
  const bad: string[] = [];
  for (const f of ['pages/ChatsPage.tsx', 'pages/MessagesPage.tsx']) {
    read(f).split('\n').forEach((line, i) => { if (/(src|href)=\{[^}]*\.media\??\.url[^}]*\}/.test(line) && !/\.media\??\.url\s*(\?|&&|\|\|)|\?\s*[^:]*\.media\??\.url|if\s*\(/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(bad, [], `tautan/gambar dari media.url tanpa penjaga null:\n${bad.join('\n')}`);
});
