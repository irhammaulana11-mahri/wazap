import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ok } from '../../http/errors.js';
import { requireAccess } from '../identity/guard.js';
import type { RouteContract } from '../../http/openapi/types.js';
import type { BlastService } from './blast.service.js';
import { actorOf } from './blast.common.js';

const PageSchema = z.strictObject({ page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(100).default(20) });
const IdParam = z.strictObject({ id: z.string().max(64) });
const Name = z.string().trim().min(1).max(120);
const Body = z.string().max(4096);
const Hm = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'format HH:MM');

const Cfg = {
  template_weights: z.record(z.uuid(), z.number().int().min(0).max(100)).optional(),
  session_ids: z.array(z.uuid()).max(50).optional(), template_ids: z.array(z.uuid()).max(50).optional(), sender_strategy: z.enum(['ROUND_ROBIN', 'RANDOM']).optional(),
  delay_min_sec: z.number().int().min(10).max(3600).optional(), delay_max_sec: z.number().int().min(10).max(3600).optional(),
  max_per_session_per_day: z.number().int().min(1).max(1000).optional(), max_send_limit: z.number().int().min(1).max(2000).optional(),
  quiet_hours_enabled: z.boolean().optional(), send_window_start: Hm.optional(), send_window_end: Hm.optional(), timezone: z.string().trim().min(1).max(64).optional(),
  optout_hint: z.string().trim().max(200).nullable().optional(),
  warmup_enabled: z.boolean().optional(), warmup_start_per_day: z.number().int().min(1).max(1000).optional(), warmup_step_per_day: z.number().int().min(1).max(500).optional(),
};
const CampaignCreate = z.strictObject({
  name: Name,
  recipients: z.strictObject({
    all_contacts: z.boolean().optional(), contacts: z.array(z.string().max(32)).max(5000).optional(), manual: z.string().max(200_000).optional(), csv: z.string().max(800_000).optional(),
    filter: z.strictObject({ source: z.enum(['chat', 'group']).optional(), active_within_days: z.number().int().min(1).max(365).optional() }).optional(),
    group_ids: z.array(z.uuid()).max(50).optional(),
  }).refine((v) => !v.filter || v.all_contacts === true, { message: 'filter hanya berlaku bersama all_contacts', path: ['filter'] }),
  content: z.strictObject({ media_id: z.uuid().nullish(), body: z.string().max(4096).nullish() }).optional(),
  ...Cfg,
});
const CampaignPatchSchema = z.strictObject({ name: Name.optional(), ...Cfg })
  .refine((v) => Object.keys(v).length > 0, 'Minimal satu field harus diisi');
const ExportQuery = z.strictObject({ status: z.enum(['PENDING', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED']).optional() });
const RetryBody = z.strictObject({ include_uncertain: z.boolean().optional() });
const ScheduleBody = z.strictObject({ scheduled_at: z.iso.datetime({ offset: true }) });
const TestSendBody = z.strictObject({ to: z.string().trim().min(1).max(32), session_id: z.uuid(), name: z.string().trim().max(120).nullish() });
const PreviewBody = z.strictObject({ body: z.string().min(1).max(4096), name: z.string().trim().max(120).nullish(), phone: z.string().trim().max(32).nullish() });
const DuplicateBody = z.strictObject({ name: Name.optional() });
const DetailQuery = PageSchema.extend({ status: z.enum(['PENDING', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED']).optional() });
const TemplateCreate = z.strictObject({ name: Name, message_type: z.enum(['TEXT', 'MEDIA']), body: Body.nullish(), media_id: z.string().max(64).nullish(), is_active: z.boolean().optional() });
const TemplatePatch = z.strictObject({ name: Name.optional(), body: Body.nullable().optional(), media_id: z.string().max(64).nullable().optional(), is_active: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, 'Minimal satu field harus diisi');
export const SettingsBody = z.strictObject({
  session_ids: z.array(z.uuid()).max(50), template_ids: z.array(z.uuid()).max(50), sender_strategy: z.enum(['ROUND_ROBIN', 'RANDOM']),
  delay_min_sec: z.number().int().min(10).max(3600), delay_max_sec: z.number().int().min(10).max(3600),
  max_per_session_per_day: z.number().int().min(1).max(1000), max_recipients_per_campaign: z.number().int().min(1).max(2000),
  quiet_hours_enabled: z.boolean(), send_window_start: Hm, send_window_end: Hm, timezone: z.string().trim().min(1).max(64),
  optout_keywords: z.array(z.string().trim().min(1).max(32)).min(1).max(10).optional(), optout_hint: z.string().trim().max(200).nullable().optional(),
  warmup_enabled: z.boolean().optional(), warmup_start_per_day: z.number().int().min(1).max(1000).optional(), warmup_step_per_day: z.number().int().min(1).max(500).optional(),
});
const OptoutAdd = z.strictObject({ phone: z.string().trim().min(1).max(32) });

export interface BlastRoutesOpts {
  blast: BlastService;
  authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

export async function blastRoutes(app: FastifyInstance, { blast, authenticate }: BlastRoutesOpts) {
  const read = [authenticate, requireAccess('messages:read', ['OWNER', 'MEMBER', 'VIEWER'])];
  const write = [authenticate, requireAccess('messages:send', ['OWNER', 'MEMBER'])];

  app.get('/blast/templates', { preHandler: read }, async (req) => {
    const q = PageSchema.parse(req.query);
    const r = await blast.templates.list(req.auth!.tenantId, { page: q.page, pageSize: q.page_size });
    return ok(r.rows, { page: q.page, page_size: q.page_size, total: r.total });
  });
  app.post('/blast/templates/preview', { preHandler: read }, async (req) => ok(blast.templates.preview(PreviewBody.parse(req.body), (n) => crypto.randomInt(n))));
  app.post('/blast/templates', { preHandler: write }, async (req, reply) =>
    reply.code(201).send(ok(await blast.templates.create(actorOf(req.auth!, req), TemplateCreate.parse(req.body)))));
  app.patch('/blast/templates/:id', { preHandler: write }, async (req) =>
    ok(await blast.templates.update(actorOf(req.auth!, req), IdParam.parse(req.params).id, TemplatePatch.parse(req.body))));
  app.post('/blast/templates/:id/test-send', { preHandler: write }, async (req, reply) => {
    const b = TestSendBody.parse(req.body);
    return reply.code(202).send(ok(await blast.testSend.send(actorOf(req.auth!, req), IdParam.parse(req.params).id, { to: b.to, sessionId: b.session_id, name: b.name })));
  });
  app.delete('/blast/templates/:id', { preHandler: write }, async (req) =>
    ok(await blast.templates.remove(actorOf(req.auth!, req), IdParam.parse(req.params).id)));

  app.get('/blast/campaigns', { preHandler: read }, async (req) => {
    const q = PageSchema.parse(req.query);
    const r = await blast.campaigns.list(req.auth!.tenantId, { page: q.page, pageSize: q.page_size });
    return ok(r.rows, { page: q.page, page_size: q.page_size, total: r.total });
  });
  app.post('/blast/campaigns', { preHandler: write }, async (req, reply) =>
    reply.code(201).send(ok(await blast.campaigns.create(actorOf(req.auth!, req), CampaignCreate.parse(req.body)))));
  app.get('/blast/campaigns/:id', { preHandler: read }, async (req) => {
    const q = DetailQuery.parse(req.query);
    const r = await blast.campaigns.detail(req.auth!.tenantId, IdParam.parse(req.params).id, { page: q.page, pageSize: q.page_size, status: q.status });
    return ok(r.rows, { page: q.page, page_size: q.page_size, total: r.total, campaign: r.campaign });
  });
  app.get('/blast/campaigns/:id/export', { preHandler: read }, async (req, reply) => {
    const q = ExportQuery.parse(req.query);
    const r = await blast.campaigns.exportCsv(req.auth!.tenantId, IdParam.parse(req.params).id, q.status);
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${r.filename}"`).header('X-Export-Rows', String(r.rows)).send(r.csv);
  });
  app.get('/blast/campaigns/:id/stats', { preHandler: read }, async (req) =>
    ok(await blast.campaigns.stats(req.auth!.tenantId, IdParam.parse(req.params).id)));
  app.patch('/blast/campaigns/:id', { preHandler: write }, async (req) =>
    ok(await blast.campaigns.update(actorOf(req.auth!, req), IdParam.parse(req.params).id, CampaignPatchSchema.parse(req.body))));
  app.delete('/blast/campaigns/:id', { preHandler: write }, async (req) =>
    ok(await blast.campaigns.remove(actorOf(req.auth!, req), IdParam.parse(req.params).id)));
  app.post('/blast/campaigns/:id/retry-failed', { preHandler: write }, async (req) => {
    const b = RetryBody.parse(req.body ?? {});
    return ok(await blast.campaigns.retryFailed(actorOf(req.auth!, req), IdParam.parse(req.params).id, { includeUncertain: b.include_uncertain }));
  });
  app.post('/blast/campaigns/:id/duplicate', { preHandler: write }, async (req, reply) => {
    const b = DuplicateBody.parse(req.body ?? {});
    return reply.code(201).send(ok(await blast.campaigns.duplicate(actorOf(req.auth!, req), IdParam.parse(req.params).id, { name: b.name })));
  });
  app.post('/blast/campaigns/:id/schedule', { preHandler: write }, async (req) =>
    ok(await blast.campaigns.schedule(actorOf(req.auth!, req), IdParam.parse(req.params).id, new Date(ScheduleBody.parse(req.body).scheduled_at))));
  app.post('/blast/campaigns/:id/unschedule', { preHandler: write }, async (req) => ok(await blast.campaigns.unschedule(actorOf(req.auth!, req), IdParam.parse(req.params).id)));
  app.post('/blast/campaigns/:id/start', { preHandler: write }, async (req) => ok(await blast.campaigns.start(actorOf(req.auth!, req), IdParam.parse(req.params).id)));
  app.post('/blast/campaigns/:id/pause', { preHandler: write }, async (req) => ok(await blast.campaigns.pause(actorOf(req.auth!, req), IdParam.parse(req.params).id)));
  app.post('/blast/campaigns/:id/cancel', { preHandler: write }, async (req) => ok(await blast.campaigns.cancel(actorOf(req.auth!, req), IdParam.parse(req.params).id)));

  app.get('/blast/optouts', { preHandler: read }, async (req) => {
    const q = PageSchema.parse(req.query);
    const r = await blast.optouts.list(req.auth!.tenantId, { page: q.page, pageSize: q.page_size });
    return ok(r.rows, { page: q.page, page_size: q.page_size, total: r.total });
  });
  app.post('/blast/optouts', { preHandler: write }, async (req, reply) => {
    const r = await blast.optouts.add(actorOf(req.auth!, req), OptoutAdd.parse(req.body).phone);
    return reply.code(r.created ? 201 : 200).send(ok(r.optout));
  });
  app.delete('/blast/optouts/:id', { preHandler: write }, async (req) => ok(await blast.optouts.remove(actorOf(req.auth!, req), IdParam.parse(req.params).id)));

  app.get('/blast/settings', { preHandler: read }, async (req) => ok(await blast.settings.get(req.auth!.tenantId)));
  app.put('/blast/settings', { preHandler: write }, async (req) => ok(await blast.settings.put(actorOf(req.auth!, req), SettingsBody.parse(req.body))));
}

export const routeContracts: Record<string, RouteContract> = {
  'GET /blast/templates': { query: PageSchema },
  'POST /blast/templates': { body: TemplateCreate },
  'POST /blast/templates/preview': { body: PreviewBody },
  'PATCH /blast/templates/:id': { params: IdParam, body: TemplatePatch },
  'POST /blast/templates/:id/test-send': { params: IdParam, body: TestSendBody },
  'DELETE /blast/templates/:id': { params: IdParam },
  'PUT /blast/settings': { body: SettingsBody },
  'GET /blast/optouts': { query: PageSchema },
  'POST /blast/optouts': { body: OptoutAdd },
  'DELETE /blast/optouts/:id': { params: IdParam },
  'GET /blast/campaigns': { query: PageSchema },
  'POST /blast/campaigns': { body: CampaignCreate },
  'GET /blast/campaigns/:id': { params: IdParam, query: DetailQuery },
  'GET /blast/campaigns/:id/export': { params: IdParam, query: ExportQuery },
  'GET /blast/campaigns/:id/stats': { params: IdParam },
  'PATCH /blast/campaigns/:id': { params: IdParam, body: CampaignPatchSchema },
  'DELETE /blast/campaigns/:id': { params: IdParam },
  'POST /blast/campaigns/:id/retry-failed': { params: IdParam, body: RetryBody },
  'POST /blast/campaigns/:id/duplicate': { params: IdParam, body: DuplicateBody },
  'POST /blast/campaigns/:id/schedule': { params: IdParam, body: ScheduleBody },
  'POST /blast/campaigns/:id/unschedule': { params: IdParam },
  'POST /blast/campaigns/:id/start': { params: IdParam },
  'POST /blast/campaigns/:id/pause': { params: IdParam },
  'POST /blast/campaigns/:id/cancel': { params: IdParam },
};
