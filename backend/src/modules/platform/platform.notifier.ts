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
/** Peristiwa keamanan konsol platform (ADR-060). Tidak pernah memuat kode TOTP/pemulihan, token, kata sandi, atau alasan internal. */
export type PlatformEvent =
  | { kind: 'login'; adminEmail: string; method: 'totp' | 'recovery'; recoveryRemaining: number; ip?: string }
  | { kind: 'otp_failed'; adminEmail: string; purpose: string; consecutive: number; ip?: string }
  | { kind: 'locked'; adminEmail: string; purpose: string; ip?: string }
  | { kind: 'change'; adminEmail: string; action: 'approve' | 'reject' | 'suspend' | 'activate' | 'quota' | 'defaults' | 'account_disable' | 'account_enable' | 'recovery_issue'; workspaceName?: string; tenantId?: string; detail?: string; ip?: string };
export interface PlatformNotifier {
  readonly enabled: boolean;
  /** Fire-and-forget; tidak pernah melempar dan tidak menunggu pengiriman. */
  registrationPending(i: { tenantId: string; tenantName: string; ownerEmail: string }): void;
  /** Peristiwa keamanan konsol (login, kode salah, akun terkunci, perubahan penting); dapat dimatikan terpisah (`security: false`). */
  platformEvent(e: PlatformEvent): void;
}
export interface NotifierOptions {
  token?: string; chatId?: string; dashboardBaseUrl?: string;
  maxPerHour?: number; timeoutMs?: number; retryDelaysMs?: number[];
  post?: Poster; now?: () => number; log?: PlatformNotifyLog;
  /** Kirim pesan peristiwa keamanan konsol (bawaan true). Pendaftaran tidak terpengaruh. */
  security?: boolean;
  /** Batas pesan per jam per kategori keamanan (bawaan: login 30, otp_failed 10, locked 10, change 60). */
  caps?: Partial<Record<'login' | 'otp_failed' | 'locked' | 'change', number>>;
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

const ACTION_LABEL: Record<Extract<PlatformEvent, { kind: 'change' }>['action'], string> = {
  approve: 'Setujui pendaftaran', reject: 'Tolak pendaftaran', suspend: 'Tangguhkan workspace', activate: 'Aktifkan workspace', quota: 'Ubah kuota workspace', defaults: 'Ubah kuota bawaan',
  account_disable: 'Nonaktifkan akun pemilik', account_enable: 'Aktifkan akun pemilik', recovery_issue: 'Terbitkan kode pemulihan pemilik',
};
const ts = (d: Date) => `${d.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
/** IP dari server (req.ip), bukan dari pengguna: hanya karakter alamat IP yang lolos (angka heksa, titik, titik dua), maksimal 45; tidak dinetralkan agar mudah dibaca. */
const ipLine = (ip?: string) => { const v = (ip ?? '').replace(/[^0-9a-fA-F:.]/g, '').slice(0, 45); return v ? `IP: ${v}` : null; };
const carryLine = (n?: number) => (n && n > 0 ? `Catatan: ${n} peristiwa sejenis pada jam sebelumnya tidak diberitahukan (batas pesan); lihat audit konsol.` : null);

/** Teks pesan peristiwa keamanan: polos, surel admin tersamar, tanpa kode/token/alasan. Konsol memuat rincian lengkap di audit platform. */
export function buildEventText(e: PlatformEvent, o: { at: Date; consoleBase?: string; suppressed?: number }): string {
  const base = o.consoleBase?.replace(/\/+$/, '');
  const lines: (string | null)[] = [];
  if (e.kind === 'login') {
    lines.push(e.method === 'recovery' ? `⚠️ Login konsol platform memakai KODE PEMULIHAN (sisa ${e.recoveryRemaining})` : '🔐 Login konsol platform', `Admin: ${maskEmail(e.adminEmail)}`, `Metode: ${e.method === 'recovery' ? 'kode pemulihan' : 'TOTP'}`, ipLine(e.ip), `Waktu: ${ts(o.at)}`);
    if (e.method === 'recovery') lines.push('Jika bukan Anda, segera reset MFA admin ini lewat CLI di server (RUNBOOK P18).');
  } else if (e.kind === 'otp_failed') {
    lines.push(`⚠️ Kode TOTP salah di konsol platform (${e.consecutive}x beruntun)`, `Admin: ${maskEmail(e.adminEmail)}`, `Tujuan: ${neutralize(e.purpose, 30)}`, ipLine(e.ip), `Waktu: ${ts(o.at)}`, 'Jika bukan Anda, kata sandi admin mungkin diketahui orang lain.');
  } else if (e.kind === 'locked') {
    lines.push('🚨 Akun admin platform DIKUNCI sementara (kode salah berulang)', `Admin: ${maskEmail(e.adminEmail)}`, `Tujuan: ${neutralize(e.purpose, 30)}`, ipLine(e.ip), `Waktu: ${ts(o.at)}`, 'Jika bukan Anda: ganti kata sandi akun ini dan reset MFA (RUNBOOK P18).');
  } else {
    lines.push(`🛠 Perubahan konsol platform: ${ACTION_LABEL[e.action]}`, `Admin: ${maskEmail(e.adminEmail)}`, e.workspaceName ? `Workspace: ${neutralize(e.workspaceName)}` : null, e.detail ? `Rincian: ${neutralize(e.detail, 160)}` : null, ipLine(e.ip), `Waktu: ${ts(o.at)}`,
      base && e.tenantId ? `Konsol: ${base}/platform/workspaces/${e.tenantId}` : null);
  }
  lines.push(carryLine(o.suppressed));
  return lines.filter((x): x is string => !!x).join('\n');
}

const NOOP: PlatformNotifier = { enabled: false, registrationPending() { /* dinonaktifkan: token/chat belum diisi */ }, platformEvent() { /* dinonaktifkan */ } };

export function createPlatformNotifier(o: NotifierOptions): PlatformNotifier {
  if (!o.token || !o.chatId) return NOOP;
  const post = o.post ?? ((url, body, p) => postJson(url, {}, body, p));
  const now = o.now ?? Date.now;
  const cap = o.maxPerHour ?? 20, timeoutMs = o.timeoutMs ?? 8000, delays = o.retryDelaysMs ?? [0, 5_000, 30_000];
  const url = `https://${TELEGRAM_HOST}/bot${o.token}/sendMessage`;
  const securityOn = o.security !== false;
  const caps: Record<string, number> = { registration: cap, login: 30, otp_failed: 10, locked: 10, change: 60, ...(o.caps ?? {}) };
  const wins = new Map<string, { start: number; sent: number; suppressed: number }>();
  /** Pembatas per kategori per jam: kelebihan dihitung dan disebut pada pesan berikutnya di kategori yang sama. */
  const gate = (cat: string): { ok: boolean; carry: number } => {
    const t = now(); let w = wins.get(cat);
    if (!w || t - w.start >= 3_600_000) { w = { start: t, sent: 0, suppressed: w?.suppressed ?? 0 }; wins.set(cat, w); }
    if (w.sent >= (caps[cat] ?? 20)) { w.suppressed++; return { ok: false, carry: 0 }; }
    w.sent++; const carry = w.suppressed; w.suppressed = 0; return { ok: true, carry };
  };

  async function deliver(text: string, kind: string): Promise<void> {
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
    o.log?.warn({ event: 'platform_notify_failed', kind, statusCode: last?.statusCode ?? null, errorCode: last?.errorCode ?? null }, 'notifikasi pemilik platform gagal dikirim');
  }

  return {
    enabled: true,
    registrationPending(i) {
      try {
        const g = gate('registration'); if (!g.ok) return;
        const text = buildRegistrationText({ ...i, at: new Date(now()), consoleBase: o.dashboardBaseUrl, suppressed: g.carry });
        void deliver(text, 'registration_pending').catch(() => { /* deliver tidak melempar; pengaman terakhir */ });
      } catch { /* tidak boleh menggagalkan pendaftaran */ }
    },
    platformEvent(e) {
      try {
        if (!securityOn || !e) return;
        const g = gate(e.kind); if (!g.ok) return;
        const text = buildEventText(e, { at: new Date(now()), consoleBase: o.dashboardBaseUrl, suppressed: g.carry });
        void deliver(text, `platform_${e.kind}`).catch(() => { /* pengaman terakhir */ });
      } catch { /* notifikasi tidak boleh menggagalkan login atau perubahan */ }
    },
  };
}
