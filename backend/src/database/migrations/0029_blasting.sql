-- Blasting pesan & media multi-sesi dengan template acak, jeda acak, dan jam operasional (ADR-069).
-- Semua tabel memakai isolasi tenant (RLS ENABLE + FORCE).

CREATE TABLE blast_templates (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid         NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name         varchar(120) NOT NULL CHECK (length(btrim(name)) >= 1),
  message_type varchar(10)  NOT NULL CHECK (message_type IN ('TEXT','MEDIA')),
  body         text         CHECK (body IS NULL OR length(body) <= 4096),
  media_id     uuid,
  is_active    boolean      NOT NULL DEFAULT true,
  created_by   uuid,
  created_at   timestamptz  NOT NULL DEFAULT now(),
  updated_at   timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, media_id) REFERENCES media_files (tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (message_type = 'TEXT' AND media_id IS NULL AND body IS NOT NULL AND length(btrim(body)) >= 1) OR
    (message_type = 'MEDIA' AND media_id IS NOT NULL)
  )
);
CREATE INDEX idx_blast_templates_tenant ON blast_templates (tenant_id, created_at DESC);
CREATE INDEX idx_blast_templates_media ON blast_templates (tenant_id, media_id) WHERE media_id IS NOT NULL;
CREATE TRIGGER trg_blast_templates_updated BEFORE UPDATE ON blast_templates FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE blast_settings (
  tenant_id                   uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  session_ids                 uuid[]      NOT NULL DEFAULT '{}',
  template_ids                uuid[]      NOT NULL DEFAULT '{}',
  sender_strategy             varchar(16) NOT NULL DEFAULT 'ROUND_ROBIN' CHECK (sender_strategy IN ('ROUND_ROBIN','RANDOM')),
  delay_min_sec               integer     NOT NULL DEFAULT 10 CHECK (delay_min_sec >= 10),
  delay_max_sec               integer     NOT NULL DEFAULT 60 CHECK (delay_max_sec >= delay_min_sec AND delay_max_sec <= 3600),
  max_per_session_per_day     integer     NOT NULL DEFAULT 100 CHECK (max_per_session_per_day BETWEEN 1 AND 1000),
  max_recipients_per_campaign integer     NOT NULL DEFAULT 200 CHECK (max_recipients_per_campaign BETWEEN 1 AND 2000),
  quiet_hours_enabled         boolean     NOT NULL DEFAULT true,
  send_window_start           char(5)     NOT NULL DEFAULT '08:00' CHECK (send_window_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  send_window_end             char(5)     NOT NULL DEFAULT '20:00' CHECK (send_window_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone                    varchar(64) NOT NULL DEFAULT 'Asia/Jakarta',
  updated_by                  uuid,
  updated_at                  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_blast_settings_updated BEFORE UPDATE ON blast_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE blast_campaigns (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid         NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                    varchar(120) NOT NULL CHECK (length(btrim(name)) >= 1),
  status                  varchar(16)  NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','RUNNING','PAUSED','COMPLETED','CANCELLED','FAILED')),
  session_ids             uuid[]       NOT NULL CHECK (cardinality(session_ids) >= 1),
  template_ids            uuid[]       NOT NULL CHECK (cardinality(template_ids) >= 1),
  sender_strategy         varchar(16)  NOT NULL DEFAULT 'ROUND_ROBIN' CHECK (sender_strategy IN ('ROUND_ROBIN','RANDOM')),
  delay_min_sec           integer      NOT NULL DEFAULT 10 CHECK (delay_min_sec >= 10),
  delay_max_sec           integer      NOT NULL DEFAULT 60 CHECK (delay_max_sec >= delay_min_sec AND delay_max_sec <= 3600),
  max_per_session_per_day integer      NOT NULL DEFAULT 100 CHECK (max_per_session_per_day BETWEEN 1 AND 1000),
  max_send_limit          integer      NOT NULL DEFAULT 200 CHECK (max_send_limit BETWEEN 1 AND 2000),
  quiet_hours_enabled     boolean      NOT NULL DEFAULT true,
  send_window_start       char(5)      NOT NULL DEFAULT '08:00' CHECK (send_window_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  send_window_end         char(5)      NOT NULL DEFAULT '20:00' CHECK (send_window_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone                varchar(64)  NOT NULL DEFAULT 'Asia/Jakarta',
  session_state           jsonb        NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(session_state) = 'object'),
  total_recipients        integer      NOT NULL DEFAULT 0 CHECK (total_recipients >= 0),
  queued_count            integer      NOT NULL DEFAULT 0 CHECK (queued_count >= 0),
  sent_count              integer      NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  failed_count            integer      NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  skipped_count           integer      NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  pause_reason            varchar(64),
  created_by              uuid,
  started_at              timestamptz,
  completed_at            timestamptz,
  created_at              timestamptz  NOT NULL DEFAULT now(),
  updated_at              timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_blast_campaigns_tenant ON blast_campaigns (tenant_id, created_at DESC);
CREATE INDEX idx_blast_campaigns_running ON blast_campaigns (status, updated_at) WHERE status = 'RUNNING';
CREATE TRIGGER trg_blast_campaigns_updated BEFORE UPDATE ON blast_campaigns FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE blast_recipients (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                  bigint      GENERATED ALWAYS AS IDENTITY,  -- urutan kirim = urutan impor (created_at sama untuk satu impor)
  tenant_id            uuid        NOT NULL,
  campaign_id          uuid        NOT NULL,
  phone                varchar(24) NOT NULL CHECK (length(btrim(phone)) >= 6),
  contact_name         varchar(120),
  status               varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','QUEUED','SENT','FAILED','SKIPPED')),
  assigned_session_id  uuid,
  assigned_template_id uuid,
  queue_job_id         uuid        REFERENCES message_queue(id) ON DELETE SET NULL,
  error_code           varchar(64),
  processed_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, phone),
  FOREIGN KEY (tenant_id, campaign_id) REFERENCES blast_campaigns (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_blast_recipients_pending ON blast_recipients (campaign_id, seq) WHERE status = 'PENDING';
CREATE INDEX idx_blast_recipients_order ON blast_recipients (campaign_id, seq);
CREATE INDEX idx_blast_recipients_queue_job ON blast_recipients (queue_job_id) WHERE queue_job_id IS NOT NULL;
CREATE INDEX idx_blast_recipients_campaign ON blast_recipients (tenant_id, campaign_id, status);

ALTER TABLE blast_templates  ENABLE ROW LEVEL SECURITY; ALTER TABLE blast_templates  FORCE ROW LEVEL SECURITY;
ALTER TABLE blast_settings   ENABLE ROW LEVEL SECURITY; ALTER TABLE blast_settings   FORCE ROW LEVEL SECURITY;
ALTER TABLE blast_campaigns  ENABLE ROW LEVEL SECURITY; ALTER TABLE blast_campaigns  FORCE ROW LEVEL SECURITY;
ALTER TABLE blast_recipients ENABLE ROW LEVEL SECURITY; ALTER TABLE blast_recipients FORCE ROW LEVEL SECURITY;

CREATE POLICY blast_templates_all ON blast_templates FOR ALL
  USING (tenant_id = ctx_uuid('tenant_id') OR is_platform()) WITH CHECK (tenant_id = ctx_uuid('tenant_id') OR is_platform());
CREATE POLICY blast_settings_all ON blast_settings FOR ALL
  USING (tenant_id = ctx_uuid('tenant_id') OR is_platform()) WITH CHECK (tenant_id = ctx_uuid('tenant_id') OR is_platform());
CREATE POLICY blast_campaigns_all ON blast_campaigns FOR ALL
  USING (tenant_id = ctx_uuid('tenant_id') OR is_platform()) WITH CHECK (tenant_id = ctx_uuid('tenant_id') OR is_platform());
CREATE POLICY blast_recipients_all ON blast_recipients FOR ALL
  USING (tenant_id = ctx_uuid('tenant_id') OR is_platform()) WITH CHECK (tenant_id = ctx_uuid('tenant_id') OR is_platform());

-- Jejak audit: jenis target baru untuk blasting.
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_target_type_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_target_type_check
  CHECK (target_type IN ('member','invitation','settings','join_request','join_code','account','api_key','session','tenant','export','alert_channel','alert_rule','group','blast_template','blast_settings','blast_campaign'));
