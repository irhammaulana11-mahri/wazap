import test from 'node:test';
import assert from 'node:assert/strict';

// Pratinjau CSV di peramban harus sejalan dengan parser server (hitungan resmi tetap dari server).
const U = await import('../src/modules/blast/blast.util.js');
const P = await import('../../frontend/src/utils/csvPreview.js');

const CASES: Record<string, string> = {
  'berpesan': 'nomor,nama,pesan\n081111111111,Ani,"Halo {{name}},\ntagihan"\n082222222222,Budi,\n083333333333,Cici,Hai\n',
  'titik koma + BOM + CRLF': '\uFEFFNomor;Nama;Pesan\r\n0812-2222-3333;Dewi;Isi A\r\n6281222223333;Dewi lagi;Isi B\r\nbukan;X;Y\r\n',
  'tanpa header': '081111111111,Ani\n082222222222\n',
  'header lokal': 'No. HP;Nama Lengkap;Caption\n081234567890;Budi;Halo\n',
  'pesan terlalu panjang': 'phone,message\n081111111111,' + 'x'.repeat(4097) + '\n081111111112,ok\n',
  'kutip tak ditutup': 'nomor,pesan\n081111111111,"belum ditutup\n081111111112,Hai\n',
  'duplikat, pesan di baris kedua': 'nomor,pesan\n081111111111,\n081111111111,Isi\n081111111112,Lain\n',
  'tab': 'phone\tname\tmessage\n081111111111\tAni\tHalo\n',
  'kosong': '',
};

for (const [name, csv] of Object.entries(CASES)) {
  test(`pratinjau CSV sejalan dengan parser server: ${name}`, () => {
    const server = U.parseCsv(csv);
    const view = P.previewCsv(csv);
    const uniq = new Map<string, string | null>();
    let dup = 0;
    for (const x of server.items) { if (uniq.has(x.phone)) { dup++; if (!uniq.get(x.phone) && x.message) uniq.set(x.phone, x.message); } else uniq.set(x.phone, x.message ?? null); }
    assert.equal(view.valid, uniq.size);
    assert.equal(view.invalid, server.invalid);
    assert.equal(view.duplicates, dup);
    assert.equal(view.withMessage, [...uniq.values()].filter(Boolean).length);
    assert.equal(view.noMessage, [...uniq.values()].filter((m) => !m).length);
    assert.deepEqual(view.sample.map((x) => x.phone), [...uniq.keys()].slice(0, 5));
  });
}

test('pratinjau CSV: penanda kolom pesan dan header', () => {
  assert.deepEqual([P.previewCsv('nomor,pesan\n081111111111,a\n').hasMessageColumn, P.previewCsv('nomor,pesan\n081111111111,a\n').hasHeader], [true, true]);
  assert.deepEqual([P.previewCsv('081111111111,Ani\n').hasMessageColumn, P.previewCsv('081111111111,Ani\n').hasHeader], [false, false]);
});
