import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import {
  BarChart3,
  Smartphone,
  Key,
  Users,
  Activity,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

type RangeKey = '24h' | '7d' | '30d';

const RANGE_HOURS: Record<RangeKey, number> = {
  '24h': 24,
  '7d': 24 * 7,
  '30d': 24 * 30,
};

const getRangeIso = (range: RangeKey): { from: string; to: string } => {
  const to = new Date();
  const from = new Date(to.getTime() - RANGE_HOURS[range] * 3600_000);
  return { from: from.toISOString(), to: to.toISOString() };
};

export const UsagePage: React.FC = () => {
  usePageMeta(
    'Penggunaan & Kuota',
    'Analisis metrik penggunaan pesan harian, performa per sesi WhatsApp, dan pemakaian kuota workspace Anda.'
  );
  const [groupBy, setGroupBy] = useState<'day' | 'hour'>('day');
  const [range, setRange] = useState<RangeKey>('7d');

  // Summary query
  const {
    data: summary,
    isLoading: loadingSummary,
    error: summaryError,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: ['usage-summary', range],
    queryFn: () => {
      const { from, to } = getRangeIso(range);
      return api.getUsageSummary(from, to);
    },
    refetchInterval: 10000,
  });

  // Time-series messages query
  const {
    data: messageBuckets = [],
    isLoading: loadingBuckets,
    error: bucketsError,
    refetch: refetchBuckets,
  } = useQuery({
    queryKey: ['usage-messages', groupBy, range],
    queryFn: () => {
      const { from, to } = getRangeIso(range);
      return api.getUsageMessages(from, to, groupBy, 'Asia/Jakarta');
    },
    refetchInterval: 10000,
  });

  // Per-session usage query
  const {
    data: sessionStats = [],
    error: sessionsError,
    refetch: refetchSessionStats,
  } = useQuery({
    queryKey: ['usage-sessions', range],
    queryFn: () => {
      const { from, to } = getRangeIso(range);
      return api.getUsageSessions(from, to);
    },
    refetchInterval: 10000,
  });

  if (loadingSummary && loadingBuckets) {
    return <LoadingState message="Memuat analitik penggunaan..." />;
  }

  if (summaryError) {
    return (
      <ErrorState
        message={(summaryError as Error).message}
        onRetry={() => {
          refetchSummary();
          refetchBuckets();
          refetchSessionStats();
        }}
      />
    );
  }

  const quotas = summary?.quotas;
  const messagesSummary = summary?.messages;
  const incomingSummary = summary?.incoming;

  // Max value across outgoing & incoming buckets for relative scaling in chart
  const maxBucketCount = Math.max(
    ...messageBuckets.map((b) => Math.max(b.total, b.incoming ?? 0)),
    1
  );

  const handleGroupByChange = (next: 'day' | 'hour') => {
    setGroupBy(next);
    if (next === 'hour' && range === '30d') {
      setRange('7d');
    }
  };

  const handleRangeChange = (next: RangeKey) => {
    setRange(next);
    if (next === '30d' && groupBy === 'hour') {
      setGroupBy('day');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Analitik & Penggunaan
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Statistik kuota tenant, volume pesan WhatsApp, dan performa perangkat aktif.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs self-start sm:self-auto">
          {(
            [
              { key: '24h', label: '24 Jam' },
              { key: '7d', label: '7 Hari' },
              { key: '30d', label: '30 Hari' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => handleRangeChange(item.key)}
              className={`px-3 py-1.5 rounded-md font-medium transition cursor-pointer ${
                range === item.key
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quota Progress Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Sesi */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Sesi WhatsApp</span>
            <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {quotas?.sessions?.used ?? 0}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500">/ {quotas?.sessions?.max ?? 0} kuota</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-emerald-500 h-full rounded-full transition-all"
              style={{
                width: `${Math.min(
                  100,
                  ((quotas?.sessions?.used ?? 0) / Math.max(1, quotas?.sessions?.max ?? 1)) * 100
                )}%`,
              }}
            />
          </div>
        </div>

        {/* API Keys */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">API Keys</span>
            <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {quotas?.api_keys?.used ?? 0}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500">/ {quotas?.api_keys?.max ?? 0} kuota</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-blue-500 h-full rounded-full transition-all"
              style={{
                width: `${Math.min(
                  100,
                  ((quotas?.api_keys?.used ?? 0) / Math.max(1, quotas?.api_keys?.max ?? 1)) * 100
                )}%`,
              }}
            />
          </div>
        </div>

        {/* Members */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Anggota Tim</span>
            <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {quotas?.members?.used ?? 0}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500">/ {quotas?.members?.max ?? 0} kuota</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-purple-500 h-full rounded-full transition-all"
              style={{
                width: `${Math.min(
                  100,
                  ((quotas?.members?.used ?? 0) / Math.max(1, quotas?.members?.max ?? 1)) * 100
                )}%`,
              }}
            />
          </div>
        </div>

        {/* Rate Limit */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Throughput Rate</span>
            <Activity className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {quotas?.messages_per_minute ?? 60}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500">msg / menit</span>
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">Batas kecepatan antrean keluar</p>
        </div>
      </div>

      {/* Messages Time Series Bar Chart */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <BarChart3 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="font-semibold text-slate-900 dark:text-white">Aktivitas Volume Pesan</h2>
            <span className="text-xs text-slate-400 dark:text-slate-500">(WIB / Asia/Jakarta)</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                Keluar
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-500 inline-block" />
                Masuk
              </span>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950 text-xs">
              <button
                type="button"
                onClick={() => handleGroupByChange('day')}
                className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
                  groupBy === 'day'
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                Harian
              </button>
              <button
                type="button"
                onClick={() => handleGroupByChange('hour')}
                className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
                  groupBy === 'hour'
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                Per Jam
              </button>
            </div>
          </div>
        </div>

        {bucketsError ? (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{(bucketsError as Error).message || 'Gagal memuat grafik volume pesan.'}</span>
            </div>
            <button
              type="button"
              onClick={() => refetchBuckets()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Coba lagi</span>
            </button>
          </div>
        ) : messageBuckets.length === 0 ? (
          <div className="py-12 text-center text-slate-400 dark:text-slate-500 text-xs border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            Belum ada data rekaman pesan dalam rentang waktu ini.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-end gap-1.5 sm:gap-2 h-56 pt-12 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto">
              {messageBuckets.map((bucket, idx) => {
                const outgoingCount = bucket.total ?? 0;
                const incomingCount = bucket.incoming ?? 0;
                const outHeight =
                  outgoingCount > 0 ? Math.max(6, (outgoingCount / maxBucketCount) * 100) : 0;
                const inHeight =
                  incomingCount > 0 ? Math.max(6, (incomingCount / maxBucketCount) * 100) : 0;
                const dt = new Date(bucket.bucket);
                const label =
                  groupBy === 'hour'
                    ? dt.toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : dt.toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                      });

                return (
                  <div
                    key={bucket.bucket || idx}
                    className="h-full flex-1 min-w-[36px] flex flex-col items-center justify-end gap-1.5 group relative"
                  >
                    {/* Tooltip on hover */}
                    <div className="absolute -top-10 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 bg-slate-900 dark:bg-slate-800 text-white text-[10px] px-2 py-1 rounded whitespace-nowrap pointer-events-none transition z-10 shadow-lg border border-slate-700">
                      {label}: {outgoingCount} keluar ({bucket.sent} terkirim, {bucket.failed} gagal) • {incomingCount} masuk
                    </div>

                    <div className="w-full flex-1 min-h-0 flex items-end justify-center gap-0.5 px-0.5">
                      {outHeight > 0 ? (
                        <div
                          className="flex-1 max-w-[18px] bg-emerald-500 hover:bg-emerald-600 rounded-t transition-all"
                          style={{ height: `${outHeight}%` }}
                          title={`Keluar: ${outgoingCount}`}
                        />
                      ) : (
                        <div className="flex-1 max-w-[18px] h-0.5 bg-slate-200 dark:bg-slate-800 rounded-full" />
                      )}
                      {inHeight > 0 ? (
                        <div
                          className="flex-1 max-w-[18px] bg-sky-500 hover:bg-sky-600 rounded-t transition-all"
                          style={{ height: `${inHeight}%` }}
                          title={`Masuk: ${incomingCount}`}
                        />
                      ) : (
                        <div className="flex-1 max-w-[18px] h-0.5 bg-slate-200 dark:bg-slate-800 rounded-full" />
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate max-w-full font-mono">
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
              <span>
                Keluar: <strong className="text-slate-800 dark:text-slate-200">{messagesSummary ? messagesSummary.total : 0}</strong>{' '}
                • Masuk: <strong className="text-slate-800 dark:text-slate-200">{incomingSummary ? incomingSummary.total : 0}</strong>
              </span>
              <span>
                Terkirim: {messagesSummary ? messagesSummary.sent : 0} | Gagal:{' '}
                {messagesSummary ? messagesSummary.failed : 0}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Per-Session Usage Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <h2 className="font-semibold text-slate-900 dark:text-white">Performa Perangkat Sesi</h2>
        </div>

        {sessionsError ? (
          <div className="p-6 text-xs text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
            <span>{(sessionsError as Error).message || 'Gagal memuat performa sesi.'}</span>
            <button
              type="button"
              onClick={() => refetchSessionStats()}
              className="px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800 font-semibold cursor-pointer"
            >
              Coba lagi
            </button>
          </div>
        ) : sessionStats.length === 0 ? (
          <div className="p-8 text-center text-slate-400 dark:text-slate-500 text-xs">
            Belum ada data sesi untuk dianalisis.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-3">Sesi / Nama</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Pesan Keluar</th>
                  <th className="px-6 py-3">Pesan Masuk</th>
                  <th className="px-6 py-3">Pesan Gagal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessionStats.map((stat) => (
                  <tr key={stat.session_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-white">
                      {stat.session_name || stat.session_id.slice(0, 8)}
                    </td>
                    <td className="px-6 py-3.5 font-semibold text-slate-800 dark:text-slate-200">
                      {stat.status}
                    </td>
                    <td className="px-6 py-3.5 text-emerald-600 dark:text-emerald-400 font-medium">
                      {stat.outgoing.toLocaleString()}
                    </td>
                    <td className="px-6 py-3.5 text-sky-600 dark:text-sky-400 font-medium">
                      {stat.incoming.toLocaleString()}
                    </td>
                    <td className="px-6 py-3.5 text-rose-500 dark:text-rose-400 font-medium">
                      {stat.failed.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};