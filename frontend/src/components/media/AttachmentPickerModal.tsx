import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { MediaItem } from '../../types';
import {
  X,
  Upload,
  FolderOpen,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  Loader2,
  AlertCircle,
  RefreshCw,
  Check,
} from 'lucide-react';

export const MAX_MEDIA_UPLOAD_BYTES = 2 * 1024 * 1024;

export function formatMediaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 2)} MB`;
}

export function formatRecipientPhone(countryCode: string, rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('+')) {
    return trimmed.slice(1).replace(/[^0-9]/g, '');
  }
  if (trimmed.startsWith('00')) {
    return trimmed.slice(2).replace(/[^0-9]/g, '');
  }
  let clean = trimmed.replace(/[^0-9]/g, '');
  if (!clean) return '';
  if (clean.startsWith('0')) {
    clean = clean.slice(1);
  }
  if (!clean.startsWith(countryCode)) {
    clean = countryCode + clean;
  }
  return clean;
}

export function mapSendMediaError(err: any): string {
  const code = err?.code;
  if (code === 'IDEMPOTENCY_CONFLICT') {
    return 'Isi berubah setelah percobaan sebelumnya. Tekan Kirim sekali lagi.';
  }
  if (code === 'SESSION_UNAVAILABLE') {
    return 'Sesi WhatsApp belum terhubung (CONNECTED). Hubungkan sesi terlebih dahulu.';
  }
  if (code === 'PAYLOAD_TOO_LARGE' || err?.status === 413) {
    return 'Ukuran berkas melebihi batas maksimal 2 MB.';
  }
  if (code === 'UNSUPPORTED_MEDIA_TYPE' || err?.status === 415) {
    return 'Jenis berkas tidak didukung. Gunakan gambar (JPEG/PNG/WebP/GIF), video (MP4/3GP/MOV), audio (OGG/MP3/AAC/M4A/WAV/AMR), atau dokumen (PDF/Office/TXT/CSV).';
  }
  if (code === 'QUOTA_EXCEEDED') {
    return 'Kuota penyimpanan penuh. Hapus berkas lama atau hubungi pemilik platform untuk menambah kuota.';
  }
  if (code === 'QUEUE_FULL' || code === 'RATE_LIMITED' || err?.status === 429) {
    const wait = err?.retryAfterSec;
    return wait
      ? `Antrean penuh atau batas kecepatan tercapai. Coba lagi dalam ${wait} detik.`
      : 'Antrean penuh atau batas kecepatan tercapai. Coba lagi beberapa saat lagi.';
  }
  if (code === 'VALIDATION_ERROR' || err?.status === 400) {
    if (Array.isArray(err?.details) && err.details.length > 0) {
      return err.details.map((d: any) => `${d.path ? `${d.path}: ` : ''}${d.message}`).join('; ');
    }
    return err?.message || 'Data pengiriman media tidak valid.';
  }
  if (code === 'NOT_FOUND' || err?.status === 404) {
    return 'Berkas media sudah dihapus dari pustaka.';
  }
  if (code === 'SERVICE_UNAVAILABLE' || err?.status === 503) {
    return 'Layanan penyimpanan sementara tidak tersedia. Coba lagi.';
  }
  return err?.message || 'Gagal mengirim media.';
}

export const MediaPreviewBox: React.FC<{ item: MediaItem; compact?: boolean }> = ({
  item,
  compact = false,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const isPreviewable =
    (item.kind === 'image' || item.kind === 'video' || item.kind === 'audio') &&
    !item.mimetype?.toLowerCase().includes('svg') &&
    !item.mimetype?.toLowerCase().includes('html');

  useEffect(() => {
    if (!isPreviewable) return;
    let active = true;
    let created: string | null = null;
    setBlobUrl(null);
    setFailed(false);

    api
      .getMediaBlob(item.id)
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setBlobUrl(created);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (created) {
        URL.revokeObjectURL(created);
      }
    };
  }, [item.id, isPreviewable]);

  if (compact) {
    return (
      <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
        {item.kind === 'image' && blobUrl && !failed ? (
          <img src={blobUrl} alt={item.filename} className="w-full h-full object-cover" />
        ) : item.kind === 'video' ? (
          <Film className="w-5 h-5 text-purple-500" />
        ) : item.kind === 'audio' ? (
          <Music className="w-5 h-5 text-sky-500" />
        ) : item.kind === 'image' ? (
          <ImageIcon className="w-5 h-5 text-emerald-500" />
        ) : (
          <FileText className="w-5 h-5 text-slate-500 dark:text-slate-400" />
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 flex items-center gap-3">
      {item.kind === 'image' && blobUrl && !failed ? (
        <img
          src={blobUrl}
          alt={item.filename}
          className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
        />
      ) : item.kind === 'video' && blobUrl && !failed ? (
        <video
          src={blobUrl}
          controls
          className="w-36 max-h-24 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 bg-black"
        />
      ) : item.kind === 'audio' && blobUrl && !failed ? (
        <audio src={blobUrl} controls className="max-w-[220px] h-9 shrink-0" />
      ) : (
        <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
          {item.kind === 'image' ? (
            <ImageIcon className="w-6 h-6 text-emerald-500" />
          ) : item.kind === 'video' ? (
            <Film className="w-6 h-6 text-purple-500" />
          ) : item.kind === 'audio' ? (
            <Music className="w-6 h-6 text-sky-500" />
          ) : (
            <FileText className="w-6 h-6 text-slate-500" />
          )}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
          {item.filename}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
          {item.kind.toUpperCase()} • {formatMediaBytes(item.size_bytes)}
        </div>
      </div>
    </div>
  );
};

interface AttachmentPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (item: MediaItem) => void;
}

export const AttachmentPickerModal: React.FC<AttachmentPickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
}) => {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<'library' | 'upload'>('library');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['media-library', 1, 50],
    queryFn: () => api.listMedia(1, 50),
    enabled: isOpen,
  });

  if (!isOpen) return null;

  const items = data?.items || [];
  const maxBytes = data?.meta?.max_upload_bytes ?? MAX_MEDIA_UPLOAD_BYTES;

  const handleUploadFile = async (file: File) => {
    setUploadError('');
    if (file.size > maxBytes || file.size > MAX_MEDIA_UPLOAD_BYTES) {
      setUploadError('Ukuran berkas melebihi batas maksimal 2 MB per berkas.');
      return;
    }

    setIsUploading(true);
    try {
      const uploaded = await api.uploadMedia(file, file.name);
      await queryClient.invalidateQueries({ queryKey: ['media-library'] });
      onSelect(uploaded);
      onClose();
    } catch (err: any) {
      setUploadError(mapSendMediaError(err));
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[85vh] z-10 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <FolderOpen className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pilih Lampiran Media
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`px-4 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
              activeTab === 'library'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Pustaka ({items.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setUploadError('');
              setActiveTab('upload');
            }}
            className={`px-4 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
              activeTab === 'upload'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Unggah baru
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'library' ? (
            isLoading ? (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
                Memuat Pustaka Media...
              </div>
            ) : isError ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  {(error as Error)?.message || 'Gagal memuat pustaka.'}
                </p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-emerald-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Coba Lagi
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Belum ada berkas di Pustaka Media. Gunakan tab <strong>Unggah baru</strong> untuk menambahkan berkas.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {items.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => {
                      onSelect(item);
                      onClose();
                    }}
                    className="flex items-center gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 text-left transition cursor-pointer group"
                  >
                    <MediaPreviewBox item={item} compact />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {item.filename}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.kind} • {formatMediaBytes(item.size_bytes)}
                      </div>
                    </div>
                    <Check className="w-4 h-4 text-emerald-600 opacity-0 group-hover:opacity-100 shrink-0" />
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div
                onClick={() => !isUploading && fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-600 rounded-2xl p-8 text-center cursor-pointer transition bg-slate-50/50 dark:bg-slate-950/30"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      handleUploadFile(f);
                      e.target.value = '';
                    }
                  }}
                />
                {isUploading ? (
                  <Loader2 className="w-8 h-8 animate-spin mx-auto text-emerald-600 mb-2" />
                ) : (
                  <Upload className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400 mb-2" />
                )}
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isUploading ? 'Mengunggah berkas...' : 'Klik untuk memilih berkas (maks. 2 MB)'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Mendukung gambar, video, audio, dan dokumen.
                </p>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Catatan: Berkas yang diunggah akan tersimpan di Pustaka Media sampai Anda menghapusnya dan dihitung ke kuota penyimpanan workspace.
              </p>

              {uploadError && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
