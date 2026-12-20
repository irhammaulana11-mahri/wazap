// Landing page publik: rute, tautan, nomor dukungan, SEO, dan pemilih tema.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
const raw = (f: string) => fs.readFileSync(root + f, 'utf8');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('"/" memilih landing untuk tamu dan dashboard untuk pengguna masuk; tanpa rute /landing', () => {
  const app = strip(raw('src/App.tsx'));
  assert.match(app, /if \(!isAuthenticated\) \{\s*return <LandingPage \/>;/);
  assert.match(app, /<Route path="\/" element=\{<HomeEntry \/>\}>\s*<Route index element=\{<DashboardPage \/>\}/);
  assert.doesNotMatch(app, /path="\/landing"/);
});

test('landing: tautan masuk/daftar/docs/privasi dan tautan eksternal aman', () => {
  const page = strip(raw('src/pages/LandingPage.tsx'));
  for (const to of ['/login', '/register', '/privacy']) assert.ok(page.includes(`to="${to}"`), to);
  assert.ok(page.includes('href="/docs"'));
  const external = page.match(/target="_blank"[\s\S]{0,40}?rel="([^"]+)"/g) ?? [];
  assert.ok(external.length >= 3);
  for (const e of external) assert.match(e, /noopener noreferrer/);
});

test('landing: nomor dukungan konsisten antara tampilan dan tautan wa.me', () => {
  const page = raw('src/pages/LandingPage.tsx');
  const disp = /SUPPORT_PHONE_DISPLAY = '(\d+)'/.exec(page)?.[1];
  const wa = /SUPPORT_PHONE_WA = '(\d+)'/.exec(page)?.[1];
  assert.ok(disp && wa);
  assert.equal(wa, '62' + disp!.slice(1));
});

test('landing: tiga pilihan tema dan contoh API sesuai kontrak', () => {
  const page = raw('src/pages/LandingPage.tsx');
  for (const v of ["'system'", "'light'", "'dark'"]) assert.ok(page.includes(`value: ${v}`), v);
  assert.match(page, /POST \/api\/v1\/messages\/send/);
  for (const k of ['session_id', 'to', 'type', 'message']) assert.ok(page.includes(`"${k}"`), k);
});

test('SEO: robots.txt dan sitemap.xml memuat beranda', () => {
  assert.match(raw('public/robots.txt'), /^Allow: \/\$$/m);
  assert.match(raw('public/sitemap.xml'), /<loc>https:\/\/wazap\.bolinggo\.org\/<\/loc>/);
  assert.ok(fs.existsSync(root + 'public/logo-wazap.jpeg'));
});
