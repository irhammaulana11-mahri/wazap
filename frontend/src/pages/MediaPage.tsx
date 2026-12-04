import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';
import { MediaItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import {
  MediaPreviewBox,
  mapSendMediaError,
  formatRecipientPhone,
} from '../components/media/AttachmentPickerModal';
import {
  FolderOpen,
  Upload,
  Trash2,
  Download,
  Copy,
  Check,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  HardDrive,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  CheckCircle2,
  XCircle,
  Send,
  X,
} from 'lucide-react';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function mapUploadError(err: any, maxUploadBytes?: number): string {
  const code = err?.code;
  if (code === 'QUOTA_EXCEEDED') {
    return 'Kuota penyimpanan penuh. Hapus berkas lama atau hubungi pemilik platform untuk menambah kuota.';
  }
  if (code === 'UNSUPPORTED_MEDIA_TYPE') {
    return 'Jenis berkas tidak didukung. Jenis yang didukung: gambar (JPEG, PNG, WebP, GIF), video (MP4, 3GP, MOV), audio (OGG, MP3, AAC, M4A, WAV, AMR), dan dokumen (PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV).';
  }
  if (code === 'PAYLOAD_TOO_LARGE') {
    const maxMb = maxUploadBytes ? Math.round((maxUploadBytes / (1024 * 1024)) * 10) / 10 : null;
    return maxMb
      ? `Ukuran berkas melebihi batas maksimal ${maxMb} MB per berkas.`
      : 'Ukuran berkas melebihi batas maksimal unggahan.';
  }
  if (code === 'SERVICE_UNAVAILABLE' || err?.status === 503) {
    return 'Penyimpanan sementara tidak tersedia, coba lagi.';
  }
  return err?.message || 'Gagal mengunggah berkas.';
}

const KindBadge: React.FC<{ kind: string }> = ({ kind }) => {
  switch (kind) {
    case 'image':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <ImageIcon className="w-3 h-3" />
          <span>Gambar</span>
        </span>
      );
    case 'video':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
          <Film className="w-3 h-3" />
          <span>Video</span>
        </span>
      );
    case 'audio':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
          <Music className="w-3 h-3" />
          <span>Audio</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          <FileText className="w-3 h-3" />
          <span>Dokumen</span>
        </span>
      );
  }
};

const MediaThumbnail: React.FC<{ item: MediaItem }> = ({ item }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (item.kind !== 'image') return;
    const el = containerRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [item.id, item.kind]);

  useEffect(() => {
    if (item.kind !== 'image' || !isVisible) return;
    let active = true;
    let createdUrl: string | null = null;

    api
      .getMediaBlob(item.id)
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setPreviewUrl(createdUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [item.id, item.kind, isVisible]);

  if (item.kind !== 'image') {
    return (
      <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-slate-500 dark:text-slate-400">
        {item.kind === 'video' ? (
          <Film className="w-5 h-5 text-purple-500" />
        ) : item.kind === 'audio' ? (
          <Music className="w-5 h-5 text-sky-500" />
        ) : (
          <FileText className="w-5 h-5 text-slate-500 dark:text-slate-400" />
        )}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0"
    >
      {previewUrl && !failed ? (
        <img
          src={previewUrl}
          alt={item.filename}
          className="w-full h-full object-cover"
        />
      ) : (
        <ImageIcon className="w-5 h-5 text-emerald-500" />
      )}
    </div>
  );
};

interface UploadProgressItem {
  id: string;
  filename: string;
  status: 'uploading' | 'done' | 'error';
  message?: string;
}

export const MediaPage: React.FC = () => {
  usePageMeta(
    'Pustaka Media',
    'Unggah, kelola, dan kirim gambar, video, audio, atau dokumen dengan media_id serta pantau kuota penyimpanan.'
  );
  const { role } = useAuth();
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();

  const isViewer = role === 'VIEWER';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [isDragging, setIsDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadProgressItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailedId, setCopyFailedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Send media modal state
  const [sendTarget, setSendTarget] = useState<MediaItem | null>(null);
  const [sendSessionId, setSendSessionId] = useState('');
  const [sendCountry, setSendCountry] = useState('62');
  const [sendPhone, setSendPhone] = useState('');
  const [sendCaption, setSendCaption] = useState('');
  const [sendDocFilename, setSendDocFilename] = useState('');
  const [sendIdemKey, setSendIdemKey] = useState(() => crypto.randomUUID());
  const [sendError, setSendError] = useState('');
  const [isSendingMedia, setIsSendingMedia] = useState(false);

  useEffect(() => {
    setSendIdemKey(crypto.randomUUID());
  }, [sendPhone, sendCountry, sendSessionId, sendCaption, sendDocFilename, sendTarget?.id]);

  const { data: sessionsData = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.getSessions(),
    enabled: !!sendTarget,
  });
  const connectedSessions = sessionsData.filter((s) => s.status === 'CONNECTED');

  const openSendDialog = (item: MediaItem) => {
    setSendTarget(item);
    setSendPhone('');
    setSendCaption('');
    setSendDocFilename(item.kind === 'document' ? item.filename : '');
    setSendIdemKey(crypto.randomUUID());
    setSendError('');
    setSendSessionId('');
  };

  const handleSendMediaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendTarget || isViewer || isSendingMedia) return;
    const chosenSession = sendSessionId || connectedSessions[0]?.id || '';
    if (!chosenSession) {
      setSendError('Pilih sesi WhatsApp yang berstatus CONNECTED.');
      return;
    }
    const cleanPhone = formatRecipientPhone(sendCountry, sendPhone);
    if (cleanPhone.length < 8 || cleanPhone.length > 15) {
      setSendError('Nomor tujuan harus 8-15 digit termasuk kode negara.');
      return;
    }

    setIsSendingMedia(true);
    setSendError('');
    try {
      await api.sendMedia(
        {
          session_id: chosenSession,
          to: cleanPhone,
          type: sendTarget.kind as 'image' | 'video' | 'audio' | 'document',
          media_id: sendTarget.id,
          caption: sendTarget.kind !== 'audio' ? sendCaption.trim() || undefined : undefined,
          filename:
            sendTarget.kind === 'document'
              ? sendDocFilename.trim() || sendTarget.filename
              : undefined,
        },
        sendIdemKey
      );
      showToast('success', 'Dimasukkan ke antrean');
      setSendTarget(null);
    } catch (err: any) {
      const msg = mapSendMediaError(err);
      setSendError(msg);
      if (err?.code === 'IDEMPOTENCY_CONFLICT') {
        setSendIdemKey(crypto.randomUUID());
      }
      if (err?.code === 'NOT_FOUND' || err?.status === 404) {
        queryClient.invalidateQueries({ queryKey: ['media-library'] });
      }
    } finally {
      setIsSendingMedia(false);
    }
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['media-library', page, pageSize],
    queryFn: () => api.listMedia(page, pageSize),
  });

  const items = data?.items || [];
  const meta = data?.meta;
  const total = meta?.total ?? items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const usedBytes = meta?.used_bytes ?? 0;
  const limitBytes = meta?.limit_bytes ?? null;
  const maxUploadBytes = meta?.max_upload_bytes ?? 2 * 1024 * 1024;
  const usagePercent =
    limitBytes && limitBytes > 0 ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;
  const rawPercent = limitBytes && limitBytes > 0 ? (usedBytes / limitBytes) * 100 : 0;
  const barColor =
    rawPercent >= 100
      ? 'bg-rose-500'
      : rawPercent >= 80
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  const processFiles = async (fileList: FileList | File[]) => {
    if (isViewer) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const initialQueue: UploadProgressItem[] = files.map((f, idx) => ({
      id: `${Date.now()}-${idx}-${f.name}`,
      filename: f.name,
      status: 'uploading',
    }));
    setUploads(initialQueue);

    let anySuccess = false;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const itemKey = initialQueue[i].id;

      if (file.size > (meta?.max_upload_bytes ?? maxUploadBytes)) {
        const limitBytesForFile = meta?.max_upload_bytes ?? maxUploadBytes;
        const maxMb = Math.max(1, Math.round((limitBytesForFile / (1024 * 1024)) * 10) / 10);
        const msg = `Maksimal ${maxMb} MB per berkas`;
        setUploads((prev) =>
          prev.map((u) => (u.id === itemKey ? { ...u, status: 'error', message: msg } : u))
        );
        showToast('error', `${file.name}: ${msg}`);
        continue;
      }

      try {
        await api.uploadMedia(file, file.name);
        anySuccess = true;
        setUploads((prev) =>
          prev.map((u) =>
            u.id === itemKey ? { ...u, status: 'done', message: 'Berhasil diunggah' } : u
          )
        );
      } catch (err: any) {
        const friendly = mapUploadError(err, maxUploadBytes);
        setUploads((prev) =>
          prev.map((u) => (u.id === itemKey ? { ...u, status: 'error', message: friendly } : u))
        );
        showToast('error', `${file.name}: ${friendly}`);
      }
    }

    if (anySuccess) {
      showToast('success', 'Berkas berhasil diunggah ke Pustaka Media.');
      await queryClient.invalidateQueries({ queryKey: ['media-library'] });
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isViewer) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleCopyMediaId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      setCopyFailedId(null);
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 2500);
    } catch {
      setCopyFailedId(id);
      showToast('error', 'Gagal menyalin otomatis. Silakan salin media_id secara manual.');
    }
  };

  const handleDownload = async (item: MediaItem) => {
    setDownloadingId(item.id);
    let url: string | null = null;
    try {
      const blob = await api.getMediaBlob(item.id);
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err: any) {
      if (err?.status === 404 || err?.code === 'NOT_FOUND') {
        showToast('error', 'Berkas sudah dihapus atau tidak ditemukan.');
        queryClient.invalidateQueries({ queryKey: ['media-library'] });
      } else {
        showToast('error', err?.message || 'Gagal mengunduh berkas.');
      }
    } finally {
      if (url) {
        const toRevoke = url;
        setTimeout(() => URL.revokeObjectURL(toRevoke), 1000);
      }
      setDownloadingId(null);
    }
  };

  const handleDelete = async (item: MediaItem) => {
    if (isViewer) return;
    const confirmed = await confirm({
      title: `Hapus "${item.filename}"?`,
      message: 'Berkas dihapus permanen dan tidak dapat dipulihkan; pesan yang sudah terkirim tidak terpengaruh.',
      confirmLabel: 'Hapus Permanen',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!confirmed) return;

    setDeletingId(item.id);
    try {
      await api.deleteMedia(item.id);
      showToast('success', `Berkas "${item.filename}" berhasil dihapus.`);
      await queryClient.invalidateQueries({ queryKey: ['media-library'] });
    } catch (err: any) {
      if (err?.code === 'MEDIA_IN_USE') {
        showToast(
          'error',
          'Berkas masih dipakai pesan yang belum terkirim; tunggu sampai terkirim atau batalkan pesannya.'
        );
      } else if (err?.status === 404 || err?.code === 'NOT_FOUND') {
        showToast('info', 'Berkas sudah tidak ada di server; daftar disegarkan.');
        await queryClient.invalidateQueries({ queryKey: ['media-library'] });
      } else {
        showToast('error', err?.message || 'Gagal menghapus berkas.');
      }
    } finally {
      setDeletingId(null);
    }
  };

  if (isLoading) return <LoadingState message="Memuat Pustaka Media..." />;
  if (isError) return <ErrorState message={(error as Error).message} onRetry={() => refetch()} />;

  return (
    <div className="space-y-6">
      {/* Header & Storage Usage Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <FolderOpen className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              <span>Pustaka Media</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Unggah dan kelola berkas media untuk dikirim melalui REST API dengan <code className="font-mono text-emerald-700 dark:text-emerald-400">media_id</code>.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition disabled:opacity-50 shadow-xs cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-emerald-600' : ''}`} />
              <span>Segarkan</span>
            </button>

            {!isViewer && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Unggah berkas</span>
              </button>
            )}
          </div>
        </div>

        {/* Storage Usage Progress */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
              <HardDrive className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                {limitBytes !== null
                  ? `Terpakai ${formatBytes(usedBytes)} dari ${formatBytes(limitBytes)}`
                  : `Terpakai ${formatBytes(usedBytes)}`}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Maks. per berkas: {formatBytes(maxUploadBytes)}</span>
              {limitBytes !== null && (
                <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                  {usagePercent}%
                </span>
              )}
            </div>
          </div>

          {limitBytes !== null && (
            <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                style={{ width: `${usagePercent}%` }}
              />
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Kuota penyimpanan diatur oleh pemilik platform.
          </p>
        </div>

        {/* Drag & Drop Zone (hidden for VIEWER) */}
        {!isViewer && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition ${
              isDragging
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-600 bg-slate-50/50 dark:bg-slate-950/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileInputChange}
              className="hidden"
            />
            <Upload className="w-7 h-7 mx-auto text-emerald-600 dark:text-emerald-400 mb-2" />
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Seret dan lepas berkas ke sini, atau klik untuk memilih berkas
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Mendukung gambar (JPEG/PNG/WebP/GIF), video (MP4/3GP/MOV), audio (OGG/MP3/AAC/M4A/WAV/AMR), dan dokumen (PDF/Office/TXT/CSV).
            </p>
          </div>
        )}

        {/* Per-file Upload Progress */}
        {uploads.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <span>Status Unggahan</span>
              <button
                type="button"
                onClick={() => setUploads([])}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-semibold normal-case cursor-pointer"
              >
                Tutup
              </button>
            </div>
            <div className="space-y-1.5">
              {uploads.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {u.status === 'uploading' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600 shrink-0" />
                    ) : u.status === 'done' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {u.filename}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] shrink-0 ${
                      u.status === 'error'
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {u.status === 'uploading' ? 'Mengunggah...' : u.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Media List */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
        {items.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <FolderOpen className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Belum ada berkas</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Unggah gambar, video, audio, atau dokumen untuk mendapatkan <code className="font-mono text-emerald-700 dark:text-emerald-400">media_id</code>. Gunakan <code className="font-mono">POST /messages/send-media</code> dengan field <code className="font-mono">media_id</code> untuk mengirimkannya via API.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Berkas</th>
                  <th className="py-3 px-4">Jenis</th>
                  <th className="py-3 px-4">Ukuran</th>
                  <th className="py-3 px-4">media_id</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <MediaThumbnail item={item} />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate max-w-[220px]" title={item.filename}>
                            {item.filename}
                          </div>
                          <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                            {item.mimetype}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <KindBadge kind={item.kind} />
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {formatBytes(item.size_bytes)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5">
                        <code className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono text-[11px] select-all">
                          {item.id}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyMediaId(item.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold transition cursor-pointer"
                          title="Salin media_id"
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="text-emerald-600 dark:text-emerald-400">Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Salin</span>
                            </>
                          )}
                        </button>
                      </div>
                      {copyFailedId === item.id && (
                        <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span>Salin manual teks ID di atas.</span>
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(item.created_at).toLocaleString('id-ID')}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDownload(item)}
                          disabled={downloadingId === item.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer"
                          title="Unduh berkas"
                        >
                          {downloadingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>Unduh</span>
                        </button>

                        {!isViewer && (
                          <button
                            type="button"
                            onClick={() => openSendDialog(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold transition cursor-pointer"
                            title="Kirim berkas ke WhatsApp"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Kirim</span>
                          </button>
                        )}

                        {!isViewer && (
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            disabled={deletingId === item.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer"
                            title="Hapus berkas permanen"
                          >
                            {deletingId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {total > pageSize && (
          <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>
              Halaman <strong className="text-slate-900 dark:text-white">{page}</strong> dari{' '}
              <strong className="text-slate-900 dark:text-white">{totalPages}</strong> ({total} berkas)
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
        )}
      </div>

      {/* Send Media Dialog */}
      {sendTarget && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => !isSendingMedia && setSendTarget(null)}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 border-l border-slate-200 dark:border-slate-800 animate-in slide-in-from-right duration-200">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <Send className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Kirim Media via WhatsApp
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !isSendingMedia && setSendTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSendMediaSubmit} className="flex-1 flex flex-col justify-between overflow-y-auto">
              <div className="p-6 space-y-4">
                <MediaPreviewBox item={sendTarget} />

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Sesi WhatsApp (CONNECTED)
                  </label>
                  {connectedSessions.length === 0 ? (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300">
                      Tidak ada sesi berstatus CONNECTED. Hubungkan sesi di menu Koneksi & API terlebih dahulu.
                    </div>
                  ) : (
                    <select
                      value={sendSessionId || connectedSessions[0]?.id || ''}
                      onChange={(e) => setSendSessionId(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    >
                      {connectedSessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.session_name || s.id.slice(0, 8)} ({s.phone_number || s.status})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nomor WhatsApp Tujuan
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={sendCountry}
                      onChange={(e) => setSendCountry(e.target.value)}
                      className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
                    >
                      <option value="62">🇮🇩 +62</option>
                      <option value="60">🇲🇾 +60</option>
                      <option value="65">🇸🇬 +65</option>
                      <option value="1">🇺🇸 +1</option>
                    </select>
                    <input
                      type="text"
                      value={sendPhone}
                      onChange={(e) => setSendPhone(e.target.value)}
                      placeholder="8123456789 atau +60123456789"
                      required
                      className="flex-1 px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                  {sendPhone.trim() && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                      Akan dikirim ke: <strong className="text-slate-800 dark:text-slate-200">{formatRecipientPhone(sendCountry, sendPhone)}</strong>
                    </p>
                  )}
                </div>

                {sendTarget.kind === 'document' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Nama Berkas Dokumen
                    </label>
                    <input
                      type="text"
                      value={sendDocFilename}
                      onChange={(e) => setSendDocFilename(e.target.value)}
                      placeholder={sendTarget.filename}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                {sendTarget.kind !== 'audio' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Keterangan / Caption (Opsional)
                    </label>
                    <textarea
                      value={sendCaption}
                      onChange={(e) => setSendCaption(e.target.value)}
                      placeholder="Ketik keterangan opsional (maks. 1024 karakter)..."
                      maxLength={1024}
                      rows={3}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                {sendError && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{sendError}</span>
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSendingMedia}
                  onClick={() => setSendTarget(null)}
                  className="px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSendingMedia || connectedSessions.length === 0 || !sendPhone.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  {isSendingMedia ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Mengirim...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Kirim Sekarang</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
