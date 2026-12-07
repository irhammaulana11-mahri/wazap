import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Users, X } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { GroupItem, Session } from '../../types';

const PAGE_SIZE = 20;

/** Pengaturan grup per sesi: ambil daftar dari WhatsApp lalu aktifkan satu per satu (ADR-067). */
export const GroupsDrawer: React.FC<{ session: Session; onClose: () => void }> = ({ session, onClose }) => {
  const { role } = useAuth();
  const isOwner = role === 'OWNER';
  const { confirm } = useConfirm();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const isConnected = session.status === 'CONNECTED';

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['session-groups', session.id, page],
    queryFn: () => api.getSessionGroups(session.id, page, PAGE_SIZE),
    // Sinkron dikerjakan engine di belakang layar: pantau sampai selesai.
    refetchInterval: (q) => (q.state.data?.meta?.sync_pending ? 2000 : false),
  });
  const groups = data?.data ?? [];
  const meta = data?.meta;
  const totalPages = meta?.total ? Math.ceil(meta.total / PAGE_SIZE) : 1;
  const syncing = !!meta?.sync_pending;

  const sync = useMutation({
    mutationFn: () => api.syncSessionGroups(session.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session-groups', session.id] }),
    onError: (err: Error) => showToast('error', err.message),
  });
  const toggle = useMutation({
    mutationFn: (g: GroupItem) => api.setGroupEnabled(g.id, !g.enabled),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['session-groups', session.id] });
      queryClient.invalidateQueries({ queryKey: ['chats'] });
    },
    onError: (err: Error) => showToast('error', err.message),
  });

  const handleToggle = async (g: GroupItem) => {
    if (!g.enabled) {
      const yes = await confirm({
        title: `Aktifkan grup "${g.name || 'Tanpa nama'}"?`,
        message:
          'Mulai sekarang WAZAP menyimpan pesan grup ini, termasuk nama, nomor, dan isi pesan anggota grup. ' +
          'Pastikan Anda berhak menyimpannya. Pesan sebelum diaktifkan tidak ikut diambil.',
        confirmLabel: 'Aktifkan',
        variant: 'warning',
      });
      if (!yes) return;
    }
    toggle.mutate(g);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Grup WhatsApp" className="relative w-full max-w-md h-full bg-white dark:bg-slate-900 shadow-xl flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" /> Grup WhatsApp
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Sesi: {session.session_name || 'Tanpa Alias'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Hanya pesan dari grup yang aktif yang disimpan. Grup aktif dapat dibaca dan dibalas dengan teks.
          </p>
          {isOwner ? (
            <button
              type="button"
              onClick={() => sync.mutate()}
              disabled={!isConnected || syncing || sync.isPending}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Mengambil daftar...' : 'Ambil daftar grup'}
            </button>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">Hanya Owner yang dapat mengaktifkan grup.</p>
          )}
          {isOwner && !isConnected && <p className="text-xs text-amber-700 dark:text-amber-400">Sambungkan sesi ini untuk mengambil daftar grup.</p>}
          {meta?.sync_error && <p className="text-xs text-rose-600 dark:text-rose-400">Daftar grup gagal diambil dari WhatsApp. Coba lagi.</p>}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {isLoading ? (
            <p className="p-6 text-center text-xs text-slate-400">Memuat grup...</p>
          ) : isError ? (
            <div className="p-6 text-center text-xs text-rose-600 space-y-2">
              <p>{(error as Error).message}</p>
              <button type="button" onClick={() => refetch()} className="underline cursor-pointer">Coba lagi</button>
            </div>
          ) : groups.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">Belum ada grup. Ambil daftar grup dari WhatsApp terlebih dahulu.</p>
          ) : (
            groups.map((g) => (
              <div key={g.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{g.name || 'Tanpa nama'}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {g.participant_count} anggota{g.announce_only ? ' · hanya admin yang mengirim' : ''}
                    {g.left ? ' · sudah keluar' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={g.enabled}
                  aria-label={`${g.enabled ? 'Matikan' : 'Aktifkan'} grup ${g.name || ''}`}
                  onClick={() => handleToggle(g)}
                  disabled={!isOwner || toggle.isPending}
                  className={`relative w-10 h-6 rounded-full shrink-0 transition disabled:opacity-50 cursor-pointer ${g.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${g.enabled ? 'translate-x-4' : ''}`} />
                </button>
              </div>
            ))
          )}
        </div>

        {totalPages > 1 && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} className="px-2 py-1 disabled:opacity-40 cursor-pointer">Sebelumnya</button>
            <span>Halaman {page} dari {totalPages}</span>
            <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages} className="px-2 py-1 disabled:opacity-40 cursor-pointer">Berikutnya</button>
          </div>
        )}
      </div>
    </div>
  );
};
