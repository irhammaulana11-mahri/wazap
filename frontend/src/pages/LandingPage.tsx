import React, { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTheme, Theme } from '../context/ThemeContext';
import { usePageMeta } from '../hooks/usePageMeta';
import {
  Smartphone,
  Code2,
  Megaphone,
  FolderOpen,
  BarChart3,
  ShieldCheck,
  ArrowRight,
  Copy,
  Check,
  MessageCircle,
  Heart,
  Sun,
  Moon,
  Monitor,
  BookOpen,
  CheckCircle2,
} from 'lucide-react';

const SUPPORT_PHONE_DISPLAY = '081913311558';
const SUPPORT_PHONE_WA = '6281913311558';

const EWALLET_CHANNELS = [
  {
    id: 'dana',
    name: 'DANA',
    badgeClass:
      'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800',
    accentClass: 'hover:border-sky-400 dark:hover:border-sky-600',
  },
  {
    id: 'gopay',
    name: 'GoPay',
    badgeClass:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800',
    accentClass: 'hover:border-emerald-400 dark:hover:border-emerald-600',
  },
  {
    id: 'ovo',
    name: 'OVO',
    badgeClass:
      'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/70 dark:text-purple-300 dark:border-purple-800',
    accentClass: 'hover:border-purple-400 dark:hover:border-purple-600',
  },
  {
    id: 'linkaja',
    name: 'LinkAja',
    badgeClass:
      'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800',
    accentClass: 'hover:border-rose-400 dark:hover:border-rose-600',
  },
] as const;

const FEATURES = [
  {
    title: 'Multi-Sesi WhatsApp',
    desc: 'Hubungkan dan kelola banyak nomor WhatsApp sekaligus dalam satu workspace dengan QR pairing dan status koneksi real-time.',
    icon: Smartphone,
  },
  {
    title: 'REST API & Webhook',
    desc: 'Kirim OTP dan notifikasi otomatis via REST API dengan idempotency key, webhook bertanda tangan HMAC, dan Socket.IO.',
    icon: Code2,
  },
  {
    title: 'Blasting Cerdas & Jadwal',
    desc: 'Kirim pesan teks atau media ke banyak kontak dengan template acak, jeda acak minimal 10 detik, rotasi pengirim, dan jam operasional.',
    icon: Megaphone,
  },
  {
    title: 'Pustaka Media',
    desc: 'Unggah gambar, video, audio, atau dokumen sekali saja lalu gunakan ulang media_id untuk obrolan maupun blasting.',
    icon: FolderOpen,
  },
  {
    title: 'Analitik & Log Audit',
    desc: 'Pantau metrik pesan harian dan per jam, performa tiap sesi, serta jejak audit keamanan aktivitas tim.',
    icon: BarChart3,
  },
  {
    title: 'Isolasi Tenant & Peran Tim',
    desc: 'Data workspace terisolasi aman di tingkat database (RLS) dengan pembagian hak akses OWNER, MEMBER, dan VIEWER.',
    icon: ShieldCheck,
  },
];

export const LandingPage: React.FC = () => {
  usePageMeta(
    'WAZAP — WhatsApp Gateway Gratis Multi-Tenant',
    'Platform WhatsApp Gateway multi-tenant gratis dengan REST API, Webhook, Socket.IO, multi-sesi, pustaka media, dan blasting terjadwal.'
  );

  const { theme, setTheme } = useTheme();
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState('');

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleCopyNumber = async (id: string) => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(SUPPORT_PHONE_DISPLAY);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2500);
    } catch {
      setCopyError(
        `Gagal menyalin otomatis. Salin manual nomor: ${SUPPORT_PHONE_DISPLAY}`
      );
    }
  };

  const themeOptions: { value: Theme; label: string; icon: React.ReactNode }[] = [
    { value: 'system', label: 'Ikuti Tema Sistem', icon: <Monitor className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> },
    { value: 'light', label: 'Mode Terang', icon: <Sun className="w-4 h-4 text-amber-500" /> },
    { value: 'dark', label: 'Mode Gelap', icon: <Moon className="w-4 h-4 text-indigo-400" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans antialiased transition-colors">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <img
              src="/logo-wazap.jpeg"
              alt="Logo WAZAP"
              className="w-8 h-8 rounded-xl object-cover border border-emerald-500/30 shadow-xs"
            />
            <span className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              WAZAP
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <a href="#fitur" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
              Fitur
            </a>
            <a
              href="/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-emerald-600 dark:hover:text-emerald-400 transition"
            >
              Dokumentasi API
            </a>
            <a href="#sawer" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
              Konsultasi &amp; Sawer
            </a>
          </nav>

          <div className="flex items-center gap-2">
            {/* Theme Selector Icon Dropdown */}
            <div className="relative" ref={themeMenuRef}>
              <button
                type="button"
                onClick={() => setIsThemeMenuOpen((prev) => !prev)}
                title={
                  theme === 'system'
                    ? 'Tema: Ikuti Tema Sistem'
                    : theme === 'light'
                    ? 'Tema: Mode Terang'
                    : 'Tema: Mode Gelap'
                }
                aria-label="Pilih mode tema"
                aria-expanded={isThemeMenuOpen}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {theme === 'system' ? (
                  <Monitor className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : theme === 'light' ? (
                  <Sun className="w-4 h-4 text-amber-500" />
                ) : (
                  <Moon className="w-4 h-4 text-indigo-400" />
                )}
              </button>

              {isThemeMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 py-1.5 z-50">
                  {themeOptions.map((opt) => {
                    const active = theme === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setTheme(opt.value);
                          setIsThemeMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2 text-left text-xs font-medium flex items-center justify-between gap-2 transition cursor-pointer ${
                          active
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          {opt.icon}
                          <span>{opt.label}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <Link
              to="/login"
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition"
            >
              Masuk
            </Link>
            <Link
              to="/register"
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition"
            >
              Daftar Gratis
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="absolute inset-x-0 -top-24 h-72 bg-gradient-to-b from-emerald-500/10 via-teal-500/5 to-transparent pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>100% Gratis • Multi-Tenant WhatsApp Gateway</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              Hubungkan WhatsApp ke Aplikasi Anda{' '}
              <span className="text-emerald-600 dark:text-emerald-400">Tanpa Biaya</span>
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Platform WhatsApp Gateway siap pakai dengan REST API, Webhook real-time, Socket.IO, Multi-Sesi QR, Pustaka Media, dan Blasting Terjadwal untuk developer maupun bisnis.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm transition"
              >
                <span>Mulai Gratis Sekarang</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition"
              >
                <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Dokumentasi API</span>
              </a>
              <a
                href={`https://wa.me/${SUPPORT_PHONE_WA}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs sm:text-sm font-bold transition"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Konsultasi</span>
              </a>
            </div>
          </div>

          {/* Preview Card */}
          <div className="lg:col-span-6">
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  wazap.bolinggo.org
                </span>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Sesi Aktif</div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 flex items-center justify-between">
                      <span>wa-utama</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold">
                        CONNECTED
                      </span>
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Sesi Cadangan</div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 flex items-center justify-between">
                      <span>wa-cs-1</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold">
                        CONNECTED
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-950 text-slate-100 p-4 font-mono text-[11px] sm:text-xs overflow-x-auto border border-slate-800">
                  <div className="text-emerald-400 mb-1.5">
                    POST /api/v1/messages/send
                  </div>
                  <pre className="leading-relaxed text-slate-300">{`{
  "session_id": "uuid-sesi-anda",
  "to": "6281234567890",
  "type": "text",
  "message": "Halo, kode OTP Anda: 482910"
}`}</pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section id="fitur" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Fitur Utama
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Lengkap untuk Integrasi WhatsApp Anda
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Dibangun dengan PostgreSQL Row-Level Security, antrean andal, dan dashboard responsif untuk desktop maupun ponsel.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800 flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {f.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Free, Consultation & Sawer Section */}
      <section id="sawer" className="max-w-6xl mx-auto px-4 sm:px-6 pb-16 sm:pb-24">
        <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900/70 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900 p-6 sm:p-10 shadow-sm space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300">
                <Heart className="w-3.5 h-3.5" />
                <span>Gratis Tanpa Biaya Langganan</span>
              </div>
              <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Konsultasi &amp; Sawer Pengembangan
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Aplikasi WAZAP ini dibuat <strong>gratis</strong>. Apabila bermanfaat dan ingin ikut membantu biaya server maupun pengembangan fitur, sawer dapat dilakukan melalui transfer atau top-up e-wallet ke nomor{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {SUPPORT_PHONE_DISPLAY}
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <a
                href={`https://wa.me/${SUPPORT_PHONE_WA}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs transition"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Konsultasi WhatsApp ({SUPPORT_PHONE_DISPLAY})</span>
              </a>
            </div>
          </div>

          {copyError && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              {copyError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {EWALLET_CHANNELS.map((ch) => {
              const isCopied = copiedId === ch.id;
              return (
                <div
                  key={ch.id}
                  className={`p-4 rounded-2xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 ${ch.accentClass} transition space-y-3`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {ch.name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${ch.badgeClass}`}
                    >
                      Transfer / Top-up
                    </span>
                  </div>

                  <div className="font-mono text-sm font-bold text-slate-800 dark:text-slate-100 tracking-wide">
                    {SUPPORT_PHONE_DISPLAY}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyNumber(ch.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400">Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Nomor</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <img
              src="/logo-wazap.jpeg"
              alt="Logo WAZAP"
              className="w-5 h-5 rounded-md object-cover"
            />
            <span className="font-semibold text-slate-700 dark:text-slate-200">WAZAP</span>
            <span>• Multi-Tenant WhatsApp Gateway</span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <Link to="/login" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
              Masuk
            </Link>
            <Link to="/register" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
              Daftar
            </Link>
            <a
              href="/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-emerald-600 dark:hover:text-emerald-400 transition"
            >
              Dokumentasi API
            </a>
            <Link to="/privacy" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
              Kebijakan Privasi
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
