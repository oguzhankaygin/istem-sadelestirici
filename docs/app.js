import { metinCoz, dosyalariBirlestir, BAYT_SINIRI } from './lib/dosya.js';
import { analyze, excerpt, stats, TOKEN_NOTICE } from './lib/analyze.js';
import { simplify, transformations } from './lib/simplify.js';
import { prepareClaude, parseClaudeReply } from './lib/claude.js';
import { MAX_LIBRARY_BYTES, parseLibrary, serializeLibrary } from './lib/library.js';
import { example } from './lib/example.js';

const byId = id => document.getElementById(id);
const format = new Intl.NumberFormat('tr-TR').format;
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const input = byId('input');
const output = byId('result');
const consent = byId('consent');
const status = byId('status');
const storageKey = 'istem-sadelestirici:kitaplik';
const consentKey = 'istem-sadelestirici:onay';
const pageSize = 30;
let statusTimer;
let copyRequest;
let findings = [];
let changes = [];
let templates = [];
let previousAnalysis;
let claudeRequest;

function notify(message) {
  clearTimeout(statusTimer);
  status.hidden = false;
  status.textContent = message;
  statusTimer = setTimeout(() => { status.hidden = true; }, 5500);
}

async function clipboard(text) {
  await navigator.clipboard.writeText(text);
}

async function copy(text) {
  const request = Symbol();
  copyRequest = request;
  byId('manual-copy').hidden = true;
  byId('copy-text').value = '';
  try {
    await clipboard(text);
    if (copyRequest === request) notify('Panoya kopyalandı.');
  } catch {
    if (copyRequest !== request) return;
    byId('manual-copy').hidden = false;
    const field = byId('copy-text');
    field.value = text;
    field.focus();
    field.select();
    notify('Panoya erişilemedi. Seçili metni elle kopyalayabilirsin.');
  }
}

const boxes = Object.entries(transformations).map(([kind, label]) => {
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.value = kind;
  // Dönüşümler muhafazakâr ve idempotent; öğrenci ilk analizde kazancı görsün diye hepsi varsayılan seçili.
  checkbox.checked = true;
  checkbox.addEventListener('change', runAnalysis);
  const wrapper = element('label', undefined, 'check');
  wrapper.append(checkbox, document.createTextNode(label));
  byId('options').append(wrapper);
  return checkbox;
});
document.querySelector('.token-notice').textContent = TOKEN_NOTICE;

function renderPage(listId, buttonId, items, render, reset = false) {
  const list = byId(listId);
  if (reset) list.replaceChildren();
  const start = list.children.length;
  list.append(...items.slice(start, start + pageSize).map(render));
  byId(buttonId).hidden = list.children.length >= items.length;
}

function findingItem(finding) {
  const item = element('li');
  const savings = finding.gain === null ? 'Gizlilik uyarısı'
    : finding.gain ? `Tahmini kazanım ${format(finding.gain)} karakter` : 'Tahmini kazanım belirlenemedi';
  item.append(element('strong', finding.title), element('p', savings, 'muted'),
    element('p', finding.advice), element('code', finding.quote, 'quote'));
  return item;
}

function changeItem(change) {
  const item = element('li');
  const removed = change.kind === 'privacy' ? 'Kişisel veri gizlendi' : excerpt(change.removed);
  item.append(element('strong', transformations[change.kind]),
    element('p', `Çıkarılan bölüm · ${format(change.removed.length)} karakter`, 'muted'),
    element('code', removed.trim() ? removed : '␣ (boşluk)', 'quote'));
  if (change.replacement.trim()) item.append(element('p', 'Yerine gelen metin'), element('code', excerpt(change.replacement), 'quote'));
  return item;
}

const formatRange = range => range.map(format).join('–');

function runAnalysis() {
  const text = input.value;
  if (!text.length) return;
  try {
    const analysis = previousAnalysis?.text === text ? previousAnalysis.analysis : analyze(text);
    previousAnalysis = { text, analysis };
    findings = analysis.findings;
    const selected = boxes.filter(box => box.checked).map(box => box.value);
    const result = simplify(text, selected);
    changes = result.changes;
    output.value = result.text;
    byId('analysis-output').hidden = false;
    byId('analysis-status').textContent = findings.length ? `${format(findings.length)} işaret bulundu.` : 'İsraf işareti bulunmadı.';
    for (const key of ['characters', 'words', 'lines']) byId(key).textContent = format(analysis[key]);
    byId('size').value = analysis.characters;
    byId('tokens').textContent = `Kaba token aralığı · ${formatRange(analysis.tokens)}`;
    renderPage('findings', 'more-findings', findings, findingItem, true);
    const after = stats(result.text);
    const difference = analysis.characters - after.characters;
    const delta = difference > 0 ? ` · ${format(difference)} karakter azaldı`
      : difference < 0 ? ` · ${format(-difference)} karakter arttı` : '';
    byId('comparison').textContent = `Önce ${format(analysis.characters)} karakter (${formatRange(analysis.tokens)}) · Sonra ${format(after.characters)} karakter (${formatRange(after.tokens)})${delta}. Parantezler kaba token aralığını gösterir.`;
    byId('changes-detail').hidden = !changes.length;
    byId('change-count').textContent = `Çıkarılan parçalar ve değişiklikler (${format(changes.length)})`;
    renderPage('changes', 'more-changes', changes, changeItem, true);
    byId('copy-result').disabled = byId('open-claude').disabled = !output.value.trim();
    syncLibraryControls();
  } catch (error) {
    byId('analysis-status').textContent = error.message;
  }
}

const filePicker = byId('open-files');
const fileStatus = byId('file-status');
let fileRequest = 0;

filePicker.addEventListener('change', async () => {
  const files = Array.from(filePicker.files);
  filePicker.value = '';
  if (!files.length) return;
  const request = ++fileRequest;
  fileStatus.textContent = '';
  if (input.value && !confirm('Seçilen dosyalar mevcut istemin yerini alacak. Devam edilsin mi?')) return;

  fileStatus.textContent = 'Dosyalar okunuyor…';
  const parts = [];
  const encodings = new Set();
  let kalan = BAYT_SINIRI;
  let kesilen = 0;
  let atlanan = 0;
  for (const file of files) {
    if (kalan <= 0) {
      atlanan++;
      continue;
    }
    const kesik = file.size > kalan;
    let buffer;
    try {
      buffer = await file.slice(0, kalan).arrayBuffer();
    } catch {
      if (request === fileRequest) fileStatus.textContent = 'Dosya okunamadı. Tekrar dene.';
      return;
    }
    if (request !== fileRequest) return;
    kalan -= buffer.byteLength;
    if (kesik) kesilen++;
    try {
      const { metin, kodlama } = metinCoz(new Uint8Array(buffer), { kesik });
      parts.push({ ad: file.name, metin });
      encodings.add(kodlama);
    } catch (error) {
      fileStatus.textContent = `${file.name}: ${error.message}`;
      return;
    }
  }
  const { metin, atilan } = dosyalariBirlestir(parts);
  input.value = metin;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  fileStatus.textContent = `${format(parts.length)} dosya açıldı. Analiz için “Analiz et” düğmesine bas.`
    + (encodings.has('windows-1254') ? ' Bazı dosyalar Windows Türkçe (windows-1254) kodlamasıyla okundu.' : '')
    + (atilan || kesilen || atlanan ? ' 500.000 karakter sınırı aşıldığı için metnin sonu atıldı.' : '')
    + (atlanan ? ` ${format(atlanan)} dosya hiç açılmadı.` : '');
});

function resetAnalysis() {
  fileRequest++;
  fileStatus.textContent = '';
  previousAnalysis = undefined;
  findings = [];
  changes = [];
  byId('input-length').textContent = `${format(input.value.length)} / 500.000 karakter`;
  byId('analysis-output').hidden = true;
  byId('analysis-status').textContent = input.value.length ? 'Güncel sonucu görmek için analiz et.' : 'İstemini yaz veya örneği doldur.';
  byId('comparison').textContent = 'Önizleme için istemini analiz et.';
  output.value = '';
  byId('findings').replaceChildren();
  byId('changes').replaceChildren();
  byId('changes-detail').hidden = true;
  byId('copy-result').disabled = byId('open-claude').disabled = true;
  syncLibraryControls();
}

input.addEventListener('input', resetAnalysis);
byId('analyze').addEventListener('click', runAnalysis);
byId('example').addEventListener('click', () => {
  input.value = example;
  resetAnalysis();
  runAnalysis();
});
byId('more-findings').addEventListener('click', () => renderPage('findings', 'more-findings', findings, findingItem));
byId('more-changes').addEventListener('click', () => renderPage('changes', 'more-changes', changes, changeItem));
byId('copy-result').addEventListener('click', () => copy(output.value));

byId('open-claude').addEventListener('click', async () => {
  const request = prepareClaude(output.value);
  claudeRequest = request;
  byId('validate-reply').disabled = false;
  byId('reply-output').hidden = true;
  byId('reply-status').textContent = '';
  byId('reply').value = '';
  byId('short-prompt').value = '';
  byId('reply-items').replaceChildren();
  byId('manual-claude').hidden = false;
  const field = byId('claude-prompt');
  field.value = request.prompt;
  try {
    await clipboard(request.prompt);
    if (claudeRequest !== request) return;
    window.open('https://claude.ai/new', '_blank', 'noopener');
    notify('Maskelenmiş istem panoya kopyalandı. Claude’a yapıştırabilirsin.');
  } catch {
    if (claudeRequest !== request) return;
    field.focus();
    field.select();
    notify('Panoya erişilemedi. Seçili istemi elle kopyalayıp Claude’da açabilirsin.');
  }
});

byId('reply-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!claudeRequest) return;
  const replyStatus = byId('reply-status');
  byId('reply-output').hidden = true;
  try {
    const result = parseClaudeReply(byId('reply').value, claudeRequest);
    replyStatus.textContent = `${format(result.dropped)} alıntı doğrulanamadığı için atıldı.`
      + (result.tooLong ? ' Uyarı. Claude’un kısa istemi kaynak istemden uzun.' : '');
    byId('short-prompt').value = result.shortPrompt;
    const items = result.removed.map(({ alinti, neden }) => {
      const item = element('li');
      item.append(element('p', neden), element('code', alinti, 'quote'));
      return item;
    });
    for (const question of result.questions) items.push(element('li', `Eksik bilgi sorusu · ${question}`));
    byId('reply-items').replaceChildren(...items);
    byId('reply-output').hidden = false;
  } catch (error) {
    replyStatus.textContent = error.message;
  }
});
byId('copy-reply').addEventListener('click', () => copy(byId('short-prompt').value));

function syncLibraryControls() {
  byId('save-template').disabled = !consent.checked || !output.value.trim();
  byId('import').disabled = !consent.checked;
  byId('export').disabled = !consent.checked || !templates.length;
}

function renderLibrary() {
  const list = byId('templates');
  list.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const template of templates) {
    const item = element('li');
    item.append(element('strong', template.name), element('p', excerpt(template.text), 'muted'));
    const actions = element('div', undefined, 'template-actions');
    for (const [label, action] of [
      ['Kopyala', () => copy(template.text)],
      ['Sil', () => {
        if (persistLibrary(templates.filter(entry => entry !== template))) notify('Kalıp silindi.');
      }],
    ]) {
      const button = element('button', label, 'secondary');
      button.type = 'button';
      button.setAttribute('aria-label', `${label} · ${template.name}`);
      button.addEventListener('click', action);
      actions.append(button);
    }
    item.append(actions);
    fragment.append(item);
  }
  list.append(fragment);
  syncLibraryControls();
}

function persistLibrary(entries) {
  if (!consent.checked) return false;
  try {
    localStorage.setItem(storageKey, serializeLibrary(entries));
    templates = entries;
    renderLibrary();
    return true;
  } catch (error) {
    notify(error.message);
    return false;
  }
}

function clearLibrary() {
  try {
    localStorage.removeItem(storageKey);
    localStorage.removeItem(consentKey);
    consent.checked = false;
    templates = [];
    renderLibrary();
    return true;
  } catch {
    notify('Tarayıcı kayıtları silinemedi. Tarayıcının site verisi ayarlarını kontrol et.');
    return false;
  }
}

try {
  consent.checked = localStorage.getItem(consentKey) === '1';
  if (consent.checked) {
    const saved = localStorage.getItem(storageKey);
    if (saved !== null) templates = parseLibrary(saved);
  }
} catch {
  notify('Kayıtlı kitaplık okunamadı.');
}
renderLibrary();

consent.addEventListener('change', () => {
  if (!consent.checked) {
    if (clearLibrary()) notify('Kayıtlı kalıplar silindi.');
  } else {
    try { localStorage.setItem(consentKey, '1'); }
    catch {
      consent.checked = false;
      notify('Tarayıcı yerel kayda izin vermiyor.');
    }
  }
  syncLibraryControls();
});

byId('save-form').addEventListener('submit', event => {
  event.preventDefault();
  const nameField = byId('template-name');
  const name = nameField.value.trim();
  if (!name || !output.value.trim()) return;
  if (persistLibrary([...templates, { name, text: output.value }])) {
    nameField.value = '';
    notify('Kalıp kaydedildi.');
  }
});

byId('import').addEventListener('change', async event => {
  const field = event.currentTarget;
  const [file] = field.files;
  field.value = '';
  if (!file || !consent.checked) return;
  try {
    if (file.size > MAX_LIBRARY_BYTES) throw new RangeError('JSON dosyası en fazla 1 MB olabilir.');
    const entries = parseLibrary(await file.text());
    if (persistLibrary([...templates, ...entries])) notify(`${format(entries.length)} kalıp içe aktarıldı.`);
  } catch (error) {
    notify(error.message);
  }
});

byId('export').addEventListener('click', () => {
  const file = new Blob([serializeLibrary(templates)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = element('a');
  link.href = url;
  link.download = 'istem-kitapligi.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

byId('delete-data').addEventListener('click', () => {
  if (!clearLibrary()) return;
  copyRequest = undefined;
  input.value = '';
  boxes.forEach(box => { box.checked = false; });
  for (const box of document.querySelectorAll('.checklist input')) box.checked = false;
  for (const id of ['template-name', 'claude-prompt', 'reply', 'short-prompt', 'copy-text']) byId(id).value = '';
  for (const id of ['manual-claude', 'reply-output', 'manual-copy']) byId(id).hidden = true;
  claudeRequest = undefined;
  byId('validate-reply').disabled = true;
  byId('reply-status').textContent = '';
  byId('reply-items').replaceChildren();
  resetAnalysis();
  notify('Verilerin bu sayfadan ve yerel kitaplıktan silindi.');
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    notify('Çevrimdışı önbellek kurulamadı. Sayfayı bağlantı varken yeniden açabilirsin.');
  });
}
