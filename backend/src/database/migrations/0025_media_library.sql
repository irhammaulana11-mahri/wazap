-- Pustaka media (ADR-059): berkas yang diunggah pengguna, dirujuk lewat media_id saat kirim pesan media. Isi berkas ada di sistem berkas (MEDIA_STORAGE_DIR); tabel ini memuat metadata.
-- (1) Kuota penyimpanan per workspace (MB), diatur pemilik platform seperti kuota lain; kuota bawaan dari platform_defaults.
ALTER TABLE tenant_settings   ADD COLUMN max_storage_mb integer NOT NULL DEFAULT 100 CHECK (max_storage_mb >= 0);
ALTER TABLE platform_defaults ADD COLUMN max_storage_mb integer NOT NULL DEFAULT 100 CHECK (max_storage_mb >= 0);

-- (2) Metadata berkas. Tidak dapat diubah (hanya dibuat dan dihapus). Platform hanya membaca untuk agregat pemakaian (jumlah byte); isi dan nama berkas tidak ditampilkan.
CREATE TABLE media_files (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid         NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind               varchar(10)  NOT NULL CHECK (kind IN ('image','video','audio','document')),
  mimetype           varchar(100) NOT NULL,
  filename           varchar(200) NOT NULL CHECK (length(btrim(filename)) > 0),
  size_bytes         integer      NOT NULL CHECK (size_bytes > 0),
  sha256             char(64)     NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_by_user_id uuid,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_media_files_tenant ON media_files (tenant_id, created_at DESC);
ALTER TABLE media_files ENABLE ROW LEVEL SECURITY; ALTER TABLE media_files FORCE ROW LEVEL SECURITY;
CREATE POLICY media_files_select ON media_files FOR SELECT USING (tenant_id = ctx_uuid('tenant_id'));
CREATE POLICY media_files_insert ON media_files FOR INSERT WITH CHECK (tenant_id = ctx_uuid('tenant_id'));
CREATE POLICY media_files_delete ON media_files FOR DELETE USING (tenant_id = ctx_uuid('tenant_id'));
CREATE POLICY media_files_platform_select ON media_files FOR SELECT USING (is_platform());

-- (3) Pesan media boleh merujuk berkas pustaka (media_id) sebagai pengganti URL.
ALTER TABLE message_queue DROP CONSTRAINT message_queue_payload_shape;
ALTER TABLE message_queue ADD CONSTRAINT message_queue_payload_shape CHECK (
  (message_type = 'text' AND payload ? 'text') OR (message_type <> 'text' AND (payload ? 'url' OR payload ? 'media_id')));
