import { z } from 'zod';
import { SESSION_STATES } from '../../modules/sessions/lifecycle.js';
import { WEBHOOK_EVENTS } from '../../modules/webhooks/webhooks.service.js';

/**
 * Skema RESPONSE publik. Satu sumber untuk dua hal: (1) dokumen OpenAPI dan (2) validasi response asli di mode kontrak
 * (WAZAP_CONTRACT_CHECK=1, lihat conformance.ts). Objek memakai looseObject: penambahan field kompatibel tidak memecahkan kontrak,
 * tetapi field yang dihapus atau berubah tipe terdeteksi.
 */
export const registry = z.registry();
const named = <T extends z.ZodType>(id: string, s: T): T => { registry.add(s, { id }); return s; };

export const Uuid = z.uuid();
export const Dt = z.iso.datetime({ offset: true });
export const Role = z.enum(['OWNER', 'MEMBER', 'VIEWER']);
export const SessionState = z.enum(SESSION_STATES);
export const MessageStatus = z.enum(['PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'READ', 'UNKNOWN', 'RECONCILIATION_REQUIRED', 'FAILED', 'CANCELLED']);
export const MessageType = z.enum(['text', 'image', 'video', 'audio', 'document']);
const nl = <T extends z.ZodType>(s: T) => s.nullable();
const int = z.number().int();
const bool = z.boolean();
const str = z.string();

export const PageMeta = z.looseObject({ page: int, page_size: int, total: int, total_capped: bool.optional() });
const okEnv = <T extends z.ZodType>(data: T) => z.looseObject({ success: z.literal(true), data });
export const okOf = okEnv;
export const listOf = <T extends z.ZodType, M extends z.ZodType = typeof PageMeta>(item: T, meta?: M) =>
  z.looseObject({ success: z.literal(true), data: z.array(item), meta: (meta ?? PageMeta) as z.ZodType });

export const ErrorBody = named('Error', z.looseObject({
  success: z.literal(false),
  error: z.looseObject({ code: str, message: str, details: z.array(z.unknown()) }),
  request_id: str,
}));

// ---- entitas ----
export const User = named('User', z.looseObject({ id: Uuid, email: str }));
export const Tenant = named('Tenant', z.looseObject({ id: Uuid, name: str, slug: str }));
export const AuthSession = named('AuthSession', z.looseObject({
  access_token: str, token_type: z.literal('Bearer'), expires_in: int, user: User, tenant: Tenant, role: Role,
}));
export const AuthSessionWithCodes = named('AuthSessionWithCodes', AuthSession.extend({ recovery_codes: z.array(str) }));

export const Session = named('WhatsAppSession', z.looseObject({
  id: Uuid, session_name: str, phone_number: nl(str), status: SessionState, status_reason: nl(str),
  desired_state: z.enum(['CONNECTED', 'DISCONNECTED']), adapter: str, created_at: Dt, updated_at: Dt,
}));
export const SessionStatus = z.looseObject({ id: Uuid, status: SessionState, status_reason: nl(str), desired_state: z.enum(['CONNECTED', 'DISCONNECTED']), updated_at: Dt });
export const SessionEvent = z.looseObject({
  id: str, event_type: str, from_status: nl(str), to_status: nl(str), actor: str, payload: z.record(str, z.unknown()), created_at: Dt,
});
export const SessionQr = z.looseObject({ qr: str, qr_data_url: str, expires_at: Dt });

const Media = z.looseObject({ url: nl(str), media_id: nl(Uuid).optional(), filename: nl(str), mimetype: nl(str) });
export const Message = named('Message', z.looseObject({
  id: Uuid, session_id: Uuid, to: nl(str), group_id: nl(Uuid), group_name: nl(str), type: MessageType, message: nl(str), media: nl(Media), status: MessageStatus, priority: int,
  attempts: int, max_attempts: int, provider_message_id: nl(str), last_error_code: nl(str), scheduled_at: Dt, completed_at: nl(Dt),
  content_purged: bool, created_at: Dt, updated_at: Dt,
}));
export const MessageDetail = Message.extend({
  attempt_history: z.array(z.looseObject({ attempt_number: int, started_at: Dt, finished_at: nl(Dt), outcome: nl(str), provider_message_id: nl(str), error_code: nl(str) })),
});
export const MessageStatusView = z.looseObject({ id: Uuid, status: MessageStatus, attempts: int, last_error_code: nl(str), provider_message_id: nl(str), updated_at: Dt });
export const Job = z.looseObject({ job_id: Uuid, status: MessageStatus });
export const BulkResult = z.looseObject({ count: int, jobs: z.array(z.looseObject({ index: int, to: str, job_id: Uuid, status: MessageStatus })) });

export const Chat = named('Chat', z.looseObject({ id: Uuid, session_id: Uuid, type: z.enum(['private', 'group']), group_id: nl(Uuid), jid: str, phone: nl(str), name: nl(str), last_message_at: nl(Dt), created_at: Dt, group_reply_blocked: nl(z.enum(['DISABLED', 'LEFT', 'ADMIN_ONLY'])) }));
export const Group = named('Group', z.looseObject({ id: Uuid, session_id: Uuid, name: nl(str), participant_count: int, announce_only: bool, enabled: bool, left: bool, can_send: bool, updated_at: Dt }));
export const BlastTemplate = named('BlastTemplate', z.looseObject({ id: Uuid, name: str, message_type: z.enum(['TEXT', 'MEDIA']), body: nl(str), media_id: nl(Uuid), is_active: bool, created_at: Dt, updated_at: Dt }));
export const BlastSettings = named('BlastSettings', z.looseObject({
  session_ids: z.array(Uuid), template_ids: z.array(Uuid), sender_strategy: z.enum(['ROUND_ROBIN', 'RANDOM']), delay_min_sec: int, delay_max_sec: int,
  max_per_session_per_day: int, max_recipients_per_campaign: int, quiet_hours_enabled: bool, send_window_start: str, send_window_end: str, timezone: str,
  optout_keywords: z.array(str), optout_hint: nl(str), warmup_enabled: bool, warmup_start_per_day: int, warmup_step_per_day: int, updated_at: nl(Dt),
}));
export const BlastTemplatePreview = named('BlastTemplatePreview', z.looseObject({ samples: z.array(str) }));
export const BlastTestSend = named('BlastTestSend', z.looseObject({ job_id: Uuid, preview: str }));
export const BlastOptout = named('BlastOptout', z.looseObject({ id: Uuid, phone: str, source: z.enum(['KEYWORD', 'MANUAL']), keyword: nl(str), created_at: Dt }));
export const BlastCampaign = named('BlastCampaign', z.looseObject({
  id: Uuid, name: str, status: z.enum(['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED', 'FAILED']), session_ids: z.array(Uuid), template_ids: z.array(Uuid), own_content: z.boolean(), media_id: Uuid.nullable(), fallback_body: z.string().nullable(), template_weights: z.record(z.string(), int),
  sender_strategy: z.enum(['ROUND_ROBIN', 'RANDOM']), delay_min_sec: int, delay_max_sec: int, max_per_session_per_day: int, max_send_limit: int,
  quiet_hours_enabled: bool, send_window_start: str, send_window_end: str, timezone: str, total_recipients: int, queued_count: int, sent_count: int, failed_count: int, skipped_count: int,
  pause_reason: nl(str), scheduled_at: nl(Dt), optout_hint: nl(str), warmup_enabled: bool, warmup_start_per_day: int, warmup_step_per_day: int, in_send_window: bool, started_at: nl(Dt), completed_at: nl(Dt), created_at: Dt, updated_at: Dt,
}));
const StatRow = { sent: int, replied: int, opted_out: int, reply_rate: z.number() };
export const BlastCampaignStats = named('BlastCampaignStats', z.looseObject({
  sent: int, replied: int, reply_rate: z.number(), opted_out: int, window_hours: int,
  by_template: z.array(z.looseObject({ template_id: nl(Uuid), template_name: nl(str), ...StatRow })),
  by_session: z.array(z.looseObject({ session_id: nl(Uuid), session_name: nl(str), phone_number: nl(str), ...StatRow })),
}));
export const BlastCampaignCreated = BlastCampaign.extend({ import: z.looseObject({ accepted: int, duplicates: int, invalid: int, skipped_lid_only: int, over_limit: int, opted_out: int, groups_skipped: int }) });
export const BlastRecipient = z.looseObject({
  id: Uuid, phone: str, name: nl(str), status: z.enum(['PENDING', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED']), assigned_session_id: nl(Uuid), assigned_template_id: nl(Uuid), error_code: nl(str), processed_at: nl(Dt),
});
export const ChatMessage = z.looseObject({
  id: Uuid, direction: z.enum(['IN', 'OUT']), type: str, text: nl(str), text_purged: bool, status: str, provider_message_id: nl(str), job_id: nl(Uuid), occurred_at: Dt, sender_name: nl(str), sender_phone: nl(str),
});
export const Contact = z.looseObject({ phone: nl(str), lid: nl(str), name: nl(str), last_message_at: nl(Dt), chats: int, source: z.enum(['chat', 'group', 'both']) });

export const ApiKeyBase = z.looseObject({
  id: Uuid, name: str, key_prefix: str, scopes: z.array(str), expires_at: nl(Dt), created_at: Dt,
});
export const ApiKey = named('ApiKey', ApiKeyBase.extend({
  last_used_at: nl(Dt), revoked_at: nl(Dt), created_by: nl(z.looseObject({ user_id: Uuid, email: str })).optional(),
}));
export const ApiKeyCreated = named('ApiKeyCreated', ApiKeyBase.extend({ key: str }));

export const Webhook = named('Webhook', z.looseObject({
  id: Uuid, url: str, description: nl(str), events: z.array(z.enum(WEBHOOK_EVENTS)), secret_hint: str, active: bool, consecutive_failures: int,
  disabled_at: nl(Dt), disabled_reason: nl(str), created_at: Dt, updated_at: Dt,
}));
export const WebhookWithSecret = Webhook.extend({ secret: str });
export const WebhookDelivery = named('WebhookDelivery', z.looseObject({
  id: Uuid, endpoint_id: Uuid, event: str, event_id: Uuid, status: z.enum(['PENDING', 'DELIVERED', 'DEAD']), attempts: int, max_attempts: int,
  next_attempt_at: nl(Dt), delivered_at: nl(Dt), last_status_code: nl(int), last_error_code: nl(str), last_duration_ms: nl(int), created_at: Dt,
}));

export const WebhookDeliveryDetail = named('WebhookDeliveryDetail', WebhookDelivery.extend({
  attempt_history: z.array(z.looseObject({ attempt_number: int, started_at: Dt, duration_ms: nl(int), status_code: nl(int), error_code: nl(str), outcome: nl(str) })),
}));
export const Member = named('Member', z.looseObject({ user_id: Uuid, email: str, role: Role, status: z.enum(['ACTIVE', 'SUSPENDED']), joined_at: Dt, is_me: bool }));
export const Invitation = named('Invitation', z.looseObject({
  id: Uuid, email: str, role: Role, status: z.enum(['PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED']), expires_at: Dt, created_at: Dt, accepted_at: nl(Dt),
}));
export const InvitationIssued = Invitation.extend({ token: str, invite_url: nl(str) });
export const JoinRequest = named('JoinRequest', z.looseObject({
  id: Uuid, email: str, user_id: Uuid, status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED']), role: nl(Role), requested_at: Dt, expires_at: Dt, decided_at: nl(Dt), decided_by: nl(Uuid),
}));

const Limits = z.looseObject({ max_sessions: int, max_api_keys: int, max_members: int, messages_per_minute: int, max_storage_mb: int });
export const TenantSettings = z.looseObject({
  limits: Limits, ceilings: Limits, minimums: Limits, used: z.looseObject({ sessions: int, api_keys: int, members: int, storage_bytes: z.number(), storage_mb: int }), updated_at: Dt,
  /** Kuota diatur pemilik platform (ADR-054): OWNER hanya melihat. */
  editable: z.literal(false), managed_by: z.literal('platform'),
});
export const AuditLog = z.looseObject({
  id: str, action: str,
  actor: z.looseObject({ user_id: nl(Uuid), email: nl(str), role: nl(Role) }),
  target: z.looseObject({ type: str, id: nl(Uuid), email: nl(str) }),
  details: z.record(str, z.unknown()), ip: nl(str), request_id: nl(str), created_at: Dt,
});
export const UsageSummary = z.looseObject({
  period: z.looseObject({ from: Dt, to: Dt }),
  sessions: z.looseObject({ total: int, connected: int, by_status: z.record(str, int) }),
  messages: z.looseObject({ total: int, by_status: z.record(str, int), sent: int, delivered: int, read: int, failed: int, unknown: int, cancelled: int }),
  incoming: z.looseObject({ total: int }),
  queue: z.looseObject({ pending: int, processing: int }),
  quotas: z.looseObject({
    sessions: z.looseObject({ used: int, max: int }), api_keys: z.looseObject({ used: int, max: int }),
    members: z.looseObject({ used: int, max: int }), webhooks: z.looseObject({ used: int, max: int }), messages_per_minute: int,
  }),
});
export const UsagePoint = z.looseObject({ bucket: Dt, total: int, sent: int, delivered: int, read: int, failed: int, incoming: int });
export const UsageSession = z.looseObject({ session_id: Uuid, session_name: str, status: SessionState, outgoing: int, failed: int, incoming: int });

export const Me = z.looseObject({
  user: z.looseObject({ id: Uuid, email: str, created_at: Dt }),
  active_tenant_id: Uuid,
  memberships: z.array(z.looseObject({ tenant_id: Uuid, name: str, slug: str, role: Role, status: str })),
  recovery: z.looseObject({ codes_remaining: int, confirmed: bool }),
  role: Role,
});
export const JoinCode = z.looseObject({ enabled: bool, created_at: nl(Dt), created_by: nl(Uuid) });
export const JoinCodeIssued = z.looseObject({ enabled: bool, created_at: Dt, join_code: str, join_url: nl(str) }); // join_url null bila DASHBOARD_BASE_URL belum dikonfigurasi
export const DeletedWorkspace = z.looseObject({ tenant_id: Uuid, name: str, slug: str, deleted_at: Dt, restorable_until: Dt });
export const Health = z.looseObject({ status: str, version: str.optional(), checks: z.looseObject({ database: str, shutting_down: bool }).optional(), timestamp: Dt.optional() });

// ---- response kecil (bentuk dari sampel nyata) ----
export const ChangedEmail = z.looseObject({ user: User });
export const RecoveryCodes = z.looseObject({ recovery_codes: z.array(str) });
export const Confirmed = z.looseObject({ confirmed: bool });
export const ResetResult = z.looseObject({ remaining_recovery_codes: int });
export const KeyRevoked = z.looseObject({ id: Uuid, revoked_at: Dt });
export const Deleted = z.looseObject({ id: Uuid, deleted: bool });
export const MemberRemoved = z.looseObject({ user_id: Uuid, removed: bool });
export const Accepted = z.looseObject({ tenant: Tenant, role: Role });
export const JoinSubmitted = z.looseObject({ request_id: Uuid, status: z.literal('PENDING'), tenant_name: str, expires_at: Dt, existing_account: bool, recovery_codes: z.array(str).optional() });
export const Restored = z.looseObject({ restored: bool, tenant: Tenant, must_recreate: z.array(str) });
export const TenantDeleted = z.looseObject({ deleted: bool, sessions_scheduled: int, purge_after_days: int });
export const JoinCodeState = z.looseObject({ enabled: bool, created_at: nl(Dt).optional(), created_by: nl(Uuid).optional() });
export const UsageSeriesMeta = z.looseObject({ from: Dt, to: Dt, group_by: z.enum(['hour', 'day']), tz: str });
export const ExportPolicy = z.looseObject({
  enabled: bool, max_rows: int, max_span_days: int, per_hour: int, types: z.array(str),
  retention: z.looseObject({ content_days: int, row_days: int, audit_days: int }),
});


const RuleCode = z.string();
export const AlertChannel = named('AlertChannel', z.looseObject({
  id: Uuid, type: z.enum(['TELEGRAM', 'SLACK']), name: str, target_hint: str, active: bool, consecutive_failures: int,
  disabled_at: nl(Dt), disabled_reason: nl(str), created_at: Dt, updated_at: Dt,
}));
export const AlertRule = named('AlertRule', z.looseObject({
  code: RuleCode, enabled: bool, threshold: nl(int), cooldown_minutes: int, channel_ids: z.array(Uuid), updated_at: nl(Dt),
}));
export const AlertCatalog = z.looseObject({
  enabled: bool, max_channels: int, channel_types: z.array(str), cooldown: z.looseObject({ default: int, min: int, max: int }),
  rules: z.array(z.looseObject({ code: RuleCode, label: str, description: str, threshold: nl(z.looseObject({ default: int, min: int, max: int, unit: str })), repeats: bool })),
});
export const AlertTestResult = z.looseObject({ ok: bool, status_code: nl(int), error_code: nl(str), duration_ms: int });
export const AlertDelivery = named('AlertDelivery', z.looseObject({
  id: Uuid, channel_id: Uuid, channel_name: str, rule_code: str, status: z.enum(['PENDING', 'SENT', 'DEAD']), attempts: int,
  last_status_code: nl(int), last_error_code: nl(str), sent_at: nl(Dt), created_at: Dt,
}));

// ---------- Platform admin (ADR-054) ----------
export const PlatformMfaChallenge = z.looseObject({ mfa_token: z.string(), expires_in: z.number().int() });
export const PlatformSession = z.looseObject({
  access_token: z.string(), expires_in: z.number().int(),
  admin: z.looseObject({ user_id: z.string(), email: z.string() }),
  recovery_remaining: z.number().int(),
});
export const PlatformMe = z.looseObject({ user_id: z.string(), email: z.string() });
const PLimits = z.looseObject({ max_sessions: z.number().nullable(), max_api_keys: z.number().nullable(), max_members: z.number().nullable(), messages_per_minute: z.number().nullable(), max_storage_mb: z.number().nullable() });
const Used = z.looseObject({ sessions: z.number().int(), sessions_connected: z.number().int(), api_keys: z.number().int(), members: z.number().int(), storage_bytes: z.number(), storage_mb: z.number().int() });
export const PlatformWorkspace = z.looseObject({
  id: z.string(), name: z.string(), slug: z.string(), status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED', 'REJECTED']), created_at: z.string(), suspended_at: z.string().nullable(), decided_at: z.string().nullable().optional(),
  limits: PLimits, used: Used, owners: z.array(z.string()),
});
export const PlatformWorkspaceDetail = PlatformWorkspace.extend({
  members_by_role: z.record(z.string(), z.number().int()), pending_invitations: z.number().int(),
  owner_accounts: z.array(z.looseObject({ user_id: z.string(), email: z.string().nullable(), status: z.string(), account_status: z.enum(['ACTIVE', 'DISABLED']), other_workspaces: z.number().int(), platform_admin: z.boolean() })),
  quota_used: z.looseObject({ sessions: z.number().int(), api_keys: z.number().int(), members: z.number().int(), storage_bytes: z.number().optional(), storage_mb: z.number().int().optional() }),
  minimums: PLimits, ceilings: PLimits,
  history: z.array(z.looseObject({ id: z.union([z.number(), z.string()]), admin_email: z.string(), action: z.string(), details: z.record(z.string(), z.unknown()), reason: z.string().nullable(), created_at: z.string() })),
});
export const PlatformDefaults = z.looseObject({ limits: Limits, minimums: PLimits, ceilings: PLimits, updated_at: z.string() });
export const PlatformAuditRow = z.looseObject({
  id: z.union([z.number(), z.string()]), admin_email: z.string(), action: z.string(), tenant_id: z.string().nullable(), details: z.record(z.string(), z.unknown()),
  reason: z.string().nullable(), ip: z.string().nullable(), request_id: z.string().nullable(), created_at: z.string(),
});
export const PlatformBackupStatus = z.looseObject({
  configured: z.boolean(), available: z.boolean(), age_hours: z.number().nullable(), stale: z.boolean().nullable(), max_age_hours: z.number(), reason: z.string().nullable(),
  status: z.looseObject({
    updated_at: z.string(), last_success_at: z.string().nullable(), last_failure_at: z.string().nullable().optional(), last_failure_reason: z.string().nullable().optional(),
    last_file: z.string().nullable().optional(), last_size_bytes: z.number().nullable().optional(), location: z.enum(['offsite', 'separate_disk', 'same_disk']), offsite_ok_at: z.string().nullable().optional(),
  }).nullable(),
});
export const MediaFile = named('MediaFile', z.looseObject({ id: Uuid, kind: z.enum(['image', 'video', 'audio', 'document']), mimetype: str, filename: str, size_bytes: int, created_at: Dt }));
export const MediaDeleted = z.looseObject({ id: Uuid });
export const MediaListMeta = z.looseObject({ page: int, page_size: int, total: int, used_bytes: z.number(), limit_bytes: z.number().nullable(), max_upload_bytes: int });
export const PlatformOwnerStatus = z.looseObject({ user_id: z.string(), account_status: z.enum(['ACTIVE', 'DISABLED']) });
export const PlatformRecoveryCodes = z.looseObject({ user_id: z.string(), email: z.string(), recovery_codes: z.array(z.string()) });
export const PlatformDecision = z.looseObject({ id: z.string(), status: z.enum(['ACTIVE', 'REJECTED']), decided_at: z.string() });
export const RegistrationPending = named('RegistrationPending', z.looseObject({ status: z.literal('PENDING_APPROVAL'), user: z.looseObject({ id: Uuid, email: str }), tenant: z.looseObject({ id: Uuid, name: str, slug: str }), recovery_codes: z.array(str) }));
export const PlatformSuspension = z.looseObject({ id: z.string(), status: z.enum(['ACTIVE', 'SUSPENDED']), suspended_at: z.string().nullable(), sessions_affected: z.number().int() });
