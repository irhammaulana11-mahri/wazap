import { fetchLatestWaWebVersion } from '@whiskeysockets/baileys';

/**
 * Versi klien WhatsApp Web yang dikirim Baileys saat menyambung. WhatsApp MENOLAK versi lama dengan kode 405 (tanpa QR); versi bawaan pustaka membusuk seiring waktu
 * (rc14: 2.3000.1043857760 sudah ditolak, 2.3000.1056900488 diterima; diuji langsung; 7.0.0 membawa 2.3000.1056491763). Maka versi diambil dari web.whatsapp.com (cache), dengan cadangan berlapis:
 * versi sukses terakhir (walau basi), lalu versi bawaan pustaka (undefined). Mode lewat env WA_WEB_VERSION: `auto` (bawaan), `builtin` (versi pustaka), atau `x.y.z` (dipatok).
 */
export type WaVersion = [number, number, number];
export interface WaVersionLog { info(o: object, msg?: string): void; warn(o: object, msg?: string): void }
export interface WaVersionOptions {
  mode: string;                      // 'auto' | 'builtin' | 'x.y.z'
  ttlMs: number;                     // lama cache hasil sukses
  failTtlMs?: number;                // jeda sebelum mencoba lagi setelah gagal (agar sambung ulang beruntun tidak menunggu timeout tiap kali)
  timeoutMs?: number;
  fetcher?: (signal: AbortSignal) => Promise<{ version: number[]; isLatest?: boolean }>;
  now?: () => number;
  log?: WaVersionLog;
}

const PINNED = /^(\d{1,4})\.(\d{1,6})\.(\d{1,12})$/;
export const isValidVersion = (v: unknown): v is WaVersion =>
  Array.isArray(v) && v.length === 3 && v.every((n) => Number.isSafeInteger(n) && n >= 0 && n < 1e12) && (v as number[])[0]! > 0;

export function createWaVersionResolver(o: WaVersionOptions) {
  const now = o.now ?? Date.now;
  const timeoutMs = o.timeoutMs ?? 8000;
  const failTtl = o.failTtlMs ?? 60_000;
  const fetcher = o.fetcher ?? ((signal: AbortSignal) => fetchLatestWaWebVersion({ signal }));
  const mode = o.mode.trim().toLowerCase();
  const pinned = PINNED.exec(mode);
  let good: { v: WaVersion; at: number } | undefined;
  let failedAt = -Infinity;
  let inflight: Promise<WaVersion | undefined> | undefined;

  async function refresh(): Promise<WaVersion | undefined> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await Promise.race([
        fetcher(ac.signal),
        new Promise<never>((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error(`timeout ${timeoutMs}ms`)), { once: true })),
      ]);
      // isLatest=false: Baileys mengembalikan versi bawaan karena penguraian gagal; itu BUKAN hasil segar.
      if (r.isLatest === false || !isValidVersion(r.version)) throw new Error('versi tidak dapat dibaca dari web.whatsapp.com');
      good = { v: r.version, at: now() };
      o.log?.info({ waVersion: r.version.join('.') }, 'versi WhatsApp Web diperbarui');
      return r.version;
    } catch (e) {
      failedAt = now();
      o.log?.warn({ err: String((e as Error).message ?? e), fallback: good ? good.v.join('.') : 'bawaan pustaka' }, 'gagal mengambil versi WhatsApp Web; memakai cadangan');
      return good?.v;
    } finally { clearTimeout(timer); }
  }

  return {
    /** Versi untuk makeWASocket; undefined = pakai versi bawaan pustaka. Tidak pernah melempar galat. */
    async get(): Promise<WaVersion | undefined> {
      if (mode === 'builtin') return undefined;
      if (pinned) return [Number(pinned[1]), Number(pinned[2]), Number(pinned[3])];
      if (good && now() - good.at < o.ttlMs) return good.v;
      if (now() - failedAt < failTtl) return good?.v;
      inflight ??= refresh().finally(() => { inflight = undefined; });
      return inflight;
    },
  };
}
export type WaVersionResolver = ReturnType<typeof createWaVersionResolver>;
