-- Blasting: teks pesan per penerima dari kolom `pesan` pada impor CSV. NULL = pakai teks template; media tetap dari template kampanye.
ALTER TABLE blast_recipients ADD COLUMN message_body text CHECK (message_body IS NULL OR (length(message_body) BETWEEN 1 AND 4096));
