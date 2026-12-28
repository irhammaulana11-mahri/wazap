import type pg from 'pg';
import type { Role } from '../identity/principal.js';

export type AuditAction =
  | 'member.role_changed' | 'member.status_changed' | 'member.removed' | 'member.left'
  | 'invitation.created' | 'invitation.revoked' | 'invitation.reissued' | 'invitation.accepted'
  | 'join_code.rotated' | 'join_code.disabled' | 'join_request.approved' | 'join_request.rejected' | 'join_request.created'
  | 'account.password_changed' | 'account.password_reset' | 'account.email_changed' | 'account.recovery_code_created' | 'account.sessions_revoked'
  | 'account.disabled' | 'account.enabled' | 'account.recovery_issued'
  | 'api_key.created' | 'api_key.revoked' | 'api_key.updated' | 'session.renamed' | 'tenant.renamed' | 'tenant.deleted' | 'tenant.restored'
  | 'settings.updated' | 'data.exported' | 'tenant.quota_changed' | 'tenant.suspended' | 'tenant.reactivated' | 'tenant.approved'
  | 'group.enabled' | 'group.disabled'
  | 'blast.settings_updated' | 'blast.template_created' | 'blast.template_updated' | 'blast.template_deleted'
  | 'blast.campaign_created' | 'blast.campaign_updated' | 'blast.campaign_started' | 'blast.campaign_paused' | 'blast.campaign_cancelled' | 'blast.campaign_deleted' | 'blast.campaign_retried' | 'blast.campaign_duplicated'
  | 'blast.test_sent' | 'blast.campaign_scheduled' | 'blast.campaign_unscheduled' | 'blast.optout_added' | 'blast.optout_removed'
  | 'alert_channel.created' | 'alert_channel.updated' | 'alert_channel.deleted' | 'alert_channel.disabled' | 'alert_rule.updated';

export interface AuditEntry {
  tenantId: string;
  actor: { userId: string | null; email?: string | null; role?: Role | null };
  action: AuditAction;
  targetType: 'member' | 'invitation' | 'settings' | 'join_request' | 'join_code' | 'account' | 'api_key' | 'session' | 'tenant' | 'export' | 'alert_channel' | 'alert_rule' | 'group' | 'blast_template' | 'blast_settings' | 'blast_campaign' | 'blast_optout';
  targetId?: string | null;
  targetEmail?: string | null;
  /** Detail perubahan (mis. peran sebelum/sesudah). JANGAN memasukkan token/rahasia. */
  details?: Record<string, unknown>;
  ip?: string;
  requestId?: string;
}

/** Asal permintaan untuk jejak audit (diisi route, bukan dari klien). */
export interface RequestMeta { ip?: string; requestId?: string }

/**
 * Catat audit DI DALAM transaksi perubahan: perubahan dan jejaknya atomik (rollback membatalkan keduanya).
 * Kunci yang tampak sebagai rahasia dibuang sebagai pertahanan berlapis.
 */
/**
 * Kunci yang tampak rahasia dibuang. Pencocokan memakai BATAS KATA (pemisah `_`/`-`), bukan substring: `max_api_keys` (kuota) harus tetap tercatat,
 * sedangkan `api_key`, `x-api-key`, `token_hash`, `invitation_token`, `webhook_secret`, `password_hash`, `authorization`, `cookie` dibuang.
 */
const SECRET_KEY = /(^|[_-])(token|secret|password|passwd|hash|authorization|cookie)s?($|[_-])|(^|[_-])api[_-]?key($|[_-])|^key$/i;
export const isSecretKey = (k: string) => SECRET_KEY.test(k);
const clean = (v: unknown, depth = 0): unknown => {
  if (Array.isArray(v)) return depth > 3 ? [] : v.slice(0, 50).map((x) => clean(x, depth + 1));
  if (v && typeof v === 'object') {
    if (depth > 3) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !isSecretKey(k)).map(([k, x]) => [k, clean(x, depth + 1)]));
  }
  return typeof v === 'string' ? v.slice(0, 300) : v;
};

export async function recordAudit(c: pg.PoolClient, e: AuditEntry): Promise<void> {
  await c.query(
    `INSERT INTO audit_logs (tenant_id, actor_user_id, actor_email, actor_role, action, target_type, target_id, target_email, details, ip, request_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)`,
    [e.tenantId, e.actor.userId, e.actor.email ?? null, e.actor.role ?? null, e.action, e.targetType, e.targetId ?? null, e.targetEmail ?? null,
     JSON.stringify(clean(e.details ?? {})), e.ip?.slice(0, 45) ?? null, e.requestId?.slice(0, 64) ?? null]
  );
}
