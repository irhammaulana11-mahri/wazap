import React, { useState, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ChatItem, ChatMessageItem, MessageItem, MessageStatus, ExportType, MediaItem } from '../types';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import { EmptyState } from '../components/ui/EmptyState';
import { ExportDrawer } from '../components/export/ExportDrawer';
import {
  AttachmentPickerModal,
  MediaPreviewBox,
  mapSendMediaError,
  formatRecipientPhone,
} from '../components/media/AttachmentPickerModal';
import {
  Users,
  MessageSquare,
  Clock,
  Send,
  User,
  Check,
  CheckCheck,
  Search,
  Smartphone,
  ChevronLeft,
  ChevronRight,
  Smile,
  Phone,
  Plus,
  X,
  AlertCircle,
  RotateCcw,
  Ban,
  Info,
  ListFilter,
  Bold,
  Italic,
  Strikethrough,
  Code,
  UserPlus,
  Download,
  Paperclip,
  Loader2,
} from 'lucide-react';

const COMMON_EMOJIS = ['👍', '🙏', '😀', '❤️', '✅', '🔥', '📦', '🛒', '🚀'];

const STATUS_CONFIG: Record<
  MessageStatus,
  { label: string; bg: string; text: string; icon?: React.ReactNode }
> = {
  PENDING: { label: 'Pending', bg: 'bg-slate-100', text: 'text-slate-600' },
  PROCESSING: { label: 'Processing', bg: 'bg-indigo-50', text: 'text-indigo-700' },
  SENT: {
    label: 'Sent',
    bg: 'bg-sky-50',
    text: 'text-sky-700',
    icon: <Check className="w-3.5 h-3.5" />,
  },
  DELIVERED: {
    label: 'Delivered',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    icon: <CheckCheck className="w-3.5 h-3.5" />,
  },
  READ: {
    label: 'Read',
    bg: 'bg-emerald-100',
    text: 'text-emerald-800',
    icon: <CheckCheck className="w-3.5 h-3.5 text-blue-600" />,
  },
  FAILED: { label: 'Failed', bg: 'bg-rose-50', text: 'text-rose-700' },
  CANCELLED: { label: 'Cancelled', bg: 'bg-slate-100', text: 'text-slate-500' },
  UNKNOWN: { label: 'Unknown', bg: 'bg-amber-50', text: 'text-amber-700' },
  RECONCILIATION_REQUIRED: {
    label: 'Reconciliation',
    bg: 'bg-purple-50',
    text: 'text-purple-700',
  },
};

// Grup tidak punya nomor; chat 1:1 ber-LID bisa belum punya nomor.
const chatTitle = (c: ChatItem) => c.name || (c.phone ? `+${c.phone}` : c.type === 'group' ? 'Grup tanpa nama' : c.jid);
const chatSubtitle = (c: ChatItem) => (c.type === 'group' ? 'Grup WhatsApp' : c.phone ? `+${c.phone}` : c.jid);
const GROUP_BLOCKED_TEXT = {
  DISABLED: 'Grup ini dimatikan. Aktifkan lagi di Koneksi untuk membalas.',
  LEFT: 'Nomor sesi sudah tidak berada di grup ini.',
  ADMIN_ONLY: 'Hanya admin grup yang boleh mengirim ke grup ini.',
};

export const ChatsPage: React.FC = () => {
  usePageMeta(
    'Pesan & Obrolan',
    'Kirim pesan teks atau media, balas obrolan pelanggan, dan pantau log antrean pengiriman gateway di WAZAP.'
  );
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const { role } = useAuth();
  const { showToast } = useToast();
  const canExport = role === 'OWNER';
  const isViewer = role === 'VIEWER';

  // Left View Mode: 'chats' (WhatsApp threads) | 'queue' (Gateway outbox messages log)
  const [leftTab, setLeftTab] = useState<'chats' | 'queue'>('chats');

  // Export drawer state
  const [isExportDrawerOpen, setIsExportDrawerOpen] = useState(false);
  const [exportType, setExportType] = useState<ExportType>('messages');

  // Selected session filter
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [searchChat, setSearchChat] = useState('');
  const [selectedChat, setSelectedChat] = useState<ChatItem | null>(null);
  const [replyText, setReplyText] = useState('');

  // Pagination states
  const [chatPage, setChatPage] = useState(1);
  const [chatPageSize, setChatPageSize] = useState(20);
  const [queuePage, setQueuePage] = useState(1);
  const [queuePageSize, setQueuePageSize] = useState(20);

  // Modal: Chat Baru / Kirim Pesan ke Nomor Baru
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [newChatCountry, setNewChatCountry] = useState('62');
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatMessage, setNewChatMessage] = useState('');
  const [newChatError, setNewChatError] = useState('');

  // Media attachment states
  const [pickerTarget, setPickerTarget] = useState<'reply' | 'newchat' | null>(null);
  const [replyMedia, setReplyMedia] = useState<MediaItem | null>(null);
  const [replyDocFilename, setReplyDocFilename] = useState('');
  const [replyIdemKey, setReplyIdemKey] = useState(() => crypto.randomUUID());
  const [newChatMedia, setNewChatMedia] = useState<MediaItem | null>(null);
  const [newChatDocFilename, setNewChatDocFilename] = useState('');
  const [newChatIdemKey, setNewChatIdemKey] = useState(() => crypto.randomUUID());

  // Reset lampiran & komposer balasan setiap kali berpindah percakapan atau sesi
  useEffect(() => {
    setReplyMedia(null);
    setReplyText('');
    setReplyDocFilename('');
    setReplyIdemKey(crypto.randomUUID());
    setPickerTarget((curr) => (curr === 'reply' ? null : curr));
  }, [selectedChat?.id]);

  // Perbarui kunci idempotensi balasan saat konten berubah
  useEffect(() => {
    setReplyIdemKey(crypto.randomUUID());
  }, [replyText, replyMedia?.id, replyDocFilename]);

  // Perbarui kunci idempotensi chat baru saat target/sesi/isi/lampiran berubah
  useEffect(() => {
    setNewChatIdemKey(crypto.randomUUID());
  }, [newChatPhone, newChatCountry, selectedSessionId, newChatMessage, newChatMedia?.id, newChatDocFilename]);

  // Modal: Detail Pesan Gateway
  const [detailMessage, setDetailMessage] = useState<MessageItem | null>(null);

  // Fetch Sessions
  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.getSessions(),
  });

  // Auto-select first connected session
  React.useEffect(() => {
    if (!selectedSessionId && sessions.length > 0) {
      const connected = sessions.find((s) => s.status === 'CONNECTED');
      if (connected) {
        setSelectedSessionId(connected.id);
      } else {
        setSelectedSessionId(sessions[0].id);
      }
    }
  }, [sessions, selectedSessionId]);

  // Fetch Chats list
  const {
    data: chatsResult,
    isLoading: loadingChats,
    isError: errorChats,
    error: chatsErrorObj,
    refetch: refetchChats,
  } = useQuery({
    queryKey: ['chats', { selectedSessionId, chatPage, pageSize: chatPageSize }],
    queryFn: () => api.getChats(selectedSessionId || undefined, chatPage, chatPageSize),
    refetchInterval: 5000,
  });

  const chats = chatsResult?.data || [];
  // selectedChat adalah salinan saat diklik; status balasan diambil dari daftar terbaru bila ada.
  const replyBlocked = (chats.find((c) => c.id === selectedChat?.id) ?? selectedChat)?.group_reply_blocked ?? null;
  const chatMeta = chatsResult?.meta;
  const totalChatPages =
    chatMeta?.total && chatMeta?.page_size ? Math.ceil(chatMeta.total / chatMeta.page_size) : 1;

  // Filtered chats by search query
  const filteredChats = chats.filter((c) => {
    if (!searchChat.trim()) return true;
    const q = searchChat.toLowerCase();
    return (
      (c.name && c.name.toLowerCase().includes(q)) ||
      (c.phone && c.phone.includes(q)) ||
      (c.jid && c.jid.toLowerCase().includes(q))
    );
  });

  // Fetch Chat Messages when a chat is selected
  const {
    data: messagesResult,
    isLoading: loadingMessages,
    refetch: refetchMessages,
  } = useQuery({
    queryKey: ['chat-messages', selectedChat?.id],
    queryFn: () => (selectedChat ? api.getChatMessages(selectedChat.id) : null),
    enabled: !!selectedChat,
    refetchInterval: 3000,
  });

  const chatMessages = messagesResult?.data || [];

  // Fetch Gateway Queue Messages (for Outbox Log Tab)
  const {
    data: queueResult,
    isLoading: loadingQueue,
    refetch: refetchQueue,
  } = useQuery({
    queryKey: ['messages', { queuePage, pageSize: queuePageSize, selectedSessionId }],
    queryFn: () =>
      api.getMessages({
        page: queuePage,
        page_size: queuePageSize,
        session_id: selectedSessionId || undefined,
      }),
    refetchInterval: 5000,
  });

  const queueMessages = queueResult?.data || [];
  const queueMeta = queueResult?.meta;
  const totalQueuePages =
    queueMeta?.total && queueMeta?.page_size
      ? Math.ceil(queueMeta.total / queueMeta.page_size)
      : 1;

  // Send message mutation from chat view
  const sendReplyMutation = useMutation({
    mutationFn: async () => {
      if (!selectedChat) return;
      if (selectedChat.type === 'group') {
        // Grup hanya teks; lampiran menyusul.
        if (!selectedChat.group_id || !replyText.trim()) return;
        return api.sendGroupMessage(selectedChat.session_id, selectedChat.group_id, replyText.trim());
      }
      const targetPhone = selectedChat.phone || selectedChat.jid.replace(/@.+/, '');
      if (replyMedia) {
        return api.sendMedia(
          {
            session_id: selectedChat.session_id,
            to: targetPhone,
            type: replyMedia.kind as 'image' | 'video' | 'audio' | 'document',
            media_id: replyMedia.id,
            caption: replyMedia.kind !== 'audio' ? replyText.trim() || undefined : undefined,
            filename:
              replyMedia.kind === 'document'
                ? replyDocFilename.trim() || replyMedia.filename
                : undefined,
          },
          replyIdemKey
        );
      }
      if (!replyText.trim()) return;
      return api.sendMessage(
        selectedChat.session_id,
        targetPhone,
        replyText.trim()
      );
    },
    onSuccess: () => {
      setReplyText('');
      setReplyMedia(null);
      setReplyDocFilename('');
      setReplyIdemKey(crypto.randomUUID());
      showToast('success', 'Dimasukkan ke antrean');
      queryClient.invalidateQueries({ queryKey: ['chat-messages', selectedChat?.id] });
      queryClient.invalidateQueries({ queryKey: ['chats'] });
      queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
    onError: (err: any) => {
      showToast('error', mapSendMediaError(err));
      if (err?.code === 'IDEMPOTENCY_CONFLICT') {
        setReplyIdemKey(crypto.randomUUID());
      }
      if (err?.code === 'NOT_FOUND' || err?.status === 404) {
        queryClient.invalidateQueries({ queryKey: ['media-library'] });
      }
    },
  });

  // New Chat / First Message Mutation
  const newChatMutation = useMutation({
    mutationFn: async () => {
      const cleanPhone = formatRecipientPhone(newChatCountry, newChatPhone);

      if (newChatMedia) {
        return api.sendMedia(
          {
            session_id: selectedSessionId,
            to: cleanPhone,
            type: newChatMedia.kind as 'image' | 'video' | 'audio' | 'document',
            media_id: newChatMedia.id,
            caption: newChatMedia.kind !== 'audio' ? newChatMessage.trim() || undefined : undefined,
            filename:
              newChatMedia.kind === 'document'
                ? newChatDocFilename.trim() || newChatMedia.filename
                : undefined,
          },
          newChatIdemKey
        );
      }

      return api.sendMessage(
        selectedSessionId,
        cleanPhone,
        newChatMessage.trim()
      );
    },
    onSuccess: () => {
      setNewChatPhone('');
      setNewChatMessage('');
      setNewChatMedia(null);
      setNewChatDocFilename('');
      setNewChatIdemKey(crypto.randomUUID());
      setIsNewChatModalOpen(false);
      showToast('success', 'Dimasukkan ke antrean');
      queryClient.invalidateQueries({ queryKey: ['chats'] });
      queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
    onError: (err: any) => {
      setNewChatError(mapSendMediaError(err));
      if (err?.code === 'IDEMPOTENCY_CONFLICT') {
        setNewChatIdemKey(crypto.randomUUID());
      }
      if (err?.code === 'NOT_FOUND' || err?.status === 404) {
        queryClient.invalidateQueries({ queryKey: ['media-library'] });
      }
    },
  });

  // Cancel & Retry mutations
  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.cancelMessage(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => api.retryMessage(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages'] });
      queryClient.invalidateQueries({ queryKey: ['chat-messages'] });
    },
  });

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewer || replyBlocked) return;
    if ((!replyMedia && !replyText.trim()) || sendReplyMutation.isPending) return;
    sendReplyMutation.mutate();
  };

  const handleInsertEmoji = (emoji: string) => {
    setReplyText((prev) => prev + emoji);
    if (inputRef.current) inputRef.current.focus();
  };

  const handleInsertFormat = (tag: string) => {
    setReplyText((prev) => `${prev}${tag}teks${tag}`);
    if (inputRef.current) inputRef.current.focus();
  };

  if (errorChats) {
    return <ErrorState message={(chatsErrorObj as Error).message} onRetry={() => refetchChats()} />;
  }

  return (
    <div className="space-y-4">
      {/* Top Bar Filter & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Pesan & Obrolan WhatsApp
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Kirim pesan instan dan kelola percakapan pelanggan dengan antarmuka WhatsApp Web terpadu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 min-w-0 max-w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 shadow-xs">
            <Smartphone className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
            <select
              value={selectedSessionId}
              onChange={(e) => {
                setSelectedSessionId(e.target.value);
                setSelectedChat(null);
              }}
              className="text-xs font-semibold min-w-0 max-w-full truncate bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id} className="dark:bg-slate-900 dark:text-slate-200">
                  {s.session_name || s.id.slice(0, 8)} ({s.status})
                </option>
              ))}
            </select>
          </div>

          {/* Ekspor Data Button (OWNER) */}
          {canExport && (
            <button
              onClick={() => {
                setExportType(leftTab === 'queue' ? 'outbound' : 'messages');
                setIsExportDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition shadow-xs"
              title="Ekspor data percakapan atau antrean pesan"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              Ekspor
            </button>
          )}

          {/* New Chat Button */}
          {!isViewer && (
            <button
              onClick={() => {
                setNewChatError('');
                setIsNewChatModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Chat Baru
            </button>
          )}
        </div>
      </div>

      {/* WhatsApp Web 2-Column Split Viewport */}
      <div className="bg-white dark:bg-[#111b21] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100dvh-11rem)] md:h-[calc(100dvh-11.5rem)] min-h-[420px] md:max-h-[780px]">
        {/* Left Column (5 Cols): Chat List & Outbox Switcher */}
        <div
          className={`md:col-span-5 lg:col-span-4 border-r border-slate-200 dark:border-slate-800 flex-col h-full min-h-0 overflow-hidden bg-white dark:bg-[#111b21] ${
            selectedChat ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* View Tab Switcher: Obrolan vs Log Antrean */}
          <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex gap-1">
            <button
              onClick={() => setLeftTab('chats')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                leftTab === 'chats'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Obrolan ({chatMeta?.total_capped ? `${chatMeta.total}+` : chatMeta?.total || chats.length})
            </button>
            <button
              onClick={() => setLeftTab('queue')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                leftTab === 'queue'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              Log Antrean Gateway
            </button>
          </div>

          {leftTab === 'chats' ? (
            <>
              {/* Search Chat Input */}
              <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-[#111b21]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchChat}
                    onChange={(e) => setSearchChat(e.target.value)}
                    placeholder="Cari obrolan atau nomor kontak..."
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                </div>
              </div>

              {/* Chat Thread List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                {loadingChats ? (
                  <div className="p-8 text-center text-xs text-slate-400">Memuat obrolan...</div>
                ) : filteredChats.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    Belum ada obrolan. Klik <strong>"Chat Baru"</strong> untuk memulai pesan ke nomor baru.
                  </div>
                ) : (
                  filteredChats.map((chat) => {
                    const isSelected = selectedChat?.id === chat.id;

                    return (
                      <div
                        key={chat.id}
                        onClick={() => setSelectedChat(chat)}
                        className={`p-3.5 cursor-pointer transition flex items-start gap-3 ${
                          isSelected
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-l-4 border-emerald-600'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                          {chat.type === 'group' ? <Users className="w-4 h-4" /> : (chat.name || chat.phone || 'WA').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-0.5">
                            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {chatTitle(chat)}
                            </h4>
                            {chat.last_message_at && (
                              <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                                {new Date(chat.last_message_at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {chatSubtitle(chat)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Chat Pagination */}
              {chatMeta && (
                <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-[#111b21] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={chatPageSize}
                      onChange={(e) => {
                        setChatPageSize(Number(e.target.value));
                        setChatPage(1);
                      }}
                      className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                    </select>
                    <span className="text-[10px] text-slate-400">/ hal</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      {chatMeta.page || 1}/{totalChatPages}
                    </span>
                    <button
                      onClick={() => setChatPage((p) => Math.max(1, p - 1))}
                      disabled={chatPage <= 1}
                      className="p-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setChatPage((p) => p + 1)}
                      disabled={chatPage >= totalChatPages}
                      className="p-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Gateway Outbox Messages Tab */
            <>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 p-2 space-y-2">
                {loadingQueue ? (
                  <div className="p-8 text-center text-xs text-slate-400">Memuat log antrean...</div>
                ) : queueMessages.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">Tidak ada pesan di antrean.</div>
                ) : (
                  queueMessages.map((msg) => {
                    const cfg = STATUS_CONFIG[msg.status] || STATUS_CONFIG.PENDING;
                    const canCancel = msg.status === 'PENDING';
                    const canRetry = msg.status === 'FAILED' || msg.status === 'UNKNOWN';

                    return (
                      <div
                        key={msg.id}
                        className="p-2.5 bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1 transition"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100 truncate">{msg.to ? `+${msg.to}` : msg.group_name || 'Grup'}</span>
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${cfg.bg} ${cfg.text}`}>
                            {cfg.icon}
                            {cfg.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {msg.message || '(Media)'}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
                          <span>{new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          <div className="flex items-center gap-1">
                            {canCancel && (
                              <button
                                onClick={() => cancelMutation.mutate(msg.id)}
                                className="text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-0.5"
                              >
                                <Ban className="w-3 h-3" /> Batal
                              </button>
                            )}
                            {canRetry && (
                              <button
                                onClick={() => retryMutation.mutate(msg.id)}
                                className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 font-semibold flex items-center gap-0.5"
                              >
                                <RotateCcw className="w-3 h-3" /> Retry
                              </button>
                            )}
                            <button
                              onClick={() => setDetailMessage(msg)}
                              className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 p-0.5"
                            >
                              <Info className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Queue Pagination */}
              {queueMeta && (
                <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-[#111b21] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={queuePageSize}
                      onChange={(e) => {
                        setQueuePageSize(Number(e.target.value));
                        setQueuePage(1);
                      }}
                      className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                    </select>
                    <span className="text-[10px] text-slate-400">/ hal</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      {queueMeta.page || 1}/{totalQueuePages}
                    </span>
                    <button
                      onClick={() => setQueuePage((p) => Math.max(1, p - 1))}
                      disabled={queuePage <= 1}
                      className="p-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setQueuePage((p) => p + 1)}
                      disabled={queuePage >= totalQueuePages}
                      className="p-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Column (7-8 Cols): WhatsApp Web Viewport */}
        <div
          className={`md:col-span-7 lg:col-span-8 flex-col h-full min-h-0 overflow-hidden bg-[#EFEAE2] dark:bg-[#0b141a] relative transition-colors ${
            selectedChat ? 'flex' : 'hidden md:flex'
          }`}
        >
          {selectedChat ? (
            <>
              {/* WhatsApp Active Contact Header */}
              <div className="p-3 sm:p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111b21] flex items-center justify-between gap-2 shadow-xs z-10">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSelectedChat(null)}
                    aria-label="Kembali ke daftar obrolan"
                    className="md:hidden p-1.5 -ml-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0">
                    {selectedChat.type === 'group' ? <Users className="w-4 h-4" /> : (selectedChat.name || selectedChat.phone || 'WA').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm leading-tight truncate">
                      {chatTitle(selectedChat)}
                    </h3>
                    <p className="text-[11px] text-slate-400 dark:text-slate-400 font-mono truncate">
                      {chatSubtitle(selectedChat)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 max-w-[130px] sm:max-w-none truncate">
                    Sesi: {sessions.find((s) => s.id === selectedChat.session_id)?.session_name || 'Aktif'}
                  </span>
                </div>
              </div>

              {/* Message Timeline */}
              <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-2.5 flex flex-col-reverse">
                {loadingMessages ? (
                  <div className="text-center py-10 text-xs text-slate-400">
                    Memuat riwayat obrolan...
                  </div>
                ) : chatMessages.length === 0 ? (
                  <div className="text-center py-16 text-xs text-slate-400">
                    Belum ada riwayat pesan di obrolan ini.
                  </div>
                ) : (
                  chatMessages.map((msg) => {
                    const isOutbound = msg.direction === 'OUT';

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs shadow-xs break-words whitespace-pre-wrap relative ${
                            isOutbound
                              ? 'bg-[#DCF8C6] dark:bg-[#005c4b] text-slate-900 dark:text-[#e9edef] rounded-tr-none border border-[#d2f3b9] dark:border-[#005c4b]'
                              : 'bg-white dark:bg-[#202c33] text-slate-900 dark:text-[#e9edef] rounded-tl-none border border-slate-200 dark:border-slate-700/60'
                          }`}
                        >
                          {!isOutbound && (msg.sender_name || msg.sender_phone) && (
                            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mb-0.5">
                              {msg.sender_name || `+${msg.sender_phone}`}
                              {msg.sender_name && msg.sender_phone && (
                                <span className="ml-1.5 font-mono font-normal text-slate-400">+{msg.sender_phone}</span>
                              )}
                            </p>
                          )}
                          <p className="leading-relaxed">
                            {msg.text || (msg.text_purged ? '[Teks dihapus oleh retensi]' : '[Media/Format Khusus]')}
                          </p>
                          <div
                            className={`flex items-center justify-end gap-1 mt-1 text-[9px] ${
                              isOutbound ? 'text-slate-500 dark:text-emerald-200/70' : 'text-slate-400 dark:text-slate-400'
                            }`}
                          >
                            <span>
                              {new Date(msg.occurred_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {isOutbound && (
                              <span>
                                {msg.status === 'READ' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                                ) : msg.status === 'DELIVERED' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Message Composer Footer with WA Toolbar */}
              <div className="p-3 bg-[#F0F2F5] dark:bg-[#111b21] border-t border-slate-200 dark:border-slate-800 space-y-2">
                {replyBlocked ? (
                  <div className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 text-center">
                    {GROUP_BLOCKED_TEXT[replyBlocked]}
                  </div>
                ) : isViewer ? (
                  <div className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 text-center">
                    Mode Viewer: Anda hanya dapat melihat riwayat obrolan, tidak dapat mengirim pesan atau lampiran.
                  </div>
                ) : (
                  <>
                    {/* Selected Media Attachment Preview */}
                    {replyMedia && (
                      <div className="space-y-2 p-2.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <MediaPreviewBox item={replyMedia} />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyMedia(null);
                              setReplyDocFilename('');
                              setReplyIdemKey(crypto.randomUUID());
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg cursor-pointer"
                            title="Hapus lampiran"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        {replyMedia.kind === 'document' && (
                          <input
                            type="text"
                            value={replyDocFilename}
                            onChange={(e) => setReplyDocFilename(e.target.value)}
                            placeholder="Nama berkas dokumen..."
                            className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        )}
                      </div>
                    )}

                    {/* Format & Emoji Quick Bar */}
                    {replyMedia?.kind !== 'audio' && (
                      <div className="flex items-center gap-1 text-slate-600 dark:text-slate-300 px-1">
                        <button
                          type="button"
                          onClick={() => handleInsertFormat('*')}
                          className="p-1 hover:bg-white dark:hover:bg-slate-800 rounded transition cursor-pointer"
                          title="Tebal (*bold*)"
                        >
                          <Bold className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInsertFormat('_')}
                          className="p-1 hover:bg-white dark:hover:bg-slate-800 rounded transition cursor-pointer"
                          title="Miring (_italic_)"
                        >
                          <Italic className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInsertFormat('~')}
                          className="p-1 hover:bg-white dark:hover:bg-slate-800 rounded transition cursor-pointer"
                          title="Coret (~strike~)"
                        >
                          <Strikethrough className="w-3 h-3" />
                        </button>
                        <div className="h-3 w-[1px] bg-slate-300 dark:bg-slate-700 mx-1" />
                        {COMMON_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleInsertEmoji(emoji)}
                            className="p-0.5 hover:bg-white dark:hover:bg-slate-800 rounded transition text-xs cursor-pointer"
                            title={emoji}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleSendReply} className="flex items-center gap-2">
                      {selectedChat.type !== 'group' && (
                      <button
                        type="button"
                        aria-label="Lampirkan berkas"
                        title="Lampirkan berkas"
                        onClick={() => setPickerTarget('reply')}
                        disabled={sendReplyMutation.isPending}
                        className="w-10 h-10 rounded-full bg-white dark:bg-[#202c33] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                      )}

                      {replyMedia?.kind !== 'audio' ? (
                        <input
                          ref={inputRef}
                          type="text"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder={
                            replyMedia
                              ? 'Ketik keterangan (caption) opsional...'
                              : 'Ketik balasan pesan WhatsApp... (Tekan Enter untuk langsung kirim)'
                          }
                          className="flex-1 px-4 py-2.5 bg-white dark:bg-[#202c33] border border-slate-200 dark:border-slate-700 rounded-full text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-xs placeholder:text-slate-400 dark:placeholder:text-slate-500"
                        />
                      ) : (
                        <div className="flex-1 px-4 py-2.5 bg-white/70 dark:bg-[#202c33]/70 border border-slate-200 dark:border-slate-700 rounded-full text-xs text-slate-500 dark:text-slate-400">
                          Audio siap dikirim (tanpa caption)
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={sendReplyMutation.isPending || (!replyMedia && !replyText.trim())}
                        className="w-10 h-10 rounded-full bg-[#00A884] hover:bg-[#008f6f] text-white flex items-center justify-center transition shadow-sm disabled:opacity-50 shrink-0 cursor-pointer"
                        title="Kirim Pesan"
                      >
                        {sendReplyMutation.isPending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>
                    </form>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-400">
              <div className="w-16 h-16 rounded-full bg-white dark:bg-slate-800/90 shadow-sm flex items-center justify-center mb-3 border border-slate-100 dark:border-slate-700/60">
                <MessageSquare className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">WhatsApp Gateway Messenger</h3>
              <p className="text-xs text-slate-400 dark:text-slate-400 max-w-sm mt-1">
                Pilih obrolan dari daftar sebelah kiri, atau ketuk tombol <strong className="text-slate-700 dark:text-slate-200">"Chat Baru"</strong> di atas untuk mengirim pesan ke nomor baru.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Drawer: Chat Baru / Kirim Pesan ke Nomor Baru */}
      {isNewChatModalOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
            onClick={() => setIsNewChatModalOpen(false)}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-right duration-200 border-l border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-xl">
                  <UserPlus className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">Mulai Chat / Kirim Pesan Baru</h3>
              </div>
              <button
                onClick={() => setIsNewChatModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setNewChatError('');
                newChatMutation.mutate();
              }}
              className="flex-1 flex flex-col justify-between overflow-y-auto"
            >
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nomor WhatsApp Tujuan
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={newChatCountry}
                      onChange={(e) => setNewChatCountry(e.target.value)}
                      className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                    >
                      <option value="62" className="dark:bg-slate-800">🇮🇩 +62</option>
                      <option value="60" className="dark:bg-slate-800">🇲🇾 +60</option>
                      <option value="65" className="dark:bg-slate-800">🇸🇬 +65</option>
                      <option value="1" className="dark:bg-slate-800">🇺🇸 +1</option>
                    </select>
                    <input
                      type="text"
                      value={newChatPhone}
                      onChange={(e) => setNewChatPhone(e.target.value)}
                      placeholder="8123456789 atau +60123456789"
                      required
                      className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none font-mono placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                  </div>
                  {newChatPhone.trim() && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                      Akan dikirim ke: <strong className="text-slate-800 dark:text-slate-200">{formatRecipientPhone(newChatCountry, newChatPhone)}</strong>
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Lampiran Media (Opsional)
                    </label>
                    {!isViewer && (
                      <button
                        type="button"
                        aria-label="Lampirkan berkas"
                        onClick={() => setPickerTarget('newchat')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>{newChatMedia ? 'Ganti berkas' : 'Lampirkan berkas'}</span>
                      </button>
                    )}
                  </div>
                  {newChatMedia && (
                    <div className="space-y-2 mt-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <MediaPreviewBox item={newChatMedia} />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setNewChatMedia(null);
                            setNewChatDocFilename('');
                            setNewChatIdemKey(crypto.randomUUID());
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg cursor-pointer"
                          title="Hapus lampiran"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      {newChatMedia.kind === 'document' && (
                        <input
                          type="text"
                          value={newChatDocFilename}
                          onChange={(e) => setNewChatDocFilename(e.target.value)}
                          placeholder="Nama berkas dokumen..."
                          className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                        />
                      )}
                    </div>
                  )}
                </div>

                {newChatMedia?.kind !== 'audio' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {newChatMedia ? 'Keterangan / Caption (Opsional)' : 'Isi Pesan Pembuka'}
                    </label>
                    <textarea
                      value={newChatMessage}
                      onChange={(e) => setNewChatMessage(e.target.value)}
                      placeholder={
                        newChatMedia
                          ? 'Ketik keterangan (caption) opsional...'
                          : 'Ketik pesan pertama Anda di sini...'
                      }
                      rows={4}
                      required={!newChatMedia}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                  </div>
                )}

                {newChatError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-600 dark:text-red-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{newChatError}</span>
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsNewChatModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    newChatMutation.isPending ||
                    !newChatPhone.trim() ||
                    (!newChatMedia && !newChatMessage.trim())
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  {newChatMutation.isPending ? 'Mengirim...' : 'Kirim Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Drawer: Detail Pesan Gateway */}
      {detailMessage && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
            onClick={() => setDetailMessage(null)}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-right duration-200 border-l border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">Detail Teknis Pesan Gateway</h3>
              <button
                onClick={() => setDetailMessage(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-50 dark:border-slate-800/80">
                  <span className="text-slate-500 dark:text-slate-400">ID Pesan:</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200 text-[11px]">{detailMessage.id}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-50 dark:border-slate-800/80">
                  <span className="text-slate-500 dark:text-slate-400">Tujuan:</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{detailMessage.to ? `+${detailMessage.to}` : `Grup ${detailMessage.group_name || ''}`}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-50 dark:border-slate-800/80">
                  <span className="text-slate-500 dark:text-slate-400">Status Gateway:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{detailMessage.status}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-50 dark:border-slate-800/80">
                  <span className="text-slate-500 dark:text-slate-400">Waktu Dibuat:</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {new Date(detailMessage.created_at).toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-950/80 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                  Konten Pesan:
                </span>
                <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {detailMessage.message || '(Pesan kosong)'}
                </p>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => setDetailMessage(null)}
                className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Tutup Drawer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export Drawer */}
      <ExportDrawer
        isOpen={isExportDrawerOpen}
        onClose={() => setIsExportDrawerOpen(false)}
        initialType={exportType}
        initialSessionId={selectedSessionId || undefined}
      />

      {/* Attachment Picker Modal */}
      <AttachmentPickerModal
        isOpen={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        onSelect={(item) => {
          if (pickerTarget === 'reply') {
            setReplyMedia(item);
            setReplyDocFilename(item.kind === 'document' ? item.filename : '');
            setReplyIdemKey(crypto.randomUUID());
          } else if (pickerTarget === 'newchat') {
            setNewChatMedia(item);
            setNewChatDocFilename(item.kind === 'document' ? item.filename : '');
            setNewChatIdemKey(crypto.randomUUID());
          }
        }}
      />
    </div>
  );
};