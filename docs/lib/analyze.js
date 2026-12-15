export const MAX_INPUT = 500_000;
export const TOKEN_NOTICE = "Claude'un gerçek token sayımı farklıdır; yalnızca önce-sonra karşılaştırması içindir.";

export function stats(text) {
  return {
    characters: text.length,
    words: (text.match(/\S+/gu) ?? []).length,
    lines: text ? text.split(/\r\n|\n|\r/u).length : 0,
    tokens: [Math.round(text.length / 4), Math.round(text.length / 2.5)],
  };
}

const privatePatterns = [
  ['E-posta', /[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~%-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})*\.[\p{L}]{2,63}/gu],
  ['IBAN', /(?<![\p{L}\p{N}])(?:[Tt][Rr]\d{2}(?:[ \t-]?\d){22}|[A-Za-z]{2}\d{2}(?:[A-Za-z0-9]{11,30}|(?:[ \t-][A-Za-z0-9]{4}){2,7}[ \t-][A-Za-z0-9]{1,4}))(?![\p{L}\p{N}])/gu],
  ['T.C. kimlik numarası adayı', /(?<![\p{L}\p{N}])\d{11}(?![\p{L}\p{N}])/gu],
  ['Telefon', /(?<![\p{L}\p{N}])(?:\+\d{1,3}[ .-]?(?:\(\d{2,4}\)|\d)(?:[ .-]?\d){6,13}|(?:0[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2})(?![\p{L}\p{N}])/gu],
];

// Öğrencilerin yapıştırdığı log ve kodlarda sık kalan sırlar. 1. grup varsa yalnızca o kısım maskelenir.
const secretPatterns = [
  ['Gizli anahtar / token', /(?<![\w-])(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abprs]-[A-Za-z0-9-]{10,}|eyJ[\w-]{10,}\.[\w-]{5,}\.[\w-]{3,})/gdu],
  ['Gizli anahtar / token', /\bBearer[ \t]+([A-Za-z0-9._~+/=-]{8,})/gdu],
  ['Parola veya anahtar değeri', /(?<![\p{L}\p{N}_])[\w-]{0,30}(?:api[_-]?key|secret|token|passw(?:or)?d|pwd|şifre|parola)(?:si|sı|[_-]?key)?["']?[ \t]*[:=][ \t]*["']?([^\s"',;]{4,})/gdiu],
  ['Bağlantı adresindeki parola', /[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]{1,64}:([^\s@/]{1,128})@/gdiu],
  ['Dosya yolundaki kullanıcı adı', /(?:\/home\/|\/Users\/|\b[A-Za-z]:\\Users\\)([^\\/\s]{1,64})/gdu],
];

export function personalData(text) {
  const matches = [];
  for (const [kind, pattern] of privatePatterns) {
    if (kind === 'E-posta' ? !text.includes('@') : !/[0-9]/u.test(text)) continue;
    for (const match of text.matchAll(pattern)) {
      matches.push({ kind, start: match.index, end: match.index + match[0].length, replacement: '[MASKELENDİ]' });
    }
  }
  for (const [kind, pattern] of secretPatterns) {
    for (const match of text.matchAll(pattern)) {
      const [start, end] = match.indices[1] ?? match.indices[0];
      if (/^(?:\*+|x+|\.{3}|<[^>]*>|\[MASKELENDİ\]|null|none|true|false|undefined|\\d+)$/iu.test(text.slice(start, end))) continue;
      matches.push({ kind, start, end, replacement: '[MASKELENDİ]' });
    }
  }
  const ordered = matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const ranges = [];
  for (const match of ordered) {
    const last = ranges.at(-1);
    if (last && match.start < last.end) last.end = Math.max(last.end, match.end);
    else ranges.push(match);
  }
  return ranges;
}

export function applyEdits(text, edits) {
  const parts = [];
  let cursor = 0;
  for (const { start, end, replacement } of edits) {
    parts.push(text.slice(cursor, start), replacement);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}

export function maskPersonalData(text) {
  return applyEdits(text, personalData(text));
}

function linesOf(text) {
  let offset = 0;
  return (text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/gu) ?? []).filter(Boolean).map(full => {
    const line = full.replace(/[\r\n]+$/u, '');
    const row = { line, start: offset, end: offset + line.length, next: offset + full.length, type: '' };
    offset = row.next;
    return row;
  });
}

const traceStart = /^\s*(?:Traceback\b|at\s+\S|File\s+["'][^"']+["'],\s+line\s+\d+)/u;
const traceError = /^\s*(?:[\w.]*?(?:Error|Exception|Failure)(?::|\s*$)|Caused by:)/u;
const traceMarker = /^\[… \d+ satır çıkarıldı\]$/u;

function classify(rows) {
  let fence;
  let pythonTrace = false;
  for (const row of rows) {
    const { line } = row;
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      row.type = marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()
        ? 'fence' : 'code';
      if (row.type === 'fence') fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker[1];
      row.type = 'fence';
      pythonTrace = false;
      continue;
    }
    if (traceStart.test(line) || traceMarker.test(line.trim())) {
      row.type = 'trace';
      if (/^\s*(?:Traceback|File\s)/u.test(line)) pythonTrace = true;
    } else if (pythonTrace && (/^[ \t]+\S/u.test(line) || traceError.test(line))) {
      row.type = 'trace';
      if (traceError.test(line)) pythonTrace = false;
    } else {
      pythonTrace = false;
      if (/^(?: {4}|\t)\s*\S/u.test(line)) row.type = 'code';
    }
  }
  // A fence may contain diagnostic output instead of source code.
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (row.type !== 'fence') continue;
    const start = index + 1;
    let end = start;
    while (rows[end]?.type === 'code') end++;
    if (end > start && (traceStart.test(rows[start].line) || traceError.test(rows[start].line))
      && rows.slice(start, end).some(item => traceStart.test(item.line))) {
      for (let position = start; position < end; position++) rows[position].type = 'trace';
    }
    index = end;
  }
  // Preserve whitespace-only lines between indented source lines.
  for (let index = 0; index < rows.length; index++) {
    if (rows[index].type !== 'code') continue;
    let end = index + 1;
    while (rows[end] && !rows[end].type && !rows[end].line.trim()) end++;
    if (rows[end]?.type === 'code') {
      for (let position = index + 1; position < end; position++) rows[position].type = 'code';
    }
    index = end - 1;
  }
}

function runs(rows, keyOf, visit) {
  for (let start = 0; start < rows.length;) {
    const key = keyOf(rows[start]);
    if (!key) {
      start++;
      continue;
    }
    let end = start + 1;
    while (end < rows.length && keyOf(rows[end]) === key) end++;
    visit(start, end, key);
    start = end;
  }
}

const labels = {
  duplicate: ['Yinelenen blok', 'İlk geçişi bırak, sonraki tekrarları çıkar.'],
  logs: ['Tekrarlayan log', 'İlk satırı ve tekrar sayısını bırak.'],
  trace: ['Uzun yığın izi', 'İlk hata satırı ve son 10 satırı yeter.'],
  code: ['Çok uzun kod', 'Yalnızca ilgili fonksiyonu ve hata mesajını gönder.'],
  data: ['Base64 / veri bloğu', 'Özetle ya da örnek birkaç satır ver.'],
  minified: ['Küçültülmüş JSON / CSS / JS', 'Özetle ya da örnek birkaç satır ver.'],
  table: ['Büyük tablo', 'Özetle ya da örnek birkaç satır ver.'],
  web: ['Bağlantı getirme', 'Web getirme kullanım sınırına sayılır; yalnızca gereken bölümü yapıştır.'],
  whitespace: ['Fazla boşluk', 'Boş satırları, satır sonu boşluklarını ve sekme dizilerini sıkıştır.'],
  unclear: ['Belirsiz istek', 'Ne istediğini tek cümleyle başa yaz.'],
};

export function excerpt(text) {
  return text.length > 200 ? text.slice(0, 199) + '…' : text;
}

// Emir kipi (tekil ve kibar çoğul: "açıkla", "açıklayın", "açıklayınız"), "-mak istiyorum" ve "yardım" kalıpları açık istek sayılır.
const imperative = /(?:^|[^\p{L}\p{N}_])(?:yaz|açıkla|düzelt|özetle|bul|karşılaştır|öner|çevir|hesapla|listele|oluştur|kontrol\s+et|getir|yap|anlat|ver|çöz|düzenle|yorumla|incele|değerlendir|tasarla|hazırla|öğret|göster|sırala|dönüştür|kısalt|genişlet|sadeleştir|iyileştir|analiz\s+et|test\s+et|tamamla|cevapla|yanıtla|tanımla|kodla|planla|ekle|çıkar|sil|seç|ayıkla|grupla|sınıflandır|puanla|değiştir|uyarla|tahmin\s+et|devam\s+et|örnekle)(?:[yn]?[ıiuü]n(?:[ıiuü]z)?)?(?=$|[^\p{L}\p{N}_])|(?:m[ae]k|m[ae]m)\s+(?:istiyorum|gerekiyor|lazım)|yardım\p{L}*|:\s*$/mu;
const politeRequest = /(?:^|[^\p{L}\p{N}_])[\p{L}]+(?:[ıiuüae]r|[ae]bilir)\s+m[ıiuü]s[ıiuü]n(?=$|[^\p{L}\p{N}_])/u;
const logPrefix = /^\s*(?:\[?\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d)?(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?)?|\[?\d\d:\d\d(?::\d\d)?|\[?(?:TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL|NOTICE)\b)/u;
const normalizeWhitespace = text => text.trim().replace(/\s+/gu, ' ');

export function inspect(text, { details = true } = {}) {
  if (text.length > MAX_INPUT) throw new RangeError('İstem en fazla 500.000 karakter olabilir.');
  const findings = [];
  const edits = { whitespace: [], duplicate: [], logs: [], trace: [], privacy: personalData(text) };
  const rows = linesOf(text);
  classify(rows);

  function flag(kind, start, end, gain = 0, suffix = '') {
    if (!details) return;
    const [title, advice] = labels[kind] ?? [suffix, 'Gizlilik için maskele.'];
    findings.push({
      kind, title: kind === 'logs' ? `${title} · aynı satır ×${suffix}` : title, advice,
      gain: kind === 'privacy' ? null : gain,
      quote: excerpt(text.slice(start, Math.min(end, start + 201))),
    });
  }

  function edit(kind, start, end, replacement, suffix) {
    edits[kind].push({ start, end, replacement });
    flag(kind, start, end, Math.max(0, end - start - replacement.length), suffix);
  }

  runs(rows, row => row.type === 'trace' && 'trace', (start, end) => {
    if (end - start <= 30 || rows.slice(start, end).some(row => traceMarker.test(row.line.trim()))) return;
    const firstRemoved = rows[start + 5];
    const lastRemoved = rows[end - 11];
    edit('trace', firstRemoved.start, lastRemoved.end, `[… ${end - start - 15} satır çıkarıldı]`);
  });
  runs(rows, row => row.type === 'code' && 'code', (start, end) => {
    if (end - start > 200) flag('code', rows[start].start, rows[end - 1].end, rows[end - 1].end - rows[start + 20].start);
  });
  runs(rows, row => {
    if (row.type && row.type !== 'code') return '';
    if (!logPrefix.test(row.line)) return '';
    return normalizeWhitespace(row.line.replace(/\d+(?:[.,]\d+)*/gu, '#'));
  }, (start, end) => {
    if (end - start < 5) return;
    edit('logs', rows[start + 1].start, rows[end - 1].end,
      `[önceki satır ${end - start - 1} kez daha tekrarlandı]`, end - start);
    for (let index = start; index < end; index++) if (!rows[index].type) rows[index].type = 'log';
  });

  const seenParagraphs = new Set();
  const seenLines = new Set();
  runs(rows, row => !row.type && row.line.trim() && 'paragraph', (start, end) => {
    const first = rows[start];
    const last = rows[end - 1];
    const normalized = normalizeWhitespace(text.slice(first.start, last.end));
    if (normalized.length >= 40 && seenParagraphs.has(normalized)) {
      edit('duplicate', first.start, last.next, '');
      return;
    }
    if (normalized.length >= 40) seenParagraphs.add(normalized);
    for (let index = start; index < end; index++) {
      const row = rows[index];
      const key = normalizeWhitespace(row.line);
      if (key.length < 40) continue;
      if (seenLines.has(key)) edit('duplicate', row.start, row.next, '');
      else seenLines.add(key);
    }
  });

  runs(rows, row => !row.type && !row.line.trim() && 'blank', (start, end) => {
    if (end - start < 3) return;
    // An initial blank run needs no separator. Else retain one blank line.
    const firstRemoved = rows[start === 0 ? start : start + 1];
    edit('whitespace', firstRemoved.start, rows[end - 1].next, '');
  });
  let whitespaceIndex = 0;
  const blankEdits = edits.whitespace.slice();
  for (const row of rows) {
    while (blankEdits[whitespaceIndex]?.end <= row.start) whitespaceIndex++;
    if (row.type === 'code' || row.type === 'fence' || row.type === 'trace' || blankEdits[whitespaceIndex]?.start <= row.start) continue;
    const replacement = row.line.trimEnd().replace(/\t{2,}/gu, ' ');
    if (replacement !== row.line) edit('whitespace', row.start, row.end, replacement);
  }
  edits.whitespace.sort((a, b) => a.start - b.start);

  if (details) {
    const lower = text.toLocaleLowerCase('tr');
    const requestsWeb = /(?:^|[^\p{L}])(?:oku|incele|özetle)(?:$|[^\p{L}])/u.test(lower);
    for (const row of rows) {
      const dataRuns = row.line.matchAll(/[A-Za-z0-9+/=]{200,}/gu);
      for (const match of dataRuns) {
        flag('data', row.start + match.index, row.start + match.index + match[0].length, match[0].length - 40);
      }
      if (row.line.length > 1000) {
        const line = row.line.trim();
        if (/^[{\[]/u.test(line) && /[:,"\]}]/u.test(line)
          || /[{};]/u.test(line) && /(?:=>|\b(?:const|let|var|function|return)\b|\{[ \t]*[\w-]+[ \t]*:|\)[ \t]*;)/u.test(line)) {
          flag('minified', row.start, row.end, row.line.length - 200);
        }
      }
      const linkRe = /https?:\/\/[^\s<>"']+/gu;
      if (requestsWeb) {
        for (const match of row.line.matchAll(linkRe)) flag('web', row.start + match.index, row.start + match.index + match[0].length);
      }
    }
    runs(rows, row => {
      if (/(?<!\|)\|(?!\|)/u.test(row.line)) return 'pipe';
      const firstComma = row.line.indexOf(',');
      if (firstComma <= 0 || firstComma >= row.line.length - 1) return '';
      if (!/[,;.!?]\s/u.test(row.line) || row.line.includes(',', firstComma + 1)
        || /^[ \t]*"/u.test(row.line) || /,\s*[-+]?\d/u.test(row.line)) return 'csv';
      return '';
    }, (start, end) => {
      if (end - start >= 50) flag('table', rows[start].start, rows[end - 1].end, rows[end - 1].end - rows[start + 3].start);
    });
    if (text.trim() && !text.includes('?')) {
      if (!imperative.test(lower) && !politeRequest.test(lower)) flag('unclear', 0, text.length);
    }
    for (const { start, end, kind } of edits.privacy) flag('privacy', start, end, 0, kind);
  }
  return { findings, edits };
}

export function analyze(text) {
  const { findings } = inspect(text);
  return { ...stats(text), findings };
}
