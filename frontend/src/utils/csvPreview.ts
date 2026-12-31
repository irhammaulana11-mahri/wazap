// Pratinjau CSV penerima blasting di peramban (perkiraan). Aturannya sengaja sama dengan parseCsv di backend
// (backend/src/modules/blast/blast.util.ts); tes `blast-csv-preview` menjaga keduanya tetap sejalan. Hitungan resmi tetap dari server.

const csvKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const PHONE_HEADERS = ['phone', 'nomor', 'nohp', 'hp', 'telepon', 'telp', 'whatsapp', 'wa', 'nowa', 'nomorhp', 'nomortelepon', 'phonenumber', 'nomorwhatsapp', 'nowhatsapp', 'whatsappnumber', 'nomorponsel', 'handphone', 'mobile', 'msisdn'];
const NAME_HEADERS = ['name', 'nama', 'namakontak', 'contactname', 'namalengkap', 'fullname'];
const MESSAGE_HEADERS = ['pesan', 'message', 'teks', 'text', 'isipesan', 'isi', 'caption', 'keterangan', 'pesanwa'];
export const MESSAGE_MAX = 4096;

export function normalizePhone(raw: string): string | null {
  const s = raw.trim().replace(/^(\+?\d[\d\s\-()]*)\.0+$/, '$1');
  if (!/^[+\d][\d\s\-().]*$/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8') && !s.startsWith('+')) d = '62' + d;
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

function records(text: string, delimiter: string): { rows: string[][]; broken: boolean } {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === '\n') endRow();
    else if (ch === '\r') { if (text[i + 1] !== '\n') endRow(); }
    else cell += ch;
  }
  if (quoted) return { rows, broken: true };
  if (cell !== '' || row.length) endRow();
  return { rows, broken: false };
}

export interface CsvPreviewRow { phone: string; name: string | null; message: string | null }
export interface CsvPreview {
  /** Baris data tidak kosong (tanpa header). */
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
  withMessage: number;
  /** Nomor sah (unik) yang kolom pesannya kosong atau tidak ada. */
  noMessage: number;
  hasMessageColumn: boolean;
  hasHeader: boolean;
  sample: CsvPreviewRow[];
}

export function previewCsv(text: string): CsvPreview {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r\n|\r|\n/).find((l) => l.trim() !== '') ?? '';
  const count = (d: string) => { let n = 0, q = false; for (const ch of first) { if (ch === '"') q = !q; else if (!q && ch === d) n++; } return n; };
  const delimiter = ([',', ';', '\t'] as const).reduce((best, d) => (count(d) > count(best) ? d : best), ',' as ',' | ';' | '\t');
  const { rows, broken } = records(src, delimiter);
  let phoneIdx = 0, nameIdx = 1, msgIdx = -1, hasHeader = false;
  const head = rows[0]?.map(csvKey) ?? [];
  const hp = head.findIndex((h) => PHONE_HEADERS.includes(h));
  if (hp >= 0) {
    hasHeader = true; phoneIdx = hp;
    nameIdx = head.findIndex((h) => NAME_HEADERS.includes(h));
    msgIdx = head.findIndex((h) => MESSAGE_HEADERS.includes(h));
    rows.shift();
  }
  const seen = new Map<string, boolean>(); // nomor -> sudah punya pesan (server: pesan dari baris pertama yang berisi menang)
  const out: CsvPreview = { total: rows.length, valid: 0, invalid: broken ? 1 : 0, duplicates: 0, withMessage: 0, noMessage: 0, hasMessageColumn: msgIdx >= 0, hasHeader, sample: [] };
  for (const r of rows) {
    const phone = normalizePhone(r[phoneIdx] ?? '');
    if (!phone) { out.invalid++; continue; }
    const message = msgIdx >= 0 ? (r[msgIdx] ?? '').trim() : '';
    if (message.length > MESSAGE_MAX) { out.invalid++; continue; }
    if (seen.has(phone)) {
      out.duplicates++;
      if (message && !seen.get(phone)) { seen.set(phone, true); out.withMessage++; out.noMessage--; }
      continue;
    }
    seen.set(phone, !!message);
    out.valid++;
    if (message) out.withMessage++; else out.noMessage++;
    if (out.sample.length < 5) out.sample.push({ phone, name: (nameIdx >= 0 ? (r[nameIdx] ?? '').trim().slice(0, 120) : '') || null, message: message || null });
  }
  return out;
}
