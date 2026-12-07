-- Chat grup tahap 1 (ADR-067): grup diaktifkan satu per satu; pesan grup memakai wa_chats/wa_messages yang ada.
CREATE TABLE wa_groups (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid         NOT NULL,
  session_id        uuid         NOT NULL,
  group_jid         varchar(96)  NOT NULL,
  subject           varchar(200),
  participant_count integer      NOT NULL DEFAULT 0 CHECK (participant_count >= 0),
  announce_only     boolean      NOT NULL DEFAULT false,
  enabled           boolean      NOT NULL DEFAULT false,
  left_at           timestamptz,
  created_at        timestamptz  NOT NULL DEFAULT now(),
  updated_at        timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (session_id, group_jid),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES wa_sessions (tenant_id, id) ON DELETE CASCADE
);
CREATE TRIGGER trg_wa_groups_updated BEFORE UPDATE ON wa_groups FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE wa_groups ENABLE ROW LEVEL SECURITY; ALTER TABLE wa_groups FORCE ROW LEVEL SECURITY;
-- Tenant membaca dan mengubah saklar `enabled`; baris dibuat hanya oleh engine (konteks platform).
CREATE POLICY wa_groups_select ON wa_groups FOR SELECT USING (tenant_id = ctx_uuid('tenant_id') OR is_platform());
CREATE POLICY wa_groups_update ON wa_groups FOR UPDATE USING (tenant_id = ctx_uuid('tenant_id')) WITH CHECK (tenant_id = ctx_uuid('tenant_id'));
CREATE POLICY wa_groups_write  ON wa_groups FOR ALL USING (is_platform()) WITH CHECK (is_platform());

ALTER TABLE wa_chats ADD COLUMN group_id uuid;
ALTER TABLE wa_chats ADD FOREIGN KEY (tenant_id, group_id) REFERENCES wa_groups (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE wa_messages ADD COLUMN sender_name varchar(100), ADD COLUMN sender_phone varchar(20);

-- Permintaan sinkron daftar grup: diisi API, dikerjakan engine pemilik sesi.
ALTER TABLE wa_sessions ADD COLUMN groups_sync_requested_at timestamptz, ADD COLUMN groups_synced_at timestamptz, ADD COLUMN groups_sync_error varchar(64);

-- Pesan grup memakai event TERPISAH agar integrasi 1:1 (mis. balas otomatis) tidak ikut bereaksi di grup.
CREATE OR REPLACE FUNCTION outbox_from_incoming() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c record;
BEGIN
  IF NEW.direction <> 'IN' THEN RETURN NEW; END IF;
  SELECT remote_jid, contact_phone, display_name, group_id INTO c FROM wa_chats WHERE id = NEW.chat_id;
  IF c.group_id IS NOT NULL THEN
    INSERT INTO outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, payload)
    VALUES (NEW.tenant_id, 'message', NEW.id, 'message.group_incoming', jsonb_build_object(
      'message_id', NEW.id, 'session_id', NEW.session_id, 'chat_id', NEW.chat_id, 'group_id', c.group_id, 'group_name', c.display_name,
      'from', NEW.sender_phone, 'from_name', NEW.sender_name, 'type', NEW.message_type, 'text', NEW.body,
      'provider_message_id', NEW.provider_message_id, 'received_at', NEW.occurred_at));
    RETURN NEW;
  END IF;
  INSERT INTO outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, payload)
  VALUES (NEW.tenant_id, 'message', NEW.id, 'message.incoming', jsonb_build_object(
    'message_id', NEW.id, 'session_id', NEW.session_id, 'chat_id', NEW.chat_id, 'from', COALESCE(c.contact_phone, c.remote_jid),
    'from_name', c.display_name, 'type', NEW.message_type, 'text', NEW.body, 'provider_message_id', NEW.provider_message_id,
    'received_at', NEW.occurred_at));
  RETURN NEW;
END $$;

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_target_type_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_target_type_check
  CHECK (target_type IN ('member','invitation','settings','join_request','join_code','account','api_key','session','tenant','export','alert_channel','alert_rule','group'));
