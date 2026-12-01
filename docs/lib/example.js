const paragraph = 'Python okul projemde ödev listesini işlerken program duruyor. Sorun yalnızca boş bir satır içeren dosyayı açtığımda ortaya çıkıyor.';
const logs = Array.from({ length: 15 }, (_, index) =>
  `2026-11-30 09:00:${String(index).padStart(2, '0')} WARN satır ${index + 1} boş bulundu`);
const trace = [
  'Traceback (most recent call last):',
  ...Array.from({ length: 29 }, (_, index) => [
    `  File "okul/odevler.py", line ${index + 10}, in adim_${index + 1}`,
    '    sonraki_adimi_calistir()',
  ]).flat(),
  'ValueError: ödev puanı boş',
];

export const example = [
  'Bu ValueError hatasının nedenini açıkla ve en küçük düzeltmeyi öner.',
  paragraph,
  ['```text', ...logs, '```'].join('\n'),
  ['```text', ...trace, '```'].join('\n'),
  paragraph,
  'Ayrıca şu linki oku: https://ornek.example/makale',
  'Örnek iletişim adresim ogrenci@ornek.example.',
].join('\n\n');
