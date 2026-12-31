-- Blasting mode CSV: kampanye boleh membawa media (opsional) dan teks cadangan sendiri tanpa template.
-- own_content = true berarti template_ids kosong; teks tiap penerima dari blast_recipients.message_body, cadangannya fallback_body.
ALTER TABLE blast_campaigns DROP CONSTRAINT blast_campaigns_template_ids_check;
ALTER TABLE blast_campaigns
  ADD COLUMN own_content   boolean NOT NULL DEFAULT false,
  ADD COLUMN media_id      uuid REFERENCES media_files(id) ON DELETE SET NULL,
  ADD COLUMN fallback_body text CHECK (fallback_body IS NULL OR length(fallback_body) BETWEEN 1 AND 4096),
  ADD CONSTRAINT blast_campaigns_content_check CHECK (
    (own_content AND cardinality(template_ids) = 0) OR (NOT own_content AND cardinality(template_ids) >= 1 AND media_id IS NULL AND fallback_body IS NULL));
