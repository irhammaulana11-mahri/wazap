import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, Film, Image as ImageIcon, Music, RefreshCw, Trash2, UploadCloud } from 'lucide-react';
import type { MediaItem } from '../../types';
import type { CsvPreview } from '../../utils/csvPreview';

interface Props {
  editing: boolean;
  csvName: string;
  csvText: string;
  preview: CsvPreview;
  onFile: (f: File) => void;
  onClear: () => void;
  onDownloadTemplate: () => void;
  mediaId: string;
  onMediaId: (id: string) => void;
  mediaItems: MediaItem[];
  fallbackBody: string;
  onFallbackBody: (v: string) => void;
  /** Pesan peringatan yang menahan tombol Lanjut (baris tanpa pesan, dst.); null bila aman. */
  blocker: string | null;
}

const KIND_ICON: Record<string, React.ElementType> = { image: ImageIcon, video: Film, audio: Music };
const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

const Card: React.FC<{ n: number; title: string; tag: string; children: React.ReactNode }> = ({ n, title, tag, children }) => (
  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
    <header className="flex items-center gap-2">
      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">{n}</span>
      <h4 className="text-xs font-bold text-slate-900 dark:text-white">{title}</h4>
      <span className="ml-auto text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">{tag}</span>
    </header>
    {children}
  </section>
);

/** Langkah 2 mode CSV (ADR-070): unggah CSV dengan pratinjau, media opsional, dan teks cadangan opsional. */
export const CsvContentStep: React.FC<Props> = ({
  editing, csvName, csvText, preview, onFile, onClear, onDownloadTemplate, mediaId, onMediaId, mediaItems, fallbackBody, onFallbackBody, blocker,
}) => {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const hasFile = csvText.trim().length > 0;
  const media = mediaItems.find((m) => m.id === mediaId);
  const MediaIcon = KIND_ICON[media?.kind ?? ''] ?? FileText;

  return (
    <div className="space-y-3">
      {editing ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
          Kampanye mode CSV: penerima, teks per penerima, media, dan teks cadangan tidak dapat diubah. Buat kampanye baru atau duplikat untuk mengganti isi.
        </p>
      ) : (
        <Card n={1} title="Data penerima" tag="Wajib">
          <input
            ref={input}
            id="wiz-csv-main"
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            aria-label="Berkas CSV"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }}
          />
          {!hasFile ? (
            <>
              <div
                role="button"
                tabIndex={0}
                onClick={() => input.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
                className={`flex flex-col items-center justify-center gap-1.5 px-4 py-6 rounded-xl border-2 border-dashed text-center cursor-pointer transition ${
                  drag ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40' : 'border-slate-300 dark:border-slate-700 hover:border-emerald-400'
                }`}
              >
                <UploadCloud className="w-6 h-6 text-emerald-600" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">Tarik berkas CSV ke sini atau <span className="text-emerald-700 dark:text-emerald-400 underline">pilih berkas</span></span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Format .csv, maksimal 700 KB</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="text-left text-slate-500 dark:text-slate-400">
                      <th className="py-1 pr-3 font-semibold">Kolom</th><th className="py-1 pr-3 font-semibold">Isi</th><th className="py-1 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-700 dark:text-slate-300">
                    <tr className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 pr-3 font-mono">nomor</td><td className="py-1 pr-3">Nomor WhatsApp, mis. 081234567890</td><td className="py-1">Wajib</td></tr>
                    <tr className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 pr-3 font-mono">nama</td><td className="py-1 pr-3">Nama penerima, untuk {'{{name}}'}</td><td className="py-1">Opsional</td></tr>
                    <tr className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 pr-3 font-mono">pesan</td><td className="py-1 pr-3">Teks untuk penerima di baris itu</td><td className="py-1">Opsional*</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">*Baris dengan pesan kosong memakai teks cadangan (kartu 3). Variasi {'{a|b}'} dan {'{{name}}'} berlaku di dalam pesan.</p>
              <button type="button" onClick={onDownloadTemplate} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-400 cursor-pointer">
                <Download className="w-3.5 h-3.5" />
                Unduh contoh CSV
              </button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{csvName || 'berkas.csv'}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{fmtSize(new Blob([csvText]).size)} • {preview.total} baris data</div>
                </div>
                <button type="button" onClick={() => input.current?.click()} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <RefreshCw className="w-3 h-3" /> Ganti
                </button>
                <button type="button" onClick={onClear} aria-label="Hapus berkas CSV" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-rose-600 cursor-pointer">
                  <Trash2 className="w-3 h-3" /> Hapus
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">{preview.valid} nomor sah</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">{preview.withMessage} punya pesan</span>
                <span className={`px-2 py-0.5 rounded-full ${preview.noMessage ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>{preview.noMessage} pesan kosong</span>
                {preview.invalid > 0 && <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300">{preview.invalid} tidak valid</span>}
                {preview.duplicates > 0 && <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">{preview.duplicates} duplikat</span>}
              </div>

              {preview.valid > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-[11px] border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 text-left text-slate-500 dark:text-slate-400">
                      <tr><th className="px-2.5 py-1.5 font-semibold">Nomor</th><th className="px-2.5 py-1.5 font-semibold">Nama</th><th className="px-2.5 py-1.5 font-semibold">Pesan</th></tr>
                    </thead>
                    <tbody className="text-slate-800 dark:text-slate-200">
                      {preview.sample.map((r) => (
                        <tr key={r.phone} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">{r.phone}</td>
                          <td className="px-2.5 py-1.5">{r.name || <span className="text-slate-400">-</span>}</td>
                          <td className="px-2.5 py-1.5">{r.message ? short(r.message.replace(/\s+/g, ' '), 60) : <span className="text-slate-400 italic">kosong (pakai teks cadangan)</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.valid > preview.sample.length && (
                    <p className="px-2.5 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">Menampilkan {preview.sample.length} dari {preview.valid} nomor. Angka ini perkiraan; hitungan resmi tampil setelah kampanye dibuat.</p>
                  )}
                </div>
              )}

              {blocker ? (
                <p role="alert" className="flex items-start gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                  <span>{blocker}</span>
                </p>
              ) : (
                preview.valid > 0 && (
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Data siap dipakai.
                  </p>
                )
              )}
            </>
          )}
        </Card>
      )}

      <Card n={2} title="Media untuk semua penerima" tag="Opsional">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"><MediaIcon className="w-4 h-4" /></span>
          <select
            id="wiz-media"
            aria-label="Media untuk semua penerima"
            value={mediaId}
            disabled={editing}
            onChange={(e) => onMediaId(e.target.value)}
            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white disabled:opacity-60"
          >
            <option value="">Tanpa media (hanya teks)</option>
            {mediaItems.map((m) => (
              <option key={m.id} value={m.id}>{m.filename} ({m.kind})</option>
            ))}
          </select>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {media ? `${media.filename} • ${fmtSize(media.size_bytes)}. Dikirim ke semua penerima; teks dari kolom pesan menjadi keterangannya.` : 'Dipilih dari Pustaka Media. Bila dipakai, dikirim ke semua penerima dan teks dari kolom pesan menjadi keterangannya.'}
        </p>
        {mediaItems.length === 0 && <p className="text-[11px] text-amber-700 dark:text-amber-400">Pustaka Media masih kosong. Unggah berkas di menu Pustaka Media bila ingin menyertakan media.</p>}
      </Card>

      <Card n={3} title="Teks cadangan" tag="Opsional">
        <textarea
          id="wiz-fallback"
          aria-label="Teks cadangan"
          rows={3}
          maxLength={4096}
          value={fallbackBody}
          disabled={editing}
          onChange={(e) => onFallbackBody(e.target.value)}
          placeholder="Dipakai untuk baris yang kolom pesannya kosong"
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white disabled:opacity-60"
        />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={editing}
            onClick={() => onFallbackBody(`${fallbackBody}${fallbackBody && !/\s$/.test(fallbackBody) ? ' ' : ''}{{name}}`.slice(0, 4096))}
            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-60 cursor-pointer"
          >
            Sisipkan {'{{name}}'}
          </button>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{fallbackBody.length}/4096</span>
        </div>
      </Card>
    </div>
  );
};
