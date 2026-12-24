# Tuhalf Print

Shopify siparişlerinin baskı dosyalarını indirir, rulo sayfalara dizer, Photoshop ile PSD oluşturup basar.

## Personel için kullanım
1. **Tuhalf Print**'i aç (bilgisayar açılınca kendiliğinden de başlar, saatin yanındaki simgede durur).
2. Sol panel **Siparişler**: yeni siparişler 30 dakikada bir kendiliğinden iner.
3. Sağ panel **Baskı** → **Sıradaki yerleşim**: inen dosyaların rulo üzerindeki dizilimi.
4. **Sayfaları hazırla** → Photoshop arka planda PSD sayfaları oluşturur.
5. **Hazır sayfalar** → her sayfada **Print** (veya **Basılmamışları bas**). Photoshop, en son kullanılan yazdırma ayarlarıyla basar.

> İlk kurulumda Photoshop'ta bir sayfayı **Dosya > Yazdır** ile elle bir kez bas (yazıcı: Canon GP-2600S, 609,6 mm rulo, %100 ölçek, üst/alt boşlukları basma). Photoshop bu ayarları hatırlar; Print butonu hep bunları kullanır.

## Ekranlar
Soldaki tek menü: **Bugün** (günün işleri 1→4 ve uyarılar), **Baskı sırası**, **Hazır sayfalar**, **Siparişler**, **Paketleme**, **Kargo fişleri**, **Sorunlu siparişler**, **Adres hataları**, **Tercihler**. Bir bağlantı eksikse Bugün ekranında kurulum listesi ve “Ayar dosyasını içe aktar” butonu çıkar.

## Kurallar
- Sayfa (canvas) her zaman **609,6 x 720,01 mm**. Kenar boşluğu 3 mm. Yan yana ya da üst üste gelen tasarımlar arasında **her zaman en az 1 mm** boşluk bırakılır (ayara 0 yazılsa bile).
- Siparişler eskiden yeniye dizilir. Tüm ebatlar gerekirse 90° döner. Örneğin tek başına basılan 30x42 yatay yerleşir. Hiç dönmemesi gereken ebat varsa Ayarlar > Baskı'ya yazılır.
- Tasarımlar sayfa genişliğini dolduran satırlar halinde dizilir (ör. 30x42 + yanında 2 × 15x21 ve yatay 21x30).
- Tam satır oluşturamayan **fazla tasarım bekletilir** ve sonra gelen siparişlerin yanına dizilir. **"Bekleyenleri de diz"** seçilirse hepsi hemen dizilir.
- **Not kartı (1.18):** teşekkür kartının yerini aldı. Müşterinin notu (hediye mesajı vb.) çerçeveli, şık bir karta dönüşür: 10 × 15 cm (1.22’den beri 10 × 10), siparişin tasarımlarıyla birlikte sayfaya dizilir (posteriyle aynı yazıcıda), kesilip pakete konur. **Tasarımları diz › Not kartı** düğmesinden ya da sipariş detayındaki **Not kartı hazırla**'dan açılır; Shopify'daki müşteri notu öneri olarak gelir, yapıştırılabilir ya da elle yazılabilir, önizleme canlıdır. Yazı karta sığacak en büyük boyda dizilir; sığmayacak kadar uzunsa kaydedilmez. Kart `NNNN-10x15-NotKarti.png` adıyla siparişin klasörüne yazılır; iptal edilen siparişte silinir, bekletilen siparişle bekler. Ürün sayılmaz: parça sayısına, çerçeve rengine girmez, altına kod basılmaz; Paketleme ekranı “Not kartı var” diye hatırlatır. Müşteri notu olan sıradaki siparişler “Tasarımları diz” ekranında listelenir.
- **Sayfaları hazırla** ile oluşan PSD'ler Photoshop'ta açık kalır, operatör kontrol eder. Baskı yalnızca uygulamadaki **Print** ile alınır. Açık sayfada düzeltme yapıldıysa önce kaydedilip öyle basılır.
- Basılan sayfadaki siparişler, Siparişler listesinde yeşil **Basıldı** olur. Photoshop'tan elle basılan sayfa, sayfa kartındaki **Basıldı** butonuyla işaretlenir.
- 18:00'den sonra inenler ertesi günün klasörüne yazılır.
- **Hazır sayfalar**'da her sayfa için **Photoshop'ta aç** butonu PSD'yi doğrudan Photoshop'ta açar.
- **Ödemesi beklenen havale siparişleri basılmaz.** Shopify'da ödeme durumu “Ödenmedi”, kargo “Standart” ve ödeme yöntemi kapıda ödeme değilse sipariş havale sayılır. Dosyası iner ama dizilmez, “Ödeme bekleniyor” alanında durur, “Bekleyenleri de diz” ile de basılmaz. Operatör Shopify'da siparişi “Ödendi” yapınca bir sonraki kontrolde (veya **Şimdi kontrol et** ile) baskı sırasına girer. İptal ya da iade edilen siparişler de basılmaz. Böyle bir sipariş hazırlanmış bir sayfadaysa o sayfa Print ile basılmaz, uyarı verilir.
- **Siparişler sayfası** (üst menü > Siparişler): son 14 günün siparişleri; müşteri, şehir, ödeme durumu (kapıda ödeme / havale), kargo yöntemi ve durumu, tutar, baskı dosyaları ve baskı durumu. Arama ve filtre var. Müşteri adı için Shopify uygulamasında “korunan müşteri verisi” izni gerekir; izin yoksa o sütun boş kalır.
- Yeni sipariş inince **Siparişler** menüsünde ve panelde yeşil nokta yanar; Siparişler sayfası açılınca söner.
- **Dosyaları resetle** (Tercihler > Sıfırlama): programın oluşturduğu sipariş klasörlerini (indirilenler, _Dizildi, _Sayfalar) onay sorduktan sonra **kalıcı olarak siler**, indirme ve baskı geçmişini sıfırlar. Sonrasında eski siparişler otomatik inmez; **Yeniden indir** ile istenen siparişten itibaren temiz başlanır.
- **Kargo fişleri** (üst menü > Kargo fişleri): iki sekme.
  - **Kapıda ödeme (DHL):** Kapıda ödeme siparişleri, tuhalf etiket sunucusundan (Cloudflare `tuhalf-etiket`) gelir. **Bas** dediğinde sunucu siparişi DHL'e kaydeder ve 100×100 fişi verir; fiş etiket yazıcısına basılır. Bu, Shopify yöneticisindeki “DHL Kapıda Ödeme Etiketi” ile aynı iştir.
  - **Geliver:** Geliver'de etiketi alınmış (kod alınmış) gönderilerin fişleri buradan basılır. “Teklif alındı” durumundakiler için önce Geliver'de teklif kabul edilmelidir. Kapıda ödeme siparişleri Geliver listesinde gösterilmez.
  - Basılanlar “Basıldı” olur, ↺ ile geri alınır. Fişler Tercihler > Kargo fişleri'nde seçilen yazıcıya 100×100 mm, kenar boşluksuz basılır.
- **Adres hataları** (üst menü > Adres hataları): kargo fişi alınamayan siparişler (DHL: il/ilçe bulunamadı, telefon geçersiz; Geliver: gönderi hatası, eksik il/ilçe) ayrı ekranda durur. **Shopify'da düzelt** siparişi açar. Kapıda ödeme siparişleri Shopify'da düzeltilip **Yenile** denince listeden düşer. Geliver gönderilerinde adres Geliver'de ayrıca kayıtlıdır ve Shopify'dan kendiliğinden güncellenmez: Shopify'da düzeltip **Yenile** deyince satırda yeşil “Shopify'da düzeltilmiş” yazar, **Geliver'e aktar** ile Geliver'deki gönderi düzeltilir. Aktarmadan önce yazılacak adres onaya gelir. Müşteri ili yanlış seçip adrese doğrusunu yazdıysa (ör. İl: Afyonkarahisar, adres: Fatih İstanbul) adresteki il/ilçe kullanılır ve uyarı gösterilir.
- **Kargo fişi basma:** “Bas / Tekrar bas” önce **önizleme penceresi** açar: fişler ekranda görünür, yazıcı (ZJ-9210 kendiliğinden seçilir) ve kağıt seçilir, **Yazdır** ile basılır. Geliver fişleri 100×130 mm gelir; 100×100 kağıda küçültülerek sığdırılır (istenirse “Kağıt”tan fişin kendi ölçüsü seçilir). Sessiz baskı olmazsa “Yazdırma penceresiyle…” Windows penceresini açar. Seçilen yazıcı ve kağıt hatırlanır.
- **Eski fişler:** “Tümü / eski fişler” sekmesinde kargoya verilmiş siparişler de seçilip tekrar basılabilir (Geliver: ücretsiz; DHL: kayıtlı siparişte yeni kayıt açılmaz). Sağdaki listeden 14/30/60/90 gün seçilir. DHL'e henüz kayıtlı olmayan kapıda ödeme siparişi seçildiğinde önce “DHL'e kaydedilecek” onayı sorulur.
- **Geliver “Teklif bekleyen”:** Her gönderide Shopify ödeme durumu görünür. Havalesi gelmemiş sipariş kırmızı satırla “Havale gelmeden kargo SATIN ALMAYIN” diye işaretlenir ve satın alma düğmesi çıkmaz. Ödemesi alınmış (ör. PayTR) siparişte **HepsiJet ile satın al** düğmesi vardır: tutar ve bakiye onaya gelir, onaylanınca etiket alınır ve fiş önizlemesi açılır. Program satın almadan hemen önce Shopify'dan ödemeyi tekrar kontrol eder.
- **Geliver bakiyesi** Geliver kartının içinde görünür. Geliver anahtarı bakiyeye izin vermediği için bakiye Geliver panelinin Ödemeler sayfasından okunur: her bilgisayarda bir kez kartta “Giriş yap”a basıp Geliver'e giriş yapılır, oturum hatırlanır. Bakiye (≈ kaç kargo gönderilebileceğiyle; HepsiJet ortalaması 167,19 ₺ KDV dahil). 500 ₺'nin altına düşünce “Bakiye ekle” uyarısı çıkar.
- **Deneme fişi** (Kargo fişleri ekranı): kargo firmasına hiçbir şey göndermeden önizleme penceresinde örnek 100×100 fiş açar; yazıcıyı ve ölçüyü denemek içindir.
- **Dosyaları resetle** BASKI klasörünün kendisini silmez, sadece içindeki sipariş klasörlerini siler.
- **Ayar dosyası** (Tercihler > Kargo fişleri): bir bilgisayarda “Dışa aktar”, diğerlerinde “İçe aktar” ile tüm bilgisayarlar aynı ayarlarla kurulur. Dosyada anahtarlar var; paylaşmayın, iş bitince silin.
- **Yeni bilgisayara kurulum / sıfırlama:** Tercihler > Sıfırlama'da sipariş numarasını girip **Yeniden indir** de. O sipariş ve sonrasındaki baskı dosyaları tekrar iner (son 120 gün). Klasörde zaten olan dosyalar tekrar inmez.
- **Kargo fişleri listesi (1.17):** tek liste, iki görünüm. **Gönderilmedi** (her açılışta bu gelir): kargoya henüz verilmemiş siparişler, en eskisi en üstte; ödemesi beklenen havale siparişleri listenin sonunda ayrı başlık altında durur. **Tümü**: gönderilenler dahil son 14 gün (Tercihler'den 60 güne kadar), en yenisi üstte. Gün filtresi yoktur.
- **Kargo fişi yazdırılmış sipariş yeniden basılmasın (1.17):** Tasarım basılınca fişi peşine yazdırıldığı için, fişi yazdırılmış (ya da paketlenmiş) ama tasarımı hâlâ dizilecekler arasında duran sipariş büyük olasılıkla daha önce basılmıştır (mesaide Photoshop'tan, ya da dosyalar sıfırlanıp yeniden indirilmeden önce). Program bunları kendiliğinden çıkarmaz, sorar: “Tasarımları diz” ekranının üstünde listelenir (dosyası fişten sonra inenler seçili gelir), “Sayfaları hazırla” ve “Print” öncesinde onay ister. “Basıldı” denenler dizilmez ve “Baskı al › Basılanlar”da **Elle** sayfası olarak görünür; “Basılmadı” denenler bir daha sorulmaz. **Yeniden indir**'de “Sadece hazırlanmamış siparişler” seçiliyken gönderilmiş ve fişi yazdırılmış siparişler inmez. Fişi az önce (3 saat içinde) yazdırılan ve dosyası daha önce inmiş sipariş sorulmaz (önce fiş, sonra baskı sırası). Geliver panelinden yazdırılan fişi program her zaman göremez; o siparişler “Elle bastığınız sipariş var mı?” kutusundan (numara yazarak ya da **Listeden seç** ile) işaretlenir.
- **Paketlenen sipariş bitmiş sayılır (1.19):** Paketleme ekranında “paketlendi” olan siparişin tasarımı, Shopify'da “Gönderildi” olan sipariş gibi **dizilmez** ve **Yeniden indir**'de (“Sadece hazırlanmamış siparişler” seçiliyken) **inmez**; sorulmaz da. “Tasarımları diz” özetinde “paketlenmiş N sipariş dizilmedi” diye görünür (üzerine gelince numaralar). Paketleme'de **Geri al** denirse tasarım kendiliğinden sıraya döner. Paketlendikten sonra tasarımı Teeinblue'da düzeltilen ya da sipariş detayından bilerek yeniden indirilen sipariş yeniden dizilir. Hazır ama “basıldı” işaretlenmemiş bir sayfanın siparişleri paketlenmişse sayfa kartı ve Print bunu söyler. Paketleme listeleri sipariş numarasına göre sıralıdır; “Sipariş” ve “Paketlendi/Basıldı” başlıklarına tıklanarak sıra değiştirilir.
- **Numarayla indir / tekrar baskı (1.20):** **Tasarımları diz** ekranındaki **Numarayla indir** düğmesi sayfanın altındaki kutuya götürür; kutuya sipariş numaraları yazılır (ör. `3155, 3215`); o siparişlerin tasarımı, “Yeniden indir”deki başlangıç numarasına ya da kargo fişi durumuna bakılmadan iner ve dizilecek tasarımlara girer. Dosya, siparişin geldiği günün klasörüne iner; sırada bekleyen dosya yenilenir (ikinci kopya oluşmaz), hazırlanmış ama basılmamış bir sayfada duran tasarıma dokunulmaz (hangi sayfada beklediği yazılır). Tasarım daha önce **basılmışsa** önce sorulur (müşteri adı, ölçü ve durumla birlikte): yanlış yazılan numara boş yere basılmasın. Sipariş **gönderilmiş ya da paketlenmişse** bu bir **tekrar baskı**dır (ürün kırık gitti, kargo kayboldu): sayfada mor “Tekrar” etiketiyle görünür, baskı altı kodunda sipariş numarasının yanına **TEKRAR** yazılır, Paketleme ekranı “zaten gönderildi / paketlendi” diye durdurmaz, uyarıp onay ister. Gönderilmiş siparişte ilk gönderinin kargo fişi yeniden yazdırılmaz; yeni gönderinin fişi ayrıca hazırlanır. Tekrar baskı yeniden paketlenince (en geç 14 gün sonra) kapanır. İptal edilen ya da Shopify'da bulunamayan numara indirilmez, nedeni numaranın yanında yazar.
- **Not kartı küçüldü, boşluğa diziliyor (1.22):** kart artık **10 × 10 cm** (eskiden 10 × 15) ve dış kenarında kesim yerini gösteren ince, gri bir kontur var. Kartlar posterlerden **sonra** yerleşir: önce sayfanın zaten basılacak kısmındaki boş aralığa (tek kalan 30x42’nin yanı, 15x21 / 21x30’ların yanı, 4600S’te 50x70’lerin yanındaki ~11 cm’lik şerit) girer ve ruloyu uzatmaz; kendi siparişinin sayfası önce denenir. Boşluk yoksa bir sayfanın altına eklenir (rulo 10 cm uzar), aynı şeride başka kartlar da girer. Posterlerin dizimi kart yokmuş gibi kalır. Eski sürümde kaydedilmiş 10 × 15 kartlar kart olarak tanınır ve kendi ebadında basılır; güncellenirse 10 × 10 olur.
- **Silinen siparişler (1.21.2):** Shopify’dan **silinen** bir siparişin Geliver’deki gönderisi duruyordu; “Adres hataları”nda ve “Kargo fişleri › Gönderilmedi”de görünmeye devam ediyordu (“Shopify adresi okunamadı”). Artık program Shopify’a sorar: sipariş silinmişse, kargosu alınmamış gönderisi adres hatalarından, kargo listesinden ve sayımlardan çıkar; **iptal edilmiş** siparişin adres hatası da gösterilmez. Shopify’a sorulamıyorsa ya da gönderi başka bir kaynaktan (pazaryeri) geliyorsa hiçbir şey gizlenmez. Silinmiş siparişe kargo satın alınmaz (eski ödeme bilgisi “ödendi” olsa bile). Geliver panelindeki gönderiye dokunulmaz; orada durmaya devam eder.
- **Kargo satın alma hatası düzeltildi (1.21.1):** 1.16.0–1.21.0 arasında programdan yapılan her HepsiJet alımında (Paketleme’de “Kargoyu al…”, Kargo fişlerinde “HepsiJet ile al” ve toplu alım) alım **gerçekleşiyor** ama ekran “İşlem tamamlanamadı” (`Cannot set properties of null (setting 'at')` ya da `Cannot create property 'at' on number`) diyordu; fiş yazdırılmıyor, paket işaretlenmiyordu. Artık alımdan sonraki kayıt adımları alımı hatalı gösteremez. Kargosu zaten alınmış bir gönderide “satın al”a basılırsa yeniden alınmaz, hata da vermez: doğrudan fişi yazdırılır (eski sürümde yarım kalan siparişler böyle tamamlanır).
- **Kargo fişlerinde arama (1.21):** “Gönderilmedi / Tümü” seçiminin yanındaki kutuya sipariş numarası (ör. `3155`) ya da alıcı adı yazılır. Arama, seçili sekmeye ve “Gönderilmedi / Tümü” seçimine bakmadan **bütün kargolarda** yapılır (aranan sipariş gönderilmiş olabilir); tam tutan numara en üstte çıkar. Kutuyu temizlemek ya da seçime / sekmeye basmak listeyi eski haline döndürür. Yalnızca listede duran günler aranır (Tercihler › Kargo fişleri › “Kaç günlük gönderi gösterilsin”, 14–60 gün).
- **Baskı al: basılmamış sayfaların hepsi görünür (1.20.1):** liste en yeni 40 sayfayla sınırlıydı; tek seferde 40'tan fazla sayfa hazırlanınca (ör. Sayfa-02 … Sayfa-70) eski numaralılar listede görünmüyordu. Artık basılmamış sayfaların tamamı listelenir; “Basılanlar”da en son basılan 80 sayfa durur. Bugün ekranındaki “hazır sayfa” sayısı ve iptal / ödeme kontrolü de bütün basılmamış sayfalara bakar.
- **Güncelleme kendiliğinden kurulur (1.18):** yeni sürüm indirildikten sonra bilgisayar 5 dakika kullanılmazsa ve iş (baskı, kontrol, açık fiş penceresi) yoksa program kapanıp yeni sürümle açılır. Tercihler > Uygulama'daki “Yeni sürümü kendiliğinden kur” ile kapatılabilir. Güncelleme saatte bir kontrol edilir.
- Klasörler: `Masaüstü\BASKI\GG-AA-YY-SIPARISLER\`: `_Dizildi` (dizilen kaynaklar), `_Sayfalar` (PSD sayfalar).

## Derleme (geliştirici)
```
npm install
npm test            # 69 test: adlandırma, yerleşim, klasörler, Shopify (sahte sunucu), baskı altı kodu, paketleme
npm start           # geliştirme modunda aç
python3 test/gorsel/veri.py && npx electron test/gorsel/ana.js   # görsel deneme: sahte verilerle Paketleme ekranının tüm durumlarını dener, ekran resimlerini geçici klasöre yazar (gerçek servislere bağlanmaz)
npm run dist:win    # dist/Tuhalf-Print-Kurulum-1.1.0.exe
npm run dist:mac    # dist/Tuhalf-Print-1.1.0-mac.dmg (Mac'te)
```
## Güncellemeler
Program açılışta ve 4 saatte bir GitHub Releases'ta yeni sürüm arar. Yeni sürüm bulunca arka planda indirir, üst çubukta **"vX.Y.Z hazır · Güncelle"** butonu çıkar. **Ayarlar > Uygulama** bölümünde sürüm numarası, **Güncellemeleri kontrol et** ve **Yeniden başlat ve güncelle** butonları var. Tepsi menüsünde de **Güncellemeleri kontrol et** bulunur. Photoshop işi sürerken kurulum başlamaz. Program kapanırken indirilmiş güncelleme varsa o da kurulur.

**Yeni sürüm yayınlamak için:**
1. `package.json` içindeki `"version"` değerini artır (ör. `1.0.1`).
2. Değişikliği GitHub'a gönder (`git commit -am "v1.1.1"` ve `git push`).
3. GitHub'da **Actions > Derle ve yayınla > Run workflow** de (ya da `git tag v1.1.1` ve `git push --tags`). Windows kurulumu derlenip `v1.1.1` adlı Release olarak yayınlanır (5-10 dk).

Elle yayınlamak için: `GH_TOKEN=<token> npm run release:win`

Depo: https://github.com/tuhalfcom/tuhalf-print. Adres `package.json > build.publish` (`owner` / `repo`) ve `repository` alanlarında. Depo farklıysa ikisini de değiştir.
Güncelleme kontrolünün şifresiz çalışması için Releases'ın bulunduğu depo **herkese açık** olmalı. Kaynak kod gizli kalacaksa kodu özel bir depoda tut, `publish` ayarını sadece sürümlerin yüklendiği ayrı ve herkese açık bir depoya (ör. `tuhalf-print-surumler`) yönlendir.
Mac sürümü imzasız olduğu için kendini güncelleyemez; Mac'te buton indirme sayfasını açar.

Ayarlar ilk açılışta `Belgeler\tuhalf-baski\ayarlar.json` dosyasından otomatik aktarılır; eski zamanlanmış görev kaldırılır.
Mac sürümü imzasızdır: ilk açılışta sağ tık > Aç.

## 1.9.0 — Çok bilgisayar / yazıcı kurgusu ve kullanım kolaylıkları

**Bilgisayar ve yazıcı ekleme (Tercihler › Bilgisayarlar):**
- Program “basıldı / kargo fişi yazdırıldı / indirildi / dizildi” bilgilerini indirme klasöründeki `.tuhalf/ortak-durum.json` dosyasında tutar. Tek bilgisayarda hiçbir şey yapmanız gerekmez.
- İkinci bilgisayar: ana bilgisayardaki BASKI klasörünü ağda paylaşın, yeni bilgisayarda bu klasörü “İndirme klasörü” seçin, ayar dosyasını içe aktarın.
- Shopify'dan indirmeyi yalnızca bir bilgisayar yapsın (“Bu bilgisayar Shopify'dan indirsin” sadece onda açık).
- Her bilgisayar kendi yazıcısıyla basar; bir sayfa/fiş bir yerde basılınca diğerlerinde “Basıldı · bilgisayar adı” görünür. Sayfa hazırlamayı aynı anda tek bilgisayar yapabilir (kilit).

**Kolaylıklar:** sipariş detay paneli (satıra tıkla), Ctrl+K hızlı arama, Bugün'de “Sıradaki iş”, gün özeti ve son olaylar, ödenmişlerin toplu HepsiJet alımı, yeni sipariş / adres hatası / düşük bakiye için ses ve Windows bildirimi (Tercihler'den kapatılabilir), baskı sırasında sayfa doluluk yüzdesi, Hazır sayfalar › Geçmiş, etkinlik panelinde filtre ve “Kopyala”.

**Kısayollar:** Ctrl+K arama · Ctrl+1…7 sayfalar · F5 yenile · Ctrl+P (Kargo fişleri) seçilenleri yazdır · Esc kapat.

## 1.11.0 — Paketleme ekranı ve baskı altı kodu

Amaç: kesilen baskının kime ait olduğu üstünde yazsın, kargo fişi paket kapanırken çıksın, iptal / değişiklik / yanlış çerçeve / çift gönderim paket kapanmadan yakalansın.

**Baskı altı kodu (Tercihler › Baskı altı kodu, varsayılan KAPALI):**
- Açıkken “Sayfaları hazırla” her tasarımın **alt kenarına** ince bir şerit ekler: barkod + `#3207 1/2 NATUREL 50X70` (sipariş, siparişin kaçıncı ürünü, çerçeve rengi, ebat). Siyah dışındaki renk ve “1/2” ters (siyah zemin) basılır.
- Şerit varsayılan ölçüyle kağıdın alt kenarından 1 mm yukarıda başlar, 3,2 mm yüksekliğindedir (kenardan 4,2 mm içeride biter) ve soldan 8 mm içeridedir. **Açtıktan sonra ilk baskıyı çerçeveye takıp şeridin görünmediğine bakın**; görünüyorsa yüksekliği ya da alt kenar uzaklığını azaltın.
- Çerçevesiz posterlere ve teşekkür kartlarına kod basılmaz. Şerit eklenemezse tasarım şeritsiz dizilir, sayfa hazırlama durmaz (etkinlik panelinde uyarı çıkar). Önceden hazırlanmış sayfalar değişmez.
- Barkod yalnızca rakamdır (Code 128-C): okuyucu klavye gibi yazdığı için Türkçe klavye düzeninde bozulmaz. İçeriği: `99` + sipariş no + ürün sırası + kopya + ebat/renk özeti + kontrol rakamı. Ebat ya da renk sonradan değişirse eski baskı “Sipariş değişmiş” diye yakalanır.
- Açıkken **Bugün**’deki 4. adım “Kargo fişlerini yazdır” yerine **“Paketle”** olur: fişler önceden yazdırılmaz, paketlemede çıkar.

**Paketleme (soldaki menü, Ctrl+7):**
- Baskıdaki kod okutulur ya da sipariş numarası yazılıp Enter’a basılır (kapıda ödeme fişindeki barkod da sipariş numarasıdır). Okuyucu başka ekrandayken kullanılırsa Paketleme kendiliğinden açılır.
- Program siparişin **o anki** halini Shopify’dan, kargosunu Geliver / etiket sunucusundan, sorunlu listesini sunucudan sorar ve karar verir:
  - **Kırmızı (paketlenmez):** iptal edildi · ödeme iade edildi · havalesi gelmedi · sorunlu olarak işaretli · zaten paketlendi · zaten kargoya verilmiş · basıldıktan sonra ebadı/rengi değişmiş ya da ürün siparişten çıkmış · adres hatası · sipariş bulunamadı.
  - **Sarı (onay ister):** siyah dışı çerçeve ya da çerçevesiz ürün (renk kartı okutulur, düğmeye ya da rengin baş harfine basılır) · müşteri notu var · Shopify’a ulaşılamadı · kargo kaydı yok.
  - **Yeşil:** fiş yazdırılır ve sipariş **Paketlendi** olur.
- Çok ürünlü siparişte tüm baskılar okutulmadan (ya da tıklanmadan) fiş çıkmaz; araya başka siparişin baskısı okutulursa ekran değişmez, uyarı verir. Baskısı olmayan ürünler (ör. askı aparatı) ayrıca işaretlenir.
- **Okutunca fişi sormadan yazdır** açıksa ve hiçbir uyarı yoksa kod okutulunca fiş kendiliğinden çıkar. Numara elle yazıldıysa, müşteri notu varsa ya da kargo satın alınacaksa (ücretli) her zaman Enter beklenir.
- Fiş, Kargo fişleri’nde seçili etiket yazıcısına önizleme açılmadan gider. Yazıcı seçilmemişse ya da bu bilgisayarda yoksa önizleme penceresi açılır; fiş yazdırılamazsa sipariş “Paketlendi” olmaz. Kapıda ödeme siparişi DHL’e bu anda kaydedilir.
- Listeler: **Paketlenecek** (basılmış, paketlenmemiş), **Rafta bekleyen** (paketlenmiş, kargo firması henüz almamış; önceki günden kalanlar işaretli ve Bugün’de uyarı olarak görünür), **Bugün paketlenen**. Paketlenecek listesi özelliğin kurulduğu andan sonra basılanları sayar.
- “Paketlendi” bilgisi diğer bilgisayarlarla paylaşılır (`.tuhalf/ortak-durum.json`) ve Siparişler, Kargo fişleri, Hazır sayfalar ile sipariş detayında görünür. Yanlış işaret “Geri al” ile kaldırılır.
- **Renk kartları** (Paketleme › Renk kartları): siyah dışındaki her çerçeve rengi için barkodlu 100×100 kart. Çerçevenin durduğu rafa yapıştırılır; yanlış raftan çerçeve alınırsa fiş çıkmaz.
- Standart kargoda siparişin Geliver gönderisi, son 21 günün gönderilerinden kurulan dizinden bulunur (Geliver’de siparişe göre arama yok); güncel durumu ve etiketi tek gönderi sorgusuyla alınır. Dizin program açılınca hazırlanır, sonra yalnızca en yeni gönderiler eklenir.
- Shopify’da “Gönderildi” işaretini program koymaz; kargo firması paketi teslim alınca sunucudaki otomasyon koyar. “Paketlendi” ile “Gönderildi” arasındaki paketler rafta bekleyenlerdir.

**Okuyucu:** klavye gibi çalışan her USB barkod okuyucu olur; ayar gerekmez. Kod kısa olduğu için karekod da okuyan (2D, “imager”) okuyucu eğik tutuşta daha rahat okur. Okuyucu yokken her şey sipariş numarası yazılarak ve tıklanarak da yapılır.
