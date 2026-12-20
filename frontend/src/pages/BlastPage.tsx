import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import { EmptyState } from '../components/ui/EmptyState';
import {
  BlastCampaignItem,
  BlastCampaignStatus,
  BlastImportSummary,
  BlastPauseReason,
  BlastRecipientStatus,
  BlastSenderStrategy,
  BlastTemplateItem,
  BlastTemplateType,
  CreateBlastCampaignBody,
  PutBlastSettingsBody,
} from '../types';
import {
  Megaphone,
  FileText,
  Sliders,
  Plus,
  Play,
  Pause,
  XCircle,
  Users,
  Clock,
  AlertTriangle,
  Trash2,
  Pencil,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  X,
  CheckCircle2,
  ShieldAlert,
  Search,
} from 'lucide-react';

type BlastTab = 'campaigns' | 'templates' | 'settings';

const TIMEZONE_OPTIONS = [
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
  'Asia/Singapore',
  'UTC',
];

const STATUS_META: Record<
  BlastCampaignStatus,
  { label: string; className: string }
> = {
  DRAFT: {
    label: 'Draf',
    className:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700',
  },
  RUNNING: {
    label: 'Berjalan',
    className:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  PAUSED: {
    label: 'Dijeda',
    className:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  COMPLETED: {
    label: 'Selesai',
    className:
      'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  CANCELLED: {
    label: 'Dibatalkan',
    className:
      'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700',
  },
  FAILED: {
    label: 'Gagal',
    className:
      'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
};

const PAUSE_REASON_TEXT: Record<BlastPauseReason, string> = {
  USER: 'Dijeda oleh pengguna',
  ALL_SESSIONS_DISCONNECTED: 'Semua nomor pengirim terputus',
  DAILY_LIMIT_REACHED: 'Batas kirim harian semua nomor tercapai',
  NO_ACTIVE_TEMPLATE: 'Tidak ada template aktif yang tersisa',
};

const RECIPIENT_STATUS_META: Record<
  BlastRecipientStatus,
  { label: string; className: string }
> = {
  PENDING: {
    label: 'Menunggu',
    className:
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  },
  QUEUED: {
    label: 'Diantrekan',
    className:
      'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300',
  },
  SENT: {
    label: 'Terkirim',
    className:
      'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  },
  FAILED: {
    label: 'Gagal',
    className:
      'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
  },
  SKIPPED: {
    label: 'Dilewati',
    className:
      'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  },
};

const mapBlastError = (err: any, fallback: string): string => {
  const code = err?.code;
  if (code === 'TEMPLATE_IN_USE') {
    return 'Template masih dipakai kampanye yang sedang berjalan atau dijeda. Selesaikan atau batalkan kampanye terlebih dahulu.';
  }
  if (code === 'SESSION_NOT_FOUND') {
    return 'Salah satu nomor pengirim yang dipilih tidak ditemukan di workspace ini.';
  }
  if (code === 'TEMPLATE_NOT_FOUND') {
    return 'Salah satu template yang dipilih tidak ditemukan di workspace ini.';
  }
  if (code === 'NO_RECIPIENTS') {
    return 'Tidak ada nomor penerima yang valid untuk dimasukkan ke kampanye.';
  }
  if (code === 'NO_SENDER_SESSION') {
    return 'Pilih minimal 1 nomor pengirim terlebih dahulu.';
  }
  if (code === 'NO_TEMPLATE') {
    return 'Pilih minimal 1 template pesan terlebih dahulu.';
  }
  if (code === 'NO_CONNECTED_SESSION') {
    return 'Tidak ada nomor pengirim yang sedang terhubung (CONNECTED). Hubungkan minimal 1 sesi WhatsApp terlebih dahulu.';
  }
  if (code === 'INVALID_STATE') {
    return 'Status kampanye sudah berubah. Daftar diperbarui.';
  }
  return err?.message || fallback;
};

const formatDurationEstimate = (seconds: number): string => {
  if (seconds <= 0) return '—';
  if (seconds < 60) return `± ${seconds} detik`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `± ${mins} menit`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `± ${hrs} jam ${remMins} menit` : `± ${hrs} jam`;
};

const countManualLines = (raw: string): number => {
  if (!raw.trim()) return 0;
  let total = 0;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
    const allLookLikePhones =
      parts.length > 1 && parts.every((p) => /^[+\d\s\-().]{6,}$/.test(p));
    total += allLookLikePhones ? parts.length : 1;
  }
  return total;
};

const getTimezoneOptions = (current: string): string[] =>
  current && !TIMEZONE_OPTIONS.includes(current)
    ? [current, ...TIMEZONE_OPTIONS]
    : TIMEZONE_OPTIONS;

const validateSettingsForm = (form: PutBlastSettingsBody): string | null => {
  if (form.delay_min_sec < 10) {
    return 'Jeda minimal pengiriman harus paling sedikit 10 detik.';
  }
  if (form.delay_max_sec < form.delay_min_sec || form.delay_max_sec > 3600) {
    return 'Jeda maksimal harus di antara jeda minimal dan 3600 detik.';
  }
  if (form.max_per_session_per_day < 1 || form.max_per_session_per_day > 1000) {
    return 'Batas kirim harian per nomor harus antara 1 sampai 1000.';
  }
  if (
    form.max_recipients_per_campaign < 1 ||
    form.max_recipients_per_campaign > 2000
  ) {
    return 'Batas penerima per kampanye harus antara 1 sampai 2000.';
  }
  if (form.send_window_start === form.send_window_end) {
    return 'Jam mulai dan jam selesai operasional tidak boleh sama.';
  }
  if (!form.timezone.trim()) {
    return 'Zona waktu IANA wajib diisi (mis. Asia/Jakarta).';
  }
  return null;
};

export const BlastPage: React.FC = () => {
  usePageMeta(
    'Blasting Pesan',
    'Kelola kampanye blasting pesan dan media multi-sesi dengan template acak, jeda acak, dan jam operasional otomatis.'
  );

  const { role } = useAuth();
  const isViewer = role === 'VIEWER';
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<BlastTab>('campaigns');

  // Campaigns list pagination & import banner
  const [campaignsPage, setCampaignsPage] = useState(1);
  const [lastImportBanner, setLastImportBanner] = useState<{
    campaignName: string;
    summary: BlastImportSummary;
  } | null>(null);

  // Recipient detail drawer
  const [detailCampaignId, setDetailCampaignId] = useState<string | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [detailStatusFilter, setDetailStatusFilter] = useState<
    BlastRecipientStatus | ''
  >('');

  // Templates pagination & modal
  const [templatesPage, setTemplatesPage] = useState(1);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<BlastTemplateItem | null>(
    null
  );
  const [tplName, setTplName] = useState('');
  const [tplType, setTplType] = useState<BlastTemplateType>('TEXT');
  const [tplBody, setTplBody] = useState('');
  const [tplMediaId, setTplMediaId] = useState('');
  const [tplActive, setTplActive] = useState(true);
  const [tplError, setTplError] = useState('');

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<PutBlastSettingsBody>({
    session_ids: [],
    template_ids: [],
    sender_strategy: 'ROUND_ROBIN',
    delay_min_sec: 10,
    delay_max_sec: 60,
    max_per_session_per_day: 100,
    max_recipients_per_campaign: 200,
    quiet_hours_enabled: true,
    send_window_start: '08:00',
    send_window_end: '20:00',
    timezone: 'Asia/Jakarta',
  });
  const [settingsError, setSettingsError] = useState('');

  // New Campaign 3-step Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [wizName, setWizName] = useState('');
  const [wizAllContacts, setWizAllContacts] = useState(false);
  const [wizSelectedPhones, setWizSelectedPhones] = useState<string[]>([]);
  const [wizContactsPage, setWizContactsPage] = useState(1);
  const [wizContactSearch, setWizContactSearch] = useState('');
  const [wizManualText, setWizManualText] = useState('');
  const [wizSessionIds, setWizSessionIds] = useState<string[]>([]);
  const [wizTemplateIds, setWizTemplateIds] = useState<string[]>([]);
  const [wizStrategy, setWizStrategy] = useState<BlastSenderStrategy>('ROUND_ROBIN');
  const [wizDelayMin, setWizDelayMin] = useState(10);
  const [wizDelayMax, setWizDelayMax] = useState(60);
  const [wizMaxPerDay, setWizMaxPerDay] = useState(100);
  const [wizMaxSendLimit, setWizMaxSendLimit] = useState(200);
  const [wizQuietEnabled, setWizQuietEnabled] = useState(true);
  const [wizWindowStart, setWizWindowStart] = useState('08:00');
  const [wizWindowEnd, setWizWindowEnd] = useState('20:00');
  const [wizTimezone, setWizTimezone] = useState('Asia/Jakarta');
  const [wizError, setWizError] = useState('');

  // ==========================================
  // QUERIES
  // ==========================================
  const campaignsQuery = useQuery({
    queryKey: ['blast-campaigns', campaignsPage],
    queryFn: () => api.listBlastCampaigns(campaignsPage, 15),
    refetchInterval: (query) => {
      const hasRunning = query.state.data?.items?.some(
        (c) => c.status === 'RUNNING'
      );
      return hasRunning ? 5000 : false;
    },
    refetchIntervalInBackground: false,
  });

  const templatesQuery = useQuery({
    queryKey: ['blast-templates', templatesPage],
    queryFn: () => api.listBlastTemplates(templatesPage, 50),
  });

  const allTemplatesQuery = useQuery({
    queryKey: ['blast-templates-all'],
    queryFn: () => api.listBlastTemplates(1, 100),
  });

  const settingsQuery = useQuery({
    queryKey: ['blast-settings'],
    queryFn: () => api.getBlastSettings(),
  });

  const sessionsQuery = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.getSessions(),
  });

  const mediaQuery = useQuery({
    queryKey: ['media-library', 1, 100],
    queryFn: () => api.listMedia(1, 100),
    enabled: activeTab === 'templates' || templateModalOpen,
  });

  const contactsQuery = useQuery({
    queryKey: ['blast-wizard-contacts', wizContactsPage],
    queryFn: () => api.getContacts(wizContactsPage, 100),
    enabled: wizardOpen,
  });

  const detailQuery = useQuery({
    queryKey: ['blast-campaign-detail', detailCampaignId, detailPage, detailStatusFilter],
    queryFn: () =>
      api.getBlastCampaignDetail(detailCampaignId!, {
        page: detailPage,
        page_size: 25,
        status: detailStatusFilter || undefined,
      }),
    enabled: !!detailCampaignId,
    refetchInterval: (query) =>
      query.state.data?.meta?.campaign?.status === 'RUNNING' ? 5000 : false,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (settingsQuery.data) {
      const s = settingsQuery.data;
      setSettingsForm({
        session_ids: s.session_ids || [],
        template_ids: s.template_ids || [],
        sender_strategy: s.sender_strategy,
        delay_min_sec: s.delay_min_sec,
        delay_max_sec: s.delay_max_sec,
        max_per_session_per_day: s.max_per_session_per_day,
        max_recipients_per_campaign: s.max_recipients_per_campaign,
        quiet_hours_enabled: s.quiet_hours_enabled,
        send_window_start: s.send_window_start,
        send_window_end: s.send_window_end,
        timezone: s.timezone,
      });
    }
  }, [settingsQuery.data]);

  const sessions = sessionsQuery.data || [];
  const templates = templatesQuery.data?.items || [];
  const allTemplates = allTemplatesQuery.data?.items || templates;
  const activeTemplates = useMemo(
    () => allTemplates.filter((t) => t.is_active),
    [allTemplates]
  );
  const mediaItems = mediaQuery.data?.items || [];
  const mediaById = useMemo(
    () => new Map(mediaItems.map((m) => [m.id, m])),
    [mediaItems]
  );
  const sessionById = useMemo(
    () => new Map(sessions.map((s) => [s.id, s])),
    [sessions]
  );
  const templateById = useMemo(
    () => new Map(allTemplates.map((t) => [t.id, t])),
    [allTemplates]
  );

  const rawContacts = contactsQuery.data?.data || [];
  const contactsTotal = (contactsQuery.data?.meta as { total?: number } | undefined)?.total ?? rawContacts.length;
  const contactsTotalPages = Math.max(1, Math.ceil(contactsTotal / 100));
  const phoneContacts = useMemo(
    () => rawContacts.filter((c) => Boolean(c.phone && c.phone.trim())),
    [rawContacts]
  );
  const lidOnlyContactsCount = rawContacts.length - phoneContacts.length;

  const filteredPhoneContacts = useMemo(() => {
    const q = wizContactSearch.trim().toLowerCase();
    if (!q) return phoneContacts;
    return phoneContacts.filter(
      (c) =>
        (c.phone || '').toLowerCase().includes(q) ||
        (c.name || '').toLowerCase().includes(q)
    );
  }, [phoneContacts, wizContactSearch]);

  // ==========================================
  // MUTATIONS
  // ==========================================
  const invalidateBlast = () => {
    queryClient.invalidateQueries({ queryKey: ['blast-campaigns'] });
    queryClient.invalidateQueries({ queryKey: ['blast-campaign-detail'] });
  };

  const startMutation = useMutation({
    mutationFn: (id: string) => api.startBlastCampaign(id),
    onSuccess: () => {
      showToast('success', 'Kampanye blasting dimulai.');
      invalidateBlast();
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal memulai kampanye.'));
      if (err?.code === 'INVALID_STATE') invalidateBlast();
    },
  });

  const pauseMutation = useMutation({
    mutationFn: (id: string) => api.pauseBlastCampaign(id),
    onSuccess: () => {
      showToast('info', 'Kampanye blasting dijeda.');
      invalidateBlast();
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal menjeda kampanye.'));
      if (err?.code === 'INVALID_STATE') invalidateBlast();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.cancelBlastCampaign(id),
    onSuccess: () => {
      showToast('info', 'Kampanye blasting dibatalkan.');
      invalidateBlast();
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal membatalkan kampanye.'));
      if (err?.code === 'INVALID_STATE') invalidateBlast();
    },
  });

  const createCampaignMutation = useMutation({
    mutationFn: (body: CreateBlastCampaignBody) => api.createBlastCampaign(body),
    onSuccess: (res) => {
      setWizardOpen(false);
      setLastImportBanner({ campaignName: res.name, summary: res.import });
      showToast('success', `Kampanye "${res.name}" berhasil dibuat (status Draf).`);
      setCampaignsPage(1);
      invalidateBlast();
    },
    onError: (err: any) => {
      setWizError(mapBlastError(err, 'Gagal membuat kampanye blasting.'));
    },
  });

  const saveTemplateMutation = useMutation({
    mutationFn: async () => {
      if (editingTemplate) {
        return api.updateBlastTemplate(editingTemplate.id, {
          name: tplName.trim(),
          body: tplBody.trim() || null,
          media_id: editingTemplate.message_type === 'MEDIA' ? tplMediaId : null,
          is_active: tplActive,
        });
      }
      return api.createBlastTemplate({
        name: tplName.trim(),
        message_type: tplType,
        body: tplBody.trim() || (tplType === 'MEDIA' ? null : ''),
        media_id: tplType === 'MEDIA' ? tplMediaId : null,
        is_active: tplActive,
      });
    },
    onSuccess: () => {
      setTemplateModalOpen(false);
      showToast(
        'success',
        editingTemplate
          ? 'Template pesan berhasil diperbarui.'
          : 'Template pesan berhasil dibuat.'
      );
      queryClient.invalidateQueries({ queryKey: ['blast-templates'] });
      queryClient.invalidateQueries({ queryKey: ['blast-templates-all'] });
    },
    onError: (err: any) => {
      setTplError(mapBlastError(err, 'Gagal menyimpan template pesan.'));
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => api.deleteBlastTemplate(id),
    onSuccess: () => {
      showToast('success', 'Template pesan berhasil dihapus.');
      queryClient.invalidateQueries({ queryKey: ['blast-templates'] });
      queryClient.invalidateQueries({ queryKey: ['blast-templates-all'] });
      queryClient.invalidateQueries({ queryKey: ['blast-settings'] });
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal menghapus template pesan.'));
    },
  });

  const saveSettingsMutation = useMutation({
    mutationFn: (body: PutBlastSettingsBody) => api.updateBlastSettings(body),
    onSuccess: () => {
      setSettingsError('');
      showToast('success', 'Pengaturan blasting berhasil disimpan.');
      queryClient.invalidateQueries({ queryKey: ['blast-settings'] });
    },
    onError: (err: any) => {
      const msg = mapBlastError(err, 'Gagal menyimpan pengaturan blasting.');
      setSettingsError(msg);
      showToast('error', msg);
    },
  });

  // ==========================================
  // HANDLERS
  // ==========================================
  const handleCancelCampaign = async (c: BlastCampaignItem) => {
    if (isViewer) return;
    const ok = await confirm({
      title: `Batalkan kampanye "${c.name}"?`,
      message:
        'Penerima yang belum diproses akan dilewati (SKIPPED). Pesan yang sudah masuk antrean tetap akan dikirim oleh engine.',
      confirmLabel: 'Ya, Batalkan',
      cancelLabel: 'Kembali',
      variant: 'danger',
    });
    if (!ok) return;
    cancelMutation.mutate(c.id);
  };

  const openNewTemplateModal = () => {
    setEditingTemplate(null);
    setTplName('');
    setTplType('TEXT');
    setTplBody('');
    setTplMediaId('');
    setTplActive(true);
    setTplError('');
    setTemplateModalOpen(true);
  };

  const openEditTemplateModal = (t: BlastTemplateItem) => {
    setEditingTemplate(t);
    setTplName(t.name);
    setTplType(t.message_type);
    setTplBody(t.body || '');
    setTplMediaId(t.media_id || '');
    setTplActive(t.is_active);
    setTplError('');
    setTemplateModalOpen(true);
  };

  const handleDeleteTemplate = async (t: BlastTemplateItem) => {
    if (isViewer) return;
    const ok = await confirm({
      title: `Hapus template "${t.name}"?`,
      message:
        'Template yang sedang dipakai kampanye aktif tidak dapat dihapus. Jika ada di pengaturan bawaan, template akan dilepas otomatis.',
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    deleteTemplateMutation.mutate(t.id);
  };

  const handleTemplateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTplError('');
    if (!tplName.trim() || tplName.trim().length > 120) {
      setTplError('Nama template wajib diisi (1–120 karakter).');
      return;
    }
    const effectiveType = editingTemplate ? editingTemplate.message_type : tplType;
    if (effectiveType === 'TEXT') {
      if (!tplBody.trim()) {
        setTplError('Isi pesan teks wajib diisi.');
        return;
      }
      if (tplBody.length > 4096) {
        setTplError('Isi pesan teks maksimal 4096 karakter.');
        return;
      }
    } else {
      if (!tplMediaId) {
        setTplError('Pilih berkas media dari Pustaka Media.');
        return;
      }
    }
    saveTemplateMutation.mutate();
  };

  const handleSettingsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError('');
    const err = validateSettingsForm(settingsForm);
    if (err) {
      setSettingsError(err);
      return;
    }
    saveSettingsMutation.mutate(settingsForm);
  };

  const openCampaignWizard = () => {
    const s = settingsQuery.data;
    setWizName('');
    setWizAllContacts(false);
    setWizSelectedPhones([]);
    setWizContactsPage(1);
    setWizContactSearch('');
    setWizManualText('');
    setWizSessionIds(s?.session_ids || []);
    setWizTemplateIds(s?.template_ids || []);
    setWizStrategy(s?.sender_strategy || 'ROUND_ROBIN');
    setWizDelayMin(s?.delay_min_sec ?? 10);
    setWizDelayMax(s?.delay_max_sec ?? 60);
    setWizMaxPerDay(s?.max_per_session_per_day ?? 100);
    setWizMaxSendLimit(s?.max_recipients_per_campaign ?? 200);
    setWizQuietEnabled(s?.quiet_hours_enabled ?? true);
    setWizWindowStart(s?.send_window_start || '08:00');
    setWizWindowEnd(s?.send_window_end || '20:00');
    setWizTimezone(s?.timezone || 'Asia/Jakarta');
    setWizError('');
    setWizardStep(1);
    setWizardOpen(true);
  };

  const toggleIdInList = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const estimatedRecipientCount = useMemo(() => {
    const contactPart = wizAllContacts
      ? contactsTotal
      : wizSelectedPhones.length;
    const manualPart = countManualLines(wizManualText);
    return Math.min(wizMaxSendLimit, contactPart + manualPart);
  }, [
    wizAllContacts,
    contactsTotal,
    wizSelectedPhones.length,
    wizManualText,
    wizMaxSendLimit,
  ]);

  const estimatedDurationSec = useMemo(() => {
    if (estimatedRecipientCount <= 0) return 0;
    const avgDelay = (wizDelayMin + wizDelayMax) / 2;
    const senderCount = Math.max(1, wizSessionIds.length);
    return Math.round((estimatedRecipientCount * avgDelay) / senderCount);
  }, [estimatedRecipientCount, wizDelayMin, wizDelayMax, wizSessionIds.length]);

  const goToWizardStep2 = () => {
    setWizError('');
    if (!wizName.trim() || wizName.trim().length > 120) {
      setWizError('Nama kampanye wajib diisi (1–120 karakter).');
      return;
    }
    const hasContacts = wizAllContacts || wizSelectedPhones.length > 0;
    const hasManual = wizManualText.trim().length > 0;
    if (!hasContacts && !hasManual) {
      setWizError(
        'Pilih minimal 1 kontak tersimpan atau masukkan daftar nomor manual.'
      );
      return;
    }
    setWizardStep(2);
  };

  const goToWizardStep3 = () => {
    setWizError('');
    if (wizSessionIds.length === 0) {
      setWizError('Pilih minimal 1 nomor pengirim.');
      return;
    }
    if (wizTemplateIds.length === 0) {
      setWizError('Pilih minimal 1 template pesan.');
      return;
    }
    const check = validateSettingsForm({
      session_ids: wizSessionIds,
      template_ids: wizTemplateIds,
      sender_strategy: wizStrategy,
      delay_min_sec: wizDelayMin,
      delay_max_sec: wizDelayMax,
      max_per_session_per_day: wizMaxPerDay,
      max_recipients_per_campaign: wizMaxSendLimit,
      quiet_hours_enabled: wizQuietEnabled,
      send_window_start: wizWindowStart,
      send_window_end: wizWindowEnd,
      timezone: wizTimezone,
    });
    if (check) {
      setWizError(check);
      return;
    }
    setWizardStep(3);
  };

  const handleCreateCampaign = () => {
    setWizError('');
    const body: CreateBlastCampaignBody = {
      name: wizName.trim(),
      recipients: {
        all_contacts: wizAllContacts || undefined,
        contacts:
          !wizAllContacts && wizSelectedPhones.length > 0
            ? wizSelectedPhones
            : undefined,
        manual: wizManualText.trim() || undefined,
      },
      session_ids: wizSessionIds,
      template_ids: wizTemplateIds,
      sender_strategy: wizStrategy,
      delay_min_sec: wizDelayMin,
      delay_max_sec: wizDelayMax,
      max_per_session_per_day: wizMaxPerDay,
      max_send_limit: wizMaxSendLimit,
      quiet_hours_enabled: wizQuietEnabled,
      send_window_start: wizWindowStart,
      send_window_end: wizWindowEnd,
      timezone: wizTimezone.trim(),
    };
    createCampaignMutation.mutate(body);
  };

  const campaigns = campaignsQuery.data?.items || [];
  const campaignsMeta = campaignsQuery.data?.meta;
  const campaignsTotalPages = Math.max(
    1,
    Math.ceil((campaignsMeta?.total ?? campaigns.length) / 15)
  );
  const templatesMeta = templatesQuery.data?.meta;
  const templatesTotalPages = Math.max(
    1,
    Math.ceil((templatesMeta?.total ?? templates.length) / 50)
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Megaphone className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Blasting Pesan</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kirim pesan teks &amp; media dengan template acak, jeda acak, rotasi nomor pengirim, dan jam operasional otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'campaigns' && !isViewer && (
            <button
              type="button"
              onClick={openCampaignWizard}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Kampanye Baru</span>
            </button>
          )}
          {activeTab === 'templates' && !isViewer && (
            <button
              type="button"
              onClick={openNewTemplateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Template</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(
          [
            { key: 'campaigns', label: 'Kampanye', icon: <Megaphone className="w-4 h-4" /> },
            { key: 'templates', label: 'Template Pesan', icon: <FileText className="w-4 h-4" /> },
            { key: 'settings', label: 'Pengaturan Blasting', icon: <Sliders className="w-4 h-4" /> },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition cursor-pointer ${
              activeTab === t.key
                ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ========================================== */}
      {/* TAB 1: KAMPANYE */}
      {/* ========================================== */}
      {activeTab === 'campaigns' && (
        <div className="space-y-4">
          {lastImportBanner && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Hasil impor penerima untuk &ldquo;{lastImportBanner.campaignName}&rdquo;</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastImportBanner(null)}
                  className="text-emerald-600 dark:text-emerald-400 hover:opacity-75 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 font-semibold text-emerald-700 dark:text-emerald-300">
                  Diterima: {lastImportBanner.summary.accepted}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  Duplikat: {lastImportBanner.summary.duplicates}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  Tidak valid: {lastImportBanner.summary.invalid}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  LID dilewati: {lastImportBanner.summary.skipped_lid_only}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300">
                  Melebihi batas: {lastImportBanner.summary.over_limit}
                </span>
              </div>
            </div>
          )}

          {campaignsQuery.isLoading ? (
            <LoadingState message="Memuat daftar kampanye blasting..." />
          ) : campaignsQuery.isError ? (
            <ErrorState
              message={(campaignsQuery.error as Error).message}
              onRetry={() => campaignsQuery.refetch()}
            />
          ) : campaigns.length === 0 ? (
            <EmptyState
              title="Belum ada kampanye blasting"
              description="Siapkan template pesan dan pengaturan blasting, lalu buat kampanye pertama Anda."
              icon={<Megaphone className="w-8 h-8" />}
            />
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => {
                const doneCount = c.sent_count + c.failed_count + c.skipped_count;
                const progressPct =
                  c.total_recipients > 0
                    ? Math.min(100, Math.round((doneCount / c.total_recipients) * 100))
                    : 0;
                const statusInfo = STATUS_META[c.status] || STATUS_META.DRAFT;
                const outsideWindow = c.status === 'RUNNING' && !c.in_send_window;

                return (
                  <div
                    key={c.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white break-words">
                            {c.name}
                          </h3>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusInfo.className}`}
                          >
                            {statusInfo.label}
                          </span>
                          {outsideWindow && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              <Clock className="w-3 h-3" />
                              <span>Di luar jam operasional</span>
                            </span>
                          )}
                        </div>

                        {c.status === 'PAUSED' && c.pause_reason && (
                          <p className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{PAUSE_REASON_TEXT[c.pause_reason] || c.pause_reason}</span>
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{c.session_ids.length} nomor pengirim</span>
                          <span>•</span>
                          <span>{c.template_ids.length} template acak</span>
                          <span>•</span>
                          <span>
                            Jeda {c.delay_min_sec}–{c.delay_max_sec} dtk
                          </span>
                          {c.quiet_hours_enabled && (
                            <>
                              <span>•</span>
                              <span>
                                Jam kirim {c.send_window_start}–{c.send_window_end} ({c.timezone})
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!isViewer && (c.status === 'DRAFT' || c.status === 'PAUSED') && (
                          <button
                            type="button"
                            disabled={startMutation.isPending}
                            onClick={() => startMutation.mutate(c.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 transition cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{c.status === 'PAUSED' ? 'Lanjutkan' : 'Mulai'}</span>
                          </button>
                        )}
                        {!isViewer && c.status === 'RUNNING' && (
                          <button
                            type="button"
                            disabled={pauseMutation.isPending}
                            onClick={() => pauseMutation.mutate(c.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 transition cursor-pointer"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            <span>Jeda</span>
                          </button>
                        )}
                        {!isViewer &&
                          (c.status === 'DRAFT' ||
                            c.status === 'RUNNING' ||
                            c.status === 'PAUSED') && (
                            <button
                              type="button"
                              disabled={cancelMutation.isPending}
                              onClick={() => handleCancelCampaign(c)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold disabled:opacity-50 transition cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Batalkan</span>
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => {
                            setDetailCampaignId(c.id);
                            setDetailPage(1);
                            setDetailStatusFilter('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Penerima</span>
                        </button>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          Progres: <strong className="text-slate-800 dark:text-slate-100">{doneCount}</strong> / {c.total_recipients}
                        </span>
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                          {progressPct}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Terkirim: {c.sent_count}
                        </span>
                        <span className="text-sky-600 dark:text-sky-400 font-semibold">
                          Antre: {c.queued_count}
                        </span>
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          Gagal: {c.failed_count}
                        </span>
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">
                          Dilewati: {c.skipped_count}
                        </span>
                        <span className="ml-auto text-[10px] font-mono">
                          Dibuat: {new Date(c.created_at).toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Campaigns pagination */}
              {campaignsTotalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-2">
                  <span>
                    Halaman {campaignsPage} dari {campaignsTotalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={campaignsPage <= 1}
                      onClick={() => setCampaignsPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={campaignsPage >= campaignsTotalPages}
                      onClick={() =>
                        setCampaignsPage((p) => Math.min(campaignsTotalPages, p + 1))
                      }
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 2: TEMPLATE PESAN */}
      {/* ========================================== */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          {templatesQuery.isLoading ? (
            <LoadingState message="Memuat template pesan..." />
          ) : templatesQuery.isError ? (
            <ErrorState
              message={(templatesQuery.error as Error).message}
              onRetry={() => templatesQuery.refetch()}
            />
          ) : templates.length === 0 ? (
            <EmptyState
              title="Belum ada template pesan"
              description="Buat beberapa variasi template teks atau media agar pengiriman blasting dapat diacak otomatis."
              icon={<FileText className="w-8 h-8" />}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {templates.map((t) => {
                const mediaFile = t.media_id ? mediaById.get(t.media_id) : null;
                return (
                  <div
                    key={t.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white break-words">
                            {t.name}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                t.message_type === 'MEDIA'
                                  ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              }`}
                            >
                              {t.message_type === 'MEDIA' ? (
                                <ImageIcon className="w-3 h-3" />
                              ) : (
                                <FileText className="w-3 h-3" />
                              )}
                              <span>{t.message_type === 'MEDIA' ? 'Media' : 'Teks'}</span>
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                t.is_active
                                  ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {t.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                        </div>

                        {!isViewer && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditTemplateModal(t)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              title="Ubah template"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={deleteTemplateMutation.isPending}
                              onClick={() => handleDeleteTemplate(t)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                              title="Hapus template"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      {t.message_type === 'MEDIA' && (
                        <div className="text-[11px] font-mono text-purple-700 dark:text-purple-300 bg-purple-50/70 dark:bg-purple-950/30 px-2.5 py-1.5 rounded-xl border border-purple-200/70 dark:border-purple-900/50 break-all">
                          Media: {mediaFile ? mediaFile.filename : t.media_id}
                        </div>
                      )}

                      {t.body ? (
                        <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words line-clamp-4 bg-slate-50 dark:bg-slate-950/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                          {t.body}
                        </p>
                      ) : (
                        <p className="text-xs italic text-slate-400">
                          Tanpa caption teks
                        </p>
                      )}
                    </div>

                    <div className="text-[10px] text-slate-400 font-mono">
                      Diperbarui: {new Date(t.updated_at).toLocaleString('id-ID')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {templatesTotalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                Halaman {templatesPage} dari {templatesTotalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={templatesPage <= 1}
                  onClick={() => setTemplatesPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={templatesPage >= templatesTotalPages}
                  onClick={() =>
                    setTemplatesPage((p) => Math.min(templatesTotalPages, p + 1))
                  }
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 3: PENGATURAN BLASTING */}
      {/* ========================================== */}
      {activeTab === 'settings' && (
        <form
          onSubmit={handleSettingsSubmit}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-6"
        >
          {settingsQuery.isLoading ? (
            <LoadingState message="Memuat pengaturan blasting..." />
          ) : (
            <>
              {settingsError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{settingsError}</span>
                </div>
              )}

              {/* Nomor Pengirim */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                  Nomor Pengirim Default (boleh lebih dari 1)
                </label>
                {sessions.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Belum ada sesi WhatsApp di workspace ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {sessions.map((s) => {
                      const checked = settingsForm.session_ids.includes(s.id);
                      const connected = s.status === 'CONNECTED';
                      return (
                        <label
                          key={s.id}
                          className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-xs transition ${
                            checked
                              ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                          } ${isViewer ? 'opacity-75' : 'cursor-pointer'}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              disabled={isViewer}
                              checked={checked}
                              onChange={() =>
                                setSettingsForm((prev) => ({
                                  ...prev,
                                  session_ids: toggleIdInList(prev.session_ids, s.id),
                                }))
                              }
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">
                                {s.session_name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {s.phone_number || s.id.slice(0, 8)}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              connected
                                ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {s.status}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Template Default */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                  Template Default untuk Diacak
                </label>
                {activeTemplates.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Belum ada template aktif. Tambahkan template terlebih dahulu di tab Template Pesan.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeTemplates.map((t) => {
                      const checked = settingsForm.template_ids.includes(t.id);
                      return (
                        <label
                          key={t.id}
                          className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-xs transition ${
                            checked
                              ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                          } ${isViewer ? 'opacity-75' : 'cursor-pointer'}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              disabled={isViewer}
                              checked={checked}
                              onChange={() =>
                                setSettingsForm((prev) => ({
                                  ...prev,
                                  template_ids: toggleIdInList(prev.template_ids, t.id),
                                }))
                              }
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {t.name}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                            {t.message_type}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Strategi, Jeda & Batas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Strategi Rotasi Pengirim
                  </label>
                  <select
                    disabled={isViewer}
                    value={settingsForm.sender_strategy}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        sender_strategy: e.target.value as BlastSenderStrategy,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="ROUND_ROBIN">Bergantian (Round-Robin)</option>
                    <option value="RANDOM">Acak (Random)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Jeda Minimal (detik, min 10)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={3600}
                    disabled={isViewer}
                    value={settingsForm.delay_min_sec}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        delay_min_sec: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Jeda Maksimal (detik, maks 3600)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={3600}
                    disabled={isViewer}
                    value={settingsForm.delay_max_sec}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        delay_max_sec: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Batas Kirim / Nomor / Hari (1–1000)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    disabled={isViewer}
                    value={settingsForm.max_per_session_per_day}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        max_per_session_per_day: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Batas Penerima / Kampanye (1–2000)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    disabled={isViewer}
                    value={settingsForm.max_recipients_per_campaign}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        max_recipients_per_campaign: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Jam Operasional */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isViewer}
                    checked={settingsForm.quiet_hours_enabled}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        quiet_hours_enabled: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Aktifkan Jam Operasional Otomatis (Quiet Hours)</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Jam Mulai
                    </label>
                    <input
                      type="time"
                      disabled={isViewer || !settingsForm.quiet_hours_enabled}
                      value={settingsForm.send_window_start}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          send_window_start: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white disabled:opacity-50"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Jam Selesai
                    </label>
                    <input
                      type="time"
                      disabled={isViewer || !settingsForm.quiet_hours_enabled}
                      value={settingsForm.send_window_end}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          send_window_end: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white disabled:opacity-50"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Zona Waktu (IANA)
                    </label>
                    <select
                      disabled={isViewer}
                      value={settingsForm.timezone}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          timezone: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    >
                      {getTimezoneOptions(settingsForm.timezone).map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {!isViewer && (
                <div className="flex items-center justify-end">
                  <button
                    type="submit"
                    disabled={saveSettingsMutation.isPending}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 transition shadow-xs cursor-pointer"
                  >
                    {saveSettingsMutation.isPending
                      ? 'Menyimpan...'
                      : 'Simpan Pengaturan'}
                  </button>
                </div>
              )}
            </>
          )}
        </form>
      )}

      {/* ========================================== */}
      {/* MODAL: TAMBAH / EDIT TEMPLATE */}
      {/* ========================================== */}
      {templateModalOpen && !isViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setTemplateModalOpen(false)}
          />
          <form
            onSubmit={handleTemplateSubmit}
            className="relative z-10 w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="shrink-0 p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingTemplate ? 'Ubah Template Pesan' : 'Tambah Template Pesan'}
              </h3>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {tplError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                  {tplError}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nama Template
                </label>
                <input
                  type="text"
                  maxLength={120}
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="Contoh: Promo Akhir Bulan Variasi 1"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Jenis Pesan
                  </label>
                  <select
                    disabled={!!editingTemplate}
                    value={tplType}
                    onChange={(e) => setTplType(e.target.value as BlastTemplateType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white disabled:opacity-60"
                  >
                    <option value="TEXT">Teks</option>
                    <option value="MEDIA">Media + Caption</option>
                  </select>
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tplActive}
                      onChange={(e) => setTplActive(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Template Aktif</span>
                  </label>
                </div>
              </div>

              {tplType === 'MEDIA' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Pilih Berkas dari Pustaka Media
                  </label>
                  <select
                    required
                    value={tplMediaId}
                    onChange={(e) => setTplMediaId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="">-- Pilih berkas media --</option>
                    {mediaItems.map((m) => (
                      <option key={m.id} value={m.id}>
                        [{m.kind}] {m.filename}
                      </option>
                    ))}
                  </select>
                  {mediaItems.length === 0 && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Belum ada berkas di Pustaka Media. Unggah terlebih dahulu di menu Pustaka Media.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tplType === 'MEDIA' ? 'Caption (Opsional)' : 'Isi Pesan Teks'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTplBody((prev) => `${prev}{{name}}`)}
                      className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-mono font-bold cursor-pointer"
                    >
                      + {'{{name}}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTplBody((prev) => `${prev}{{phone}}`)}
                      className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-mono font-bold cursor-pointer"
                    >
                      + {'{{phone}}'}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={5}
                  maxLength={4096}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="Halo {{name}}, kami ada info terbaru untuk Anda..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="shrink-0 p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saveTemplateMutation.isPending}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {saveTemplateMutation.isPending ? 'Menyimpan...' : 'Simpan Template'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================== */}
      {/* DRAWER: DETAIL PENERIMA KAMPANYE */}
      {/* ========================================== */}
      {detailCampaignId && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setDetailCampaignId(null)}
          />
          <div className="relative z-10 w-full max-w-xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="shrink-0 p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {detailQuery.data?.meta?.campaign?.name || 'Detail Penerima'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daftar penerima dan status pengiriman
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailCampaignId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="shrink-0 px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { key: '', label: 'Semua' },
                  { key: 'PENDING', label: 'Menunggu' },
                  { key: 'QUEUED', label: 'Diantrekan' },
                  { key: 'SENT', label: 'Terkirim' },
                  { key: 'FAILED', label: 'Gagal' },
                  { key: 'SKIPPED', label: 'Dilewati' },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    setDetailStatusFilter(f.key);
                    setDetailPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition ${
                    detailStatusFilter === f.key
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5">
              {detailQuery.isLoading ? (
                <LoadingState message="Memuat daftar penerima..." />
              ) : detailQuery.isError ? (
                <ErrorState
                  message={(detailQuery.error as Error).message}
                  onRetry={() => detailQuery.refetch()}
                />
              ) : (detailQuery.data?.items || []).length === 0 ? (
                <p className="text-center text-xs text-slate-400 py-8">
                  Tidak ada penerima pada filter ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(detailQuery.data?.items || []).map((r) => {
                    const st = RECIPIENT_STATUS_META[r.status] || RECIPIENT_STATUS_META.PENDING;
                    const sess = r.assigned_session_id
                      ? sessionById.get(r.assigned_session_id)
                      : null;
                    const tpl = r.assigned_template_id
                      ? templateById.get(r.assigned_template_id)
                      : null;
                    return (
                      <div key={r.id} className="py-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-slate-900 dark:text-white break-all">
                              +{r.phone}
                            </span>
                            {r.name && (
                              <span className="ml-2 text-slate-600 dark:text-slate-300">
                                ({r.name})
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.className}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {sess && <span>Pengirim: {sess.session_name}</span>}
                          {tpl && <span>Template: {tpl.name}</span>}
                          {r.error_code && (
                            <span className="text-rose-600 dark:text-rose-400 font-mono">
                              Galat: {r.error_code}
                            </span>
                          )}
                          {r.processed_at && (
                            <span className="font-mono">
                              {new Date(r.processed_at).toLocaleString('id-ID')}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {detailQuery.data?.meta && (
              <div className="shrink-0 p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Total: {detailQuery.data.meta.total} penerima (Hal. {detailPage})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={detailPage <= 1}
                    onClick={() => setDetailPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={
                      detailPage * 25 >= (detailQuery.data.meta.total || 0)
                    }
                    onClick={() => setDetailPage((p) => p + 1)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* WIZARD 3 LANGKAH: KAMPANYE BARU */}
      {/* ========================================== */}
      {wizardOpen && !isViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setWizardOpen(false)}
          />
          <div className="relative z-10 w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
            {/* Wizard Header */}
            <div className="shrink-0 p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Buat Kampanye Blasting Baru
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Langkah {wizardStep} dari 3 —{' '}
                  {wizardStep === 1
                    ? 'Pilih Penerima'
                    : wizardStep === 2
                    ? 'Template, Pengirim & Jam Operasional'
                    : 'Ringkasan & Peringatan Risiko'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Wizard Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {wizError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{wizError}</span>
                </div>
              )}

              {wizardStep === 1 && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nama Kampanye
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={wizName}
                      onChange={(e) => setWizName(e.target.value)}
                      placeholder="Contoh: Info Promo Desember"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Sumber 1: Kontak Tersimpan */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        1. Kontak Tersimpan WAZAP
                      </span>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={wizAllContacts}
                          onChange={(e) => setWizAllContacts(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600"
                        />
                        <span>
                          Pilih semua kontak bernomor (
                          {contactsTotal > 100 ? `total ${contactsTotal} kontak` : phoneContacts.length}
                          )
                        </span>
                      </label>
                    </div>

                    {lidOnlyContactsCount > 0 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {lidOnlyContactsCount} kontak tanpa nomor tidak dapat dipilih (otomatis dilewati).
                      </p>
                    )}

                    {!wizAllContacts && (
                      <div className="space-y-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={wizContactSearch}
                            onChange={(e) => setWizContactSearch(e.target.value)}
                            placeholder="Cari nama atau nomor kontak..."
                            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                          />
                        </div>

                        <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                          {contactsQuery.isLoading ? (
                            <p className="p-3 text-xs text-slate-400">Memuat kontak...</p>
                          ) : filteredPhoneContacts.length === 0 ? (
                            <p className="p-3 text-xs text-slate-400">
                              Tidak ada kontak bernomor yang cocok.
                            </p>
                          ) : (
                            filteredPhoneContacts.map((c) => {
                              const phone = c.phone!;
                              const checked = wizSelectedPhones.includes(phone);
                              return (
                                <label
                                  key={phone}
                                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setWizSelectedPhones((prev) =>
                                          toggleIdInList(prev, phone)
                                        )
                                      }
                                      className="rounded border-slate-300 text-emerald-600"
                                    />
                                    <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                      +{phone}
                                    </span>
                                    {c.name && (
                                      <span className="text-slate-500 dark:text-slate-400 truncate">
                                        — {c.name}
                                      </span>
                                    )}
                                  </div>
                                </label>
                              );
                            })
                          )}
                        </div>
                        {contactsTotalPages > 1 && (
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                            <span>
                              Halaman {wizContactsPage} dari {contactsTotalPages} ({wizSelectedPhones.length} dipilih)
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={wizContactsPage <= 1}
                                onClick={() => setWizContactsPage((p) => Math.max(1, p - 1))}
                                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={wizContactsPage >= contactsTotalPages}
                                onClick={() =>
                                  setWizContactsPage((p) => Math.min(contactsTotalPages, p + 1))
                                }
                                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sumber 2: Tempel Manual */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      2. Tempel Daftar Nomor Manual (Opsional)
                    </label>
                    <textarea
                      rows={4}
                      value={wizManualText}
                      onChange={(e) => setWizManualText(e.target.value)}
                      placeholder={'081234567890,Budi\n6281298765432,Siti\n081311112222'}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Satu penerima per baris (<code className="font-mono">nomor</code> atau <code className="font-mono">nomor,nama</code>), atau beberapa nomor dipisah koma. Awalan 0 otomatis dinormalisasi ke 62.
                    </p>
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      Pilih Nomor Pengirim ({wizSessionIds.length} dipilih)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {sessions.map((s) => {
                        const checked = wizSessionIds.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${
                              checked
                                ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setWizSessionIds((prev) =>
                                    toggleIdInList(prev, s.id)
                                  )
                                }
                                className="rounded border-slate-300 text-emerald-600"
                              />
                              <span className="font-semibold text-slate-900 dark:text-white truncate">
                                {s.session_name}
                              </span>
                            </div>
                            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                              {s.status}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      Pilih Template Acak ({wizTemplateIds.length} dipilih)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeTemplates.map((t) => {
                        const checked = wizTemplateIds.includes(t.id);
                        return (
                          <label
                            key={t.id}
                            className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${
                              checked
                                ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setWizTemplateIds((prev) =>
                                    toggleIdInList(prev, t.id)
                                  )
                                }
                                className="rounded border-slate-300 text-emerald-600"
                              />
                              <span className="font-semibold text-slate-900 dark:text-white truncate">
                                {t.name}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-500">
                              {t.message_type}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Strategi
                      </label>
                      <select
                        value={wizStrategy}
                        onChange={(e) =>
                          setWizStrategy(e.target.value as BlastSenderStrategy)
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="ROUND_ROBIN">Round-Robin</option>
                        <option value="RANDOM">Acak</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Jeda Min (dtk)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={3600}
                        value={wizDelayMin}
                        onChange={(e) => setWizDelayMin(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Jeda Maks (dtk)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={3600}
                        value={wizDelayMax}
                        onChange={(e) => setWizDelayMax(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Maks / Sesi / Hari
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={wizMaxPerDay}
                        onChange={(e) => setWizMaxPerDay(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Batas Kampanye
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={wizMaxSendLimit}
                        onChange={(e) =>
                          setWizMaxSendLimit(Number(e.target.value))
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wizQuietEnabled}
                        onChange={(e) => setWizQuietEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      <span>Batasi Jam Operasional Kirim</span>
                    </label>
                    {wizQuietEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="time"
                          value={wizWindowStart}
                          onChange={(e) => setWizWindowStart(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                        <input
                          type="time"
                          value={wizWindowEnd}
                          onChange={(e) => setWizWindowEnd(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                        <select
                          value={wizTimezone}
                          onChange={(e) => setWizTimezone(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        >
                          {getTimezoneOptions(wizTimezone).map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                        </select>
                        {contactsTotalPages > 1 && (
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                            <span>
                              Halaman {wizContactsPage} dari {contactsTotalPages} ({wizSelectedPhones.length} dipilih)
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={wizContactsPage <= 1}
                                onClick={() => setWizContactsPage((p) => Math.max(1, p - 1))}
                                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={wizContactsPage >= contactsTotalPages}
                                onClick={() =>
                                  setWizContactsPage((p) => Math.min(contactsTotalPages, p + 1))
                                }
                                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Nama Kampanye</span>
                      <span className="font-bold text-slate-900 dark:text-white">{wizName}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Perkiraan Penerima</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {estimatedRecipientCount} nomor (batas {wizMaxSendLimit})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Nomor Pengirim</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {wizSessionIds.length} sesi ({wizStrategy})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Template Acak</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {wizTemplateIds.length} template
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Estimasi Durasi Kirim</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                        {formatDurationEstimate(estimatedDurationSec)}
                      </span>
                    </div>
                  </div>

                  {/* Peringatan Risiko Blokir WhatsApp */}
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1.5">
                    <div className="flex items-center gap-2 font-bold">
                      <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>Peringatan Risiko Blokir WhatsApp</span>
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      WAZAP menggunakan protokol Baileys (WhatsApp Web tidak resmi). Variasi template, jeda acak, rotasi nomor, dan jam operasional hanya membantu mengurangi pola pengiriman massal, <strong>tidak menjamin nomor bebas dari pembatasan atau pemblokiran WhatsApp</strong> apabila penerima melaporkan pesan sebagai spam.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Wizard Footer */}
            <div className="shrink-0 p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              {wizardStep > 1 ? (
                <button
                  type="button"
                  onClick={() => setWizardStep((s) => (s === 3 ? 2 : 1))}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Kembali
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setWizardOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
              )}

              {wizardStep === 1 && (
                <button
                  type="button"
                  onClick={goToWizardStep2}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Lanjut
                </button>
              )}
              {wizardStep === 2 && (
                <button
                  type="button"
                  onClick={goToWizardStep3}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Tinjau Ringkasan
                </button>
              )}
              {wizardStep === 3 && (
                <button
                  type="button"
                  disabled={createCampaignMutation.isPending}
                  onClick={handleCreateCampaign}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {createCampaignMutation.isPending
                    ? 'Membuat Kampanye...'
                    : 'Buat Kampanye'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
