import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, ok } from '../../http/errors.js';
import { requireAccess, requireRole } from '../identity/guard.js';
import type { RouteContract } from '../../http/openapi/types.js';
import type { GroupService } from './groups.service.js';

const PageSchema = z.strictObject({ page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(100).default(20) });
const SessionParam = z.strictObject({ sessionId: z.string().max(64) });
const GroupParam = z.strictObject({ groupId: z.string().max(64) });
const PatchSchema = z.strictObject({ enabled: z.boolean() });

export interface GroupRoutesOpts {
  groups: GroupService;
  authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

export async function groupRoutes(app: FastifyInstance, { groups, authenticate }: GroupRoutesOpts) {
  const read = [authenticate, requireAccess('messages:read', ['OWNER', 'MEMBER', 'VIEWER'])];
  // Memilih grup yang disimpan menyangkut data orang di luar workspace: hanya OWNER lewat dashboard, bukan API key.
  const owner = [authenticate, requireRole('OWNER')];

  app.get('/sessions/:sessionId/groups', { preHandler: read }, async (req) => {
    const q = PageSchema.parse(req.query);
    const r = await groups.list(req.auth!.tenantId, SessionParam.parse(req.params).sessionId, { page: q.page, pageSize: q.page_size });
    return ok(r.rows, { page: q.page, page_size: q.page_size, total: r.total, ...r.sync });
  });
  app.post('/sessions/:sessionId/groups/sync', { preHandler: owner }, async (req, reply) =>
    reply.code(202).send(ok(await groups.requestSync(req.auth!.tenantId, SessionParam.parse(req.params).sessionId))));
  app.patch('/groups/:groupId', { preHandler: owner }, async (req) => {
    const a = req.auth!;
    if (a.type !== 'user') throw new AppError('FORBIDDEN', 403, 'Endpoint ini hanya untuk pengguna dashboard');
    return ok(await groups.setEnabled({ tenantId: a.tenantId, userId: a.userId, ip: req.ip, requestId: req.id }, GroupParam.parse(req.params).groupId, PatchSchema.parse(req.body).enabled));
  });
}

export const routeContracts: Record<string, RouteContract> = {
  'GET /sessions/:sessionId/groups': { params: SessionParam, query: PageSchema },
  'POST /sessions/:sessionId/groups/sync': { params: SessionParam },
  'PATCH /groups/:groupId': { params: GroupParam, body: PatchSchema },
};
