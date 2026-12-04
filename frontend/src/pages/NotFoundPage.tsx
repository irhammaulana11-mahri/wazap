import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { ArrowLeft, Home, SearchX } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  const { isAuthenticated } = useAuth();

  usePageMeta(
    'Halaman Tidak Ditemukan',
    'Halaman yang Anda tuju tidak tersedia atau telah dipindahkan dari layanan WAZAP Gateway.'
  );

  useEffect(() => {
    const existing = document.querySelector('meta[name="robots"]');
    const created = !existing;
    const meta = existing || document.createElement('meta');
    const prevContent = existing?.getAttribute('content') ?? null;

    meta.setAttribute('name', 'robots');
    meta.setAttribute('content', 'noindex');
    if (created) {
      document.head.appendChild(meta);
    }

    return () => {
      if (created && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      } else if (existing && prevContent !== null) {
        existing.setAttribute('content', prevContent);
      }
    };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white p-6 font-sans antialiased">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center space-y-6 shadow-2xl">
        <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
          <SearchX className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
            404
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            Halaman Tidak Ditemukan
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Tautan yang Anda buka tidak tersedia atau alamat URL salah.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link
            to={isAuthenticated ? '/' : '/login'}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-emerald-600/20"
          >
            <Home className="w-4 h-4" />
            <span>{isAuthenticated ? 'Kembali ke Beranda' : 'Ke Halaman Masuk'}</span>
          </Link>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Halaman Sebelumnya</span>
          </button>
        </div>
      </div>
    </div>
  );
};
