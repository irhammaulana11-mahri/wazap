-- Blasting lanjutan: jadwal kirim kampanye (ADR-070). Status baru SCHEDULED; scheduled_at terisi tepat saat SCHEDULED.
ALTER TABLE blast_campaigns DROP CONSTRAINT blast_campaigns_status_check;
ALTER TABLE blast_campaigns ADD CONSTRAINT blast_campaigns_status_check
  CHECK (status IN ('DRAFT','SCHEDULED','RUNNING','PAUSED','COMPLETED','CANCELLED','FAILED'));
ALTER TABLE blast_campaigns ADD COLUMN scheduled_at timestamptz;
ALTER TABLE blast_campaigns ADD CONSTRAINT blast_campaigns_schedule_check CHECK ((status = 'SCHEDULED') = (scheduled_at IS NOT NULL));
CREATE INDEX idx_blast_campaigns_scheduled ON blast_campaigns (scheduled_at) WHERE status = 'SCHEDULED';
