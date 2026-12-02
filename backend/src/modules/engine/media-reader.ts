import type { GatewayDb } from '../../database/gateway.js';
import crypto from 'node:crypto';
import { MediaError, type FetchedMedia } from '../media/fetch.js';
import type { MediaStorage } from '../media/storage.js';

/**
 * Pembaca berkas pustaka media untuk engine saat mengirim (ADR-059). Metadata dibaca dengan konteks tenant pemilik sesi (RLS), isi dari penyimpanan, dan sha256 diverifikasi
 * sehingga berkas yang diubah/rusak di disk tidak pernah terkirim. Galat dimodelkan seperti pengambilan URL: terjadi SEBELUM pengiriman; permanen = pesan langsung FAILED,
 * sementara (kegagalan baca I/O) = dicoba lagi.
 */
export type StoredMediaReader = (tenantId: string, mediaId: string) => Promise<FetchedMedia>;

export function createStoredMediaReader(db: GatewayDb, storage: MediaStorage): StoredMediaReader {
  return async (tenantId, mediaId) => {
    const row = await db.tx({ tenantId }, async (c) => (await c.query('SELECT mimetype, sha256 FROM media_files WHERE id = $1 AND tenant_id = $2', [mediaId, tenantId])).rows[0]) as { mimetype: string; sha256: string } | undefined;
    if (!row) throw new MediaError('MEDIA_NOT_FOUND', false);
    let data: Buffer;
    try { data = await storage.get(tenantId, mediaId); }
    catch (e) { throw (e as NodeJS.ErrnoException)?.code === 'ENOENT' ? new MediaError('MEDIA_FILE_MISSING', false) : new MediaError('MEDIA_READ_FAILED', true); }
    if (crypto.createHash('sha256').update(data).digest('hex') !== row.sha256) throw new MediaError('MEDIA_CORRUPT', false);
    return { data, mimetype: row.mimetype };
  };
}
