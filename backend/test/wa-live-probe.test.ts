import { test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * UJI LANGSUNG ke WhatsApp (opsional, TIDAK aktif secara bawaan: WA_LIVE_PROBE=1). Tanpa akun dan tanpa pairing: membuka soket Baileys dengan kredensial kosong hanya untuk
 * melihat apakah WhatsApp mengirim QR (versi klien diterima) atau menutup koneksi dengan kode 405 (versi ditolak). Jalankan sebelum/ sesudah menaikkan Baileys atau
 * bila produksi melaporkan QR tidak muncul dengan kode 405:  WA_LIVE_PROBE=1 node --import tsx --test test/wa-live-probe.test.ts
 */
const skip = process.env.WA_LIVE_PROBE !== '1' && 'dinonaktifkan (WA_LIVE_PROBE=1 untuk menguji ke WhatsApp sungguhan)';
process.env.JWT_SECRET ??= 'x'.repeat(40);

async function probe(version?: number[]): Promise<string> {
  const B: any = await import('@whiskeysockets/baileys'); const pino = (await import('pino')).default;
  return new Promise((resolve) => {
    const sock = (B.default ?? B.makeWASocket)({ ...(version ? { version } : {}), browser: B.Browsers.ubuntu('Chrome'), logger: pino({ level: 'silent' }), auth: { creds: B.initAuthCreds(), keys: {} }, syncFullHistory: false });
    const done = (r: string) => { try { sock.end(undefined); } catch { /* sudah tertutup */ } clearTimeout(timer); resolve(r); };
    const timer = setTimeout(() => done('timeout'), 25_000);
    sock.ev.on('connection.update', (u: any) => { if (u.qr) done('qr'); if (u.connection === 'close') done(`close:${u.lastDisconnect?.error?.output?.statusCode}`); });
  });
}

test('versi yang dipilih resolver (auto) mendapat QR dari WhatsApp (bukan 405)', { skip, timeout: 60_000 }, async () => {
  const { createWaVersionResolver } = await import('../src/modules/whatsapp/wa-version.js');
  const v = await createWaVersionResolver({ mode: 'auto', ttlMs: 60_000 }).get();
  assert.ok(v, 'resolver gagal mengambil versi dari web.whatsapp.com');
  assert.equal(await probe(v), 'qr', `WhatsApp tidak mengirim QR untuk versi ${v?.join('.')}`);
});

/** Jalur PRODUKSI sungguhan: pabrik adaptor dengan resolver. `builtin` meniru produksi sebelum perbaikan (versi bawaan pustaka, ditolak 405). */
async function viaFactory(mode: string): Promise<string> {
  const B: any = await import('@whiskeysockets/baileys');
  const { createBaileysAdapterFactory } = await import('../src/modules/whatsapp/baileys-adapter.js');
  const { createWaVersionResolver } = await import('../src/modules/whatsapp/wa-version.js');
  const factory = createBaileysAdapterFactory({ resolver: createWaVersionResolver({ mode, ttlMs: 60_000 }) });
  return new Promise((resolve) => {
    let adapter: any;
    const done = (r: string) => { clearTimeout(timer); void adapter?.disconnect().catch(() => {}); resolve(r); };
    const timer = setTimeout(() => done('timeout'), 25_000);
    adapter = factory.create({
      sessionId: 'probe',
      auth: { state: { creds: B.initAuthCreds(), keys: { get: async () => ({}), set: async () => {} } }, saveCreds: async () => {}, registered: false } as any,
      handlers: { onMessage() {}, onReceipt() {}, onOpen() {}, onQr: () => done('qr'), onClose: (i: any) => done(`close:${i.kind}:${i.code}`) },
    });
    void adapter.connect();
  });
}
test('pabrik adaptor produksi: mode auto HARUS mendapat QR; mode builtin (versi tertanam pustaka) mendapat QR atau 405 (405 = versi tertanam sudah membusuk, itulah alasan resolver)', { skip, timeout: 90_000 }, async () => {
  assert.equal(await viaFactory('auto'), 'qr', 'jalur produksi dengan resolver harus mendapat QR');
  const old = await viaFactory('builtin');
  // Dengan Baileys 7.0.0 versi tertanam (2.3000.1056491763) masih diterima (qr); rc14 (2.3000.1043857760) ditolak 405. Hasil builtin hanya informasi; yang WAJIB: auto selalu qr.
  assert.match(old, /^close:connection_lost:405$|^qr$/, `mode builtin: ${old}`);
});
