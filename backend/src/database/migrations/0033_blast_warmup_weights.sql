-- Blasting lanjutan: pemanasan nomor pengirim (warm-up) dan bobot template (ADR-070).
-- Warm-up: batas harian efektif per nomor = min(max_per_session_per_day, start + step x hari sejak kiriman blasting pertama nomor itu). Bawaan nonaktif.
ALTER TABLE blast_settings
  ADD COLUMN warmup_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN warmup_start_per_day integer NOT NULL DEFAULT 20 CHECK (warmup_start_per_day BETWEEN 1 AND 1000),
  ADD COLUMN warmup_step_per_day integer NOT NULL DEFAULT 10 CHECK (warmup_step_per_day BETWEEN 1 AND 500);
ALTER TABLE blast_campaigns
  ADD COLUMN warmup_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN warmup_start_per_day integer NOT NULL DEFAULT 20 CHECK (warmup_start_per_day BETWEEN 1 AND 1000),
  ADD COLUMN warmup_step_per_day integer NOT NULL DEFAULT 10 CHECK (warmup_step_per_day BETWEEN 1 AND 500);
-- Riwayat kiriman per nomor pengirim (hari pertama dan hitungan hari ini) tanpa pindai seluruh penerima.
CREATE INDEX idx_blast_recipients_sender ON blast_recipients (tenant_id, assigned_session_id, processed_at) WHERE processed_at IS NOT NULL;

-- Bobot template (A/B): peta template_id -> bobot bulat 0-100. Kosong/tidak ada kunci = bobot 1 (merata, perilaku lama).
ALTER TABLE blast_campaigns ADD COLUMN template_weights jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(template_weights) = 'object');
