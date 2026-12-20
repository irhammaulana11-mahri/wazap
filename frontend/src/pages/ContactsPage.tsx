import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { ContactSource } from '../types';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import { EmptyState } from '../components/ui/EmptyState';
import { ExportDrawer } from '../components/export/ExportDrawer';
import {
  Users,
  User,
  Search,
  Phone,
  Calendar,
  Send,
  ChevronLeft,
  ChevronRight,
  Download,
} from 'lucide-react';

type SourceFilter = '' | 'chat' | 'group';

const SOURCE_BADGE: Record<
  ContactSource,
  { label: string; className: string }
> = {
  chat: {
    label: 'Chat',
    className:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  group: {
    label: 'Grup',
    className:
      'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  both: {
    label: 'Chat & Grup',
    className:
      'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800',
  },
};

const parseSourceParam = (raw: string | null): SourceFilter =>
  raw === 'chat' || raw === 'group' ? raw : '';

export const ContactsPage: React.FC = () => {
  usePageMeta(
    'Kontak WhatsApp',
    'Lihat daftar kontak WhatsApp dari chat maupun anggota grup yang diaktifkan, lengkap dengan filter asal dan ekspor.'
  );
  const { role } = useAuth();
  const navigate = useNavigate();
  const canExport = role === 'OWNER';
  const [searchParams, setSearchParams] = useSearchParams();
  const sourceFilter: SourceFilter = parseSourceParam(searchParams.get('source'));

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [isExportDrawerOpen, setIsExportDrawerOpen] = useState(false);

  const handleSourceChange = (next: SourceFilter) => {
    setPage(1);
    const params = new URLSearchParams(searchParams);
    if (next) {
      params.set('source', next);
    } else {
      params.delete('source');
    }
    setSearchParams(params, { replace: true });
  };

  const {
    data: contactsResult,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['contacts', { page, pageSize, source: sourceFilter }],
    queryFn: () =>
      api.getContacts(page, pageSize, sourceFilter || undefined),
  });

  const contacts = contactsResult?.data || [];
  const meta = contactsResult?.meta;
  const totalPages =
    meta?.total && meta?.page_size
      ? Math.max(1, Math.ceil(meta.total / meta.page_size))
      : 1;

  const filtered = contacts.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return Boolean(
      (c.name && c.name.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q))
    );
  });

  if (isError) {
    return (
      <ErrorState
        message={(error as Error).message}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Kontak WhatsApp
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Daftar kontak dari percakapan 1:1 dan anggota grup WhatsApp yang diaktifkan.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau nomor..."
              className="pl-9 pr-4 py-2 border border-slate-300 dark:border-slate-800 rounded-lg text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500 focus:outline-none w-full shadow-xs"
            />
          </div>

          {canExport && (
            <button
              type="button"
              onClick={() => setIsExportDrawerOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-semibold transition shadow-xs cursor-pointer whitespace-nowrap"
              title="Ekspor seluruh daftar kontak pelanggan"
            >
              <Download className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>Ekspor Kontak</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Asal Kontak */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1 text-xs"
          role="group"
          aria-label="Filter asal kontak"
        >
          {(
            [
              { value: '', label: 'Semua' },
              { value: 'chat', label: 'Chat' },
              { value: 'group', label: 'Grup' },
            ] as const
          ).map((opt) => {
            const active = sourceFilter === opt.value;
            return (
              <button
                key={opt.value || 'all'}
                type="button"
                onClick={() => handleSourceChange(opt.value)}
                aria-pressed={active}
                className={`px-3.5 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <LoadingState message="Memuat daftar kontak..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={
            sourceFilter === 'group' && !search.trim()
              ? 'Belum ada kontak dari grup'
              : 'Tidak ada kontak ditemukan'
          }
          description={
            sourceFilter === 'group' && !search.trim()
              ? 'Buka menu Koneksi & API -> Grup WhatsApp untuk mengaktifkan grup agar anggotanya tersinkronisasi.'
              : 'Belum ada nomor kontak yang cocok dengan filter atau kueri pencarian Anda.'
          }
          icon={<Users className="w-8 h-8" />}
          actionText={
            sourceFilter === 'group' && !search.trim()
              ? 'Buka Koneksi & API'
              : undefined
          }
          onAction={
            sourceFilter === 'group' && !search.trim()
              ? () => navigate('/connections')
              : undefined
          }
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((c, idx) => {
              const badge = SOURCE_BADGE[c.source || 'chat'] || SOURCE_BADGE.chat;
              const hasPhone = Boolean(c.phone);
              const displayName =
                c.name || (c.source === 'group' ? 'Anggota Grup' : 'Kontak WhatsApp');

              return (
                <div key={c.phone || c.lid || idx} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-center font-bold text-xs shrink-0">
                        {c.name ? (
                          c.name.slice(0, 2).toUpperCase()
                        ) : (
                          <User className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {displayName}
                        </div>
                        {c.phone ? (
                          <div className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                            +{c.phone}
                          </div>
                        ) : (
                          <div className="text-xs italic text-slate-400 dark:text-slate-500">
                            Nomor disembunyikan WhatsApp
                          </div>
                        )}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {c.last_message_at
                        ? `Terakhir: ${new Date(c.last_message_at).toLocaleDateString('id-ID')}`
                        : 'Belum ada pesan'}
                    </span>
                    {hasPhone ? (
                      <Link
                        to="/chats"
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80 rounded-lg text-xs font-semibold whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        Kirim Pesan
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Tidak dapat mengirim pesan karena nomor disembunyikan WhatsApp"
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold whitespace-nowrap opacity-60 cursor-not-allowed"
                      >
                        <Send className="w-3 h-3" />
                        Kirim Pesan
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-3.5">Nama Kontak</th>
                  <th className="px-6 py-3.5">Nomor Telepon</th>
                  <th className="px-6 py-3.5">Asal</th>
                  <th className="px-6 py-3.5">Pesan Terakhir</th>
                  <th className="px-6 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((c, idx) => {
                  const badge = SOURCE_BADGE[c.source || 'chat'] || SOURCE_BADGE.chat;
                  const hasPhone = Boolean(c.phone);
                  const displayName =
                    c.name || (c.source === 'group' ? 'Anggota Grup' : 'Kontak WhatsApp');

                  return (
                    <tr
                      key={c.phone || c.lid || idx}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition"
                    >
                      <td className="px-6 py-4 font-medium text-slate-900 dark:text-white flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-center font-bold text-xs shrink-0">
                          {c.name ? (
                            c.name.slice(0, 2).toUpperCase()
                          ) : (
                            <User className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <span className="font-semibold block">{displayName}</span>
                          <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            {c.chats ? `${c.chats} sesi chat` : ''}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-slate-700 dark:text-slate-300">
                        {c.phone ? (
                          <span className="inline-flex items-center gap-1.5 font-mono">
                            <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                            +{c.phone}
                          </span>
                        ) : (
                          <span className="italic text-slate-400 dark:text-slate-500">
                            Nomor disembunyikan WhatsApp
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-500 dark:text-slate-400">
                        {c.last_message_at ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                            {new Date(c.last_message_at).toLocaleDateString('id-ID')}
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {hasPhone ? (
                          <Link
                            to="/chats"
                            className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/80 border border-emerald-200 dark:border-emerald-800/80 rounded-lg text-xs font-semibold transition"
                          >
                            <Send className="w-3 h-3" />
                            Kirim Pesan
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled
                            title="Tidak dapat mengirim pesan karena nomor disembunyikan WhatsApp"
                            className="inline-flex items-center gap-1 px-3 py-1 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold opacity-60 cursor-not-allowed"
                          >
                            <Send className="w-3 h-3" />
                            Kirim Pesan
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {meta && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-2">
                <span>Tampilkan:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
                <span>kontak per halaman</span>
                <span className="text-slate-300 dark:text-slate-600 mx-1">•</span>
                <span>
                  Halaman {meta.page || 1} dari {totalPages} ({meta.total ?? contacts.length} total)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 transition flex items-center gap-1 font-medium cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Sebelumnya</span>
                </button>
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= totalPages}
                  className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 transition flex items-center gap-1 font-medium cursor-pointer"
                >
                  <span>Selanjutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Export Drawer */}
      <ExportDrawer
        isOpen={isExportDrawerOpen}
        onClose={() => setIsExportDrawerOpen(false)}
        initialType="contacts"
        lockType={true}
      />
    </div>
  );
};
