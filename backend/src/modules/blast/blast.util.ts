/** Fungsi murni blasting (tanpa I/O): jendela jam kirim, nomor, impor penerima manual, render template. */

/** Jam dan menit lokal di zona waktu IANA sebagai "HH:MM". */
export function localHm(now: Date, tz: string): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  return `${p.find((x) => x.type === 'hour')!.value}:${p.find((x) => x.type === 'minute')!.value}`;
}

/** Tanggal lokal "YYYY-MM-DD" di zona waktu (kunci hari untuk batas harian per sesi). */
export function dayKey(now: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Apakah sekarang berada di jendela [start, end). Jendela yang melewati tengah malam (mis. 20:00-06:00) didukung. */
export function inSendWindow(now: Date, o: { quiet_hours_enabled: boolean; send_window_start: string; send_window_end: string; timezone: string }): boolean {
  if (!o.quiet_hours_enabled) return true;
  const t = localHm(now, o.timezone), s = o.send_window_start, e = o.send_window_end;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

/** Nomor ke digit internasional tanpa "+": "0812-3456-7890" -> "6281234567890"; "8123..." -> "62 8123..."; null bila bukan nomor (8-15 digit). */
export function normalizePhone(raw: string): string | null {
  const s = raw.trim().replace(/^(\+?\d[\d\s\-()]*)\.0+$/, '$1'); // nomor tersimpan sebagai angka di spreadsheet: 6281...0.0
  if (!/^[+\d][\d\s\-().]*$/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8') && !s.startsWith('+')) d = '62' + d;
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

export interface ParsedRecipient { phone: string; name: string | null; /** Teks pesan khusus penerima ini (kolom `pesan` CSV); null = pakai teks template. */ message?: string | null }

/**
 * Teks tempel -> penerima. Satu penerima per baris: `nomor` atau `nomor,nama` (pemisah nama: koma, titik koma, tab). Baris berisi beberapa
 * nomor yang dipisah koma/titik koma (semua token berupa nomor) dianggap beberapa penerima tanpa nama. Baris yang bukan nomor dihitung tidak valid.
 */
export function parseManual(text: string): { items: ParsedRecipient[]; invalid: number } {
  const items: ParsedRecipient[] = []; let invalid = 0;
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    const tokens = l.split(/[,;\t]/).map((x) => x.trim()).filter(Boolean);
    if (tokens.length > 1 && tokens.every((x) => normalizePhone(x))) { for (const x of tokens) items.push({ phone: normalizePhone(x)!, name: null }); continue; }
    const phone = normalizePhone(tokens[0] ?? '');
    if (!phone) { invalid++; continue; }
    items.push({ phone, name: tokens.slice(1).join(' ').trim().slice(0, 120) || null });
  }
  return { items, invalid };
}

/** Isi variabel {{name}} dan {{phone}} (huruf besar-kecil dan spasi dalam kurung diabaikan). Nama kosong: spasi ganda dan spasi sebelum tanda baca dirapikan. */
export function renderTemplate(body: string, v: { name: string | null; phone: string }): string {
  const out = body.replace(/\{\{\s*name\s*\}\}/gi, v.name ?? '').replace(/\{\{\s*phone\s*\}\}/gi, v.phone);
  return (v.name ? out : out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([,.!?;:])/g, '$1')).trim();
}

/** Variabel `{{...}}` disembunyikan sementara agar boleh berada di dalam pilihan spintax (`{Halo {{name}}|Hai}`), lalu dikembalikan utuh. */
function protectVars(body: string): { text: string; restore: (s: string) => string } {
  const saved: string[] = [];
  const text = body.replace(/\{\{[^{}]*\}\}/g, (m) => { saved.push(m); return `\u0001${saved.length - 1}\u0002`; });
  return { text, restore: (s) => s.replace(/\u0001(\d+)\u0002/g, (_m, i: string) => saved[Number(i)] ?? '') };
}

/** Grup spintax: `{a|b|c}` (kurung tunggal, minimal satu `|`, tanpa kurung di dalam); `{{...}}` bukan spintax. */
const SPINTAX = /(?<!\{)\{([^{}]*\|[^{}]*)\}(?!\})/g;

/** Ganti tiap grup spintax dengan satu alternatif acak. Grup yang tak seimbang dibiarkan; bila ada alternatif kosong terpilih, spasi dirapikan. */
export function expandSpintax(body: string, rnd: (n: number) => number): string {
  let emptied = false;
  const { text, restore } = protectVars(body);
  const out = restore(text.replace(SPINTAX, (_m, inner: string) => {
    const options = inner.split('|');
    const pick = options[rnd(options.length)] ?? '';
    if (pick === '') emptied = true;
    return pick;
  }));
  return emptied ? out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([,.!?;:])/g, '$1').trim() : out;
}

/** Jumlah grup spintax dan alternatif terbanyak dalam satu grup (untuk membatasi kerumitan). */
export function spintaxStats(body: string): { groups: number; maxOptions: number } {
  let groups = 0, maxOptions = 0;
  for (const m of protectVars(body).text.matchAll(SPINTAX)) { groups++; maxOptions = Math.max(maxOptions, m[1]!.split('|').length); }
  return { groups, maxOptions };
}

export interface ComposeOpts {
  /** Catatan di akhir pesan (mis. cara berhenti), ditambahkan setelah dua baris kosong bila isi pesan tidak kosong. */
  optoutHint?: string | null;
  /** Bilangan bulat acak di [0, n); bila diberikan, spintax `{a|b}` diperluas. */
  rnd?: (n: number) => number;
}

/** Satu-satunya tempat isi pesan blasting disusun (dispatcher dan kirim uji memakai fungsi ini). */
export function composeMessage(tpl: { body: string | null }, rec: { contact_name: string | null; phone: string; message_body?: string | null }, o: ComposeOpts = {}): string {
  const src = rec.message_body?.trim() ? rec.message_body : tpl.body; // teks khusus penerima (CSV) menggantikan teks template; media tetap dari template
  if (!src) return '';
  const body = o.rnd ? expandSpintax(src, o.rnd) : src;
  const text = renderTemplate(body, { name: rec.contact_name, phone: rec.phone });
  const hint = o.optoutHint?.trim();
  return text && hint ? `${text}\n\n${hint}` : text;
}

const KW_EDGE = /^[\s.!?,;:'"“”‘’]+|[\s.!?,;:'"“”‘’]+$/g;
/** Normalisasi kata kunci berhenti: tanpa tanda baca di ujung, spasi ganda dirapatkan, huruf besar. */
export const normalizeKeyword = (s: string): string => s.replace(KW_EDGE, '').replace(/\s+/g, ' ').toUpperCase();

/** Pesan dianggap permintaan berhenti hanya bila isinya SAMA PERSIS dengan salah satu kata kunci (kalimat panjang yang memuat kata itu tidak dihitung). */
export function isOptoutKeyword(text: string | null | undefined, keywords: string[]): boolean {
  if (!text) return false;
  const t = normalizeKeyword(text);
  return t.length > 0 && keywords.some((k) => normalizeKeyword(k) === t);
}

const FORMULA_START = /^[=+\-@\t\r]/;
const csvCell = (v: string): string => {
  // Netralkan rumus spreadsheet (CSV injection): di awal sel dan setelah ; tab atau baris baru di dalam sel (Excel berlokal Indonesia memecah di ;).
  const s = (FORMULA_START.test(v) ? `'${v}` : v).replace(/([;\t\r\n])(?=[=+@]|-(?![\w]))/g, "$1'").replace(/([;\t\r\n])(?=-\d)/g, "$1'");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Baris-baris sel -> teks CSV (CRLF, diawali BOM UTF-8 agar Excel membaca UTF-8). Sel yang diawali = + - @ tab CR diberi awalan `'`. */
export function toCsv(rows: string[][]): string {
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
/** Bagian nama berkas aman dari nama kampanye: huruf kecil a-z0-9 dan tanda hubung; kosong menjadi "kampanye". */
export function csvFilenameSlug(name: string): string {
  return name.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'kampanye';
}

// Nama kolom dibandingkan tanpa huruf besar dan tanda baca ("No. HP" = nohp).
const csvKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const CSV_PHONE_HEADERS = ['phone', 'nomor', 'nohp', 'hp', 'telepon', 'telp', 'whatsapp', 'wa', 'nowa', 'nomorhp', 'nomortelepon', 'phonenumber', 'nomorwhatsapp', 'nowhatsapp', 'whatsappnumber', 'nomorponsel', 'handphone', 'mobile', 'msisdn'];
const CSV_NAME_HEADERS = ['name', 'nama', 'namakontak', 'contactname', 'namalengkap', 'fullname'];
const CSV_MESSAGE_HEADERS = ['pesan', 'message', 'teks', 'text', 'isipesan', 'isi', 'caption', 'keterangan', 'pesanwa'];
export const MESSAGE_MAX = 4096;

/** Pecah teks CSV menjadi baris-baris sel (RFC 4180: kutipan, "" sebagai kutip, baris baru di dalam kutipan). */
function csvRecords(text: string, delimiter: string): { records: string[][]; broken: boolean } {
  const records: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); if (row.some((x) => x.trim() !== '')) records.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === '\n') endRow();
    else if (ch === '\r') { if (text[i + 1] !== '\n') endRow(); } // CR saja (Mac lama) juga akhir baris
    else cell += ch;
  }
  if (quoted) return { records, broken: true }; // kutip tak ditutup: sisa berkas bukan data yang bisa dipercaya
  if (cell !== '' || row.length) endRow();
  return { records, broken: false };
}

/**
 * CSV -> penerima. BOM dibuang; pemisah (`,` `;` tab) dideteksi dari baris pertama di luar kutipan. Baris pertama dianggap header bila ada sel yang
 * cocok dengan nama kolom nomor (phone, nomor, no_hp, hp, telepon, whatsapp, ...); kolom nama dari name/nama. Tanpa header: kolom 1 nomor, kolom 2 nama.
 * Baris tidak kosong yang nomornya tidak valid dihitung `invalid`.
 */
export function parseCsv(text: string): { items: ParsedRecipient[]; invalid: number; delimiter: ',' | ';' | '\t' } {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r\n|\r|\n/).find((l) => l.trim() !== '') ?? '';
  const count = (d: string) => { let n = 0, q = false; for (const ch of first) { if (ch === '"') q = !q; else if (!q && ch === d) n++; } return n; };
  const delimiter = ([',', ';', '\t'] as const).reduce((best, d) => (count(d) > count(best) ? d : best), ',' as ',' | ';' | '\t');
  const { records, broken } = csvRecords(src, delimiter);
  const norm = csvKey;
  let phoneIdx = 0, nameIdx = 1, msgIdx = -1;
  const head = records[0]?.map(norm) ?? [];
  const hp = head.findIndex((h) => CSV_PHONE_HEADERS.includes(h));
  if (hp >= 0) { phoneIdx = hp; nameIdx = head.findIndex((h) => CSV_NAME_HEADERS.includes(h)); msgIdx = head.findIndex((h) => CSV_MESSAGE_HEADERS.includes(h)); records.shift(); }
  const items: ParsedRecipient[] = []; let invalid = broken ? 1 : 0;
  for (const r of records) {
    const phone = normalizePhone(r[phoneIdx] ?? '');
    if (!phone) { invalid++; continue; }
    const name = nameIdx >= 0 ? (r[nameIdx] ?? '').trim().slice(0, 120) : '';
    const message = msgIdx >= 0 ? (r[msgIdx] ?? '').trim() : '';
    if (message.length > MESSAGE_MAX) { invalid++; continue; }
    items.push(msgIdx >= 0 ? { phone, name: name || null, message: message || null } : { phone, name: name || null });
  }
  return { items, invalid, delimiter };
}

/** Batas harian efektif nomor pengirim pada hari ke-`daysSinceFirst` sejak kiriman blasting pertamanya (hari 0 = batas awal), tertahan `max`. */
export function warmupLimit(daysSinceFirst: number, o: { start: number; step: number; max: number }): number {
  return Math.min(o.max, o.start + o.step * Math.max(0, daysSinceFirst));
}

/** Selisih hari kalender antara dua kunci tanggal "YYYY-MM-DD" (sudah dalam zona waktu yang sama). */
export function daysBetweenKeys(fromKey: string, toKey: string): number {
  const ms = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return Math.round((ms(toKey) - ms(fromKey)) / 86_400_000);
}

/** Pilih satu id menurut bobot bulat (0-100). Tanpa bobot = 1; semua 0 = merata. `rnd(n)` mengembalikan bilangan bulat 0..n-1. */
export function pickWeighted(ids: string[], weights: Record<string, number>, rnd: (n: number) => number): string {
  const w = ids.map((id) => Math.max(0, Math.floor(weights[id] ?? 1)));
  const total = w.reduce((a, b) => a + b, 0);
  if (total === 0) return ids[rnd(ids.length)]!;
  let r = rnd(total);
  for (let i = 0; i < ids.length; i++) { if (r < w[i]!) return ids[i]!; r -= w[i]!; }
  return ids[ids.length - 1]!;
}

/** Benarkah template teks ini dapat menghasilkan pesan kosong (semua grup variasi memilih alternatif terpendek dan variabel kosong)? */
export function spintaxCanBeEmpty(body: string): boolean {
  const { text, restore } = protectVars(body);
  const shortest = text.replace(SPINTAX, (_m, inner: string) => (inner.split('|') as string[]).reduce((a, b) => (b.length < a.length ? b : a)));
  return renderTemplate(restore(shortest), { name: null, phone: '' }).trim() === '';
}
