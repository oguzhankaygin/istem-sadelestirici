import { MAX_INPUT } from './analyze.js';

export const MAX_LIBRARY_BYTES = 1_000_000;
export const MAX_NAME = 100;
const schemaError = 'Kitaplık biçimi geçersiz. Sürüm ve kalıp alanlarını kontrol et.';

export function validTemplate(item) {
  return item && typeof item === 'object' && !Array.isArray(item)
    && typeof item.name === 'string' && item.name.trim() && item.name.length <= MAX_NAME
    && typeof item.text === 'string' && item.text.trim() && item.text.length <= MAX_INPUT;
}

export function serializeLibrary(templates) {
  if (!Array.isArray(templates) || !templates.every(validTemplate)) throw new TypeError(schemaError);
  const json = JSON.stringify({ version: 1, templates });
  if (new TextEncoder().encode(json).length > MAX_LIBRARY_BYTES) {
    throw new RangeError('Kitaplık en fazla 1 MB olabilir.');
  }
  return json;
}

export function parseLibrary(json) {
  if (json.length > MAX_LIBRARY_BYTES || new TextEncoder().encode(json).length > MAX_LIBRARY_BYTES) {
    throw new RangeError('Kitaplık en fazla 1 MB olabilir.');
  }
  let value;
  try { value = JSON.parse(json); } catch { throw new TypeError(schemaError); }
  if (value?.version !== 1 || !Array.isArray(value.templates) || !value.templates.every(validTemplate)) throw new TypeError(schemaError);
  return value.templates.map(({ name, text }) => ({ name, text }));
}
