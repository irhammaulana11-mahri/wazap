import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

// Dokumentasi pemakaian WAZAP untuk developer: HTML statis tanpa skrip dan tanpa sumber luar (ADR-063).
// Berkas berada di backend/public/docs.html (jalur sama dari src/ maupun dist/). Dibaca sekali saat start.
const FILE = new URL('../../../public/docs.html', import.meta.url);
const CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function docsRoutes(app: FastifyInstance): Promise<void> {
  const html = readFileSync(FILE, 'utf8');
  const serve = async (_req: unknown, reply: import('fastify').FastifyReply) =>
    reply.header('Content-Type', 'text/html; charset=utf-8').header('Content-Security-Policy', CSP).header('Cache-Control', 'public, max-age=300').send(html);
  app.get('/docs', serve);
  app.get('/docs/', serve);
}
