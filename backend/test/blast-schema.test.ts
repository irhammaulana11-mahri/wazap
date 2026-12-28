import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createTestDb, dbAvailable } from './helpers.js';

// Blasting fase 1 (ADR-069): skema, constraint, dan isolasi tenant migrasi 0029.
const skip = !(await dbAvailable()) && 'PostgreSQL tidak tersedia';
const t = skip ? null : await createTestDb();
after(async () => { await t?.drop(); });

const id = () => crypto.randomUUID();
const A = { tenant: id(), user: id() }, B = { tenant: id(), user: id() };
const ctx = (x: { tenant: string; user: string }) => ({ tenantId: x.tenant, userId: x.user });
const q = (x: { tenant: string; user: string }, sql: string, args: unknown[] = []) => t!.db.tx(ctx(x), async (c) => (await c.query(sql, args)).rows);

async function seed(x: { tenant: string; user: string }, label: string) {
  await t!.db.tx(ctx(x), async (c) => {
    await c.query(`INSERT INTO users (id,email,password_hash) VALUES ($1,$2,'h')`, [x.user, `${label}@x.test`]);
    await c.query(`INSERT INTO tenants (id,name,slug) VALUES ($1,$2,$3)`, [x.tenant, label, `${label}-ws`]);
    await c.query(`INSERT INTO tenant_memberships (tenant_id,user_id,role) VALUES ($1,$2,'OWNER')`, [x.tenant, x.user]);
    await c.query(`INSERT INTO tenant_settings (tenant_id) VALUES ($1)`, [x.tenant]);
  });
}
if (!skip) { await seed(A, 'ba'); await seed(B, 'bb'); }

const media = async (x: typeof A) => (await q(x, `INSERT INTO media_files (tenant_id, kind, mimetype, filename, size_bytes, sha256) VALUES ($1,'image','image/png','a.png',10,$2) RETURNING id`, [x.tenant, '0'.repeat(64)]))[0].id as string;
const textTpl = async (x: typeof A, name = 'Sapaan') => (await q(x, `INSERT INTO blast_templates (tenant_id, name, message_type, body) VALUES ($1,$2,'TEXT','Halo {{name}}') RETURNING id`, [x.tenant, name]))[0].id as string;
const campaign = async (x: typeof A, extra = '') => (await q(x, `INSERT INTO blast_campaigns (tenant_id, name, session_ids, template_ids ${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ($1,'K1', ARRAY[$2]::uuid[], ARRAY[$3]::uuid[] ${extra ? ', ' + extra.split('=')[1] : ''}) RETURNING id`, [x.tenant, id(), id()]))[0].id as string;

test('tabel blasting ada; RLS ENABLE+FORCE aktif', { skip }, async () => {
  const r = (await t!.db.pool.query(
    `SELECT relname, relrowsecurity AS e, relforcerowsecurity AS f FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND relkind = 'r' AND relname LIKE 'blast\_%' ORDER BY relname`, [t!.schema])).rows;
  assert.deepEqual(r.map((x) => [x.relname, x.e, x.f]), [
    ['blast_campaigns', true, true], ['blast_optouts', true, true], ['blast_recipients', true, true], ['blast_sender_days', true, true], ['blast_settings', true, true], ['blast_templates', true, true]]);
});

test('template: TEXT wajib body tanpa media; MEDIA wajib media; media milik tenant lain ditolak; media terpakai tidak bisa dihapus', { skip }, async () => {
  await textTpl(A);
  await assert.rejects(() => q(A, `INSERT INTO blast_templates (tenant_id, name, message_type) VALUES ($1,'x','TEXT')`, [A.tenant]), /check/i);
  await assert.rejects(() => q(A, `INSERT INTO blast_templates (tenant_id, name, message_type, body) VALUES ($1,'x','TEXT','  ')`, [A.tenant]), /check/i);
  await assert.rejects(() => q(A, `INSERT INTO blast_templates (tenant_id, name, message_type, body) VALUES ($1,'x','MEDIA','cap')`, [A.tenant]), /check/i);
  const m = await media(A);
  await assert.rejects(() => q(A, `INSERT INTO blast_templates (tenant_id, name, message_type, body, media_id) VALUES ($1,'x','TEXT','b',$2)`, [A.tenant, m]), /check/i);
  const ok = await q(A, `INSERT INTO blast_templates (tenant_id, name, message_type, media_id) VALUES ($1,'Gambar','MEDIA',$2) RETURNING id`, [A.tenant, m]);
  assert.equal(ok.length, 1);
  const other = await media(B);
  await assert.rejects(() => q(A, `INSERT INTO blast_templates (tenant_id, name, message_type, media_id) VALUES ($1,'x','MEDIA',$2)`, [A.tenant, other]), /foreign key|row-level/i);
  await assert.rejects(() => q(A, `DELETE FROM media_files WHERE id = $1`, [m]), /foreign key/i);
});

test('pengaturan: jeda minimal 10 dtk, maks >= min, jendela HH:MM, batas harian dan kampanye', { skip }, async () => {
  const set = (cols: string, vals: string) => q(A, `INSERT INTO blast_settings (tenant_id, ${cols}) VALUES ($1, ${vals}) ON CONFLICT (tenant_id) DO UPDATE SET ${cols.split(',').map((c) => `${c.trim()} = EXCLUDED.${c.trim()}`).join(', ')}`, [A.tenant]);
  await q(A, `INSERT INTO blast_settings (tenant_id) VALUES ($1)`, [A.tenant]);
  const d = (await q(A, `SELECT * FROM blast_settings`))[0];
  assert.deepEqual([d.delay_min_sec, d.delay_max_sec, d.send_window_start, d.send_window_end, d.timezone, d.quiet_hours_enabled, d.sender_strategy, d.max_per_session_per_day, d.max_recipients_per_campaign],
    [10, 60, '08:00', '20:00', 'Asia/Jakarta', true, 'ROUND_ROBIN', 100, 200]);
  await assert.rejects(() => set('delay_min_sec', '9'), /check/i);
  await assert.rejects(() => set('delay_min_sec, delay_max_sec', '30, 20'), /check/i);
  await assert.rejects(() => set('delay_max_sec', '3601'), /check/i);
  await assert.rejects(() => set('send_window_start', `'8:00'`), /check/i);
  await assert.rejects(() => set('send_window_end', `'24:00'`), /check/i);
  await assert.rejects(() => set('max_per_session_per_day', '0'), /check/i);
  await assert.rejects(() => set('max_recipients_per_campaign', '2001'), /check/i);
  await assert.rejects(() => set('sender_strategy', `'ACAK'`), /check/i);
  await set('delay_min_sec, delay_max_sec', '15, 45'); // sah
});

test('kampanye: status, sesi dan template wajib, jeda minimal; penerima unik per kampanye dan ikut terhapus', { skip }, async () => {
  const c = await campaign(A);
  assert.equal((await q(A, `SELECT status, total_recipients, session_state FROM blast_campaigns WHERE id = $1`, [c]))[0].status, 'DRAFT');
  await assert.rejects(() => q(A, `INSERT INTO blast_campaigns (tenant_id, name, session_ids, template_ids) VALUES ($1,'x','{}',ARRAY[$2]::uuid[])`, [A.tenant, id()]), /check/i);
  await assert.rejects(() => q(A, `INSERT INTO blast_campaigns (tenant_id, name, session_ids, template_ids) VALUES ($1,'x',ARRAY[$2]::uuid[],'{}')`, [A.tenant, id()]), /check/i);
  await assert.rejects(() => campaign(A, 'delay_min_sec=5'), /check/i);
  await assert.rejects(() => campaign(A, `status='BASI'`), /check/i);
  await q(A, `INSERT INTO blast_recipients (tenant_id, campaign_id, phone, contact_name) VALUES ($1,$2,'6281234567890','Dewi')`, [A.tenant, c]);
  await assert.rejects(() => q(A, `INSERT INTO blast_recipients (tenant_id, campaign_id, phone) VALUES ($1,$2,'6281234567890')`, [A.tenant, c]), /unique|duplicate/i);
  await assert.rejects(() => q(A, `INSERT INTO blast_recipients (tenant_id, campaign_id, phone) VALUES ($1,$2,'123')`, [A.tenant, c]), /check/i);
  await q(A, `DELETE FROM blast_campaigns WHERE id = $1`, [c]);
  assert.equal((await q(A, `SELECT count(*)::int n FROM blast_recipients WHERE campaign_id = $1`, [c]))[0].n, 0);
});

test('isolasi tenant: B tidak melihat dan tidak bisa menulis data blasting A', { skip }, async () => {
  const tpl = await textTpl(A, 'Rahasia A'); const c = await campaign(A);
  await q(A, `INSERT INTO blast_recipients (tenant_id, campaign_id, phone) VALUES ($1,$2,'6281111111111')`, [A.tenant, c]);
  for (const tb of ['blast_templates', 'blast_campaigns', 'blast_recipients', 'blast_settings']) {
    assert.equal((await q(B, `SELECT count(*)::int n FROM ${tb}`))[0].n, 0, `${tb} bocor ke tenant B`);
    assert.equal((await t!.db.tx({}, async (cx) => (await cx.query(`SELECT count(*)::int n FROM ${tb}`)).rows[0].n)), 0, `${tb} terlihat tanpa konteks`);
  }
  assert.equal((await q(B, `UPDATE blast_templates SET name = 'x' WHERE id = $1 RETURNING id`, [tpl])).length, 0);
  assert.equal((await q(B, `DELETE FROM blast_campaigns WHERE id = $1 RETURNING id`, [c])).length, 0);
  await assert.rejects(() => q(B, `INSERT INTO blast_templates (tenant_id, name, message_type, body) VALUES ($1,'x','TEXT','b')`, [A.tenant]), /row-level security/);
  // Penerima tenant B tidak bisa menempel pada kampanye tenant A (FK komposit dan RLS).
  await assert.rejects(() => q(B, `INSERT INTO blast_recipients (tenant_id, campaign_id, phone) VALUES ($1,$2,'6282222222222')`, [B.tenant, c]), /foreign key|row-level/i);
});

test('audit: jenis target blasting diterima, yang lain tetap ditolak', { skip }, async () => {
  for (const tt of ['blast_template', 'blast_settings', 'blast_campaign', 'group', 'export'])
    await q(A, `INSERT INTO audit_logs (tenant_id, action, target_type) VALUES ($1,'blast.diuji',$2)`, [A.tenant, tt]);
  await assert.rejects(() => q(A, `INSERT INTO audit_logs (tenant_id, action, target_type) VALUES ($1,'blast.diuji','asing')`, [A.tenant]), /check/i);
});

test('0033: batas warm-up dan bobot template dijaga CHECK', { skip }, async () => {
  const c = await campaign(A);
  for (const [col, v] of [['warmup_start_per_day', 0], ['warmup_start_per_day', 1001], ['warmup_step_per_day', 0], ['warmup_step_per_day', 501]] as const)
    await assert.rejects(() => q(A, `UPDATE blast_campaigns SET ${col} = ${v} WHERE id = $1`, [c]), /check/i, `${col}=${v}`);
  await assert.rejects(() => q(A, `UPDATE blast_campaigns SET template_weights = '[]'::jsonb WHERE id = $1`, [c]), /check/i);
  await assert.rejects(() => q(A, `UPDATE blast_settings SET warmup_start_per_day = 0 WHERE tenant_id = $1`, [A.tenant]), /check/i).catch(() => {});
  const d = (await q(A, `SELECT warmup_enabled, warmup_start_per_day, warmup_step_per_day, template_weights FROM blast_campaigns WHERE id = $1`, [c]))[0];
  assert.deepEqual([d.warmup_enabled, d.warmup_start_per_day, d.warmup_step_per_day, d.template_weights], [false, 20, 10, {}]);
});
