import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb, dbAvailable } from './helpers.js';

const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const { createIdentityService } = await import('../src/modules/identity/identity.service.js');
const { createMediaService } = await import('../src/modules/media/media.service.js');
const { createMediaStorage } = await import('../src/modules/media/storage.js');
const { createRetention } = await import('../src/modules/engine/retention.js');

const t = skip ? null : await createTestDb(10); const db = t?.db as any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediaret-')); const storage = createMediaStorage(dir);
const media = skip ? (null as any) : createMediaService(db, { storage });
const POLICY = { contentDays: 30, rowDays: 180, outboxDays: 7, deliveryDays: 30, auditDays: 365, batch: 10 };
after(async () => { await t?.drop(); fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0; const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100, 0x41)]);
async function tenant() { const r = await createIdentityService(db).register({ email: `mr${++n}@x.test`, password: 'correct-horse-battery', tenantName: `MR${n}` }); return { p: { type: 'user', tenantId: r.tenant.id, userId: r.user.id, role: 'OWNER' } as any, id: r.tenant.id as string }; }
const age = (f: string, ms: number) => { const when = new Date(Date.now() - ms); fs.utimesSync(f, when, when); };
const files = (tid: string) => (fs.existsSync(path.join(dir, tid)) ? fs.readdirSync(path.join(dir, tid)).sort() : []);

test('penyapu yatim: berkas tanpa baris yang sudah lewat masa tenggang dihapus; yang punya baris, yang masih baru, dan nama asing tidak disentuh', { skip }, async () => {
  const a = await tenant(); const keep = await media.upload(a.p, { filename: 'a.png', data: PNG });
  const orphanOld = crypto.randomUUID(), orphanNew = crypto.randomUUID(); const td = path.join(dir, a.id);
  await storage.put(a.id, orphanOld, PNG); await storage.put(a.id, orphanNew, PNG);
  age(path.join(td, orphanOld), 2 * 3_600_000);                                                      // yatim lama
  age(path.join(td, keep.id), 5 * 3_600_000);                                                        // punya baris: aman walau tua
  fs.writeFileSync(path.join(td, `${crypto.randomUUID()}.tmp-abc123`), 'sisa'); const tmp = fs.readdirSync(td).find((f) => f.includes('.tmp-'))!; age(path.join(td, tmp), 2 * 3_600_000);   // sisa penulisan terputus
  fs.writeFileSync(path.join(td, 'catatan-operator.txt'), 'bukan buatan kita'); age(path.join(td, 'catatan-operator.txt'), 9 * 3_600_000);
  const rep = await createRetention(db, () => POLICY, { storage }).runOnce();
  assert.equal(rep.mediaOrphansDeleted, 2, 'yatim lama + sisa tmp');
  assert.deepEqual(files(a.id), ['catatan-operator.txt', keep.id, orphanNew].sort(), 'dipertahankan: berbaris, yatim baru (masa tenggang), dan nama asing');
  assert.equal((await createRetention(db, () => POLICY, { storage }).runOnce()).mediaOrphansDeleted, 0, 'idempoten');
  assert.ok((await media.get(a.id, keep.id)).id, 'berkas sah tetap dapat dipakai');
});

test('workspace yang dibersihkan: baris hilang lewat cascade, berkasnya disapu, dan folder tenant kosong dihapus', { skip }, async () => {
  const a = await tenant(), b = await tenant(); const ma = await media.upload(a.p, { filename: 'a.png', data: PNG }), mb = await media.upload(b.p, { filename: 'b.png', data: PNG });
  await db.tx({ platform: true }, (c: any) => c.query(`UPDATE tenants SET status = 'DELETED', deleted_at = now() - interval '40 days' WHERE id = $1`, [a.id]));
  const rep1 = await createRetention(db, () => ({ ...POLICY, tenantDays: 30 }), { storage }).runOnce(); assert.ok(rep1.tenantsPurged >= 1);   // baris media ikut terhapus (cascade); berkas masih di disk
  for (const f of files(a.id)) age(path.join(dir, a.id, f), 2 * 3_600_000);
  const rep2 = await createRetention(db, () => ({ ...POLICY, tenantDays: 30 }), { storage }).runOnce(); assert.equal(rep2.mediaOrphansDeleted, 1);
  assert.ok(!fs.existsSync(path.join(dir, a.id)), 'folder tenant kosong dihapus'); assert.deepEqual(files(b.id), [mb.id], 'workspace lain tidak terpengaruh'); void ma;
});

test('batas per penyapuan: orphanMax membatasi penghapusan; sisanya putaran berikutnya; tanpa storage langkah dilewati', { skip }, async () => {
  const a = await tenant(); const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  for (const id of ids) { await storage.put(a.id, id, PNG); age(path.join(dir, a.id, id), 2 * 3_600_000); }
  assert.equal((await createRetention(db, () => POLICY).runOnce()).mediaOrphansDeleted, 0, 'tanpa storage: dilewati');
  assert.equal((await createRetention(db, () => POLICY, { storage, orphanMax: 2 }).runOnce()).mediaOrphansDeleted, 2);
  assert.equal((await createRetention(db, () => POLICY, { storage, orphanMax: 2 }).runOnce()).mediaOrphansDeleted, 2);
  assert.equal((await createRetention(db, () => POLICY, { storage, orphanMax: 2 }).runOnce()).mediaOrphansDeleted, 1);
  assert.equal(files(a.id).length, 0);
});

test('unggahan yang gagal commit tidak meninggalkan berkas (dibersihkan segera), dan penyapu tidak menyentuh berkas baru milik unggahan yang sedang berjalan', { skip }, async () => {
  const a = await tenant(); await db.tx({ platform: true }, (c: any) => c.query('UPDATE tenant_settings SET max_storage_mb = 0 WHERE tenant_id = $1', [a.id]));
  await assert.rejects(() => media.upload(a.p, { filename: 'x.png', data: PNG }), (e: any) => e.code === 'QUOTA_EXCEEDED'); assert.deepEqual(files(a.id), [], 'ditolak sebelum menulis');
  const inflight = crypto.randomUUID(); await storage.put(a.id, inflight, PNG);                      // meniru unggahan yang berkasnya sudah ditulis tetapi transaksi belum commit
  assert.equal((await createRetention(db, () => POLICY, { storage }).runOnce()).mediaOrphansDeleted, 0, 'masih dalam masa tenggang'); assert.deepEqual(files(a.id), [inflight]);
});
