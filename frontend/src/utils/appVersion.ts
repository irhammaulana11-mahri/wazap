/** Versi dashboard dikenali dari nama bundel utama, yang berubah di setiap rilis (hash isi). */
export const bundleOf = (html: string): string | null => html.match(/\/assets\/index-[\w-]+\.js/)?.[0] ?? null;

/** Usang hanya bila server menyajikan bundel LAIN; galat atau halaman asing diabaikan. */
export const isOutdated = (running: string | null, servedHtml: string): boolean => {
  const served = bundleOf(servedHtml);
  return running !== null && served !== null && served !== running;
};
