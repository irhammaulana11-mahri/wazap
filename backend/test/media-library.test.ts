import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JWT_SECRET ??= 'x'.repeat(40);
const { createTestDb, dbAvailable } = await import('./helpers.js');
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { buildApp } = await import('../src/app.js');
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createTeamService } = await import('../src/modules/team/team.service.js');
const { createSettingsService } = await import('../src/modules/tenant/settings.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { sniffMedia, cleanFilename, MEDIA_MIMETYPES } = await import('../src/modules/media/sniff.js');
const { RateLimiter } = await import('../src/modules/identity/rate-limit.js');

// ---------- bahan: berkas contoh dengan tanda tangan byte yang sah ----------
const pad = (head: Buffer | string, n = 64) => Buffer.concat([Buffer.isBuffer(head) ? head : Buffer.from(head, 'latin1'), Buffer.alloc(n, 0x41)]);
const PNG = pad(Buffer.from('89504e470d0a1a0a', 'hex')), JPG = pad(Buffer.from('ffd8ffe0', 'hex')), GIF = pad('GIF89a'), PDF = pad('%PDF-1.4\n');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(16)]);
const ftyp = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftyp'), Buffer.from(brand), Buffer.alloc(16)]);
const ZIP = pad(Buffer.from('504b0304', 'hex')), OLE = pad(Buffer.from('d0cf11e0a1b11ae1', 'hex'));

test('sniff: jenis ditentukan dari ISI; HTML/SVG/skrip/program/zip polos berkedok apa pun ditolak', () => {
  const k = (b: Buffer, f: string) => { const r = sniffMedia(b, f); return r ? `${r.kind}:${r.mimetype}` : null; };
  assert.equal(k(PNG, 'a.png'), 'image:image/png'); assert.equal(k(JPG, 'a.jpg'), 'image:image/jpeg'); assert.equal(k(GIF, 'a.gif'), 'image:image/gif'); assert.equal(k(WEBP, 'a.webp'), 'image:image/webp');
  assert.equal(k(ftyp('mp42'), 'v.mp4'), 'video:video/mp4'); assert.equal(k(ftyp('qt  '), 'v.mov'), 'video:video/quicktime'); assert.equal(k(ftyp('3gp5'), 'v.3gp'), 'video:video/3gpp'); assert.equal(k(ftyp('M4A '), 'a.m4a'), 'audio:audio/mp4');
  assert.equal(k(pad('OggS'), 'a.ogg'), 'audio:audio/ogg'); assert.equal(k(pad('ID3'), 'a.mp3'), 'audio:audio/mpeg'); assert.equal(k(pad(Buffer.from('fffb', 'hex')), 'a.mp3'), 'audio:audio/mpeg'); assert.equal(k(pad(Buffer.from('fff1', 'hex')), 'a.aac'), 'audio:audio/aac');
  assert.equal(k(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]), 'a.wav'), 'audio:audio/wav'); assert.equal(k(pad('#!AMR\n'), 'a.amr'), 'audio:audio/amr');
  assert.equal(k(PDF, 'a.pdf'), 'document:application/pdf'); assert.equal(k(ZIP, 'laporan.docx'), 'document:application/vnd.openxmlformats-officedocument.wordprocessingml.document'); assert.equal(k(OLE, 'a.xls'), 'document:application/vnd.ms-excel');
  assert.equal(k(Buffer.from('a,b\n1,2\n'), 'data.csv'), 'document:text/csv'); assert.equal(k(Buffer.from('halo dunia ✓'), 'catatan.txt'), 'document:text/plain');
  // isi menang atas nama/Content-Type: PNG bernama .pdf tetap gambar; PDF bernama .png tetap dokumen
  assert.equal(k(PNG, 'palsu.pdf'), 'image:image/png'); assert.equal(k(PDF, 'palsu.png'), 'document:application/pdf');
  // ditolak
  for (const [b, f, why] of [
    [Buffer.from('<!DOCTYPE html><script>alert(1)</script>'), 'x.png', 'HTML bernama .png'], [Buffer.from('<html><body>'), 'x.txt', 'HTML bernama .txt'], [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'x.svg', 'SVG'],
    [Buffer.from('<svg onload=alert(1)>'), 'x.txt', 'SVG bernama .txt'], [pad('MZ'), 'x.pdf', 'program Windows'], [pad(Buffer.from('7f454c46', 'hex')), 'x.pdf', 'program ELF'], [Buffer.from('#!/bin/sh\nrm -rf /\n'), 'x.txt', 'skrip shell'],
    [ZIP, 'x.zip', 'zip polos'], [ZIP, 'x.apk', 'apk'], [ZIP, 'x.jar', 'jar'], [OLE, 'x.exe', 'OLE bernama exe'], [Buffer.from('a\u0000b'), 'x.txt', 'NUL berkedok teks'], [Buffer.from([0xc3, 0x28, 0xff]), 'x.txt', 'bukan UTF-8'],
    [Buffer.from('teks biasa tanpa ekstensi'), 'README', 'tanpa ekstensi'], [ftyp('xyzw'), 'x.mp4', 'brand ftyp tak dikenal'], [Buffer.from('abc'), 'a.txt', 'terlalu pendek'],
  ] as [Buffer, string, string][]) assert.equal(sniffMedia(b, f), null, why);
  assert.equal(cleanFilename('../../etc/passwd'), 'passwd'); assert.equal(cleanFilename('C:\\Users\\x\\f.pdf'), 'f.pdf'); assert.equal(cleanFilename('.htaccess'), 'htaccess'); assert.equal(cleanFilename('a\u202Eb\u0000.png'), 'a_b_.png');
  // Daftar jenis untuk dokumentasi/kontrak harus memuat SEMUA yang dapat dihasilkan sniff (dan tidak lebih)
  const produced = new Set<string>(); for (const [b, f] of [[PNG, 'a.png'], [JPG, 'a.jpg'], [GIF, 'a.gif'], [WEBP, 'a.webp'], [ftyp('mp42'), 'v.mp4'], [ftyp('qt  '), 'v.mov'], [ftyp('3gp5'), 'v.3gp'], [ftyp('M4A '), 'a.m4a'], [pad('OggS'), 'a.ogg'], [pad('ID3'), 'a.mp3'], [pad(Buffer.from('fff1', 'hex')), 'a.aac'],
    [Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]), 'a.wav'], [pad('#!AMR\n'), 'a.amr'], [PDF, 'a.pdf'], [OLE, 'a.doc'], [OLE, 'a.xls'], [OLE, 'a.ppt'], [ZIP, 'a.docx'], [ZIP, 'a.xlsx'], [ZIP, 'a.pptx'], [Buffer.from('a,b\n'), 'a.csv'], [Buffer.from('halo'), 'a.txt']] as [Buffer, string][]) produced.add(sniffMedia(b, f)!.mimetype);
  assert.deepEqual([...produced].sort(), [...MEDIA_MIMETYPES].sort(), 'MEDIA_MIMETYPES harus sama persis dengan jenis yang dapat dihasilkan sniffMedia');
  assert.equal(cleanFilename('///'), null); assert.equal(cleanFilename('x'.repeat(300))!.length, 200);
});

// ---------- integrasi ----------
const t = skip ? null : await createTestDb(15); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-')); const storage = createMediaStorage(dir);
const media = skip ? (null as any) : createMediaService(db, { storage });
const identity = skip ? (null as any) : createIdentityService(db);
const app = skip ? (null as any) : buildApp({ identity, team: createTeamService(db), settings: createSettingsService(db), media, checkDb: async () => true, apiLimits: { ipPerMinute: 0, tenantPerMinute: 0 },
  limiter: new (class extends RateLimiter { check() { return { allowed: true, retryAfterSec: 0 }; } })() } as any);
after(async () => { await app?.close(); await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0; const PW = 'kata-sandi-panjang-1';
const call = async (method: string, url: string, tok?: string, payload?: any, headers: Record<string, string> = {}) => {
  const r = await app.inject({ method, url: `/api/v1${url}`, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, payload });
  let body: any; try { body = r.json(); } catch { body = null; }
  return { status: r.statusCode as number, body, headers: r.headers, raw: r.rawPayload as Buffer };
};
const up = (tok: string | undefined, name: string, data: Buffer, headers: Record<string, string> = { 'content-type': 'application/octet-stream' }) => call('POST', `/media?filename=${encodeURIComponent(name)}`, tok, data, headers);
interface U { tok: string; tenantId: string; userId: string; email: string }
async function reg(): Promise<U> { const email = `md${++n}@x.test`; const r = await identity.register({ email, password: PW, tenantName: `Media ${n}` }); return { tok: r.accessToken, tenantId: r.tenant.id, userId: r.user.id, email }; }
async function join(o: U, role: string): Promise<U> {
  const u = await reg(); const inv = await call('POST', '/team/invitations', o.tok, { email: u.email, role }); await call('POST', '/team/invitations/accept', u.tok, { token: inv.body.data.token });
  const tok = (await call('POST', '/auth/login', undefined, { email: u.email, password: PW, tenant_id: o.tenantId })).body.data.access_token; return { ...u, tenantId: o.tenantId, tok };
}
const plat = (sql: string, args: any[] = []) => db.tx({ platform: true }, async (c: any) => (await c.query(sql, args)).rows);
const rows = (tenantId: string) => db.tx({ tenantId }, async (c: any) => (await c.query('SELECT id, kind, mimetype, filename, size_bytes, sha256 FROM media_files', [])).rows);

test('unggah: jenis dari ISI (Content-Type klien diabaikan), metadata benar, berkas 0600 di <root>/<tenant>/<id>, sha256 cocok', { skip }, async () => {
  const o = await reg();
  const r = await up(o.tok, '../../logo promo.png', PNG, { 'content-type': 'text/html' });   // klien berbohong tentang tipe dan nama
  assert.equal(r.status, 201, JSON.stringify(r.body)); const m = r.body.data;
  assert.deepEqual([m.kind, m.mimetype, m.filename, m.size_bytes], ['image', 'image/png', 'logo promo.png', PNG.length]); assert.ok(m.created_at);
  assert.deepEqual(Object.keys(m).sort(), ['created_at', 'filename', 'id', 'kind', 'mimetype', 'size_bytes'], 'tanpa sha256, jalur penyimpanan, atau id pembuat');
  const f = path.join(dir, o.tenantId, m.id); assert.ok(fs.existsSync(f)); assert.equal((fs.statSync(f).mode & 0o777).toString(8), '600'); assert.equal((fs.statSync(path.dirname(f)).mode & 0o777).toString(8), '700');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'), (await rows(o.tenantId))[0].sha256);
  assert.ok(!fs.readdirSync(path.dirname(f)).some((x) => x.includes('.tmp-')), 'tidak ada berkas sementara tertinggal');
  // metadata, daftar (dengan pemakaian dan kuota), dan unduhan
  assert.deepEqual((await call('GET', `/media/${m.id}`, o.tok)).body.data, m);
  const l = await call('GET', '/media', o.tok); assert.equal(l.body.data.length, 1); assert.deepEqual([l.body.meta.total, l.body.meta.used_bytes, l.body.meta.limit_bytes, l.body.meta.max_upload_bytes], [1, PNG.length, 100 * 1_048_576, media.maxBytes()]);
  const c = await call('GET', `/media/${m.id}/content`, o.tok); assert.equal(c.status, 200); assert.ok(c.raw.equals(PNG));
  assert.equal(c.headers['content-type'], 'image/png'); assert.equal(c.headers['x-content-type-options'], 'nosniff'); assert.match(String(c.headers['content-disposition']), /^attachment; filename="logo promo\.png"; filename\*=UTF-8''logo%20promo\.png$/);
  // pemakaian terlihat di pengaturan workspace (byte persis; MB dibulatkan ke atas) dan kembali 0 setelah dihapus
  const s = await call('GET', '/tenant/settings', o.tok); assert.deepEqual([s.body.data.used.storage_bytes, s.body.data.used.storage_mb, s.body.data.limits.max_storage_mb], [PNG.length, 1, 100]);
  assert.equal((await call('DELETE', `/media/${m.id}`, o.tok)).status, 200); assert.ok(!fs.existsSync(f), 'berkas fisik ikut terhapus');
  assert.equal((await call('GET', '/tenant/settings', o.tok)).body.data.used.storage_bytes, 0);
});

test('validasi unggah: kosong, tanpa/ganti nama, query asing, jenis tidak didukung (415), terlalu besar (413)', { skip }, async () => {
  const o = await reg();
  assert.equal((await up(o.tok, 'a.png', Buffer.alloc(0))).status, 400, 'kosong');
  assert.equal((await call('POST', '/media', o.tok, PNG, { 'content-type': 'application/octet-stream' })).status, 400, 'tanpa filename');
  assert.equal((await call('POST', '/media?filename=a.png&x=1', o.tok, PNG, { 'content-type': 'application/octet-stream' })).status, 400, 'query asing ditolak (strict)');
  assert.equal((await up(o.tok, '///', PNG)).status, 400, 'nama kosong setelah dibersihkan');
  for (const [name, data] of [['x.png', Buffer.from('<script>alert(1)</script>')], ['x.svg', Buffer.from('<svg onload=alert(1)>')], ['x.exe', pad('MZ')], ['x.zip', ZIP]] as [string, Buffer][]) {
    const r = await up(o.tok, name, data); assert.equal(r.status, 415, name); assert.equal(r.body.error.code, 'UNSUPPORTED_MEDIA_TYPE');
  }
  const big = Buffer.concat([PNG, Buffer.alloc(media.maxBytes())]);                                  // sedikit di atas batas (lolos parser, ditolak layanan)
  const r1 = await up(o.tok, 'besar.png', big); assert.equal(r1.status, 413, r1.body?.error?.message); assert.equal(r1.body.error.code, 'PAYLOAD_TOO_LARGE');
  const r2 = await up(o.tok, 'raksasa.png', Buffer.concat([PNG, Buffer.alloc(media.maxBytes() * 2)])); assert.equal(r2.status, 413, 'jauh di atas batas: ditolak parser sebelum dibaca penuh');
  const exact = Buffer.concat([PNG, Buffer.alloc(media.maxBytes() - PNG.length)]); assert.equal(exact.length, media.maxBytes()); assert.equal((await up(o.tok, 'pas.png', exact)).status, 201, 'tepat di batas diterima');
  assert.equal((await rows(o.tenantId)).length, 1, 'yang ditolak tidak meninggalkan baris');
  assert.deepEqual(fs.readdirSync(path.join(dir, o.tenantId)).length, 1, 'dan tidak meninggalkan berkas');
});

test('kuota: di atas kuota 409 QUOTA_EXCEEDED; unggahan SERENTAK tidak melampauinya; setelah hapus muat lagi; kuota 0 menolak semua', { skip }, async () => {
  const o = await reg(); const blob = (kb: number) => Buffer.concat([PNG, Buffer.alloc(kb * 1024 - PNG.length)]);
  await plat('UPDATE tenant_settings SET max_storage_mb = 1 WHERE tenant_id = $1', [o.tenantId]);
  const a = await up(o.tok, 'a.png', blob(600)); assert.equal(a.status, 201);
  const b = await up(o.tok, 'b.png', blob(600)); assert.equal(b.status, 409); assert.equal(b.body.error.code, 'QUOTA_EXCEEDED');
  assert.equal((await call('DELETE', `/media/${a.body.data.id}`, o.tok)).status, 200);
  assert.equal((await up(o.tok, 'b.png', blob(600))).status, 201, 'setelah ruang kosong, muat lagi');
  await call('GET', '/media', o.tok).then(async (l) => { for (const m of l.body.data) await call('DELETE', `/media/${m.id}`, o.tok); });
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => up(o.tok, `p${i}.png`, blob(300))));
  const okN = results.filter((r) => r.status === 201).length; const denied = results.filter((r) => r.status === 409).length;
  assert.equal(okN + denied, 6); assert.equal(okN, 3, `kuota 1 MB / 300 KB = tepat 3 (didapat ${okN})`);
  const total = (await rows(o.tenantId)).reduce((s: number, r: any) => s + r.size_bytes, 0); assert.ok(total <= 1_048_576, 'pemakaian tidak melampaui kuota');
  assert.equal(fs.readdirSync(path.join(dir, o.tenantId)).length, okN, 'berkas di disk = yang diterima (yang ditolak tidak meninggalkan sisa)');
  await plat('UPDATE tenant_settings SET max_storage_mb = 0 WHERE tenant_id = $1', [o.tenantId]); assert.equal((await up(o.tok, 'z.png', PNG)).status, 409, 'kuota 0');
});

test('isolasi: workspace lain tidak dapat melihat, mengunduh, atau menghapus; daftar dan pemakaian terpisah', { skip }, async () => {
  const a = await reg(), b = await reg(); const m = (await up(a.tok, 'rahasia.png', PNG)).body.data;
  for (const [method, url] of [['GET', `/media/${m.id}`], ['GET', `/media/${m.id}/content`], ['DELETE', `/media/${m.id}`]] as const) assert.equal((await call(method, url, b.tok)).status, 404, `${method} ${url}`);
  assert.equal((await call('GET', '/media', b.tok)).body.data.length, 0); assert.equal((await call('GET', '/media', b.tok)).body.meta.used_bytes, 0);
  assert.equal((await call('GET', `/media/${m.id}`, a.tok)).status, 200, 'pemilik tetap bisa');
  assert.equal((await call('GET', '/media/bukan-uuid', a.tok)).status, 404); assert.equal((await call('DELETE', '/media/bukan-uuid', a.tok)).status, 404);
  // RLS: tanpa konteks tenant, tabel tidak menampilkan baris
  assert.equal((await db.pool.query('SELECT count(*)::int n FROM media_files')).rows[0].n, 0, 'tanpa konteks tidak ada baris yang terlihat');
});

test('peran dan API key: VIEWER hanya membaca; MEMBER dan scope messages:send boleh unggah/hapus; scope messages:read hanya baca; tanpa kredensial 401', { skip }, async () => {
  const o = await reg(); const viewer = await join(o, 'VIEWER'), member = await join(o, 'MEMBER');
  assert.equal((await up(undefined, 'a.png', PNG)).status, 401);
  assert.equal((await up(viewer.tok, 'a.png', PNG)).status, 403, 'VIEWER tidak boleh unggah');
  const mm = await up(member.tok, 'm.png', PNG); assert.equal(mm.status, 201, 'MEMBER boleh');
  assert.equal((await call('GET', '/media', viewer.tok)).status, 200); assert.equal((await call('GET', `/media/${mm.body.data.id}/content`, viewer.tok)).status, 200, 'VIEWER boleh baca');
  assert.equal((await call('DELETE', `/media/${mm.body.data.id}`, viewer.tok)).status, 403, 'VIEWER tidak boleh hapus');
  const mk = async (scopes: string[]) => (await identity.createApiKey(o.tenantId, o.userId, { name: `k${++n}`, scopes })).key as string;
  const rk = await mk(['messages:read']), sk = await mk(['messages:send']), none = await mk(['usage:read']);
  const withKey = (key: string, method: string, url: string, payload?: any, headers: Record<string, string> = {}) => app.inject({ method, url: `/api/v1${url}`, headers: { 'x-api-key': key, ...headers }, payload });
  assert.equal((await withKey(rk, 'GET', '/media')).statusCode, 200); assert.equal((await withKey(rk, 'POST', '/media?filename=k.png', PNG, { 'content-type': 'application/octet-stream' })).statusCode, 403);
  const created = await withKey(sk, 'POST', '/media?filename=k.png', PNG, { 'content-type': 'application/octet-stream' }); assert.equal(created.statusCode, 201);
  assert.equal((await withKey(sk, 'DELETE', `/media/${created.json().data.id}`)).statusCode, 200);
  assert.equal((await withKey(none, 'GET', '/media')).statusCode, 403, 'scope lain tidak cukup');
});

test('integritas: berkas yang diubah di disk TIDAK disajikan (sha256); berkas hilang = 404; kegagalan tulis = 503 tanpa baris yatim', { skip }, async () => {
  const o = await reg(); const m = (await up(o.tok, 'a.png', PNG)).body.data; const f = path.join(dir, o.tenantId, m.id);
  fs.writeFileSync(f, Buffer.concat([PNG, Buffer.from('disusupi')])); const bad = await call('GET', `/media/${m.id}/content`, o.tok); assert.equal(bad.status, 500); assert.ok(!bad.raw.includes(Buffer.from('disusupi')), 'isi rusak tidak boleh bocor');
  fs.rmSync(f); assert.equal((await call('GET', `/media/${m.id}/content`, o.tok)).status, 404);
  // penyimpanan tidak dapat ditulis: root berupa BERKAS, bukan folder
  const blocked = path.join(dir, 'bukan-folder'); fs.writeFileSync(blocked, 'x');
  const svc = createMediaService(db, { storage: createMediaStorage(blocked) }); const o2 = await reg();
  await assert.rejects(() => svc.upload({ type: 'user', userId: o2.userId, tenantId: o2.tenantId, role: 'OWNER' } as any, { filename: 'a.png', data: PNG }), (e: any) => e.status === 503 && e.code === 'SERVICE_UNAVAILABLE');
  assert.equal((await rows(o2.tenantId)).length, 0, 'transaksi dibatalkan: tidak ada baris tanpa berkas');
});

test('jalur aman: id/tenant non-UUID ditolak penyimpanan; jalur tidak pernah keluar dari root', { skip }, async () => {
  const s = createMediaStorage(dir); const u = crypto.randomUUID();
  for (const [tn, id] of [['../x', u], [u, '../../etc/passwd'], [u, 'a/b'], [u, '..'], ['', u]] as [string, string][]) {
    await assert.rejects(() => s.put(tn, id, Buffer.from('x')), /tidak valid/); await assert.rejects(() => s.get(tn, id), /tidak valid/); await assert.rejects(() => s.remove(tn, id), /tidak valid/);
  }
});
