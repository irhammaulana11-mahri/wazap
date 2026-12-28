import React, { useEffect, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';

interface Props {
  campaignName: string;
  quietHours: { enabled: boolean; start: string; end: string; timezone: string };
  busy: boolean;
  onClose: () => void;
  /** Dipanggil dengan waktu ISO-8601 UTC. */
  onSubmit: (isoUtc: string) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Nilai `datetime-local` (waktu lokal perangkat) untuk sebuah Date. */
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Modal "Jadwalkan kampanye" (ADR-070): pilih tanggal dan jam mulai; jam operasional kampanye tetap berlaku di atasnya. */
export const ScheduleModal: React.FC<Props> = ({ campaignName, quietHours, busy, onClose, onSubmit }) => {
  const [value, setValue] = useState(() => toLocalInput(new Date(Date.now() + 3600_000)));
  const [error, setError] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const when = new Date(value);
    if (Number.isNaN(when.getTime())) return setError('Pilih tanggal dan jam yang valid.');
    const ahead = when.getTime() - Date.now();
    if (ahead < 90_000) return setError('Waktu jadwal harus paling cepat 2 menit dari sekarang.');
    if (ahead > 59 * 86400_000) return setError('Waktu jadwal paling jauh 59 hari ke depan.');
    setError('');
    onSubmit(when.toISOString());
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={onClose} />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-title"
        onSubmit={submit}
        className="relative z-10 w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="shrink-0 p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 id="schedule-title" className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
            <CalendarClock className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="truncate">Jadwalkan &ldquo;{campaignName}&rdquo;</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Tutup" className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">{error}</div>
          )}
          <div className="space-y-1">
            <label htmlFor="schedule-at" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Mulai pada (waktu perangkat Anda)
            </label>
            <input
              id="schedule-at"
              type="datetime-local"
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {quietHours.enabled
              ? `Jam operasional kampanye tetap berlaku: pesan hanya dikirim pukul ${quietHours.start}–${quietHours.end} (${quietHours.timezone}). Bila jadwal jatuh di luar jam itu, pengiriman menunggu jam berikutnya.`
              : 'Jam operasional kampanye nonaktif: pengiriman berjalan sejak waktu jadwal.'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Kampanye yang terjadwal tidak dapat diubah; batalkan jadwal lebih dulu bila perlu mengubahnya.
          </p>
        </div>
        <div className="shrink-0 p-4 border-t border-slate-100 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            Batal
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer">
            {busy ? 'Menjadwalkan...' : 'Jadwalkan'}
          </button>
        </div>
      </form>
    </div>
  );
};
