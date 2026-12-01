import { applyEdits, inspect } from './analyze.js';

export const transformations = {
  whitespace: 'Fazla boşlukları sıkıştır',
  duplicate: 'Yinelenen blokları kaldır',
  logs: 'Tekrarlayan logları daralt',
  trace: 'Uzun yığın izlerini kırp',
  privacy: 'Kişisel verileri maskele',
};

export function simplify(text, selected) {
  const changes = [];
  // Resolve ranges again after each selected operation so overlapping edits stay consistent.
  for (const kind of ['whitespace', 'logs', 'trace', 'duplicate', 'privacy']) {
    if (!selected.includes(kind)) continue;
    let edits = inspect(text, { details: false }).edits[kind];
    while (edits.length) {
      for (const { start, end, replacement } of edits) {
        changes.push({ kind, removed: text.slice(start, end), replacement });
      }
      text = applyEdits(text, edits);
      if (kind !== 'duplicate') break;
      edits = inspect(text, { details: false }).edits[kind];
    }
  }
  return { text, changes };
}
