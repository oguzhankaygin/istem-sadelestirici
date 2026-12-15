import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, MAX_INPUT, stats } from '../docs/lib/analyze.js';
import { example } from '../docs/lib/example.js';

const findings = (kind, text) => analyze(text).findings.filter(item => item.kind === kind);
const paragraph = 'Bir okul projesinde elde edilen ölçümleri gruplayarak her sınıfı ayrı bir tabloda göster.';
const repeat = (count, callback) => Array.from({ length: count }, (_, index) => callback(index)).join('\n');

test('karakter, kelime, CRLF satır ve yuvarlanmış kaba aralık', () => {
  assert.deepEqual(stats('a bc\r\nd'), { characters: 7, words: 3, lines: 2, tokens: [2, 3] });
  assert.deepEqual(stats(''), { characters: 0, words: 0, lines: 0, tokens: [0, 0] });
  assert.deepEqual(stats('x'.repeat(500)).tokens, [125, 200]);
});

test('yinelenen paragraflar ve satırlar boşluk normalize edilerek bulunur', () => {
  const multi = 'Bir okul projesinde elde\nedilen ölçümleri grupla ve açıkla.';
  assert.equal(findings('duplicate', `${multi}\n\n${multi.replace('\n', '   ')}`).length, 1);
  const [hit] = findings('duplicate', `${paragraph}\n${paragraph.replace('okul projesinde', 'okul  projesinde')}`);
  assert.ok(hit.gain >= 40);
  assert.equal(findings('duplicate', 'kısa\n\nkısa').length, 0);
  assert.equal(findings('duplicate', `${paragraph}\n\n${paragraph.replace('ayrı', 'ortak')}`).length, 0);
});

test('log kuralı yalnızca en az beş ardışık, eşdeğer kayıt bulur', () => {
  const lines = repeat(5, index => `2026-11-30T20:30:0${index}Z WARN örnek ${index} bulundu`);
  assert.match(findings('logs', lines)[0].title, /×5/u);
  assert.equal(findings('logs', lines.replace('WARN örnek 2', 'ERROR örnek 2')).length, 0);
  assert.equal(findings('logs', lines.split('\n').slice(1).join('\n')).length, 0);
  assert.equal(findings('logs', repeat(5, index => `Öğrenci ${index} okula gitti.`)).length, 0);
});

test('yığın izi eşiği otuz satırdır', () => {
  const frames = count => repeat(count, index => `    at Main.run (main.js:${index}:12)`);
  assert.equal(findings('trace', frames(31)).length, 1);
  assert.equal(findings('trace', frames(30)).length, 0);
  assert.equal(findings('trace', frames(1)).length, 0);
  assert.equal(findings('trace', example).length, 1);
});

test('kod bloğu eşiği iki yüz satırdır ve girintili kod da tanınır', () => {
  const code = count => repeat(count, index => `    print(${index})`);
  assert.equal(findings('code', code(201)).length, 1);
  assert.equal(findings('code', `\`\`\`python\n${code(201)}\n\`\`\``).length, 1);
  assert.equal(findings('code', code(200)).length, 0);
  assert.equal(findings('code', '\`\`\`js\n    console.log("test");\n\`\`\`').length, 0);
});

test('Base64/veri işareti ve alıntının 200 karakter sınırı', () => {
  const value = 'Ab+/'.repeat(50);
  assert.equal(findings('data', value)[0].quote, value);
  assert.equal(findings('data', value.slice(1)).length, 0);
  const [hit] = findings('data', value + '==');
  assert.equal(hit.quote, value.slice(0, 199) + '…');
});

test('uzun tek satırlık JSON, CSS ve JS tanınır', () => {
  const examples = [
    JSON.stringify({ sample: 'örnek '.repeat(200) }),
    '.test{color:red;margin:0}'.repeat(50),
    'const x=()=>{return true;};'.repeat(50),
  ];
  for (const value of examples) assert.equal(findings('minified', value).length, 1);
  assert.equal(findings('minified', 'Bir okul projesi; '.repeat(70)).length, 0);
  assert.equal(findings('minified', '{"small":true}').length, 0);
});

test('büyük pipe ve CSV tabloları en az elli ardışık satır ister', () => {
  assert.equal(findings('table', repeat(50, index => `| k${index} | örnek |`)).length, 1);
  assert.equal(findings('table', repeat(50, index => `k${index}, örnek, veri`)).length, 1);
  assert.equal(findings('table', repeat(49, index => `k${index},örnek`)).length, 0);
  assert.equal(findings('table', repeat(50, () => 'Bugün ders var, yarın tatil.')).length, 0);
  assert.equal(findings('table', repeat(50, () => 'return left || right')).length, 0);
});

test('bağlantı ile okuma isteği birlikte aranır', () => {
  const url = 'https://ornek.example/makale';
  assert.equal(findings('web', `Şu bağlantıyı İNCELE.\n${url}`)[0].quote, url);
  assert.equal(findings('web', `Bu bir bağlantı. ${url}`).length, 0);
  assert.equal(findings('web', 'Bu bölümü oku.').length, 0);
  assert.equal(findings('web', `okul sayfam ${url}`).length, 0);
});

test('fazla boşluk türleri ve normal boşluklar', () => {
  for (const text of ['Açıkla\n\n\n\nsonra devam', 'Açıkla  ', 'Bunu\t\tdüzelt']) {
    assert.equal(findings('whitespace', text).length, 1);
  }
  assert.equal(findings('whitespace', 'Açıkla\n\nsonra devam\tve bitir').length, 0);
});

test('belirsiz istek, Türkçe İ/ı, soru ve rica biçimleri', () => {
  assert.equal(findings('unclear', 'Python okul projem.').length, 1);
  assert.equal(findings('unclear', 'Açıklama bölümünü yazmıştım.').length, 1);
  for (const text of ['Niçin?', 'KARŞILAŞTIR', 'LİSTELE', 'KONTROL ET', 'YAZAR MISIN', 'Açıklayabilir misin', 'DÜZELTİR MİSİN']) {
    assert.equal(findings('unclear', text).length, 0, text);
  }
});

test('kişisel veri uyarısı kazanım belirtmez', () => {
  const candidates = [
    ['E-posta', 'öğrenci@ornek.example'],
    ['Telefon', '+90 (500) 123 45 67'],
    ['Telefon', '0500 123 45 67'],
    ['T.C. kimlik numarası adayı', '11111111111'],
    ['IBAN', 'TR00 0000 0000 0000 0000 0000 00'],
  ];
  for (const [title, text] of candidates) {
    const [hit] = findings('privacy', text);
    assert.equal(hit.title, title);
    assert.equal(hit.quote, text);
    assert.equal(hit.gain, null);
  }
  assert.equal(findings('privacy', 'sürüm 2026.11.01, hata 404, kullanıcı @ogrenci').length, 0);
});

test('normal paragraf, kısa kod ve tek bir yığın satırı teknik işaret üretmez', () => {
  assert.deepEqual(analyze(paragraph).findings, []);
  const text = 'Bu sorunu açıkla.\n\`\`\`js\n    print(1)\n\`\`\`\n    at main.js:1';
  assert.deepEqual(analyze(text).findings, []);
});

test('500.000 karakter 1 saniyeden kısa sürede analiz edilir', t => {
  for (const seed of ['A', 'Örnek okul projesi satırı.\n']) {
    const text = seed.repeat(Math.ceil(MAX_INPUT / seed.length)).slice(0, MAX_INPUT);
    const start = performance.now();
    assert.equal(analyze(text).characters, MAX_INPUT);
    const elapsed = performance.now() - start;
    t.diagnostic(`${elapsed.toFixed(1)} ms`);
    assert.ok(elapsed < 1000);
  }
  assert.throws(() => analyze('x'.repeat(MAX_INPUT + 1)), RangeError);
});

test('belirsiz istek yalnızca istek kalıbı yoksa işaretlenir', () => {
  for (const clear of ['Bu paragrafı daha akıcı hale getir:\n\nDün kütüphaneye gittim.', 'Bu metni açıklayınız lütfen',
    'Ödevimi bitirmek istiyorum, bir plan', 'Kodda yardım lazım', 'Şu tabloyu kısalt']) {
    assert.ok(!analyze(clear).findings.some(item => item.kind === 'unclear'), clear);
  }
  assert.deepEqual(analyze('Termodinamiğin ikinci yasası entropi').findings.map(item => item.kind), ['unclear']);
});

test('loglardaki anahtar, parola ve kullanıcı adı maskelenir; kod adları dokunulmaz', async () => {
  const { maskPersonalData } = await import('../docs/lib/analyze.js');
  const cases = [
    ['export OPENAI_API_KEY=sk-proj-abc123def456ghi789', 'export OPENAI_API_KEY=[MASKELENDİ]'],
    ['Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc', 'Authorization: Bearer [MASKELENDİ]'],
    ['postgres://admin:Sifre123@localhost:5432/db', 'postgres://admin:[MASKELENDİ]@localhost:5432/db'],
    ['C:\\Users\\kurgu.ogrenci\\Desktop\\odev.py', 'C:\\Users\\[MASKELENDİ]\\Desktop\\odev.py'],
    ['/home/kurgu/proje/main.py', '/home/[MASKELENDİ]/proje/main.py'],
    ['Şifresi: kedi1234', 'Şifresi: [MASKELENDİ]'],
    ['SECRET_KEY = "django-insecure-abc"', 'SECRET_KEY = "[MASKELENDİ]"'],
    ['AKIAIOSFODNN7EXAMPLE', '[MASKELENDİ]'],
  ];
  for (const [input, output] of cases) assert.equal(maskPersonalData(input), output, input);
  for (const input of ['tokenizer = AutoTokenizer.from_pretrained(x)', 'max_tokens: 1024', 'DB_PASSWORD=****',
    'api_key: <ANAHTARINIZ>', 'passwordInput.value', 'https://example.com/path']) assert.equal(maskPersonalData(input), input, input);
});

test('gizli anahtar taraması büyük girdide hızlı kalır', async () => {
  const { personalData } = await import('../docs/lib/analyze.js');
  const started = performance.now();
  personalData('a'.repeat(250_000) + ' token_token_token'.repeat(10_000));
  assert.ok(performance.now() - started < 1000);
});
