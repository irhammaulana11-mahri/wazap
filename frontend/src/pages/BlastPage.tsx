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
  UpdateBlastCampaignBody,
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
  RotateCcw,
  Copy,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  X,
  CheckCircle2,
  Check,
  ShieldAlert,
  Search,
  Smartphone,
  Ban,
  Send,
  Download,
} from 'lucide-react';
import { OptoutTab } from '../components/blast/OptoutTab';
import { ScheduleModal } from '../components/blast/ScheduleModal';
import { TestSendModal } from '../components/blast/TestSendModal';

type BlastTab = 'campaigns' | 'templates' | 'optouts' | 'settings';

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
  SCHEDULED: {
    label: 'Terjadwal',
    className:
      'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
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
    return 'Template masih dipakai kampanye yang terjadwal, sedang berjalan, atau dijeda. Selesaikan atau batalkan kampanye terlebih dahulu.';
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
  if (code === 'SPINTAX_TOO_COMPLEX') {
    return 'Variasi {a|b} terlalu rumit: maksimal 20 grup dan 10 pilihan per grup.';
  }
  if (code === 'SCHEDULE_IN_PAST') {
    return 'Waktu jadwal sudah lewat atau terlalu dekat; pilih waktu yang lebih jauh ke depan.';
  }
  if (code === 'SCHEDULE_TOO_FAR') {
    return 'Waktu jadwal paling jauh 60 hari ke depan.';
  }
  if (code === 'NOTHING_TO_RETRY') {
    return 'Tidak ada penerima yang dapat dikirim ulang (yang tersisa bukan pengguna WhatsApp atau hasilnya tidak pasti).';
  }
  if (code === 'INVALID_STATE') {
    return 'Status kampanye sudah berubah atau tidak mengizinkan tindakan ini. Daftar diperbarui.';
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

const CSV_MAX_BYTES = 700 * 1024;

/** Perkiraan jumlah baris data CSV (tanpa header); hitungan pasti dari server setelah kampanye dibuat. */
const countCsvRows = (raw: string): number => {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return 0;
  return /\d{6,}/.test(lines[0]!) ? lines.length : lines.length - 1;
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
  if (form.warmup_enabled) {
    const st = form.warmup_start_per_day;
    const sp = form.warmup_step_per_day;
    if (!Number.isInteger(st) || st! < 1 || st! > 1000) return 'Warm-up: pesan hari pertama harus bilangan bulat 1 sampai 1000.';
    if (!Number.isInteger(sp) || sp! < 1 || sp! > 500) return 'Warm-up: tambahan per hari harus bilangan bulat 1 sampai 500.';
  }
  return null;
};

/** Isian warm-up yang aman dikirim: bila saklar mati, nilai yang tidak valid diganti bawaan agar server tidak menolak isian tersembunyi. */
const safeWarmup = (enabled: boolean, start: number | undefined, step: number | undefined) => ({
  warmup_enabled: enabled,
  warmup_start_per_day: Number.isInteger(start) && start! >= 1 && start! <= 1000 ? start! : 20,
  warmup_step_per_day: Number.isInteger(step) && step! >= 1 && step! <= 500 ? step! : 10,
});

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
  const [tplSamples, setTplSamples] = useState<string[] | null>(null);

  // Settings form state (tanpa pilihan nomor pengirim & template default)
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
    optout_hint: null,
    warmup_enabled: false,
    warmup_start_per_day: 20,
    warmup_step_per_day: 10,
  });
  const [settingsKeywords, setSettingsKeywords] = useState('STOP, BERHENTI, UNSUBSCRIBE');
  const [settingsError, setSettingsError] = useState('');

  // 4-step Campaign Wizard state (Create & Edit)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<BlastCampaignItem | null>(
    null
  );
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [wizName, setWizName] = useState('');
  const [wizSessionIds, setWizSessionIds] = useState<string[]>([]);
  const [wizTemplateIds, setWizTemplateIds] = useState<string[]>([]);
  const [wizTemplateSearch, setWizTemplateSearch] = useState('');
  const [wizAllContacts, setWizAllContacts] = useState(false);
  const [wizSelectedPhones, setWizSelectedPhones] = useState<string[]>([]);
  const [wizContactsPage, setWizContactsPage] = useState(1);
  const [wizContactSearch, setWizContactSearch] = useState('');
  const [wizManualText, setWizManualText] = useState('');
  const [wizCsvText, setWizCsvText] = useState('');
  const [wizCsvName, setWizCsvName] = useState('');
  const [wizFilterSource, setWizFilterSource] = useState<'' | 'chat' | 'group'>('');
  const [wizActiveDays, setWizActiveDays] = useState('');
  const [wizGroupIds, setWizGroupIds] = useState<string[]>([]);
  const [wizStrategy, setWizStrategy] = useState<BlastSenderStrategy>('ROUND_ROBIN');
  const [wizDelayMin, setWizDelayMin] = useState(10);
  const [wizDelayMax, setWizDelayMax] = useState(60);
  const [wizMaxPerDay, setWizMaxPerDay] = useState(100);
  const [wizMaxSendLimit, setWizMaxSendLimit] = useState(200);
  const [wizQuietEnabled, setWizQuietEnabled] = useState(true);
  const [wizWindowStart, setWizWindowStart] = useState('08:00');
  const [wizWindowEnd, setWizWindowEnd] = useState('20:00');
  const [wizTimezone, setWizTimezone] = useState('Asia/Jakarta');
  const [wizOptoutHint, setWizOptoutHint] = useState('');
  const [wizWarmup, setWizWarmup] = useState(false);
  const [wizWarmStart, setWizWarmStart] = useState(20);
  const [wizWarmStep, setWizWarmStep] = useState(10);
  const [wizWeights, setWizWeights] = useState<Record<string, number>>({});
  const [wizError, setWizError] = useState('');
  // Sumber isi pesan: template (bawaan) atau CSV (teks per penerima, media opsional langsung di kampanye)
  const [wizMode, setWizMode] = useState<'template' | 'csv'>('template');
  const [wizMediaId, setWizMediaId] = useState('');
  const [wizFallbackBody, setWizFallbackBody] = useState('');

  // ==========================================
  // QUERIES
  // ==========================================
  const campaignsQuery = useQuery({
    queryKey: ['blast-campaigns', campaignsPage],
    queryFn: () => api.listBlastCampaigns(campaignsPage, 15),
    refetchInterval: (query) => {
      const hasRunning = query.state.data?.items?.some(
        (c) => c.status === 'RUNNING' || c.status === 'SCHEDULED'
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
    enabled: activeTab === 'templates' || templateModalOpen || (wizardOpen && wizMode === 'csv'),
  });

  const contactsQuery = useQuery({
    queryKey: ['blast-wizard-contacts', wizContactsPage],
    queryFn: () => api.getContacts(wizContactsPage, 100),
    enabled: wizardOpen && !editingCampaign,
  });

  const groupsQuery = useQuery({
    queryKey: ['blast-wizard-groups', (sessionsQuery.data || []).map((s) => s.id).join(',')],
    queryFn: async () => {
      const all = await Promise.allSettled(
        (sessionsQuery.data || []).map((s) =>
          api.getSessionGroups(s.id, 1, 100).then((r) =>
            r.data.filter((g) => g.enabled && !g.left).map((g) => ({ ...g, sessionName: s.session_name }))
          )
        )
      );
      const ok = all.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      const failed = all.length - ok.length;
      if (all.length > 0 && ok.length === 0) throw new Error('Gagal memuat daftar grup.');
      return { groups: ok.flat(), failed };
    },
    enabled: wizardOpen && !editingCampaign && (sessionsQuery.data || []).length > 0,
  });

  const wizGroups = groupsQuery.data?.groups ?? [];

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

  const statsQuery = useQuery({
    queryKey: ['blast-campaign-stats', detailCampaignId],
    queryFn: () => api.getBlastCampaignStats(detailCampaignId!),
    enabled: !!detailCampaignId,
    refetchInterval: () => (detailQuery.data?.meta?.campaign?.status === 'RUNNING' ? 15000 : false),
  });

  useEffect(() => {
    if (settingsQuery.data) {
      const s = settingsQuery.data;
      setSettingsForm({
        session_ids: [],
        template_ids: [],
        sender_strategy: s.sender_strategy,
        delay_min_sec: s.delay_min_sec,
        delay_max_sec: s.delay_max_sec,
        max_per_session_per_day: s.max_per_session_per_day,
        max_recipients_per_campaign: s.max_recipients_per_campaign,
        quiet_hours_enabled: s.quiet_hours_enabled,
        send_window_start: s.send_window_start,
        send_window_end: s.send_window_end,
        timezone: s.timezone,
        optout_hint: s.optout_hint,
        warmup_enabled: s.warmup_enabled,
        warmup_start_per_day: s.warmup_start_per_day,
        warmup_step_per_day: s.warmup_step_per_day,
      });
      setSettingsKeywords((s.optout_keywords || []).join(', '));
    }
  }, [settingsQuery.data]);

  const sessions = sessionsQuery.data || [];
  const templates = templatesQuery.data?.items || [];
  const allTemplates = allTemplatesQuery.data?.items || templates;
  const activeTemplates = useMemo(
    () => allTemplates.filter((t) => t.is_active),
    [allTemplates]
  );
  const filteredWizardTemplates = useMemo(() => {
    const q = wizTemplateSearch.trim().toLowerCase();
    if (!q) return activeTemplates;
    return activeTemplates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.body || '').toLowerCase().includes(q)
    );
  }, [activeTemplates, wizTemplateSearch]);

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
  const contactsTotal =
    (contactsQuery.data?.meta as { total?: number } | undefined)?.total ??
    rawContacts.length;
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

  const [testSendTemplate, setTestSendTemplate] = useState<BlastTemplateItem | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<BlastCampaignItem | null>(null);
  const scheduleMutation = useMutation({
    mutationFn: ({ id, at }: { id: string; at: string }) => api.scheduleBlastCampaign(id, at),
    onSuccess: () => {
      setScheduleTarget(null);
      showToast('success', 'Kampanye dijadwalkan.');
      invalidateBlast();
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal menjadwalkan kampanye.'));
      if (err?.code === 'INVALID_STATE') { setScheduleTarget(null); invalidateBlast(); }
    },
  });

  const unscheduleMutation = useMutation({
    mutationFn: (id: string) => api.unscheduleBlastCampaign(id),
    onSuccess: () => {
      showToast('info', 'Jadwal kampanye dibatalkan.');
      invalidateBlast();
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal membatalkan jadwal.'));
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

  const [retryBusyId, setRetryBusyId] = useState<string | null>(null);

  const deleteCampaignMutation = useMutation({
    mutationFn: (id: string) => api.deleteBlastCampaign(id),
    onSuccess: () => {
      showToast('success', 'Kampanye blasting berhasil dihapus.');
      invalidateBlast();
    },
    onError: (err: any) => {
      showToast('error', mapBlastError(err, 'Gagal menghapus kampanye.'));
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

  const updateCampaignMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateBlastCampaignBody }) =>
      api.updateBlastCampaign(id, body),
    onSuccess: (res) => {
      setWizardOpen(false);
      setEditingCampaign(null);
      showToast('success', `Kampanye "${res.name}" berhasil diperbarui.`);
      invalidateBlast();
    },
    onError: (err: any) => {
      setWizError(mapBlastError(err, 'Gagal memperbarui kampanye blasting.'));
      if (err?.code === 'INVALID_STATE') invalidateBlast();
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

  const [exportBusy, setExportBusy] = useState(false);
  const handleExportCsv = async () => {
    if (!detailCampaignId || exportBusy) return;
    setExportBusy(true);
    try {
      const blob = await api.exportBlastCampaignCsv(detailCampaignId, detailStatusFilter || undefined);
      const name = (detailQuery.data?.meta?.campaign?.name || 'kampanye').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'kampanye';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kampanye-${name}${detailStatusFilter ? `-${detailStatusFilter.toLowerCase()}` : ''}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('success', 'Hasil kampanye diunduh sebagai CSV.');
    } catch (err: any) {
      showToast('error', mapBlastError(err, 'Gagal mengunduh hasil kampanye.'));
    } finally {
      setExportBusy(false);
    }
  };

  const previewTemplateMutation = useMutation({
    mutationFn: () => api.previewBlastTemplate(tplBody),
    onSuccess: (r) => setTplSamples(r.samples),
    onError: (err: any) => showToast('error', mapBlastError(err, 'Gagal membuat contoh pesan.')),
  });

  const saveSettingsMutation = useMutation({
    mutationFn: (body: PutBlastSettingsBody) =>
      api.updateBlastSettings({
        ...body,
        session_ids: [],
        template_ids: [],
      }),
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

  const handleRetryFailed = async (c: BlastCampaignItem) => {
    if (isViewer || retryBusyId) return;
    const ok = await confirm({
      title: `Kirim ulang yang gagal: "${c.name}"?`,
      message:
        `Penerima berstatus Gagal dan Dilewati (${c.failed_count + c.skipped_count}) dikembalikan ke antrean pada kampanye ini. ` +
        'Penerima yang sudah terkirim tidak dikirimi lagi. Nomor yang bukan pengguna WhatsApp dan hasil yang tidak pasti tidak ikut. ' +
        'Kampanye akan berstatus Dijeda; tekan Lanjutkan untuk mengirim.',
      confirmLabel: 'Kirim Ulang',
      cancelLabel: 'Batal',
      variant: 'warning',
    });
    if (!ok) return;
    setRetryBusyId(c.id);
    try {
      const res = await api.retryFailedBlastCampaign(c.id);
      showToast('success', `${res.retry.reset} penerima dikembalikan ke antrean. Tekan Lanjutkan untuk mengirim.`);
      invalidateBlast();
      if (res.retry.excluded_uncertain > 0) {
        const again = await confirm({
          title: 'Sertakan penerima dengan hasil tidak pasti?',
          message:
            `${res.retry.excluded_uncertain} penerima berstatus tidak pasti: pesannya MUNGKIN sudah terkirim. ` +
            'Mengirim ulang dapat menyebabkan pesan ganda ke penerima tersebut. Lanjutkan hanya bila Anda menerima risiko itu.',
          confirmLabel: 'Kirim Ulang Juga',
          cancelLabel: 'Jangan',
          variant: 'danger',
        });
        if (again) {
          const res2 = await api.retryFailedBlastCampaign(c.id, true);
          showToast('info', `${res2.retry.reset} penerima dengan hasil tidak pasti ikut dikembalikan ke antrean.`);
          invalidateBlast();
        }
      }
    } catch (err: any) {
      showToast('error', mapBlastError(err, 'Gagal mengirim ulang penerima yang gagal.'));
      if (err?.code === 'INVALID_STATE') invalidateBlast();
    } finally {
      setRetryBusyId(null);
    }
  };

  const handleDuplicateCampaign = async (c: BlastCampaignItem) => {
    if (isViewer || retryBusyId) return;
    const ok = await confirm({
      title: `Duplikat kampanye "${c.name}"?`,
      message:
        `Dibuat kampanye baru berstatus Draf dengan pengaturan yang sama dan ${c.total_recipients} penerima yang sama. ` +
        'Penerima yang sudah menerima pesan akan menerimanya lagi bila kampanye dijalankan. ' +
        'Mengirim pesan yang sama berulang ke nomor yang sama meningkatkan risiko dilaporkan sebagai spam atau diblokir WhatsApp.',
      confirmLabel: 'Buat Duplikat',
      cancelLabel: 'Batal',
      variant: 'warning',
    });
    if (!ok) return;
    setRetryBusyId(c.id);
    try {
      const n = await api.duplicateBlastCampaign(c.id);
      showToast('success', `Kampanye "${n.name}" dibuat sebagai Draf.`);
      invalidateBlast();
    } catch (err: any) {
      showToast('error', mapBlastError(err, 'Gagal menduplikat kampanye.'));
    } finally {
      setRetryBusyId(null);
    }
  };

  const handleDeleteCampaign = async (c: BlastCampaignItem) => {
    if (isViewer || c.status === 'RUNNING') return;
    const ok = await confirm({
      title: `Hapus kampanye "${c.name}"?`,
      message:
        'Kampanye dan daftar penerimanya akan dihapus permanen. Pesan yang sudah masuk antrean tetap berjalan.',
      confirmLabel: 'Hapus Kampanye',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    deleteCampaignMutation.mutate(c.id);
  };

  const openNewTemplateModal = () => {
    setEditingTemplate(null);
    setTplName('');
    setTplType('TEXT');
    setTplBody('');
    setTplMediaId('');
    setTplActive(true);
    setTplError('');
    setTplSamples(null);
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
    setTplSamples(null);
    setTemplateModalOpen(true);
  };

  const handleDeleteTemplate = async (t: BlastTemplateItem) => {
    if (isViewer) return;
    const ok = await confirm({
      title: `Hapus template "${t.name}"?`,
      message:
        'Template yang sedang dipakai kampanye aktif tidak dapat dihapus.',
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
    } else if (!tplMediaId) {
      setTplError('Pilih berkas media dari Pustaka Media.');
      return;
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
    const keywords = settingsKeywords.split(',').map((k) => k.trim()).filter(Boolean);
    if (keywords.length < 1 || keywords.length > 10 || keywords.some((k) => k.length > 32)) {
      setSettingsError('Kata kunci berhenti: isi 1 sampai 10 kata (dipisah koma), masing-masing paling banyak 32 karakter.');
      return;
    }
    saveSettingsMutation.mutate({
      ...settingsForm,
      ...safeWarmup(!!settingsForm.warmup_enabled, settingsForm.warmup_start_per_day, settingsForm.warmup_step_per_day),
      optout_keywords: keywords,
    });
  };

  const openCampaignWizard = () => {
    const s = settingsQuery.data;
    setEditingCampaign(null);
    setWizName('');
    setWizSessionIds([]);
    setWizTemplateIds([]);
    setWizTemplateSearch('');
    setWizAllContacts(false);
    setWizSelectedPhones([]);
    setWizContactsPage(1);
    setWizContactSearch('');
    setWizManualText('');
    setWizCsvText('');
    setWizCsvName('');
    setWizFilterSource('');
    setWizActiveDays('');
    setWizGroupIds([]);
    setWizStrategy(s?.sender_strategy || 'ROUND_ROBIN');
    setWizDelayMin(s?.delay_min_sec ?? 10);
    setWizDelayMax(s?.delay_max_sec ?? 60);
    setWizMaxPerDay(s?.max_per_session_per_day ?? 100);
    setWizMaxSendLimit(s?.max_recipients_per_campaign ?? 200);
    setWizQuietEnabled(s?.quiet_hours_enabled ?? true);
    setWizWindowStart(s?.send_window_start || '08:00');
    setWizWindowEnd(s?.send_window_end || '20:00');
    setWizTimezone(s?.timezone || 'Asia/Jakarta');
    setWizOptoutHint(s?.optout_hint ?? '');
    setWizWarmup(s?.warmup_enabled ?? false);
    setWizWarmStart(s?.warmup_start_per_day ?? 20);
    setWizWarmStep(s?.warmup_step_per_day ?? 10);
    setWizWeights({});
    setWizMode('template');
    setWizMediaId('');
    setWizFallbackBody('');
    setWizError('');
    setWizardStep(1);
    setWizardOpen(true);
  };

  const openEditCampaignWizard = (c: BlastCampaignItem) => {
    setEditingCampaign(c);
    setWizName(c.name);
    setWizSessionIds(c.session_ids || []);
    setWizTemplateIds(c.template_ids || []);
    setWizTemplateSearch('');
    setWizAllContacts(false);
    setWizSelectedPhones([]);
    setWizContactSearch('');
    setWizManualText('');
    setWizCsvText('');
    setWizCsvName('');
    setWizFilterSource('');
    setWizActiveDays('');
    setWizGroupIds([]);
    setWizStrategy(c.sender_strategy);
    setWizDelayMin(c.delay_min_sec);
    setWizDelayMax(c.delay_max_sec);
    setWizMaxPerDay(c.max_per_session_per_day);
    setWizMaxSendLimit(c.max_send_limit);
    setWizQuietEnabled(c.quiet_hours_enabled);
    setWizWindowStart(c.send_window_start);
    setWizWindowEnd(c.send_window_end);
    setWizTimezone(c.timezone);
    setWizOptoutHint(c.optout_hint ?? '');
    setWizWarmup(c.warmup_enabled);
    setWizWarmStart(c.warmup_start_per_day);
    setWizWarmStep(c.warmup_step_per_day);
    setWizWeights(c.template_weights ?? {});
    setWizMode(c.own_content ? 'csv' : 'template');
    setWizMediaId(c.media_id ?? '');
    setWizFallbackBody(c.fallback_body ?? '');
    setWizError('');
    setWizardStep(1);
    setWizardOpen(true);
  };

  const toggleIdInList = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const estimatedRecipientCount = useMemo(() => {
    if (editingCampaign) return editingCampaign.total_recipients;
    const contactPart = wizAllContacts
      ? contactsTotal
      : wizSelectedPhones.length;
    const manualPart = countManualLines(wizManualText);
    const groupPart = wizGroups.filter((g) => wizGroupIds.includes(g.id)).reduce((n, g) => n + g.participant_count, 0);
    return Math.min(wizMaxSendLimit, contactPart + manualPart + countCsvRows(wizCsvText) + groupPart);
  }, [
    editingCampaign,
    wizAllContacts,
    contactsTotal,
    wizSelectedPhones.length,
    wizManualText,
    wizCsvText,
    wizGroupIds,
    wizGroups,
    wizMaxSendLimit,
  ]);

  const estimatedDurationSec = useMemo(() => {
    if (estimatedRecipientCount <= 0) return 0;
    const avgDelay = (wizDelayMin + wizDelayMax) / 2;
    const senderCount = Math.max(1, wizSessionIds.length);
    return Math.round((estimatedRecipientCount * avgDelay) / senderCount);
  }, [estimatedRecipientCount, wizDelayMin, wizDelayMax, wizSessionIds.length]);

  /** Unduh contoh CSV (pemisah titik koma agar terbuka rapi di Excel berlokal Indonesia; impor mengenali koma, titik koma, dan tab). */
  const downloadCsvTemplate = () => {
    const rows = [
      ['nomor', 'nama', 'pesan'],
      ['081234567890', 'Ani', 'Halo {{name}}, tagihan Anda bulan ini Rp 150.000. Terima kasih.'],
      ['081234567891', 'Budi', 'Halo {{name}}, pesanan Anda sudah siap diambil.'],
      ['081234567892', 'Citra', ''],
    ];
    const q = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const text = '\uFEFF' + rows.map((r) => r.map(q).join(';')).join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'contoh-blasting.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const readCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > CSV_MAX_BYTES) {
      setWizError('Berkas CSV terlalu besar (maksimal 700 KB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setWizError('');
      setWizCsvText(String(reader.result ?? ''));
      setWizCsvName(f.name);
    };
    reader.onerror = () => setWizError('Berkas CSV tidak dapat dibaca.');
    reader.readAsText(f);
  };

  const goToStep2FromStep1 = () => {
    setWizError('');
    if (!wizName.trim() || wizName.trim().length > 120) {
      setWizError('Nama kampanye wajib diisi (1–120 karakter).');
      return;
    }
    if (wizSessionIds.length === 0) {
      setWizError('Pilih minimal 1 nomor pengirim WhatsApp.');
      return;
    }
    setWizardStep(2);
  };

  /** Hanya bobot template yang masih dipilih; kosong bila tak ada yang diubah dari bawaan. */
  const weightsPayload = (): Record<string, number> =>
    Object.fromEntries(
      Object.entries(wizWeights)
        .filter(([id]) => wizTemplateIds.includes(id))
        .map(([id, v]) => [id, Math.max(0, Math.min(100, Math.floor(Number(v) || 0)))])
    );

  const goToStep3FromStep2 = () => {
    setWizError('');
    if (wizMode === 'template' && wizTemplateIds.length === 0) {
      setWizError('Pilih minimal 1 template pesan yang akan digunakan.');
      return;
    }
    if (wizMode === 'csv' && !editingCampaign && !wizCsvText.trim()) {
      setWizError('Pilih berkas CSV yang berisi nomor dan pesan.');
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
      warmup_enabled: wizWarmup,
      warmup_start_per_day: wizWarmStart,
      warmup_step_per_day: wizWarmStep,
    });
    if (check) {
      setWizError(check);
      return;
    }
    // Mode edit: penerima tidak diubah, langsung ke ringkasan (step 4)
    setWizardStep(editingCampaign || wizMode === 'csv' ? 4 : 3);
  };

  const goToStep4FromStep3 = () => {
    setWizError('');
    const hasContacts = wizAllContacts || wizSelectedPhones.length > 0 || wizGroupIds.length > 0;
    const hasManual = wizManualText.trim().length > 0 || wizCsvText.trim().length > 0;
    if (!hasContacts && !hasManual) {
      setWizError(
        'Pilih minimal 1 kontak tersimpan, masukkan daftar nomor manual, atau impor berkas CSV.'
      );
      return;
    }
    setWizardStep(4);
  };

  const handleSubmitWizard = () => {
    setWizError('');
    if (editingCampaign) {
      updateCampaignMutation.mutate({
        id: editingCampaign.id,
        body: {
          name: wizName.trim(),
          session_ids: wizSessionIds,
          ...(wizMode === 'template' ? { template_ids: wizTemplateIds, template_weights: weightsPayload() } : {}),
          sender_strategy: wizStrategy,
          delay_min_sec: wizDelayMin,
          delay_max_sec: wizDelayMax,
          max_per_session_per_day: wizMaxPerDay,
          max_send_limit: wizMaxSendLimit,
          quiet_hours_enabled: wizQuietEnabled,
          send_window_start: wizWindowStart,
          send_window_end: wizWindowEnd,
          timezone: wizTimezone.trim(),
          optout_hint: wizOptoutHint.trim() || null,
          ...safeWarmup(wizWarmup, wizWarmStart, wizWarmStep),
        },
      });
      return;
    }

    const body: CreateBlastCampaignBody = {
      name: wizName.trim(),
      recipients: wizMode === 'csv' ? { csv: wizCsvText.trim() } : {
        all_contacts: wizAllContacts || undefined,
        contacts:
          !wizAllContacts && wizSelectedPhones.length > 0
            ? wizSelectedPhones
            : undefined,
        manual: wizManualText.trim() || undefined,
        csv: wizCsvText.trim() || undefined,
        filter:
          wizAllContacts && (wizFilterSource || Number(wizActiveDays) > 0)
            ? {
                source: wizFilterSource || undefined,
                active_within_days: Number(wizActiveDays) > 0 ? Math.min(365, Math.floor(Number(wizActiveDays))) : undefined,
              }
            : undefined,
        group_ids: wizGroupIds.length > 0 ? wizGroupIds : undefined,
      },
      session_ids: wizSessionIds,
      ...(wizMode === 'template'
        ? { template_ids: wizTemplateIds, template_weights: weightsPayload() }
        : { content: { media_id: wizMediaId || null, body: wizFallbackBody.trim() || null } }),
      sender_strategy: wizStrategy,
      delay_min_sec: wizDelayMin,
      delay_max_sec: wizDelayMax,
      max_per_session_per_day: wizMaxPerDay,
      max_send_limit: wizMaxSendLimit,
      quiet_hours_enabled: wizQuietEnabled,
      send_window_start: wizWindowStart,
      send_window_end: wizWindowEnd,
      timezone: wizTimezone.trim(),
      optout_hint: wizOptoutHint.trim() || null,
      ...safeWarmup(wizWarmup, wizWarmStart, wizWarmStep),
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

  const wizardStepsMeta = editingCampaign
    ? [
        { step: 1 as const, label: 'Nama & Pengirim' },
        { step: 2 as const, label: wizMode === 'csv' ? 'Berkas CSV & Media' : 'Template Pesan' },
        { step: 4 as const, label: 'Ringkasan' },
      ]
    : wizMode === 'csv'
    ? [
        { step: 1 as const, label: 'Nama & Pengirim' },
        { step: 2 as const, label: 'Berkas CSV & Media' },
        { step: 4 as const, label: 'Ringkasan' },
      ]
    : [
        { step: 1 as const, label: 'Nama & Pengirim' },
        { step: 2 as const, label: 'Template Pesan' },
        { step: 3 as const, label: 'Penerima' },
        { step: 4 as const, label: 'Ringkasan' },
      ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </span>
            <span>Blasting Pesan</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Kirim pesan teks &amp; media dengan template acak, jeda acak, rotasi nomor pengirim, dan jam operasional otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeTab === 'campaigns' && !isViewer && (
            <button
              type="button"
              onClick={openCampaignWizard}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Kampanye Baru</span>
            </button>
          )}
          {activeTab === 'templates' && !isViewer && (
            <button
              type="button"
              onClick={openNewTemplateModal}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Template</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-1 inline-flex items-center gap-1 overflow-x-auto max-w-full shadow-xs">
        {(
          [
            { key: 'campaigns', label: 'Kampanye', icon: <Megaphone className="w-4 h-4" /> },
            { key: 'templates', label: 'Template Pesan', icon: <FileText className="w-4 h-4" /> },
            { key: 'optouts', label: 'Daftar Berhenti', icon: <Ban className="w-4 h-4" /> },
            { key: 'settings', label: 'Pengaturan Blasting', icon: <Sliders className="w-4 h-4" /> },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === t.key
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60'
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
                {lastImportBanner.summary.groups_skipped > 0 && (
                  <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300">
                    Grup dilewati: {lastImportBanner.summary.groups_skipped}
                  </span>
                )}
                {lastImportBanner.summary.opted_out > 0 && (
                  <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                    Dilewati (berhenti): {lastImportBanner.summary.opted_out}
                  </span>
                )}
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
              description="Siapkan template pesan dan atur jeda di Pengaturan Blasting, lalu buat kampanye pertama Anda."
              icon={<Megaphone className="w-8 h-8" />}
            />
          ) : (
            <div className="space-y-3.5">
              {campaigns.map((c) => {
                const doneCount = c.sent_count + c.failed_count + c.skipped_count;
                const progressPct =
                  c.total_recipients > 0
                    ? Math.min(100, Math.round((doneCount / c.total_recipients) * 100))
                    : 0;
                const statusInfo = STATUS_META[c.status] || STATUS_META.DRAFT;
                const outsideWindow = c.status === 'RUNNING' && !c.in_send_window;
                const canEdit = !isViewer && (c.status === 'DRAFT' || c.status === 'PAUSED');
                const canDelete = !isViewer && c.status !== 'RUNNING';
                const canRetry =
                  !isViewer &&
                  (c.status === 'COMPLETED' || c.status === 'PAUSED' || c.status === 'CANCELLED') &&
                  c.failed_count + c.skipped_count > 0;
                const canDuplicate = !isViewer && c.total_recipients > 0;

                return (
                  <div
                    key={c.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="min-w-0 space-y-2">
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

                        {c.status === 'SCHEDULED' && c.scheduled_at && (
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Mulai {new Date(c.scheduled_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                          </div>
                        )}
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
                            Jeda {c.delay_min_sec}–{c.delay_max_sec} dtk ({c.sender_strategy === 'RANDOM' ? 'Acak' : 'Round-Robin'})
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
                        {!isViewer && (c.status === 'DRAFT' || c.status === 'PAUSED' || c.status === 'SCHEDULED') && (
                          <button
                            type="button"
                            disabled={startMutation.isPending}
                            onClick={() => startMutation.mutate(c.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 transition cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{c.status === 'PAUSED' ? 'Lanjutkan' : c.status === 'SCHEDULED' ? 'Mulai Sekarang' : 'Mulai'}</span>
                          </button>
                        )}
                        {!isViewer && (c.status === 'DRAFT' || c.status === 'PAUSED') && (
                          <button
                            type="button"
                            onClick={() => setScheduleTarget(c)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-xl text-xs font-bold transition cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>Jadwalkan</span>
                          </button>
                        )}
                        {!isViewer && c.status === 'SCHEDULED' && (
                          <button
                            type="button"
                            disabled={unscheduleMutation.isPending}
                            onClick={() => unscheduleMutation.mutate(c.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold disabled:opacity-50 transition cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Batalkan Jadwal</span>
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
                            c.status === 'SCHEDULED' ||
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
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditCampaignWizard(c)}
                            title="Ubah pengaturan kampanye"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                        {canRetry && (
                          <button
                            type="button"
                            disabled={retryBusyId === c.id}
                            onClick={() => handleRetryFailed(c)}
                            title="Kembalikan penerima yang gagal atau dilewati ke antrean"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-semibold disabled:opacity-50 transition cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Kirim Ulang Gagal</span>
                          </button>
                        )}
                        {canDuplicate && (
                          <button
                            type="button"
                            disabled={retryBusyId === c.id}
                            onClick={() => handleDuplicateCampaign(c)}
                            title="Buat kampanye baru (Draf) dari kampanye ini"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold disabled:opacity-50 transition cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Duplikat</span>
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            disabled={deleteCampaignMutation.isPending}
                            onClick={() => handleDeleteCampaign(c)}
                            title="Hapus kampanye"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-800 rounded-xl text-xs font-semibold disabled:opacity-50 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Metrics & Progress bar */}
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div className="px-3 py-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Terkirim</span>
                          <strong className="text-emerald-700 dark:text-emerald-400 font-mono">
                            {c.sent_count}
                          </strong>
                        </div>
                        <div className="px-3 py-2 rounded-xl bg-sky-50/60 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/50 flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Antre</span>
                          <strong className="text-sky-700 dark:text-sky-400 font-mono">
                            {c.queued_count}
                          </strong>
                        </div>
                        <div className="px-3 py-2 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-100 dark:border-rose-900/50 flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Gagal</span>
                          <strong className="text-rose-700 dark:text-rose-400 font-mono">
                            {c.failed_count}
                          </strong>
                        </div>
                        <div className="px-3 py-2 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Dilewati</span>
                          <strong className="text-amber-700 dark:text-amber-400 font-mono">
                            {c.skipped_count}
                          </strong>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500 dark:text-slate-400">
                            Progres: <strong className="text-slate-800 dark:text-slate-100">{doneCount}</strong> / {c.total_recipients} penerima
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="hidden sm:inline text-[10px] font-mono text-slate-400">
                              {new Date(c.created_at).toLocaleString('id-ID')}
                            </span>
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                              {progressPct}%
                            </span>
                          </div>
                        </div>
                        <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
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
                              onClick={() => setTestSendTemplate(t)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-sky-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              title="Kirim uji ke nomor sendiri"
                              aria-label={`Kirim uji template ${t.name}`}
                            >
                              <Send className="w-4 h-4" />
                            </button>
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

      {activeTab === 'optouts' && <OptoutTab isViewer={isViewer} />}

      {/* ========================================== */}
      {/* TAB 3: PENGATURAN BLASTING (TANPA NOMOR & TEMPLATE DEFAULT) */}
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
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Pengaturan Bawaan Pengiriman
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Aturan jeda acak, batasan harian, dan jam operasional ini otomatis menjadi nilai awal saat Anda membuat kampanye baru. Nomor pengirim dan template dipilih langsung di wizard kampanye.
                </p>
              </div>

              {settingsError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{settingsError}</span>
                </div>
              )}

              {/* Strategi, Jeda & Batas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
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
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="ROUND_ROBIN">Bergantian (Round-Robin)</option>
                    <option value="RANDOM">Acak (Random)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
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
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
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
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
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
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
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
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Jam Operasional */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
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

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Berhenti Menerima Pesan</h3>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Kata kunci berhenti (pisahkan dengan koma)
                  </label>
                  <input
                    type="text"
                    disabled={isViewer}
                    aria-label="Kata kunci berhenti, dipisah koma"
                    value={settingsKeywords}
                    onChange={(e) => setSettingsKeywords(e.target.value)}
                    placeholder="STOP, BERHENTI, UNSUBSCRIBE"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Balasan yang isinya sama persis dengan salah satu kata ini (tanpa beda huruf besar-kecil) memasukkan nomor ke Daftar Berhenti.
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Catatan di akhir setiap pesan (opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    disabled={isViewer}
                    aria-label="Catatan di akhir setiap pesan"
                    value={settingsForm.optout_hint ?? ''}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, optout_hint: e.target.value || null }))
                    }
                    placeholder="Balas STOP untuk berhenti menerima pesan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={isViewer}
                      checked={!!settingsForm.warmup_enabled}
                      onChange={(e) => setSettingsForm((prev) => ({ ...prev, warmup_enabled: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    Pemanasan nomor pengirim (warm-up)
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Nomor yang baru mulai blasting dibatasi kecil lalu naik tiap hari, tidak melebihi batas harian per nomor.
                  </p>
                  {settingsForm.warmup_enabled && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label htmlFor="set-warm-start" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Pesan hari pertama</label>
                        <input
                          id="set-warm-start"
                          type="number"
                          min={1}
                          max={1000}
                          disabled={isViewer}
                          value={settingsForm.warmup_start_per_day ?? 20}
                          onChange={(e) => setSettingsForm((prev) => ({ ...prev, warmup_start_per_day: Number(e.target.value) }))}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="set-warm-step" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Tambah per hari</label>
                        <input
                          id="set-warm-step"
                          type="number"
                          min={1}
                          max={500}
                          disabled={isViewer}
                          value={settingsForm.warmup_step_per_day ?? 10}
                          onChange={(e) => setSettingsForm((prev) => ({ ...prev, warmup_step_per_day: Number(e.target.value) }))}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {!isViewer && (
                <div className="flex items-center justify-end">
                  <button
                    type="submit"
                    disabled={saveSettingsMutation.isPending}
                    className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 transition shadow-xs cursor-pointer"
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
      {testSendTemplate && !isViewer && (
        <TestSendModal
          templateId={testSendTemplate.id}
          templateName={testSendTemplate.name}
          sessions={sessions}
          onClose={() => setTestSendTemplate(null)}
        />
      )}

      {scheduleTarget && !isViewer && (
        <ScheduleModal
          campaignName={scheduleTarget.name}
          quietHours={{ enabled: scheduleTarget.quiet_hours_enabled, start: scheduleTarget.send_window_start, end: scheduleTarget.send_window_end, timezone: scheduleTarget.timezone }}
          busy={scheduleMutation.isPending}
          onClose={() => setScheduleTarget(null)}
          onSubmit={(at) => scheduleMutation.mutate({ id: scheduleTarget.id, at })}
        />
      )}

      {templateModalOpen && !isViewer && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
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
                  placeholder={"Contoh:\n{Halo|Hai|Selamat pagi} {{name}}, {kami ada info terbaru|ada kabar baru} untuk Anda.\nPromo {berlaku sampai Jumat|hanya sampai Jumat ini}."}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                    <span className="block">
                      Variasi otomatis: taruh pilihan dalam kurung kurawal dipisah garis tegak, mis. {'{Halo|Hai|Selamat pagi} {{name}}'}. Tiap penerima mendapat satu pilihan acak.
                    </span>
                    <span className="block">
                      {'{{name}}'} dan {'{{phone}'+'}'} tetap variabel biasa. Maksimal 20 grup variasi dan 10 pilihan per grup.
                    </span>
                    <span className="block">Tombol Lihat contoh aktif setelah isi pesan diketik dan menampilkan 3 hasil acak.</span>
                  </p>
                  <button
                    type="button"
                    disabled={!tplBody.trim() || previewTemplateMutation.isPending}
                    onClick={() => previewTemplateMutation.mutate()}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                  >
                    {previewTemplateMutation.isPending ? 'Memuat...' : 'Lihat contoh'}
                  </button>
                </div>
                {tplSamples && (
                  <div className="space-y-1.5">
                    {tplSamples.map((s, i) => (
                      <pre key={i} className="whitespace-pre-wrap break-words p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-[11px] text-slate-900 dark:text-slate-100 font-sans">{s}</pre>
                    ))}
                  </div>
                )}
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
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={handleExportCsv}
                  title="Unduh hasil sebagai CSV (mengikuti filter status)"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportBusy ? 'Mengunduh...' : 'Ekspor CSV'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailCampaignId(null)}
                  aria-label="Tutup"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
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
              {statsQuery.data && statsQuery.data.sent > 0 && (
                <div className="mb-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2" data-testid="blast-stats">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="font-bold text-slate-900 dark:text-white">Statistik balasan</span>
                    <span className="text-slate-600 dark:text-slate-300">Terkirim {statsQuery.data.sent}</span>
                    <span className="text-emerald-700 dark:text-emerald-400">Membalas {statsQuery.data.replied} ({statsQuery.data.reply_rate}%)</span>
                    <span className="text-amber-700 dark:text-amber-400">Berhenti {statsQuery.data.opted_out}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Balasan = pesan masuk di chat pribadi dalam {statsQuery.data.window_hours} jam setelah kiriman.
                  </p>
                  {statsQuery.data.by_template.length > 0 && (() => {
                    const eligible = statsQuery.data.by_template.filter((t) => t.sent >= 30);
                    const top = eligible.reduce<(typeof eligible)[number] | null>((b, t) => (!b || t.reply_rate > b.reply_rate ? t : b), null);
                    // Lencana hanya bermakna bila ada pembanding (>= 2 template layak) dan pemenangnya benar-benar dibalas.
                    const best = eligible.length >= 2 && top && top.reply_rate > 0 ? top : null;
                    return (
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr className="text-left text-slate-500 dark:text-slate-400">
                              <th className="py-1 pr-2 font-semibold">Template</th>
                              <th className="py-1 pr-2 font-semibold">Terkirim</th>
                              <th className="py-1 pr-2 font-semibold">Membalas</th>
                              <th className="py-1 font-semibold">Persen</th>
                            </tr>
                          </thead>
                          <tbody>
                            {statsQuery.data.by_template.map((t) => (
                              <tr key={t.template_id ?? 'x'} className="border-t border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                                <td className="py-1 pr-2">
                                  {t.template_name || '(dihapus)'}
                                  {best && best.template_id === t.template_id && (
                                    <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold">Terbaik</span>
                                  )}
                                </td>
                                <td className="py-1 pr-2">{t.sent}</td>
                                <td className="py-1 pr-2">{t.replied}</td>
                                <td className="py-1">{t.reply_rate}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                  {statsQuery.data.by_session.length > 1 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[11px]">
                        <thead>
                          <tr className="text-left text-slate-500 dark:text-slate-400">
                            <th className="py-1 pr-2 font-semibold">Nomor pengirim</th>
                            <th className="py-1 pr-2 font-semibold">Terkirim</th>
                            <th className="py-1 pr-2 font-semibold">Membalas</th>
                            <th className="py-1 font-semibold">Persen</th>
                          </tr>
                        </thead>
                        <tbody>
                          {statsQuery.data.by_session.map((s) => (
                            <tr key={s.session_id ?? 'x'} className="border-t border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                              <td className="py-1 pr-2">{s.phone_number || s.session_name || '(dihapus)'}</td>
                              <td className="py-1 pr-2">{s.sent}</td>
                              <td className="py-1 pr-2">{s.replied}</td>
                              <td className="py-1">{s.reply_rate}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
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
      {/* WIZARD 4 LANGKAH: KAMPANYE BARU / EDIT KAMPANYE */}
      {/* ========================================== */}
      {wizardOpen && !isViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setWizardOpen(false)}
          />
          <div className="relative z-10 w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
            {/* Wizard Header + Stepper */}
            <div className="shrink-0 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {editingCampaign
                      ? `Ubah Kampanye: ${editingCampaign.name}`
                      : 'Buat Kampanye Blasting Baru'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {wizardStep === 1
                      ? 'Tentukan nama kampanye dan nomor pengirim'
                      : wizardStep === 2
                      ? wizMode === 'csv'
                        ? 'Unggah CSV berisi nomor dan pesan, lalu pilih media bila perlu'
                        : 'Pilih template pesan yang akan dikirim secara acak'
                      : wizardStep === 3
                      ? 'Pilih kontak WAZAP dan/atau tempel nomor manual'
                      : 'Tinjau ringkasan kampanye sebelum disimpan'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWizardOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Stepper: Opsi A — Segmented Progress Bar + Label Langkah Aktif */}
              {(() => {
                const currentIdx = Math.max(
                  0,
                  wizardStepsMeta.findIndex((s) => s.step === wizardStep)
                );
                const currentMeta = wizardStepsMeta[currentIdx] || wizardStepsMeta[0];
                const StepIcon =
                  wizardStep === 1
                    ? Smartphone
                    : wizardStep === 2
                    ? FileText
                    : wizardStep === 3
                    ? Users
                    : CheckCircle2;
                return (
                  <div className="space-y-2 pt-0.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400 min-w-0">
                        <StepIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          Langkah {currentIdx + 1} dari {wizardStepsMeta.length}: {currentMeta.label}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        {Math.round(((currentIdx + 1) / wizardStepsMeta.length) * 100)}%
                      </span>
                    </div>
                    <div
                      className="flex items-center gap-1.5"
                      role="progressbar"
                      aria-valuenow={currentIdx + 1}
                      aria-valuemin={1}
                      aria-valuemax={wizardStepsMeta.length}
                    >
                      {wizardStepsMeta.map((s, idx) => (
                        <div
                          key={s.step}
                          title={s.label}
                          className={`h-1.5 flex-1 rounded-full transition-colors duration-200 ${
                            idx <= currentIdx
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Wizard Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
              {wizError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{wizError}</span>
                </div>
              )}

              {/* LANGKAH 1: NAMA KAMPANYE & NOMOR PENGIRIM */}
              {wizardStep === 1 && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      Nama Kampanye
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={wizName}
                      onChange={(e) => setWizName(e.target.value)}
                      placeholder="Contoh: Info Promo Desember"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  {!editingCampaign && (
                    <fieldset className="space-y-1.5">
                      <legend className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">Sumber isi pesan</legend>
                      {([
                        ['template', 'Template + penerima', 'Pilih template pesan, lalu kontak, grup, atau daftar nomor.'],
                        ['csv', 'Dari CSV', 'Satu berkas CSV berisi nomor dan teks tiap penerima. Media opsional untuk semua.'],
                      ] as const).map(([val, title, desc]) => (
                        <label
                          key={val}
                          className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs ${
                            wizMode === val
                              ? 'border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/30 dark:border-emerald-700'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <input
                            type="radio"
                            name="wiz-mode"
                            checked={wizMode === val}
                            onChange={() => setWizMode(val)}
                            className="mt-0.5 text-emerald-600"
                          />
                          <span className="min-w-0">
                            <span className="font-bold text-slate-900 dark:text-white block">{title}</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">{desc}</span>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Pilih Nomor Pengirim ({wizSessionIds.length} dipilih)
                      </label>
                      {sessions.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setWizSessionIds(
                              wizSessionIds.length === sessions.length
                                ? []
                                : sessions.map((s) => s.id)
                            )
                          }
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          {wizSessionIds.length === sessions.length
                            ? 'Batal pilih semua'
                            : 'Pilih semua'}
                        </button>
                      )}
                    </div>

                    {sessions.length === 0 ? (
                      <p className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                        Belum ada sesi WhatsApp di workspace ini. Tambahkan sesi di menu Koneksi &amp; API.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {sessions.map((s) => {
                          const checked = wizSessionIds.includes(s.id);
                          const connected = s.status === 'CONNECTED';
                          return (
                            <label
                              key={s.id}
                              className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-xs cursor-pointer transition ${
                                checked
                                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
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
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                                    <Smartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="truncate">{s.session_name}</span>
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
                </div>
              )}

              {/* LANGKAH 2: HANYA PILIH TEMPLATE PESAN (DENGAN SEARCH & CTA TAMBAH TEMPLATE) */}
              {wizardStep === 2 && wizMode === 'template' && (
                <div className="space-y-3">
                  {activeTemplates.length === 0 ? (
                    <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-center space-y-3">
                      <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center mx-auto">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          Template pesan belum ada
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                          Buat minimal satu template teks atau media untuk digunakan pada kampanye blasting ini.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={openNewTemplateModal}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Tambah Template</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Pilih Template Pesan ({wizTemplateIds.length} dipilih untuk diacak)
                        </label>
                        <div className="flex items-center gap-3">
                          {filteredWizardTemplates.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const visibleIds = filteredWizardTemplates.map((t) => t.id);
                                const allVisibleSelected = visibleIds.every((id) =>
                                  wizTemplateIds.includes(id)
                                );
                                if (allVisibleSelected) {
                                  setWizTemplateIds((prev) =>
                                    prev.filter((id) => !visibleIds.includes(id))
                                  );
                                } else {
                                  setWizTemplateIds((prev) => [
                                    ...new Set([...prev, ...visibleIds]),
                                  ]);
                                }
                              }}
                              className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              {filteredWizardTemplates.every((t) =>
                                wizTemplateIds.includes(t.id)
                              )
                                ? 'Batal pilih hasil'
                                : 'Pilih semua yang tampil'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={openNewTemplateModal}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Tambah Template</span>
                          </button>
                        </div>
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={wizTemplateSearch}
                          onChange={(e) => setWizTemplateSearch(e.target.value)}
                          placeholder="Cari nama atau isi template..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div className="max-h-72 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-0.5">
                        {filteredWizardTemplates.length === 0 ? (
                          <p className="col-span-full p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-400 text-center">
                            Tidak ada template yang cocok dengan pencarian &ldquo;{wizTemplateSearch}&rdquo;.
                          </p>
                        ) : (
                          filteredWizardTemplates.map((t) => {
                            const checked = wizTemplateIds.includes(t.id);
                            return (
                              <label
                                key={t.id}
                                className={`flex flex-col gap-1.5 p-3 rounded-xl border text-xs cursor-pointer transition ${
                                  checked
                                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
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
                                    <span className="font-bold text-slate-900 dark:text-white truncate">
                                      {t.name}
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                    {t.message_type}
                                  </span>
                                </div>
                                {t.body && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 pl-6">
                                    {t.body}
                                  </p>
                                )}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {wizardStep === 2 && wizMode === 'csv' && (
                <div className="space-y-4">
                  {!editingCampaign ? (
                    <div className="space-y-1.5">
                      <label htmlFor="wiz-csv-main" className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                        Berkas CSV (nomor, nama, pesan)
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          id="wiz-csv-main"
                          type="file"
                          accept=".csv,text/csv,text/plain"
                          onChange={readCsvFile}
                          className="text-xs text-slate-700 dark:text-slate-300 file:mr-2 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-900 file:text-xs file:font-semibold"
                        />
                        {wizCsvName && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {wizCsvName} (±{countCsvRows(wizCsvText)} baris)
                            <button
                              type="button"
                              aria-label="Hapus berkas CSV"
                              onClick={() => { setWizCsvText(''); setWizCsvName(''); }}
                              className="p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={downloadCsvTemplate}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        Unduh contoh CSV
                      </button>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Kolom <code className="font-mono">nomor</code>, <code className="font-mono">nama</code> (opsional), dan <code className="font-mono">pesan</code> (teks untuk penerima di baris itu). Header dan pemisah dikenali otomatis. Variasi <code className="font-mono">{'{a|b}'}</code> dan <code className="font-mono">{'{{name}}'}</code> tetap berlaku di dalam pesan.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                      Kampanye mode CSV: penerima dan teks per penerima tidak dapat diubah. Buat kampanye baru atau duplikat untuk mengganti isi.
                    </p>
                  )}
                  <div className="space-y-1">
                    <label htmlFor="wiz-media" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Media untuk semua penerima (opsional)
                    </label>
                    <select
                      id="wiz-media"
                      value={wizMediaId}
                      disabled={!!editingCampaign}
                      onChange={(e) => setWizMediaId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white disabled:opacity-60"
                    >
                      <option value="">Tanpa media (hanya teks)</option>
                      {mediaItems.map((m) => (
                        <option key={m.id} value={m.id}>
                          [{m.kind}] {m.filename}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Media dikirim ke semua penerima, dan teks dari kolom pesan menjadi keterangannya. Berkas dipilih dari Pustaka Media.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="wiz-fallback" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Teks cadangan (opsional)
                    </label>
                    <textarea
                      id="wiz-fallback"
                      rows={3}
                      maxLength={4096}
                      value={wizFallbackBody}
                      disabled={!!editingCampaign}
                      onChange={(e) => setWizFallbackBody(e.target.value)}
                      placeholder="Dipakai untuk baris yang kolom pesannya kosong"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white disabled:opacity-60"
                    />
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-1 mt-4">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Catatan di akhir pesan (opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    aria-label="Catatan di akhir pesan"
                    value={wizOptoutHint}
                    onChange={(e) => setWizOptoutHint(e.target.value)}
                    placeholder="Balas STOP untuk berhenti menerima pesan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {wizardStep === 2 && wizMode === 'template' && wizTemplateIds.length > 1 && (
                <div className="space-y-2 mt-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Bobot template (uji A/B, opsional)
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Atur seberapa sering tiap template dipakai (0-100). Dibiarkan sama = diacak merata; 0 = tidak dipakai.
                  </p>
                  {(() => {
                    const rows = wizTemplateIds.map((id) => ({
                      id,
                      name: templateById.get(id)?.name || id.slice(0, 8),
                      w: Math.max(0, wizWeights[id] ?? 1),
                    }));
                    const total = rows.reduce((n, r) => n + r.w, 0);
                    return rows.map((r) => (
                      <div key={r.id} className="flex items-center gap-2 text-xs">
                        <span className="min-w-0 flex-1 truncate font-semibold text-slate-900 dark:text-white">{r.name}</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          aria-label={`Bobot ${r.name}`}
                          value={r.w}
                          onChange={(e) => setWizWeights((prev) => ({ ...prev, [r.id]: Math.max(0, Math.min(100, Math.floor(Number(e.target.value) || 0))) }))}
                          className="w-16 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                        <span className="w-12 text-right text-[11px] text-slate-500 dark:text-slate-400">
                          {total > 0 ? Math.round((r.w / total) * 100) : Math.round(100 / rows.length)}%
                        </span>
                      </div>
                    ));
                  })()}
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-2 mt-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizWarmup}
                      onChange={(e) => setWizWarmup(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    Pemanasan nomor pengirim (warm-up)
                  </label>
                  {wizWarmup && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label htmlFor="wiz-warm-start" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Pesan hari pertama</label>
                        <input
                          id="wiz-warm-start"
                          type="number"
                          min={1}
                          max={1000}
                          value={wizWarmStart}
                          onChange={(e) => setWizWarmStart(Number(e.target.value))}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="wiz-warm-step" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Tambah per hari</label>
                        <input
                          id="wiz-warm-step"
                          type="number"
                          min={1}
                          max={500}
                          value={wizWarmStep}
                          onChange={(e) => setWizWarmStep(Number(e.target.value))}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* LANGKAH 3: PILIH PENERIMA (KONTAK WAZAP + NOMOR MANUAL) */}
              {wizardStep === 3 && !editingCampaign && (
                <div className="space-y-4">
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
                          {contactsTotal > 100
                            ? `total ${contactsTotal} kontak`
                            : phoneContacts.length}
                          )
                        </span>
                      </label>
                    </div>

                    {wizAllContacts && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label htmlFor="wiz-filter-source" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Asal kontak</label>
                          <select
                            id="wiz-filter-source"
                            value={wizFilterSource}
                            onChange={(e) => setWizFilterSource(e.target.value as '' | 'chat' | 'group')}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                          >
                            <option value="">Semua</option>
                            <option value="chat">Dari chat</option>
                            <option value="group">Dari anggota grup</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="wiz-active-days" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Pernah membalas dalam N hari terakhir</label>
                          <input
                            id="wiz-active-days"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={365}
                            value={wizActiveDays}
                            onChange={(e) => setWizActiveDays(e.target.value)}
                            placeholder="Kosong = semua"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                    )}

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

                        <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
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
                                onClick={() =>
                                  setWizContactsPage((p) => Math.max(1, p - 1))
                                }
                                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={wizContactsPage >= contactsTotalPages}
                                onClick={() =>
                                  setWizContactsPage((p) =>
                                    Math.min(contactsTotalPages, p + 1)
                                  )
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

                  {/* Sumber 1b: Anggota Grup Pilihan */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">1b. Anggota Grup Pilihan (Opsional)</span>
                    {(groupsQuery.data?.failed ?? 0) > 0 && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400">
                        {groupsQuery.data!.failed} nomor pengirim gagal dimuat grupnya; daftar di bawah belum lengkap.
                      </p>
                    )}
                    {wizGroupIds.length >= 50 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Maksimal 50 grup per kampanye.</p>
                    )}
                    {groupsQuery.isLoading ? (
                      <p className="text-xs text-slate-400">Memuat grup...</p>
                    ) : groupsQuery.isError ? (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">
                        Gagal memuat daftar grup.{' '}
                        <button type="button" onClick={() => groupsQuery.refetch()} className="underline font-semibold cursor-pointer">Coba lagi</button>
                      </p>
                    ) : wizGroups.length === 0 ? (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Belum ada grup yang diaktifkan. Aktifkan grup di menu Koneksi &amp; API, tombol Grup WhatsApp pada kartu sesi.
                      </p>
                    ) : (
                      <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                        {wizGroups.map((g) => (
                          <label key={g.id} className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={wizGroupIds.includes(g.id)}
                              disabled={!wizGroupIds.includes(g.id) && wizGroupIds.length >= 50}
                              onChange={() => setWizGroupIds((prev) => toggleIdInList(prev, g.id))}
                              className="rounded border-slate-300 text-emerald-600"
                            />
                            <span className="min-w-0 truncate font-semibold text-slate-900 dark:text-white">{g.name || '(tanpa nama)'}</span>
                            <span className="ml-auto shrink-0 text-[11px] text-slate-500 dark:text-slate-400">{g.participant_count} anggota • {g.sessionName}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Sumber 2: Tempel Manual */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      2. Input / Tempel Daftar Nomor Manual (Opsional)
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

                  {/* Sumber 3: Impor Berkas CSV */}
                  <div className="space-y-1.5">
                    <label htmlFor="wiz-csv" className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      3. Impor Berkas CSV (Opsional)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="wiz-csv"
                        type="file"
                        accept=".csv,text/csv,text/plain"
                        onChange={readCsvFile}
                        className="text-xs text-slate-700 dark:text-slate-300 file:mr-2 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-900 file:text-xs file:font-semibold"
                      />
                      {wizCsvName && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {wizCsvName} (±{countCsvRows(wizCsvText)} baris)
                          <button
                            type="button"
                            aria-label="Hapus berkas CSV"
                            onClick={() => { setWizCsvText(''); setWizCsvName(''); }}
                            className="p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={downloadCsvTemplate}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
                      >
                      <Download className="w-3 h-3" />
                      Unduh contoh CSV
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Kolom <code className="font-mono">nomor</code> dan (opsional) <code className="font-mono">nama</code>; header, pemisah koma, titik koma, atau tab dikenali otomatis. Tambahkan kolom <code className="font-mono">pesan</code> bila tiap penerima perlu teks berbeda: teks itu menggantikan isi template, sedangkan media tetap dari template yang dipilih (pakai template jenis Media bila ingin menyertakan gambar atau dokumen). Baris dengan <code className="font-mono">pesan</code> kosong memakai teks template. Variasi <code className="font-mono">{'{a|b}'}</code> dan <code className="font-mono">{'{{name}}'}</code> tetap berlaku. Hasil impor (sah, tidak valid, duplikat) tampil setelah kampanye dibuat.
                    </p>
                  </div>
                </div>
              )}

              {/* LANGKAH 4: RINGKASAN & PERINGATAN RISIKO */}
              {wizardStep === 4 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Nama Kampanye</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {wizName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Nomor Pengirim</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {wizSessionIds.length} sesi ({wizStrategy === 'RANDOM' ? 'Acak' : 'Round-Robin'})
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">{wizMode === 'csv' ? 'Isi Pesan' : 'Template Acak'}</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right break-words min-w-0">
                        {wizMode === 'csv'
                          ? `CSV per penerima • ${wizMediaId ? `media: ${mediaItems.find((m) => m.id === wizMediaId)?.filename ?? 'terpilih'}` : 'tanpa media'}`
                          : `${wizTemplateIds.length} template`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {editingCampaign ? 'Total Penerima' : 'Perkiraan Penerima'}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {estimatedRecipientCount} nomor (batas {wizMaxSendLimit})
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Jeda Acak &amp; Batas</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {wizDelayMin}–{wizDelayMax} dtk/sesi • maks {wizMaxPerDay}/hari
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Jam Operasional</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {wizQuietEnabled
                          ? `${wizWindowStart}–${wizWindowEnd} (${wizTimezone})`
                          : 'Nonaktif (24 jam)'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Catatan Berhenti</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right break-words min-w-0">
                        {wizOptoutHint.trim() || 'Tidak ada'}
                      </span>
                    </div>
                    {!editingCampaign && (wizAllContacts || wizGroupIds.length > 0) && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Filter Penerima</span>
                        <span className="font-bold text-slate-900 dark:text-white text-right break-words min-w-0">
                          {[
                            wizAllContacts
                              ? `Semua kontak${wizFilterSource ? (wizFilterSource === 'chat' ? ' (dari chat)' : ' (dari anggota grup)') : ''}${Number(wizActiveDays) > 0 ? `, membalas ${Number(wizActiveDays)} hari terakhir` : ''}`
                              : null,
                            wizGroupIds.length > 0 ? `${wizGroupIds.length} grup pilihan` : null,
                          ].filter(Boolean).join(' + ')}
                          {' '}(jumlah pasti diketahui setelah kampanye dibuat)
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Warm-up</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {wizWarmup ? `Aktif: ${wizWarmStart}/hari, naik ${wizWarmStep}/hari` : 'Nonaktif'}
                      </span>
                    </div>
                    {wizTemplateIds.length > 1 && Object.keys(weightsPayload()).length > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Bobot Template</span>
                        <span className="font-bold text-slate-900 dark:text-white text-right break-words min-w-0">
                          {wizTemplateIds.map((id) => `${templateById.get(id)?.name || id.slice(0, 6)}: ${weightsPayload()[id] ?? 1}`).join(' • ')}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Estimasi Durasi Kirim</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 text-right">
                        {formatDurationEstimate(estimatedDurationSec)}
                        {wizWarmup ? ' (lebih lama dengan warm-up)' : ''}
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
                  onClick={() =>
                    setWizardStep((s) =>
                      s === 4 ? (editingCampaign || wizMode === 'csv' ? 2 : 3) : s === 3 ? 2 : 1
                    )
                  }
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
                  onClick={goToStep2FromStep1}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Lanjut
                </button>
              )}
              {wizardStep === 2 && (
                <button
                  type="button"
                  onClick={goToStep3FromStep2}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  {editingCampaign ? 'Tinjau Ringkasan' : 'Lanjut'}
                </button>
              )}
              {wizardStep === 3 && (
                <button
                  type="button"
                  onClick={goToStep4FromStep3}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Tinjau Ringkasan
                </button>
              )}
              {wizardStep === 4 && (
                <button
                  type="button"
                  disabled={
                    createCampaignMutation.isPending ||
                    updateCampaignMutation.isPending
                  }
                  onClick={handleSubmitWizard}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {editingCampaign
                    ? updateCampaignMutation.isPending
                      ? 'Menyimpan...'
                      : 'Simpan Perubahan'
                    : createCampaignMutation.isPending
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
