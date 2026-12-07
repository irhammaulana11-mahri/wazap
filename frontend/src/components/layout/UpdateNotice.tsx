import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isOutdated } from '../../utils/appVersion';

const EVERY_MS = 5 * 60_000;
const MIN_GAP_MS = 60_000;

/** Memberi tahu bila ada rilis baru. Tidak memuat ulang sendiri agar ketikan yang belum terkirim tidak hilang. */
export function UpdateNotice() {
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    // Dalam mode pengembangan tidak ada /assets/: tidak ada yang diperiksa.
    const running = document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src') ?? null;
    if (!running || outdated) return;
    let last = Date.now();
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      try {
        const res = await fetch('/index.html', { cache: 'no-store' });
        if (res.ok && isOutdated(running, await res.text())) setOutdated(true);
      } catch {
        /* sedang tidak tersambung: coba lagi nanti */
      }
    };
    const timer = window.setInterval(check, EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [outdated]);

  if (!outdated) return null;
  return (
    <div role="status" className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] flex w-max max-w-[calc(100vw-1.5rem)] items-center gap-3 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs text-white shadow-2xl">
      <span>Versi baru dashboard tersedia.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold hover:bg-emerald-700 cursor-pointer"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Muat ulang
      </button>
    </div>
  );
}
