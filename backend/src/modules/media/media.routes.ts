import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ok } from '../../http/errors.js';
import { AppError } from '../../http/errors.js';
import { requireAccess } from '../identity/guard.js';
import type { RouteContract } from '../../http/openapi/types.js';
import type { MediaService } from './media.service.js';

const PageSchema = z.strictObject({ page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(100).default(20) });
const UploadQuery = z.strictObject({ filename: z.string().trim().min(1).max(200) });
const IdParam = z.strictObject({ id: z.string().max(64) });

export interface MediaRoutesOpts {
  media: MediaService;
  authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

/** Content-Disposition aman: nama ASCII polos + filename* (RFC 5987) untuk nama non-ASCII; tanpa tanda kutip/CRLF dari pengguna. */
export const contentDisposition = (name: string) => {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\;]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;
};

export async function mediaRoutes(app: FastifyInstance, opts: MediaRoutesOpts) {
  const { media, authenticate } = opts;
  const limit = media.maxBytes() + 1024;
  // Badan unggahan = BERKAS MENTAH (bukan JSON/multipart): jenis konten apa pun diterima sebagai Buffer; jenis sebenarnya ditentukan dari isi (sniff), bukan dari header.
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: limit }, (_req, body, done) => done(null, body));
  const read = [authenticate, requireAccess('messages:read', ['OWNER', 'MEMBER', 'VIEWER'])];
  const write = [authenticate, requireAccess('messages:send', ['OWNER', 'MEMBER'])];

  app.post('/media', { preHandler: write, bodyLimit: limit }, async (req, reply) => {
    const q = UploadQuery.parse(req.query);
    if (!Buffer.isBuffer(req.body)) throw new AppError('VALIDATION_ERROR', 400, 'Badan permintaan harus berupa berkas mentah');
    const r = await media.upload(req.auth!, { filename: q.filename, data: req.body });
    return reply.code(201).send(ok(r));
  });

  app.get('/media', { preHandler: read }, async (req) => {
    const { page, page_size } = PageSchema.parse(req.query);
    const r = await media.list(req.auth!.tenantId, page, page_size);
    return ok(r.items, { page, page_size, total: r.total, used_bytes: r.usedBytes, limit_bytes: r.limitBytes, max_upload_bytes: media.maxBytes() });
  });

  app.get('/media/:id', { preHandler: read }, async (req) => ok(await media.get(req.auth!.tenantId, IdParam.parse(req.params).id)));

  app.get('/media/:id/content', { preHandler: read }, async (req, reply) => {
    const { meta, data } = await media.content(req.auth!.tenantId, IdParam.parse(req.params).id);
    return reply.header('Content-Type', meta.mimetype).header('Content-Disposition', contentDisposition(meta.filename)).header('X-Content-Type-Options', 'nosniff')
      .header('Content-Length', String(data.length)).send(data);
  });

  app.delete('/media/:id', { preHandler: write }, async (req) => ok(await media.remove(req.auth!, IdParam.parse(req.params).id)));
}

export const routeContracts: Record<string, RouteContract> = {
  'POST /media': { query: UploadQuery },
  'GET /media': { query: PageSchema },
  'GET /media/:id': { params: IdParam },
  'GET /media/:id/content': { params: IdParam },
  'DELETE /media/:id': { params: IdParam },
};
