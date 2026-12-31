// API Contract Types matching docs/02_BACKEND/API_CONTRACT.md and docs/04_INTEGRATION/FRONTEND_HANDOFF.md

export type Role = 'OWNER' | 'MEMBER' | 'VIEWER';

export interface ApiResponseMeta {
  page?: number;
  page_size?: number;
  total?: number;
  total_capped?: boolean;
}

export type UserRole = Role;
export type Session = WhatsAppSession;
export type TeamMember = TeamMemberItem;
export type TeamInvitation = TeamInvitationItem;
export type QrResponse = SessionQrResponse;
export type MessagePriority = 'HIGH' | 'NORMAL' | 'LOW';

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: ApiResponseMeta;
}

export interface ApiFieldError {
  path: string;
  message: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: ApiFieldError[];
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorPayload;
  request_id?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  created_at?: string;
}

export interface AuthTenant {
  id: string;
  name: string;
  slug: string;
}

export interface TenantMembership {
  tenant_id: string;
  name: string;
  slug: string;
  role: Role;
  status: 'ACTIVE' | 'SUSPENDED';
}

export interface AuthLoginResponseData {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
  tenant: AuthTenant;
  role: Role;
  recovery_code?: string;
  recovery_codes?: string[];
}

export interface AuthJoinRequestResponseData {
  request_id: string;
  status: 'PENDING';
  tenant_name: string;
  expires_at: string;
  existing_account: boolean;
  recovery_code?: string;
  recovery_codes?: string[];
}

export interface ResetPasswordResponseData {
  remaining_recovery_codes: number;
}

export interface RecoveryCodeResponseData {
  recovery_codes: string[];
}

export type RegisterResult =
  | {
      kind: 'session';
      data: AuthLoginResponseData;
    }
  | {
      kind: 'pending';
      data: {
        status: 'PENDING_APPROVAL';
        user: { id: string; email: string };
        tenant: { id: string; name: string; slug: string };
        recovery_codes: string[];
      };
    };

export interface TeamJoinCodeResponseData {
  enabled: boolean;
  created_at: string | null;
  created_by: { user_id: string; email: string } | null;
  join_code?: string;
  join_url?: string | null;
}

export interface TeamJoinRequestItem {
  id: string;
  email: string;
  user_id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  role: Role | null;
  requested_at: string;
  expires_at: string;
  decided_at: string | null;
  decided_by: { user_id: string; email: string } | null;
}

export interface TenantRenameResponseData {
  id: string;
  name: string;
  slug: string;
  updated_at: string;
}

export interface TenantDeleteResponseData {
  tenant_id: string;
  name: string;
  purged_after_days: number;
}

export interface DeletedWorkspaceItem {
  tenant_id: string;
  name: string;
  slug: string;
  deleted_at: string;
  restorable_until: string;
}

export interface RestoreWorkspaceResponseData {
  restored: true;
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  must_recreate: string[];
}

export interface RecoveryStatus {
  codes_remaining: number;
  confirmed: boolean;
}

export interface AuthMeResponseData {
  user: AuthUser;
  active_tenant_id: string;
  role: Role;
  memberships: TenantMembership[];
  recovery?: RecoveryStatus;
}

// 13 Session Statuses per backend contract
export type SessionStatus =
  | 'CREATED'
  | 'PENDING_ASSIGNMENT'
  | 'INITIALIZING'
  | 'QR_REQUIRED'
  | 'CONNECTING'
  | 'RECONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTING'
  | 'DISCONNECTED'
  | 'LOGGED_OUT'
  | 'ERROR'
  | 'DELETING'
  | 'DELETED';

export interface WhatsAppSession {
  id: string;
  session_name: string;
  phone_number: string | null;
  status: SessionStatus;
  status_reason?: string | null;
  desired_state?: string;
  adapter?: string;
  created_at: string;
  updated_at: string;
}

export interface SessionStatusResponse {
  id: string;
  status: SessionStatus;
  status_reason?: string | null;
  desired_state?: string;
  updated_at: string;
}

export interface SessionQrResponse {
  qr: string;
  qr_data_url: string;
  expires_at: string;
}

// Message statuses per backend contract
export type MessageStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'UNKNOWN'
  | 'RECONCILIATION_REQUIRED'
  | 'CANCELLED';

export interface MessageMedia {
  url: string | null;
  media_id: string | null;
  filename: string | null;
  mimetype: string | null;
}

export interface MediaItem {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'document' | string;
  mimetype: string;
  filename: string;
  size_bytes: number;
  created_at: string;
}

export interface MediaListMeta {
  page: number;
  page_size: number;
  total: number;
  used_bytes: number;
  limit_bytes: number | null;
  max_upload_bytes: number;
}

export interface MessageItem {
  id: string;
  session_id: string;
  /** null untuk pesan ke grup. */
  to: string | null;
  group_id: string | null;
  group_name: string | null;
  type: 'text' | 'image' | 'video' | 'audio' | 'document';
  message: string | null;
  media?: MessageMedia | null;
  status: MessageStatus;
  priority: number;
  attempts: number;
  max_attempts: number;
  provider_message_id?: string | null;
  last_error_code?: string | null;
  scheduled_at: string;
  completed_at?: string | null;
  content_purged: boolean;
  created_at: string;
  updated_at: string;
  attempt_history?: any[];
}

export interface ChatItem {
  id: string;
  session_id: string;
  type: 'private' | 'group';
  group_id: string | null;
  group_reply_blocked: 'DISABLED' | 'LEFT' | 'ADMIN_ONLY' | null;
  jid: string;
  phone: string | null;
  name: string;
  last_message_at: string | null;
  created_at: string;
}

export interface ChatMessageItem {
  id: string;
  direction: 'IN' | 'OUT';
  type: string;
  text: string | null;
  text_purged: boolean;
  status: string;
  provider_message_id?: string | null;
  job_id?: string | null;
  occurred_at: string;
  sender_name: string | null;
  sender_phone: string | null;
}

export interface GroupItem {
  id: string;
  session_id: string;
  name: string | null;
  participant_count: number;
  announce_only: boolean;
  enabled: boolean;
  left: boolean;
  updated_at: string;
}

export interface GroupListMeta {
  page: number;
  page_size: number;
  total: number;
  sync_pending: boolean;
  synced_at: string | null;
  sync_error: string | null;
}

export type ContactSource = 'chat' | 'group' | 'both';

export interface ContactItem {
  phone: string | null;
  lid: string | null;
  name: string | null;
  last_message_at: string | null;
  chats: number;
  source: ContactSource;
}

export interface WebhookItem {
  id: string;
  url: string;
  description?: string | null;
  events: string[];
  secret_hint: string;
  active: boolean;
  consecutive_failures: number;
  disabled_at?: string | null;
  disabled_reason?: string | null;
  created_at: string;
  updated_at: string;
  secret?: string; // Only returned on creation
}

export interface WebhookDelivery {
  id: string;
  endpoint_id: string;
  event: string;
  event_id: string;
  status: 'PENDING' | 'DELIVERED' | 'DEAD';
  attempts: number;
  max_attempts: number;
  next_attempt_at: string | null;
  delivered_at: string | null;
  last_status_code: number | null;
  last_error_code: string | null;
  last_duration_ms: number | null;
  created_at: string;
  attempt_history?: Array<{
    attempt_number: number;
    started_at: string;
    duration_ms: number | null;
    status_code: number | null;
    error_code: string | null;
    outcome: string | null;
  }>;
}

export const VALID_API_KEY_SCOPES = [
  'sessions:read',
  'sessions:write',
  'messages:send',
  'messages:read',
  'contacts:read',
  'webhooks:manage',
  'usage:read',
] as const;

export type ApiKeyScope = (typeof VALID_API_KEY_SCOPES)[number];

export interface ApiKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  scopes: ApiKeyScope[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  key?: string; // Only returned on creation
}

export interface TeamMemberItem {
  user_id: string;
  email: string | null;
  role: Role;
  status: 'ACTIVE' | 'SUSPENDED';
  joined_at: string;
  is_me: boolean;
}

export interface TeamInvitationItem {
  id: string;
  email: string;
  role: Role;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
  token?: string; // Only returned on create/reissue
  invite_url?: string | null;
}

export interface UsageSummaryData {
  period: { from: string; to: string };
  sessions: {
    total: number;
    connected: number;
    by_status: Record<string, number>;
  };
  messages: {
    total: number;
    by_status: Record<string, number>;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    unknown: number;
    cancelled: number;
  };
  incoming: { total: number };
  queue: { pending: number; processing: number };
  quotas: {
    sessions: { used: number; max: number };
    api_keys: { used: number; max: number };
    members: { used: number; max: number };
    webhooks: { used: number; max: number };
    messages_per_minute: number;
  };
}

export interface UsageMessageBucket {
  bucket: string;
  total: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  incoming: number;
}

export interface UsageSessionStat {
  session_id: string;
  session_name: string;
  status: string;
  outgoing: number;
  failed: number;
  incoming: number;
}

export interface TenantSettingsLimits {
  max_sessions: number;
  max_api_keys: number;
  max_members: number;
  messages_per_minute: number;
  max_storage_mb: number;
}

export interface TenantSettingsData {
  limits: TenantSettingsLimits;
  ceilings: TenantSettingsLimits;
  minimums: TenantSettingsLimits;
  used: {
    sessions: number;
    api_keys: number;
    members: number;
    storage_bytes?: number;
    storage_mb?: number;
  };
  editable?: boolean;
  managed_by?: string;
  updated_at: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  actor: { user_id: string; email: string | null; role: Role };
  target: { type: string; id: string; email?: string | null };
  details: any;
  ip: string | null;
  request_id: string;
  created_at: string;
}

// ==========================================
// DATA EXPORT (ADR-048)
// ==========================================
export type ExportType = 'messages' | 'outbound' | 'chats' | 'contacts' | 'audit-logs' | 'members';
export type ExportFormat = 'csv' | 'ndjson';

export interface ExportRetentionPolicy {
  content_days: number;
  row_days: number;
  audit_days: number;
}

export interface ExportPolicyData {
  enabled: boolean;
  max_rows: number;
  max_span_days: number;
  per_hour: number;
  types: ExportType[];
  retention: ExportRetentionPolicy;
}

export interface ExportRequestBody {
  password: string;
  format?: ExportFormat;
  from?: string;
  to?: string;
  session_id?: string;
  direction?: 'IN' | 'OUT';
  status?: string;
}

export interface ExportTooLargeDetails {
  max_rows: number;
  estimated_rows: number;
  capped: boolean;
}

// ==========================================
// ALERTS (ADR-049)
// ==========================================
export type AlertChannelType = 'TELEGRAM' | 'SLACK';

export interface AlertCatalogRuleThreshold {
  default: number;
  min: number;
  max: number;
  unit: string;
}

export interface AlertCatalogRule {
  code: string;
  label: string;
  description: string;
  threshold: AlertCatalogRuleThreshold | null;
  repeats: boolean;
}

export interface AlertCatalogCooldown {
  default: number;
  min: number;
  max: number;
}

export interface AlertCatalogData {
  enabled: boolean;
  max_channels: number;
  channel_types: AlertChannelType[];
  cooldown: AlertCatalogCooldown;
  rules: AlertCatalogRule[];
}

export interface AlertChannelItem {
  id: string;
  type: AlertChannelType;
  name: string;
  target_hint: string;
  active: boolean;
  consecutive_failures: number;
  disabled_at: string | null;
  disabled_reason: string | null;
  created_at: string;
  updated_at: string;
}

export type CreateAlertChannelBody =
  | { type: 'TELEGRAM'; name: string; token: string; chat_id: string; password: string }
  | { type: 'SLACK'; name: string; url: string; password: string };

export interface UpdateAlertChannelBody {
  name?: string;
  active?: boolean;
  password?: string;
  token?: string;
  chat_id?: string;
  url?: string;
}

export interface AlertTestResult {
  ok: boolean;
  status_code: number | null;
  error_code: string | null;
  duration_ms: number;
}

export interface AlertRuleItem {
  code: string;
  enabled: boolean;
  threshold: number | null;
  cooldown_minutes: number;
  channel_ids: string[];
  updated_at: string | null;
}

export interface PutAlertRuleBody {
  enabled: boolean;
  threshold?: number;
  cooldown_minutes?: number;
  channel_ids: string[];
}

export type AlertDeliveryStatus = 'PENDING' | 'SENT' | 'DEAD';

export interface AlertDeliveryItem {
  id: string;
  channel_id: string | null;
  channel_name: string | null;
  rule_code: string;
  status: AlertDeliveryStatus;
  attempts: number;
  last_status_code: number | null;
  last_error_code: string | null;
  sent_at: string | null;
  created_at: string;
}

// ==========================================
// BLASTING (ADR-069)
// ==========================================
export type BlastTemplateType = 'TEXT' | 'MEDIA';
export type BlastSenderStrategy = 'ROUND_ROBIN' | 'RANDOM';
export type BlastCampaignStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';
export type BlastPauseReason =
  | 'USER'
  | 'ALL_SESSIONS_DISCONNECTED'
  | 'DAILY_LIMIT_REACHED'
  | 'NO_ACTIVE_TEMPLATE';
export type BlastRecipientStatus = 'PENDING' | 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED';

export interface BlastTemplateItem {
  id: string;
  name: string;
  message_type: BlastTemplateType;
  body: string | null;
  media_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateBlastTemplateBody {
  name: string;
  message_type: BlastTemplateType;
  body?: string | null;
  media_id?: string | null;
  is_active?: boolean;
}

export interface UpdateBlastTemplateBody {
  name?: string;
  body?: string | null;
  media_id?: string | null;
  is_active?: boolean;
}

export interface BlastSettings {
  session_ids: string[];
  template_ids: string[];
  sender_strategy: BlastSenderStrategy;
  delay_min_sec: number;
  delay_max_sec: number;
  max_per_session_per_day: number;
  max_recipients_per_campaign: number;
  quiet_hours_enabled: boolean;
  send_window_start: string;
  send_window_end: string;
  timezone: string;
  optout_keywords: string[];
  optout_hint: string | null;
  warmup_enabled: boolean;
  warmup_start_per_day: number;
  warmup_step_per_day: number;
  updated_at: string | null;
}

/** Kata kunci dan catatan berhenti opsional: tidak dikirim = server mempertahankan nilai tersimpan. */
export type PutBlastSettingsBody = Omit<
  BlastSettings,
  'updated_at' | 'optout_keywords' | 'optout_hint' | 'warmup_enabled' | 'warmup_start_per_day' | 'warmup_step_per_day'
> & {
  optout_keywords?: string[];
  optout_hint?: string | null;
  warmup_enabled?: boolean;
  warmup_start_per_day?: number;
  warmup_step_per_day?: number;
};

export interface BlastOptoutItem {
  id: string;
  phone: string;
  source: 'KEYWORD' | 'MANUAL';
  keyword: string | null;
  created_at: string;
}

export interface BlastImportSummary {
  accepted: number;
  duplicates: number;
  invalid: number;
  skipped_lid_only: number;
  over_limit: number;
  opted_out: number;
  groups_skipped: number;
}

export interface BlastCampaignItem {
  id: string;
  name: string;
  status: BlastCampaignStatus;
  session_ids: string[];
  template_ids: string[];
  /** Mode CSV: isi pesan dari kampanye sendiri (template_ids kosong). */
  own_content: boolean;
  media_id: string | null;
  fallback_body: string | null;
  sender_strategy: BlastSenderStrategy;
  delay_min_sec: number;
  delay_max_sec: number;
  max_per_session_per_day: number;
  max_send_limit: number;
  quiet_hours_enabled: boolean;
  send_window_start: string;
  send_window_end: string;
  timezone: string;
  optout_hint: string | null;
  warmup_enabled: boolean;
  warmup_start_per_day: number;
  warmup_step_per_day: number;
  template_weights: Record<string, number>;
  total_recipients: number;
  queued_count: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  pause_reason: BlastPauseReason | null;
  scheduled_at: string | null;
  in_send_window: boolean;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateBlastCampaignBody {
  name: string;
  recipients: {
    all_contacts?: boolean;
    contacts?: string[];
    manual?: string;
    csv?: string;
    filter?: { source?: 'chat' | 'group'; active_within_days?: number };
    group_ids?: string[];
  };
  session_ids?: string[];
  template_ids?: string[];
  content?: { media_id?: string | null; body?: string | null };
  sender_strategy?: BlastSenderStrategy;
  delay_min_sec?: number;
  delay_max_sec?: number;
  max_per_session_per_day?: number;
  max_send_limit?: number;
  quiet_hours_enabled?: boolean;
  send_window_start?: string;
  send_window_end?: string;
  timezone?: string;
  optout_hint?: string | null;
  warmup_enabled?: boolean;
  warmup_start_per_day?: number;
  warmup_step_per_day?: number;
  template_weights?: Record<string, number>;
}

export interface CreateBlastCampaignResult extends BlastCampaignItem {
  import: BlastImportSummary;
}

export interface BlastRetryInfo {
  reset: number;
  excluded_uncertain: number;
  excluded_permanent: number;
}

export type BlastCampaignWithRetry = BlastCampaignItem & { retry: BlastRetryInfo };

export type UpdateBlastCampaignBody = Partial<Omit<CreateBlastCampaignBody, 'recipients'>>;

export interface BlastRecipientItem {
  id: string;
  phone: string;
  name: string | null;
  status: BlastRecipientStatus;
  assigned_session_id: string | null;
  assigned_template_id: string | null;
  error_code: string | null;
  processed_at: string | null;
}

export interface BlastPaginationMeta {
  page: number;
  page_size: number;
  total: number;
}

export interface BlastCampaignDetailMeta extends BlastPaginationMeta {
  campaign: BlastCampaignItem;
}


export interface BlastStatRow {
  sent: number;
  replied: number;
  opted_out: number;
  reply_rate: number;
}

export interface BlastCampaignStats extends BlastStatRow {
  window_hours: number;
  by_template: Array<BlastStatRow & { template_id: string | null; template_name: string | null }>;
  by_session: Array<BlastStatRow & { session_id: string | null; session_name: string | null; phone_number: string | null }>;
}
