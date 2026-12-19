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
  const s = raw.trim();
  if (!/^[+\d][\d\s\-().]*$/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8') && !s.startsWith('+')) d = '62' + d;
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

export interface ParsedRecipient { phone: string; name: string | null }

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
