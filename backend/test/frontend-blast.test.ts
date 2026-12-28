// Blasting pesan & media multi-sesi di dashboard (ADR-069): klien API, rute, 3 tab, peran VIEWER, dan audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const read = (f: string) =>
  fs
    .readFileSync(src + f, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

test('klien API memuat seluruh endpoint /api/v1/blast/* sesuai kontrak 5.1', () => {
  const api = read('services/api.ts');
  for (const rx of [
    /\/api\/v1\/blast\/templates\?/,
    /'\/api\/v1\/blast\/templates'/,
    /\/api\/v1\/blast\/templates\/\$\{/,
    /'\/api\/v1\/blast\/settings'/,
    /\/api\/v1\/blast\/campaigns\?/,
    /'\/api\/v1\/blast\/campaigns'/,
    /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\?/,
    /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/start/,
    /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/pause/,
    /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/cancel/,
    /updateBlastCampaign/,
    /deleteBlastCampaign/,
  ]) {
    assert.match(api, rx, String(rx));
  }
});

test('rute /blast, navigasi Sidebar/Header, dan 8 label aksi audit blasting terdaftar', () => {
  assert.match(read('App.tsx'), /path="\/blast"[\s\S]{0,60}<BlastPage/);
  assert.match(read('components/layout/Sidebar.tsx'), /to:\s*'\/blast'/);
  assert.match(read('components/layout/Header.tsx'), /startsWith\('\/blast'\)/);
  const audit = read('pages/AuditLogsPage.tsx');
  for (const action of [
    'blast.settings_updated',
    'blast.template_created',
    'blast.template_updated',
    'blast.template_deleted',
    'blast.campaign_created',
    'blast.campaign_updated',
    'blast.campaign_started',
    'blast.campaign_paused',
    'blast.campaign_cancelled',
    'blast.campaign_deleted',
  ]) {
    assert.ok(audit.includes(action), `AuditLogsPage.tsx harus memuat ${action}`);
  }
});

test('BlastPage memuat 3 tab, indikator jam operasional, progres, wizard, peringatan Baileys, dan penanganan galat', () => {
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /usePageMeta\(/);
  assert.match(p, /Di luar jam operasional/);
  assert.match(p, /in_send_window/);
  assert.match(p, /sent_count\s*\+\s*c\.failed_count\s*\+\s*c\.skipped_count/);
  assert.match(p, /TEMPLATE_IN_USE/);
  assert.match(p, /NO_CONNECTED_SESSION/);
  assert.match(p, /Baileys/i);
  assert.match(p, /\{\{name\}\}/);
  assert.match(p, /\{\{phone\}\}/);
  assert.match(p, /confirm\(/);
  assert.match(p, /skipped_lid_only/);
  assert.match(p, /over_limit/);
  assert.match(p, /wizTemplateSearch/);
  assert.match(p, /wizardStep\s*===\s*4/);
  assert.match(p, /openEditCampaignWizard/);
  assert.match(p, /handleDeleteCampaign/);
});

test('peran VIEWER dibatasi, polling berhenti saat tab tersembunyi, dan tidak ada console.log data pribadi', () => {
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /role\s*===\s*'VIEWER'/);
  assert.match(p, /refetchIntervalInBackground:\s*false/);
  assert.doesNotMatch(p, /console\.(log|info|warn|error|debug)\(/);
});

test('kirim ulang yang gagal dan duplikat kampanye: klien API, tombol berizin, konfirmasi risiko, label audit', () => {
  const api = read('services/api.ts');
  assert.match(api, /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/retry-failed/);
  assert.match(api, /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/duplicate/);
  assert.match(api, /include_uncertain:\s*true/);
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /handleRetryFailed/);
  assert.match(p, /handleDuplicateCampaign/);
  assert.match(p, /canRetry\s*=\s*[\s\S]{0,200}!isViewer[\s\S]{0,200}COMPLETED/);
  assert.match(p, /canDuplicate\s*=\s*!isViewer/);
  assert.match(p, /NOTHING_TO_RETRY/);
  assert.match(p, /pesan ganda/);
  assert.match(p, /diblokir WhatsApp/);
  const audit = read('pages/AuditLogsPage.tsx');
  for (const a of ['blast.campaign_retried', 'blast.campaign_duplicated']) assert.ok(audit.includes(a), a);
});
