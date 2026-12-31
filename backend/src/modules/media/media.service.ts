import crypto from 'node:crypto';
import type { GatewayDb } from '../../database/gateway.js';
import { config } from '../../config/env.js';
import { AppError } from '../../http/errors.js';
import type { Principal } from '../identity/principal.js';
import { mediaLock } from './media-lock.js';
import { cleanFilename, sniffMedia, type MediaKind } from './sniff.js';
import type { MediaStorage } from './storage.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new AppError('NOT_FOUND', 404, 'Media tidak ditemukan');
const COLS = 'id, kind, mimetype, filename, size_bytes, created_by_user_id, created_at';
const view = (r: any) => ({ id: r.id as string, kind: r.kind as MediaKind, mimetype: r.mimetype as string, filename: r.filename as string, size_bytes: r.size_bytes as number, created_at: r.created_at as Date });

export interface MediaServiceOptions { storage: MediaStorage; maxBytes?: () => number }

/**
 * Pustaka media (ADR-059): unggah sekali, kirim berkali-kali lewat media_id. Metadata di PostgreSQL (RLS per tenant), isi di sistem berkas. Kuota penyimpanan per workspace
 * diatur pemilik platform (`max_storage_mb`) dan diperiksa DI DALAM kunci serialisasi tenant sehingga unggahan serentak tidak melampauinya.
 */
export function createMediaService(db: GatewayDb, o: MediaServiceOptions) {
  const maxBytes = o.maxBytes ?? (() => config.MEDIA_UPLOAD_MAX_BYTES);
  return {
    maxBytes,
    async upload(p: Principal, i: { filename: string; data: Buffer }) {
      const filename = cleanFilename(i.filename);
      if (!filename) throw new AppError('VALIDATION_ERROR', 400, 'Nama berkas tidak valid');
      const data = i.data;
      if (!data?.length) throw new AppError('VALIDATION_ERROR', 400, 'Berkas kosong');
      if (data.length > maxBytes()) throw new AppError('PAYLOAD_TOO_LARGE', 413, `Berkas melebihi batas ${Math.floor(maxBytes() / 1024)} KB`);
      const sniffed = sniffMedia(data, filename);
      if (!sniffed) throw new AppError('UNSUPPORTED_MEDIA_TYPE', 415, 'Jenis berkas tidak didukung (gambar JPEG/PNG/WebP/GIF, video MP4/3GP/MOV, audio OGG/MP3/AAC/M4A/WAV/AMR, atau dokumen PDF/DOC/DOCX/XLS/XLSX/PPT/PPTX/TXT/CSV)');
      const id = crypto.randomUUID();
      const sha = crypto.createHash('sha256').update(data).digest('hex');
      const by = p.type === 'user' ? p.userId : null;
      let written = false;
      try {
        return await db.tx({ tenantId: p.tenantId }, async (c) => {
          await mediaLock(c, p.tenantId);
          const lim = (await c.query('SELECT max_storage_mb FROM tenant_settings WHERE tenant_id = $1', [p.tenantId])).rows[0];
          const used = Number((await c.query('SELECT COALESCE(sum(size_bytes), 0)::float8 AS n FROM media_files WHERE tenant_id = $1', [p.tenantId])).rows[0].n);
          if (lim && used + data.length > lim.max_storage_mb * 1_048_576) throw new AppError('QUOTA_EXCEEDED', 409, 'Kuota penyimpanan media tercapai');
          const row = (await c.query(
            `INSERT INTO media_files (id, tenant_id, kind, mimetype, filename, size_bytes, sha256, created_by_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${COLS}`,
            [id, p.tenantId, sniffed.kind, sniffed.mimetype, filename, data.length, sha, by])).rows[0];
          try { await o.storage.put(p.tenantId, id, data); written = true; }
          catch { throw new AppError('SERVICE_UNAVAILABLE', 503, 'Penyimpanan media tidak tersedia; coba lagi sebentar lagi'); }
          return view(row);
        });
      } catch (e) {
        if (written) await o.storage.remove(p.tenantId, id).catch(() => {});   // transaksi gagal setelah berkas ditulis: bersihkan (sisa terakhir ditangani penyapu yatim)
        throw e;
      }
    },

    async list(tenantId: string, page: number, pageSize: number) {
      return db.tx({ tenantId }, async (c) => {
        const total = Number((await c.query('SELECT count(*)::int AS n FROM media_files WHERE tenant_id = $1', [tenantId])).rows[0].n);
        const rows = (await c.query(`SELECT ${COLS} FROM media_files WHERE tenant_id = $1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, [tenantId, pageSize, (page - 1) * pageSize])).rows;
        const usedBytes = Number((await c.query('SELECT COALESCE(sum(size_bytes), 0)::float8 AS n FROM media_files WHERE tenant_id = $1', [tenantId])).rows[0].n);
        const lim = (await c.query('SELECT max_storage_mb FROM tenant_settings WHERE tenant_id = $1', [tenantId])).rows[0];
        return { items: rows.map(view), total, usedBytes, limitBytes: lim ? lim.max_storage_mb * 1_048_576 : null };
      });
    },

    async get(tenantId: string, id: string) {
      if (!UUID_RE.test(id)) throw notFound();
      const r = await db.tx({ tenantId }, async (c) => (await c.query(`SELECT ${COLS} FROM media_files WHERE id = $1 AND tenant_id = $2`, [id, tenantId])).rows[0]);
      if (!r) throw notFound();
      return view(r);
    },

    /** Isi berkas untuk diunduh pemilik workspace. Memverifikasi sha256 (berkas rusak/diubah di disk tidak disajikan). */
    async content(tenantId: string, id: string) {
      if (!UUID_RE.test(id)) throw notFound();
      const r = await db.tx({ tenantId }, async (c) => (await c.query(`SELECT ${COLS}, sha256 FROM media_files WHERE id = $1 AND tenant_id = $2`, [id, tenantId])).rows[0]);
      if (!r) throw notFound();
      let data: Buffer;
      try { data = await o.storage.get(tenantId, id); } catch { throw new AppError('NOT_FOUND', 404, 'Isi media tidak ditemukan di penyimpanan'); }
      if (crypto.createHash('sha256').update(data).digest('hex') !== r.sha256) throw new AppError('INTERNAL_ERROR', 500, 'Isi media tidak cocok dengan catatan (rusak)');
      return { meta: view(r), data };
    },

    /** Hapus berkas. Ditolak 409 MEDIA_IN_USE bila masih dirujuk pesan yang belum selesai (PENDING/PROCESSING): pesan tidak boleh gagal karena berkasnya hilang. */
    async remove(p: Principal, id: string) {
      if (!UUID_RE.test(id)) throw notFound();
      await db.tx({ tenantId: p.tenantId }, async (c) => {
        await mediaLock(c, p.tenantId);
        const f = (await c.query('SELECT id FROM media_files WHERE id = $1 AND tenant_id = $2', [id, p.tenantId])).rows[0];
        if (!f) throw notFound();
        const ref = (await c.query(`SELECT 1 FROM message_queue WHERE tenant_id = $1 AND payload->>'media_id' = $2 AND status IN ('PENDING','PROCESSING') LIMIT 1`, [p.tenantId, id])).rows[0];
        if (ref) throw new AppError('MEDIA_IN_USE', 409, 'Media masih dipakai pesan yang belum terkirim; tunggu selesai atau batalkan pesannya');
        const tpl = (await c.query('SELECT 1 FROM blast_templates WHERE tenant_id = $1 AND media_id = $2 LIMIT 1', [p.tenantId, id])).rows[0];
        if (tpl) throw new AppError('MEDIA_IN_USE', 409, 'Media dipakai template blasting; hapus atau ganti templatenya lebih dulu');
        const camp = (await c.query(`SELECT 1 FROM blast_campaigns WHERE tenant_id = $1 AND media_id = $2 AND status IN ('DRAFT','SCHEDULED','RUNNING','PAUSED') LIMIT 1`, [p.tenantId, id])).rows[0];
        if (camp) throw new AppError('MEDIA_IN_USE', 409, 'Media dipakai kampanye blasting yang belum selesai; selesaikan, batalkan, atau hapus kampanyenya lebih dulu');
        await c.query('DELETE FROM media_files WHERE id = $1 AND tenant_id = $2', [id, p.tenantId]);
      });
      await o.storage.remove(p.tenantId, id).catch(() => {});   // sisa (bila gagal) dibersihkan penyapu yatim
      return { id };
    },
  };
}
export type MediaService = ReturnType<typeof createMediaService>;
