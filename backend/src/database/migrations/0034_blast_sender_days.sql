-- Pemakaian blasting per nomor pengirim per hari (ADR-070 ulasan akhir, I5): dasar batas warm-up yang tidak ikut hilang saat kampanye dihapus
-- atau penerima dikirim ulang. `day` = tanggal kalender di zona waktu kampanye saat pesan diantre; `sent` = jumlah pesan diantre hari itu.
CREATE TABLE blast_sender_days (
  tenant_id  uuid    NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id uuid    NOT NULL,
  day        date    NOT NULL,
  sent       integer NOT NULL DEFAULT 0 CHECK (sent >= 0),
  PRIMARY KEY (tenant_id, session_id, day),
  FOREIGN KEY (tenant_id, session_id) REFERENCES wa_sessions (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE blast_sender_days ENABLE ROW LEVEL SECURITY; ALTER TABLE blast_sender_days FORCE ROW LEVEL SECURITY;
CREATE POLICY blast_sender_days_all ON blast_sender_days FOR ALL
  USING (tenant_id = ctx_uuid('tenant_id') OR is_platform()) WITH CHECK (tenant_id = ctx_uuid('tenant_id') OR is_platform());

-- Isi dari riwayat yang ada (pesan yang pernah diantre per nomor pengirim dan hari kalender zona kampanye).
INSERT INTO blast_sender_days (tenant_id, session_id, day, sent)
SELECT r.tenant_id, r.assigned_session_id, (r.processed_at AT TIME ZONE c.timezone)::date, count(*)::int
  FROM blast_recipients r
  JOIN blast_campaigns c ON c.id = r.campaign_id AND c.tenant_id = r.tenant_id
  JOIN wa_sessions s ON s.id = r.assigned_session_id AND s.tenant_id = r.tenant_id
 WHERE r.assigned_session_id IS NOT NULL AND r.processed_at IS NOT NULL AND r.status IN ('QUEUED','SENT')
 GROUP BY 1, 2, 3
ON CONFLICT DO NOTHING;
