-- Blasting: kirim ulang penerima gagal (ADR-069, lanjutan).
-- `attempt` = percobaan ke-n untuk penerima ini. Kunci idempotensi pengantrean memuat `attempt` (percobaan > 0), sehingga pengiriman ulang
-- membuat job baru dan tidak memakai ulang job lama yang gagal. Nilai 0 mempertahankan kunci lama `blast:<kampanye>:<penerima>`.
ALTER TABLE blast_recipients ADD COLUMN attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0);
