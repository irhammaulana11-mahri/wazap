import type pg from 'pg';
import type { Principal } from '../identity/principal.js';
import { recordAudit, type AuditEntry } from '../audit/audit.js';
import { readMembership } from '../team/team-lock.js';
import { AppError } from '../../http/errors.js';

/** Prioritas antrean pesan blasting: di bawah bawaan (5) agar pesan transaksional tidak tertahan di belakang blasting. */
export const BLAST_PRIORITY = 2;
/** Balasan yang dihitung: pesan masuk chat 1:1 dari nomor penerima dalam jendela ini setelah kiriman (ADR-070 Task 8). */
export const REPLY_WINDOW_HOURS = 72;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const notFound = (what: string) => new AppError('NOT_FOUND', 404, `${what} tidak ditemukan`);

/** Pelaku perubahan: pengguna dashboard, atau API key (tanpa userId). */
export interface BlastActor { tenantId: string; userId?: string; ip?: string; requestId?: string }
export const actorOf = (p: Principal, req: { ip?: string; id?: string }): BlastActor =>
  ({ tenantId: p.tenantId, userId: p.type === 'user' ? p.userId : undefined, ip: req.ip, requestId: req.id });
export const ctxOf = (a: BlastActor) => (a.userId ? { tenantId: a.tenantId, userId: a.userId } : { tenantId: a.tenantId });

/** Catat audit di dalam transaksi perubahan. */
export async function auditBlast(c: pg.PoolClient, a: BlastActor, action: AuditEntry['action'], targetType: AuditEntry['targetType'], targetId: string, details: Record<string, unknown> = {}): Promise<void> {
  const m = a.userId ? await readMembership(c, a.tenantId, a.userId) : null;
  await recordAudit(c, { tenantId: a.tenantId, actor: { userId: a.userId ?? null, email: m?.email ?? null, role: m?.role }, action, targetType, targetId, details, ip: a.ip, requestId: a.requestId });
}

/** Nama zona waktu IANA yang dikenali runtime. */
export function validTimezone(tz: string): boolean {
  if (/^(utc|gmt)?\s*[+-]\d/i.test(tz)) return false; // offset (+07:00) dibaca terbalik oleh PostgreSQL; hanya nama IANA
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
