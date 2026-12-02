import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { WebhookItem, WebhookDelivery } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import {
  X,
  RefreshCw,
  RotateCw,
  Copy,
  Check,
  AlertCircle,
  Clock,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  Info,
  History,
} from 'lucide-react';

interface WebhookDeliveriesDrawerProps {
  webhook: WebhookItem;
  initialStatus?: 'PENDING' | 'DELIVERED' | 'DEAD' | '';
  onClose: () => void;
}

function getFriendlyErrorExplanation(errorCode: string | null): string | null {
  if (!errorCode) return null;
  const upper = errorCode.toUpperCase();
  if (upper === 'HTTP_ERROR') {
    return 'Penerima menjawab non-2xx atau mengalihkan (redirect tidak diikuti).';
  }
  if (upper === 'ENDPOINT_INACTIVE') {
    return 'Endpoint nonaktif saat percobaan pengiriman.';
  }
  if (upper === 'INTERNAL_URL_BLOCKED' || upper === 'SSRF_BLOCKED') {
    return 'URL internal atau jaringan privat diblokir oleh kebijakan keamanan.';
  }
  if (
    upper.includes('TIMEOUT') ||
    upper.includes('ECONNREFUSED') ||
    upper.includes('ENOTFOUND') ||
    upper.includes('ECONNRESET') ||
    upper.includes('NETWORK')
  ) {
    return 'Penerima tidak terjangkau atau waktu koneksi habis.';
  }
  return null;
}

const DeliveryStatusBadge: React.FC<{ status: WebhookDelivery['status'] }> = ({ status }) => {
  if (status === 'DELIVERED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
        <CheckCircle2 className="w-3 h-3" />
        DELIVERED
      </span>
    );
  }
  if (status === 'PENDING') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
        <Clock className="w-3 h-3" />
        PENDING
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
      <XCircle className="w-3 h-3" />
      DEAD
    </span>
  );
};

export const WebhookDeliveriesDrawer: React.FC<WebhookDeliveriesDrawerProps> = ({
  webhook,
  initialStatus = '',
  onClose,
}) => {
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'DELIVERED' | 'DEAD' | ''>(
    initialStatus
  );
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string | null>(null);
  const [copiedEventId, setCopiedEventId] = useState(false);

  const {
    data: listData,
    isLoading: listLoading,
    isError: listError,
    error: listErrorObj,
    refetch: refetchList,
    isFetching: listFetching,
  } = useQuery({
    queryKey: ['webhook-deliveries', webhook.id, statusFilter, page, pageSize],
    queryFn: () =>
      api.getWebhookDeliveries(webhook.id, {
        status: statusFilter || undefined,
        page,
        pageSize,
      }),
  });

  const {
    data: detailData,
    isLoading: detailLoading,
    isError: detailError,
    error: detailErrorObj,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ['webhook-delivery-detail', webhook.id, selectedDeliveryId],
    queryFn: () => api.getWebhookDelivery(webhook.id, selectedDeliveryId!),
    enabled: !!selectedDeliveryId,
  });

  const replayMutation = useMutation({
    mutationFn: (deliveryId: string) => api.replayWebhookDelivery(webhook.id, deliveryId),
    onSuccess: () => {
      showToast('success', 'Dijadwalkan ulang.');
      queryClient.invalidateQueries({ queryKey: ['webhook-deliveries', webhook.id] });
      if (selectedDeliveryId) {
        queryClient.invalidateQueries({
          queryKey: ['webhook-delivery-detail', webhook.id, selectedDeliveryId],
        });
      }
    },
    onError: (err: any) => {
      if (err?.status === 409 || err?.code === 'INVALID_STATE') {
        showToast(
          'error',
          'Pengiriman masih berjalan atau endpoint nonaktif. Aktifkan endpoint terlebih dahulu sebelum mengirim ulang.'
        );
      } else if (err?.status === 404 || err?.code === 'NOT_FOUND') {
        showToast('info', 'Pengiriman sudah dihapus (riwayat disimpan 30 hari).');
        setSelectedDeliveryId(null);
        queryClient.invalidateQueries({ queryKey: ['webhook-deliveries', webhook.id] });
      } else {
        showToast('error', err?.message || 'Gagal menjadwalkan ulang pengiriman.');
      }
    },
  });

  const handleReplay = async (delivery: WebhookDelivery) => {
    if (delivery.status !== 'DEAD' || replayMutation.isPending) return;
    const ok = await confirm({
      title: 'Kirim Ulang Pengiriman Webhook',
      message:
        'Penerima akan menerima event_id yang sama, jadi penerima harus bersifat idempoten. Lanjutkan kirim ulang?',
      confirmLabel: 'Kirim Ulang',
      cancelLabel: 'Batal',
      variant: 'warning',
    });
    if (!ok) return;
    replayMutation.mutate(delivery.id);
  };

  const handleCopyEventId = async (eventId: string) => {
    try {
      await navigator.clipboard.writeText(eventId);
      setCopiedEventId(true);
      setTimeout(() => setCopiedEventId(false), 2000);
    } catch {
      showToast('error', 'Gagal menyalin otomatis. Silakan salin event_id secara manual.');
    }
  };

  const items = listData?.items || [];
  const meta = listData?.meta;
  const total = meta?.total ?? items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 border-l border-slate-200 dark:border-slate-800 animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/60">
          <div className="flex items-center gap-3 min-w-0">
            {selectedDeliveryId ? (
              <button
                type="button"
                onClick={() => setSelectedDeliveryId(null)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Kembali ke daftar pengiriman"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                <History className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {selectedDeliveryId ? 'Detail Percobaan Pengiriman' : 'Riwayat Pengiriman Webhook'}
              </h2>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {webhook.url}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (selectedDeliveryId ? refetchDetail() : refetchList())}
              disabled={listFetching}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${listFetching ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {selectedDeliveryId ? (
            /* DETAIL VIEW */
            detailLoading ? (
              <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">
                Memuat detail percobaan pengiriman...
              </div>
            ) : detailError ? (
              <div className="p-6 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-2xl text-center space-y-3">
                <p className="text-xs text-rose-700 dark:text-rose-300">
                  {(detailErrorObj as Error)?.message || 'Gagal memuat detail pengiriman.'}
                </p>
                <button
                  type="button"
                  onClick={() => refetchDetail()}
                  className="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Coba Lagi
                </button>
              </div>
            ) : detailData ? (
              <div className="space-y-5">
                {/* Summary Card */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                        {detailData.event}
                      </span>
                      <DeliveryStatusBadge status={detailData.status} />
                    </div>
                    {detailData.status === 'DEAD' && (
                      <button
                        type="button"
                        disabled={replayMutation.isPending}
                        onClick={() => handleReplay(detailData)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCw className={`w-3.5 h-3.5 ${replayMutation.isPending ? 'animate-spin' : ''}`} />
                        <span>{replayMutation.isPending ? 'Menjadwalkan...' : 'Kirim ulang'}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Event ID:</span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <code className="font-mono text-[11px] bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 select-all">
                          {detailData.event_id}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyEventId(detailData.event_id)}
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                          title="Salin event_id"
                        >
                          {copiedEventId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Percobaan:</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {detailData.attempts} / {detailData.max_attempts}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Retention & No-body notice */}
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-200 flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    Riwayat pengiriman disimpan selama 30 hari. Isi body respons penerima tidak disimpan; hanya kode status HTTP, kode galat, dan durasi yang dicatat.
                  </span>
                </div>

                {/* Attempt History Table */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200">
                    Riwayat Percobaan (attempt_history)
                  </div>
                  {detailData.attempt_history && detailData.attempt_history.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                        <thead className="bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2.5 px-3">#</th>
                            <th className="py-2.5 px-3">Waktu Mulai</th>
                            <th className="py-2.5 px-3">Durasi</th>
                            <th className="py-2.5 px-3">HTTP</th>
                            <th className="py-2.5 px-3">Galat</th>
                            <th className="py-2.5 px-3">Hasil</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                          {detailData.attempt_history.map((att) => {
                            const friendly = getFriendlyErrorExplanation(att.error_code);
                            return (
                              <tr key={att.attempt_number}>
                                <td className="py-2.5 px-3 font-mono font-bold">
                                  #{att.attempt_number}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap text-[11px]">
                                  {new Date(att.started_at).toLocaleString('id-ID')}
                                </td>
                                <td className="py-2.5 px-3 font-mono">
                                  {att.duration_ms !== null ? `${att.duration_ms} ms` : '-'}
                                </td>
                                <td className="py-2.5 px-3 font-mono">
                                  {att.status_code ?? '-'}
                                </td>
                                <td className="py-2.5 px-3">
                                  {att.error_code ? (
                                    <div>
                                      <code className="font-mono text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                                        {att.error_code}
                                      </code>
                                      {friendly && (
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                          {friendly}
                                        </p>
                                      )}
                                    </div>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px]">
                                  {att.outcome || '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Belum ada catatan percobaan pada pengiriman ini.
                    </div>
                  )}
                </div>
              </div>
            ) : null
          ) : (
            /* LIST VIEW */
            <>
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { value: '', label: 'Semua' },
                      { value: 'PENDING', label: 'PENDING' },
                      { value: 'DELIVERED', label: 'DELIVERED' },
                      { value: 'DEAD', label: 'DEAD' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value || 'ALL'}
                      type="button"
                      onClick={() => {
                        setStatusFilter(opt.value);
                        setPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        statusFilter === opt.value
                          ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Total:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {meta?.total_capped ? `lebih dari ${total}` : total}
                  </strong>
                </div>
              </div>

              {listLoading ? (
                <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">
                  Memuat riwayat pengiriman...
                </div>
              ) : listError ? (
                <div className="p-6 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-2xl text-center space-y-3">
                  <AlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
                  <p className="text-xs text-rose-700 dark:text-rose-300">
                    {(listErrorObj as Error)?.message || 'Gagal memuat riwayat pengiriman.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => refetchList()}
                    className="px-3.5 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                </div>
              ) : items.length === 0 ? (
                <div className="py-14 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                  <History className="w-7 h-7 text-slate-400 mx-auto" />
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Belum ada pengiriman
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Riwayat pengiriman untuk filter ini masih kosong (riwayat disimpan 30 hari).
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-500 dark:text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2.5 px-3">Waktu</th>
                          <th className="py-2.5 px-3">Event</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3 text-center">Percobaan</th>
                          <th className="py-2.5 px-3">HTTP / Galat</th>
                          <th className="py-2.5 px-3">Durasi</th>
                          <th className="py-2.5 px-3 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        {items.map((d) => (
                          <tr
                            key={d.id}
                            onClick={() => setSelectedDeliveryId(d.id)}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition"
                          >
                            <td className="py-3 px-3 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                              {new Date(d.created_at).toLocaleString('id-ID')}
                            </td>
                            <td className="py-3 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                              {d.event}
                            </td>
                            <td className="py-3 px-3">
                              <div className="space-y-1">
                                <DeliveryStatusBadge status={d.status} />
                                {d.status === 'PENDING' && d.next_attempt_at && (
                                  <div className="text-[10px] text-amber-700 dark:text-amber-400 whitespace-nowrap">
                                    Berikutnya: {new Date(d.next_attempt_at).toLocaleTimeString('id-ID')}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center font-mono">
                              {d.attempts}/{d.max_attempts}
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px]">
                              {d.last_status_code ? (
                                <span className="mr-1.5 font-bold">{d.last_status_code}</span>
                              ) : null}
                              {d.last_error_code ? (
                                <span className="text-rose-600 dark:text-rose-400">
                                  {d.last_error_code}
                                </span>
                              ) : !d.last_status_code ? (
                                '-'
                              ) : null}
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px]">
                              {d.last_duration_ms !== null ? `${d.last_duration_ms} ms` : '-'}
                            </td>
                            <td
                              className="py-3 px-3 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {d.status === 'DEAD' ? (
                                <button
                                  type="button"
                                  disabled={replayMutation.isPending}
                                  onClick={() => handleReplay(d)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition disabled:opacity-50 cursor-pointer"
                                >
                                  <RotateCw className="w-3 h-3" />
                                  <span>Kirim ulang</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setSelectedDeliveryId(d.id)}
                                  className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                >
                                  Detail
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Pagination */}
              {total > pageSize && (
                <div className="flex items-center justify-between pt-2 text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Halaman <strong className="text-slate-900 dark:text-white">{page}</strong> dari{' '}
                    <strong className="text-slate-900 dark:text-white">{totalPages}</strong> (
                    {meta?.total_capped ? `lebih dari ${total}` : total} pengiriman)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
