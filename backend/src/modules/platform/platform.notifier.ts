import { postJson, type PostResult } from '../engine/webhook-delivery.js';
import { TELEGRAM_HOST } from '../../security/alert-target.js';
import type { UrlPolicy } from '../../security/ssrf.js';

/**
 * Notifikasi untuk PEMILIK PLATFORM lewat Telegram (ADR-058): satu pesan saat pendaftaran workspace baru menunggu persetujuan. Bukan alarm workspace pelanggan.
 * Rancangan: (1) TIDAK PERNAH memblokir atau menggagalkan pendaftaran: kirim di latar belakang, galat hanya dicatat. (2) Privasi: surel pemilik disamarkan, nama workspace
 * dibersihkan (karakter kontrol, URL, domain yang bisa menjadi tautan), tanpa IP, tanpa token di log. (3) Pembatas per jam melindungi dari banjir pesan; kelebihan dihitung
 * dan disebut di pesan berikutnya. (4) Percobaan ulang di memori (tertunda bila API restart: hilangnya pesan tidak menghilangkan pendaftaran; konsol tetap memuatnya).
 * Pengiriman memakai `postJson` yang sama dengan alarm workspace (anti-SSRF, tanpa redirect, timeout, perbaikan koneksi IPv6).
 */
export type Poster = (url: string, body: string, o: { timeoutMs: number; policy: UrlPolicy }) => Promise<PostResult>;
export interface PlatformNotifyLog { warn(o: object, msg?: string): void; info?(o: object, msg?: string): void }
export interface PlatformNotifier {
  readonly enabled: boolean;
  /** Fire-and-forget; tidak pernah melempar dan tidak menunggu pengiriman. */
  registrationPending(i: { tenantId: string; tenantName: string; ownerEmail: string }): void;
}
export interface NotifierOptions {
  token?: string; chatId?: string; dashboardBaseUrl?: string;
  maxPerHour?: number; timeoutMs?: number; retryDelaysMs?: number[];
  post?: Poster; now?: () => number; log?: PlatformNotifyLog;
}

const STRICT: UrlPolicy = { allowHttp: false, allowPrivate: false };
const PERMANENT = new Set([400, 401, 403, 404]);   // token dicabut / chat hilang: tidak ada gunanya mengulang

/** Surel disamarkan: dua huruf pertama bagian lokal; `@` diganti karakter lebar-penuh agar Telegram tidak membuat tautan sebut-pengguna. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = String(email).split('@');
  return `${local.slice(0, Math.min(2, Math.max(1, local.length - 1)))}***＠${neutralize(domain, 80)}`;
}

/** Teks bebas dari pengguna dibuat aman untuk pesan polos: tanpa karakter kontrol/arah, URL diganti, domain dinetralkan agar tidak menjadi tautan, dipotong. */
export function neutralize(s: string, max = 60): string {
  const t = String(s)
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/(?:https?|ftp):\/\/\S+/gi, '[tautan]')
    .replace(/(\w)\.(?=\w)/g, '$1[.]')
    .replace(/@(?=\w)/g, '＠');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function buildRegistrationText(i: { tenantId: string; tenantName: string; ownerEmail: string; at: Date; consoleBase?: string; suppressed?: number }): string {
  const lines = ['🆕 Pendaftaran workspace baru menunggu persetujuan', `Workspace: ${neutralize(i.tenantName) || '(tanpa nama)'}`, `Pemilik: ${maskEmail(i.ownerEmail)}`, `Waktu: ${i.at.toISOString().replace('T', ' ').slice(0, 19)} UTC`];
  if (i.consoleBase) lines.push(`Konsol: ${i.consoleBase.replace(/\/+$/, '')}/platform/workspaces/${i.tenantId}`);
  if (i.suppressed && i.suppressed > 0) lines.push(`Catatan: ${i.suppressed} pendaftaran lain pada jam sebelumnya tidak diberitahukan (batas pesan); lihat konsol.`);
  return lines.join('\n');
}

const NOOP: PlatformNotifier = { enabled: false, registrationPending() { /* dinonaktifkan: token/chat belum diisi */ } };

export function createPlatformNotifier(o: NotifierOptions): PlatformNotifier {
  if (!o.token || !o.chatId) return NOOP;
  const post = o.post ?? ((url, body, p) => postJson(url, {}, body, p));
  const now = o.now ?? Date.now;
  const cap = o.maxPerHour ?? 20, timeoutMs = o.timeoutMs ?? 8000, delays = o.retryDelaysMs ?? [0, 5_000, 30_000];
  const url = `https://${TELEGRAM_HOST}/bot${o.token}/sendMessage`;
  let windowStart = now(), sent = 0, suppressed = 0;

  async function deliver(text: string): Promise<void> {
    let last: PostResult | undefined;
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt]) await new Promise<void>((r) => { const t = setTimeout(r, delays[attempt]); t.unref?.(); });
      try { last = await post(url, JSON.stringify({ chat_id: o.chatId, text, disable_web_page_preview: true }), { timeoutMs, policy: STRICT }); }
      catch { last = { errorCode: 'EXCEPTION', durationMs: 0 }; }
      const sc = last.statusCode;
      if (sc !== undefined && sc >= 200 && sc < 300 && !last.errorCode) return;
      if (sc !== undefined && PERMANENT.has(sc)) break;
    }
    // Log tanpa token, surel, nama workspace, atau isi pesan.
    o.log?.warn({ event: 'platform_notify_failed', kind: 'registration_pending', statusCode: last?.statusCode ?? null, errorCode: last?.errorCode ?? null }, 'notifikasi pemilik platform gagal dikirim');
  }

  return {
    enabled: true,
    registrationPending(i) {
      try {
        const t = now();
        if (t - windowStart >= 3_600_000) { windowStart = t; sent = 0; }
        if (sent >= cap) { suppressed++; return; }
        sent++;
        const carry = suppressed; suppressed = 0;
        const text = buildRegistrationText({ ...i, at: new Date(t), consoleBase: o.dashboardBaseUrl, suppressed: carry });
        void deliver(text).catch(() => { /* deliver tidak melempar; pengaman terakhir */ });
      } catch { /* tidak boleh menggagalkan pendaftaran */ }
    },
  };
}
