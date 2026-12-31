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

test('daftar berhenti: klien API, tab, aksi disembunyikan untuk VIEWER, catatan akhir pesan, label audit (ADR-070)', () => {
  const api = read('services/api.ts');
  for (const re of [/\/api\/v1\/blast\/optouts\?page=/, /\/api\/v1\/blast\/optouts'/, /\/api\/v1\/blast\/optouts\/\$\{[^}]+\}/]) assert.match(api, re);
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /key:\s*'optouts'[\s\S]{0,80}Daftar Berhenti/);
  assert.match(p, /<OptoutTab isViewer=\{isViewer\}/);
  assert.match(p, /optout_hint/);
  assert.match(p, /opted_out/);
  const t = read('components/blast/OptoutTab.tsx');
  assert.match(t, /!isViewer && \(\s*<form/);
  assert.match(t, /!isViewer && \(\s*<button/);
  assert.match(t, /confirm\(/);
  const audit = read('pages/AuditLogsPage.tsx');
  for (const a of ['blast.optout_added', 'blast.optout_removed']) assert.ok(audit.includes(a), a);
});

test('jadwal kirim: klien API, status Terjadwal, tombol berizin, modal, label audit (ADR-070)', () => {
  const api = read('services/api.ts');
  assert.match(api, /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/schedule/);
  assert.match(api, /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/unschedule/);
  assert.match(api, /scheduled_at:\s*scheduledAt/);
  const types = read('types/index.ts');
  assert.match(types, /'SCHEDULED'/);
  assert.match(types, /scheduled_at:\s*string \| null/);
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /SCHEDULED:\s*\{\s*label:\s*'Terjadwal'/);
  assert.match(p, /!isViewer && \(c\.status === 'DRAFT' \|\| c\.status === 'PAUSED'\) && \(\s*<button[\s\S]{0,200}setScheduleTarget\(c\)/);
  assert.match(p, /Batalkan Jadwal/);
  assert.match(p, /Mulai Sekarang/);
  assert.match(p, /SCHEDULE_IN_PAST/);
  const m = read('components/blast/ScheduleModal.tsx');
  assert.match(m, /datetime-local/);
  assert.match(m, /toISOString\(\)/);
  const audit = read('pages/AuditLogsPage.tsx');
  for (const a of ['blast.campaign_scheduled', 'blast.campaign_unscheduled']) assert.ok(audit.includes(a), a);
});

test('kirim uji template: klien API, tombol hanya non-VIEWER, modal memakai sesi tersambung, label audit (ADR-070)', () => {
  const api = read('services/api.ts');
  assert.match(api, /\/api\/v1\/blast\/templates\/\$\{[^}]+\}\/test-send/);
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /!isViewer && \(\s*<div className="flex items-center gap-1 shrink-0">\s*<button[\s\S]{0,120}setTestSendTemplate\(t\)/);
  assert.match(p, /testSendTemplate && !isViewer/);
  const m = read('components/blast/TestSendModal.tsx');
  assert.match(m, /status === 'CONNECTED'/);
  assert.match(m, /session_id:\s*sessionId/);
  assert.match(m, /Dibatasi 5 kali per 10 menit/);
  assert.ok(read('pages/AuditLogsPage.tsx').includes('blast.test_sent'));
});

test('Rilis B: contoh variasi pesan, ekspor CSV bertoken, impor CSV di wizard (ADR-070)', () => {
  const api = read('services/api.ts');
  assert.match(api, /\/api\/v1\/blast\/templates\/preview/);
  assert.match(api, /\/api\/v1\/blast\/campaigns\/\$\{[^}]+\}\/export/);
  assert.match(api, /exportBlastCampaignCsv[\s\S]{0,400}'blob'/);
  assert.doesNotMatch(api, /export\?token=/, 'token tidak boleh di URL unduhan');
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /\{Halo\|Hai\|Selamat pagi\}/);
  assert.match(p, /Lihat contoh/);
  assert.match(p, /SPINTAX_TOO_COMPLEX/);
  assert.match(p, /Ekspor CSV/);
  assert.match(p, /handleExportCsv/);
  assert.match(p, /FileReader/);
  assert.match(p, /csv:\s*wizCsvText\.trim\(\) \|\| undefined/);
  assert.match(p, /CSV_MAX_BYTES/);
  assert.match(read('types/index.ts'), /csv\?:\s*string/);
});

test('penerima berfilter: filter asal/keaktifan dan pilihan grup di wizard (Task 6, ADR-070)', () => {
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /wiz-filter-source/);
  assert.match(p, /wiz-active-days/);
  assert.match(p, /group_ids:\s*wizGroupIds\.length > 0 \? wizGroupIds : undefined/);
  assert.match(p, /wizAllContacts && \(wizFilterSource \|\| Number\(wizActiveDays\) > 0\)/);
  assert.match(p, /getSessionGroups/);
  assert.match(p, /g\.enabled && !g\.left/);
  assert.match(p, /groups_skipped/);
  assert.match(read('types/index.ts'), /groups_skipped:\s*number/);
});

test('warm-up, statistik balasan, dan bobot template ada di UI (Task 7-9, ADR-070)', () => {
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /wiz-warm-start/);
  assert.match(p, /set-warm-start/);
  assert.match(p, /warmup_enabled: wizWarmup/);
  assert.match(p, /template_weights: weightsPayload\(\)/);
  assert.match(p, /data-testid="blast-stats"/);
  assert.match(p, /t\.sent >= 30/);
  assert.match(read('services/api.ts'), /\/blast\/campaigns\/\$\{encodeURIComponent\(id\)\}\/stats/);
  assert.match(read('types/index.ts'), /template_weights: Record<string, number>/);
});

test('temuan Minor ulasan akhir di UI: bobot, warm-up, grup, statistik, ringkasan, aksesibilitas (M10-M16)', () => {
  const p = read('pages/BlastPage.tsx');
  assert.match(p, /name: templateById\.get\(id\)\?\.name/); // M10
  assert.match(p, /const safeWarmup = /); // M11
  assert.match(p, /Warm-up: pesan hari pertama harus bilangan bulat/);
  assert.match(p, /Promise\.allSettled/); // M12
  assert.match(p, /wizGroupIds\.length >= 50/);
  assert.match(p, /refetchInterval: \(\) => \(detailQuery\.data\?\.meta\?\.campaign\?\.status === 'RUNNING'/); // M14
  assert.match(p, /eligible\.length >= 2 && top && top\.reply_rate > 0/);
  assert.match(p, /Filter Penerima/); // M16
  assert.match(p, /Bobot Template/);
  assert.match(p, /aria-label="Kata kunci berhenti, dipisah koma"/); // M15
  assert.match(read('components/blast/OptoutTab.tsx'), /if \(query\.data && page > totalPages\) setPage\(totalPages\)/); // M13
  for (const f of ['ScheduleModal', 'TestSendModal']) {
    const m = read(`components/blast/${f}.tsx`);
    assert.match(m, /role="dialog"/); assert.match(m, /aria-modal="true"/); assert.match(m, /e\.key === 'Escape'/);
  }
});

test('BlastPage: query yang bergantung pada query lain dideklarasikan sesudahnya (hindari galat TDZ saat render)', () => {
  const page = read('pages/BlastPage.tsx');
  const detail = page.indexOf('const detailQuery = useQuery');
  const stats = page.indexOf('const statsQuery = useQuery');
  assert.ok(detail > 0 && stats > detail, 'statsQuery memakai detailQuery, jadi harus ditulis sesudahnya');
});

test('wizard mode CSV: pilihan sumber, langkah CSV dan media opsional melewati template dan penerima, kirim content tanpa template', () => {
  const page = read('pages/BlastPage.tsx');
  const types = read('types/index.ts');
  assert.match(page, /name="wiz-mode"/);
  assert.match(page, /Berkas CSV & Media/);
  assert.match(page, /content: \{ media_id: wizMediaId \|\| null, body: wizFallbackBody\.trim\(\) \|\| null \}/);
  assert.match(page, /setWizardStep\(editingCampaign \|\| wizMode === 'csv' \? 4 : 3\)/);
  assert.match(page, /wizardStep === 2 && wizMode === 'template'/);
  assert.match(types, /own_content: boolean/);
  assert.match(types, /content\?: \{ media_id\?: string \| null; body\?: string \| null \}/);
});

test('wizard: tombol Unduh contoh CSV di langkah CSV dan di sumber CSV, berisi header nomor,nama,pesan', () => {
  const page = read('pages/BlastPage.tsx');
  assert.equal((page.match(/Unduh contoh CSV/g) ?? []).length + (read('components/blast/CsvContentStep.tsx').match(/Unduh contoh CSV/g) ?? []).length, 2);
  assert.match(page, /\['nomor', 'nama', 'pesan'\]/);
  assert.match(page, /contoh-blasting\.csv/);
});

test('langkah CSV: kartu bernomor, kotak unggah, pratinjau, peringatan penahan, pengaturan tambahan dilipat', () => {
  const page = read('pages/BlastPage.tsx');
  const step = read('components/blast/CsvContentStep.tsx');
  assert.match(page, /<CsvContentStep/);
  assert.match(page, /previewCsv\(wizCsvText\)/);
  assert.match(page, /Pengaturan tambahan/);
  assert.match(page, /if \(csvBlocker\) \{/);
  for (const t of ['Data penerima', 'Media untuk semua penerima', 'Teks cadangan', 'Tarik berkas CSV ke sini', 'Unduh contoh CSV', 'Sisipkan', 'nomor sah']) assert.ok(step.includes(t), t);
  assert.match(step, /onDrop=/);
  assert.match(step, /role="alert"/);
});
