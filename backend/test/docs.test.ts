import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildApp } from '../src/app.js';
import './helpers.js';

// Dokumentasi web (ADR-063): publik, statis, tanpa skrip; isi harus cocok dengan kontrak nyata.
test('GET /docs publik, HTML, CSP ketat tanpa skrip, tanpa sumber luar', async () => {
  {
    const app = buildApp({ checkDb: async () => true });
    for (const url of ['/docs', '/docs/']) {
      const r = await app.inject({ method: 'GET', url });
      assert.equal(r.statusCode, 200);
      assert.match(String(r.headers['content-type']), /^text\/html/);
      const csp = String(r.headers['content-security-policy']);
      assert.ok(csp.includes("default-src 'none'") && !/script-src/.test(csp) && !csp.includes('http'));
      assert.ok(!/<script|<link|<img|<iframe| src=| href="http/i.test(r.body), 'tanpa skrip dan sumber luar');
    }
    await app.close();
  }
});

test('isi dokumentasi cocok dengan kontrak: setiap rute dan event yang disebut benar-benar ada', () => {
  const html = fs.readFileSync(new URL('../public/docs.html', import.meta.url), 'utf8');
  const spec = JSON.parse(fs.readFileSync(new URL('../../docs/02_BACKEND/openapi.json', import.meta.url), 'utf8'));
  const paths = Object.keys(spec.paths).map((p) => p.replace('/api/v1', '').replace(/\{[^}]+\}/g, ':x'));
  for (const m of html.matchAll(/<span class="m">(GET|POST|DELETE|PATCH)<\/span> <code>(\/[^<\s?]*)/g)) {
    const norm = m[2].replace(/:[A-Za-z]+/g, ':x').split('|')[0];
    const ok = paths.some((p) => p === norm || p.startsWith(norm.replace(/\/(connect|disconnect|reconnect)$/, '/')) );
    assert.ok(ok, `rute di dokumentasi tidak ada di OpenAPI: ${m[1]} ${m[2]}`);
  }
  const events = spec.paths['/api/v1/webhooks'].post.requestBody.content['application/json'].schema;
  const enums = JSON.stringify(events).match(/"(message\.[a-z_]+|session\.status)"/g)!.map((s) => s.replace(/"/g, ''));
  for (const e of new Set(enums)) assert.ok(html.includes(`<code>${e}</code>`), `event belum didokumentasikan: ${e}`);
  for (const sc of ['sessions:read', 'sessions:write', 'messages:send', 'messages:read', 'contacts:read', 'webhooks:manage', 'usage:read']) assert.ok(html.includes(`<code>${sc}</code>`), sc);
  assert.ok(html.includes('X-Wazap-Signature') && html.includes('X-Wazap-Event-Id'));
});

test('dokumentasi menjelaskan grup: group_id, media, event, dan kode galat', () => {
  const html = fs.readFileSync(new URL('../public/docs.html', import.meta.url), 'utf8');
  assert.match(html, /id="grup"/); assert.match(html, /href="#grup"/);
  for (const code of ['group_id', 'message.group_incoming', 'GROUP_NOT_ENABLED', 'GROUP_NOT_FOUND', 'GROUP_LEFT', 'GROUP_ADMIN_ONLY']) assert.ok(html.includes(code), code);
});

test('dokumentasi menjelaskan blasting: endpoint, peringatan risiko, jam operasional, jeda otomatis, dan kode galat', () => {
  const html = fs.readFileSync(new URL('../public/docs.html', import.meta.url), 'utf8');
  assert.match(html, /id="blasting"/); assert.match(html, /href="#blasting"/);
  for (const t of ['/blast/templates', '/blast/settings', '/blast/campaigns', '/blast/campaigns/:id/start', 'delay_min_sec', 'send_window_start', 'in_send_window', 'ALL_SESSIONS_DISCONNECTED', 'DAILY_LIMIT_REACHED',
    'NO_RECIPIENTS', 'TEMPLATE_IN_USE', 'MEDIA_IN_USE', 'skipped_lid_only', 'tidak menjamin']) assert.ok(html.includes(t), `docs.html harus memuat ${t}`);
});
