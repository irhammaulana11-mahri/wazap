-- Chat grup tahap 2 (ADR-067): kirim teks ke grup yang diaktifkan. Tujuan job = nomor ATAU grup.
ALTER TABLE wa_groups ADD COLUMN is_admin boolean; -- NULL = tidak diketahui (nomor sesi tidak dikenali di daftar anggota)

ALTER TABLE message_queue ALTER COLUMN recipient DROP NOT NULL;
ALTER TABLE message_queue ADD COLUMN group_id uuid;
ALTER TABLE message_queue ADD FOREIGN KEY (tenant_id, group_id) REFERENCES wa_groups (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE message_queue ADD CONSTRAINT message_queue_target CHECK ((recipient IS NULL) <> (group_id IS NULL));
CREATE INDEX idx_message_queue_group ON message_queue (group_id) WHERE group_id IS NOT NULL;

-- Cermin pesan keluar: grup memakai chat grup (bukan resolve_chat, yang hanya untuk 1:1).
CREATE OR REPLACE FUNCTION mirror_outbound_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid;
BEGIN
  IF NEW.status NOT IN ('SENT','DELIVERED','READ') OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.group_id IS NOT NULL THEN
    INSERT INTO wa_chats (tenant_id, session_id, remote_jid, group_id, display_name, last_message_at)
    SELECT NEW.tenant_id, NEW.session_id, g.group_jid, g.id, left(g.subject, 100), now() FROM wa_groups g WHERE g.id = NEW.group_id
    ON CONFLICT (session_id, remote_jid) DO UPDATE SET group_id = EXCLUDED.group_id, display_name = EXCLUDED.display_name,
      last_message_at = GREATEST(wa_chats.last_message_at, EXCLUDED.last_message_at)
    RETURNING id INTO cid;
  ELSE
    cid := resolve_chat(NEW.tenant_id, NEW.session_id, NEW.recipient || '@s.whatsapp.net', NEW.recipient, NULL, now());
  END IF;
  INSERT INTO wa_messages (tenant_id, session_id, chat_id, direction, provider_message_id, message_type, body, status, queue_id, occurred_at)
  VALUES (NEW.tenant_id, NEW.session_id, cid, 'OUT', NEW.provider_message_id, NEW.message_type,
          COALESCE(NEW.payload->>'text', NEW.payload->>'caption'), NEW.status, NEW.id, now())
  ON CONFLICT (queue_id) WHERE queue_id IS NOT NULL DO UPDATE SET status = EXCLUDED.status;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION outbox_from_message_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ev text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  ev := CASE NEW.status
    WHEN 'SENT' THEN 'message.sent'
    WHEN 'DELIVERED' THEN 'message.delivered'
    WHEN 'READ' THEN 'message.read'
    WHEN 'FAILED' THEN 'message.failed'
    WHEN 'UNKNOWN' THEN 'message.unknown'
    WHEN 'RECONCILIATION_REQUIRED' THEN 'message.unknown'
    WHEN 'CANCELLED' THEN 'message.cancelled'
    ELSE NULL END;
  IF ev IS NULL THEN RETURN NEW; END IF;
  INSERT INTO outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, payload)
  VALUES (NEW.tenant_id, 'message', NEW.id, ev, jsonb_build_object(
    'message_id', NEW.id, 'session_id', NEW.session_id, 'to', NEW.recipient, 'status', NEW.status,
    'provider_message_id', NEW.provider_message_id, 'error_code', NEW.last_error_code, 'attempts', NEW.attempts)
    || CASE WHEN NEW.group_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('group_id', NEW.group_id) END);
  RETURN NEW;
END $$;

-- Grup dimatikan atau ditinggalkan: pesan yang masih antre tidak boleh terkirim.
CREATE FUNCTION fail_pending_group_messages() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.enabled AND NOT NEW.enabled) OR (OLD.left_at IS NULL AND NEW.left_at IS NOT NULL) THEN
    UPDATE message_queue SET status = 'FAILED', completed_at = now(),
      last_error_code = CASE WHEN NEW.left_at IS NOT NULL THEN 'GROUP_LEFT' ELSE 'GROUP_DISABLED' END
    WHERE group_id = NEW.id AND status = 'PENDING';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_wa_groups_fail_pending AFTER UPDATE OF enabled, left_at ON wa_groups FOR EACH ROW EXECUTE FUNCTION fail_pending_group_messages();
