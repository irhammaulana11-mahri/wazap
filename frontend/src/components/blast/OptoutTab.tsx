import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { LoadingState } from '../ui/LoadingState';
import { ErrorState } from '../ui/ErrorState';
import { EmptyState } from '../ui/EmptyState';

const PAGE_SIZE = 25;

/** Tab "Daftar Berhenti": nomor yang tidak boleh dikirimi blasting (ADR-070). Terisi otomatis dari balasan "STOP" dan bisa ditambah manual. */
export const OptoutTab: React.FC<{ isViewer: boolean }> = ({ isViewer }) => {
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [phone, setPhone] = useState('');

  const query = useQuery({
    queryKey: ['blast-optouts', page],
    queryFn: () => api.listBlastOptouts(page, PAGE_SIZE),
  });

  const addMutation = useMutation({
    mutationFn: (p: string) => api.addBlastOptout(p),
    onSuccess: () => {
      setPhone('');
      showToast('success', 'Nomor ditambahkan ke daftar berhenti.');
      queryClient.invalidateQueries({ queryKey: ['blast-optouts'] });
    },
    onError: (err: any) => showToast('error', err?.message || 'Gagal menambah nomor.'),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => api.deleteBlastOptout(id),
    onSuccess: () => {
      showToast('success', 'Nomor dihapus dari daftar berhenti.');
      queryClient.invalidateQueries({ queryKey: ['blast-optouts'] });
    },
    onError: (err: any) => showToast('error', err?.message || 'Gagal menghapus nomor.'),
  });

  const handleRemove = async (id: string, number: string) => {
    if (isViewer) return;
    const ok = await confirm({
      title: `Hapus ${number} dari daftar berhenti?`,
      message: 'Nomor ini dapat dikirimi blasting lagi. Pastikan pemilik nomor memang setuju menerima pesan.',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Kembali',
      variant: 'danger',
    });
    if (ok) removeMutation.mutate(id);
  };

  const items = query.data?.items || [];
  const total = query.data?.meta?.total ?? items.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Menghapus baris terakhir di halaman terakhir: mundur ke halaman yang masih ada, bukan menampilkan "kosong".
  useEffect(() => {
    if (query.data && page > totalPages) setPage(totalPages);
  }, [query.data, page, totalPages]);

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-600 dark:text-slate-400">
        Nomor di sini tidak akan dikirimi blasting. Nomor masuk otomatis saat penerima membalas dengan kata kunci
        berhenti (atur di tab Pengaturan Blasting), atau Anda tambahkan manual.
      </p>

      {!isViewer && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (phone.trim()) addMutation.mutate(phone.trim());
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            inputMode="tel"
            maxLength={32}
            aria-label="Nomor yang akan ditambahkan ke daftar berhenti"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Nomor, contoh 0812-3456-7890"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={addMutation.isPending || !phone.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Tambah Nomor
          </button>
        </form>
      )}

      {query.isLoading ? (
        <LoadingState message="Memuat daftar berhenti..." />
      ) : query.isError ? (
        <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Daftar berhenti masih kosong"
          description="Nomor yang membalas STOP atau Anda tambahkan manual akan muncul di sini dan dilewati oleh semua kampanye."
          icon={<Ban className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((o) => (
            <div key={o.id} className="flex items-center justify-between gap-3 p-3 sm:p-4">
              <div className="min-w-0">
                <div className="text-xs font-bold font-mono text-slate-900 dark:text-white truncate">{o.phone}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {o.source === 'KEYWORD' ? `Membalas "${o.keyword ?? 'STOP'}"` : 'Ditambah manual'} •{' '}
                  {new Date(o.created_at).toLocaleString('id-ID')}
                </div>
              </div>
              {!isViewer && (
                <button
                  type="button"
                  onClick={() => handleRemove(o.id, o.phone)}
                  disabled={removeMutation.isPending}
                  aria-label={`Hapus ${o.phone}`}
                  className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <span>
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-50 cursor-pointer">
              Sebelumnya
            </button>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-50 cursor-pointer">
              Berikutnya
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
