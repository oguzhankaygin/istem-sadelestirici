import { test } from 'node:test';
import assert from 'node:assert/strict';
import { metinCoz, dosyalariBirlestir } from '../docs/lib/dosya.js';

test('UTF-8 metin BOM ile ve BOM olmadan okunur', () => {
  for (const prefix of ['', '\uFEFF']) {
    assert.deepEqual(metinCoz(new TextEncoder().encode(prefix + 'hata şğı')), {
      metin: 'hata şğı', kodlama: 'utf-8',
    });
  }
});

test('UTF-16 BOM bayt sırasını belirler ve NUL kontrolünü atlar', () => {
  assert.deepEqual(metinCoz(Uint8Array.of(255, 254, 65, 0, 95, 1)), { metin: 'Aş', kodlama: 'utf-16le' });
  assert.deepEqual(metinCoz(Uint8Array.of(254, 255, 0, 65, 1, 95)), { metin: 'Aş', kodlama: 'utf-16be' });
});

test('geçersiz UTF-8 Türkçe Windows kodlamasıyla okunur', () => {
  assert.deepEqual(metinCoz(Uint8Array.of(0xfe, 0xf0, 0xfd)), { metin: 'şğı', kodlama: 'windows-1254' });
});

test('yalnızca ilk 8 KiB içinde yüzde biri aşan NUL oranı reddedilir', () => {
  const bytes = new Uint8Array(10000);
  bytes.fill(65, 0, 8192);
  assert.doesNotThrow(() => metinCoz(bytes));
  bytes[0] = 0;
  assert.doesNotThrow(() => metinCoz(bytes.subarray(0, 100)));
  assert.throws(() => metinCoz(bytes.subarray(0, 99)), /İkili dosya/);
});

test('satır sonları normalleşir ve yalnızca çoklu seçimde başlık eklenir', () => {
  const first = { ad: 'log', metin: 'a\r\nb\rc' };
  assert.deepEqual(dosyalariBirlestir([first]), { metin: 'a\nb\nc', atilan: 0 });
  assert.deepEqual(dosyalariBirlestir([first, { ad: 'b.py', metin: 'd' }]), {
    metin: '--- dosya: log ---\na\nb\nc\n--- dosya: b.py ---\nd', atilan: 0,
  });
});

test('başlıklar dahil toplam sınır ve atılan karakter sayısı hesaplanır', () => {
  const metin = 'a'.repeat(500000);
  assert.deepEqual(dosyalariBirlestir([{ metin }]), { metin, atilan: 0 });
  const result = dosyalariBirlestir([{ ad: 'a', metin }, { ad: 'b', metin: 'xy' }]);
  assert.equal(result.metin.length, 500000);
  assert.equal(result.atilan, '--- dosya: a ---\n\n--- dosya: b ---\nxy'.length);
  assert.equal(dosyalariBirlestir([{ metin: metin.slice(1) + '😀' }]).metin.length, 499999);
});

test('NUL dışındaki kontrol baytları da ikili sayılır, sekme ve ANSI renkleri sayılmaz', () => {
  assert.throws(() => metinCoz(new Uint8Array(8192).fill(1)), /İkili dosya/);
  const log = new TextEncoder().encode('\x1b[31mHATA\x1b[0m\tsatır\f\r\n'.repeat(200));
  assert.equal(metinCoz(log).kodlama, 'utf-8');
});

test('BOM varken bozuk bayt sessizce yutulmaz', () => {
  assert.throws(() => metinCoz(Uint8Array.of(0xef, 0xbb, 0xbf, 0xc3)), /bozuk karakter/);
  assert.throws(() => metinCoz(Uint8Array.of(0xff, 0xfe, 0x41)), /bozuk karakter/);
});

test('kesik okumada yarım kalan son UTF-8 karakteri Windows kodlamasına düşürmez', () => {
  const bytes = new TextEncoder().encode('çalış');
  assert.deepEqual(metinCoz(bytes.subarray(0, bytes.length - 1), { kesik: true }), { metin: 'çalı', kodlama: 'utf-8' });
});
