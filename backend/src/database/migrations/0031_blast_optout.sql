-- Blasting lanjutan: daftar berhenti (opt-out) per workspace (ADR-070).
-- Nomor masuk daftar lewat kata kunci persis pada pesan masuk 1:1 (diisi engine) atau manual dari dashboard.
CREATE TABLE blast_optouts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  phone      varchar(24) NOT NULL CHECK (length(btrim(phone)) >= 6),
  source     varchar(12) NOT NULL CHECK (source IN ('KEYWORD','MANUAL')),
  keyword    varchar(32),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, phone)
);
CREATE INDEX idx_blast_optouts_tenant ON blast_optouts (tenant_id, created_at DESC);
ALTER TABLE blast_optouts ENABLE ROW LEVEL SECURITY; ALTER TABLE blast_optouts FORCE ROW LEVEL SECURITY;
CREATE POLICY blast_optouts_all ON blast_optouts FOR ALL
  USING (tenant_id = ctx_uuid('tenant_id') OR is_platform()) WITH CHECK (tenant_id = ctx_uuid('tenant_id') OR is_platform());

-- Kata kunci berhenti dan catatan akhir pesan (mis. "Balas STOP untuk berhenti") per workspace; kampanye menyalin catatan saat dibuat.
ALTER TABLE blast_settings ADD COLUMN optout_keywords text[] NOT NULL DEFAULT '{STOP,BERHENTI,UNSUBSCRIBE}'
  CHECK (cardinality(optout_keywords) BETWEEN 1 AND 10);
ALTER TABLE blast_settings ADD COLUMN optout_hint varchar(200);
ALTER TABLE blast_campaigns ADD COLUMN optout_hint varchar(200);

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_target_type_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_target_type_check
  CHECK (target_type IN ('member','invitation','settings','join_request','join_code','account','api_key','session','tenant','export','alert_channel','alert_rule','group','blast_template','blast_settings','blast_campaign','blast_optout'));
