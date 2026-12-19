-- Anggota grup sebagai sumber kontak (ADR-068). Hanya untuk grup yang diaktifkan pengguna (wa_groups.enabled); diisi engine saat sinkron grup,
-- dihapus saat grup dinonaktifkan atau ditinggalkan. Tanpa riwayat: yang keluar dari grup langsung hilang dari tabel.
CREATE TABLE wa_group_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid         NOT NULL,
  session_id  uuid         NOT NULL,
  group_id    uuid         NOT NULL,
  member_jid  varchar(96)  NOT NULL,  -- id anggota sebagaimana disebut grup (nomor atau LID)
  lid_jid     varchar(96),
  phone       varchar(20),            -- NULL bila WhatsApp tidak mengungkap nomor (anggota hanya dikenal lewat LID)
  name        varchar(100),
  is_admin    boolean      NOT NULL DEFAULT false,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (group_id, member_jid),
  CHECK (phone IS NOT NULL OR lid_jid IS NOT NULL),
  FOREIGN KEY (tenant_id, group_id) REFERENCES wa_groups (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_wa_group_members_phone ON wa_group_members (tenant_id, phone) WHERE phone IS NOT NULL;
CREATE INDEX idx_wa_group_members_lid ON wa_group_members (tenant_id, lid_jid) WHERE phone IS NULL;
CREATE TRIGGER trg_wa_group_members_updated BEFORE UPDATE ON wa_group_members FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE wa_group_members ENABLE ROW LEVEL SECURITY; ALTER TABLE wa_group_members FORCE ROW LEVEL SECURITY;
-- Tenant membaca, dan menghapus (saat menonaktifkan grup); baris ditulis hanya oleh engine (konteks platform).
CREATE POLICY wa_group_members_select ON wa_group_members FOR SELECT USING (tenant_id = ctx_uuid('tenant_id') OR is_platform());
CREATE POLICY wa_group_members_delete ON wa_group_members FOR DELETE USING (tenant_id = ctx_uuid('tenant_id'));
CREATE POLICY wa_group_members_write  ON wa_group_members FOR ALL USING (is_platform()) WITH CHECK (is_platform());
