export type MediaKind = 'image' | 'video' | 'audio' | 'document';
/** SATU-SATUNYA daftar jenis yang dapat dihasilkan `sniffMedia` (dipakai juga dokumentasi OpenAPI untuk Content-Type unduhan; tes menjaga kesamaannya). */
export const MEDIA_MIMETYPES = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/quicktime', 'video/3gpp', 'video/mp4', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/amr', 'audio/mpeg', 'audio/aac',
  'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint', 'text/csv', 'text/plain',
] as const;
export interface Sniffed { kind: MediaKind; mimetype: string }

const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('latin1');
const ext = (filename: string) => (/\.([A-Za-z0-9]{1,5})$/.exec(filename)?.[1] ?? '').toLowerCase();

/**
 * Jenis berkas ditentukan dari ISI (tanda tangan byte), BUKAN dari Content-Type atau ekstensi yang dikirim klien; klien tidak dapat menyamarkan HTML/SVG/skrip/program
 * sebagai gambar atau dokumen. Daftar putih sempit: gambar (jpeg, png, webp, gif), video (mp4, 3gpp, quicktime), audio (ogg, mp3, aac, m4a, wav, amr), dan dokumen
 * (pdf, doc/docx, xls/xlsx, ppt/pptx, txt, csv). Selain itu null (ditolak 415). Dokumen OOXML/OLE dan teks juga mensyaratkan ekstensi yang sesuai karena isinya tidak
 * dapat dibedakan hanya dari byte awal (zip dan OLE dipakai banyak format).
 */
export function sniffMedia(b: Buffer, filename: string): Sniffed | null {
  if (b.length < 4) return null;
  // ---- gambar
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', mimetype: 'image/jpeg' };
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { kind: 'image', mimetype: 'image/png' };
  if (b.length >= 6 && /^GIF8[79]a$/.test(ascii(b, 0, 6))) return { kind: 'image', mimetype: 'image/gif' };
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { kind: 'image', mimetype: 'image/webp' };
  // ---- kontainer ISO base media (mp4, 3gp, mov, m4a): "ftyp" + brand
  if (b.length >= 12 && ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (brand === 'qt  ') return { kind: 'video', mimetype: 'video/quicktime' };
    if (brand.startsWith('3gp') || brand.startsWith('3g2')) return { kind: 'video', mimetype: 'video/3gpp' };
    if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') return { kind: 'audio', mimetype: 'audio/mp4' };
    if (/^(isom|iso2|mp41|mp42|avc1|dash|MSNV|mmp4|f4v )/.test(brand)) return { kind: 'video', mimetype: 'video/mp4' };
    return null;
  }
  // ---- audio
  if (ascii(b, 0, 4) === 'OggS') return { kind: 'audio', mimetype: 'audio/ogg' };
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return { kind: 'audio', mimetype: 'audio/wav' };
  if (b.length >= 5 && ascii(b, 0, 5) === '#!AMR') return { kind: 'audio', mimetype: 'audio/amr' };
  if (ascii(b, 0, 3) === 'ID3') return { kind: 'audio', mimetype: 'audio/mpeg' };
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return { kind: 'audio', mimetype: ((b[1]! >> 1) & 3) === 0 ? 'audio/aac' : 'audio/mpeg' };   // sinkron MPEG; layer 00 = ADTS AAC
  // ---- dokumen
  if (b.length >= 5 && ascii(b, 0, 5) === '%PDF-') return { kind: 'document', mimetype: 'application/pdf' };
  const e = ext(filename);
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    const m: Record<string, string> = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    return m[e] ? { kind: 'document', mimetype: m[e]! } : null;   // zip polos/apk/jar tidak diterima
  }
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1 && b[6] === 0x1a && b[7] === 0xe1) {
    const m: Record<string, string> = { doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint' };
    return m[e] ? { kind: 'document', mimetype: m[e]! } : null;
  }
  if (e === 'txt' || e === 'csv') {
    if (b.includes(0)) return null;                                  // biner berkedok teks
    try { new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return null; }
    const head = b.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
    if (/^(<!doctype html|<html|<script|<svg|<\?xml|#!)/.test(head)) return null;   // HTML/SVG/skrip berkedok teks
    return { kind: 'document', mimetype: e === 'csv' ? 'text/csv' : 'text/plain' };
  }
  return null;
}

/** Nama berkas tampilan: tanpa path, karakter kontrol/arah, dan pemisah; 1 sampai 200 karakter. null bila kosong setelah dibersihkan. */
export function cleanFilename(raw: string): string | null {
  const base = String(raw).split(/[\\/]/).pop() ?? '';
  const t = base.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '_').replace(/^\.+/, '').trim();
  return t ? t.slice(0, 200) : null;
}
