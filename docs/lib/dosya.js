const LIMIT = 500_000;
// Bir UTF-16 birimi en fazla 4 UTF-8 baytına karşılık gelir; bundan fazlasını okumak boşa bellek harcar.
export const BAYT_SINIRI = LIMIT * 4;
// Sekme, satır sonu, sayfa sonu ve ANSI renk kodundaki ESC metin loglarında bulunur.
const METIN_KONTROLU = new Set([9, 10, 12, 13, 27]);

export function metinCoz(bytes, { kesik = false } = {}) {
  let kodlama = 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) kodlama = 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) kodlama = 'utf-16be';
  const bom = kodlama !== 'utf-8' || (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);

  if (kodlama === 'utf-8') {
    const sample = bytes.subarray(0, 8192);
    let kontrol = 0;
    for (const byte of sample) if (byte < 32 && !METIN_KONTROLU.has(byte)) kontrol++;
    if (kontrol > sample.length / 100) throw new Error('İkili dosya açılamaz. Bir metin dosyası seç.');
  }
  try {
    // Kesik okumada son karakter yarım kalabilir; stream kipi onu hata saymadan atar.
    return { metin: new TextDecoder(kodlama, { fatal: true }).decode(bytes, { stream: kesik }), kodlama };
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    if (bom) throw new Error('Dosyada bozuk karakterler var. Dosyayı UTF-8 olarak yeniden kaydedip dene.');
  }
  return { metin: new TextDecoder('windows-1254').decode(bytes), kodlama: 'windows-1254' };
}

export function dosyalariBirlestir(files) {
  let metin = '';
  let total = 0;
  for (const [index, file] of files.entries()) {
    const header = files.length > 1 ? `${index ? '\n' : ''}--- dosya: ${file.ad.replace(/[\r\n]/g, ' ')} ---\n` : '';
    const part = header + file.metin.replace(/\r\n?/g, '\n');
    total += part.length;
    metin += part.slice(0, LIMIT - metin.length);
  }
  // maxlength UTF-16 birimlerini sayar. Keserken yarım emoji bırakma.
  if (total > LIMIT && /[\uD800-\uDBFF]$/.test(metin)) metin = metin.slice(0, -1);
  return { metin, atilan: total - metin.length };
}
