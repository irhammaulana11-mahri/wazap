import type pg from 'pg';
import { newRecoverySet, storeRecoverySet } from './codes.js';

/**
 * Operasi akun oleh pemilik platform (ADR-065). Sengaja berada di modul identity (pemilik tabel akun) dan SEMPIT: status akun, pencabutan sesi, dan penerbitan kode pemulihan.
 * Tidak pernah membaca atau menulis kata sandi (dijaga platform-privacy.test.ts). Tiap fungsi menetapkan konteks user_id target di DALAM transaksi pemanggil (kebijakan RLS
 * tabel akun hanya membuka baris milik konteks itu); pemeriksaan wewenang adalah tanggung jawab pemanggil.
 */
const asUser = (c: pg.PoolClient, userId: string) => c.query(`SELECT set_config('app.user_id', $1, true)`, [userId]);

export type AccountStatus = 'ACTIVE' | 'DISABLED';
export async function readAccount(c: pg.PoolClient, userId: string, lock = false): Promise<{ email: string; status: AccountStatus } | undefined> {
  await asUser(c, userId);
  return (await c.query(`SELECT email, status FROM users WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [userId])).rows[0] as { email: string; status: AccountStatus } | undefined;
}

/** Mengubah status DAN mematikan semua sesi (access token lewat token_version, refresh token dicabut), juga saat mengaktifkan agar sesi lama tidak hidup kembali. */
export async function setAccountStatus(c: pg.PoolClient, userId: string, status: AccountStatus): Promise<void> {
  await asUser(c, userId);
  await c.query('UPDATE users SET status = $2, token_version = token_version + 1 WHERE id = $1', [userId, status]);
  await c.query('UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1', [userId]);
}

/** Himpunan kode pemulihan baru (kode lama hangus). Mengembalikan kode terbaca SEKALI; hanya hash yang disimpan. */
export async function issueRecoverySet(c: pg.PoolClient, userId: string): Promise<string[]> {
  await asUser(c, userId);
  const set = newRecoverySet();
  await storeRecoverySet(c, userId, set.hashes, true);
  return set.codes;
}
