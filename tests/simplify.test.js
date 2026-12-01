import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simplify, transformations } from '../docs/lib/simplify.js';
import { example } from '../docs/lib/example.js';

const fence = String.fromCharCode(96).repeat(3);
const paragraph = 'Okuldaki veri setini işle ve sonuçları sınıf düzeylerine göre göster.';
const cases = {
  whitespace: 'Açıkla   \n\n\n\nve\t\tbitir',
  duplicate: `${paragraph}\n\n${paragraph}\n\n${paragraph}`,
  logs: Array.from({ length: 7 }, (_, index) => `INFO 12:00:0${index} sorgu ${index} tamamlandı`).join('\n'),
  trace: Array.from({ length: 40 }, (_, index) => `  at Main.test (test.js:${index}:2)`).join('\n'),
  privacy: 'user@ornek.example, 11111111111, +90 500 123 45 67, TR00 0000 0000 0000 0000 0000 00',
};

for (const [kind, source] of Object.entries(cases)) {
  test(`${kind} seçilebilir ve ikinci uygulamada değişiklik üretmez`, () => {
    assert.deepEqual(simplify(source, []), { text: source, changes: [] });
    const result = simplify(source, [kind]);
    assert.notEqual(result.text, source);
    assert.ok(result.changes.every(change => change.kind === kind && source.includes(change.removed)));
    assert.deepEqual(simplify(result.text, [kind]), { text: result.text, changes: [] });
  });
}

test('boşluk sıkıştırma girintiyi, kod içi sekmeleri ve CRLF satır sonlarını korur', () => {
  const block = [fence + 'python', '    if True:  ', '\t\tprint(1)  ', '', '', '', '    pass', fence].join('\r\n');
  assert.equal(simplify('Açıkla \r\n' + block + '\r\nBitti  ', ['whitespace']).text, 'Açıkla\r\n' + block + '\r\nBitti');
  assert.equal(simplify('Kod:\n    a  \n\n    b  ', ['whitespace']).text, 'Kod:\n    a  \n\n    b  ');
  assert.equal(simplify(cases.whitespace, ['whitespace']).text, 'Açıkla\n\nve bitir');
});

test('yinelenen paragraflardan ilk geçiş olduğu gibi kalır', () => {
  const first = paragraph.replace('veri setini', 'veri   setini');
  assert.equal(simplify(`${first}\n\n${paragraph}\n\nKapanış`, ['duplicate']).text, `${first}\n\n\nKapanış`);
});

test('log daraltma ilk satırı ve ek tekrar sayısını korur', () => {
  const body = cases.logs.split('\n').join('\r\n');
  const source = fence + 'text\r\n' + body + '\r\n' + fence;
  assert.equal(simplify(source, ['logs']).text,
    fence + 'text\r\nINFO 12:00:00 sorgu 0 tamamlandı\r\n[önceki satır 6 kez daha tekrarlandı]\r\n' + fence);
});

test('stack kırpma ilk beş ve son on satırı doğru çıkarma sayısıyla korur', () => {
  const rows = cases.trace.split('\n');
  assert.deepEqual(simplify(cases.trace, ['trace']).text.split('\n'),
    [...rows.slice(0, 5), '[… 25 satır çıkarıldı]', ...rows.slice(-10)]);
});

test('maskeleme adayların tamamını değiştirir', () => {
  assert.equal(simplify(cases.privacy, ['privacy']).text, '[MASKELENDİ], [MASKELENDİ], [MASKELENDİ], [MASKELENDİ]');
});

test('örnek, seçimler bir arada uygulandığında kısalır ve kararlı kalır', () => {
  const selected = Object.keys(transformations);
  const result = simplify(example, selected);
  assert.ok(result.text.length < example.length / 2);
  assert.ok(result.text.includes('[… 45 satır çıkarıldı]'));
  assert.ok(result.text.includes('ValueError: ödev puanı boş'));
  assert.ok(result.text.includes('[önceki satır 14 kez daha tekrarlandı]'));
  assert.ok(!result.text.includes('ogrenci@ornek.example'));
  assert.deepEqual(simplify(result.text, selected), { text: result.text, changes: [] });
});
