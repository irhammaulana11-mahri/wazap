import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Penyimpanan berkas pelanggan di sistem berkas (ADR-059): `<root>/<tenant_id>/<media_id>`, hanya UUID (tidak ada nama dari pengguna di jalur), izin 0700/0600,
 * penulisan atomik (berkas sementara lalu rename), dan jalur dipastikan tetap di bawah root. Isi hanya keluar lewat layanan terautentikasi.
 */
export function createMediaStorage(dir: string) {
  const root = path.resolve(dir);
  const loc = (tenantId: string, id: string) => {
    if (!UUID_RE.test(tenantId) || !UUID_RE.test(id)) throw new Error('id media tidak valid');
    const file = path.join(root, tenantId.toLowerCase(), id.toLowerCase());
    if (!file.startsWith(root + path.sep)) throw new Error('jalur di luar root');
    return file;
  };
  return {
    root,
    async put(tenantId: string, id: string, data: Buffer): Promise<void> {
      const file = loc(tenantId, id);
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.tmp-${crypto.randomBytes(6).toString('hex')}`;
      try {
        await fs.writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
        await fs.rename(tmp, file);
      } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
    },
    async get(tenantId: string, id: string): Promise<Buffer> { return fs.readFile(loc(tenantId, id)); },
    async remove(tenantId: string, id: string): Promise<void> { await fs.rm(loc(tenantId, id), { force: true }); },
    /** Daftar berkas (bukan sementara) untuk penyapu yatim: tenantId, id, umur dalam ms. */
    async list(): Promise<{ tenantId: string; id: string; ageMs: number; path: string }[]> {
      const out: { tenantId: string; id: string; ageMs: number; path: string }[] = [];
      let tenants: string[]; try { tenants = await fs.readdir(root); } catch { return out; }
      for (const t of tenants) {
        if (!UUID_RE.test(t)) continue;
        let files: string[]; try { files = await fs.readdir(path.join(root, t)); } catch { continue; }
        for (const f of files) {
          const p = path.join(root, t, f); const st = await fs.stat(p).catch(() => null); if (!st?.isFile()) continue;
          out.push({ tenantId: t, id: f, ageMs: Date.now() - st.mtimeMs, path: p });
        }
      }
      return out;
    },
    async removeTenantDirIfEmpty(tenantId: string): Promise<void> { if (UUID_RE.test(tenantId)) await fs.rmdir(path.join(root, tenantId.toLowerCase())).catch(() => {}); },
    /** Folder dapat ditulis? (dipakai pemeriksaan operasional). */
    async check(): Promise<void> { await fs.mkdir(root, { recursive: true, mode: 0o700 }); await fs.access(root, (await import('node:fs')).constants.W_OK); },
  };
}
export type MediaStorage = ReturnType<typeof createMediaStorage>;
