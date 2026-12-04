import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { platformApi, PlatformWorkspaceSummary } from '../../services/platformApi';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  Building2,
  Search,
  Filter,
  ArrowRight,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
} from 'lucide-react';

export const PlatformWorkspacesPage: React.FC = () => {
  usePageMeta(
    'Daftar Workspace Platform',
    'Pantau seluruh tenant pelanggan, tinjau pendaftaran baru, dan kelola status operasional workspace WAZAP.'
  );
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'DELETED' | 'REJECTED' | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const { data: pendingData } = useQuery({
    queryKey: ['platform-workspaces-pending-count'],
    queryFn: () => platformApi.listWorkspaces({ status: 'PENDING', page_size: 1 }),
    refetchInterval: 15000,
  });
  const pendingCount = pendingData?.meta?.total ?? 0;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['platform-workspaces', { q, status, page, pageSize }],
    queryFn: () =>
      platformApi.listWorkspaces({
        q: q.trim() || undefined,
        status: status === 'ALL' ? 'ALL' : status,
        page,
        page_size: pageSize,
      }),
  });

  const items: PlatformWorkspaceSummary[] = data?.items || [];
  const total = data?.meta?.total ?? items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-purple-600 dark:text-purple-400" />
            <span>Manajemen Workspace Pelanggan</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Pantau seluruh tenant, alokasi batas kuota, dan status operasional sistem.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setStatus('PENDING');
                setPage(1);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 rounded-xl text-xs font-bold hover:bg-amber-500/25 transition cursor-pointer"
              title="Klik untuk menyaring pendaftaran workspace yang menunggu persetujuan"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              <span>{pendingCount} Menunggu Persetujuan</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition self-start sm:self-auto disabled:opacity-50 shadow-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-purple-600 dark:text-purple-400' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col sm:flex-row items-center gap-3 shadow-xs">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari berdasarkan nama workspace, slug, atau email owner..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-purple-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-600 dark:text-slate-400">
            <Filter className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as any);
                setPage(1);
              }}
              className="bg-transparent text-xs text-slate-900 dark:text-white focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="dark:bg-slate-900">Semua Status</option>
              <option value="PENDING" className="dark:bg-slate-900">Menunggu persetujuan (PENDING)</option>
              <option value="ACTIVE" className="dark:bg-slate-900">Aktif (ACTIVE)</option>
              <option value="SUSPENDED" className="dark:bg-slate-900">Ditangguhkan (SUSPENDED)</option>
              <option value="REJECTED" className="dark:bg-slate-900">Ditolak (REJECTED)</option>
              <option value="DELETED" className="dark:bg-slate-900">Dihapus (DELETED)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        {isLoading ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto text-purple-600 dark:text-purple-400 mb-2" />
            <span>Memuat data workspace...</span>
          </div>
        ) : isError ? (
          <div className="p-8 text-center text-rose-500 text-xs flex items-center justify-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{(error as Error)?.message || 'Gagal memuat daftar workspace.'}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs">
            Tidak ada workspace yang sesuai dengan kriteria pencarian.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Workspace</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Owner</th>
                  <th className="py-3 px-4 text-center">Sesi WA</th>
                  <th className="py-3 px-4 text-center">Kunci API</th>
                  <th className="py-3 px-4 text-center">Anggota</th>
                  <th className="py-3 px-4 text-center">Rate Limit</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                {items.map((ws) => (
                  <tr key={ws.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4 font-sans">
                      <div className="font-bold text-slate-900 dark:text-white text-xs">{ws.name}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono mt-0.5">{ws.slug}</div>
                    </td>
                    <td className="py-3.5 px-4 font-sans">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          ws.status === 'PENDING'
                            ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800'
                            : ws.status === 'ACTIVE'
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                            : ws.status === 'SUSPENDED'
                            ? 'bg-orange-50 dark:bg-orange-950 text-orange-700 dark:text-orange-400 border border-orange-200 dark:border-orange-800'
                            : ws.status === 'REJECTED'
                            ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                            : ws.status === 'DELETED'
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {ws.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-sans text-slate-700 dark:text-slate-300 text-xs">
                      {ws.owners && ws.owners.length > 0 ? (
                        <div className="space-y-0.5">
                          {ws.owners.map((ownerEmail, idx) => (
                            <div key={idx} className="truncate max-w-[200px]" title={ownerEmail}>
                              {ownerEmail}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-600">-</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs">
                      <span className="text-purple-600 dark:text-purple-400 font-bold">{ws.used?.sessions ?? 0}</span>
                      <span className="text-slate-400 dark:text-slate-600"> / {ws.limits?.max_sessions ?? '—'}</span>
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs">
                      <span className="text-purple-600 dark:text-purple-400 font-bold">{ws.used?.api_keys ?? 0}</span>
                      <span className="text-slate-400 dark:text-slate-600"> / {ws.limits?.max_api_keys ?? '—'}</span>
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs">
                      <span className="text-purple-600 dark:text-purple-400 font-bold">{ws.used?.members ?? 0}</span>
                      <span className="text-slate-400 dark:text-slate-600"> / {ws.limits?.max_members ?? '—'}</span>
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      {ws.limits?.messages_per_minute ?? '—'} msg/m
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans">
                      <Link
                        to={`/platform/workspaces/${ws.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-purple-50 dark:bg-purple-600/20 hover:bg-purple-100 dark:hover:bg-purple-600/30 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-500/40 rounded-lg text-xs font-semibold transition"
                      >
                        <span>Kelola</span>
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <span>
            Halaman <strong className="text-slate-900 dark:text-white">{page}</strong> dari <strong className="text-slate-900 dark:text-white">{totalPages}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
