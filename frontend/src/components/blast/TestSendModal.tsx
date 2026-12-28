import React, { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Send, X } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import type { WhatsAppSession } from '../../types';

interface Props {
  templateId: string;
  templateName: string;
  sessions: WhatsAppSession[];
  onClose: () => void;
}

const PHONE_KEY = 'wazap.blast.testPhone';
const readPhone = () => { try { return localStorage.getItem(PHONE_KEY) ?? ''; } catch { return ''; } };

/** Modal "Kirim uji" (ADR-070): kirim satu pesan template ke nomor sendiri untuk melihat hasil akhirnya sebelum kampanye. */
export const TestSendModal: React.FC<Props> = ({ templateId, templateName, sessions, onClose }) => {
  const { showToast } = useToast();
  const connected = sessions.filter((s) => s.status === 'CONNECTED');
  const [to, setTo] = useState(readPhone);
  const [name, setName] = useState('');
  const [sessionId, setSessionId] = useState(connected[0]?.id ?? '');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const [preview, setPreview] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => api.testSendBlastTemplate(templateId, { to: to.trim(), session_id: sessionId, name: name.trim() || undefined }),
    onSuccess: (r) => {
      try { localStorage.setItem(PHONE_KEY, to.trim()); } catch { /* penyimpanan tidak tersedia: abaikan */ }
      setPreview(r.preview);
      showToast('success', 'Pesan uji diantre. Periksa WhatsApp di nomor tujuan.');
    },
    onError: (err: any) => showToast('error', err?.message || 'Gagal mengirim pesan uji.'),
  });

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={onClose} />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="testsend-title"
        onSubmit={(e) => { e.preventDefault(); if (to.trim() && sessionId) mutation.mutate(); }}
        className="relative z-10 w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="shrink-0 p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 id="testsend-title" className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
            <Send className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="truncate">Kirim uji &ldquo;{templateName}&rdquo;</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Tutup" className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
          {connected.length === 0 ? (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs">
              Tidak ada nomor pengirim yang tersambung. Hubungkan satu sesi WhatsApp terlebih dahulu.
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <label htmlFor="test-to" className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nomor tujuan (nomor Anda sendiri)</label>
                <input id="test-to" type="text" inputMode="tel" required maxLength={32} value={to} onChange={(e) => setTo(e.target.value)} placeholder="0812-3456-7890"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white" />
              </div>
              <div className="space-y-1">
                <label htmlFor="test-name" className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nama untuk {'{{name}}'} (opsional)</label>
                <input id="test-name" type="text" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoh: Budi"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white" />
              </div>
              <div className="space-y-1">
                <label htmlFor="test-session" className="text-xs font-semibold text-slate-700 dark:text-slate-300">Kirim dari nomor</label>
                <select id="test-session" value={sessionId} onChange={(e) => setSessionId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white">
                  {connected.map((s) => (
                    <option key={s.id} value={s.id}>{s.session_name}{s.phone_number ? ` (${s.phone_number})` : ''}</option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Dibatasi 5 kali per 10 menit. Pesan uji memakai nomor pengirim dan dihitung sebagai pesan keluar biasa.</p>
            </>
          )}
          {preview !== null && (
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Isi pesan yang dikirim</div>
              <pre className="whitespace-pre-wrap break-words p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-slate-900 dark:text-slate-100 font-sans">{preview || '(kosong: hanya media)'}</pre>
            </div>
          )}
        </div>
        <div className="shrink-0 p-4 border-t border-slate-100 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">Tutup</button>
          <button type="submit" disabled={mutation.isPending || connected.length === 0} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer">
            {mutation.isPending ? 'Mengirim...' : 'Kirim Uji'}
          </button>
        </div>
      </form>
    </div>
  );
};
