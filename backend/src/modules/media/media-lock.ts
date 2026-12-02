import type pg from 'pg';

/** SATU-SATUNYA definisi kunci serialisasi pustaka media per tenant: unggah (kuota), hapus (pemeriksaan rujukan), dan pengantrean pesan yang merujuk berkas. */
export const mediaLock = (c: pg.PoolClient, tenantId: string) =>
  c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['wazap:media:' + tenantId]);
