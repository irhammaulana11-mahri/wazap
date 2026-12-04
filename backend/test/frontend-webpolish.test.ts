import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Penerimaan: kelengkapan web (docs/08_AI_AGENTS/FRONTEND_WEBPOLISH_AGENT_PROMPT.md). AKTIF PERMANEN (dipindah dari test/pending/ pada 2026-12-04 setelah lulus dan build hijau): regresi frontend menggagalkan CI.
const ROOT = new URL('../../', import.meta.url).pathname;
const APP = process.env.FRONTEND_DIR ?? path.join(ROOT, 'frontend');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const src = (p: string) => strip(fs.readFileSync(path.join(APP, 'src', p), 'utf8'));
const pub = (p: string) => path.join(APP, 'public', p);
const html = () => fs.readFileSync(path.join(APP, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx$/.test(e.name) ? [path.join(d, e.name)] : []);
const png = (p: string) => { const b = fs.readFileSync(pub(p)); assert.equal(b.subarray(1, 4).toString(), 'PNG', p); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), size: b.length }; };

test('404: halaman sendiri, noindex, tidak mengalih diam-diam', () => {
  const app = src('App.tsx'); assert.match(app, /path="\*"\s+element=\{<NotFoundPage/); const n = src('pages/NotFoundPage.tsx'); assert.match(n, /noindex/);
});

test('judul dan deskripsi tiap halaman, deskripsi unik', () => {
  const pages = walk(path.join(APP, 'src/pages')).filter((f) => !f.endsWith('MessagesPage.tsx'));
  const missing = pages.filter((f) => !/usePageMeta\(/.test(strip(fs.readFileSync(f, 'utf8')))).map((f) => path.basename(f));
  assert.deepEqual(missing, [], `halaman tanpa usePageMeta: ${missing.join(', ')}`);
  const desc = pages.flatMap((f) => [...strip(fs.readFileSync(f, 'utf8')).matchAll(/usePageMeta\(\s*['"][^'"]+['"]\s*,\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!));
  assert.ok(desc.length >= 15, 'deskripsi harus literal'); assert.equal(new Set(desc).size, desc.length, 'deskripsi tidak unik');
  for (const d of desc) assert.ok(d.length >= 50 && d.length <= 160, `panjang deskripsi ${d.length}: ${d}`);
  assert.match(html(), /<meta\s+name="description"\s+content="[^"]{50,160}"/);
});

test('Open Graph dan ikon lengkap', () => {
  const h = html(); for (const p of ['og:title', 'og:description', 'og:type', 'og:url']) assert.match(h, new RegExp(`property="${p}"`));
  assert.match(h, /property="og:image"\s+content="https:\/\/wazap\.bolinggo\.org\/og-image\.png"/); assert.match(h, /name="twitter:card"/); assert.match(h, /name="theme-color"/); assert.match(h, /rel="manifest"\s+href="\/site\.webmanifest"/);
  const og = png('og-image.png'); assert.deepEqual([og.w, og.h], [1200, 630]); assert.ok(og.size < 300 * 1024);
  for (const [f, s] of [['favicon-16.png', 16], ['favicon-32.png', 32], ['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]] as const) { const i = png(f); assert.deepEqual([i.w, i.h], [s, s], f); }
  const m = JSON.parse(fs.readFileSync(pub('site.webmanifest'), 'utf8')); assert.ok(m.name && m.icons.length >= 2);
  assert.ok(fs.statSync(pub('logo-wazap.jpeg')).size < 100 * 1024, 'logo masih terlalu besar');
});

test('robots.txt dan sitemap.xml hanya memuat halaman publik', () => {
  const r = fs.readFileSync(pub('robots.txt'), 'utf8'); for (const p of ['/api/', '/platform', '/invite', '/join']) assert.match(r, new RegExp(`Disallow: ${p}`)); assert.match(r, /Sitemap: https:\/\/wazap\.bolinggo\.org\/sitemap\.xml/);
  const locs = [...fs.readFileSync(pub('sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!.replace('https://wazap.bolinggo.org', ''));
  assert.deepEqual(locs.sort(), ['/login', '/privacy', '/register']);
});

test('privasi publik, ditandai draf dengan placeholder, ditautkan dari login dan daftar', () => {
  const app = src('App.tsx'); assert.match(app, /path="\/privacy"\s+element=\{<PrivacyPage/);
  const p = src('pages/PrivacyPage.tsx'); assert.match(p, /Draf/); assert.match(p, /\[NAMA PENANGGUNG JAWAB\]/); assert.match(p, /\[EMAIL KONTAK\]/); assert.doesNotMatch(p, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, 'email karangan');
  for (const f of ['pages/LoginPage.tsx', 'pages/RegisterPage.tsx']) assert.match(src(f), /to=["']\/privacy["']|href=["']\/privacy["']/);
});

test('loading di ProfilePage, alt di semua gambar, tanpa skrip pihak ketiga', () => {
  assert.match(src('pages/ProfilePage.tsx'), /LoadingState|isLoading|isPending/);
  for (const f of walk(path.join(APP, 'src'))) { const s = strip(fs.readFileSync(f, 'utf8')); for (const m of s.matchAll(/<img\b[\s\S]*?\/>/g)) assert.match(m[0], /\balt=("[^"]+"|\{)/, `${path.basename(f)}: gambar tanpa alt`); }
  assert.doesNotMatch(html(), /<script[^>]+src="https?:/i); assert.doesNotMatch(html(), /gtag|googletagmanager|plausible|umami|hotjar/i);
});
