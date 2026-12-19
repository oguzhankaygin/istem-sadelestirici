# Kota Dostu İstem Sadeleştirici

Öğrencilerin Claude’a göndermeden önce uzun logları, yinelenen metinleri ve gereksiz bağlamı fark edip ayıklayabileceği statik bir tarayıcı aracıdır.

[Tarayıcıda kullan](https://oguzhankaygin.github.io/istem-sadelestirici/)

## Kullanım

1. **Çevrimdışı kural modu.** İstemini yaz veya **Örnek doldur** düğmesini kullan. **Dosyadan aç** ile bir veya daha fazla metin, kod ya da log dosyasını doğrudan tarayıcıda açabilirsin. Analiz işaretlerini incele, istediğin sadeleştirmeleri işaretle, önce ve sonrayı karşılaştır, sonucu kopyala.
2. **Claude’da aç.** Araç maskelenmiş metinden bir kısaltma isteği hazırlar ve panoya kopyalar. Kendi hesabınla açılan sohbete yapıştır. Pano erişimi yoksa hazırlanmış istemi elle kopyala. Bu işlemin Claude’da bir mesaj harcadığını göz önünde bulundur.
3. **Claude’un yanıtını yapıştır.** Dönen JSON’u bu sayfaya yapıştırıp doğrula. Araç kaynak metinde birebir bulunmayan alıntıları atar ve kısa istemin kaynak uzunluğunu aştığı durumlarda uyarır.

Onay verirsen kalıplarına ad verebilir, bunları yerel kitaplıktan kopyalayabilir, silebilir ve JSON olarak içe veya dışa aktarabilirsin. Kullanım rehberinde Claude Yardım Merkezi kaynakları ve gönderim öncesi kontrol listesi bulunur.

## Gizlilik

Analiz, maskeleme ve yanıt doğrulama tarayıcıda çalışır. Maskeleme e-posta, telefon, IBAN ve T.C. kimlik numarası adaylarının yanında loglarda kalan API anahtarlarını, tokenları, parolaları, bağlantı adresindeki parolayı ve dosya yolundaki kullanıcı adını da yakalar; yine de göndermeden önce metni kendin gözden geçir. İstemler otomatik gönderilmez. Yalnızca onayla yerel kitaplık ve onay tercihi kaydedilir. **Verilerimi sil** düğmesi yerel kayıtları ve açık sayfadaki metinleri temizler. Pano ve dışa aktardığın JSON dosyaları tarayıcıdaki kitaplıktan ayrı tutulur.

## Yerel çalıştırma

```sh
python3 -m http.server -d docs
```

Tarayıcıda `http://localhost:8000` adresini aç. GitHub Pages için yayın klasörü `docs/` dizinidir. Uygulama ilk başarılı önbelleklemeden sonra çevrimdışı açılabilir.

## Testler

```sh
npm test
for file in docs/*.js docs/lib/*.js; do node --check "$file" || exit; done
```

## Sınırlamalar

İstem sınırı 500.000 karakter, yanıt sınırı 100.000 karakter ve kitaplık JSON sınırı 1 MB’dir. Kaba token aralığı karakter sayısından hesaplanır. Claude’un gerçek token sayımı farklıdır ve araç kullanım kotası hesaplamaz. Kurallar yaklaşık eşleşmelere dayanır. Otomatik sadeleştirmeleri ve maskelenmiş metni göndermeden önce gözden geçir.

## Gerekli bilgiler

Yok.
