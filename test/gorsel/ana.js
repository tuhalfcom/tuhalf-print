'use strict';
// Gorsel deneme: uygulamayi sahte Shopify / Geliver / etiket sunucusu ile acar, Paketleme ekraninin butun durumlarini
// sirayla dener ve her birinin ekran resmini kaydeder. Gercek hicbir servise baglanmaz (fetch tamamen sahte, yazdirma
// taklit edilir); ayarlar ve veriler gecici klasordedir, bilgisayardaki gercek ayarlara dokunmaz.
//
//   python3 test/gorsel/veri.py                         # sahte veri (Pillow gerekir)
//   npx electron test/gorsel/ana.js                     # Linux'ta: xvfb-run -a npx electron --no-sandbox test/gorsel/ana.js
//
// Ortam degiskenleri: H_ROOT (veri klasoru), H_OUT (resim klasoru), H_ONLY=02,10 (yalnizca bu resimler),
// H_SCEN=fail H_PRINTFAIL=1 (yazici hatasi, yazici secilmemis, Shopify'a ulasilamiyor),
// H_SCEN=hazir (kargo fisi yazdirilmis siparislerin yeniden basilmamasi + Kargo fisleri "Gonderilmedi / Tumu"),
// H_SCEN=not (not karti: musteri notundan kart, siraya girmesi, paketleme hatirlatmasi),
// H_SCEN=tekrar (numarayla indir: eksik tasarim, gonderilmis / paketlenmis siparisin tekrar baskisi, yeniden paketleme),
// H_SCEN=cok (tek seferde 69 sayfa hazirlanmis: "Baski al" basilmamis sayfalarin hepsini gosterir),
// H_SCEN=satinal (Paketleme'den kargo satin alma; H_NOBAL=1: Geliver bakiyesi okunamiyor),
// H_SCEN=sifirla ("Baski al" > Hepsini yeniden diz: basilmamis sayfalar bozulur, tasarimlari yeniden dizilir),
// H_SCEN=elle (sayfa kartindaki "Yeniden diz"; elle basilan siparis hazir sayfadan cikar), H_SCEN=parca (3303-2: tek tasarim),
// H_SCEN=tyeski (eski tip Teeinblue tasariminda alanlar; isim / numara girilmemis Trendyol kaydi basilmaz),
// H_SCEN=kismi (cok urunlu sipariste bir tasarim gec hazir olursa ikinci kopya olusmaz; eldeki dosya yeniden inmez),
// H_SCEN=liste ("Baski al" listesi agi beklemez: basilan sayfa Shopify yavasken de "Basilacaklar"dan hemen cikar; basilmis sayfa sorulmadan yeniden basilmaz),
// H_SCEN=adres (adresi hatali siparisin tasarimi dizilmez / basilmaz; adres duzelince siraya girer; emin olunamayan durumlar),
// H_SCEN=silinen (Shopify'dan silinmis siparislerin Geliver gonderileri: adres hatalari ve kargo listesi;
//   H_IDFAIL=1: Shopify kimlik sorgusu basarisiz, H_OLDEST=3290: Shopify'da okunabilen en eski siparis #3290).
// H_SCEN=trendyol (Trendyol siparisi: sahte Teeinblue ile urun arama, baski dosyasi, duzeltme, paketleme, yeniden baski, silme;
//   H_NOTOKEN=1: Teeinblue token'i girilmemis).
// Beklenmeyen bir sonuc "HATA ..." satiri olarak yazilir.
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs');
const path = require('path');

const os = require('os');
const APP = path.join(__dirname, '..', '..');
const ROOT = process.env.H_ROOT || path.join(os.tmpdir(), 'tuhalf-gorsel', 'veri');
const OUT = process.env.H_OUT || path.join(os.tmpdir(), 'tuhalf-gorsel', 'resimler');
const ONLY = (process.env.H_ONLY || '').split(',').filter(Boolean);
// Sahte veri yoksa calisma: uygulama varsayilan ayarlarla gercek BASKI klasorune dokunmasin
if (!fs.existsSync(path.join(ROOT, 'ud', 'config.json'))) { console.error('Sahte veri yok. Once: python3 test/gorsel/veri.py'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', path.join(ROOT, 'ud'));
app.setName('tuhalf-print-deneme');
const Kod = require(path.join(APP, 'src', 'main', 'kod.js'));
const Ty = require(path.join(APP, 'src', 'main', 'trendyol.js'));

// ---------- sahte veriler ----------
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const gid = (no) => `gid://shopify/Order/70000${no}`;
const LINK = (no, i = 1) => ({ key: `_tib_design_link_${i}`, value: `https://cdn.teeinblue.com/designs/${no}-${i}.png` });
const PREV = (no) => ({ key: '_customization_image', value: `https://cdn.teeinblue.com/previews/${no}.png` });
const CID = { key: '_customization_id', value: 'c1' };
const li = (no, title, variant, qty = 1, extra = {}) => ({ id: `gid://shopify/LineItem/${no}${variant.length}`, title, quantity: qty, currentQuantity: qty, variantTitle: variant, customAttributes: [CID, LINK(no), PREV(no)], ...extra });
const order = (no, o) => ({
  id: gid(no), name: '#' + no, createdAt: iso(o.ago || 600), cancelledAt: o.cancelled ? iso(120) : null, edited: !!o.edited, tags: o.tags || [],
  displayFinancialStatus: o.fin || 'PAID', displayFulfillmentStatus: o.ful || 'UNFULFILLED', paymentGatewayNames: o.gw || ['iyzico'],
  totalPriceSet: { shopMoney: { amount: String(o.total || 649), currencyCode: 'TRY' } }, totalOutstandingSet: { shopMoney: { amount: o.cod ? String(o.total || 649) : '0' } },
  shippingLine: { title: o.ship || 'Standart Kargo' }, note: o.note || null,
  shippingAddress: { name: o.name, city: o.ilce, province: o.il }, billingAddress: { name: o.name }, customer: { displayName: o.name },
  lineItems: { nodes: o.items },
});
const P = 'Kişiye Özel Forma Posteri';
const COD = { fin: 'PENDING', gw: ['Kapıda Ödeme'], ship: 'Kapıda Ödeme', cod: true };
const ORDERS = [
  order(3301, { name: 'Emre Yıldız', il: 'İzmir', ilce: 'Bornova / İzmir', total: 449, items: [li(3301, P, '30x42 / Siyah')] }),
  order(3302, { ...COD, name: 'Defne Kaya', il: 'Ankara', ilce: 'Çankaya', total: 749, items: [li(3302, P, '50x70 / Naturel')], note: 'Hediye paketi olsun, fiyat görünmesin lütfen.' }),
  order(3303, { name: 'Kerem Aksoy', il: 'İstanbul', ilce: 'Kadıköy', total: 1098, items: [li(3303, P, '50x70 / Siyah'), { ...li(3303, 'Kişiye Özel İsim Posteri', '30x42 / Beyaz'), customAttributes: [CID, LINK(3303, 1), PREV('3303b')] }] }),
  order(3304, { name: 'Arda Demir', il: 'Bursa', ilce: 'Nilüfer', total: 449, cancelled: true, items: [li(3304, P, '30x42 / Siyah')] }),
  order(3305, { name: 'Mert Şahin', il: 'Antalya', ilce: 'Muratpaşa', total: 649, items: [li(3305, P, '50x70 / Siyah')] }),
  order(3306, { name: 'Can Öztürk', il: 'Adana', ilce: 'Seyhan', total: 449, items: [li(3306, P, '30x42 / Siyah')] }),
  order(3307, { name: 'Zeynep Arslan', il: 'Mersin', ilce: 'Yenişehir', total: 649, items: [li(3307, P, '50x70 / Siyah')] }),
  order(3308, { name: 'Barış Çelik', il: 'Konya', ilce: 'Selçuklu', total: 649, edited: true, items: [li(3308, P, '50x70 / Siyah')] }),
  order(3309, { name: 'Deniz Koç', il: 'Eskişehir', ilce: 'Tepebaşı', total: 398, items: [li(3309, P, '30x42 / Çerçevesiz'), { id: 'gid://shopify/LineItem/33099', title: 'Çerçeve Askı Aparatı', quantity: 2, currentQuantity: 2, variantTitle: '', customAttributes: [] }] }),
  order(3310, { name: 'Selim Aydın', il: 'Samsun', ilce: 'Atakum', total: 649, fin: 'PENDING', gw: ['Banka Havalesi / EFT'], items: [li(3310, P, '50x70 / Siyah')] }),
  order(3311, { name: 'Ece Polat', il: 'Kocaeli', ilce: 'İzmit', total: 749, items: [li(3311, P, '50x70 / Beyaz')] }),
  order(3312, { ...COD, name: 'Ali Güneş', il: 'Gaziantep', ilce: 'Şehitkamil', total: 798, items: [li(3312, P, '30x42 / Siyah', 2)] }),
  order(3313, { name: 'Selin Tekin', il: 'Trabzon', ilce: 'Ortahisar', total: 799, items: [li(3313, P, '50x70 / Ceviz')] }),
  order(3290, { name: 'Okan Yavuz', il: 'Manisa', ilce: 'Yunusemre', total: 449, ago: 2600, items: [li(3290, P, '30x42 / Siyah')] }),
  order(3291, { ...COD, name: 'İrem Bulut', il: 'Denizli', ilce: 'Pamukkale', total: 749, ago: 2500, tags: ['dhl-etiket'], items: [li(3291, P, '50x70 / Naturel')] }),
  order(3295, { name: 'Umut Kara', il: 'Kayseri', ilce: 'Melikgazi', total: 449, ago: 1500, ful: 'FULFILLED', items: [li(3295, P, '30x42 / Siyah')] }),
  order(3296, { name: 'Naz Erdem', il: 'Muğla', ilce: 'Bodrum', total: 649, ago: 1400, items: [li(3296, P, '50x70 / Siyah')] }),
  order(3320, { name: 'Kaan Özkan', il: 'Hatay', ilce: 'Antakya', total: 449, ago: 50, items: [li(3320, P, '30x42 / Siyah')] }),
  order(3321, { ...COD, name: 'Aslı Yurt', il: 'Sakarya', ilce: 'Adapazarı', total: 749, ago: 35, items: [li(3321, P, '50x70 / Naturel')] }),
];
const byNo = new Map(ORDERS.map((o) => [parseInt(o.name.slice(1), 10), o]));
const isCod = (o) => o.paymentGatewayNames.some((g) => /kap/i.test(g));
const HJ = (no, total = 94.5) => ({ id: 'OF' + no, providerCode: 'HEPSIJET', providerServiceCode: 'HEPSIJET_STANDART', totalAmount: String(total), isAccepted: false });
const SHIP = new Map();
for (const [no, o] of byNo) {
  if (isCod(o) || o.cancelledAt) continue;
  const a = o.shippingAddress;
  const offer = no === 3307, shipped = no === 3295;
  SHIP.set(no, {
    id: 'S' + no, owner: 'org1', createdAt: o.createdAt, order: { orderCode: '#' + no, orderNumber: gid(no).replace(/\D/g, ''), sourceIdentifier: 'tuhalf' },
    recipientAddress: { name: a.name, cityName: a.province, districtName: a.city, address1: 'Örnek Mah. Deneme Sok. No:1', phone: '+905550000000' },
    statusCode: offer ? 'GOT_OFFERS' : shipped ? 'SHIPPED' : 'OFFER_ACCEPTED', providerCode: offer ? '' : 'HEPSIJET', providerServiceCode: offer ? '' : 'HEPSIJET_STANDART',
    totalAmount: offer ? null : '94.5', desi: 3, offers: offer ? { cheapest: HJ(no), list: [HJ(no)] } : null,
    responsiveLabelURL: offer ? null : `https://geliver.invalid/l/${no}`, labelURL: offer ? null : `https://geliver.invalid/l/${no}.pdf`,
    trackingNumber: offer ? '' : 'HJ' + (88000000 + no), hasError: false,
  });
}
// H_SCEN=adres: etiket sunucusunun adres denetimi (siparis no -> sorun metni; kontrol: denetlenemedi; etiket: "adres-kontrol" etiketi var),
// "Düzelttim" istekleri ve kaynak kesintileri (codDown: etiket sunucusu, gelDown: Geliver listesi yanit vermiyor)
const ADR = { sorun: new Map(), kontrol: new Map(), etiket: new Set(), gizli: new Set(), onay: [], codDown: false, gelDown: false };
const SORUNLU = { 3305: { not: 'İsim yanlış yazılmış, müşteri düzeltme istedi', by: 'Ümit', at: Date.now() - 40 * 60000 } };
// Etiket sunucusunun gercek yaniti gibi: tek belge, her fis 100x100 mm bir <section> (sayfa sonu ile ayrilir); etiketi hazirlanamayan
// siparis varsa basta bir bilgi sayfasi (section.hata) gelir. COD_HATA: [ad, mesaj] verilirse o bilgi sayfasi da eklenir.
let COD_HATA = null;
const codHtml = (nos, hatalar = []) => `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><style>@page{size:100mm 100mm;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:Arial}
section{width:100mm;height:100mm;padding:6mm;position:relative;overflow:hidden;page-break-after:always;break-after:page}h1{font-size:9mm;margin:0 0 3mm}p{font-size:4mm;margin:1mm 0}.hata{font-size:10pt}</style></head><body>${hatalar.length ? `<section class="hata"><h2>${hatalar.length} siparişin etiketi hazırlanamadı</h2><ul>${hatalar.map(([n, m]) => `<li><b>${n}</b>: ${m}</li>`).join('')}</ul><p>Bu sayfayı yazdırmanıza gerek yok.</p></section>` : ''}${nos.map((no) => `<section class="etiket"><h1>DHL · KAPIDA ÖDEME</h1><p><b>#${no}</b> ${byNo.get(no).shippingAddress.name}</p><p>Örnek fiş (deneme)</p></section>`).join('')}</body></html>`;

// ---------- sahte Teeinblue (MCP, "Streamable HTTP") ----------
// Gercek sunucunun yanit bicimleriyle: kimlik (Bearer), oturum, JSON ve olay akisi (SSE) yanitlari sirayla.
const TIB = { tools: [], designs: new Map(), seq: 0, n: 0, session: 'oturum-1', inits: 0, net: [], node: 0, block: false };
const tV = (id, color, size, hex) => ({ campaign_product_id: 1, variant_id: id, campaign_mockup_id: 1, color, size, color_hex: hex });
const TIB_VARS = [tV(7620308, 'Naturel', '30x42 cm', '#c78a54'), tV(7620310, 'Naturel', '50x70 cm', '#c78a54'), tV(7620302, 'Siyah', '50x70 cm', '#000000'), tV(7620303, 'Beyaz', '30x42 cm', '#FFFFFF'),
  tV(7620304, 'Beyaz', '50x70 cm', '#FFFFFF'), tV(7620299, 'Siyah', '30x42 cm', '#000000'), tV(7677999, 'Siyah', '15x21 cm', '#000000')];
const TIB_CAMPS = [
  // pid: urunun magazadaki (Shopify) urun numarasi; Trendyol stok kodu bunu tasir (yayinlanmamis urunde yok)
  { id: 1087194, name: 'Sarı Lacivert Baba ve 1 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo', artwork: 1510093, pid: '8124218507325' },
  { id: 1087195, name: 'Sarı Kırmızı Baba ve 1 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo', artwork: 1510093, pid: '8124218507326' },
  { id: 1087196, name: 'Sarı Lacivert Anne Baba ve 2 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo', artwork: 1510093, pid: '8174149632061' },
  { id: 1087200, name: 'Kadıköy Sarı Lacivert Yeni Sezon 26-27 Arkası İsimli Numaralı Forma Poster Tablo (Stadyum Serisi)', artwork: 1486394, pid: '8011113889853' },
  { id: 1087300, name: 'Sokak Haritası - Klasik (İstanbul)', artwork: 1448089 },
  { id: 1087400, name: 'Kendi Takımını Tasarla Arkası İsimli Numaralı Forma Poster Tablo', artwork: 1443798, pid: '8200000000001' },
];
const tT = (id, name, fields) => ({ template_id: id, template_name: name, template_visible: true, field_count: fields.length, shown_now_count: fields.length, fields, warnings: [], populate_warnings: [] });
const tX = (id, label, req = true, def) => ({ layer_id: id, key: id, type: 'text', label, name: label, required: req, hidden: false, visible_now: true, ...(def ? { default_value: def, current_value: def } : {}) });
const tHair = { layer_id: 'layer-hair', key: 'layer-hair', type: 'clipart-category', label: 'Annenin saçı', name: 'Saç', required: true, hidden: false, visible_now: true, default_value: 'users/1/cliparts/9/kumral_large.webp',
  options: { source: 'category', category_id: 9, count: 3, items: [{ id: 1, name: 'Kumral', value: 'users/1/cliparts/9/kumral_large.webp' }, { id: 2, name: 'Sarışın', value: 'users/1/cliparts/9/sarisin_large.webp' }, { id: 3, name: 'Başörtülü', value: 'users/1/cliparts/9/basortulu_large.webp' }] } };
const TEAMS = ['(Takımım listede yok, renkleri kendim seçeceğim)', ...Array.from({ length: 26 }, (_, i) => 'TAKIM ' + String(i + 1).padStart(2, '0'))].map((name, i) => ({ id: 5000 + i, name, url: `users/1/cliparts/5/t${i}_large.webp`, thumbnail: null, master: '', color: null, position: i, updated_at: '2026-11-20T00:00:00+00:00' }));
const SCARF = 'BU SEVDA BİZE BABADAN MİRAS';
const TIB_FORMS = {
  1510093: { artwork_id: 1510093, template_selector: { shown: true, label: 'Aile ve çocuk seçimi', options: [] }, templates: [
    tT('template-125253', 'Baba + 1 Çocuk · Erkek', [tX('layer-374969', 'Baba ismi'), tX('layer-506421', 'Baba numarası'), tX('layer-817305', 'Erkek çocuğun ismi'), tX('layer-394607', 'Erkek çocuğun numarası'), tX('layer-810183', 'Atkı yazısı', true, SCARF)]),
    tT('template-523266', 'Baba + 1 Çocuk · Kız', [tX('layer-k1', 'Baba ismi'), tX('layer-k2', 'Baba numarası'), tX('layer-k3', 'Kız çocuğun ismi'), tX('layer-k4', 'Kız çocuğun numarası'), tX('layer-k5', 'Atkı yazısı', true, SCARF)]),
    tT('template-900001', 'Anne Baba + 1 Çocuk · Erkek', [tX('layer-a1', 'Anne ismi'), tX('layer-a2', 'Anne numarası'), tHair, tX('layer-a3', 'Baba ismi'), tX('layer-a4', 'Baba numarası'), tX('layer-a5', 'Erkek çocuğun ismi'), tX('layer-a6', 'Erkek çocuğun numarası'), tX('layer-a7', 'Atkı yazısı', true, SCARF)]),
  ] },
  1486394: { artwork_id: 1486394, template_selector: { shown: false, label: 'template', options: [] }, templates: [tT('template-624733', 'Default template', [tX('layer-462046', 'İsim yazın'), tX('layer-353418', 'Sırt numarası yazın')])] },
  1448089: { artwork_id: 1448089, template_selector: { shown: false, label: 'template', options: [] }, templates: [tT('template-495914', 'Default template', [
    { layer_id: 'layer-982001', key: 'layer-982001', type: 'maps', label: 'Haritadaki konum', name: 'Maps layer', required: false, hidden: false, visible_now: true }, tX('layer-225605', 'Şehir adı', false, 'İSTANBUL'),
    { ...tX('layer-412549', 'Koordinat', false, '41°N'), hidden: true, visible_now: false }])] },
  1443798: { artwork_id: 1443798, template_selector: { shown: false, label: 'template', options: [] }, templates: [tT('template-947450', 'Default template', [
    { layer_id: 'layer-930865', key: 'layer-930865', type: 'clipart-category', label: 'Takımını seç', name: 'Takım Forması', required: false, hidden: false, visible_now: true, default_value: TEAMS[0].url,
      options: { source: 'category', category_id: 5, count: 27, items: TEAMS.slice(0, 10).map((x) => ({ id: x.id, name: x.name, value: x.url })) } },
    { layer_id: 'layer-710053', key: 'layer-710053', type: 'color', label: 'Yazı rengi', name: 'Color 3', required: false, hidden: false, visible_now: true,
      options: { source: 'category', category_id: 6, count: 2, items: [{ id: 61, name: 'Lacivert', value: '#14213d' }, { id: 62, name: 'Beyaz', value: '#ffffff' }] } },
    tX('layer-452634', 'İsim yazın'), tX('layer-685176', 'Sırt numarası yazın'),
    { ...tX('layer-17603', 'Takım / şehir adı (takımın listede yoksa)', false), condition: { action: 'hide', match_type: 'all', show_by_default: true, dependencies: [{ element: 'layer-930865', element_name: 'Takım Forması', element_type: 'clipart-category', value: TEAMS.slice(1).map((x) => x.url) }] } },
  ])] },
};
// H_SCEN=tyeski: eski tip (schema_version 1) tasarim. Form onizlemesi alan vermez (gercekteki gibi uyariyla bos gelir);
// alanlar tasarimin kendisindedir (editable katmanlar). Bir de yazilacak alani hic olmayan urun.
const TIB_ARTS = {};
if (process.env.H_SCEN === 'tyeski') {
  TIB_CAMPS.push({ id: 1087500, name: 'Sarı Kırmızı Çubuklu Forma Arkası İsimli Numaralı Taraftar Poster Tablo', artwork: 1510100, pid: '8300000000001' },
    { id: 1087600, name: 'Stadyum Gece Manzarası Poster Tablo', artwork: 1510200, pid: '8300000000002' });
  const uyari = (id) => `template.positions lists "${id}", which is not a layer of this template.`;
  TIB_FORMS[1510100] = { artwork_id: 1510100, template_selector: { shown: false, label: 'template', options: [{ id: 'template-300100', name: 'Default template' }] },
    templates: [{ ...tT('template-300100', 'Default template', []), warnings: ['layer-610001', 'layer-610002', 'layer-610003', 'layer-610004'].map(uyari) }] };
  TIB_FORMS[1510200] = { artwork_id: 1510200, template_selector: { shown: false, label: 'template', options: [] }, templates: [tT('template-300200', 'Default template', [])] };
  TIB_ARTS[1510100] = { id: 1510100, name: 'Çubuklu', width: 3508, height: 4961, schema_version: 1, design_format: 'rgb', templates: [{ id: 'template-300100', name: 'Default template',
    positions: ['layer-610001', 'layer-610002', 'layer-610003', 'layer-610004'], layers: [
      { id: 'layer-610002', type: 'clipart', name: 'Arka plan', visible: true, locked: false },
      { id: 'layer-610001', type: 'text', name: '10', text: '10', visible: true, editable: true, required: true, form_type: 'text', form_label: 'Lütfen sırt numarası yazın', form_input_type: 'number', form_placeholder: 'Numara' },
      { id: 'layer-610003', type: 'clipart', name: 'İmza, kupa ve stadyum ekle', visible: true, form_type: 'static', form_visibility: true },
      { id: 'layer-610004', type: 'text', name: 'isminiz', text: 'isminiz', visible: true, editable: true, required: true, form_type: 'text', form_label: 'İsim yazın', max_length: 50, form_input_type: 'text', form_placeholder: 'İsim' }] }] };
  TIB_ARTS[1510200] = { id: 1510200, name: 'Manzara', width: 3508, height: 4961, schema_version: 2, templates: [{ id: 'template-300200', name: 'Default template', positions: ['layer-1'],
    layers: [{ id: 'layer-1', type: 'static-photo', name: 'Fotoğraf', visible: true, schema_version: 2, customization_type: 'no_customization' },
      // yeni tipe cevrilmis tasarimda eski anahtarlar kalmis olabilir: yeni tipte bunlara bakilmaz
      { id: 'layer-2', type: 'text', name: 'Stadyum adı', text: 'STADYUM', visible: true, editable: true, required: true, form_type: 'text', form_label: 'İsim yazın', schema_version: 2, customization_type: 'no_customization' }] }] };
}
function tibTool(name, a) {
  TIB.tools.push({ name, args: a });
  if (name === 'get-artwork-tool') { const art = TIB_ARTS[a.artwork_id]; return art ? JSON.parse(JSON.stringify(art)) : { error: 'Artwork not found.' }; }
  if (name === 'list-campaigns-tool') { const pp = a.per_page || 20, pg = a.page || 1, all = TIB_CAMPS.slice().sort((x, y) => x.name.localeCompare(y.name, 'tr'));
    const inst = (c) => (a.instance_id === 4242 ? { instance: c.pid ? { status: { value: 5, label: 'Variant Locations Synchronized' }, need_sync: false, platform_linked_id: c.pid } : null } : {});
    return { ...(a.instance_id ? { store_summary: { total: all.length, published: all.filter((c) => c.pid).length, unpublished: all.filter((c) => !c.pid).length, error: 0 } } : {}),
      data: all.slice((pg - 1) * pp, pg * pp).map((c) => ({ id: c.id, name: c.name, ...inst(c) })), total: all.length, per_page: pp, current_page: pg, last_page: Math.max(1, Math.ceil(all.length / pp)) }; }
  if (name === 'list-instances-tool') return { data: [{ id: 4242, name: 'Deneme', platform_domain: 'deneme-magaza.myshopify.com', domain: 'www.ornek.com', deleted_at: null, platform: { id: 1, name: 'shopify', display_name: 'Shopify' } }], total: 1, per_page: a.per_page || 20, current_page: 1 };
  if (name === 'get-campaign-tool') { const c = TIB_CAMPS.find((x) => x.id === a.campaign_id); if (!c) return { error: 'Campaign not found.' };
    return { id: c.id, name: c.name, status: { value: 0, label: 'Active' }, campaign_products: [{ id: 1, product_id: 1, position: 0, variant_count: TIB_VARS.length, mockup_count: 1, campaign_variants: TIB_VARS }],
      campaign_artworks: [900071, 900073].map((pa) => ({ id: pa, artwork_id: c.artwork, printarea_id: pa, top: 0, left: 0, width: 5906, height: 8352, rotate: null, position: 0 })) }; }
  if (name === 'get-form-preview-tool') {
    const f = JSON.parse(JSON.stringify(TIB_FORMS[a.artwork_id] || null)); if (!f) return { error: 'Artwork not found.' };
    if (a.template_id) f.templates = f.templates.filter((t) => t.template_id === a.template_id);
    // kosullu alan: takim listeden secildiyse "takim adi" alani gizlenir
    if (a.customization_data) for (const t of f.templates) for (const x of t.fields) if (x.condition) { const d = x.condition.dependencies[0]; x.visible_now = !d.value.includes(a.customization_data[d.element]); }
    return f;
  }
  if (name === 'list-cliparts-tool') return a.category_id === 5 ? { data: TEAMS, total: TEAMS.length, per_page: a.per_page || 20, current_page: 1 } : { data: [], total: 0, per_page: 20, current_page: 1 };
  if (name === 'generate-test-design-tool') {
    const vals = Object.values(a.customization_data || {}).join(' ');
    if (/SINIR/.test(vals)) return { error: 'Daily test design limit reached (50/50). The limit resets at 00:00 UTC.' };
    const id = 'td-' + (++TIB.seq);
    // td-2 (duzeltme) ikinci soruda biter: arada "hazirlaniyor" durumu izlenir; digerleri ilk soruda
    TIB.designs.set(id, { polls: 0, need: TIB.seq === 2 ? 2 : 1, fail: /HATA/.test(vals), args: a });
    return { test_design_id: id, status: 'processing', designs: [{ design_id: TIB.seq, artwork_id: 1, printarea: 'Front', width: 5906, height: 8268, status: 'processing' }], note: 'Poll get-test-design-tool.' };
  }
  if (name === 'get-test-design-tool') {
    const d = TIB.designs.get(a.test_design_id); if (!d) return { error: 'Test design not found.' };
    d.polls++;
    const base = { design_id: 1, artwork_id: 1, printarea: 'Front', width: 5906, height: 8268 };
    if (d.polls < d.need) return { test_design_id: a.test_design_id, status: 'processing', designs: [{ ...base, status: 'processing' }] };
    if (d.fail) return { test_design_id: a.test_design_id, status: 'failed', designs: [{ ...base, status: 'failed', url: null, thumbnail_url: null, error_message: 'Font could not be loaded for layer “İsim”.' }] };
    const u = `https://cdn.teeinblue.com/designs/${a.test_design_id}/${a.test_design_id}-900073.png`;
    return { test_design_id: a.test_design_id, status: 'done', designs: [{ ...base, status: 'done', url: u, thumbnail_url: u.replace('.png', '_thumbnail.webp'), error_message: null }] };
  }
  return { error: 'Unknown tool ' + name };
}
function tibMcp(opts) {
  const h = new Headers(opts.headers || {});
  const J = { 'Content-Type': 'application/json' };
  if (h.get('authorization') !== 'Bearer deneme-token') return new Response('{"message":"Unauthenticated."}', { status: 401, headers: J });
  if (!/text\/event-stream/.test(h.get('accept') || '') || !/application\/json/.test(h.get('accept') || '')) return new Response('{"error":"Not Acceptable"}', { status: 406, headers: J });
  const b = JSON.parse(opts.body || '{}');
  const reply = (result, extra) => {
    const msg = JSON.stringify({ jsonrpc: '2.0', id: b.id, result });
    return ++TIB.n % 2 ? new Response(msg, { status: 200, headers: { ...J, ...extra } })
      : new Response(`event: message\r\ndata: ${msg}\r\n\r\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8', ...extra } });
  };
  if (b.method === 'initialize') { TIB.inits++; return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'teeinblue-deneme', version: '1' } }, { 'Mcp-Session-Id': TIB.session }); }
  if (b.method === 'notifications/initialized') return new Response(null, { status: 202 });
  if (h.get('mcp-session-id') !== TIB.session) return new Response('{"jsonrpc":"2.0","error":{"code":-32001,"message":"Session not found"}}', { status: 404, headers: J });
  if (b.method !== 'tools/call') return new Response(JSON.stringify({ jsonrpc: '2.0', id: b.id, error: { code: -32601, message: 'Method not found' } }), { status: 200, headers: J });
  const out = tibTool(b.params.name, b.params.arguments || {});
  return reply(out.error ? { content: [{ type: 'text', text: out.error }], isError: true } : { content: [{ type: 'text', text: JSON.stringify(out) }] });
}
// Program Teeinblue'ya Chromium ag altyapisiyla ("teeinblue" oturumu) baglanir: o oturumun https istekleri burada karsilanir.
// TIB.block: Teeinblue'nun onundeki guvenlik duvari (Cloudflare) istegi kesmis gibi yanit verilir.
const CF_ENGEL = '<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title><style>body{margin:0;padding:0}</style><script>if (!navigator.cookieEnabled) { window.addEventListener(\'DOMContentLoaded\', function () {}) }</script></head>'
  + '<body><div id="cf-error-details"><h1>Sorry, you have been blocked</h1><h2>You are unable to access teeinblue.com</h2><p>Cloudflare Ray ID: <strong>9d2f0c1a2b3c4d5e</strong></p></div></body></html>';
app.whenReady().then(() => {
  session.fromPartition('teeinblue').protocol.handle('https', async (req) => {
    const u = new URL(req.url);
    TIB.net.push(u.host);
    if (u.host !== 'mcp.teeinblue.com') return new Response('beklenmeyen adres', { status: 404 });
    if (TIB.block) return new Response(CF_ENGEL, { status: 403, headers: { 'Content-Type': 'text/html; charset=UTF-8', 'cf-ray': '9d2f0c1a2b3c4d5e-IST', server: 'cloudflare' } });
    return tibMcp({ method: req.method, headers: Object.fromEntries(req.headers.entries()), body: req.method === 'POST' ? await req.text() : '' });
  });
});
// Uretilen baski dosyasi: her is icin baska bir ornek tasarim (duzeltmede dosyanin degistigi anlasilsin)
let tibPool = null;   // ornek tasarimlar ilk istekte bellege alinir ("Dosyalari resetle" klasoru sildikten sonra da sunulabilsin)
function tibDesignFile(u) {
  const m = u.pathname.match(/\/designs\/td-(\d+)\//);
  if (!tibPool) {
    const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d));
    tibPool = ['50x70/_Dizildi/3307-50x70-Siyah.png', '50x70/_Dizildi/3305-50x70-Siyah.png', '50x70/_Dizildi/3311-50x70-Beyaz.png', '50x70/_Dizildi/3313-50x70-Ceviz.png', '30x42/_Dizildi/3301-30x42-Siyah.png'].map((f) => fs.readFileSync(path.join(ROOT, 'BASKI', day, f)));
  }
  return new Response(tibPool[(Number(m[1]) - 1) % tibPool.length], { status: 200, headers: { 'Content-Type': 'image/png' } });
}

// ---------- sahte fetch ----------
const calls = [];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
// ---------- sahte Trendyol satici API'si (siparis okuma) ----------
// Gercek uc gibi: Basic kimlik + "{satici} - SelfIntegration" kimligi; yanlis kimlikte 401, kimliksiz 403; yalnizca v2 yolu.
const TYAPI = { calls: [], seller: '424242', key: 'ty-anahtar-GIZLI', secret: 'ty-sifre-GIZLI', labels: new Set(), labelCalls: [], qnaCalls: [] };
const tyLine = (id, code, name, size, color, qty = 1, st = 'Created') => ({ lineId: id, quantity: qty, stockCode: code, barcode: 'THTB' + code.replace(/^TH-|[^0-9A-Z]/g, ''), productName: name, productSize: size, productColor: color, orderLineItemStatusName: st, lineUnitPrice: 499 });
const tyPkg = (no, id, status, name, lines) => ({ orderNumber: String(no), shipmentPackageId: id, status, shipmentPackageStatus: status, orderDate: Date.now() - 3600e3, cargoTrackingNumber: 7330000000000000 + id, cargoProviderName: 'Trendyol Express', customerId: 880000 + (Number(no) % 1000), customerFirstName: 'Hesap', customerLastName: 'Sahibi', customerEmail: 'gizli@ornek.invalid',
  identityNumber: '11111111111', shipmentAddress: { firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '), fullName: name, address1: 'Gizli Mah. Saklı Sok. 5', city: 'Mersin', phone: '05551112233' }, lines });
const TY_NAME = 'Yeni Sezon Forma Arkası İsimli Numaralı Taraftar Çerçeveli Poster Tablo', TY_NAME2 = 'Baba ve 1 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo';
const TY_ORDERS = {
  10666000101: [tyPkg(10666000101, 9001, 'Created', 'Kaan Yıldız', [tyLine(1, 'TH-8011113889853-SYH-50x70', TY_NAME, '50x70', 'Siyah')])],
  // iki urun: ilki 2 adet; ikincisinin urunu Teeinblue'da yok
  10666000102: [tyPkg(10666000102, 9002, 'Picking', 'Zeynep Arslan', [tyLine(2, 'TH-8124218507325-BYZ-30x42', TY_NAME2, '30x42', 'Beyaz', 2), tyLine(3, 'TH-7000000000001-SYH-50x70', 'Listede Olmayan Poster Tablo', '50x70', 'Siyah')])],
  10666000103: [tyPkg(10666000103, 9003, 'Cancelled', 'İptal Eden', [tyLine(4, 'TH-8011113889853-SYH-50x70', TY_NAME, '50x70', 'Siyah', 1, 'Cancelled')])],
  10666000104: [tyPkg(10666000104, 9004, 'Awaiting', 'Bekleyen Müşteri', [tyLine(5, 'TH-8011113889853-BYZ-30x42', TY_NAME, '30x42', 'Beyaz')])],
  // paket bolunmus: eski paket duruyor, bir urun iptal
  10666000105: [tyPkg(10666000105, 9005, 'UnPacked', 'Bölünen Paket', [tyLine(6, 'TH-8011113889853-SYH-50x70', TY_NAME, '50x70', 'Siyah'), tyLine(7, 'TH-8124218507325-SYH-50x70', TY_NAME2, '50x70', 'Siyah')]),
    tyPkg(10666000105, 9006, 'Created', 'Bölünen Paket', [tyLine(6, 'TH-8011113889853-SYH-50x70', TY_NAME, '50x70', 'Siyah')]),
    tyPkg(10666000105, 9007, 'Cancelled', 'Bölünen Paket', [tyLine(7, 'TH-8124218507325-SYH-50x70', TY_NAME2, '50x70', 'Siyah', 1, 'Cancelled')])],
};
// Musteri sorulari servisi: 10666000101'in musterisi (880101) isim ve numarayi yazmis; digeri baska bir musterinin sorusu
const TY_QNA = [
  { id: 502, text: 'kargo ucreti ne kadar', customerId: 880999, userName: 'B*** M***', showUserName: false, creationDate: Date.now() - 900e3, productName: 'Baska Urun', public: true, status: 'ANSWERED' },
  { id: 503, text: 'kargo kac gunde gelir', customerId: 880101, userName: 'K*** Y***', showUserName: false, creationDate: Date.now() - 600e3, productName: 'Kadıköy Poster', public: true, status: 'ANSWERED' },
  { id: 501, text: 'isim: Kaan\r\n  numara:   7 ', customerId: 880101, userName: 'K*** Y***', showUserName: false, creationDate: Date.now() - 1800e3, productName: 'Kadıköy Poster', public: false, status: 'WAITING_FOR_ANSWER' },
];
// Trendyol'un hazir etiketi (ZPL): 100x100 mm, Code128 barkod; alici adinda "ğ" var (resimde "g" cikar)
const tyZpl = (tn) => `^XA^CI28^PW800^LL800^FO30,30^GB740,740,3^FS^FO60,60^A0N,50,50^FDTrendyol Express^FS^FO60,130^A0N,30,30^FDAlıcı: Kaan Yıldız (Doğan Apt.)^FS^BY3,3,150^FO90,250^BCN,150,Y,N,N^FD${tn}^FS^FO60,520^A0N,28,28^FDGizli Mah. Saklı Sok. 5 Mersin^FS^XZ`;
function tyApi(u, opts) {
  const h = opts.headers || {};
  TYAPI.calls.push({ path: u.pathname, q: u.search, ua: h['User-Agent'], redirect: opts.redirect, method: opts.method || 'GET' });
  if (process.env.H_TYDOWN === '1') return json({ message: 'bakim' }, 503);
  if (h['User-Agent'] !== TYAPI.seller + ' - SelfIntegration') return new Response('<html><body>403 Forbidden</body></html>', { status: 403, headers: { 'Content-Type': 'text/html' } });
  if (h.Authorization !== 'Basic ' + Buffer.from(TYAPI.key + ':' + TYAPI.secret).toString('base64')) return json({ timestamp: Date.now(), exception: 'ClientApiAuthenticationException' }, 401);
  const lab = u.pathname.match(new RegExp(`^/integration/sellers/${TYAPI.seller}/common-label/(\\d+)$`));
  if (lab) {
    // ortak etiket: once talep (POST), sonra okuma (GET); talep edilmemis etiket 400 doner
    const tn = lab[1], m = opts.method || 'GET', known = Object.values(TY_ORDERS).flat().some((p) => String(p.cargoTrackingNumber) === tn);
    TYAPI.labelCalls.push(m + ' ' + tn);
    if (m === 'POST') {
      if (!known || process.env.H_TYNOLABEL === '1' || JSON.parse(opts.body || '{}').format !== 'ZPL') return json({ errors: [{ message: 'Ortak etiket bu gonderide kullanilamiyor' }] }, 400);
      TYAPI.labels.add(tn); return new Response('', { status: 200 });
    }
    return TYAPI.labels.has(tn) ? json({ data: [{ label: tyZpl(tn), format: 'ZPL' }] }) : json({ errors: [{ message: 'etiket yok' }] }, 400);
  }
  if (u.pathname === `/integration/qna/sellers/${TYAPI.seller}/questions/filter`) {
    TYAPI.qnaCalls.push(u.search);
    if (process.env.H_TYQNADOWN === '1') return json({ message: 'soru servisi bakimda' }, 503);
    return json({ totalElements: TY_QNA.length, totalPages: 1, page: 0, size: 50, content: TY_QNA });
  }
  if (u.pathname !== `/integration/order/sellers/${TYAPI.seller}/v2/orders`) return json({}, 404);
  const no = u.searchParams.get('orderNumber'), st = u.searchParams.get('status'), all = Object.values(TY_ORDERS).flat();
  const content = no ? (TY_ORDERS[no] || []) : (st ? all.filter((p) => p.status === st) : all).slice(0, Number(u.searchParams.get('size')) || 50);
  return json({ totalElements: no ? content.length : all.length, totalPages: 1, page: 0, size: content.length, content });
}

const GEC = new Set();   // Teeinblue'da henuz uretilmemis tasarimlarin yolu: istenirse 403 doner (H_SCEN=kismi)
const SHOP_YAVAS = { ms: 0, n: 0 };   // Siparisler ekraninin Shopify sorgusu bu kadar gec cevaplanir (yavas internet; H_SCEN=liste). n: kac kez istendi
const KARGO_YAVAS = { ms: process.env.H_SCEN === 'liste' ? 14000 : 0 };   // Geliver bu kadar gec cevap verir (H_SCEN=liste: program acilirken kargo listesi gecikir)
const YAVAS = new Map();   // yol -> ms: bu tasarimin ILK istegi bu kadar takilir (uyuyan / takilan kontrol; H_SCEN=kismi)
global.fetch = async (url, opts = {}) => {
  url = String(url);
  const u = new URL(url);
  calls.push((opts.method || 'GET') + ' ' + u.host + u.pathname + (u.search ? u.search.slice(0, 60) : ''));
  if (process.env.H_OFFLINE === '1' && /myshopify/.test(u.host)) throw new TypeError('fetch failed');
  if (u.pathname.endsWith('/admin/oauth/access_token')) return json({ access_token: 'deneme', expires_in: 86399 });
  if (u.pathname.endsWith('/graphql.json')) {
    const b = JSON.parse(opts.body || '{}'), s = (b.variables && b.variables.search) || '';
    const m = s.match(/^name:#(\d+)$/);
    if (m) return json({ data: { orders: { nodes: byNo.has(Number(m[1])) ? [byNo.get(Number(m[1]))] : [] } } });
    if (b.variables && b.variables.ids) {
      // Kimlikle sorgu: duran siparis nesnesiyle, silinmis / bilinmeyen kimlik null doner (gercek Shopify gibi)
      const durum = /oldest:/.test(b.query || '');
      if (durum && process.env.H_IDFAIL === '1') return json({ errors: [{ message: 'deneme: kimlik sorgusu basarisiz' }] });
      const byId = new Map(ORDERS.map((o) => [o.id, o]));
      return json({ data: { nodes: b.variables.ids.map((id) => byId.get(id) || null),
        oldest: { nodes: [{ name: '#' + (Number(process.env.H_OLDEST) || 1001) }] }, newest: { nodes: [{ name: '#' + Math.max(...byNo.keys()) }] } } });
    }
    const nodes = [...ORDERS].reverse();
    if (/reverse: true/.test(b.query || '') && /totalPriceSet/.test(b.query || '')) { SHOP_YAVAS.n++; if (SHOP_YAVAS.ms) await new Promise((r) => setTimeout(r, SHOP_YAVAS.ms)); }
    return json({ data: { orders: { nodes, edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } });
  }
  if (/etiket\.deneme\.invalid$/.test(u.host)) {
    if (u.pathname === '/api/sorunlu') return json({ liste: SORUNLU });
    if (u.pathname === '/api/kapida') {
      if (ADR.codDown) return json({ hata: 'bakım' }, 503);
      return json({ deneme: false, siparisler: ORDERS.filter((o) => isCod(o) && !ADR.gizli.has(parseInt(o.name.slice(1), 10))).map((o) => { const no = parseInt(o.name.slice(1), 10); return { id: o.id, no, ad: o.shippingAddress.name,
        il: o.shippingAddress.province, ilce: o.shippingAddress.city, tutar: Number(o.totalPriceSet.shopMoney.amount), tarih: o.createdAt, etiketli: o.tags.includes('dhl-etiket'), gonderim: o.displayFulfillmentStatus,
        sorun: ADR.sorun.get(no) || null, ...(ADR.kontrol.has(no) ? { kontrol: ADR.kontrol.get(no) } : {}), ...(ADR.etiket.has(no) ? { kontrolEtiketi: true } : {}) }; }) });
    }
    // "Düzelttim": adres-kontrol etiketi kalkar, adres yeniden denetlenir (bu denemede artik sorunsuz)
    if (u.pathname === '/api/adres-onay') { const no = [...byNo].find(([, o]) => o.id === JSON.parse(opts.body || '{}').id); if (no) { ADR.sorun.delete(no[0]); ADR.etiket.delete(no[0]); ADR.onay.push(no[0]); } return json({ ok: true }); }
    if (u.pathname === '/api/etiket') {
      const nos = (u.searchParams.get('ids') || '').split(',').map((g) => [...byNo].find(([, o]) => o.id === g)).filter(Boolean).map(([n]) => n);
      const hatalar = COD_HATA ? [COD_HATA] : [];
      return json({ html: codHtml(nos, hatalar), etiketler: nos, hatalar, deneme: false });
    }
    return json({ ok: true, liste: {} });
  }
  if (u.host === 'api.geliver.io') {
    if (KARGO_YAVAS.ms) await new Promise((r) => setTimeout(r, KARGO_YAVAS.ms));
    if ((opts.method || 'GET') === 'POST' && u.pathname.endsWith('/transactions')) {
      const id = JSON.parse(opts.body).offerID; const no = Number(String(id).replace(/\D/g, '')); const s = SHIP.get(no);
      Object.assign(s, { statusCode: 'OFFER_ACCEPTED', providerCode: 'HEPSIJET', totalAmount: '94.5', responsiveLabelURL: `https://geliver.invalid/l/${no}`, labelURL: `https://geliver.invalid/l/${no}.pdf` });
      return json({ result: true, data: s });
    }
    const one = u.pathname.match(/\/shipments\/([^/]+)$/);
    if (one) { const s = [...SHIP.values()].find((x) => x.id === one[1]); return s ? json({ result: true, data: s }) : json({ result: false }, 404); }
    if (u.pathname.endsWith('/shipments')) {
      if (ADR.gelDown) return json({ result: false, message: 'bakım' }, 502);
      // Gercek uc gibi: yalnizca sayfa ve limit; siparise gore suzme yok
      return json({ result: true, data: Number(u.searchParams.get('page') || 1) === 1 ? [...SHIP.values()].reverse() : [], totalPages: 1 });
    }
    if (process.env.H_NOBAL === '1') return json({ result: false, message: 'yetki yok' }, 403);   // bakiye okunamiyor
    return json({ result: true, data: { balance: 1840.25, amount: 1840.25 } });
  }
  if (u.host === 'geliver.invalid') return new Response(fs.readFileSync(path.join(ROOT, 'etiket.pdf')), { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  if (u.host === 'apigw.trendyol.com') return tyApi(u, opts);
  if (u.host === 'mcp.teeinblue.com') { TIB.node++; return tibMcp(opts); }   // program buraya Node fetch ile gelmemeli (Chromium ag altyapisi kullanilir)
  if (u.host === 'cdn.teeinblue.com' && /\/designs\/td-\d+\//.test(u.pathname)) return tibDesignFile(u);
  if (u.host === 'cdn.teeinblue.com' && YAVAS.has(u.pathname)) { const ms = YAVAS.get(u.pathname); YAVAS.delete(u.pathname); await new Promise((r) => setTimeout(r, ms)); }
  if (u.host === 'cdn.teeinblue.com' && GEC.has(u.pathname)) return json({}, 403);
  if (/teeinblue\.com$/.test(u.host)) return new Response(fs.readFileSync(path.join(ROOT, 'onizleme.png')), { status: 200, headers: { 'Content-Type': 'image/png' } });
  return json({}, 404);
};

// H_SCEN=kismi: bu bilgisayar indirme yapiyor ve indirme kaydi bos (program inenleri kaydedemeden kapanmis gibi);
// iki urunlu yeni siparisin (#3331) ikinci tasarimi Teeinblue'da henuz uretilmemis
const KISMI_ONCE = [];
if (process.env.H_SCEN === 'kismi') {
  ORDERS.push(order(3331, { name: 'Yeni Gelen', il: 'Bursa', ilce: 'Nilüfer', total: 1198, ago: 12, items: [li(3331, P, '30x42 / Siyah'),
    { ...li(3331, 'Kişiye Özel İsim Posteri', '50x70 / Siyah'), id: 'gid://shopify/LineItem/33312', customAttributes: [CID, LINK('3331b'), PREV('3331b')] }] }));
  byNo.set(3331, ORDERS[ORDERS.length - 1]);
  GEC.add('/designs/3331b-1.png');
  const cp = path.join(ROOT, 'ud', 'config.json'), c = JSON.parse(fs.readFileSync(cp, 'utf8'));
  c.roles = { ...(c.roles || {}), download: true }; c._retryMs = 20;   // denemeler arasi bekleme kisa (gercekte 3-6-9 sn)
  c._runLimitMs = 6000;                                                  // kontrol 6 sn'yi gecerse takilmis sayilir (gercekte 15 dk)
  fs.writeFileSync(cp, JSON.stringify(c));
  const yuru = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) yuru(f); else KISMI_ONCE.push(path.relative(path.join(ROOT, 'BASKI'), f)); } };
  yuru(path.join(ROOT, 'BASKI'));
}

// H_SCEN=hazir: fisi yazdirilmis siparislerin tasarimlari yeniden indirilmis gibi siraya geri konur
if (process.env.H_SCEN === 'hazir') {
  const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
  const back = (size, name) => fs.copyFileSync(path.join(dp, size, '_Dizildi', name), path.join(dp, size, name));
  back('30x42', '3306-30x42-Siyah.png'); back('30x42', '3290-30x42-Siyah.png'); back('50x70', '3291-50x70-Naturel.png');   // fisi programdan yazdirilmis (zamani belli)
  back('30x42', '3312-30x42-Siyah-2Adet.png'); byNo.get(3312).tags.push('dhl-etiket');                                        // yalnizca DHL etiketi var (zamani belirsiz)
  // Paketlendi isareti: #3306 ve #3291'in yalnizca fisi yazdirilmis (sorulur); #3290 ve #3321 paketlenmis (sorulmadan dizilmez).
  // #3321 icin eskiden "dizilsin" denmis olsa da sonradan paketlendigi icin paketleme gecerlidir.
  { const sp = path.join(ROOT, 'ud', 'state.json'), st = JSON.parse(fs.readFileSync(sp, 'utf8'));
    delete st.packed['3306']; delete st.packed['3291'];
    st.packed['3321'] = Date.now() - 20 * 60000; st.packedBy['3321'] = 'Paket-1'; st.forceLay = { 3321: Date.now() - 5 * 3600e3 };
    fs.writeFileSync(sp, JSON.stringify(st)); }
  // Havalesi beklenen siparisin kargosu alinmamis (teklif bekliyor); iptal edilen siparisin kargosu alinmis
  Object.assign(SHIP.get(3310), { statusCode: 'GOT_OFFERS', providerCode: '', providerServiceCode: '', totalAmount: null, offers: { cheapest: HJ(3310), list: [HJ(3310)] }, responsiveLabelURL: null, labelURL: null, trackingNumber: '' });
  SHIP.set(3304, { ...SHIP.get(3301), id: 'S3304', createdAt: byNo.get(3304).createdAt, order: { orderCode: '#3304', orderNumber: gid(3304).replace(/\D/g, ''), sourceIdentifier: 'tuhalf' }, trackingNumber: 'HJ88003304' });
  // Hazir ama "basildi" isaretlenmemis sayfa: siparisinin fisi sayfadan ONCE yazdirilmis
  const sh = path.join(dp, '_Sayfalar', 'Sayfa-09-2600S');
  fs.writeFileSync(sh + '.psd', '8BPS');
  fs.writeFileSync(sh + '.json', JSON.stringify({ title: 'Sayfa-09-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720.01, created: Date.now(),
    items: [{ name: '3296-50x70-Siyah', fileName: '3296-50x70-Siyah.png', order: 3296, size: '50x70', color: 'Siyah', xMm: 3, yMm: 3, wMm: 500, hMm: 700 }] }));
  // Karisik sayfa: biri daha once hazirlanmis (#3295), digeri yeni (#3320)
  fs.renameSync(path.join(dp, '30x42', '3320-30x42-Siyah.png'), path.join(dp, '30x42', '_Dizildi', '3320-30x42-Siyah.png'));
  const sh2 = path.join(dp, '_Sayfalar', 'Sayfa-10-2600S');
  fs.writeFileSync(sh2 + '.psd', '8BPS');
  fs.writeFileSync(sh2 + '.json', JSON.stringify({ title: 'Sayfa-10-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720.01, created: Date.now(),
    items: [{ name: '3295-30x42-Siyah', fileName: '3295-30x42-Siyah.png', order: 3295, size: '30x42', color: 'Siyah', xMm: 3, yMm: 3, wMm: 300, hMm: 420 },
      { name: '3320-30x42-Siyah', fileName: '3320-30x42-Siyah.png', order: 3320, size: '30x42', color: 'Siyah', xMm: 304, yMm: 3, wMm: 300, hMm: 420 }] }));
}

// H_SCEN=tekrar: #3301'in tasarimi hazirlanmis ama henuz basilmamis bir sayfada bekliyor
if (process.env.H_SCEN === 'tekrar') {
  const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), sh = path.join(ROOT, 'BASKI', day, '_Sayfalar', 'Sayfa-09-2600S');
  fs.writeFileSync(sh + '.psd', '8BPS');
  fs.writeFileSync(sh + '.json', JSON.stringify({ title: 'Sayfa-09-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720.01, created: Date.now(),
    items: [{ name: '3301-30x42-Siyah', fileName: '3301-30x42-Siyah.png', order: 3301, size: '30x42', color: 'Siyah', xMm: 3, yMm: 3, wMm: 300, hMm: 420 }] }));
}

// H_SCEN=cok: tek seferde Sayfa-02 .. Sayfa-70 hazirlanmis, hicbiri basilmamis
if (process.env.H_SCEN === 'cok') {
  const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dir = path.join(ROOT, 'BASKI', day, '_Sayfalar');
  const names = ['3301-30x42-Siyah.png', '3306-30x42-Siyah.png', '3302-50x70-Naturel.png', '3311-50x70-Beyaz.png'];
  for (let n = 2; n <= 70; n++) {
    const big = n % 3 === 0, fn = names[(n % 2) + (big ? 2 : 0)], t = `Sayfa-${String(n).padStart(2, '0')}-${big ? '4600S' : '2600S'}`;
    fs.writeFileSync(path.join(dir, t + '.psd'), '8BPS');
    fs.writeFileSync(path.join(dir, t + '.json'), JSON.stringify({ title: t, printer: big ? 'b' : 'a', printerName: big ? 'Canon 4600S' : 'Canon 2600S', widthMm: big ? 1117.6 : 609.6, lengthMm: 720.01, created: Date.now() - 3600e3,
      items: [{ name: fn.slice(0, -4), fileName: fn, order: Number(fn.slice(0, 4)), size: big ? '50x70' : '30x42', color: 'Siyah', xMm: 3, yMm: 3, wMm: big ? 500 : 300, hMm: big ? 700 : 420 }] }));
  }
}

// H_SCEN=silinen: Shopify'dan silinmis siparislerin Geliver gonderileri duruyor
if (process.env.H_SCEN === 'silinen') {
  const G = (no, ek) => ({ id: 'S' + no, owner: 'org1', createdAt: iso(ek.ago || 3000), order: { orderCode: '#' + no, orderNumber: gid(no).replace(/\D/g, ''), sourceIdentifier: 'tuhalf' },
    recipientAddress: { name: ek.name, cityName: ek.il || '', districtName: ek.ilce || '', address1: ek.adr || 'Örnek Mah. Deneme Sok. No:1', phone: '+905550000000' },
    statusCode: ek.st || 'CREATED', providerCode: '', providerServiceCode: '', totalAmount: null, desi: 3, offers: ek.offer ? { cheapest: HJ(no), list: [HJ(no)] } : null,
    responsiveLabelURL: null, labelURL: null, trackingNumber: '', hasError: !!ek.err, lastErrorMessage: ek.err || '' });
  const ILCE = 'İlçe bulunamadı. Lütfen ilçeyi girin.';
  // Silinmis siparisler (Shopify'da yok): adres hatali iki gonderi + adresi duzgun, teklifi hazir bir gonderi
  SHIP.set(3280, G(3280, { name: 'S S', il: 'Sss', ilce: 'İLÇE_BULUNAMADI', adr: 'Sss Ssss', err: 'Şehir bulunamadı. Lütfen şehri girin.' }));
  SHIP.set(3281, G(3281, { name: 'Omer Eta', il: 'Trabzon', ilce: 'İLÇE_BULUNAMADI', adr: 'Avcılar mahaleesi', err: ILCE, ago: 2900 }));
  SHIP.set(3282, G(3282, { name: 'Serdar Deneme', il: 'Mersin', ilce: 'Yenişehir', st: 'GOT_OFFERS', offer: true, ago: 2800 }));
  // Duran siparis, adres hatali: listede KALMALI
  SHIP.set(3296, G(3296, { name: 'Naz Erdem', il: 'Muğla', ilce: 'İLÇE_BULUNAMADI', st: 'GOT_OFFERS', err: ILCE, ago: 1400 }));
  // Iptal edilmis siparis, adres hatali: adres hatalarinda gosterilmez; satiri "Tumu"nde kalir
  SHIP.set(3304, G(3304, { name: 'Arda Demir', il: 'Bursa', ilce: 'İLÇE_BULUNAMADI', err: ILCE, ago: 700 }));
  // Baska kaynaktan (pazaryeri) gelen, numarasi bizim aralikta olan adres hatali gonderi: bizim Shopify'da hic yok ama
  // silinmis DEGIL, listede KALMALI
  SHIP.set(3285, { ...G(3285, { name: 'Pazaryeri Müşterisi', il: 'Ankara', ilce: 'İLÇE_BULUNAMADI', err: ILCE, ago: 500 }), id: 'SP3285', order: { orderCode: '#3285', orderNumber: '998877', sourceIdentifier: 'pazaryeri' } });
  // #3282 silinmeden once programda "odendi" gorulmus (eski odeme bilgisi duruyor)
  { const sp = path.join(ROOT, 'ud', 'state.json'), st = JSON.parse(fs.readFileSync(sp, 'utf8'));
    st.pay = { ...(st.pay || {}), 3282: { cancelled: false, financial: 'PAID', gateways: ['iyzico'], shipping: 'Standart Kargo', shipped: false, at: Date.now() - 3 * 864e5 } };
    fs.writeFileSync(sp, JSON.stringify(st)); }
}

// H_SCEN=sifirla: "Baski al" sayfasini sifirla. Hazir ama basilmamis bes sayfa: tesekkur karti ve not karti da tasiyan
// bir sayfa, siradan bir sayfa, tasarim dosyasi klasorde olmayan bir sayfa (bozulamaz), 2 adetlik bir siparisin ilk
// baskisiyla (ikincisi henuz sirada) iptal edilmis bir siparisi tasiyan sayfa ve bilgisi (.json) olmayan bir PSD
// (bozulamaz). Basilmis iki sayfa durur.
if (process.env.H_SCEN === 'sifirla' || process.env.H_SCEN === 'elle' || process.env.H_SCEN === 'liste') {
  const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dir = path.join(ROOT, 'BASKI', day, '_Sayfalar');
  const it = (fn, x, big, y = 3) => ({ name: fn.slice(0, -4), fileName: fn, order: Number(fn.slice(0, 4)), size: big ? '50x70' : '30x42', color: 'Siyah', xMm: x, yMm: y, wMm: big ? 500 : 300, hMm: big ? 700 : 420 });
  const sayfa = (t, big, items, len = 720.01) => { fs.writeFileSync(path.join(dir, t + '.psd'), '8BPS');
    fs.writeFileSync(path.join(dir, t + '.json'), JSON.stringify({ title: t, printer: big ? 'b' : 'a', printerName: big ? 'Canon 4600S' : 'Canon 2600S', widthMm: big ? 1117.6 : 609.6, lengthMm: len, created: Date.now() - 3600e3, items })); };
  // Not karti bir baski dosyasidir (o da siraya doner); tesekkur kartinin dosyasi yoktur. Ikisi de "baski" sayilmaz
  const nk = path.join(ROOT, 'BASKI', day, '10x10', '_Dizildi'); fs.mkdirSync(nk, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'BASKI', day, '30x42', '_Dizildi', '3301-30x42-Siyah.png'), path.join(nk, '3301-10x10-NotKarti.png'));
  fs.utimesSync(path.join(nk, '3301-10x10-NotKarti.png'), Date.now() / 1000 - 7200, Date.now() / 1000 - 7200);   // sayfadan once kaydedilmis kart
  sayfa('Sayfa-09-2600S', false, [it('3301-30x42-Siyah.png', 3, false), it('3303-30x42-Beyaz-Urun-2.png', 304, false), { card: true, name: 'Teşekkür kartı', xMm: 3, yMm: 424, wMm: 100, hMm: 100 },
    { name: '3301-10x10-NotKarti', fileName: '3301-10x10-NotKarti.png', order: 3301, size: '10x10', color: 'NotKarti', note: true, xMm: 110, yMm: 424, wMm: 100, hMm: 100 }]);
  sayfa('Sayfa-10-4600S', true, [it('3302-50x70-Naturel.png', 3, true), it('3311-50x70-Beyaz.png', 504, true)]);
  sayfa('Sayfa-12-4600S', true, [it('3399-50x70-Siyah.png', 3, true)]);   // tasarim dosyasi klasorde yok
  sayfa('Sayfa-13-2600S', false, [it('3312-30x42-Siyah-2Adet.png', 3, false), it('3304-30x42-Siyah.png', 304, false)]);   // #3304 iptal
  // 2 adetlik dosyanin bir kopyasi Sayfa-13'te dizili, oteki sirada: dosya sirada durur, dizili sayimi 1'dir
  fs.renameSync(path.join(ROOT, 'BASKI', day, '30x42', '_Dizildi', '3312-30x42-Siyah-2Adet.png'), path.join(ROOT, 'BASKI', day, '30x42', '3312-30x42-Siyah-2Adet.png'));
  { const sp = path.join(ROOT, 'ud', 'state.json'), st = JSON.parse(fs.readFileSync(sp, 'utf8'));
    st.arranged = { ...(st.arranged || {}), '3312-30x42-Siyah-2Adet.png': 1 }; fs.writeFileSync(sp, JSON.stringify(st)); }
  fs.writeFileSync(path.join(dir, 'Sayfa-14-2600S.psd'), '8BPS');   // icinde ne oldugu bilinmeyen sayfa (.json yok)
  // Bu dosyalar yalnizca yeni sayfalarda dizili sayilsin (basilmis Sayfa-1 / Sayfa-2 kayitlarindan cikar)
  for (const n of [1, 2]) { const jp = path.join(dir, `Sayfa-${n}.json`), m = JSON.parse(fs.readFileSync(jp, 'utf8'));
    m.items = m.items.filter((i) => !/^(3301-|3302-|3303-30x42|3304-|3311-|3312-)/.test(i.fileName)).map((i) => ({ ...i, order: Number(i.fileName.slice(0, 4)) })); fs.writeFileSync(jp, JSON.stringify(m)); }
}

// H_SCEN=liste: bu bilgisayar indirme de yapiyor (her kontrol Siparisler ekraninin Shopify onbellegini bosaltir, ofisteki gibi)
if (process.env.H_SCEN === 'liste') { const cp = path.join(ROOT, 'ud', 'config.json'), c = JSON.parse(fs.readFileSync(cp, 'utf8')); c.roles = { ...(c.roles || {}), download: true }; fs.writeFileSync(cp, JSON.stringify(c)); }

// H_SCEN=adres: adresi hatali siparislerin tasarimi basilmaz
const ILCE_YOK = "ilçe bulunamadı — Shopify'da adresin 'Şehir' alanına ilçeyi yazıp tekrar deneyin";
const GEL_ILCE = 'İlçe bulunamadı. Lütfen ilçeyi girin.';
const gelHata = (no, on) => Object.assign(SHIP.get(no), on
  ? { statusCode: 'CREATED', providerCode: '', providerServiceCode: '', totalAmount: null, responsiveLabelURL: null, labelURL: null, trackingNumber: '', hasError: true, lastErrorMessage: GEL_ILCE,
    recipientAddress: { ...SHIP.get(no).recipientAddress, districtName: 'İLÇE_BULUNAMADI' } }
  : { hasError: false, lastErrorMessage: '', statusCode: 'OFFER_ACCEPTED', providerCode: 'HEPSIJET', providerServiceCode: 'HEPSIJET_STANDART', totalAmount: '94.5',
    responsiveLabelURL: `https://geliver.invalid/l/${no}`, labelURL: `https://geliver.invalid/l/${no}.pdf`, trackingNumber: 'HJ' + (88000000 + no),
    recipientAddress: { ...SHIP.get(no).recipientAddress, districtName: byNo.get(no).shippingAddress.city } });
if (process.env.H_SCEN === 'adres') {
  const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
  // Dizilmeyi bekleyenler: #3320 (standart kargo, Geliver adres hatasi), #3321 (kapida odeme, ilce bulunamadi, "adres-kontrol" etiketli),
  // #3313 (adresi duzgun: dizilir)
  fs.copyFileSync(path.join(dp, '50x70', '_Dizildi', '3313-50x70-Ceviz.png'), path.join(dp, '50x70', '3313-50x70-Ceviz.png'));
  gelHata(3320, true);
  ADR.sorun.set(3321, ILCE_YOK); ADR.etiket.add(3321);
  // Hazir ama basilmamis sayfa: #3302 (kapida odeme) + #3301 (standart). Adres hatasi sayfa hazirlandiktan SONRA cikacak.
  const sh = path.join(dp, '_Sayfalar', 'Sayfa-09-2600S');
  fs.writeFileSync(sh + '.psd', '8BPS');
  fs.writeFileSync(sh + '.json', JSON.stringify({ title: 'Sayfa-09-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720.01, created: Date.now(),
    items: [{ name: '3302-50x70-Naturel', fileName: '3302-50x70-Naturel.png', order: 3302, size: '50x70', color: 'Naturel', xMm: 3, yMm: 3, wMm: 500, hMm: 700 },
      { name: '3301-30x42-Siyah', fileName: '3301-30x42-Siyah.png', order: 3301, size: '30x42', color: 'Siyah', xMm: 504, yMm: 3, wMm: 300, hMm: 420 }] }));
  // Adresi duzgun siparisin basilmamis sayfasi (toplu yazdirmada "diger sayfa")
  const sh2 = path.join(dp, '_Sayfalar', 'Sayfa-10-2600S');
  fs.writeFileSync(sh2 + '.psd', '8BPS');
  fs.writeFileSync(sh2 + '.json', JSON.stringify({ title: 'Sayfa-10-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720.01, created: Date.now(),
    items: [{ name: '3311-50x70-Beyaz', fileName: '3311-50x70-Beyaz.png', order: 3311, size: '50x70', color: 'Beyaz', xMm: 3, yMm: 3, wMm: 500, hMm: 700 }] }));
  // Sorunlu siparisin (#3305) basilmamis sayfasi: adres disi bekletme
  const sh3 = path.join(dp, '_Sayfalar', 'Sayfa-11-2600S');
  fs.writeFileSync(sh3 + '.psd', '8BPS');
  fs.writeFileSync(sh3 + '.json', JSON.stringify({ title: 'Sayfa-11-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720.01, created: Date.now(),
    items: [{ name: '3305-50x70-Siyah', fileName: '3305-50x70-Siyah.png', order: 3305, size: '50x70', color: 'Siyah', xMm: 3, yMm: 3, wMm: 500, hMm: 700 }] }));
  // Bu sayfalardaki dosyalar yalnizca burada dizili sayilsin (basilmis Sayfa-1 / Sayfa-2 kayitlarindan cikar)
  for (const n of [1, 2]) { const jp = path.join(dp, '_Sayfalar', `Sayfa-${n}.json`), m = JSON.parse(fs.readFileSync(jp, 'utf8'));
    m.items = m.items.filter((i) => !/^33(01|02|05|11)-/.test(i.fileName)).map((i) => ({ ...i, order: Number(i.fileName.slice(0, 4)) })); fs.writeFileSync(jp, JSON.stringify(m)); }
  // Paketlenmis siparis (#3306): dosyasi yeniden sirada ve Geliver gonderisi hatali gorunuyor; isi bittigi icin adres yuzunden bekletilmez
  fs.copyFileSync(path.join(dp, '30x42', '_Dizildi', '3306-30x42-Siyah.png'), path.join(dp, '30x42', '3306-30x42-Siyah.png'));
  gelHata(3306, true);
  // Paketlenmis bir siparis daha (#3290): dosyasi sirada; adres hatasi SONRADAN cikacak (bildirim yazilmamali)
  fs.copyFileSync(path.join(dp, '30x42', '_Dizildi', '3290-30x42-Siyah.png'), path.join(dp, '30x42', '3290-30x42-Siyah.png'));
}

// H_SCEN=trendyol: Teeinblue token'i ayarlarda kayitli (H_NOTOKEN=1: girilmemis)
if ((process.env.H_SCEN === 'trendyol' || process.env.H_SCEN === 'tyeski') && process.env.H_NOTOKEN !== '1') { const cp = path.join(ROOT, 'ud', 'config.json'), c = JSON.parse(fs.readFileSync(cp, 'utf8')); c.trendyol = { tibToken: 'deneme-token' }; fs.writeFileSync(cp, JSON.stringify(c)); }

if (process.env.H_SCEN === 'tyeski') {
  const Ty0 = require('../../src/main/trendyol');
  const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day, '30x42');
  const it = { id: 'eski1', cid: 1087500, cname: 'Sarı Kırmızı Çubuklu Forma Arkası İsimli Numaralı Taraftar Poster Tablo', vid: 7620299, size: '30x42', color: 'Siyah', sizeLabel: '30x42 cm', colorLabel: 'Siyah',
    aid: 1510100, tid: 'template-300100', tname: '', values: {}, lines: [], qty: 1 };
  it.sig = Ty0.sigOf(it); Object.assign(it, { did: 'td-eski', dsig: it.sig, dstat: 'hazir', durl: 'https://cdn.teeinblue.com/designs/td-eski/td-eski-900073.png', dw: 3508, dh: 4961, dat: Date.now() - 3600e3, fstem: '10666000201-30x42-Siyah', fsig: it.sig });
  fs.copyFileSync(path.join(dp, '3320-30x42-Siyah.png'), path.join(dp, '10666000201-30x42-Siyah.png'));
  const sp = path.join(ROOT, 'ud', 'state.json'), st = JSON.parse(fs.readFileSync(sp, 'utf8'));
  // ikinci kayit: mesaji isim / numara diye okunmuyor (alanlar kendiliginden dolmaz); o da basilmaz
  const it2 = { ...it, id: 'eski2', vid: 7620303, color: 'Beyaz', colorLabel: 'Beyaz', fstem: '10666000205-30x42-Beyaz' };
  it2.sig = Ty0.sigOf(it2); it2.dsig = it2.sig; it2.fsig = it2.sig;
  fs.copyFileSync(path.join(dp, '3320-30x42-Siyah.png'), path.join(dp, '10666000205-30x42-Beyaz.png'));
  st.trendyol = { ...(st.trendyol || {}), 10666000201: { no: 10666000201, name: 'Kaan Yıldız', msg: 'isim: Kaan\nnumara: 7', createdAt: Date.now() - 3600e3, at: Date.now() - 3600e3, by: 'Ofis', items: [it] },
    10666000205: { no: 10666000205, name: 'Deniz Kaya', msg: 'Formanın arkasında oğlumun adı olsun, yedi numara', createdAt: Date.now() - 3500e3, at: Date.now() - 3500e3, by: 'Ofis', items: [it2] },
    // ucuncu kayit: ayni durumda ama paketlenmis (gonderilmis): yapilacak bir sey yok, listede isaretlenmez
    10666000207: { no: 10666000207, name: 'Ece Demir', msg: 'isim: Ece numara: 9', createdAt: Date.now() - 90e6, at: Date.now() - 90e6, by: 'Ofis', items: [{ ...it, id: 'eski3', fstem: '10666000207-30x42-Siyah' }] } };
  // dorduncu kayit: paketlenmis ama sonradan tekrar baskiya alinmis: yeniden basilacagi icin yine isaretlenir
  st.trendyol[10666000208] = { no: 10666000208, name: 'Mert Aydın', msg: 'isim: Mert numara: 3', createdAt: Date.now() - 90e6, at: Date.now() - 90e6, by: 'Ofis', items: [{ ...it, id: 'eski4', fstem: '10666000208-30x42-Siyah' }] };
  st.packed = { ...(st.packed || {}), 10666000207: Date.now() - 80e6, 10666000208: Date.now() - 80e6 };
  st.tekrar = { ...(st.tekrar || {}), 10666000208: Date.now() - 10e6 };
  fs.writeFileSync(sp, JSON.stringify(st));
}

if (process.env.H_SCEN === 'not') byNo.get(3320).note = 'Hediye olarak gidecek. Not: “İyi ki doğdun Kaan, nice mutlu yıllara!”';

// Yazici yok: yazdirma basarili sayilir, etiket yazicisi kurulu gorunur
const PRINTED = [];
// PJOBS: her yazdirma isinin yazicisi, istenen kagit ve (A4 etiket sayfasiysa) sayfa sayfa gozlerin yeri (mm, sayfanin sol ustune gore).
// Yerler yazdirilan belgenin kendisinden, Chromium'un yerlesiminden olculur: goz kutusu ve icindeki fis resmi.
const PJOBS = [];
const GOZ_OLC = `(() => { const mm = (v) => Math.round(v * 25.4 / 96 * 100) / 100;
  return [...document.querySelectorAll('.pg')].map((pg) => { const p = pg.getBoundingClientRect();
    return [...pg.querySelectorAll('.c')].map((c) => { const r = c.getBoundingClientRect(), im = c.querySelector('img'), ir = im && im.getBoundingClientRect();
      return { cell: Number(c.dataset.cell), x: mm(r.left - p.left), y: mm(r.top - p.top), w: mm(r.width), h: mm(r.height),
        img: im ? { ok: im.complete && im.naturalWidth > 0, x: mm(ir.left - r.left), y: mm(ir.top - r.top), w: mm(ir.width), h: mm(ir.height) } : null }; }); }); })()`;
app.on('web-contents-created', (_e, wc) => {
  wc.getPrintersAsync = async () => [{ name: 'ZJ-9210', displayName: 'ZJ-9210 Etiket', isDefault: false }, { name: 'Canon 2600S', displayName: 'Canon 2600S', isDefault: true }, { name: 'EPSON L3250 Series', displayName: 'EPSON L3250 Series', isDefault: false }];
  wc.print = (o, cb) => {
    PRINTED.push(o.deviceName || '?');
    const job = { printer: o.deviceName || '?', pageSize: o.pageSize, silent: o.silent, pages: null };
    PJOBS.push(job);
    const bitir = () => setTimeout(() => cb && cb(process.env.H_PRINTFAIL !== '1', process.env.H_PRINTFAIL === '1' ? 'yazici kapali' : undefined), 120);
    wc.executeJavaScript(GOZ_OLC).then((v) => { job.pages = v; }, () => { job.pages = []; }).then(bitir);
  };
  // H_PDFFAIL=1: hazir HTML fis PDF'e cevrilemiyor (A4 etiket sayfasina yerlestirilemez)
  const pdf = wc.printToPDF.bind(wc);
  wc.printToPDF = (o) => (process.env.H_PDFFAIL === '1' ? Promise.reject(new Error('PDF hazırlanamadı')) : pdf(o));
});
process.on('unhandledRejection', (e) => console.log('UNHANDLED', e && e.stack || e));

require(path.join(APP, 'src', 'main', 'main.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  await sleep(600);
  const win = BrowserWindow.getAllWindows().find((w) => /index\.html/.test(w.webContents.getURL())) || BrowserWindow.getAllWindows()[0];
  const errs = [];
  win.webContents.on('console-message', (_e, level, message, line, src) => { if (level >= 2) errs.push(`${path.basename(String(src))}:${line} ${message}`); });
  if (win.webContents.isLoading()) await new Promise((r) => win.webContents.once('did-finish-load', r));
  win.setSize(1440, 900); win.show();
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const shot = async (name, w = win) => {
    if (ONLY.length && !ONLY.some((x) => name.startsWith(x))) return;
    await sleep(350);
    fs.writeFileSync(path.join(OUT, name + '.png'), (await w.webContents.capturePage()).toPNG());
    console.log('shot', name);
  };
  const submit = async (text, wait = 900) => { await js(`pkSubmit(${JSON.stringify(String(text))})`); await sleep(wait); };
  const state = () => js(`JSON.stringify(PK ? { no: PK.info && PK.info.no, st: document.querySelector('#pkCard').className, done: !!PK.done, busy: PK.busy || '', err: PK.error || '', hint: PK.hint || '', title: (document.querySelector('.pk-bt b') || {}).textContent } : null)`);
  const log = async (label) => console.log(label.padEnd(26), await state());
  await sleep(5500);   // ilk kontrol + siparis listesi

  if (process.env.H_SCEN === 'fail') {
    try {
      await js(`setView('pack')`); await sleep(1000);
      // yazici hata veriyor: paket "paketlendi" olmaz, fis penceresi gorunur olur
      await submit(Kod.pieceCode(3301, 0, 1, '30x42', 'Siyah'), 2600); await log('yazici hatasi'); await shot('f1-yazici-hatasi');
      console.log('  paketlendi mi:', await js(`window.api.packList().then((r) => r.today.some((x) => x.no === 3301) || r.shelf.some((x) => x.no === 3301))`));
      const lw = BrowserWindow.getAllWindows().find((w) => /labels\.html/.test(w.webContents.getURL()));
      console.log('  fis penceresi gorunur:', !!(lw && lw.isVisible())); if (lw) { await shot('f2-fis-penceresi', lw); lw.destroy(); }
      // etiket yazicisi secilmemis: onizleme penceresi
      await js(`window.api.saveConfig({ kargo: { printer: '' } }).then((r) => { CFG = r.config; })`); await sleep(300);
      await submit(Kod.pieceCode(3311, 0, 1, '50x70', 'Beyaz'), 900); await js(`pkColor('BEYAZ', false)`); await sleep(2200); await log('yazici secilmemis'); await shot('f3-yazici-secilmemis');
      for (const w of BrowserWindow.getAllWindows()) if (/labels\.html/.test(w.webContents.getURL())) w.destroy();
      // Shopify'a ulasilamiyor
      process.env.H_OFFLINE = '1';
      await submit(Kod.pieceCode(3305, 0, 1, '50x70', 'Siyah'), 1200); await log('cevrimdisi + sorunlu'); await shot('f4-cevrimdisi-sorunlu');
      await submit(Kod.pieceCode(3313, 0, 1, '50x70', 'Ceviz'), 1200); await log('cevrimdisi'); await shot('f5-cevrimdisi');
      await submit('9999', 1200); await log('cevrimdisi + yok'); await shot('f6-cevrimdisi-yok');
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'hazir') {
    try {
      const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'yok: ' + ${JSON.stringify(sel)}; b.click(); return 'ok'; })()`);
      const plan = () => js(`window.api.plan(true).then((p) => JSON.stringify({ labeled: p.labeled, sira: [...new Set(p.sheets.flatMap((s) => s.items).map((i) => Number(i.order)))].sort(), paketlenmis: p.packed }))`);
      const ask = () => js(`document.querySelector('#askBg').classList.contains('hidden') ? null : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent), odak: document.activeElement && document.activeElement.textContent })`);
      await js(`setView('plan')`); await sleep(1500);
      console.log('1 dizilecekler      ', await plan(), '|', await js(`document.querySelector('#planSummary').textContent`)); await shot('h1-fisi-yazdirilmis');
      console.log('  listeden sec      ', await click('#btnHandPick')); await sleep(400); await click('[data-hand="3321"]');
      await js(`document.querySelector('#handForm').scrollIntoView({ block: 'center' })`); await shot('h2-listeden-sec');
      await click('[data-hand="3321"]'); await js(`document.querySelector('.main').scrollTop = 0`);
      console.log('  secili gelenler   ', await js(`[...document.querySelectorAll('#labList .pick')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' ') + ' | ' + document.querySelector('#btnLabMark').textContent`)); await shot('h3-secim');
      console.log('  basildi isaretle  ', await click('#btnLabMark')); await sleep(2200);
      console.log('2 isaretten sonra   ', await plan(), '| toast:', await js(`document.querySelector('#toast').textContent`)); await shot('h4-isaretlendi');
      await js(`setView('sheets')`); await sleep(1300); await shot('h5-baski-al');
      // yazdirma: siparisinin fisi sayfadan once yazdirilmis sayfa
      console.log('3 Sayfa-09 yazdir   ', await js(`(() => { const b = [...document.querySelectorAll('[data-print]')].find((x) => /Sayfa-09/.test(x.dataset.print)); if (!b) return 'dugme yok'; b.click(); return 'ok'; })()`)); await sleep(1500);
      console.log('  soru              ', await ask()); await shot('h6-sayfa-sorusu');
      console.log('  basildi isaretle  ', await click('#askBtns [data-ask="2"]')); await sleep(1500);
      console.log('  toast             ', await js(`document.querySelector('#toast').textContent`), '| basilmamis sayfa:', await js(`SHEETS.filter((s) => !s.printedAt).map((s) => s.name).join(',') || '-'`));
      // karisik sayfa: yalnizca biri daha once hazirlanmis
      await js(`SHEET_TAB = 'todo'; loadSheets()`); await sleep(1000); await shot('h6b-karisik-sayfa');
      console.log('3b Sayfa-10 yazdir  ', await js(`(() => { const b = [...document.querySelectorAll('[data-print]')].find((x) => /Sayfa-10/.test(x.dataset.print)); if (!b) return 'dugme yok'; b.click(); return 'ok'; })()`)); await sleep(1500);
      console.log('  soru              ', await ask()); await shot('h6c-karisik-soru');
      console.log('  vazgec            ', await click('#askBtns [data-ask="0"]')); await sleep(600);
      console.log('  basilmisi cikar   ', await js(`(() => { const b = [...document.querySelectorAll('.od-warn.lab [data-relay]')].find((x) => /Sayfa-10/.test(x.dataset.relay)); if (!b) return 'dugme yok'; b.click(); return 'ok'; })()`)); await sleep(1200);
      console.log('  onay              ', (JSON.parse(await ask() || '{}')).t, await click('#askBtns [data-ask="1"]')); await sleep(2500);
      console.log('  toast             ', await js(`document.querySelector('#toast').textContent`), '|', await plan());
      await js(`SHEET_TAB = 'done'; loadSheets()`); await sleep(1200); await shot('h7-basilanlar');
      // dizme sorusu: fisi yazdirilmis bir siparis yeniden siraya girer
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      fs.copyFileSync(path.join(dp, '30x42', '_Dizildi', '3306-30x42-Siyah.png'), path.join(dp, '30x42', '3306-30x42-Siyah.png'));
      await sleep(16000);   // klasor onbellegi (15 sn)
      await js(`setView('plan')`); await sleep(1500); await shot('h7b-yeniden-sirada');
      console.log('4 yeniden sirada    ', await plan());
      console.log('  sayfalari hazirla ', await click('#btnBuild')); await sleep(1800);
      console.log('  soru              ', await ask()); await shot('h8-dizme-sorusu');
      console.log('  basildi, dizme    ', await click('#askBtns [data-ask="2"]')); await sleep(3500);
      console.log('5 sonra             ', await plan(), '| toast:', await js(`document.querySelector('#toast').textContent`), '| soru acik:', !!(await ask()));
      if (await ask()) { console.log('  kalan soru        ', await ask()); await click('#askBtns [data-ask="0"]'); await sleep(500); }
      // Kargo fisleri
      await js(`setView('kargo')`); await sleep(2500); await shot('h9-kargo-gonderilmedi');
      console.log('6 kargo gonderilmedi', await js(`JSON.stringify({ durum: KSTATE, dugme: [...document.querySelectorAll('#kargoState button')].map((b) => b.textContent + (b.classList.contains('active') ? '*' : '')), sira: [...document.querySelectorAll('#kargoRows tr')].map((r) => r.classList.contains('k-div') ? '|' : (r.querySelector('.no span') || {}).textContent) })`));
      await click('#kargoState [data-ks="all"]'); await sleep(600); await shot('h10-kargo-tumu');
      console.log('  kargo tumu        ', await js(`JSON.stringify([...document.querySelectorAll('#kargoRows tr')].map((r) => (r.querySelector('.no span') || {}).textContent))`), '|', await js(`document.querySelector('#kargoInfo').textContent`));
      // arama: siparis numarasiyla (gonderilmis siparis de bulunur), alici adiyla, bulunamayan, temizleme
      const ara = async (t) => { await js(`(() => { const e = document.querySelector('#kargoSearch'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(350);
        return js(`JSON.stringify({ sira: [...document.querySelectorAll('#kargoRows tr')].map((r) => r.classList.contains('k-div') ? '|' : (r.querySelector('.no span') ? r.querySelector('.no span').textContent + (/Gönderildi/.test(r.textContent) ? ' (gönderildi)' : '') : r.textContent.trim().slice(0, 90))), bilgi: document.querySelector('#kargoInfo').textContent, secim: [...document.querySelectorAll('#kargoState button')].map((b) => b.textContent + (b.classList.contains('active') ? '*' : '')).join(' ') + (document.querySelector('#kargoState').classList.contains('dim') ? ' (soluk)' : '') })`); };
      await click('#kargoState [data-ks="open"]'); await sleep(400);
      console.log('6b ara 3295         ', await ara('3295')); await shot('h10b-kargo-arama');
      console.log('  ara #3291         ', await ara('#3291'));
      console.log('  ara 33            ', await ara('33'));
      console.log('  ara irem          ', await ara('irem'));
      console.log('  ara 9999          ', await ara('9999'));
      console.log('  secime basinca    ', await click('#kargoState [data-ks="open"]'), await js(`JSON.stringify({ kutu: document.querySelector('#kargoSearch').value, satir: document.querySelectorAll('#kargoRows tr').length, durum: KSTATE })`));
      await ara('3301'); await js(`setView('home')`); await sleep(600); await js(`setView('kargo')`); await sleep(900);
      console.log('  yeniden acilinca  ', await js('KSTATE'), '| arama kutusu:', JSON.stringify(await js(`document.querySelector('#kargoSearch').value`)), '| satir:', await js(`document.querySelectorAll('#kargoRows tr').length`));
      // yeniden indir (sadece hazirlanmamis): gonderilmis, paketlenmis ve fisi yazdirilmis siparisler inmez
      const day7 = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d));
      fs.rmSync(path.join(ROOT, 'BASKI', day7, '50x70', '3321-50x70-Naturel.png'), { force: true });   // paketlenmis siparisin dosyasi yok: yeniden inmemeli
      console.log('7 yeniden indir     ', await js(`window.api.redownload(3290, true).then((r) => JSON.stringify({ indi: r.files, vardi: r.skipped || 0, gonderilmis: r.shipped || 0, paketlenmis: r.packedSkip || 0, fisli: r.prepared || 0, hata: r.error || null }))`), '| 3321 dosyasi:', fs.existsSync(path.join(ROOT, 'BASKI', day7, '50x70', '3321-50x70-Naturel.png')) ? 'INDI' : 'inmedi');
      console.log('  etkinlik          ', await js(`(document.querySelector('#toast') || {}).textContent`));
      // "Geri al": paketlendi isareti kalkinca tasarim kendiliginden siraya doner
      console.log('8 geri al once      ', await plan());
      await js(`window.api.packUndo(3290)`); await sleep(1200);
      console.log('  geri al sonra     ', await plan());
      // Paketleme listesi: siparis numarasina gore sirali, basliga tiklaninca degisir
      await js(`setView('pack')`); await sleep(1500); await click('#pkTab [data-t="shelf"]'); await sleep(900);
      const rows = () => js(`JSON.stringify({ sira: [...document.querySelectorAll('#pkRows tr .no span:not(.qty-badge)')].map((x) => x.textContent), baslik: [...document.querySelectorAll('#pkHead .th-sort')].map((b) => b.textContent.trim() + (b.classList.contains('on') ? '*' : '')) })`);
      console.log('9 rafta bekleyen    ', await rows()); await shot('h11-paketleme-sirali');
      await click('#pkHead [data-pksort="no"]'); await sleep(400); console.log('  numara (ters)     ', await rows());
      await click('#pkHead [data-pksort="at"]'); await sleep(400); console.log('  zamana gore       ', await rows());
      await click('#pkHead [data-pksort="no"]'); await sleep(400); console.log('  yeniden numara    ', await rows());
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=liste: "Baski al" listesi agi beklemez. Sayfa basildi isaretlenince (ya da basilinca) Shopify yavas olsa da
  // "Basilacaklar"dan hemen cikar; ekran eski kalmissa basilmis sayfa sorulmadan yeniden basilmaz.
  if (process.env.H_SCEN === 'liste') {
    try {
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const bekle = async (fn, ms = 30000, step = 200) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(step); } };
      const bos = () => bekle(() => js(`!STATUS.running && !!STATUS.lastCheck`), 60000, 200);
      const kartlar = async () => JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#sheets .sheet-card .sheet-info b')].map((b) => b.textContent).sort())`));
      const sayac = () => js(`document.querySelector('#sheetsCount').textContent + '|' + document.querySelector('#btnPrintAll').lastChild.textContent`);
      const isaretle = (ad) => js(`(() => { const c = [...document.querySelectorAll('#sheets .sheet-card')].find((x) => x.querySelector('.sheet-info b').textContent === ${JSON.stringify(ad)}); const b = c && c.querySelector('[data-mark]'); if (!b) return 'yok'; b.click(); return b.dataset.on ? 'isaretle' : 'geri al'; })()`);
      // 0) Program yeni acildi, kargo listesi henuz gelmedi (Geliver yavas). "Baski al" listesi kargo listesini beklemez
      await js(`setView('sheets')`); await sleep(2500);
      const kErken = await kartlar(), kgVar = await js(`!!KG`);
      console.log('0 kargo gelmeden    ', JSON.stringify({ kartlar: kErken.length, kargoListesi: kgVar }));
      beklenen('0 kargo listesi gelmeden sayfalar gorunmedi', kErken.length === 5 && kgVar === false, { kErken, kgVar });
      KARGO_YAVAS.ms = 0;
      beklenen('0 kargo listesi gelmedi', await bekle(() => js(`!!KG`), 40000, 300));
      await bos(); await sleep(1500);
      const k0 = await kartlar();
      console.log('0 basilacaklar      ', JSON.stringify(k0), await sayac());

      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      const S = (ad) => path.join(dp, '_Sayfalar', ad + '.psd');
      const gunluk = async () => JSON.parse(await js(`window.api.init().then((r) => JSON.stringify(r.logs.map((l) => l.level + ' ' + l.msg)))`));
      const soru = () => js(`document.querySelector('#askBg').classList.contains('hidden') ? null : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns [data-ask]')].map((x) => x.textContent) })`).then((x) => (x ? JSON.parse(x) : null));
      // Baski istegini yapar; cikan her soruyu ilk dugmeyle (vazgec) kapatir. Donus: sorulan sorular ve istegin sonucu
      const bas = async (yollar, opts) => {
        let sonuc = null; const sorular = [];
        const pr = js(`window.api.print(${JSON.stringify(yollar)}${opts ? ', ' + JSON.stringify(opts) : ''}).then((r) => JSON.stringify(r))`).then((x) => { sonuc = JSON.parse(x); });
        for (let i = 0; i < 160 && !sonuc; i++) { const q = await soru(); if (q) { sorular.push(q); await js(`document.querySelector('#askBtns [data-ask="0"]').click()`); await sleep(350); } else await sleep(150); }
        await pr; return { sorular, sonuc };
      };
      beklenen('0 basilacak sayfalar', ayni(k0, ['Sayfa-09-2600S', 'Sayfa-10-4600S', 'Sayfa-12-4600S', 'Sayfa-13-2600S', 'Sayfa-14-2600S']) && (await sayac()) === '5|Basılmamışları bas (5)', [k0, await sayac()]);
      // Shopify'dan gelen bilgi degisince (siparise ikinci urun eklendi) yerel listeler yeniden cizilir: kartta "2 ürün" isareti
      const rozet = () => js(`(() => { const c = [...document.querySelectorAll('#sheets .sheet-card')].find((x) => x.querySelector('.sheet-info b').textContent === 'Sayfa-10-4600S'); return c ? [...c.querySelectorAll('.qty-badge')].map((b) => b.textContent).join('|') : 'kart yok'; })()`);
      const r0 = await rozet();
      byNo.get(3311).lineItems.nodes.push({ id: 'gid://shopify/LineItem/33119', title: 'Çerçeve Askı Aparatı', quantity: 1, currentQuantity: 1, variantTitle: null, customAttributes: [] });
      await js(`void loadOrdersPage(true)`); await sleep(1500);
      const r1 = await rozet();
      console.log('  urun adedi isareti', JSON.stringify([r0, r1]));
      beklenen('0 siparis bilgisi degisince kartlar yeniden cizilmedi', r0 === '' && r1 === '2 ürün', [r0, r1]);

      // 1) Shopify yavas (siparis listesi 8 sn'de geliyor) ve liste onbellegi eskimis (kontrol yeni bitti). Sayfa isaretlenince
      //    "Basilacaklar"dan HEMEN cikar, sayac duser; siparis listesi beklenmez
      SHOP_YAVAS.ms = 8000;
      const n0 = SHOP_YAVAS.n;
      await js(`window.api.checkNow()`); await bos(); await sleep(2000);   // yenileme Shopify'i bekliyor (kargo listesi bu arada gelmis olur)
      beklenen('1 siparis listesi Shopify\'dan istenmedi', SHOP_YAVAS.n - n0 === 1, SHOP_YAVAS.n - n0);
      let t0 = Date.now();
      beklenen('1 isaretleme dugmesi', (await isaretle('Sayfa-10-4600S')) === 'isaretle');
      await sleep(1500);
      let k = await kartlar();
      console.log('1 yavas Shopify     ', JSON.stringify({ ms: Date.now() - t0, k, sayac: await sayac() }));
      beklenen('1 basilan sayfa Basilacaklar\'da kaldi (liste agi bekliyor)', !k.includes('Sayfa-10-4600S') && k.length === 4 && (await sayac()) === '4|Basılmamışları bas (4)', [k, await sayac()]);
      // ag istegi surerken ikinci sayfa da hemen cikar (yerel yenileme, suren ag isteginin arkasinda siraya girmez)
      t0 = Date.now();
      beklenen('1 ikinci isaretleme', (await isaretle('Sayfa-13-2600S')) === 'isaretle');
      await sleep(1500); k = await kartlar();
      beklenen('1 ikinci sayfa Basilacaklar\'da kaldi', ayni(k, ['Sayfa-09-2600S', 'Sayfa-12-4600S', 'Sayfa-14-2600S']) && (await sayac()) === '3|Basılmamışları bas (3)', [k, await sayac()]);
      // "Basilanlar" sekmesi: eldeki listeyle hemen cizilir, ikisi de orada
      await js(`document.querySelector('#sheetTab [data-t="done"]').click()`); await sleep(400);
      const basilan = await kartlar();
      beklenen('1 Basilanlar sekmesi', ['Sayfa-10-4600S', 'Sayfa-13-2600S'].every((x) => basilan.includes(x)) && !basilan.includes('Sayfa-09-2600S'), basilan);
      await js(`document.querySelector('#sheetTab [data-t="todo"]').click()`); await sleep(400);
      // Shopify cevabi geldikten sonra da liste ayni (gec gelen cevap basilmis sayfayi geri getirmez)
      await sleep(9000); k = await kartlar();
      console.log('  cevaptan sonra    ', JSON.stringify(k), await sayac());
      beklenen('1 Shopify cevabindan sonra liste degisti', ayni(k, ['Sayfa-09-2600S', 'Sayfa-12-4600S', 'Sayfa-14-2600S']) && (await sayac()) === '3|Basılmamışları bas (3)', [k, await sayac()]);
      await shot('l1-basilacaklar');

      // 2) Siparisler listesi: Shopify cevabi beklenirken isaretlenen sayfanin siparisi, cevap gelince "basildi" gorunur
      //    (baski durumu cevaptan SONRA okunur; eskiden sorgudan once okunup eski haliyle donuyordu)
      SHOP_YAVAS.ms = 3000;
      const det = js(`window.api.ordersDetail(true, 14).then((r) => JSON.stringify((r.rows.find((o) => o.no === 3301) || {}).local || null))`);
      await sleep(600);
      await js(`window.api.markPrinted(${JSON.stringify(S('Sayfa-09-2600S'))}, true)`);
      const l3301 = JSON.parse(await det);
      console.log('2 siparis listesi   ', JSON.stringify(l3301 && l3301.files.map((f) => [f.name, f.printed])));
      beklenen('2 cevap beklenirken basilan siparis eski haliyle dondu', !!l3301 && l3301.files.length >= 1 && l3301.files.every((f) => f.printed), l3301);
      SHOP_YAVAS.ms = 0;
      await sleep(1500);
      beklenen('2 Basilacaklar', ayni(await kartlar(), ['Sayfa-12-4600S', 'Sayfa-14-2600S']), await kartlar());

      // 3) Kayitta basilmis sayfa "ilk baski" olarak istenirse (ekran eski kalmis) sorulmadan yeniden basilmaz
      let g0 = (await gunluk()).length;
      let r = await bas([S('Sayfa-10-4600S')], { ilk: true });
      console.log('3 tek sayfa         ', JSON.stringify(r));
      beklenen('3 basilmis sayfa sorulmadan basilacakti', r.sorular.length === 1 && r.sorular[0].t === 'Bu sayfa daha önce basılmış' && /^Sayfa-10-4600S basıldı olarak kayıtlı \(bugün \d\d:\d\d\)\.$/.test(r.sorular[0].m)
        && /ikinci kez çıkar/.test(r.sorular[0].d) && ayni(r.sorular[0].b, ['Vazgeç', 'Yeniden bas']) && ayni(r.sonuc, { canceled: true, files: [] }), r);
      // toplu baski: hepsi basilmissa hicbir sey basilmaz, soru da sorulmaz
      r = await bas([S('Sayfa-10-4600S'), S('Sayfa-13-2600S'), S('Sayfa-09-2600S')], { ilk: true });
      let lg = (await gunluk()).slice(g0);
      console.log('  toplu (hepsi)     ', JSON.stringify(r), JSON.stringify(lg.filter((l) => /Zaten basılmış/.test(l))));
      beklenen('3 toplu: hepsi basilmis', ayni(r.sorular, []) && ayni(r.sonuc, { files: [], already: 3 }) && lg.includes('info Zaten basılmış, yeniden basılmadı: Sayfa-09-2600S, Sayfa-10-4600S, Sayfa-13-2600S'), [r, lg]);
      // toplu baski: basilmis olan atlanir, basilmamis olan basilmaya devam eder (bu denemede Photoshop yok: oraya kadar gelir)
      g0 = (await gunluk()).length;
      r = await bas([S('Sayfa-10-4600S'), S('Sayfa-12-4600S')], { ilk: true });
      lg = (await gunluk()).slice(g0);
      console.log('  toplu (karisik)   ', JSON.stringify({ sorular: r.sorular.map((q) => q.t), sonuc: r.sonuc }), JSON.stringify(lg));
      beklenen('3 toplu: basilmis atlanmadi', lg.includes('info Zaten basılmış, yeniden basılmadı: Sayfa-10-4600S') && !r.sorular.some((q) => q.t === 'Bu sayfa daha önce basılmış')
        && !(r.sonuc && r.sonuc.already === 2) && (r.sorular.length > 0 || !!(r.sonuc && r.sonuc.error)), [r, lg]);
      // "Tekrar bas" (bilerek yeniden baski) ve basilmamis sayfanin ilk baskisi: bu soru sorulmaz
      g0 = (await gunluk()).length;
      const tekrar = await bas([S('Sayfa-10-4600S')]), ilk = await bas([S('Sayfa-12-4600S')], { ilk: true });
      lg = (await gunluk()).slice(g0);
      console.log('  tekrar / ilk      ', JSON.stringify({ tekrar: [tekrar.sorular.map((q) => q.t), tekrar.sonuc], ilk: [ilk.sorular.map((q) => q.t), ilk.sonuc] }));
      beklenen('3 bilerek yeniden baskida / ilk baskida soruldu', ![...tekrar.sorular, ...ilk.sorular].some((q) => q.t === 'Bu sayfa daha önce basılmış') && !lg.some((l) => /Zaten basılmış/.test(l))
        && (tekrar.sorular.length > 0 || !!(tekrar.sonuc && tekrar.sonuc.error)) && (ilk.sorular.length > 0 || !!(ilk.sonuc && ilk.sonuc.error)), [tekrar, ilk, lg]);

      // 4) Ekrandan: listesi eski kalmis ekranda (yenileme durdurulmus) basilmis sayfanin "Print"ine basilinca sorulur;
      //    "Basilmamislari bas" basilmis sayfayi atlar
      await js(`window.__ls = loadSheets; loadSheets = async () => {}; void 0`);
      await js(`window.api.markPrinted(${JSON.stringify(S('Sayfa-12-4600S'))}, true)`); await sleep(900);
      k = await kartlar();
      beklenen('4 ekran eski kalmadi (deneme kurulamadi)', ayni(k, ['Sayfa-12-4600S', 'Sayfa-14-2600S']), k);
      await js(`(() => { const c = [...document.querySelectorAll('#sheets .sheet-card')].find((x) => x.querySelector('.sheet-info b').textContent === 'Sayfa-12-4600S'); c.querySelector('[data-print]').click(); })()`);
      let q = await bekle(soru, 6000, 150);
      console.log('4 eski ekran        ', JSON.stringify(q && { t: q.t, m: q.m, b: q.b }));
      beklenen('4 eski ekrandaki Print sorulmadan basacakti', !!q && q.t === 'Bu sayfa daha önce basılmış' && /^Sayfa-12-4600S basıldı olarak kayıtlı/.test(q.m), q);
      if (q) { await js(`document.querySelector('#askBtns [data-ask="0"]').click()`); await sleep(600); }
      g0 = (await gunluk()).length;
      await js(`document.querySelector('#btnPrintAll').click()`);
      // basilmamis tek sayfa (Sayfa-14: bilgisi yok) icin baski surer: soru cikarsa vazgecilir, cikmazsa Photoshop hatasi doner
      for (let i = 0; i < 40; i++) { const x = await soru(); if (x) { beklenen('4 toplu baskida basilmis sayfa soruldu', x.t !== 'Bu sayfa daha önce basılmış', x); await js(`document.querySelector('#askBtns [data-ask="0"]').click()`); await sleep(350); } else await sleep(150); }
      lg = (await gunluk()).slice(g0);
      console.log('  Basilmamislari bas', JSON.stringify(lg), JSON.stringify(await js(`document.querySelector('#toast').textContent`)));
      beklenen('4 Basilmamislari bas basilmis sayfayi atlamadi', lg.includes('info Zaten basılmış, yeniden basılmadı: Sayfa-12-4600S'), lg);
      await js(`loadSheets = window.__ls; void 0`); await js(`refreshAll()`); await sleep(1200);
      k = await kartlar();
      beklenen('4 yenilenince liste', ayni(k, ['Sayfa-14-2600S']) && (await sayac()) === '1|Basılmamışları bas (1)', [k, await sayac()]);
      const st = JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      beklenen('4 basildi isaretleri', ['Sayfa-09-2600S', 'Sayfa-10-4600S', 'Sayfa-12-4600S', 'Sayfa-13-2600S'].every((x) => st.printed[S(x)] > 0) && !st.printed[S('Sayfa-14-2600S')], Object.keys(st.printed).map((x) => path.basename(x)));
      // "Basilanlar"daki kartin "Tekrar bas"i: bilerek yeniden baski, bu soru sorulmaz (siradaki olagan soru gelir)
      await js(`document.querySelector('#sheetTab [data-t="done"]').click()`); await sleep(500);
      const dugme = await js(`(() => { const c = [...document.querySelectorAll('#sheets .sheet-card')].find((x) => x.querySelector('.sheet-info b').textContent === 'Sayfa-10-4600S'); const b = c && c.querySelector('[data-print]'); if (!b) return 'yok'; b.click(); return b.textContent.trim(); })()`);
      q = await bekle(soru, 6000, 150);
      console.log('  Tekrar bas        ', JSON.stringify({ dugme, soru: q && q.t }));
      beklenen('4 Tekrar bas\'ta basilmis diye soruldu', dugme === 'Tekrar bas' && !!q && q.t !== 'Bu sayfa daha önce basılmış', { dugme, q });
      if (q) { await js(`document.querySelector('#askBtns [data-ask="0"]').click()`); await sleep(600); }
      await js(`document.querySelector('#sheetTab [data-t="todo"]').click()`); await sleep(400);

      // 5) Baska bilgisayarda basilan sayfa (ortak kayitta "basildi"; bu bilgisayarin ekrani henuz yenilenmedi): basmadan once
      //    ortak kayit okunur, sayfa sorulmadan yeniden basilmaz
      const Ortak = require(path.join(APP, 'src', 'main', 'shared.js')), kok = path.join(ROOT, 'BASKI'), ortak = Ortak.read(kok);
      ortak.printed = ortak.printed || {};
      ortak.printed[Ortak.relOf(kok, S('Sayfa-14-2600S'))] = { on: true, at: Date.now(), by: 'Baski-2' };
      Ortak.write(kok, ortak);
      r = await bas([S('Sayfa-14-2600S')], { ilk: true });
      console.log('5 baska bilgisayar  ', JSON.stringify({ sorular: r.sorular.map((x) => [x.t, x.m]), sonuc: r.sonuc }));
      beklenen('5 baska bilgisayarda basilan sayfa sorulmadan basilacakti', r.sorular.length === 1 && r.sorular[0].t === 'Bu sayfa daha önce basılmış' && /^Sayfa-14-2600S basıldı olarak kayıtlı/.test(r.sorular[0].m) && ayni(r.sonuc, { canceled: true, files: [] }), r);
      await sleep(1500); k = await kartlar();
      beklenen('5 liste yenilenmedi', ayni(k, []) && /Basılacak sayfa yok/.test(await js(`document.querySelector('#sheets').textContent`)), k);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }

  // H_SCEN=kismi: cok urunlu sipariste bir tasarim inip digeri henuz hazir degilse siparis yeniden denenir; inen tasarim
  // yeniden inmez, ayni tasarimdan ikinci dosya ("-Kopya2") olusmaz. Indirme kaydi bosken eldeki dosyalar da yeniden inmez.
  if (process.env.H_SCEN === 'kismi') {
    try {
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const bekle = async (fn, ms = 30000, step = 300) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(step); } };
      const kok = path.join(ROOT, 'BASKI');
      const hepsi = () => { const out = []; const yuru = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) yuru(f); else out.push(path.relative(kok, f)); } }; yuru(kok); return out.sort(); };
      const adlar = (re) => hepsi().map((f) => path.basename(f)).filter((n) => re.test(n)).sort();
      const durum = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const gunluk = async () => JSON.parse(await js(`window.api.init().then((r) => JSON.stringify(r.logs.map((l) => l.level + ' ' + l.msg)))`));
      const bos = () => bekle(() => js(`!STATUS.running && !!STATUS.lastCheck`), 90000, 300);
      const kontrol = async () => { await bos(); const r = JSON.parse(await js(`window.api.checkNow().then((r) => JSON.stringify({ files: (r && r.files) || [], errors: (r && r.errors) || [], busy: !!(r && r.busy), error: (r && r.error) || null }))`)); await bos(); return r; };
      const plan = async () => JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify(p.sheets.flatMap((s) => s.items).filter((i) => !i.card && Number(i.order) === 3331).map((i) => i.fileName).sort()))`));
      const U1 = '3331-30x42-Siyah-Urun-1.png', U2 = '3331-50x70-Siyah-Urun-2.png', G = (no) => `gid://shopify/Order/70000${no}`;
      const kopya = () => hepsi().filter((f) => /Kopya|indiriliyor/.test(f));

      // 1) Acilistaki kontrol: indirme kaydi bos. Eldeki dosyalar yeniden inmez; #3331'in hazir olan tasarimi iner, digeri inemez
      beklenen('1 acilis kontrolu bitmedi', await bos());
      await sleep(800);
      let lg = await gunluk(), st = durum(), yeni = hepsi().filter((f) => !KISMI_ONCE.includes(f));
      console.log('1 acilis            ', JSON.stringify({ once: KISMI_ONCE.length, simdi: hepsi().length, yeni: yeni.map((f) => path.basename(f)) }));
      console.log('  gunluk            ', JSON.stringify(lg.filter((l) => /3331|dosya indi|Yeni baskı/.test(l))));
      // (#3304 iptal edilmis: dosyasini program kendisi siler, o sayilmaz)
      beklenen('1 eldeki dosyalardan eksilen var', KISMI_ONCE.every((f) => /[\\/]3304-/.test(f) || hepsi().includes(f)), KISMI_ONCE.filter((f) => !hepsi().includes(f)));
      beklenen('1 ayni tasarimdan ikinci dosya olustu', ayni(kopya(), []), kopya());
      beklenen('1 eldeki tasarim yeniden indi', !yeni.some((f) => KISMI_ONCE.some((o) => path.basename(o) === path.basename(f))), yeni);
      beklenen('1 #3331 dosyalari', ayni(adlar(/^3331-/), [U1]), adlar(/^3331-/));
      beklenen('1 inemeyen tasarim gunlukte yok', lg.some((l) => l === 'error #3331 indirilemedi, sonra tekrar denenecek (HTTP 403)'), lg.filter((l) => /3331/.test(l)));
      beklenen('1 eksik tasarimli siparis indirildi sayildi', !(st.downloaded || []).includes(G(3331)) && (st.downloaded || []).includes(G(3301)), (st.downloaded || []).length);
      beklenen('1 inen tasarim dizilecekler arasinda degil', ayni(await plan(), [U1]), await plan());

      // 2) Tasarim hala hazir degil: yeniden denenir, inmis olan tasarim yeniden inmez
      let r = await kontrol();
      console.log('2 hala hazir degil  ', JSON.stringify(r));
      beklenen('2 kontrol', !r.busy && !r.error && ayni(r.files, []) && r.errors.some((e) => /^#3331: HTTP 403/.test(e)), r);
      beklenen('2 #3331 dosyalari', ayni(adlar(/^3331-/), [U1]) && ayni(kopya(), []), [adlar(/^3331-/), kopya()]);

      // 3) Tasarim hazir: yalnizca eksik olan iner; siparis tamamlanir; iki urun, iki dosya
      GEC.clear();
      r = await kontrol(); st = durum();
      console.log('3 hazir olunca      ', JSON.stringify(r), JSON.stringify(adlar(/^3331-/)));
      beklenen('3 yalnizca eksik tasarim inmedi', ayni(r.files, [U2]) && ayni(r.errors, []), r);
      beklenen('3 #3331 dosyalari', ayni(adlar(/^3331-/), [U1, U2]) && ayni(kopya(), []), [adlar(/^3331-/), kopya()]);
      beklenen('3 siparis indirildi sayilmadi', (st.downloaded || []).includes(G(3331)), (st.downloaded || []).length);
      beklenen('3 dizilecek tasarimlar', ayni(await plan(), [U1, U2]), await plan());
      await js(`setView('plan')`); await sleep(1500); await shot('k1-iki-urun-iki-dosya');

      // 4) Sonraki kontrolde hicbir sey inmez
      r = await kontrol();
      beklenen('4 yeniden indi', ayni(r.files, []) && ayni(r.errors, []) && ayni(adlar(/^3331-/), [U1, U2]) && ayni(kopya(), []), r);

      // 5) Takilan kontrol + yenisi (bilgisayar kontrolun ortasinda uyuyup uyaninca oldugu gibi): eski kontrol bir tasarimi
      //    indirirken takili; sinir asilinca yeni kontrol baslar. Eski kontrol birakilir, indirdigi yerine konmaz; yeni
      //    kontrol hepsini indirir, ayni tasarim iki kez gelmez
      //    (siparisler gelis sirasiyla islenir: once #3333 iner, sonra #3332'nin ilk tasarimi takilir)
      const yeniSiparis = (no, ago, urunler) => { ORDERS.push(order(no, { name: 'Sonradan Gelen', il: 'Bursa', ilce: 'Nilüfer', total: 449, ago, items: urunler })); byNo.set(no, ORDERS[ORDERS.length - 1]); };
      yeniSiparis(3332, 13, [li(3332, P, '30x42 / Siyah'), { ...li(3332, 'Kişiye Özel İsim Posteri', '50x70 / Siyah'), id: 'gid://shopify/LineItem/33322', customAttributes: [CID, LINK('3332b'), PREV('3332b')] }]);
      yeniSiparis(3333, 14, [li(3333, P, '30x42 / Beyaz')]);
      const sonuc = `.then((r) => JSON.stringify({ aborted: !!(r && r.aborted), files: (r && r.files) || [], errors: (r && r.errors) || [], busy: !!(r && r.busy), error: (r && r.error) || null }))`;
      await bos(); let g0 = (await gunluk()).length;
      YAVAS.set('/designs/3332-1.png', 12000);
      await js(`void (window.__eski = window.api.checkNow()${sonuc})`);
      await sleep(3000);
      const mesgul = JSON.parse(await js(`window.api.checkNow()${sonuc}`));        // sinir asilmadan: ikinci kontrol baslamaz
      beklenen('5 sinir asilmadan ikinci kontrol basladi', mesgul.busy === true && ayni(adlar(/^333[23]-/), ['3333-30x42-Beyaz.png']), [mesgul, adlar(/^333[23]-/)]);
      await sleep(5500);                                                            // 8,5. saniye: son izden bu yana sinir (6 sn) asildi, eski kontrol hala takili
      const yeni2 = JSON.parse(await js(`window.api.checkNow()${sonuc}`));
      const eski = JSON.parse(await js(`window.__eski`));
      await bos(); await sleep(500);
      lg = (await gunluk()).slice(g0); st = durum();
      const B = ['3332-30x42-Siyah-Urun-1.png', '3332-50x70-Siyah-Urun-2.png', '3333-30x42-Beyaz.png'];
      console.log('5 ust uste          ', JSON.stringify({ eski, yeni: yeni2 }), JSON.stringify(adlar(/^333[23]-/)));
      console.log('  gunluk            ', JSON.stringify(lg.filter((l) => /Önceki kontrol|yarıda|3332|3333/.test(l))));
      beklenen('5 yeni kontrol', !yeni2.busy && !yeni2.aborted && !yeni2.error && ayni(yeni2.files, B.slice(0, 2)) && ayni(yeni2.errors, []), yeni2);   // eskisinin indirdigi #3333 yeniden inmez
      beklenen('5 eski kontrol birakilmadi', eski.aborted === true && ayni(eski.files, [B[2]]) && ayni(eski.errors, []), eski);                          // takildigi tasarim yerine konmadi
      beklenen('5 dosyalar', ayni(adlar(/^333[23]-/), B) && ayni(kopya(), []), [adlar(/^333[23]-/), kopya()]);
      beklenen('5 gunluk', lg.includes('warn Önceki kontrol yanıt vermedi; yeniden başlatılıyor.') && lg.includes('warn Sipariş kontrolü yarıda bırakıldı (yerine yenisi başladı); 1 dosya inmişti.')
        && lg.filter((l) => /^ok İndirildi: 333[23]-/.test(l)).length === 3 && !lg.some((l) => /^error/.test(l)), lg);
      beklenen('5 indirme kaydi', [3332, 3333].every((n) => (st.downloaded || []).includes(G(n))) && !(await js(`STATUS.running`)), (st.downloaded || []).length);

      // 6) Kontrolun ortasinda uyuyup uyanan bilgisayar (yerine yenisi baslamadan): son izden bu yana sinirdan uzun sure
      //    gecmis kontrol kalan siparisi islemez, o an indirdigini yerine koymaz; daha once tamamladigi siparis kayda gecer.
      //    Kontrol kendiliginden (30 sn icinde) guncel listeyle yeniden yapilir ve eksigi tamamlar
      yeniSiparis(3334, 14, [li(3334, P, '30x42 / Naturel')]); yeniSiparis(3335, 13, [li(3335, P, '50x70 / Siyah')]);   // once #3334 iner, sonra #3335 takilir
      await bos(); g0 = (await gunluk()).length;
      YAVAS.set('/designs/3335-1.png', 9000);
      r = JSON.parse(await js(`window.api.checkNow()${sonuc}`));
      lg = (await gunluk()).slice(g0); st = durum();
      console.log('6 uyuyan kontrol    ', JSON.stringify(r), JSON.stringify(lg.filter((l) => /yarıda|3334|3335/.test(l))));
      beklenen('6 kontrol birakilmadi', r.aborted === true && ayni(r.files, ['3334-30x42-Naturel.png']) && ayni(r.errors, []) && ayni(adlar(/^333[45]-/), ['3334-30x42-Naturel.png']) && ayni(kopya(), []), [r, adlar(/^333[45]-/), kopya()]);
      beklenen('6 gunluk', lg.includes('warn Sipariş kontrolü yarıda bırakıldı (bilgisayar uyudu ya da kontrol takıldı; yeniden yapılacak); 1 dosya inmişti.') && !lg.some((l) => /^error/.test(l)), lg);
      beklenen('6 indirme kaydi', (st.downloaded || []).includes(G(3334)) && !(st.downloaded || []).includes(G(3335)), (st.downloaded || []).length);
      const t6 = Date.now();
      beklenen('6 kontrol kendiliginden yeniden yapilmadi', await bekle(() => adlar(/^3335-/).length === 1 && (durum().downloaded || []).includes(G(3335)), 50000, 500), [adlar(/^333[45]-/), Date.now() - t6]);
      console.log('  kendiliginden     ', Math.round((Date.now() - t6) / 1000) + ' sn sonra', JSON.stringify(adlar(/^333[45]-/)));
      await bos();
      beklenen('6 dosyalar', ayni(adlar(/^333[45]-/), ['3334-30x42-Naturel.png', '3335-50x70-Siyah.png']) && ayni(kopya(), []), [adlar(/^333[45]-/), kopya()]);

      // 7) Yavas ama ilerleyen kontrol (her tasarim sinirdan kisa suruyor, toplami sinirdan uzun): kesilmez, ustune ikinci
      //    kontrol baslatilmaz
      yeniSiparis(3336, 14, [li(3336, P, '30x42 / Siyah')]); yeniSiparis(3337, 13, [li(3337, P, '50x70 / Naturel')]);
      await bos(); g0 = (await gunluk()).length;
      YAVAS.set('/designs/3336-1.png', 4000); YAVAS.set('/designs/3337-1.png', 4000);
      await js(`void (window.__yavas = window.api.checkNow()${sonuc})`);
      await sleep(7000);                                                            // toplam sure siniri (6 sn) asti, ama kontrol ilerliyor
      const ikinci = JSON.parse(await js(`window.api.checkNow()${sonuc}`));
      r = JSON.parse(await js(`window.__yavas`)); await bos();
      lg = (await gunluk()).slice(g0);
      console.log('7 yavas kontrol     ', JSON.stringify({ ikinci, ilk: r }), JSON.stringify(lg.filter((l) => /Önceki kontrol|yarıda/.test(l))));
      beklenen('7 ilerleyen kontrolun ustune ikincisi basladi', ikinci.busy === true && !lg.some((l) => /Önceki kontrol yanıt vermedi|yarıda bırakıldı/.test(l)), [ikinci, lg]);
      beklenen('7 ilerleyen kontrol kesildi', !r.aborted && ayni(r.files, ['3336-30x42-Siyah.png', '3337-50x70-Naturel.png']) && ayni(r.errors, []) && ayni(kopya(), [])
        && [3336, 3337].every((n) => (durum().downloaded || []).includes(G(n))), r);

      // 8) Photoshop'suz baski once siparisleri kontrol eder. O kontrol yarida kalirsa (iptal / duzenleme / odeme bilgisi
      //    alinamadi) baski baslamaz; kontrol kendiliginden yeniden yapilir
      yeniSiparis(3338, 13, [li(3338, P, '30x42 / Siyah')]);
      await bos(); g0 = (await gunluk()).length;
      YAVAS.set('/designs/3338-1.png', 9000);
      let oto = null, soru = null;
      const op = js(`window.api.autoPrintTest({ printer: 'a', device: 'Canon 2600S' }).then((r) => JSON.stringify(r))`).then((x) => { oto = JSON.parse(x); });
      for (let i = 0; i < 240 && !soru && !oto; i++) { soru = await js(`document.querySelector('#askBg').classList.contains('hidden') ? null : document.querySelector('#askTitle').textContent`); if (!soru) await sleep(250); }
      if (soru) await js(`(() => { const b = document.querySelector('#askBtns [data-ask="0"]'); if (b) b.click(); return !!b; })()`);
      await op;
      lg = (await gunluk()).slice(g0);
      console.log('8 otomatik baski    ', JSON.stringify({ soru, oto }), JSON.stringify(lg.filter((l) => /yarıda|3338/.test(l))));
      beklenen('8 kontrolu yarida kalan baski baslatildi', !soru && ayni(oto, { error: 'Siparişler kontrol edilemedi: kontrol yarıda kaldı' }), { soru, oto });
      beklenen('8 kontrol kendiliginden yeniden yapilmadi', await bekle(() => adlar(/^3338-/).length === 1 && (durum().downloaded || []).includes(G(3338)), 50000, 500), adlar(/^3338-/));
      await bos();
      beklenen('8 dosyalar', ayni(adlar(/^3338-/), ['3338-30x42-Siyah.png']) && ayni(kopya(), []), [adlar(/^3338-/), kopya()]);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=tyeski: eski tip Teeinblue tasariminda isim / numara alanlari tasarimin kendisinden okunur; alanlari bos
  // onaylanmis kayit basilmaz, "Düzelt" ile duzelir; yazilacak alani olmayan urun bir kez durdurulur
  if (process.env.H_SCEN === 'tyeski') {
    try {
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const NO = 10666000201, NO2 = 10666000202, NO3 = 10666000203, NO4 = 10666000204, NO5 = 10666000205;
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dosya = path.join(ROOT, 'BASKI', day, '30x42', `${NO}-30x42-Siyah.png`);
      const md5 = (f) => (fs.existsSync(f) ? require('crypto').createHash('md5').update(fs.readFileSync(f)).digest('hex') : 'yok');
      const durum = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8')).trendyol || {};
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const bekle = async (fn, ms = 30000, step = 300) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(step); } };
      const yaz = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'yok'; el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
      const tikla = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'yok'; if (el.disabled) return 'kapali'; el.click(); return 'ok'; })()`);
      const metin = (sel) => js(`((document.querySelector(${JSON.stringify(sel)}) || {}).textContent || '').replace(/\\s+/g, ' ').trim()`);
      const gizli = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || { classList: { contains: () => true } }).classList.contains('hidden')`);
      const kayit = async (no) => JSON.parse(await js(`window.api.tyList().then((r) => JSON.stringify(r.rows.find((x) => x.no === ${no}) || null))`));
      const kart = (no) => js(`(([...document.querySelectorAll('#tyList .ty-card')].find((c) => c.querySelector('.ty-no').textContent === '#${no}') || {}).innerText || '').replace(/\\s+/g, ' ')`);
      const kartSinif = (no) => js(`(([...document.querySelectorAll('#tyList .ty-card')].find((c) => c.querySelector('.ty-no').textContent === '#${no}') || {}).className || '')`);
      const plan = async () => JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify({ nos: [...new Set(p.sheets.flatMap((s) => s.items.filter((i) => !i.card).map((i) => i.order)))].filter((n) => n > 1e9), held: p.held.filter((h) => h.order > 1e9).map((h) => [h.order, h.reason]) }))`));
      const uretim = () => TIB.tools.filter((x) => x.name === 'generate-test-design-tool').map((x) => x.args);
      const alanlar = () => js(`JSON.stringify([...document.querySelectorAll('#tyItems .ty-f input[data-tyf]')].map((el) => [el.closest('.ty-f').querySelector('span').childNodes[0].textContent.trim(), el.dataset.tyf.split('|')[1], el.value, el.closest('.ty-f').classList.contains('auto')]))`).then(JSON.parse);
      const yuklendi = () => bekle(() => js(`!!(TYD && TYD.items.length && TYD.items.every((it) => it.prod && !it.loading))`), 12000, 150);
      const kapandi = () => bekle(() => gizli('#tyBg'), 12000, 150);
      const tost = () => js(`document.querySelector('#toast').textContent`);
      const BOS = 'Trendyol: müşterinin yazdıkları tasarıma girilmemiş (Trendyol ekranında “Düzelt”)';

      // 1) Alanlari okunamadan onaylanmis kayitlar (mesaji isim / numara diye okunsun okunmasin): listede isaretli, tasarimi dizilmez
      await js(`setView('trendyol')`); await sleep(2500);
      const eskiDosya = md5(dosya);
      let r = await kayit(NO), r5 = await kayit(NO5), p = await plan();
      console.log('1 bos kayit         ', JSON.stringify({ bos: [r && r.bos, r5 && r5.bos], durum: r && r.items.map((i) => i.state) }), '|', await kart(NO)); console.log('  plan              ', JSON.stringify(p));
      beklenen('1 kayit isaretli degil', r && r.bos === true && r.items[0].state === 'sirada' && !r.items[0].lines.length && r5 && r5.bos === true, [r, r5]);
      for (const n of [NO, NO5]) beklenen('1 kartta uyari yok ' + n, /Müşterinin yazdıkları girilmemiş · Düzelt’e basın/.test(await kart(n)) && /\bheld\b/.test(await kartSinif(n)), await kart(n));
      beklenen('1 tasarim bekletilmiyor', ayni(p.held.sort(), [[NO, BOS], [NO5, BOS]]) && !p.nos.includes(NO) && !p.nos.includes(NO5), p);
      beklenen('1 dosya yok', eskiDosya !== 'yok');
      { const r7 = await kayit(10666000207), r8 = await kayit(10666000208);
        beklenen('1 paketlenmis kayit isaretlendi', r7 && !!r7.packed && r7.bos === false, r7);
        beklenen('1 tekrar baskiya alinan paketli kayit isaretlenmedi', r8 && !!r8.packed && r8.tekrar === true && r8.bos === true, r8); }
      await shot('te1-bos-kayit');
      await js(`setView('plan')`); await sleep(1500); await shot('te1b-tasarimlari-diz');
      beklenen('1 dizme ekraninda neden yazmiyor', (await js(`document.querySelector('#view-plan').innerText`)).includes('müşterinin yazdıkları tasarıma girilmemiş'), (await js(`document.querySelector('#view-plan').innerText`)).slice(0, 600));

      // 2) Düzelt: alanlar tasarimin kendisinden okunur (form onizlemesi bos), sirasi formdaki gibi; bos alanlar musterinin mesajindan dolar
      await js(`setView('trendyol')`); await sleep(800);
      await tikla(`#tyList [data-tyedit="${NO}"]`); beklenen('2 urun yuklenmedi', await yuklendi(), await metin('#tyItems'));
      await sleep(500);
      let al = await alanlar();
      console.log('2 duzelt            ', JSON.stringify(al), '|', await metin('#tyErr'));
      beklenen('2 alanlar', ayni(al, [['Lütfen sırt numarası yazın', 'layer-610001', '7', true], ['İsim yazın', 'layer-610004', 'Kaan', true]]), al);
      beklenen('2 tasarim okunmadi', TIB.tools.some((x) => x.name === 'get-artwork-tool' && x.args.artwork_id === 1510100), TIB.tools.map((x) => x.name));
      beklenen('2 dugme', (await metin('#tySave')) === 'Kaydet ve dosyayı yenile' && !/yazılacak alan bulunamadı/.test(await metin('#tyItems')), await metin('#tySave'));
      await shot('te2-duzelt');
      // zorunlu alan bos birakilamaz
      await yaz('[data-tyf$="|layer-610004"]', ''); await tikla('#tySave'); await sleep(500);
      beklenen('2 zorunlu alan', (await metin('#tyErr')) === '“İsim yazın” boş bırakılamaz.' && !(await gizli('#tyBg')) && !uretim().length, await metin('#tyErr'));
      await yaz('[data-tyf$="|layer-610004"]', 'Kaan');
      const u0 = uretim().length;
      await tikla('#tySave'); beklenen('2 kaydedilmedi', await kapandi(), await metin('#tyErr'));
      await sleep(600);
      beklenen('2 bildirim', (await tost()) === `#${NO} kaydedildi · baskı dosyası hazırlanıyor (yaklaşık 2 dakika)`, await tost());
      beklenen('2 teeinblue istegi', uretim().length === u0 + 1 && ayni(uretim()[u0], { campaign_id: 1087500, customization_data: { 'layer-610001': '7', 'layer-610004': 'Kaan' }, variant_id: 7620299, templates: { 1510100: 'template-300100' } }), uretim().slice(u0));
      // yeni dosya gelene kadar "duzeltilen tasarim hazirlaniyor" diye bekler; gelince dizilecek tasarimlara girer
      r = await bekle(async () => { const x = await kayit(NO); return x && x.items[0].state === 'sirada' && !x.items[0].old ? x : null; }, 40000, 500);
      p = await plan();
      console.log('  duzeldi           ', JSON.stringify(r && { bos: r.bos, satir: r.items[0].lines, durum: r.items[0].state }), JSON.stringify(p));
      beklenen('2 kayit duzelmedi', r && r.bos === false && ayni(r.items[0].lines, [['Lütfen sırt numarası yazın', '7'], ['İsim yazın', 'Kaan']]), r);
      beklenen('2 tasarim dizilmiyor', p.nos.includes(NO) && ayni(p.held, [[NO5, BOS]]), p);
      beklenen('2 siradaki dosya yenilenmedi (isimsiz hali duruyor)', md5(dosya) !== 'yok' && md5(dosya) !== eskiDosya, [eskiDosya, md5(dosya)]);
      await js(`loadTy()`); await sleep(900);
      beklenen('2 kartta uyari kaldi', !/girilmemiş/.test(await kart(NO)) && !/\bheld\b/.test(await kartSinif(NO)) && /Lütfen sırt numarası yazın ?7/.test(await kart(NO)) && /İsim yazın ?Kaan/.test(await kart(NO)), await kart(NO));
      await shot('te3-duzeldi');

      // 3) Degisiklik yapmadan kaydetmek: dosya yenilenmez, bunu acikca soyler
      await tikla(`#tyList [data-tyedit="${NO}"]`); await yuklendi(); await sleep(400);
      al = await alanlar();
      beklenen('3 kayitli degerler', ayni(al, [['Lütfen sırt numarası yazın', 'layer-610001', '7', false], ['İsim yazın', 'layer-610004', 'Kaan', false]]), al);
      const u1 = uretim().length;
      await tikla('#tySave'); beklenen('3 kaydedilmedi', await kapandi(), await metin('#tyErr')); await sleep(600);
      beklenen('3 bildirim', (await tost()) === `#${NO} kaydedildi · tasarım bilgileri değişmediği için baskı dosyası yenilenmedi` && uretim().length === u1, await tost());

      // 3b) Mesaji isim / numara diye okunmayan kayit: alanlar bos gelir (personel yazar); bos birakilirsa kaydedilmez
      await tikla(`#tyList [data-tyedit="${NO5}"]`); await yuklendi(); await sleep(500);
      al = await alanlar(); console.log('3b okunmayan mesaj  ', JSON.stringify(al));
      beklenen('3b alanlar bos gelmedi', ayni(al, [['Lütfen sırt numarası yazın', 'layer-610001', '', false], ['İsim yazın', 'layer-610004', '', false]]), al);
      await tikla('#tySave'); await sleep(500);
      beklenen('3b bos alanla kaydedildi', (await metin('#tyErr')) === '“Lütfen sırt numarası yazın” boş bırakılamaz.' && !(await gizli('#tyBg')), await metin('#tyErr'));
      await yaz('[data-tyf$="|layer-610001"]', '7'); await yaz('[data-tyf$="|layer-610004"]', 'Efe');
      await tikla('#tySave'); beklenen('3b kaydedilmedi', await kapandi(), await metin('#tyErr'));
      r5 = await bekle(async () => { const x = await kayit(NO5); return x && x.items[0].state === 'sirada' && !x.items[0].old ? x : null; }, 40000, 500);
      p = await plan();
      beklenen('3b kayit duzelmedi', r5 && r5.bos === false && p.nos.includes(NO5) && !p.held.length && ayni(uretim()[uretim().length - 1].customization_data, { 'layer-610001': '7', 'layer-610004': 'Efe' }), [r5, p]);

      // 4) Yeni siparis, eski tip urun: alanlar gelir, mesajdaki isim / numara yazilir
      const yeni = async (no, q, re) => { await tikla('#btnTyNew'); await sleep(300); await yaz('#tyNo', String(no)); await yaz('.ty-q', q);
        await bekle(() => js(`${re}.test((document.querySelector('.ty-res') || {}).textContent || '')`), 8000, 200); await tikla('.ty-res'); await yuklendi();
        await tikla('[data-tysize$="|30x42"]'); await sleep(150); await tikla('[data-tycolor$="|Siyah"]'); await sleep(300); };
      await yeni(NO2, 'çubuklu', /Çubuklu/);
      await yaz('#tyName', 'Deniz Kaya'); await yaz('#tyMsg', 'Poyraz 04'); await sleep(700);
      al = await alanlar(); console.log('4 yeni siparis      ', JSON.stringify(al));
      beklenen('4 nottan dolmadi', ayni(al, [['Lütfen sırt numarası yazın', 'layer-610001', '04', true], ['İsim yazın', 'layer-610004', 'Poyraz', true]]), al);
      await tikla('#tySave'); beklenen('4 kaydedilmedi', await kapandi(), await metin('#tyErr'));
      beklenen('4 teeinblue istegi', ayni(uretim()[uretim().length - 1].customization_data, { 'layer-610001': '04', 'layer-610004': 'Poyraz' }), uretim()[uretim().length - 1]);
      r = await bekle(async () => { const x = await kayit(NO2); return x && x.items[0].state === 'sirada' ? x : null; }, 40000, 500);
      beklenen('4 kayit', r && r.bos === false && r.items[0].lines.length === 2, r);

      // 5) Yazilacak alani olmayan urun, musterinin mesaji var: bir kez durdurulur; ikinci basista olusturulur ve bekletilmez
      await yeni(NO3, 'stadyum gece', /Stadyum Gece/);
      beklenen('5 alan yok uyarisi', /Bu üründe yazılacak alan bulunamadı\. Ürün kişiselleştirilebiliyorsa \(isim, numara\) kaydetmeyin/.test(await metin('#tyItems')), await metin('#tyItems'));
      await yaz('#tyMsg', 'isim: Ali numara: 5'); await sleep(500);
      await shot('te4-alan-yok');
      const u2 = uretim().length;
      await tikla('#tySave'); await sleep(600);
      beklenen('5 ilk basista durmadi', !(await gizli('#tyBg')) && uretim().length === u2 && (await metin('#tyErr')) === 'Müşterinin mesajı var ama tasarıma hiçbir şey yazılmadı; tasarım müşterinin yazdıkları olmadan hazırlanır. Doğrusu buysa düğmeye bir kez daha basın.', await metin('#tyErr'));
      await shot('te5-onay');
      // onay o numara icindir: numara degisirse yeniden sorulur
      await yaz('#tyNo', '10666000206'); await sleep(300); await tikla('#tySave'); await sleep(600);
      beklenen('5 numara degisince yeniden sorulmadi', !(await gizli('#tyBg')) && uretim().length === u2 && !durum()[10666000206] && /Doğrusu buysa düğmeye bir kez daha basın/.test(await metin('#tyErr')), [await metin('#tyErr'), Object.keys(durum())]);
      await yaz('#tyNo', String(NO3)); await sleep(300); await tikla('#tySave'); await sleep(600);
      beklenen('5 eski numaraya donunce yeniden sorulmadi', !(await gizli('#tyBg')) && uretim().length === u2 && !durum()[NO3], await metin('#tyErr'));
      await tikla('#tySave'); beklenen('5 ikinci basista kaydedilmedi', await kapandi(), await metin('#tyErr'));
      r = await bekle(async () => { const x = await kayit(NO3); return x && x.items[0].state === 'sirada' ? x : null; }, 40000, 500);
      p = await plan();
      console.log('5 alansiz urun      ', JSON.stringify(r && { bos: r.bos, durum: r.items[0].state }), JSON.stringify(p), durum()[NO3].okEmpty);
      beklenen('5 onaylanan alansiz kayit bekletiliyor', r && r.bos === false && p.nos.includes(NO3) && !p.held.length && durum()[NO3].okEmpty === true, [r, p]);
      beklenen('5 teeinblue istegi', ayni(uretim()[uretim().length - 1].customization_data, {}), uretim()[uretim().length - 1]);
      // onay kayitta durur: mesajiyla birlikte yeniden acilip degistirilmeden kaydedilirse yine sorulur (onay eskisinden devralinmaz)
      await tikla(`#tyList [data-tyedit="${NO3}"]`); await yuklendi(); await sleep(300);
      await tikla('#tySave'); await sleep(500);
      beklenen('5 duzeltmede yeniden sorulmadi', !(await gizli('#tyBg')) && /Doğrusu buysa düğmeye bir kez daha basın/.test(await metin('#tyErr')), await metin('#tyErr'));
      await tikla('#tySave'); beklenen('5 duzeltme kaydedilmedi', await kapandi(), await metin('#tyErr')); await sleep(500);
      beklenen('5 duzeltmeden sonra onay kayboldu', durum()[NO3].okEmpty === true && (await kayit(NO3)).bos === false, durum()[NO3]);

      // 6) Yazilacak alani olmayan urun, musteri bir sey yazmamis (kisisellestirilmeyen urun): sorulmadan olusturulur, bekletilmez
      await yeni(NO4, 'stadyum gece', /Stadyum Gece/);
      const u3 = uretim().length;
      await tikla('#tySave'); beklenen('6 mesajsiz alansiz urun ilk basista kaydedilmedi', await kapandi(), await metin('#tyErr'));
      r = await bekle(async () => { const x = await kayit(NO4); return x && x.items[0].state === 'sirada' ? x : null; }, 40000, 500);
      p = await plan();
      console.log('6 mesajsiz          ', JSON.stringify(r && { bos: r.bos, durum: r.items[0].state }), JSON.stringify(p), durum()[NO4].okEmpty);
      beklenen('6 mesajsiz alansiz kayit', r && r.bos === false && p.nos.includes(NO4) && !p.held.length && uretim().length === u3 + 1 && !('okEmpty' in durum()[NO4]), [r, p, durum()[NO4]]);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=elle: (a) her basilmamis sayfanin kartinda "Yeniden diz" (yari bos sayfaya tasarim eklemek icin); (b) elle basilan
  // siparis hazir bir sayfadaysa "Baski al"da kalmaz: sayfa basildi isaretlenir ya da (baska tasarim da varsa, sorarak) bozulur
  if (process.env.H_SCEN === 'elle') {
    try {
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const ask = async () => JSON.parse(await js(`document.querySelector('#askBg').classList.contains('hidden') ? 'null' : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent) })`));
      const askBekle = async () => { for (let i = 0; i < 60; i++) { const a = await ask(); if (a) return a; await sleep(150); } return null; };
      const askYok = async () => { for (let i = 0; i < 14; i++) { if (await ask()) return false; await sleep(150); } return true; };
      const sec = (n) => js(`document.querySelector('#askBtns [data-ask="${n}"]').click()`);
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      const sayfalar = async () => JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify({ bekleyen: l.filter((s) => !s.printedAt).map((s) => s.name).sort(), basilan: l.filter((s) => s.printedAt).map((s) => s.name).sort(), elle: l.filter((s) => s.printedAt && s.meta && s.meta.manual).map((s) => s.meta.items.filter((i) => !i.card).map((i) => i.fileName).sort()) }))`));
      const klasor = (f) => (/-10x10-/.test(f) ? '10x10' : f.includes('50x70') ? '50x70' : '30x42');
      const dizili = (f) => fs.existsSync(path.join(dp, klasor(f), '_Dizildi', f)), sirada = (f) => fs.existsSync(path.join(dp, klasor(f), f));
      const plan = async () => JSON.parse(await js(`window.api.plan(true).then((p) => { const it = p.sheets.flatMap((s) => s.items).filter((i) => !i.card); return JSON.stringify({ tasarim: it.filter((i) => !i.note).map((i) => i.fileName).sort(), not: it.filter((i) => i.note).map((i) => i.fileName).sort() }); })`));
      const durum = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const loglar = async () => JSON.parse(await js(`window.api.init().then((r) => JSON.stringify(r.logs.map((l) => l.level + ' ' + l.msg)))`));
      const tost = () => js(`document.querySelector('#toast').textContent`);
      const kartlar = () => js(`JSON.stringify([...document.querySelectorAll('#sheets .sheet-card')].map((c) => [c.querySelector('.sheet-info b').textContent, [...c.querySelectorAll('.sheet-actions [data-relay]')].map((b) => b.textContent.trim()).join('|')]))`);
      const yenidenDiz = (ad) => js(`(() => { const c = [...document.querySelectorAll('#sheets .sheet-card')].find((x) => x.querySelector('.sheet-info b').textContent === ${JSON.stringify(ad)}); const b = c && c.querySelector('.sheet-actions [data-relay]'); if (!b) return 'yok'; b.click(); return 'ok'; })()`);
      const elle = async (yazi) => { await js(`(() => { document.querySelector('#handNos').value = ${JSON.stringify(yazi)}; document.querySelector('#handForm').requestSubmit(); })()`); };
      const kutu = () => js(`document.querySelector('#handNos').value`);
      const A = '3301-30x42-Siyah.png', NOT = '3301-10x10-NotKarti.png', B2 = '3303-30x42-Beyaz-Urun-2.png', C = '3302-50x70-Naturel.png', D = '3311-50x70-Beyaz.png', E = '3312-30x42-Siyah-2Adet.png';

      // 1) Kartlar: bilgisi olan her basilmamis sayfada "Yeniden diz"; bilgisi olmayan ve basilmis sayfada yok
      await js(`setView('sheets')`); await sleep(3000);
      const k0 = JSON.parse(await kartlar()), s0 = await sayfalar(), p0 = await plan();
      console.log('1 kartlar           ', JSON.stringify(k0)); await shot('el1-kartlar');
      beklenen('1 kartlarda yeniden diz', ayni(k0.sort(), [['Sayfa-09-2600S', 'Yeniden diz'], ['Sayfa-10-4600S', 'Yeniden diz'], ['Sayfa-12-4600S', 'Yeniden diz'], ['Sayfa-13-2600S', 'Yeniden diz'], ['Sayfa-14-2600S', '']].sort()), k0);
      await js(`document.querySelector('#sheetTab [data-t="done"]').click()`); await sleep(700);
      beklenen('1 basilmis sayfada yeniden diz', JSON.parse(await kartlar()).every((k) => !k[1]) && JSON.parse(await kartlar()).length === 2, await kartlar());
      await js(`document.querySelector('#sheetTab [data-t="todo"]').click()`); await sleep(700);
      beklenen('1 baslangic', ayni(p0.tasarim, [E, '3320-30x42-Siyah.png', '3321-50x70-Naturel.png'].sort()) && !p0.not.length, p0);

      // 2) Yari bos sayfaya tasarim eklemek: sayfa bozulur, tasarimi bekleyenlerle birlikte yeniden dizilir
      console.log('2 yeniden diz       ', await yenidenDiz('Sayfa-10-4600S')); let a = await askBekle();
      beklenen('2 onay', a && a.t === 'Sayfayı yeniden diz' && a.m === 'Sayfa-10-4600S bozulup tasarımları yeniden dizilsin mi? İptal edilen siparişler geri konmaz.' && ayni(a.b, ['Vazgeç', 'Yeniden diz']), a);
      await sec(0); await sleep(900);
      beklenen('2 vazgecince degisti', ayni(await sayfalar(), s0) && dizili(C) && dizili(D));
      await yenidenDiz('Sayfa-10-4600S'); await askBekle(); await sec(1); await sleep(1800);
      let s1 = await sayfalar(), p1 = await plan(), t = await tost();
      console.log('  sonra             ', JSON.stringify(s1.bekleyen), JSON.stringify(p1.tasarim), '|', t);
      beklenen('2 sayfa bozulmadi', ayni(s1.bekleyen, ['Sayfa-09-2600S', 'Sayfa-12-4600S', 'Sayfa-13-2600S', 'Sayfa-14-2600S']) && sirada(C) && sirada(D) && !dizili(C) && !dizili(D), s1.bekleyen);
      beklenen('2 bekleyenlerle birlikte dizilecek', ayni(p1.tasarim, [E, '3320-30x42-Siyah.png', '3321-50x70-Naturel.png', C, D].sort()), p1);
      beklenen('2 bildirim', t === '1 sayfa bozuldu, tasarımları yeniden dizilecek. “Tasarımları diz” ekranında “Sayfaları hazırla”ya basın.', t);
      // tasarim dosyasi klasorde olmayan sayfa bozulamaz: nedeni bildirimde yazar
      await yenidenDiz('Sayfa-12-4600S'); await askBekle(); await sec(1); await sleep(1500); t = await tost();
      beklenen('2 bozulamayan sayfanin nedeni', t === 'Yeniden dizilemedi: Sayfa-12-4600S: kaynak dosya bulunamadı (3399-50x70-Siyah.png)' && (await sayfalar()).bekleyen.includes('Sayfa-12-4600S'), t);

      // 3) Elle basilan siparis baska tasarimlarla ayni sayfada: sorulur; vazgecilirse hicbir sey degismez
      await js(`setView('plan')`); await sleep(1500);
      await elle('3301'); a = await askBekle(); console.log('3 elle (karisik)    ', JSON.stringify(a));
      await js(`document.querySelector('#handForm').scrollIntoView({ block: 'center' })`); await shot('el2-elle-sorusu');
      beklenen('3 soru', a && a.t === 'Elle basılan sipariş hazır sayfada' && a.m === '#3301, Sayfa-09-2600S sayfasında başka tasarımlarla birlikte duruyor.'
        && a.d === 'Sayfa-09-2600S: #3301 basıldı işaretlenir, kalan 2 tasarım yeniden dizilir\nSayfa bozulur; kalan tasarımlar “Tasarımları diz”e döner, “Sayfaları hazırla” ile yeniden dizilir.\nBu sayfa Photoshop\'ta açıksa kapatın, eskisini basmayın.'
        && ayni(a.b, ['Vazgeç', 'Sayfayı boz, işaretle']), a);
      await sec(0); await sleep(1200); t = await tost();
      beklenen('3 vazgecince', ayni(await sayfalar(), s1) && dizili(A) && dizili(NOT) && dizili(B2) && t === '#3301 hazır sayfada (Sayfa-09-2600S): “Baskı al” ekranından işaretleyin' && (await kutu()) === '3301', [t, await kutu()]);
      // onaylaninca: sayfa bozulur, #3301 "Elle" sayfasinda basildi sayilir, kalanlar (oteki siparisin tasarimi ve not karti) siraya doner
      await elle('3301'); await askBekle(); await sec(1); await sleep(2500);
      let s2 = await sayfalar(), p2 = await plan(); t = await tost();
      console.log('  onaylaninca       ', JSON.stringify(s2), JSON.stringify(p2), '|', t);
      beklenen('3 sayfa bozulmadi', ayni(s2.bekleyen, ['Sayfa-12-4600S', 'Sayfa-13-2600S', 'Sayfa-14-2600S']) && !fs.existsSync(path.join(dp, '_Sayfalar', 'Sayfa-09-2600S.psd')), s2.bekleyen);
      beklenen('3 elle sayfasi', ayni(s2.elle, [[A]]) && s2.basilan.length === 3 && dizili(A) && !sirada(A), s2);
      beklenen('3 kalanlar sirada', sirada(B2) && sirada(NOT) && !dizili(B2) && !dizili(NOT) && ayni(p2.tasarim, [E, '3320-30x42-Siyah.png', '3321-50x70-Naturel.png', C, D, B2].sort()) && ayni(p2.not, [NOT]), p2);
      beklenen('3 bildirim', t === 'Basıldı işaretlendi: #3301 · Sayfa-09-2600S bozuldu, kalan tasarımlar yeniden dizilecek' && (await kutu()) === '', [t, await kutu()]);
      beklenen('3 soru acik kaldi', await askYok(), await ask());
      let lg = await loglar();
      beklenen('3 etkinlik', lg.includes('ok Sayfa-09-2600S bozuldu, 3 dosya yeniden dizilecek.') && lg.includes('ok Elle basıldı olarak işaretlendi: #3301'), lg.filter((l) => /3301|Sayfa-09/.test(l)));
      await js(`document.querySelector('.main').scrollTop = 0`); await sleep(300); await shot('el3-tasarimlari-diz');

      // 4) Sayfada baska tasarim yoksa sorulmaz: sayfa "basildi" isaretlenir. #3312'nin bir kopyasi sirada, biri Sayfa-13'te
      //    (yaninda yalnizca iptal edilmis siparis); #3399'un tasarim dosyasi yok, yalnizca Sayfa-12'de
      await elle('3312, 3399'); await sleep(2500);
      let s3 = await sayfalar(), p3 = await plan(), st3 = durum(); t = await tost();
      console.log('4 tek basina        ', JSON.stringify(s3), '|', t);
      beklenen('4 soru soruldu', !(await ask()), await ask());
      beklenen('4 sayfalar basildi isaretlenmedi', ayni(s3.bekleyen, ['Sayfa-14-2600S']) && s3.basilan.includes('Sayfa-12-4600S') && s3.basilan.includes('Sayfa-13-2600S')
        && fs.existsSync(path.join(dp, '_Sayfalar', 'Sayfa-13-2600S.psd')) && !!st3.printed[path.join(dp, '_Sayfalar', 'Sayfa-13-2600S.psd')], s3);
      beklenen('4 siradaki kopya', dizili(E) && !sirada(E) && st3.arranged[E] === undefined && s3.elle.some((x) => ayni(x, [E])) && !p3.tasarim.includes(E), [p3, st3.arranged]);
      beklenen('4 bildirim', t === 'Basıldı işaretlendi: #3312, #3399 · Sayfa-12-4600S, Sayfa-13-2600S “Baskı al”da basıldı işaretlendi' && (await kutu()) === '', [t, await kutu()]);
      lg = await loglar();
      beklenen('4 etkinlik', lg.includes('ok Sayfa-13-2600S basıldı olarak işaretlendi (#3312 elle basıldı).') && lg.includes('ok Sayfa-12-4600S basıldı olarak işaretlendi (#3399 elle basıldı).')
        && lg.filter((l) => l === 'ok Elle basıldı olarak işaretlendi: #3312').length === 1 && lg.includes('ok Elle basıldı olarak işaretlendi: #3399'), lg.filter((l) => /3312|3399|Sayfa-1[23]/.test(l)));
      // 5) Hicbir yerde olmayan numara ve sirada duran siparis eskisi gibi
      await elle('9999 3320'); await sleep(1800); t = await tost();
      beklenen('5 eski davranis', t === 'Basıldı işaretlendi: #3320 · Dosyası bulunamadı: #9999' && (await kutu()) === '9999' && !(await ask()), [t, await kutu()]);
      await js(`setView('sheets')`); await sleep(1200); await shot('el4-baski-al');
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=parca: "Numarayla indir"e 3303-2 yazilinca cok urunlu siparisin yalnizca 2. tasarimi iner (Urun-2)
  if (process.env.H_SCEN === 'parca') {
    try {
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const ask = async () => JSON.parse(await js(`document.querySelector('#askBg').classList.contains('hidden') ? 'null' : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent) })`));
      const askBekle = async () => { for (let i = 0; i < 80; i++) { const a = await ask(); if (a) return a; await sleep(150); } return null; };
      const sec = (n) => js(`document.querySelector('#askBtns [data-ask="${n}"]').click()`);
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      const yer = (size, name) => (fs.existsSync(path.join(dp, size, name)) ? 'sirada' : '') + (fs.existsSync(path.join(dp, size, '_Dizildi', name)) ? 'dizildi' : '');
      const U1 = '3303-50x70-Siyah-Urun-1.png', U2 = '3303-30x42-Beyaz-Urun-2.png';
      const yaz = async (text) => { await js(`(() => { document.querySelector('#byNoNos').value = ${JSON.stringify(text)}; document.querySelector('#byNoForm').requestSubmit(); })()`); };
      const bitti = async () => { for (let i = 0; i < 80; i++) { await sleep(200); if ((await js(`document.querySelector('#byNoForm button[type=submit]').textContent`)) === 'Tasarımını indir' && !(await ask())) return true; } return false; };
      const sonuc = async () => JSON.parse(await js(`JSON.stringify({ satir: [...document.querySelectorAll('#byNoResult .tag')].map((x) => x.textContent), kutu: document.querySelector('#byNoNos').value, tost: document.querySelector('#toast').textContent })`));
      const sira = async () => JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify(p.sheets.flatMap((s) => s.items).filter((i) => !i.card && Number(i.order) === 3303).map((i) => i.fileName).sort()))`));
      const loglar = async () => JSON.parse(await js(`window.api.init().then((r) => JSON.stringify(r.logs.map((l) => l.level + ' ' + l.msg)))`));
      const IPUCU = '#3303 siparişinde 2 tasarım var, hepsi basılır. Yalnızca birini basmak için vazgeçip numaranın sonuna sırasını yazın (ör. 3303-2).';
      await js(`setView('plan')`); await sleep(1500);
      const kutuYazi = JSON.parse(await js(`JSON.stringify({ ipucu: document.querySelector('#byNoNos').placeholder, not: document.querySelector('#byNoForm .by-note').textContent })`));
      beklenen('1 kutu yazilari', /tek tasarım: 3215-2/.test(kutuYazi.ipucu) && /3215-2 ikinci tasarımı indirir/.test(kutuYazi.not), kutuYazi);
      beklenen('1 baslangic', yer('50x70', U1) === 'dizildi' && yer('30x42', U2) === 'dizildi' && !(await sira()).length, [yer('50x70', U1), yer('30x42', U2)]);

      // 1) 3303-2: yalnizca 2. tasarim. Daha once basildigi icin sorulur; soruda hangi tasarimin basilacagi yazar
      await yaz('3303-2'); let a = await askBekle(); console.log('1 soru              ', JSON.stringify(a));
      await js(`document.querySelector('#byNoForm').scrollIntoView({ block: 'center' })`); await shot('pr1-tek-tasarim-sorusu');
      beklenen('1 soru', a && a.t === 'Tekrar baskı' && a.m === '#3303 (2. tasarım) daha önce basılmış. Yeniden basılsın mı?' && /^#3303 · Kerem Aksoy · yalnızca 2\. tasarım: 30x42 Beyaz · \d\d\.\d\d · Basıldı \(Sayfa-1\)\n/.test(a.d)
        && !/hepsi basılır/.test(a.d) && ayni(a.b, ['Vazgeç', 'Tekrar bas']), a);
      await sec(1); beklenen('1 indirme bitmedi', await bitti());
      let r = await sonuc(); console.log('  sonuc             ', JSON.stringify(r), yer('50x70', U1), yer('30x42', U2), JSON.stringify(await sira()));
      beklenen('1 yalnizca ikinci tasarim indi', yer('30x42', U2) === 'sirada' && yer('50x70', U1) === 'dizildi' && ayni(await sira(), [U2]), [yer('50x70', U1), yer('30x42', U2), await sira()]);
      beklenen('1 sonuc satiri', ayni(r.satir, ['#3303 Kerem Aksoy · yalnızca 2. tasarım: yeniden basılacak']) && r.kutu === '' && r.tost === '1 siparişin tasarımı dizilecek tasarımlara eklendi', r);
      beklenen('1 etkinlik', (await loglar()).includes('ok Numarayla indirildi: #3303 (yalnızca 2. tasarım). Dizilecek tasarımlara eklendi.'), (await loglar()).filter((l) => /Numarayla/.test(l)));
      await shot('pr2-sonuc');
      // ayni tasarim yeniden istenirse (artik sirada): sorulmaz, dosyasi yenilenir
      await yaz('3303-2'); beklenen('1b indirme bitmedi', await bitti()); r = await sonuc();
      beklenen('1b siradaki tasarim', ayni(r.satir, ['#3303 Kerem Aksoy · yalnızca 2. tasarım: zaten sıradaydı, dosyası yenilendi']) && yer('30x42', U2) === 'sirada' && yer('50x70', U1) === 'dizildi', r);

      // 2) Sirasiz yazilirsa butun siparis: soruda tek tasarimin nasil yazilacagi hatirlatilir. Vazgecilir
      await yaz('3303'); a = await askBekle(); console.log('2 butun siparis     ', JSON.stringify(a));
      beklenen('2 soru', a && a.m === '#3303 daha önce basılmış. Tasarımı yeniden basılsın mı?' && /^#3303 · Kerem Aksoy · 50x70 Siyah, 30x42 Beyaz · /.test(a.d) && a.d.endsWith('\n' + IPUCU), a);
      await sec(0); beklenen('2 bitmedi', await bitti()); r = await sonuc();
      beklenen('2 vazgecildi', ayni(r.satir, ['#3303 Kerem Aksoy · vazgeçildi']) && yer('50x70', U1) === 'dizildi' && ayni(await sira(), [U2]), r);
      // iki sira birden yazilirsa butun siparis demektir
      await yaz('3303-1, 3303-2'); a = await askBekle();
      beklenen('2b iki sira', a && a.m === '#3303 daha önce basılmış. Tasarımı yeniden basılsın mı?' && a.d.endsWith('\n' + IPUCU), a);
      await sec(0); beklenen('2b bitmedi', await bitti());

      // 3) Olmayan sira: indirilmez, yazildigi gibi kutuda kalir. Tek tasarimli sipariste 1. sira butun siparistir
      await yaz('3303-3, 3301-2'); beklenen('3 bitmedi', await bitti()); r = await sonuc(); console.log('3 olmayan sira      ', JSON.stringify(r));
      beklenen('3 olmayan sira', ayni(r.satir, ['#3301 Emre Yıldız · 2. tasarım yok: bu siparişte 1 tasarım var', '#3303 Kerem Aksoy · 3. tasarım yok: bu siparişte 2 tasarım var'])
        && r.kutu === '3301-2, 3303-3' && r.tost === 'İndirilemedi; nedeni numaranın yanında yazıyor' && yer('50x70', U1) === 'dizildi', r);
      await yaz('3301-1'); a = await askBekle();
      beklenen('3b tek tasarimli siparis', a && a.m === '#3301 daha önce basılmış. Tasarımı yeniden basılsın mı?' && !/hepsi basılır|yalnızca/.test(a.d), a);
      await sec(0); beklenen('3b bitmedi', await bitti());

      // 4) Siparis panelinden: cok urunlu sipariste her tasarimin altinda "Yalnizca bunu yeniden indir" (hangisi oldugu resminden gorulur)
      const panel = async (no) => { await js(`openOrder(${no})`); await sleep(2200); return JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#odPreview .od-art')].map((f) => [f.querySelector('figcaption span').textContent, (f.querySelector('[data-odpiece]') || { dataset: {} }).dataset.odpiece || '', (f.querySelector('[data-odpiece]') || {}).textContent || '']))`)); };
      let pn = await panel(3301);
      beklenen('4 tek tasarimli sipariste dugme', pn.length === 1 && !pn[0][1], pn);
      pn = await panel(3303); console.log('4 siparis paneli    ', JSON.stringify(pn)); await shot('pr3-siparis-paneli');
      beklenen('4 panelde tek tasarim dugmeleri', ayni(pn.map((x) => [x[0], x[1], x[2]]).sort(), [[U1, '3303-1', 'Yalnızca bunu yeniden indir'], [U2, '3303-2', 'Yalnızca bunu yeniden indir']].sort()), pn);
      await js(`document.querySelector('#odPreview [data-odpiece="3303-1"]').click()`); a = await askBekle();
      beklenen('4 soru', a && a.m === '#3303 (1. tasarım) daha önce basılmış. Yeniden basılsın mı?' && /yalnızca 1\. tasarım: 50x70 Siyah · /.test(a.d), a);
      await sec(1); for (let i = 0; i < 60 && yer('50x70', U1) !== 'sirada'; i++) await sleep(200);
      await sleep(1500); const t4 = await js(`document.querySelector('#toast').textContent`);
      beklenen('4 birinci tasarim', t4 === '#3303 · yalnızca 1. tasarım: yeniden basılacak' && yer('50x70', U1) === 'sirada' && ayni(await sira(), [U2, U1].sort()), [t4, await sira()]);
      beklenen('4 panel acik kalmadi', (await js(`document.querySelector('#od').classList.contains('open')`)) === true && (await js(`[...document.querySelectorAll('#odPreview [data-odpiece]')].every((b) => !b.disabled && b.textContent === 'Yalnızca bunu yeniden indir')`)) === true);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=sifirla: "Baski al" sayfasindaki Sifirla dugmesi basilmamis sayfalari bozar, tasarimlari yeniden dizilmek uzere geri doner
  if (process.env.H_SCEN === 'sifirla') {
    try {
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'yok: ' + ${JSON.stringify(sel)}; if (b.disabled) return 'kapali'; b.click(); return 'ok'; })()`);
      const ask = async () => JSON.parse(await js(`document.querySelector('#askBg').classList.contains('hidden') ? 'null' : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent) })`));
      const askBekle = async (baslik) => { for (let i = 0; i < 60; i++) { const a = await ask(); if (a && (!baslik || a.t === baslik)) return a; await sleep(150); } return null; };
      const askYok = async () => { for (let i = 0; i < 20; i++) { if (!(await ask())) return true; await sleep(150); } return false; };
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      const sayfalar = async () => JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify({ bekleyen: l.filter((s) => !s.printedAt).map((s) => s.name).sort(), basilan: l.filter((s) => s.printedAt).map((s) => [s.name, s.printedAt]).sort() }))`));
      const klasor = (f) => (/-10x10-/.test(f) ? '10x10' : f.includes('50x70') ? '50x70' : '30x42');
      const dizili = (f) => fs.existsSync(path.join(dp, klasor(f), '_Dizildi', f)), sirada = (f) => fs.existsSync(path.join(dp, klasor(f), f)) && fs.statSync(path.join(dp, klasor(f), f)).isFile();
      const dosyalar = () => ({ sirada: ['10x10', '30x42', '50x70'].flatMap((d) => fs.readdirSync(path.join(dp, d), { withFileTypes: true }).filter((f) => f.isFile() && /\.png$/.test(f.name)).map((f) => f.name)).sort(),
        psd: fs.readdirSync(path.join(dp, '_Sayfalar')).filter((f) => /\.psd$/.test(f)).sort(), kayit: fs.readdirSync(path.join(dp, '_Sayfalar')).filter((f) => /\.json$/.test(f)).sort() });
      const dugme = async () => JSON.parse(await js(`(() => { const b = document.querySelector('#btnSheetsReset'); return JSON.stringify({ gizli: b.classList.contains('hidden'), kapali: b.disabled, yazi: b.textContent.trim(), ipucu: b.title }); })()`));
      const durum = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const loglar = async () => JSON.parse(await js(`window.api.init().then((r) => JSON.stringify(r.logs.map((l) => l.level + ' ' + l.msg)))`));
      const tost = () => js(`document.querySelector('#toast').textContent`);
      const S09 = ['3301-30x42-Siyah.png', '3303-30x42-Beyaz-Urun-2.png', '3301-10x10-NotKarti.png'], S10 = ['3302-50x70-Naturel.png', '3311-50x70-Beyaz.png'], S13 = ['3312-30x42-Siyah-2Adet.png'];
      const BASTAN = ['3312-30x42-Siyah-2Adet.png', '3320-30x42-Siyah.png', '3321-50x70-Naturel.png'];
      const adet3312 = () => js(`window.api.plan(true).then((p) => p.sheets.flatMap((s) => s.items).filter((i) => Number(i.order) === 3312 && !i.card && !i.note).length)`);
      const SABIT = 'Basılanlar listesi, “basıldı” işaretleri ve indirilen dosyalar değişmez.\nBu sayfalar Photoshop\'ta açıksa kapatın, eskisini basmayın. Elle bastığınız sayfa varsa önce “Basıldı işaretle” yapın; yoksa tasarımları ikinci kez basılır.';
      const YOK12 = 'Sayfa-12-4600S: tasarım dosyası klasörde yok (3399-50x70-Siyah.png)', YOK14 = 'Sayfa-14-2600S: içindeki tasarımlar bilinmiyor (bilgi dosyası yok)';
      const KALIR = `2 sayfa yerinde kalır, bozulamıyor:\n${YOK12}\n${YOK14}\n`;

      await js(`setView('sheets')`); await sleep(3000);
      const once = await sayfalar(), d0 = dosyalar(), st0 = durum();
      console.log('1 baslangic         ', JSON.stringify(once.bekleyen), once.basilan.length, JSON.stringify(await dugme()), JSON.stringify(d0.sirada));
      beklenen('1 baslangic sayfalari', ayni(once.bekleyen, ['Sayfa-09-2600S', 'Sayfa-10-4600S', 'Sayfa-12-4600S', 'Sayfa-13-2600S', 'Sayfa-14-2600S']) && once.basilan.length === 2 && ayni(d0.sirada, BASTAN), once);
      const kart = (ad) => js(`(([...document.querySelectorAll('#sheets .sheet-card')].find((c) => c.innerText.includes(${JSON.stringify(ad)})) || {}).innerText || '').replace(/\\s+/g, ' ').slice(0, 260)`);
      beklenen('1 sayfa kartinda baski sayisi', /· 2 baskı/.test(await kart('Sayfa-09-2600S')), await kart('Sayfa-09-2600S'));
      beklenen('1 yarisi dizili siparis', st0.arranged['3312-30x42-Siyah-2Adet.png'] === 1 && (await adet3312()) === 1, [st0.arranged, await adet3312()]);
      beklenen('1 iptal edilen siparis kartta yok', /İptal edilen sipariş var: #3304/.test(await kart('Sayfa-13-2600S')), await kart('Sayfa-13-2600S'));
      let b = await dugme();
      beklenen('1 dugme', !b.gizli && !b.kapali && b.yazi === 'Hepsini yeniden diz' && /Basılanlara dokunmaz/.test(b.ipucu), b);
      await shot('sf1-baski-al');
      // En dar pencerede (1100 x 700) baslik dugmeleri ust uste binmez, ekranin disina tasmaz (sigmazsa alt satira iner)
      win.setSize(1100, 700); await sleep(700); await shot('sf1b-dar-pencere');
      const dar = JSON.parse(await js(`(() => { const r = (q) => { const x = document.querySelector(q).getBoundingClientRect(); return { l: Math.round(x.left), r: Math.round(x.right), t: Math.round(x.top), b: Math.round(x.bottom) }; };
        const k = [r('#sheetTab'), r('#btnSheetsReset'), r('#btnPrintAll')], m = r('.main'), t = r('#view-sheets .page-titles');
        const binen = k.some((x, i) => k.some((y, j) => j > i && x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b));
        return JSON.stringify({ k, binen, tasan: k.some((x) => x.r > m.r || x.l < t.r), baslik: t.r - t.l, pencere: innerWidth }); })()`));
      console.log('  dar pencere       ', JSON.stringify(dar));
      beklenen('1 dar pencerede baslik dugmeleri', dar.pencere <= 1100 && !dar.binen && !dar.tasan && dar.baslik >= 200, dar);
      win.setSize(1440, 900); await sleep(600);
      // "Basilanlar" sekmesinde dugme yok; bir is surerken kapali
      await click('#sheetTab [data-t="done"]'); await sleep(700); b = await dugme();
      beklenen('1 basilanlar sekmesinde dugme gorunuyor', b.gizli, b);
      await click('#sheetTab [data-t="todo"]'); await sleep(700);
      await js(`(async () => { const eski = STATUS; STATUS = { ...STATUS, job: { kind: 'x' } }; await loadSheets(); window.__isSurerken = document.querySelector('#btnSheetsReset').disabled; STATUS = eski; await loadSheets(); })()`); await sleep(500);
      beklenen('1 is surerken dugme acik', (await js(`window.__isSurerken`)) === true && !(await dugme()).kapali, await dugme());

      // 2) Onay: neyin bozulacagi, neyin yerinde kalacagi yazar. Vazgec: hicbir sey degismez
      console.log('2 sifirla           ', await click('#btnSheetsReset')); let a = await askBekle();
      console.log('  soru              ', JSON.stringify(a)); await shot('sf2-onay');
      beklenen('2 onay sorusu', a && a.t === 'Hepsini yeniden diz' && a.m === 'Basılmamış 3 sayfa bozulacak; içindeki 5 baskı ve 1 not kartı yeniden dizilmek üzere “Tasarımları diz”e dönecek.'
        && a.d === KALIR + 'İptal edilen 1 siparişin baskısı geri konmaz.\n' + SABIT && ayni(a.b, ['Vazgeç', 'Hepsini yeniden diz']), a);
      await click('#askBtns [data-ask="0"]'); await sleep(900);
      beklenen('2 vazgecince degisti', ayni(await sayfalar(), once) && ayni(dosyalar(), d0) && ayni(durum().arranged, st0.arranged) && (await adet3312()) === 1 && !(await dugme()).kapali, await sayfalar());

      // 3) Bir dosya siraya alinamiyor (baska programda acik): o sayfa butunuyle yerinde kalir, digerleri bozulur
      //    (siradaki klasorde ayni adda bir klasor: tasima hata verir; ilk dosya tasinmis olur, geri konmasi gerekir)
      const engel = path.join(dp, '30x42', '3303-30x42-Beyaz-Urun-2.png');
      fs.mkdirSync(engel); fs.writeFileSync(path.join(engel, 'x'), 'x');
      await click('#btnSheetsReset'); a = await askBekle('Hepsini yeniden diz'); await click('#askBtns [data-ask="1"]');
      a = await askBekle('Bozulamayan sayfa var'); console.log('3 yarim kalan       ', JSON.stringify(a)); await shot('sf3-bozulamayan');
      b = await dugme(); beklenen('3 is surerken dugme yazisi', b.yazi === 'Bozuluyor…' && b.kapali, b);
      beklenen('3 sifirlanamayan sayfa penceresi', a && a.m === '1 sayfa bozulamadı, “Baskı al”da duruyor.' && /^Sayfa-09-2600S: 3303-30x42-Beyaz-Urun-2\.png sıraya alınamadı \(E[A-Z]+\); başka bir programda açıksa kapatın\nBu sayfalar ve tasarımları olduğu gibi duruyor\. Sorunu giderince yeniden deneyebilirsiniz\.$/.test(a.d) && ayni(a.b, ['Tamam']), a);
      await click('#askBtns [data-ask="0"]'); await sleep(1800);
      let simdi = await sayfalar(), d1 = dosyalar(), st1 = durum(), t3 = await tost();
      console.log('  sonra             ', JSON.stringify(simdi.bekleyen), JSON.stringify(d1.sirada), '|', t3);
      beklenen('3 kalan sayfalar', ayni(simdi.bekleyen, ['Sayfa-09-2600S', 'Sayfa-12-4600S', 'Sayfa-14-2600S']), simdi.bekleyen);
      beklenen('3 yarim kalan sayfanin dosyalari geri konmadi', S09.every(dizili) && !sirada(S09[0]) && !sirada(S09[2]) && fs.existsSync(path.join(dp, '_Sayfalar', 'Sayfa-09-2600S.psd')), S09.map((f) => [f, dizili(f), sirada(f)]));
      beklenen('3 bozulan sayfalarin dosyalari', ayni(d1.sirada, [...BASTAN, ...S10].sort()) && ![...S10, ...S13].some(dizili) && ayni(d1.psd, ['Sayfa-09-2600S.psd', 'Sayfa-1.psd', 'Sayfa-12-4600S.psd', 'Sayfa-14-2600S.psd', 'Sayfa-2.psd']), d1);
      beklenen('3 iptal edilen siparis siraya dondu', !sirada('3304-30x42-Siyah.png'));
      // Sayfa-13 bozulunca 2 adetlik dosyanin dizili sayimi silinir (iki kopyasi da yeniden dizilecek); yarida kalan Sayfa-09 sayimi degistirmez
      beklenen('3 dizili sayimi', st1.arranged['3312-30x42-Siyah-2Adet.png'] === undefined && ayni(Object.keys(st1.arranged || {}).sort(), Object.keys(st0.arranged).filter((k) => k !== '3312-30x42-Siyah-2Adet.png').sort()), st1.arranged);
      beklenen('3 bildirim', t3 === '2 sayfa bozuldu, tasarımları yeniden dizilecek. “Tasarımları diz” ekranında “Sayfaları hazırla”ya basın. 3 sayfa yerinde kaldı.', t3);
      beklenen('3 basilanlar degisti', ayni(simdi.basilan, once.basilan) && ayni(st1.printed, st0.printed), simdi.basilan);
      let lg = (await loglar()).filter((l) => /hepsi yeniden|bozul|yeniden dizilemedi/i.test(l));
      console.log('  etkinlik          ', JSON.stringify(lg));
      beklenen('3 etkinlik', lg.includes('ok Basılmamış sayfaların hepsi yeniden dizilecek: 2 sayfa bozuldu; tasarımları “Tasarımları diz” ekranında.') && lg.includes(`warn 2 sayfa bozulamadı, yerinde kaldı: ${YOK12}; ${YOK14}.`)
        && lg.includes('ok Sayfa-13-2600S bozuldu, 1 dosya yeniden dizilecek.') && lg.includes('ok Sayfa-10-4600S bozuldu, 2 dosya yeniden dizilecek.') && lg.some((l) => /^error Sayfa-09-2600S yeniden dizilemedi: 3303-30x42-Beyaz-Urun-2\.png sıraya alınamadı/.test(l)), lg);
      let p = JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify({ sira: [...new Set(p.sheets.flatMap((s) => s.items).filter((i) => !i.card && !i.note).map((i) => Number(i.order)))].sort(), adet: p.sheets.flatMap((s) => s.items).filter((i) => Number(i.order) === 3312 && !i.card && !i.note).length, not: p.sheets.flatMap((s) => s.items).filter((i) => i.note).map((i) => Number(i.order)) }))`));
      beklenen('3 yeniden dizilecekler', ayni(p.sira, [3302, 3311, 3312, 3320, 3321]) && p.adet === 2 && !p.not.length, p);

      // 4) Engel kalkinca yeniden: kalan sayfa da bozulur; tasarim dosyasi olmayan sayfa yine yerinde kalir
      fs.rmSync(engel, { recursive: true });
      await click('#btnSheetsReset'); a = await askBekle('Hepsini yeniden diz');
      beklenen('4 ikinci onay', a && a.m === 'Basılmamış 1 sayfa bozulacak; içindeki 2 baskı ve 1 not kartı yeniden dizilmek üzere “Tasarımları diz”e dönecek.' && a.d === KALIR + SABIT, a);
      await click('#askBtns [data-ask="1"]'); await sleep(2500);
      simdi = await sayfalar(); d1 = dosyalar(); st1 = durum(); const t4 = await tost();
      console.log('4 sonra             ', JSON.stringify(simdi.bekleyen), JSON.stringify(d1), '|', t4);
      beklenen('4 pencere acik kaldi', await askYok(), await ask());
      b = await dugme(); beklenen('4 dugme eski haline donmedi', b.yazi === 'Hepsini yeniden diz' && !b.kapali, b);
      beklenen('4 basilmamis sayfalar', ayni(simdi.bekleyen, ['Sayfa-12-4600S', 'Sayfa-14-2600S']), simdi.bekleyen);
      beklenen('4 tasarimlar siraya donmedi', ayni(d1.sirada, [...BASTAN, ...S09, ...S10].sort()) && ![...S09, ...S10, ...S13].some(dizili), d1.sirada);
      // (bozulan sayfanin PSD'si gider; .json kaydi kalir ama sayfa sayilmaz, numarasi yeniden kullanilmaz)
      beklenen('4 sayfa dosyalari', ayni(d1.psd, ['Sayfa-1.psd', 'Sayfa-12-4600S.psd', 'Sayfa-14-2600S.psd', 'Sayfa-2.psd']) && ayni(d1.kayit, d0.kayit), d1);
      beklenen('4 dizili sayimi', !Object.keys(st1.arranged || {}).some((k) => [...S09, ...S10, ...S13].includes(k)), st1.arranged);
      beklenen('4 bildirim', t4 === '1 sayfa bozuldu, tasarımları yeniden dizilecek. “Tasarımları diz” ekranında “Sayfaları hazırla”ya basın. 2 sayfa yerinde kaldı.', t4);
      beklenen('4 basilanlar degisti', ayni(simdi.basilan, once.basilan) && ayni(st1.printed, st0.printed), simdi.basilan);
      await shot('sf4-sifirlandi');
      p = JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify({ sira: [...new Set(p.sheets.flatMap((s) => s.items).filter((i) => !i.card && !i.note).map((i) => Number(i.order)))].sort(), adet: p.sheets.flatMap((s) => s.items).filter((i) => Number(i.order) === 3312 && !i.card && !i.note).length, not: p.sheets.flatMap((s) => s.items).filter((i) => i.note).map((i) => Number(i.order)) }))`));
      console.log('  dizilecekler      ', JSON.stringify(p));
      beklenen('4 yeniden dizilecekler', ayni(p.sira, [3301, 3302, 3303, 3311, 3312, 3320, 3321]) && p.adet === 2 && ayni(p.not, [3301]), p);
      await js(`setView('plan')`); await sleep(1500); await shot('sf5-tasarimlari-diz');

      // 5) Yalnizca bozulamayan sayfalar kalmisken: sifirlanir gibi yapilmaz, nedenleri yazilir
      await js(`setView('sheets')`); await sleep(1200);
      await click('#btnSheetsReset'); a = await askBekle(); console.log('5 bozulamayan       ', JSON.stringify(a)); await shot('sf6-bozulamiyor');
      beklenen('5 bozulamayan sayfa penceresi', a && a.t === 'Hepsini yeniden diz' && a.m === 'Basılmamış 2 sayfa bozulamıyor.' && ayni(a.b, ['Tamam'])
        && a.d === `${YOK12}\n${YOK14}\nBozulursa tasarımı kaybolur, bu yüzden yerinde bırakıldı. Sayfayı basabilir, basıldıysa “Basıldı işaretle” yapabilirsiniz.`, a);
      await click('#askBtns [data-ask="0"]'); await sleep(1200);
      beklenen('5 bozulamayan sayfa degisti', ayni((await sayfalar()).bekleyen, ['Sayfa-12-4600S', 'Sayfa-14-2600S']) && fs.existsSync(path.join(dp, '_Sayfalar', 'Sayfa-12-4600S.psd')) && fs.existsSync(path.join(dp, '_Sayfalar', 'Sayfa-14-2600S.psd')) && !(await dugme()).kapali, await sayfalar());
      // 6) Basilmamis sayfa kalmayinca dugme kapanir; dogrudan istek de reddedilir
      for (const ad of ['Sayfa-12-4600S', 'Sayfa-14-2600S']) await js(`window.api.markPrinted(${JSON.stringify(path.join(dp, '_Sayfalar', ad + '.psd'))}, true)`);
      await sleep(1500);
      b = await dugme(); const bos = JSON.parse(await js(`window.api.sheetsReset().then((r) => JSON.stringify(r))`));
      const bosEkran = await js(`(document.querySelector('#sheets .empty-state') || {}).innerText || ''`);
      console.log('6 sayfa kalmayinca  ', JSON.stringify(b), JSON.stringify(bos), '|', bosEkran.replace(/\n/g, ' / '));
      beklenen('6 dugme kapali degil', !b.gizli && b.kapali, b);
      beklenen('6 bos istek', ayni(bos, { error: 'Yeniden dizilecek sayfa yok: basılmamış sayfa bulunmuyor.' }) && !(await ask()), bos);
      beklenen('6 bos ekran yonlendirmesi', /Basılacak sayfa yok/.test(bosEkran) && /sayfa dizilmeyi bekliyor/.test(bosEkran) && /Tasarımları dizmeye git/.test(bosEkran), bosEkran);
      beklenen('6 basilanlar', (await sayfalar()).basilan.length === 4 && Object.keys(durum().printed).length === 4, (await sayfalar()).basilan);
      await shot('sf7-bos');
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=adres: adresi hatali siparisin tasarimi dizilmez, sayfasi basilmaz; adres duzelince kendiliginden siraya girer
  if (process.env.H_SCEN === 'adres') {
    try {
      // H_FAILFAST=1: ilk beklenmeyen sonucta senaryo biter
      const beklenen = (ad, kosul, ek) => { if (kosul) return; console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (erken bitti)'); app.exit(0); throw new Error('erken bitti'); } };
      const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'yok: ' + ${JSON.stringify(sel)}; b.click(); return 'ok'; })()`);
      const ask = async () => JSON.parse(await js(`document.querySelector('#askBg').classList.contains('hidden') ? 'null' : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent) })`));
      const askBekle = async () => { for (let i = 0; i < 60; i++) { const a = await ask(); if (a) return a; await sleep(150); } return null; };
      const plan = async () => JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify({ sira: [...new Set(p.sheets.flatMap((s) => s.items).map((i) => Number(i.order)))].sort(), adres: p.held.filter((h) => h.adres).map((h) => [h.order, h.reason, !!h.off]).sort(), diger: p.held.filter((h) => !h.adres).map((h) => h.order), paket: p.packed }))`));
      const kargo = async () => JSON.parse(await js(`window.api.kargo(true).then((r) => JSON.stringify({ hata: r.error || null, adres: (r.errors || []).map((e) => Number(e.no)).sort(), cod: r.codError || null, gel: r.geliverError || null }))`));
      const sayfalar = async () => JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify(l.filter((s) => !s.printedAt).map((s) => [s.name, s.adres])))`));
      let gorulen = 0;
      const yeniLog = async () => { const all = JSON.parse(await js(`window.api.init().then((r) => JSON.stringify(r.logs.map((l) => l.level + ' ' + l.msg)))`)); const out = all.slice(gorulen); gorulen = all.length; return out.filter((l) => /adres|basılmadı|Otomatik baskı/i.test(l)); };
      const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const K_ILCE = 'Adres hatası: ilçe bulunamadı', G_ILCE = 'Adres hatası: İlçe bulunamadı';
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      // "kesinti sirasinda yeni tasarim indi": dizilmeyi bekleyen #3313'un dosya zamani simdi olur (klasor onbellegi de yenilenir)
      const yeniInmis = (ad = '50x70/3313-50x70-Ceviz.png') => { const f = path.join(dp, ad), t = path.join(path.dirname(f), 'gecici.tmp'), n = new Date(); fs.utimesSync(f, n, n); fs.writeFileSync(t, ''); fs.rmSync(t); };
      const S9 = path.join(dp, '_Sayfalar', 'Sayfa-09-2600S.psd'), S10 = path.join(dp, '_Sayfalar', 'Sayfa-10-2600S.psd'), S11 = path.join(dp, '_Sayfalar', 'Sayfa-11-2600S.psd');

      // 1) Ilk okuma: adresi hatali iki siparis dizilmez; ilk okumada (guncellemeden sonra) tek tek bildirim yazilmaz
      let k = await kargo(); await sleep(600);
      let p = await plan(), lg = await yeniLog();
      console.log('1 ilk durum         ', JSON.stringify(p), '| kargo:', JSON.stringify(k), '| etkinlik:', JSON.stringify(lg));
      beklenen('1 adresi hatali siparisler listede yok', ayni(k.adres, [3306, 3320, 3321]), k);
      beklenen('1 adresi hatali tasarim dizildi', ayni(p.sira, [3313]), p);
      beklenen('1 bekletme nedeni yanlis', ayni(p.adres, [[3320, G_ILCE, false], [3321, K_ILCE, false]]), p.adres);
      beklenen('1 paketlenmis siparis adres yuzunden bekletildi', !p.adres.some((x) => x[0] === 3306) && p.paket.includes(3306), p);
      beklenen('1 ilk okumada bildirim yazildi', !lg.length, lg);
      await js(`setView('plan')`); await sleep(1500);
      const kutu = JSON.parse(await js(`JSON.stringify({ gizli: document.querySelector('#adrBox').classList.contains('hidden'), baslik: document.querySelector('#adrTitle').textContent, liste: [...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent), not: !document.querySelector('#adrNote').classList.contains('hidden'), ozet: document.querySelector('#planSummary').textContent, dugme: (document.querySelector('#adrBox [data-view="adres"]') || {}).textContent, odeme: !document.querySelector('#heldBox').classList.contains('hidden') })`));
      console.log('  dizme ekrani      ', JSON.stringify(kutu)); await shot('ad1-adresi-hatali-dizilmez');
      beklenen('1 adres kutusu', !kutu.gizli && kutu.baslik === 'Adres hatası (2)' && ayni(kutu.liste, ['3320-30x42-Siyah · İlçe bulunamadı', '3321-50x70-Naturel · ilçe bulunamadı']) && !kutu.not && kutu.dugme === 'Adres hatalarını aç' && !kutu.odeme, kutu);
      beklenen('1 ozet satiri', /1 baskı → 1 sayfa/.test(kutu.ozet) && /adresi hatalı 2 sipariş dizilmedi/.test(kutu.ozet) && !/ödeme bekliyor/.test(kutu.ozet), kutu.ozet);
      // dosya listesi ve siparisler sayfasi
      const dosya = JSON.parse(await js(`window.api.orders().then((r) => JSON.stringify(r.groups.flatMap((g) => g.files).filter((f) => f.status === 'pending').map((f) => [f.info.order, f.hold, f.done]).sort()))`));
      console.log('  bekleyen dosyalar ', JSON.stringify(dosya));
      beklenen('1 dosya rozetleri', ayni(dosya, [[3290, null, 'Paketlendi'], [3306, null, 'Paketlendi'], [3313, null, ''], [3320, G_ILCE, ''], [3321, K_ILCE, '']]), dosya);
      await js(`setView('orders')`); await sleep(2200);
      const sip = JSON.parse(await js(`JSON.stringify({ satir: [...document.querySelectorAll('#ordRows tr')].filter((r) => /#33(20|21|13)(?!\\d)/.test(r.textContent)).map((r) => [(r.querySelector('.no span') || {}).textContent, (r.querySelector('td:last-child .chip') || {}).textContent, (r.querySelector('td:last-child .sub') || {}).textContent]), bilgi: document.querySelector('#ordInfo').textContent })`));
      console.log('  siparisler        ', JSON.stringify(sip)); await shot('ad2-siparisler');
      beklenen('1 siparisler sayfasi rozetleri', ayni(sip.satir, [['#3321', 'Adres hatası', K_ILCE], ['#3320', 'Adres hatası', G_ILCE], ['#3313', 'Basılmadı', 'Sırada']]), sip.satir);
      beklenen('1 siparisler ozeti', /2 adres hatası/.test(sip.bilgi) && /0 ödeme bekliyor/.test(sip.bilgi), sip.bilgi);
      await js(`setView('home')`); await sleep(1500);
      const ana = await js(`[...document.querySelectorAll('#homeAlerts *, #homeNext *')].map((e) => e.children.length ? '' : e.textContent).filter(Boolean).join(' | ')`);
      console.log('  ana sayfa         ', ana.slice(0, 400)); await shot('ad3-ana-sayfa');
      beklenen('1 ana sayfa uyarisi', /adres hatası/.test(ana) && /tasarımı da basılmıyor/.test(ana) && !/ödeme bekliyor/.test(ana), ana.slice(0, 300));
      const od = JSON.parse(await js(`window.api.orderInfo(3321).then((d) => JSON.stringify({ hold: d.hold, adr: d.addrError && d.addrError.error }))`));
      beklenen('1 siparis paneli', od.hold === K_ILCE && /ilçe bulunamadı/.test(od.adr || ''), od);

      // 2) Sayfa hazirlandiktan / tasarim basildiktan SONRA adres hatasi cikar
      beklenen('2 baslangicta sayfa uyarisi var', ayni(await sayfalar(), [['Sayfa-11-2600S', []], ['Sayfa-10-2600S', []], ['Sayfa-09-2600S', []]]), await sayfalar());
      ADR.sorun.set(3302, ILCE_YOK); ADR.sorun.set(3312, ILCE_YOK); gelHata(3310, true); gelHata(3290, true);
      k = await kargo(); await sleep(700); lg = await yeniLog();
      console.log('2 yeni hatalar      ', JSON.stringify(k.adres), '| etkinlik:', JSON.stringify(lg));
      beklenen('2 hazir sayfadaki siparis bildirilmedi', lg.some((l) => /^warn #3302 adresi hatalı \(ilçe bulunamadı\): Sayfa-09-2600S basılmaz\./.test(l)), lg);
      beklenen('2 basilmis tasarim bildirilmedi', lg.some((l) => /^warn #3312 basıldı ama adresi hatalı \(ilçe bulunamadı\)\. Baskıyı ayırın; adres düzelmeden paketlemeyin\./.test(l)), lg);
      beklenen('2 dosyasi olmayan / paketlenmis siparis icin bildirim yazildi', !lg.some((l) => /#33(10|90)/.test(l)) && lg.length === 2 && k.adres.includes(3290), lg);
      beklenen('2 sayfa kartinda adres uyarisi yok', ayni(await sayfalar(), [['Sayfa-11-2600S', []], ['Sayfa-10-2600S', []], ['Sayfa-09-2600S', [3302]]]), await sayfalar());
      const basilmis = JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify(l.filter((s) => s.printedAt).map((s) => [s.name, s.adres, s.meta.items.some((i) => Number(i.order) === 3312)])))`));
      beklenen('2 basilmis sayfada adres uyarisi var', basilmis.length === 2 && basilmis.every((x) => ayni(x[1], [])) && basilmis.some((x) => x[2]), basilmis);
      await js(`setView('sheets')`); await sleep(1500);
      const kart = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('.sheet-card')].filter((c) => /Sayfa-(09|10)-/.test(c.textContent)).map((c) => ({ ad: c.querySelector('.sheet-info b').textContent, uyari: [...c.querySelectorAll('.od-warn')].map((w) => w.querySelector('b').textContent + ' | ' + (w.querySelector('button') || {}).textContent), rozet: [...c.querySelectorAll('.so-row')].map((r) => r.querySelector('.so-no').textContent.trim() + ':' + ((r.querySelector('.chip.err') || {}).textContent || '-')) })).sort((x, y) => x.ad.localeCompare(y.ad)))`));
      console.log('  sayfa kartlari    ', JSON.stringify(kart)); await shot('ad4-sayfa-karti');
      beklenen('2 sayfa karti', ayni(kart, [{ ad: 'Sayfa-09-2600S', uyari: ['Adresi hatalı sipariş var: #3302 | Adresi hatalıyı çıkar, yeniden diz'], rozet: ['#3301:-', '#3302:Adres hatası'] }, { ad: 'Sayfa-10-2600S', uyari: [], rozet: ['#3311:-'] }]), kart);

      // 3) Adresi hatali siparisin sayfasi basilmaz; nedeni sorulur
      console.log('3 Sayfa-09 yazdir   ', await js(`(() => { const b = [...document.querySelectorAll('[data-print]')].find((x) => /Sayfa-09/.test(x.dataset.print)); if (!b) return 'dugme yok'; b.click(); return 'ok'; })()`));
      let a = await askBekle(); console.log('  soru              ', JSON.stringify(a)); await shot('ad5-basilmadi-sorusu');
      beklenen('3 basilmadi sorusu', a && a.t === 'Adresi hatalı sipariş var' && a.m === `Sayfa-09-2600S: #3302 (${K_ILCE})\nBu sayfa basılmadı.` && /Adresi hatalıyı çıkar, yeniden diz/.test(a.d) && ayni(a.b, ['Tamam']), a);
      await click('#askBtns [data-ask="0"]'); await sleep(900);
      lg = await yeniLog();
      beklenen('3 sayfa basildi sayildi', ayni(await sayfalar(), [['Sayfa-11-2600S', []], ['Sayfa-10-2600S', []], ['Sayfa-09-2600S', [3302]]]) && !/gönderildi/.test(await js(`document.querySelector('#toast').textContent`)), await js(`document.querySelector('#toast').textContent`));
      beklenen('3 etkinlik satiri', lg.some((l) => /^warn Sayfa-09-2600S\.psd basılmadı: #3302 \(Adres hatası: ilçe bulunamadı\)/.test(l)), lg);
      // toplu yazdirma: adresi duzgun sayfa icin "digerini bas" secenegi; vazgecilince hicbiri basilmaz
      const toplu = js(`window.api.print(${JSON.stringify([S9, S10])}).then((r) => JSON.stringify(r))`);
      a = await askBekle(); console.log('  toplu soru        ', JSON.stringify(a && { t: a.t, b: a.b }));
      beklenen('3 toplu yazdirma sorusu', a && a.t === 'Adresi hatalı sipariş var' && ayni(a.b, ['Vazgeç', 'Diğer 1 sayfayı bas']) && /^Sayfa-09-2600S: #3302/.test(a.m), a);
      await click('#askBtns [data-ask="0"]');
      beklenen('3 vazgecince sonuc', ayni(JSON.parse(await toplu), { canceled: true, files: [] }), await toplu);
      // adres disi bekletme (sorunlu siparis): baslik genel, yonerge farkli
      const tek = js(`window.api.print(${JSON.stringify([S11])}).then((r) => JSON.stringify(r))`);
      a = await askBekle(); console.log('  sorunlu sayfa     ', JSON.stringify(a && { t: a.t, m: a.m, b: a.b }));
      beklenen('3 sorunlu siparisli sayfa sorusu', a && a.t === 'Bekletilen sipariş var' && /#3305 \(Sorunlu/.test(a.m) && !/Adresi hatalıyı çıkar/.test(a.d) && /Photoshop/.test(a.d) && ayni(a.b, ['Tamam']), a);
      await click('#askBtns [data-ask="0"]'); await tek; await yeniLog();
      // daha once basilmis sayfa yeniden basilirken: "cikar, yeniden diz" onerilmez (basilmis sayfa bozulamaz)
      const s12 = JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify(l.filter((s) => s.printedAt && s.meta.items.some((i) => Number(i.order) === 3312)).map((s) => s.path)))`));
      const yine = js(`window.api.print(${JSON.stringify(s12.slice(0, 1))}).then((r) => JSON.stringify(r))`);
      a = await askBekle(); console.log('  basilmis sayfa    ', JSON.stringify(a && { t: a.t, m: a.m, d: a.d }));
      beklenen('3 basilmis sayfayi yeniden basma sorusu', a && a.t === 'Adresi hatalı sipariş var' && /#3312 \(Adres hatası: ilçe bulunamadı\)/.test(a.m) && /daha önce basılmıştı/.test(a.d) && /Numarayla indir/.test(a.d) && !/çıkar, yeniden diz/.test(a.d), a);
      await click('#askBtns [data-ask="0"]'); await yine; await yeniLog();
      // Geliver siparisinin hazir sayfasi: adres hatasi cikinca kart ve rozet, duzelince "basilabilir"
      gelHata(3311, true); await kargo(); await sleep(700); lg = await yeniLog();
      await js(`loadSheets()`); await sleep(1200);
      const k10 = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('.sheet-card')].filter((c) => /Sayfa-10-/.test(c.textContent)).map((c) => ({ uyari: [...c.querySelectorAll('.od-warn')].map((w) => w.querySelector('b').textContent), rozet: [...c.querySelectorAll('.so-row')].map((r) => r.querySelector('.so-no').textContent.trim() + ':' + ((r.querySelector('.chip.err') || {}).textContent || '-')) })))`));
      console.log('  Geliver sayfasi   ', JSON.stringify(k10), JSON.stringify(lg));
      beklenen('3 Geliver siparisli sayfa', ayni(k10, [{ uyari: ['Adresi hatalı sipariş var: #3311'], rozet: ['#3311:Adres hatası'] }]) && ayni(lg, ['warn #3311 adresi hatalı (İlçe bulunamadı): Sayfa-10-2600S basılmaz. Adresi düzeltin ya da “Baskı al” ekranında “Adresi hatalıyı çıkar, yeniden diz”e basın.']), { k10, lg });
      gelHata(3311, false); await kargo(); await sleep(700); lg = await yeniLog();
      beklenen('3 hazir sayfadaki siparisin adresi duzelince', ayni(lg, ['ok #3311 adresi düzeldi: Sayfa-10-2600S basılabilir.']) && ayni(await sayfalar(), [['Sayfa-11-2600S', []], ['Sayfa-10-2600S', []], ['Sayfa-09-2600S', [3302]]]), lg);
      await js(`loadSheets()`); await sleep(900);

      // 4) "Adresi hatalıyı çıkar, yeniden diz": sayfa bozulur, adresi duzgun tasarim yeniden dizilir, hatali olan bekler
      console.log('4 cikar, yeniden diz', await js(`(() => { const b = [...document.querySelectorAll('.od-warn [data-relay]')].find((x) => /Sayfa-09/.test(x.dataset.relay)); if (!b) return 'dugme yok'; b.click(); return 'ok'; })()`));
      a = await askBekle(); console.log('  onay              ', a && a.t); await click('#askBtns [data-ask="1"]'); await sleep(2500);
      p = await plan(); console.log('  sonra             ', JSON.stringify(p), '|', JSON.stringify(await sayfalar()));
      beklenen('4 yeniden dizim', ayni(p.sira, [3301, 3313]) && ayni(p.adres.map((x) => x[0]), [3302, 3320, 3321]) && ayni(await sayfalar(), [['Sayfa-11-2600S', []], ['Sayfa-10-2600S', []]]), p);
      await js(`setView('plan')`); await sleep(1300); await shot('ad6-yeniden-dizildi');

      // 5) Adres duzelir: tasarim kendiliginden dizilecekler arasina girer
      await js(`setView('adres')`); await sleep(1800);
      const satir = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#adresRows tr')].map((r) => [(r.querySelector('.no span') || {}).textContent, !!r.querySelector('[data-codok]')]))`));
      const bas = await js(`document.querySelector('#view-adres .page-titles p').textContent`);
      console.log('5 adres hatalari    ', JSON.stringify(satir)); await shot('ad7-adres-hatalari');
      beklenen('5 adres hatalari listesi', ayni(satir, [['#3321', true], ['#3320', false], ['#3312', false], ['#3310', false], ['#3306', false], ['#3302', false], ['#3290', false]]), satir);
      beklenen('5 ekran aciklamasi', /tasarımı da adres düzelene kadar dizilmez, basılmaz/.test(bas), bas);
      await yeniLog();
      console.log('  duzelttim         ', await click('#adresRows [data-codok]')); await sleep(2500);
      lg = await yeniLog(); p = await plan();
      console.log('  sonra             ', JSON.stringify(p.sira), JSON.stringify(p.adres.map((x) => x[0])), '| onay:', JSON.stringify(ADR.onay), '| etkinlik:', JSON.stringify(lg));
      beklenen('5 kapida odeme adresi duzelince', ayni(ADR.onay, [3321]) && ayni(p.sira, [3301, 3313, 3321]) && ayni(p.adres.map((x) => x[0]), [3302, 3320]), p);
      beklenen('5 duzeldi bildirimi (kapida)', lg.some((l) => l === 'ok #3321 adresi düzeldi, dizilecek tasarımlara alındı.'), lg);
      await js(`setView('plan')`); await sleep(1400);
      beklenen('5 dizme ekraninda iki siparis', ayni(await js(`[...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent).join(' | ')`), '3302-50x70-Naturel · ilçe bulunamadı | 3320-30x42-Siyah · İlçe bulunamadı'), await js(`[...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent).join(' | ')`));
      gelHata(3320, false); await kargo(); await sleep(1600); lg = await yeniLog(); p = await plan();
      beklenen('5 dizme ekrani kendiliginden yenilenmedi', ayni(await js(`[...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent).join(' | ')`), '3302-50x70-Naturel · ilçe bulunamadı'), await js(`[...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent).join(' | ')`));
      beklenen('5 Geliver adresi duzelince', ayni(p.sira, [3301, 3313, 3320, 3321]) && ayni(p.adres.map((x) => x[0]), [3302]), p);
      beklenen('5 duzeldi bildirimi (Geliver)', ayni(lg, ['ok #3320 adresi düzeldi, dizilecek tasarımlara alındı.']), lg);

      // 6) Emin olunamayan durumlar: eski karar gecerli kalir (adresi hatali siparis baskiya girmez)
      const tutuluyor = async (ad) => { const r = await kargo(); await sleep(500); const q = await plan(), l = await yeniLog();
        console.log(`  ${ad}`.padEnd(22), JSON.stringify(q.adres.map((x) => x[0])), JSON.stringify(q.sira), '| kargo:', JSON.stringify(r), JSON.stringify(l));
        beklenen(`6 ${ad}: bekletme kalkti`, ayni(q.adres.map((x) => x[0]), [3302]) && !q.sira.includes(3302) && !l.some((x) => /düzeldi/.test(x)), q); return r; };
      console.log('6 emin olunamayan   ');
      ADR.sorun.delete(3302); ADR.kontrol.set(3302, 'bekliyor'); await tutuluyor('denetlenemedi');
      ADR.kontrol.delete(3302); ADR.codDown = true; k = await tutuluyor('sunucu kapali');
      beklenen('6 sunucu kapaliyken liste hatasi yok', !!k.cod && !k.gel, k);
      beklenen('6 liste okunamazken "listede yok" isareti', ayni((await plan()).adres, [[3302, K_ILCE, false]]), (await plan()).adres);
      ADR.gelDown = true; await tutuluyor('ikisi de kapali'); ADR.gelDown = false;
      await js(`setView('plan')`); await sleep(1300);
      let ipucu = JSON.parse(await js(`JSON.stringify({ liste: [...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent), not: !document.querySelector('#adrNote').classList.contains('hidden') })`));
      beklenen('6 liste okunamazken "listede yok" yazildi', ayni(ipucu, { liste: ['3302-50x70-Naturel · ilçe bulunamadı'], not: false }), ipucu);
      // Dizmeye basilinca: kaynak kesildikten sonra yeni tasarim inmediyse sorulmaz (bekleyenlerin hepsi denetlenmisti).
      // Paketlenmis siparisin (#3306) yeniden inen dosyasi "yeni tasarim" sayilmaz: adresi denetlenecek bir is degildir.
      yeniInmis('30x42/3306-30x42-Siyah.png');
      const eski = js(`window.api.build(false).then((r) => JSON.stringify(r))`); await sleep(1800); a = await ask();
      beklenen('6 yeni tasarim inmemisken adres sorusu soruldu', !a || a.t !== 'Adres kontrolü yapılamadı', a);
      if (a) await click('#askBtns [data-ask="0"]');
      await Promise.race([eski, sleep(8000)]); await sleep(500); await yeniLog();
      // Kesinti sirasinda yeni tasarim indi: adresi denetlenemedi, sorulur
      yeniInmis();
      console.log('  sayfalari hazirla ', await click('#btnBuild')); a = await askBekle(); console.log('  soru              ', JSON.stringify(a)); await shot('ad8-adres-kontrolu-yapilamadi');
      beklenen('6 denetlenemedi sorusu', a && a.t === 'Adres kontrolü yapılamadı' && a.m === 'Kapıda ödeme listesi okunamadı; yeni gelen siparişlerin adresi kontrol edilemedi.' && ayni(a.b, ['Vazgeç', 'Yine de hazırla']), a);
      await click('#askBtns [data-ask="0"]'); await sleep(700);
      beklenen('6 vazgecince sayfa hazirlandi', ayni(await sayfalar(), [['Sayfa-11-2600S', []], ['Sayfa-10-2600S', []]]) && !(await ask()), await sayfalar());
      ADR.gelDown = true; yeniInmis();
      const iki = js(`window.api.build(false).then((r) => JSON.stringify(r))`); a = await askBekle();
      beklenen('6 iki kaynak da okunamadi', a && a.m === 'Kapıda ödeme listesi ve Geliver listesi okunamadı; yeni gelen siparişlerin adresi kontrol edilemedi.', a);
      await click('#askBtns [data-ask="0"]'); beklenen('6 vazgec sonucu', ayni(JSON.parse(await iki), { canceled: true }), await iki);
      ADR.gelDown = false; ADR.codDown = false;
      ADR.gizli.add(3302);   // (asagida) siparis kargo listesinin disinda kalmis; kaynaklar yeniden okunurken bekletmesi kalkmasin
      const olagan = js(`window.api.build(false).then((r) => JSON.stringify(r))`); await sleep(1800); a = await ask();
      beklenen('6 kaynaklar okunurken adres sorusu soruldu', !a || a.t !== 'Adres kontrolü yapılamadı', a);
      if (a) await click('#askBtns [data-ask="0"]');
      console.log('  olagan hazirlama  ', String(await Promise.race([olagan, sleep(8000).then(() => 'bitmedi')])).slice(0, 160)); await sleep(500); await yeniLog();
      // Siparis kargo listesinin disinda kalmis (gun sayisi): bekletme surer, nedeni yazilir
      await tutuluyor('listede yok');
      beklenen('6 listede yok isareti', ayni((await plan()).adres, [[3302, K_ILCE, true]]), (await plan()).adres);
      await js(`loadKargo(true).then(() => loadPlan())`); await sleep(1500);
      ipucu = JSON.parse(await js(`JSON.stringify({ liste: [...document.querySelectorAll('#adrList .tag')].map((t) => t.textContent), not: !document.querySelector('#adrNote').classList.contains('hidden') })`));
      console.log('  listede yok       ', JSON.stringify(ipucu)); await shot('ad9-listede-yok');
      beklenen('6 listede yok ipucu', ayni(ipucu, { liste: ['3302-50x70-Naturel · ilçe bulunamadı · kargo listesinde yok'], not: true }), ipucu);
      // Liste yeniden gorur ve hatasizdir: kalkar
      ADR.gizli.delete(3302); await kargo(); await sleep(600); lg = await yeniLog(); p = await plan();
      beklenen('6 duzeldigi kesinlesince kalkar', ayni(p.adres, []) && p.sira.includes(3302) && ayni(lg, ['ok #3302 adresi düzeldi, dizilecek tasarımlara alındı.']), { p, lg });

      // 7) Ayar: "Adresi hatalı siparişin tasarımını beklet" kapatilinca bekletilmez, acilinca yeniden bekletilir
      ADR.sorun.set(3302, ILCE_YOK); await kargo(); await sleep(600); lg = await yeniLog(); p = await plan();
      beklenen('7 hata geri gelince bekletilir', ayni(p.adres.map((x) => x[0]), [3302]) && ayni(lg, ['warn #3302 adresi hatalı (ilçe bulunamadı): tasarımı adres düzelene kadar dizilmez.']), { p, lg });
      const kutucuk = await js(`(() => { const e = document.querySelector('[name="kargo.addrHold"]'); return e ? e.checked + ' | ' + e.closest('label').textContent.trim() : 'yok'; })()`);
      console.log('7 ayar              ', kutucuk);
      beklenen('7 ayar kutusu', /^true \| Adresi hatalı siparişin tasarımını beklet/.test(kutucuk), kutucuk);
      await js(`window.api.saveConfig({ kargo: { addrHold: false } }).then((r) => { CFG = r.config; })`); await sleep(500);
      ADR.sorun.set(3321, ILCE_YOK); ADR.codDown = true; await kargo(); ADR.codDown = false; await kargo(); await sleep(500); lg = await yeniLog(); p = await plan();
      console.log('  kapaliyken        ', JSON.stringify(p), JSON.stringify(lg));
      beklenen('7 kapaliyken bekletildi', ayni(p.adres, []) && p.sira.includes(3302) && p.sira.includes(3321) && !lg.length, { p, lg });
      ADR.codDown = true; yeniInmis();
      const kapali = js(`window.api.build(false).then((r) => JSON.stringify(r))`); await sleep(1500);
      a = await ask(); ADR.codDown = false;
      beklenen('7 kapaliyken adres sorusu soruldu', !a || a.t !== 'Adres kontrolü yapılamadı', a);
      if (a) { await click('#askBtns [data-ask="0"]'); } await Promise.race([kapali, sleep(4000)]);
      await js(`window.api.saveConfig({ kargo: { addrHold: true } }).then((r) => { CFG = r.config; })`); await sleep(500); p = await plan();
      beklenen('7 acilinca yeniden bekletilir', ayni(p.adres.map((x) => x[0]), [3302, 3321]) && !p.sira.includes(3302) && !p.sira.includes(3321), p);
      // Adresi hatali siparisin tasarimi (yeniden) inince neden dizilmeyecegi etkinlikte yazar
      fs.rmSync(path.join(dp, '50x70', '3321-50x70-Naturel.png'), { force: true }); await yeniLog();
      const inen = JSON.parse(await js(`window.api.redownloadOne(3321).then((r) => JSON.stringify({ indi: (r.files || []).length, hata: r.error || null }))`)); await sleep(1500);
      lg = await yeniLog(); p = await plan();
      console.log('  yeniden indi      ', JSON.stringify(inen), JSON.stringify(lg));
      beklenen('7 inen tasarim icin bilgi satiri', inen.indi === 1 && !inen.hata && ayni(lg, ['warn #3321: Adres hatası: ilçe bulunamadı. Tasarımı adres düzelene kadar dizilmez.']), { inen, lg });
      beklenen('7 yeniden inen tasarim dizildi', ayni(p.adres.map((x) => x[0]), [3302, 3321]) && !p.sira.includes(3321), p);
      const son = JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8')).addrErr || {};
      console.log('8 durum dosyasi     ', JSON.stringify(Object.entries(son).map(([n, v]) => [n, v.s, v.e.slice(0, 18)])));
      beklenen('8 durum dosyasinda kayitlar', ayni(Object.keys(son), ['3290', '3302', '3306', '3310', '3312', '3321']) && son[3312].s === 'cod' && son[3310].s === 'geliver', Object.keys(son));

      // 9) Otomatik baski secimi ("Deneme baskisi" ayni secimi yapar; basmadan vazgecilir): adresi hatali siparis ve adresi
      //    henuz hic denetlenmemis (kaynagi siparis geldikten sonra okunmamis) siparis basilmaz
      gelHata(3301, true); gelHata(3309, true);   // kucuk yaziciya gidecek eski siparislerden ikisinin adresi hatali
      ORDERS.push(order(3330, { ...COD, name: 'Yeni Gelen', il: 'Bursa', ilce: 'Nilüfer', total: 449, ago: 1, items: [li(3330, P, '30x42 / Siyah')] })); byNo.set(3330, ORDERS[ORDERS.length - 1]);
      // Bu bilgisayar artik indirme de yapiyor (indirme kaydi bos). Eldeki tasarimlar yeniden inmez; yalnizca dosyasi olmayanlar
      // iner: yeni gelen #3330, odemesi bekleyen #3310, Shopify'da duzenlenmis #3308 ve dosyasi burada silinen, adresi hatali #3312
      fs.rmSync(path.join(dp, '30x42', '_Dizildi', '3312-30x42-Siyah-2Adet.png'));
      // (butun gun klasorlerine bakilir: siparis kendi geldigi gunun klasorune iner; gece yarisindan sonraki ilk saatlerde
      //  10 saat onceki siparisler dunun klasorundedir)
      const tasarimlar = () => fs.readdirSync(path.join(ROOT, 'BASKI')).filter((g) => /SIPARISLER$/.test(g)).flatMap((g) => ['30x42', '50x70'].flatMap((e) => [path.join(ROOT, 'BASKI', g, e), path.join(ROOT, 'BASKI', g, e, '_Dizildi')]))
        .flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /\.png$/.test(f)) : []));
      const onceki = tasarimlar();
      await js(`window.api.saveConfig({ roles: { download: true }, renderWaitMin: 0 }).then((r) => { CFG = r.config; })`); await sleep(400);
      const oto = async () => {
        let bitti = null; const pr = js(`window.api.autoPrintTest({ printer: 'a', device: 'Canon 2600S' }).then((r) => JSON.stringify(r))`).then((x) => { bitti = x; return x; });
        let q = null; for (let i = 0; i < 480 && !q && !bitti; i++) { q = await ask(); if (!q) await sleep(250); }
        if (q) await click('#askBtns [data-ask="0"]');
        return { soru: q, sonuc: JSON.parse(await pr) };
      };
      const nolar = (q) => [...new Set(((q && q.d) || '').match(/#\d+/g) || [])].sort();
      await yeniLog();
      let o1 = await oto(); lg = await yeniLog();
      console.log('9 otomatik baski    ', JSON.stringify({ t: o1.soru && o1.soru.t, nolar: nolar(o1.soru), sonuc: o1.sonuc }), JSON.stringify(lg.filter((l) => /Otomatik baskı|#33(01|09|30)/.test(l))));
      beklenen('9 adresi hatali / denetlenmemis siparis otomatik baskiya girdi', o1.soru && o1.soru.t === 'Deneme baskısı' && ayni(nolar(o1.soru), ['#3320']) && ayni(o1.sonuc, { canceled: true }), o1);
      // eldeki (sirada bekleyen ya da dizilmis) tasarimlar yeniden inmedi: ikinci kopya ("-Kopya2") yok; dizilmis #3303 yeniden siraya girmedi
      { const simdi = tasarimlar();
        console.log('  inen              ', JSON.stringify(simdi.filter((f) => !onceki.includes(f))));
        beklenen('9 eldeki tasarim yeniden indi', !simdi.some((f) => /Kopya/.test(f)) && ayni(simdi.filter((f) => !onceki.includes(f)).sort(), ['3308-50x70-Siyah.png', '3310-50x70-Siyah.png', '3312-30x42-Siyah-2Adet.png', '3330-30x42-Siyah.png']), simdi.filter((f) => !onceki.includes(f))); }
      beklenen('9 kaynaklar okunurken uyari yazildi', !lg.some((l) => /Otomatik baskı: .*okunamadı/.test(l)), lg);
      // inen dosyalar: yalnizca adresi hatali siparis icin "adres duzelene kadar dizilmez" yazilir (sorunlu / odemesi bekleyen icin degil)
      console.log('  inen dosyalar     ', JSON.stringify(lg.filter((l) => /Tasarımı adres düzelene/.test(l))));
      beklenen('9 inen dosya bilgisi', lg.some((l) => l === 'warn #3312: Adres hatası: ilçe bulunamadı. Tasarımı adres düzelene kadar dizilmez.') && !lg.some((l) => /#33(05|10|03|20)\b.*adres düzelene/.test(l)), lg);
      // siparis geldikten sonra kaynak basariyla okununca (2 dakikadan eski) denetlenmis sayilir
      byNo.get(3330).createdAt = iso(10);
      o1 = await oto(); console.log('  denetlenince      ', JSON.stringify(nolar(o1.soru)));
      beklenen('9 denetlenmis siparis otomatik baskiya girmedi', ayni(nolar(o1.soru), ['#3320', '#3330']), o1);
      // kapida odeme listesi okunamiyor: baski yine yapilir, ama son basarili okumadan sonra gelen kapida odeme siparisi basilmaz
      // (siparis, kapida odeme listesinin son basarili okunmasindan 100 sn once gelmis: o okuma denetim sayilmaz; Geliver listesi
      // ise simdi okunur ve 2 dakikadan eski siparisi denetlenmis sayardi: kapida odeme siparisi icin Geliver'e bakilmaz)
      const t1 = Date.now(); ADR.codDown = true; byNo.get(3330).createdAt = new Date(t1 - 100e3).toISOString(); await yeniLog();
      await sleep(Math.max(0, t1 + 24000 - Date.now()));
      o1 = await oto(); lg = await yeniLog(); ADR.codDown = false;
      console.log('  liste okunamazken ', JSON.stringify(nolar(o1.soru)), JSON.stringify(lg.filter((l) => /Otomatik baskı/.test(l))));
      beklenen('9 liste okunamazken secim', ayni(nolar(o1.soru), ['#3320']) && ayni(o1.sonuc, { canceled: true }), o1);
      beklenen('9 liste okunamazken uyari', lg.some((l) => l === 'warn Otomatik baskı: Kapıda ödeme listesi okunamadı; adresi henüz denetlenmemiş siparişler basılmayacak.'), lg);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=silinen: silinmis siparislerin gonderileri adres hatalarindan ve kargo listesinden cikar; duranlar kalir
  if (process.env.H_SCEN === 'silinen') {
    try {
      const beklenen = (ad, kosul, ek) => { if (!kosul) console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek)); };
      const buys = () => calls.filter((c) => /POST api\.geliver\.io.*transactions/.test(c)).length;
      const askOpen = () => js(`!document.querySelector('#askBg').classList.contains('hidden')`);
      const kg = async () => JSON.parse(await js(`window.api.kargo(true).then((k) => JSON.stringify({ hata: k.errors.map((e) => e.no + (e.shopText ? '+adres' : e.shopNote ? '+okunamadi' : '')), geliver: k.geliver.map((r) => r.id).sort() }))`));
      const sorulamaz = process.env.H_IDFAIL === '1' || !!process.env.H_OLDEST;   // Shopify'a sorulamiyor / siparisler okunabilen araligin disinda
      const k1 = await kg();
      console.log('1 kargo verisi      ', JSON.stringify(k1));
      const silinen = ['S3280', 'S3281', 'S3282'];
      if (sorulamaz) {
        beklenen('emin olunamadan gonderi listeden cikarildi', silinen.every((id) => k1.geliver.includes(id)), k1.geliver);
        beklenen('emin olunamadan adres hatasi gizlendi', [3296, 3285, 3281, 3280].every((n) => k1.hata.some((h) => h.startsWith(String(n)))), k1.hata);
      } else {
        beklenen('silinmis siparisin gonderisi listede', !silinen.some((id) => k1.geliver.includes(id)), k1.geliver);
        beklenen('adres hatalari', JSON.stringify(k1.hata.map((h) => h.split('+')[0])) === JSON.stringify(['3296', '3285']), k1.hata);
      }
      beklenen('duran / baska kaynakli / iptal gonderi listeden cikmis', ['S3296', 'SP3285', 'S3304', 'S3307'].every((id) => k1.geliver.includes(id)), k1.geliver);
      beklenen('iptal siparisin adres hatasi gosteriliyor', !k1.hata.some((h) => h.startsWith('3304')), k1.hata);
      beklenen('duran siparisin Shopify adresi okunamadi', k1.hata.some((h) => h === '3296+adres'), k1.hata);
      await js(`setView('adres')`); await sleep(1800);
      const satir = await js(`JSON.stringify([...document.querySelectorAll('#adresRows tr')].map((r) => (r.querySelector('.no span') ? r.querySelector('.no span').textContent : r.textContent.trim().slice(0, 60))))`);
      console.log('2 adres hatalari    ', satir, '| sayac:', await js(`JSON.stringify([...document.querySelectorAll('[data-count="errors"]')].map((e) => (e.classList.contains('hidden') ? '-' : e.textContent)))`)); await shot('sl1-adres-hatalari');
      beklenen('adres hatalari sayfasi', satir === JSON.stringify(sorulamaz ? ['#3296', '#3285', '#3281', '#3280'] : ['#3296', '#3285']), satir);
      await js(`setView('kargo')`); await sleep(1800);
      const sira = () => js(`JSON.stringify([...document.querySelectorAll('#kargoRows tr')].filter((r) => !r.classList.contains('k-div')).map((r) => (r.querySelector('.no span') || {}).textContent))`);
      const acik = JSON.parse(await sira());
      console.log('3 gonderilmedi      ', JSON.stringify(acik), '|', await js(`document.querySelector('#kargoState .active').textContent`)); await shot('sl2-kargo-gonderilmedi');
      beklenen('silinmis siparis "Gonderilmedi" listesinde', sorulamaz || !acik.some((n) => /3280|3281|3282/.test(n)), acik);
      beklenen('iptal siparis "Gonderilmedi" listesinde', !acik.includes('#3304'), acik);
      await js(`document.querySelector('#kargoState [data-ks="all"]').click()`); await sleep(600);
      const tum = JSON.parse(await sira());
      console.log('  tumu              ', JSON.stringify(tum)); await shot('sl3-kargo-tumu');
      beklenen('"Tumu" listesi', (sorulamaz || !tum.some((n) => /3280|3281|3282/.test(n))) && tum.includes('#3304') && tum.includes('#3285') && tum.includes('#3296'), tum);
      // Silinmis siparise kargo alinmaz (eski odeme bilgisi "odendi" olsa bile)
      const b1 = JSON.parse(await js(`window.api.geliverBuy('S3282').then((r) => JSON.stringify(r))`));
      console.log('4 silinene kargo al ', JSON.stringify(b1), '| alim cagrisi:', buys(), '| onay acik:', await askOpen());
      beklenen('silinmis siparise kargo alinabiliyor', !!b1.error && /silinmiş/.test(b1.error) && buys() === 0 && !(await askOpen()), b1);
      js(`window.api.geliverBuyBulk(['S3282', 'S3307']).then((r) => { window.__toplu = r; })`);
      let ac = false; for (let i = 0; i < 80 && !ac; i++) { await sleep(500); ac = await askOpen(); }
      const det = ac ? await js(`document.querySelector('#askDetail').textContent.replace(/\\n/g, ' / ')`) : '';
      console.log('5 toplu alim onayi  ', ac, '|', det);
      beklenen('toplu alimda silinmis siparis ayiklanmadi', ac && /Alınmayacak \(1\)/.test(det) && /#3282[^/]*silinmiş/.test(det) && !/#3282[^/]*94,50/.test(det), det);
      if (ac) await js(`document.querySelector('#askBtns [data-ask="0"]').click()`); await sleep(700);
      beklenen('vazgecilen toplu alimda kargo alindi', buys() === 0, buys());
      const gunluk = await js(`JSON.stringify([...document.querySelectorAll('#logList .log span')].map((x) => x.textContent).filter((t) => /silinmiş/.test(t)))`);
      console.log('6 etkinlik          ', gunluk);
      beklenen('etkinlik kaydi', JSON.parse(gunluk).length === (sorulamaz ? 0 : 3), gunluk);
      // Yenile'ye bir kez daha basilinca ayni sonuc, yeni bildirim yok
      const k2 = await kg();
      beklenen('ikinci okumada sonuc degisti', JSON.stringify(k2) === JSON.stringify(k1), k2);
      beklenen('ayni siparis ikinci kez bildirildi', JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#logList .log span')].map((x) => x.textContent).filter((t) => /silinmiş/.test(t)))`)).length === (sorulamaz ? 0 : 3));
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  // H_SCEN=toplu: Kargo fislerindeki toplu HepsiJet alimi (H_NOBAL=1: bakiye okunamiyor)
  if (process.env.H_SCEN === 'toplu') {
    try {
      const st = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const buys = () => calls.filter((c) => /POST api\.geliver\.io.*transactions/.test(c)).length;
      const askOpen = () => js(`!document.querySelector('#askBg').classList.contains('hidden')`);
      await js(`setView('kargo')`); await sleep(1500);
      js(`window.api.geliverBuyBulk(['S3307', 'S3301']).then((r) => { window.__toplu = r; })`);
      let acik = false; for (let i = 0; i < 80 && !acik; i++) { await sleep(500); acik = await askOpen(); }
      console.log('1 onay              ', acik, '|', await js(`document.querySelector('#askDetail').textContent.replace(/\\n/g, ' / ')`));
      await js(`document.querySelector('#askBtns [data-ask="1"]').click()`); await sleep(2500);
      const r = JSON.parse(await js(`JSON.stringify(window.__toplu || null)`));
      console.log('2 sonuc             ', JSON.stringify(r), '| alim cagrisi:', buys(), '| gunluk:', JSON.stringify((st().purchases || []).map((x) => x.no + ':' + x.total)));
      if (!(r && r.ok && r.bought.length === 1 && !r.failed.length && buys() === 1)) console.log('HATA toplu alim sonucu', JSON.stringify(r));
      if (!(st().purchases || []).some((x) => Number(x.no) === 3307)) console.log('HATA toplu alim gunlukte yok');
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'satinal') {
    try {
      const Kod = require('../../src/main/kod');
      const st = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const buys = () => calls.filter((c) => /POST api\.geliver\.io.*transactions/.test(c)).length;
      const askOpen = () => js(`!document.querySelector('#askBg').classList.contains('hidden')`);
      const beklenen = (ad, kosul, ek) => { if (!kosul) console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek)); };
      await js(`setView('pack')`); await sleep(1500);
      await submit(Kod.pieceCode(3307, 0, 1, '50x70', 'Siyah'), 2200);
      const once = JSON.parse(await state());
      console.log('1 kart              ', JSON.stringify(once), '|', await js(`(document.querySelector('.pk-go span') || {}).textContent`));
      win.focus(); win.webContents.focus();
      js(`pkGo()`);
      // bakiye okunamiyorsa program once Geliver sayfasini dener (en cok ~25 sn), sonra onay sorar
      let acik = false; for (let i = 0; i < 80 && !acik; i++) { await sleep(500); acik = await askOpen(); }
      console.log('2 onay              ', acik, '|', await js(`document.querySelector('#askDetail').textContent.replace(/\\n/g, ' / ')`));
      beklenen('onay penceresi acilmadi', acik);
      await js(`document.querySelector('#askBtns [data-ask="1"]').click()`);
      let son = null; for (let i = 0; i < 40; i++) { await sleep(500); son = JSON.parse(await state()); if (son && (son.done || /shake/.test(son.st))) break; }
      await sleep(600); son = JSON.parse(await state());
      console.log('3 satin alma sonrasi', JSON.stringify(son), '| uyari:', await js(`JSON.stringify(PK && PK.alert)`), '| alim cagrisi:', buys(), '| yazdirilan fis:', PRINTED.length);
      await shot('s1-satin-alindi');
      beklenen('kargo alindi ama paket tamamlanmadi', son && son.done, son);
      beklenen('alim cagrisi sayisi', buys() === 1, buys());
      beklenen('fis yazdirilmadi', PRINTED.length === 1, PRINTED.length);
      const d = st();
      console.log('  kayit             ', JSON.stringify({ paketlendi: !!(d.packed || {})['3307'], alim: (d.purchases || []).map((x) => x.no + ':' + x.total) }));
      beklenen('paketlendi isareti yok', !!(d.packed || {})['3307']);
      beklenen('alim gunlukte yok', (d.purchases || []).some((x) => Number(x.no) === 3307 && x.total > 0), d.purchases);
      // Kargosu zaten alinmis gonderi: ikinci kez alinmaz, hata da vermez (fis yazdirmaya gecilir)
      const r2 = JSON.parse(await js(`window.api.geliverBuy('S3307').then((r) => JSON.stringify(r))`));
      console.log('4 yeniden al        ', JSON.stringify(r2), '| alim cagrisi:', buys(), '| onay acik:', await askOpen());
      beklenen('zaten alinmis gonderi yeniden alinmaya calisildi', r2.ok && r2.already && buys() === 1, r2);
      // Ekrani eski kalmis kart (kargo alinmis ama kart "Kargoyu al" diyor): Enter fisi yazdirip paketler, yeniden almaz
      await js(`pkClose()`); await sleep(300);
      await js(`window.api.packUndo(3307)`); await sleep(500);
      await submit('3307', 2200);
      await js(`PK.info.action = { kind: 'buy', label: 'Kargoyu al, fişi yazdır ve paketle' }; PK.info.cargo.kind = 'offer'; renderPk()`);
      js(`pkGo()`); for (let i = 0; i < 24; i++) { await sleep(500); son = JSON.parse(await state()); if (son && (son.done || /shake/.test(son.st))) break; }
      await sleep(500); son = JSON.parse(await state());
      console.log('5 eski kart + Enter ', JSON.stringify(son), '| uyari:', await js(`JSON.stringify(PK && PK.alert)`), '| alim cagrisi:', buys(), '| onay acik:', await askOpen());
      beklenen('eski kartta Enter paketi tamamlamadi', son && son.done && buys() === 1 && !(await askOpen()), son);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'cok') {
    try {
      await js(`setView('sheets')`); await sleep(3500);
      console.log('1 basilacaklar      ', await js(`JSON.stringify({ kart: document.querySelectorAll('#sheets .paper').length, rozet: document.querySelector('#sheetsCount').textContent, dugme: document.querySelector('#btnPrintAll').textContent.trim(),
        ilk: SHEETS.filter((s) => !s.printedAt).map((s) => s.name).sort()[0], son: SHEETS.filter((s) => !s.printedAt).map((s) => s.name).sort().pop(), basilmamis: SHEETS.filter((s) => !s.printedAt).length, basilmis: SHEETS.filter((s) => s.printedAt).length,
        sira: [...document.querySelectorAll('#sheets .sheet-day, #sheets .sheet-head b, #sheets [data-print]')].length })`));
      console.log('  hepsini bas sirasi', await js(`JSON.stringify((() => { const l = SHEETS.filter((s) => !s.printedAt).map((s) => s.name).reverse(); return [l[0], l[1], l[l.length - 1], l.length]; })())`));
      await shot('c1-basilacaklar');
      await js(`document.querySelector('.main').scrollTop = 99999`); await sleep(500); await shot('c2-liste-sonu');
      // Yazici secimi "Baski al" ekranindan: diger yazici icin hazirlanmis, basilmamis sayfalar varsa tasinsin mi diye sorulur
      await js(`document.querySelector('.main').scrollTop = 0; document.querySelector('#pModeSeg2 [data-pmode="b"]').click()`);
      let soru = '';
      for (let i = 0; i < 40 && !soru; i++) { soru = await js(`document.querySelector('#askBg').classList.contains('hidden') ? '' : document.querySelector('#askTitle').textContent + ' | ' + document.querySelector('#askMsg').textContent + ' | ' + [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent).join(' / ')`); if (!soru) await sleep(200); }
      console.log('3 yazici secimi     ', soru.slice(0, 220));
      if (!/Hazırlanmış sayfalar da taşınsın mı/.test(soru) || !/Canon 4600S için yeniden diz/.test(soru) || !/\d+ basılmamış sayfa/.test(soru)) console.log('HATA yazici secimi sorusu cikmadi', soru);
      await shot('c3-yazici-sorusu');
      await js(`document.querySelector('#askBtns [data-ask="0"]').click()`); await sleep(1500);   // oldugu gibi kalsin
      const mod = await js(`window.api.plan(true).then((p) => p.mode)`), kalan = await js(`SHEETS.filter((s) => !s.printedAt).length`);
      console.log('  secim / kalan sayfa', mod, kalan);
      if (mod !== 'b') console.log('HATA yazici secimi kaydedilmedi', mod);
      // hazir sayfalar listelenirken dizilmeyi bekleyen tasarim varsa ustteki dugme dizme ekranina goturur
      const git = await js(`document.querySelector('#pModeGo').classList.contains('hidden') ? '' : document.querySelector('#pModeGo').textContent`);
      if (!/^\d+ sayfa dizilmeyi bekliyor · Tasarımları diz$/.test(git)) console.log('HATA dizilmeyi bekleyen sayfa dugmesi yok', git);
      await js(`document.querySelector('#pModeGo').click()`); await sleep(900);
      if ((await js(`VIEW`)) !== 'plan') console.log('HATA dugme dizme ekranina goturmedi', await js(`VIEW`));
      await js(`setView('sheets')`); await sleep(600);
      await js(`window.api.printerMode('both')`); await sleep(800);
      await js(`setView('home')`); await sleep(1500);
      console.log('2 bugun             ', await js(`(document.querySelector('#view-home') || {}).innerText.split('\\n').filter((x) => /sayfa/i.test(x)).slice(0, 4).join(' | ')`));
      // "Baski al" sayfasini sifirla: basilmamis 69 sayfanin hepsi tek seferde bozulur (klasorler bir kez okunur), basilmis sayfalar durur
      await js(`setView('sheets')`); await sleep(1500);
      const basilan0 = await js(`SHEETS.filter((s) => s.printedAt).length`);
      await js(`document.querySelector('#btnSheetsReset').click()`);
      let onay = '';
      for (let i = 0; i < 40 && !onay; i++) { onay = await js(`document.querySelector('#askBg').classList.contains('hidden') ? '' : document.querySelector('#askTitle').textContent + ' | ' + document.querySelector('#askMsg').textContent + ' | ' + [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent).join(' / ')`); if (!onay) await sleep(150); }
      console.log('4 sifirla           ', onay);
      if (onay !== 'Hepsini yeniden diz | Basılmamış 69 sayfa bozulacak; içindeki 69 baskı yeniden dizilmek üzere “Tasarımları diz”e dönecek. | Vazgeç / Hepsini yeniden diz') console.log('HATA toplu sifirlama onayi', onay);
      const t0 = Date.now();
      await js(`document.querySelector('#askBtns [data-ask="1"]').click()`);
      let kaldi = -1;
      for (let i = 0; i < 100 && kaldi !== 0; i++) { await sleep(200); kaldi = await js(`window.api.sheets().then((l) => l.filter((s) => !s.printedAt).length)`); }
      const sure = Date.now() - t0; await sleep(1200);
      const son = JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify({ basilan: l.filter((s) => s.printedAt).length, tost: document.querySelector('#toast').textContent, soru: !document.querySelector('#askBg').classList.contains('hidden'), dugme: document.querySelector('#btnSheetsReset').disabled }))`));
      const gun = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), psdler = fs.readdirSync(path.join(ROOT, 'BASKI', gun, '_Sayfalar')).filter((f) => /\.psd$/.test(f)).length;
      const donen = ['30x42/3301-30x42-Siyah.png', '30x42/3306-30x42-Siyah.png', '50x70/3302-50x70-Naturel.png', '50x70/3311-50x70-Beyaz.png'].filter((f) => fs.existsSync(path.join(ROOT, 'BASKI', gun, f))).length;
      console.log('  sonra             ', kaldi, sure + ' ms', JSON.stringify(son), psdler, donen);
      if (kaldi !== 0 || son.basilan !== basilan0 || son.soru || !son.dugme || psdler !== basilan0 || donen !== 4) console.log('HATA toplu sifirlama', kaldi, JSON.stringify(son), psdler, donen);
      if (son.tost !== '69 sayfa bozuldu, tasarımları yeniden dizilecek. “Tasarımları diz” ekranında “Sayfaları hazırla”ya basın.') console.log('HATA toplu sifirlama bildirimi', son.tost);
      if (sure > 15000) console.log('HATA toplu sifirlama cok uzun surdu', sure);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'tekrar') {
    try {
      const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'yok: ' + ${JSON.stringify(sel)}; b.click(); return 'ok'; })()`);
      const ask = () => js(`document.querySelector('#askBg').classList.contains('hidden') ? null : JSON.stringify({ t: document.querySelector('#askTitle').textContent, m: document.querySelector('#askMsg').textContent, d: document.querySelector('#askDetail').textContent, b: [...document.querySelectorAll('#askBtns button')].map((b) => b.textContent), odak: document.activeElement && document.activeElement.textContent })`);
      const plan = () => js(`window.api.plan(true).then((p) => JSON.stringify({ sira: p.sheets.flatMap((s) => s.items).map((i) => '#' + i.order + (i.tekrar ? ' TEKRAR' : '')).sort(), tekrar: p.tekrar, gonderilmis: p.shipped, paketlenmis: p.packed, labeled: p.labeled.map((x) => x.order) }))`);
      const send = async (text) => { await js(`(() => { document.querySelector('#byNoNos').value = ${JSON.stringify(text)}; document.querySelector('#byNoForm').requestSubmit(); })()`); };
      const result = () => js(`JSON.stringify({ satir: [...document.querySelectorAll('#byNoResult .tag')].map((x) => x.textContent), kutu: document.querySelector('#byNoNos').value, toast: document.querySelector('#toast').textContent, dugme: document.querySelector('#byNoForm button[type=submit]').textContent })`);
      const st = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      const where = (size, name) => (fs.existsSync(path.join(dp, size, name)) ? 'sirada' : '') + (fs.existsSync(path.join(dp, size, '_Dizildi', name)) ? ' dizildi' : '');
      await js(`setView('plan')`); await sleep(1500);
      console.log('1 once              ', await plan(), '|', await js(`document.querySelector('#planSummary').textContent`));
      console.log('  baslik dugmesi    ', await click('#btnByNo'), '| odak:', await js(`document.activeElement && document.activeElement.id`));
      // 1) karisik liste: gonderilmis, paketlenmis, sayfada bekleyen, basilmis, sirada, iptal, olmayan
      await send('3295, 3296 3301,3311; 3320 3304 9999 3295'); await sleep(2500);
      console.log('2 soru              ', await ask());
      await js(`document.querySelector('#byNoForm').scrollIntoView({ block: 'center' })`); await shot('t1-tekrar-sorusu');
      console.log('  tekrar bas        ', await click('#askBtns [data-ask="1"]')); await sleep(4500);
      console.log('  sonuc             ', await result());
      console.log('  dizilecekler      ', await plan(), '|', await js(`document.querySelector('#planSummary').textContent`));
      console.log('  dosyalar          ', JSON.stringify({ 3295: where('30x42', '3295-30x42-Siyah.png'), 3296: where('50x70', '3296-50x70-Siyah.png'), 3301: where('30x42', '3301-30x42-Siyah.png'), 3311: where('50x70', '3311-50x70-Beyaz.png'), 3320: where('30x42', '3320-30x42-Siyah.png'), 3304: where('30x42', '3304-30x42-Siyah.png') }));
      console.log('  durum             ', JSON.stringify({ tekrar: Object.keys(st().tekrar || {}), dizilsin: Object.keys(st().forceLay || {}), gecici: fs.readdirSync(path.join(dp, '30x42')).concat(fs.readdirSync(path.join(dp, '50x70'))).filter((x) => x.startsWith('.')) }));
      await js(`document.querySelector('#byNoForm').scrollIntoView({ block: 'center' })`); await shot('t2-sonuc');
      await js(`document.querySelector('.main').scrollTop = 0`); await sleep(300); await shot('t3-dizilecekler');
      // 2) vazgecilen tekrar baski: hicbir sey degismez
      await send('3291'); await sleep(2200);
      console.log('3 soru (tek)        ', await ask());
      console.log('  vazgec            ', await click('#askBtns [data-ask="0"]')); await sleep(1200);
      console.log('  sonuc             ', await result(), '| 3291:', where('50x70', '3291-50x70-Naturel.png'), '| tekrar:', Object.keys(st().tekrar || {}).join(','));
      // cok urunlu, kapida odeme (fisi yazdirilmis, paketlenmemis) ve havalesi bekleyen siparis
      await send('3303 3312 3310'); await sleep(2200);
      console.log('3b soru             ', await ask());
      console.log('  tekrar bas        ', await click('#askBtns [data-ask="1"]')); await sleep(4000);
      console.log('  sonuc             ', await result());
      console.log('  dizilecekler      ', await plan(), '| bekletilen:', await js(`window.api.plan(true).then((p) => JSON.stringify(p.held.map((h) => h.order + ' ' + h.reason)))`));
      // 3) bos / gecersiz
      await send('abc'); await sleep(500); console.log('4 gecersiz          ', await js(`document.querySelector('#toast').textContent`));
      // 4) dosya listesi ve siparis listesi
      await js(`setView('orders')`); await sleep(2200);
      console.log('5 siparis listesi   ', await js(`JSON.stringify([...document.querySelectorAll('#ordRows tr')].filter((r) => /3295|3296|3301|3311/.test((r.querySelector('.no span') || {}).textContent || '')).map((r) => (r.querySelector('.no span') || {}).textContent + ': ' + [...r.querySelectorAll('.chip')].map((c) => c.textContent).join('/')))`));
      await shot('t4-siparisler');
      await click('#ordMode [data-m="files"]'); await sleep(1500);
      console.log('  dosyalar          ', await js(`JSON.stringify([...document.querySelectorAll('.order.pending')].map((r) => r.querySelector('.order-file').textContent.trim() + ': ' + [...r.querySelectorAll('.chip')].map((c) => c.textContent).join('/') + ' · ' + r.querySelector('.order-right .muted').textContent))`));
      await shot('t5-dosyalar');
      // 5) baski sonrasi paketleme: once basilmamisken, sonra basilinca
      await js(`setView('pack')`); await sleep(1500);
      const rows = (tab) => js(`(async () => { document.querySelector('#pkTab [data-t="${tab}"]').click(); await new Promise((r) => setTimeout(r, 500)); return JSON.stringify([...document.querySelectorAll('#pkRows tr')].map((r) => (r.querySelector('.no span') ? r.querySelector('.no span').textContent + (r.querySelector('.chip.tekrar') ? ' TEKRAR' : '') + (/Kargoya verildi/.test(r.textContent) ? ' KARGODA' : '') : r.textContent.trim().slice(0, 40)))); })()`);
      console.log('6 bekleyen (once)   ', await rows('waiting'));
      console.log('  elle basildi      ', await js(`window.api.handPrinted('3295, 3296, 3311').then((r) => JSON.stringify(r))`)); await sleep(1500);
      await js(`loadPackList(true)`); await sleep(1800);
      console.log('  bekleyen (sonra)  ', await rows('waiting')); await shot('t6-paketlenecek');
      const card = () => js(`JSON.stringify(PK && PK.info ? { no: PK.info.no, st: document.querySelector('#pkCard').className, baslik: (document.querySelector('.pk-bt b') || {}).textContent, alt: (document.querySelector('.pk-bt span') || document.querySelector('.pk-bt small') || {}).textContent, uyari: PK.info.verdict.warns.map((w) => w.code), dur: PK.info.verdict.stops.map((x) => x.code), dugme: (document.querySelector('.pk-go span') || {}).textContent, alt2: (document.querySelector('.pk-actsub') || {}).textContent, tekrar: !!PK.info.tekrar, yeniden: PK.info.verdict.resend } : PK)`);
      const before = PRINTED.length;
      await submit('3295', 2200); console.log('7 #3295 karti       ', await card()); await shot('t7-tekrar-gonderilmis');
      await js(`pkGo()`); await sleep(2200);
      console.log('  paketlendi        ', await state(), '| yazdirilan fis:', PRINTED.length - before, '| tekrar acik:', JSON.stringify(Object.keys(st().tekrar || {})), '| paket ani yeni:', Date.now() - st().packed['3295'] < 60000);
      await submit('3295', 2000); console.log('  yeniden okutunca  ', await card());
      await js(`pkClose()`); await sleep(300);
      await submit('3296', 2200); console.log('8 #3296 karti       ', await card()); await shot('t8-tekrar-paketlenmis');
      await js(`pkGo()`); await sleep(2200);
      console.log('  paketlendi        ', await state(), '| yazdirilan fis:', PRINTED.length - before);
      await js(`pkClose()`); await sleep(300); await js(`loadPackList(true)`); await sleep(1800);
      console.log('9 bekleyen          ', await rows('waiting'));
      console.log('  rafta             ', await rows('shelf'));
      console.log('  bugun             ', await rows('today')); await shot('t9-bugun');
      await js(`setView('plan')`); await sleep(1500);
      console.log('10 son              ', await plan(), '|', await js(`document.querySelector('#planSummary').textContent`));
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'sagtik') {
    // Sag tik menusu: kes / kopyala / yapistir / tumunu sec. Tiklamalar gercek fare olaylariyla yapilir (odak ve secim korunuyor mu).
    try {
      const { clipboard } = require('electron');
      const beklenen = (ad, kosul, ek) => { if (!kosul) console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek)); };
      const fare = async (x, y, button) => { win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 }); await sleep(300); };
      const orta = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [Math.round(r.left + Math.min(r.width / 2, 60)), Math.round(r.top + r.height / 2)]; })()`);
      const sag = async (sel) => { const p = await orta(sel); if (!p) return 'yok: ' + sel; await sleep(150); await fare(p[0], p[1], 'right'); return 'ok'; };
      const menu = () => js(`document.querySelector('#ctx').classList.contains('hidden') ? 'kapali' : [...document.querySelectorAll('#ctx .ctx-item')].map((b) => b.querySelector('span').textContent + (b.disabled ? '-' : '+')).join(' | ')`);
      const sec = async (label) => {
        const p = await js(`(() => { const b = [...document.querySelectorAll('#ctx .ctx-item')].find((x) => x.querySelector('span').textContent.startsWith(${JSON.stringify(label)})); if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.left + 24), Math.round(r.top + r.height / 2)]; })()`);
        if (!p) return 'yok: ' + label; await fare(p[0], p[1], 'left'); return 'ok';
      };
      const deger = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).value`);
      await js(`setView('orders')`); await sleep(2200);

      // 1) bos arama kutusu: yalnizca Yapistir acik; panodaki yazi kutuya girer
      clipboard.writeText('3302');
      console.log('1 bos kutu          ', await sag('#ordSearch'), '|', await menu()); await shot('s1-bos-kutu');
      beklenen('bos kutuda yalnizca Yapistir acik olmali', (await menu()) === 'Kes- | Kopyala- | Yapıştır+ | Tümünü seç-', await menu());
      console.log('  yapistir          ', await sec('Yapıştır'), '| kutu:', await deger('#ordSearch'), '| menu:', await menu());
      beklenen('yapistir kutuya yazmali', (await deger('#ordSearch')) === '3302', await deger('#ordSearch'));
      beklenen('yapistirinca liste suzulmeli (input olayi)', (await js(`document.querySelectorAll('#ordRows tr').length`)) === 1, await js(`document.querySelectorAll('#ordRows tr').length`));
      beklenen('komuttan sonra menu kapanmali', (await menu()) === 'kapali');

      // 2) tumunu sec -> kes: kutu bosalir, yazi panoya gecer
      console.log('2 dolu kutu         ', await sag('#ordSearch'), '|', await menu());
      beklenen('secim yokken Kes / Kopyala kapali, Tumunu sec acik', (await menu()) === 'Kes- | Kopyala- | Yapıştır+ | Tümünü seç+', await menu());
      console.log('  tumunu sec        ', await sec('Tümünü seç'), '| secim:', await js(`(() => { const e = document.querySelector('#ordSearch'); return e.selectionStart + '-' + e.selectionEnd + ' odak:' + (document.activeElement === e); })()`));
      beklenen('tumunu sec butun yaziyi secmeli, odak kutuda kalmali', (await js(`(() => { const e = document.querySelector('#ordSearch'); return e.selectionStart === 0 && e.selectionEnd === 4 && document.activeElement === e; })()`)) === true);
      clipboard.writeText('baska');
      console.log('  secili kutu       ', await sag('#ordSearch'), '|', await menu()); await shot('s2-secili-kutu');
      beklenen('secim varken dort komut da acik', (await menu()) === 'Kes+ | Kopyala+ | Yapıştır+ | Tümünü seç+', await menu());
      console.log('  kes               ', await sec('Kes'), '| kutu:', JSON.stringify(await deger('#ordSearch')), '| pano:', clipboard.readText());
      beklenen('kes kutuyu bosaltmali', (await deger('#ordSearch')) === '', await deger('#ordSearch'));
      beklenen('kes yaziyi panoya almali', clipboard.readText() === '3302', clipboard.readText());

      // 3) pano bos: Yapistir soluk
      clipboard.clear(); await sleep(150);
      console.log('3 pano bos          ', await sag('#ordSearch'), '|', await menu());
      beklenen('pano bosken Yapistir kapali', (await menu()) === 'Kes- | Kopyala- | Yapıştır- | Tümünü seç-', await menu());
      // Esc yalnizca menuyu kapatir
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await sleep(250);
      beklenen('Esc menuyu kapatmali', (await menu()) === 'kapali', await menu());

      // 4) yazi (secim yok): imlecin altindaki yazi kopyalanir
      const hucre = await js(`(() => { const c = [...document.querySelectorAll('#ordRows td')].find((x) => x.childNodes.length === 1 && x.firstChild.nodeType === 3 && x.textContent.trim().length > 2); if (!c) return ''; c.id = 'hcr'; return c.textContent.trim(); })()`);
      console.log('4 yazi              ', JSON.stringify(hucre), await sag('#hcr'), '|', await menu()); await shot('s3-yazi');
      beklenen('yazida tek komut: Kopyala: ...', /^Kopyala: “.+”\+$/.test(await menu()), await menu());
      console.log('  kopyala           ', await sec('Kopyala'), '| pano:', JSON.stringify(clipboard.readText()), '| toast:', await js(`document.querySelector('#toast').textContent`));
      beklenen('imlecin altindaki yazi panoya gecmeli', hucre && clipboard.readText() === hucre, clipboard.readText());

      // 5) secili yazi: Kopyala secimi alir
      clipboard.clear();
      await js(`(() => { const c = document.querySelector('#hcr'); const r = document.createRange(); r.selectNodeContents(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
      console.log('5 secili yazi       ', await sag('#hcr'), '|', await menu());
      beklenen('secili yazida Kopyala', (await menu()) === 'Kopyala+', await menu());
      console.log('  kopyala           ', await sec('Kopyala'), '| pano:', JSON.stringify(clipboard.readText()));
      beklenen('secim panoya gecmeli', clipboard.readText().trim() === hucre, clipboard.readText());
      await js(`getSelection().removeAllRanges()`);

      // 6) dugme ve baslik: menu yok
      console.log('6 dugme             ', await sag('.side button, nav.side a, nav.side [data-view]'), '|', await menu());
      beklenen('dugmede menu acilmamali', (await menu()) === 'kapali', await menu());

      // 7) Tercihler: gizli kutuda (anahtar) kes / kopyala yok, yapistir var; Esc cekmeceyi kapatmaz
      clipboard.writeText('gizli-deneme');
      await js(`openDrawer(true)`); await sleep(700);
      const gizli = await js(`(() => { const e = document.querySelector('#drawer input[type=password]'); if (!e) return ''; e.id = e.id || 'gzl'; e.value = 'abc'; e.select(); return '#' + e.id; })()`);
      console.log('7 gizli kutu        ', gizli || 'YOK', gizli ? await sag(gizli) : '', '|', await menu()); await shot('s4-gizli-kutu');
      beklenen('gizli kutu bulunmali', !!gizli);
      beklenen('gizli kutuda Kes / Kopyala kapali, Yapistir acik', (await menu()) === 'Kes- | Kopyala- | Yapıştır+ | Tümünü seç+', await menu());
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await sleep(300);
      console.log('  Esc               ', await menu(), '| cekmece acik:', await js(`document.querySelector('#drawer').classList.contains('open')`));
      beklenen('Esc yalnizca menuyu kapatmali, cekmece acik kalmali', (await menu()) === 'kapali' && (await js(`document.querySelector('#drawer').classList.contains('open')`)) === true);
      // sayi kutusu: yapistir calisir
      clipboard.writeText('42');
      const sayi = await js(`(() => { const e = document.querySelector('#drawer input[type=number]'); if (!e) return ''; e.id = e.id || 'sy'; e.dataset.eski = e.value; e.value = ''; return '#' + e.id; })()`);
      console.log('  sayi kutusu       ', sayi || 'YOK', sayi ? await sag(sayi) : '', '|', await menu(), '|', await sec('Yapıştır'), '| deger:', sayi ? await deger(sayi) : '');
      beklenen('sayi kutusuna yapistirilmali', sayi && (await deger(sayi)) === '42', sayi ? await deger(sayi) : 'kutu yok');
      if (sayi) await js(`(() => { const e = document.querySelector(${JSON.stringify(sayi)}); e.value = e.dataset.eski; })()`);
      // baska yere tiklayinca kapanir
      if (gizli) { await sag(gizli); await fare(700, 20, 'left'); }
      beklenen('baska yere tiklayinca menu kapanmali', (await menu()) === 'kapali', await menu());
      await js(`openDrawer(false)`); await sleep(300);
      // 8) not penceresi (Esc ile kapanan pencere): menu acikken Esc yalnizca menuyu kapatir, ikinci Esc pencereyi
      clipboard.writeText('Nice yıllara');
      await js(`openNote(3302)`); await sleep(1300);
      console.log('8 not penceresi     ', await sag('#noteText'), '|', await menu()); await shot('s5-not-penceresi');
      beklenen('not kutusunda menu acilmali', /Yapıştır\+/.test(await menu()), await menu());
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await sleep(300);
      console.log('  Esc               ', await menu(), '| pencere acik:', await js(`!document.querySelector('#noteBg').classList.contains('hidden')`));
      beklenen('ilk Esc yalnizca menuyu kapatmali', (await menu()) === 'kapali' && (await js(`!document.querySelector('#noteBg').classList.contains('hidden')`)) === true);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await sleep(300);
      beklenen('ikinci Esc pencereyi kapatmali', (await js(`document.querySelector('#noteBg').classList.contains('hidden')`)) === true);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'a4') {
    // A4 etiket kagidi (6'li, 99,1 x 93,1 mm): termal yazici yokken kargo fisi hemen yazdirilmaz; bekleyen sayfanin siradaki
    // gozune eklenir (1, 2, ... 6). 6. fisle sayfa kendiliginden yazdirilir; yarim sayfa "Sayfayı şimdi yazdır" ile cikar.
    // Yazdirilan belgedeki goz yerleri olculur.
    try {
      const beklenen = (ad, kosul, ek) => {
        if (kosul) return;
        console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek));
        if (process.env.H_FAILFAST === '1') { console.log('konsol hatalari: (ilk hatada cikildi)'); app.exit(0); }   // degisiklik denemeleri: ilk beklenmeyen sonucta biter
      };
      const bekle = async (fn, ms = 30000, step = 400) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(step); } };
      const cfg = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'config.json'), 'utf8')).kargo;
      const st = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const isaret = (k) => !!(st().labelsPrinted || {})[k];
      // bekleyen sayfanin dosyadaki hali: kac fis var, adlari, anahtarlari, son yazdirilan sayfada kac fis var
      const sayfa = () => { try { const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'a4-sayfa.json'), 'utf8')); return { n: j.items.length, ad: j.items.map((i) => i.title), anahtar: j.items.map((i) => i.keys.join('+')), son: j.last.length }; } catch { return { n: 0, ad: [], anahtar: [], son: 0 }; } };
      const metin = (sel) => js(`((document.querySelector(${JSON.stringify(sel)}) || {}).textContent || '').replace(/\\s+/g, ' ').trim()`);
      const cip = () => js(`(() => { const b = document.querySelector('#btnA4'); return (b.classList.contains('hidden') ? 'gizli' : b.textContent.trim()) + (b.classList.contains('full') ? ' [dolu]' : b.classList.contains('has') ? ' [var]' : ''); })()`);
      const lwin = () => bekle(() => BrowserWindow.getAllWindows().find((w) => /labels\.html/.test(w.webContents.getURL()) && w.isVisible()) || null, 15000, 200);
      const ljs = (lw, c) => lw.webContents.executeJavaScript(c, true);
      const hazir = (lw) => bekle(() => ljs(lw, `!!JOB && document.querySelector('#paper').options.length > 0 && !document.querySelector('#list .loading')`).catch(() => false), 20000, 200);
      const durum = async (lw) => JSON.parse(await ljs(lw, `(() => { const b = (s) => { const e = document.querySelector(s); return e.classList.contains('hidden') ? 'gizli' : e.textContent.trim() + (e.disabled ? ' [kapali]' : '') + (e.classList.contains('primary') ? ' [ana]' : ''); };
        return JSON.stringify({ baslik: document.querySelector('#title').textContent, kagit: document.querySelector('#paper').value, secenek: [...document.querySelector('#paper').options].map((o) => o.value), gizli: document.querySelector('#paper').classList.contains('hidden'),
        yazici: document.querySelector('#printer').value, sayfa: document.querySelectorAll('.a4sheet').length,
        goz: [...document.querySelectorAll('.a4sheet')].map((x) => [...x.querySelectorAll('.a4c')].map((c) => c.classList.contains('sirada') ? 's' : c.classList.contains('yeni') ? 'y' : '.').join('')),
        ad: [...document.querySelectorAll('.a4name')].map((c) => c.textContent.replace(/^\\d+/, '')), adGoz: [...document.querySelectorAll('.a4name b')].map((c) => c.textContent).join(','), ust: [...document.querySelectorAll('.a4wrap .t')].map((c) => c.textContent),
        dugme: { yazdir: b('#btnPrint'), simdi: b('#btnFlush'), pencere: b('#btnDialog') }, son: (document.querySelector('.a4foot') || {}).textContent || '',
        kutu: document.querySelectorAll('.lbl').length, ipucu: document.querySelector('#hint').textContent, msg: [...document.querySelectorAll('#msgs .msg:not(.hidden)')].map((m) => m.textContent.slice(0, 260)) }); })()`));
      const sec = (lw, sel, v) => ljs(lw, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('change')); return e.value; })()`);
      // A4 onizlemesi istenen gorunume gelene kadar beklenir (fisler resme cevrilirken gecikir)
      const gorunum = async (lw, goz) => { const ok = await bekle(async () => JSON.stringify((await durum(lw)).goz) === JSON.stringify(goz), 20000, 200); return ok ? null : (await durum(lw)); };
      // dugmeye basar, ileti (tamam / hata) gelene kadar bekler; pencerenin son hali doner
      const bas = async (lw, sel) => {
        await ljs(lw, `(() => { document.querySelectorAll('#msgs .msg.ok, #msgs .msg.perr').forEach((m) => m.remove()); document.querySelector(${JSON.stringify(sel)}).click(); })()`);
        await bekle(() => ljs(lw, `!!document.querySelector('#msgs .msg.ok, #msgs .msg.perr') && !BUSY`), 20000, 150);
        await sleep(250);
        return durum(lw);
      };
      const sonIs = () => PJOBS[PJOBS.length - 1] || { printer: 'yok', pages: [] };
      const isBitti = (n) => bekle(() => PJOBS.length >= n && PJOBS.slice(0, n).every((x) => x.pages !== null), 20000, 150);
      const gozler = (job) => (job.pages || []).map((pg) => pg.map((c) => c.cell).join(','));   // sayfa sayfa hangi gozler dolu
      // Tanex TW-2006 / Avery L7166 yerlesimi: sol 4,65 ust 8,85 mm; sutun araligi 101,6 satir araligi 93,1 mm; goz 99,1 x 93,1; fis kenardan 3 mm iceride
      const yer = (cell, dx = 0, dy = 0) => ({ x: 4.65 + ((cell - 1) % 2) * 101.6 + dx, y: 8.85 + Math.floor((cell - 1) / 2) * 93.1 + dy });
      const yakin = (a, b) => Math.abs(a - b) <= 0.06;
      const dogru = (job, dx = 0, dy = 0, resim = true) => (job.pages || []).length > 0 && job.pages.every((pg) => pg.length > 0 && pg.every((c) => { const e = yer(c.cell, dx, dy);
        return yakin(c.x, e.x) && yakin(c.y, e.y) && yakin(c.w, 99.1) && yakin(c.h, 93.1) && (!resim || (c.img && c.img.ok && yakin(c.img.x, 3) && yakin(c.img.y, 3) && yakin(c.img.w, 93.1) && yakin(c.img.h, 87.1))); }));
      const kapat = async (lw) => { if (lw && !lw.isDestroyed()) lw.destroy(); await sleep(350); };
      // kapida odeme fisleri: DHL kaydi sorusu cikarsa onaylanir (daha once kaydedilenlerde sorulmaz)
      const kapida = async (nos) => {
        js(`window.api.labelsOpen('cod', ${JSON.stringify(nos.map(gid))})`).catch(() => {});
        const once = await bekle(async () => (await js(`!document.querySelector('#askBg').classList.contains('hidden')`)) ? 'soru' : (BrowserWindow.getAllWindows().some((w) => /labels\.html/.test(w.webContents.getURL()) && w.isVisible()) ? 'pencere' : null), 15000, 200);
        let soru = '';
        if (once === 'soru') { soru = await js(`document.querySelector('#askTitle').textContent + ' | ' + document.querySelector('#askMsg').textContent`); await js(`[...document.querySelectorAll('#askBtns button')].find((b) => /Kaydet ve fişleri göster/.test(b.textContent)).click()`); }
        const lw = await lwin(); await hazir(lw);
        return { lw, soru };
      };
      const deneme = async () => { await js(`document.querySelector('#btnKargoTest').click()`); const lw = await lwin(); if (!lw) throw new Error('fis penceresi acilmadi'); await hazir(lw); return lw; };
      await js(`setView('kargo')`); await sleep(2000);
      beklenen('baslangicta A4 gostergesi gizli', (await cip()) === 'gizli', await cip());

      // 1) Deneme fisi: kagit secimi hep gorunur. A4 secilince bekleyen sayfa gorunur; "Sayfaya ekle" fisi YAZDIRMAZ, 1. goze koyar
      let lw = await deneme();
      let d = await durum(lw);
      console.log('1 deneme fisi       ', JSON.stringify({ kagit: d.kagit, secenek: d.secenek, yazici: d.yazici, dugme: d.dugme }));
      beklenen('100x100: tek dugme Yazdır, kagit secimi gorunur', !d.gizli && d.kagit === '100' && JSON.stringify(d.secenek) === '["100","a4x6"]' && d.kutu === 1 && d.sayfa === 0 && d.dugme.yazdir === 'Yazdır [ana]' && d.dugme.simdi === 'gizli' && /100×100 mm kağıda/.test(d.ipucu) && !d.msg.some((m) => /Sayfaya ekle/.test(m)), d);
      await sec(lw, '#paper', 'a4x6');
      beklenen('A4 secilince bekleyen sayfa: fis 1. gozde, yeni', !(await gorunum(lw, ['y.....'])), await durum(lw));
      d = await durum(lw);
      beklenen('A4 dugmeleri ve ipuclari', d.dugme.yazdir === 'Sayfaya ekle [ana]' && d.dugme.simdi === 'Sayfayı şimdi yazdır' && d.dugme.pencere === 'Yazdırma penceresiyle…' && /A4 etiket kâğıdının/.test(d.ipucu) && /ölçek %100/.test(d.ipucu)
        && d.msg.some((m) => /fiş hemen yazdırılmaz: “Sayfaya ekle” fişi bekleyen sayfanın sıradaki gözüne koyar, 6 fiş olunca sayfa kendiliğinden yazdırılır/.test(m)) && d.kutu === 0 && d.ad[0] === 'Deneme fişi' && d.ust[0] === 'A4 etiket sayfası · 1/6', d);
      beklenen('A4 + termal yazici uyarisi', d.msg.some((m) => /Seçili yazıcı termal etiket yazıcısı görünüyor/.test(m)), d.msg);
      await shot('a1-deneme-a4', lw);
      await sec(lw, '#printer', 'EPSON L3250 Series');   // deneme fisinde yazici adi yazar: resim yeniden hazirlanir
      beklenen('yazici degisince onizleme yerinde', !(await gorunum(lw, ['y.....'])), await durum(lw));
      beklenen('A4 yazici secilince termal uyarisi kalkar', !(await durum(lw)).msg.some((m) => /termal etiket yazıcısı görünüyor|A4 yazıcı görünüyor/.test(m)), (await durum(lw)).msg);
      let n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      console.log('  sayfaya eklendi   ', JSON.stringify({ yazdirilan: PJOBS.length - n0, sayfa: sayfa(), goz: d.goz, dugme: d.dugme, msg: d.msg.slice(-1) }), '| ayar:', JSON.stringify([cfg().paper, cfg().printer]), '|', await cip());
      beklenen('Sayfaya ekle yazdirmamali; fis sayfada 1. gozde', PJOBS.length === n0 && sayfa().n === 1 && sayfa().ad[0] === 'Deneme fişi' && d.goz[0] === 's.....', [PJOBS.length - n0, sayfa(), d.goz]);
      beklenen('eklendi iletisi', d.msg.some((m) => /✓ A4 sayfasına eklendi: 1\. göz\. Sayfada 1\/6 fiş var; 6 olunca kendiliğinden yazdırılır\./.test(m)), d.msg);
      beklenen('eklenen fis ikinci kez eklenemez; yarim sayfa yazdirilabilir', d.dugme.yazdir === 'Sayfaya eklendi [kapali] [ana]' && d.dugme.simdi === 'Sayfayı şimdi yazdır [ana]', d.dugme);
      beklenen('kagit ve yazici kaydedilmeli', cfg().paper === 'a4x6' && cfg().printer === 'EPSON L3250 Series' && cfg().a4pos === undefined, cfg());
      beklenen('ust seritte bekleyen sayfa gostergesi', (await cip()) === 'A4 sayfası 1/6 [var]', await cip());
      beklenen('Tercihler kutulari fis penceresindeki secimle guncellenmeli', await js(`document.querySelector('#printerSelect').value === 'EPSON L3250 Series' && document.querySelector('#paperSelect').value === 'a4x6' && !document.querySelector('#a4Box').classList.contains('hidden') && /6 fiş olunca sayfa kendiliğinden yazdırılır/.test(document.querySelector('#paperHelp').textContent)`),
        await js(`JSON.stringify([document.querySelector('#printerSelect').value, document.querySelector('#paperSelect').value, document.querySelector('#a4Box').className])`));
      await shot('a2-eklendi', lw);
      await kapat(lw);

      // 2) Toplu Geliver fisi: kayitli A4 secimiyle acilir; sayfadaki fisin ardina (2-4. gozler) eklenir, yazdirilmaz
      await js(`window.api.labelsOpen('geliver', ['S3309', 'S3311', 'S3313'])`);
      lw = await lwin(); await hazir(lw);
      beklenen('toplu Geliver: sirada 1, yeni 3', !(await gorunum(lw, ['syyy..'])), await durum(lw));
      d = await durum(lw);
      console.log('2 toplu Geliver     ', JSON.stringify({ kagit: d.kagit, secenek: d.secenek, yazici: d.yazici, goz: d.goz, ad: d.ad, dugme: d.dugme }));
      beklenen('toplu Geliver: A4 secili, adlar gozlerle, 100x100 ipuclari gizli', d.kagit === 'a4x6' && d.yazici === 'EPSON L3250 Series' && d.ad.length === 4 && d.ad[0] === 'Deneme fişi' && /3309/.test(d.ad[1]) && /3313/.test(d.ad[3]) && d.adGoz === '1,2,3,4' && d.dugme.yazdir === 'Sayfaya ekle [ana]' && d.ust[0] === 'A4 etiket sayfası · 4/6' && !d.msg.some((m) => /100×100 etikete/.test(m)), d);
      await shot('a3-toplu-geliver', lw);
      n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      console.log('  sayfaya eklendi   ', JSON.stringify({ yazdirilan: PJOBS.length - n0, sayfa: sayfa().n, msg: d.msg.slice(-1) }));
      beklenen('toplu Geliver yazdirilmamali, 2-4. gozlere eklenmeli', PJOBS.length === n0 && sayfa().n === 4 && JSON.stringify(sayfa().anahtar) === '["","geliver:S3309","geliver:S3311","geliver:S3313"]' && d.goz[0] === 'ssss..' && d.msg.some((m) => /✓ A4 sayfasına eklendi: 2–4\. gözler\. Sayfada 4\/6 fiş var/.test(m)), [PJOBS.length - n0, sayfa(), d.goz, d.msg]);
      beklenen('sayfaya eklenen Geliver fisleri isaretlenmeli', ['S3309', 'S3311', 'S3313'].every((id) => isaret('geliver:' + id)), Object.keys(st().labelsPrinted || {}));
      await kapat(lw);

      // 3) Kapida odeme fisleri (hazir HTML): PDF'e, oradan resme cevrilir; 5-6. gozlere girer, SAYFA DOLAR ve yazdirilir
      COD_HATA = ['#3291', 'Adres DHL listesinde bulunamadı'];   // sunucunun "hazirlanamadi" bilgi sayfasi: goz harcamaz, uyari pencerede yazar
      { const r = await kapida([3302, 3312]); lw = r.lw; beklenen('DHL kaydi sorusu', /DHL kaydı \| 2 sipariş DHL'e yeni kargo olarak kaydedilecek/.test(r.soru), r.soru); }
      beklenen('kapida odeme: sirada 4, yeni 2', !(await gorunum(lw, ['ssssyy'])), await durum(lw));
      d = await durum(lw);
      console.log('3 kapida odeme      ', JSON.stringify({ goz: d.goz, ad: d.ad.slice(-2), dugme: d.dugme }));
      beklenen('kapida odeme: gozlerde siparis numaralari, dugme sayfanin dolacagini soyler', JSON.stringify(d.ad.slice(-2)) === '["#3302","#3312"]' && d.adGoz === '1,2,3,4,5,6' && d.dugme.yazdir === 'Ekle ve yazdır [ana]', d);
      beklenen('hazirlanamayan etiket pencerede yazmali', d.msg.some((m) => /1 fiş hazırlanamadı:#3291: Adres DHL listesinde bulunamadı/.test(m)), d.msg);
      COD_HATA = null;
      await shot('a4-sayfa-doluyor', lw);
      n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      await isBitti(n0 + 1);
      let job = sonIs();
      console.log('  sayfa yazdirildi  ', JSON.stringify({ yazici: job.printer, kagit: job.pageSize, goz: gozler(job), ilk: job.pages && job.pages[0] && job.pages[0][0] }), '| sayfa:', JSON.stringify(sayfa()), '|', await cip());
      beklenen('6. fisle sayfa kendiliginden yazdirilmali: alti goz, dogru yerde', PJOBS.length === n0 + 1 && job.printer === 'EPSON L3250 Series' && job.pageSize === 'A4' && job.silent === true && JSON.stringify(gozler(job)) === '["1,2,3,4,5,6"]' && dogru(job), job);
      beklenen('yazdirilan sayfa bosalir, son sayfa saklanir', sayfa().n === 0 && sayfa().son === 6 && d.goz[0] === '......' && /Son yazdırılan: 6 fiş · \d\d:\d\d/.test(d.son), [sayfa(), d.goz, d.son]);
      beklenen('sayfa doldu iletisi', d.msg.some((m) => /^✓ A4 sayfasına eklendi: 5–6\. gözler\. Sayfa doldu ve yazıcıya gönderildi: EPSON L3250 Series \(6 fiş\)\.$/.test(m)), d.msg);
      beklenen('kapida odeme fisleri isaretlenmeli', isaret('cod:3302') && isaret('cod:3312'), Object.keys(st().labelsPrinted || {}));
      beklenen('gosterge bosaldi ama gorunur (kagit A4)', (await cip()) === 'A4 sayfası 0/6', await cip());
      await shot('a5-sayfa-yazdirildi', lw);
      await kapat(lw);

      // 4) Paketleme: kod okutulunca fis yazdirilmaz, bekleyen sayfaya eklenir; ekran kacinci goz oldugunu ve sayfanin 6'da yazdirilacagini soyler
      await js(`setView('pack')`); await sleep(1000);
      n0 = PJOBS.length;
      await submit(Kod.pieceCode(3301, 0, 1, '30x42', 'Siyah'), 400);
      await bekle(async () => (JSON.parse(await state()) || {}).done, 25000, 200);
      console.log('4 paketleme Geliver ', await state(), '| sayfa:', JSON.stringify(sayfa()), '|', await cip());
      beklenen('paketleme: fis yazdirilmaz, 1. goze eklenir', PJOBS.length === n0 && sayfa().n === 1 && sayfa().anahtar[0] === 'geliver:S3301' && isaret('geliver:S3301') && !!(st().packed || {})['3301'], [PJOBS.length - n0, sayfa()]);
      beklenen('paketleme iletisi: goz ve bekleme', /Kargo fişi A4 sayfasına eklendi \(1\. göz\)\. Sayfada 1\/6 fiş var; 6 olunca kendiliğinden yazdırılır\. Paketi fişini bekleyenlerin yanına koyun; sıradaki baskıyı okutun\./.test(await metin('#pkCard')) && /Fiş A4 sayfasında bekliyor \(1\/6\)/.test(await metin('#pkCard')), await metin('#pkCard'));
      await shot('a6-paketleme');
      // kapida odeme (HTML fis) gizli pencerede de resme cevrilir
      await submit(Kod.pieceCode(3321, 0, 1, '50x70', 'Naturel'), 900);
      await submit(Kod.colorCode('NATUREL'), 400);
      await bekle(async () => { const x = JSON.parse(await state()) || {}; return x.no === 3321 && x.done; }, 25000, 200);
      console.log('  paketleme kapida  ', await state(), '| sayfa:', JSON.stringify(sayfa()));
      beklenen('paketleme: kapida odeme fisi 2. goze eklenir', PJOBS.length === n0 && sayfa().n === 2 && sayfa().anahtar[1] === 'cod:3321' && isaret('cod:3321') && !!(st().packed || {})['3321'] && /eklendi \(2\. göz\)\. Sayfada 2\/6 fiş var/.test(await metin('#pkCard')), [PJOBS.length - n0, sayfa(), await metin('#pkCard')]);
      // "Fişi tekrar yazdır": fis sayfada zaten var; ikinci bir goz tutmaz, ayni gozde yenilenir
      beklenen('paketlendi kartinda Fişi tekrar yazdır dugmesi', (await js(`(() => { const b = document.querySelector('#pkCard [data-pkreprint]'); if (!b) return 'yok'; b.click(); return b.textContent; })()`)) === 'Fişi tekrar yazdır');
      beklenen('yeniden istenen fis ayni gozde kalir', await bekle(async () => /#3321 fişi A4 sayfasında: 2\. göz \(2\/6\)/.test(await metin('#toast')), 15000, 200) && sayfa().n === 2 && PJOBS.length === n0, [await metin('#toast'), sayfa()]);
      beklenen('gizli fis penceresi kapanmali', !BrowserWindow.getAllWindows().some((w) => /labels\.html/.test(w.webContents.getURL())), BrowserWindow.getAllWindows().map((w) => w.webContents.getURL().slice(-30)));
      beklenen('gosterge 2/6', (await cip()) === 'A4 sayfası 2/6 [var]', await cip());
      // program yeniden acilinca bekleyen sayfa yerinde: pencere yeniden yuklenir, gosterge dosyadaki sayfadan gelir
      await new Promise((r) => { win.webContents.once('did-finish-load', r); win.webContents.reload(); });
      beklenen('yeniden acilista gosterge bekleyen fisleri gosterir', await bekle(async () => (await cip().catch(() => '')) === 'A4 sayfası 2/6 [var]', 20000, 300), await cip().catch((e) => String(e)));
      await sleep(4000);
      await js(`setView('pack')`); await sleep(800);
      // sayfada bekleyen bir fis fis penceresinden yeniden istenirse: onizlemede kendi gozunde "yeni" gorunur, ikinci goz tutmaz
      await js(`window.api.labelsOpen('geliver', ['S3301'])`);
      lw = await lwin(); await hazir(lw);
      beklenen('sayfadaki fis kendi gozunde yenilenir', !(await gorunum(lw, ['ys....'])), await durum(lw));
      d = await durum(lw);
      beklenen('yenilenecek fis sayiyi artirmaz', d.dugme.yazdir === 'Sayfaya ekle [ana]' && d.ust[0] === 'A4 etiket sayfası · 2/6' && d.adGoz === '1,2', d);
      d = await bas(lw, '#btnPrint');
      console.log('  zaten sayfada     ', JSON.stringify({ goz: d.goz, msg: d.msg.slice(-1) }), '| sayfa:', sayfa().n);
      beklenen('zaten sayfada iletisi', sayfa().n === 2 && PJOBS.length === n0 && d.goz[0] === 'ss....' && d.msg.some((m) => /Bu fiş sayfada zaten vardı \(1\. göz\); yenisiyle değiştirildi\. Sayfada 2\/6 fiş var; 6 olunca kendiliğinden yazdırılır\./.test(m)), [sayfa(), d.goz, d.msg]);
      await kapat(lw);

      // 5) Ust seritteki gostergeden bekleyen sayfa acilir: fis cikarilir (isareti geri alinir), yarim sayfa simdi yazdirilir, son sayfa yeniden yazdirilir
      await js(`document.querySelector('#btnA4').click()`);
      lw = await lwin(); await hazir(lw);
      beklenen('sayfa penceresi: iki fis sirada', !(await gorunum(lw, ['ss....'])), await durum(lw));
      d = await durum(lw);
      console.log('5 sayfa penceresi   ', JSON.stringify({ baslik: d.baslik, goz: d.goz, ad: d.ad, dugme: d.dugme, gizli: d.gizli }));
      beklenen('sayfa penceresi: kagit secimi yok, tek is yarim sayfayi yazdirmak', d.baslik === 'A4 etiket sayfası' && d.gizli && d.kagit === 'a4x6' && d.dugme.yazdir === 'gizli' && d.dugme.simdi === 'Sayfayı şimdi yazdır [ana]' && /3301/.test(d.ad[0]) && d.ad[1] === '#3321 Aslı Yurt'
        && d.msg.some((m) => /Kargo fişleri bu sayfada toplanır; 6 fiş olunca sayfa kendiliğinden yazdırılır/.test(m)), d);
      await shot('a7-sayfa-penceresi', lw);
      // sayfa baska bir yerden degisince (Paketleme, baska pencere) acik pencere kendini yeniler
      const kareSrc = await ljs(lw, `(() => { const c = document.createElement('canvas'); c.width = c.height = 120; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(10, 10, 100, 100); return c.toDataURL('image/png'); })()`);
      await ljs(lw, `window.lapi.print({ printer: 'EPSON L3250 Series', paper: 'a4x6', entries: [{ src: ${JSON.stringify(kareSrc)}, title: 'başka yerden', keys: [] }], flush: false, silent: true }).then(() => true)`);
      beklenen('baska yerden eklenen fis acik pencerede gorunur', !(await gorunum(lw, ['sss...'])) && (await durum(lw)).ad[2] === 'başka yerden' && (await cip()) === 'A4 sayfası 3/6 [var]', [await durum(lw), await cip()]);
      await ljs(lw, `document.querySelectorAll('.a4c .rm')[2].click()`); await sleep(150); await ljs(lw, `document.querySelectorAll('.a4c .rm')[2].click()`);
      beklenen('eklenen fis geri cikarilir', !(await gorunum(lw, ['ss....'])) && sayfa().n === 2, [sayfa(), await durum(lw)]);
      // × : ilk tiklama sorar, ikincisi cikarir
      await ljs(lw, `document.querySelectorAll('.a4c .rm')[1].click()`); await sleep(200);
      beklenen('ilk tiklama yalnizca sorar', (await ljs(lw, `document.querySelectorAll('.a4c .rm')[1].textContent`)) === 'Çıkar?' && sayfa().n === 2, sayfa());
      await ljs(lw, `document.querySelectorAll('.a4c .rm')[1].click()`);
      beklenen('fis sayfadan cikar, yazdirildi isareti geri alinir', !(await gorunum(lw, ['s.....'])) && sayfa().n === 1 && !isaret('cod:3321') && isaret('geliver:S3301'), [sayfa(), Object.keys(st().labelsPrinted || {})]);
      beklenen('cikarinca gosterge guncellenir', await bekle(async () => (await cip()) === 'A4 sayfası 1/6 [var]', 5000, 200), await cip());
      n0 = PJOBS.length;
      d = await bas(lw, '#btnFlush');
      await isBitti(n0 + 1); job = sonIs();
      console.log('  yarim sayfa       ', JSON.stringify({ goz: gozler(job), msg: d.msg.slice(-1), son: d.son }), '| sayfa:', JSON.stringify(sayfa()));
      beklenen('yarim sayfa simdi yazdirilir: tek fis 1. gozde', PJOBS.length === n0 + 1 && job.pageSize === 'A4' && JSON.stringify(gozler(job)) === '["1"]' && dogru(job) && sayfa().n === 0 && sayfa().son === 1 && d.goz[0] === '......'
        && d.msg.some((m) => /✓ Sayfa yazıcıya gönderildi: EPSON L3250 Series \(1 fiş\)\./.test(m)) && d.dugme.simdi === 'Sayfayı şimdi yazdır [kapali] [ana]', [gozler(job), sayfa(), d]);
      // son sayfa yeniden yazdirilir; bekleyen sayfa degismez
      await ljs(lw, `(() => { document.querySelectorAll('#msgs .msg.ok, #msgs .msg.perr').forEach((m) => m.remove()); document.querySelector('#btnReprint').click(); })()`);
      await isBitti(n0 + 2); job = sonIs();
      beklenen('son sayfa yeniden yazdirilir', await bekle(async () => (await durum(lw)).msg.some((m) => /✓ Son sayfa yeniden yazıcıya gönderildi: EPSON L3250 Series \(1 fiş\)/.test(m)), 8000, 200) && PJOBS.length === n0 + 2 && JSON.stringify(gozler(job)) === '["1"]' && dogru(job) && sayfa().n === 0 && sayfa().son === 1, [gozler(job), sayfa(), (await durum(lw)).msg]);
      await kapat(lw);

      // 6) Toplu 8 fis: sayfa dolar ve yazdirilir (ilk 6), kalan 2 fis yeni sayfada bekler
      await js(`setView('kargo')`); await sleep(600);
      await js(`window.api.labelsOpen('geliver', ['S3303', 'S3308', 'S3320', 'S3309', 'S3311', 'S3313', 'S3290', 'S3296'])`);
      lw = await lwin(); await hazir(lw);
      beklenen('8 fis: iki sayfa onizlemesi', !(await gorunum(lw, ['yyyyyy', 'yy....'])), await durum(lw));
      d = await durum(lw);
      beklenen('8 fis: sayfa basliklari ve dugme', JSON.stringify(d.ust) === '["Sayfa 1 / 2 · 6/6","Sayfa 2 / 2 · 2/6"]' && d.dugme.yazdir === 'Ekle ve yazdır [ana]', [d.ust, d.dugme]);
      await shot('a8-iki-sayfa', lw);
      n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      await isBitti(n0 + 1); job = sonIs();
      console.log('6 sekiz fis         ', JSON.stringify({ goz: gozler(job), msg: d.msg.slice(-1), onizleme: d.goz }), '| sayfa:', JSON.stringify(sayfa()));
      beklenen('dolan sayfa yazdirilir, kalan 2 fis bekler', PJOBS.length === n0 + 1 && JSON.stringify(gozler(job)) === '["1,2,3,4,5,6"]' && dogru(job) && sayfa().n === 2 && JSON.stringify(sayfa().anahtar) === '["geliver:S3313","geliver:S3320"]' && sayfa().son === 6 && d.goz[0] === 'ss....', [gozler(job), sayfa(), d.goz]);
      beklenen('kalan fis iletisi', d.msg.some((m) => /✓ A4 sayfasına eklendi: 1\. gözden başlayarak 8 fiş\. Sayfa doldu ve yazıcıya gönderildi: EPSON L3250 Series \(6 fiş\)\. Kalan 2 fiş yeni sayfada bekliyor \(2\/6\)\./.test(m)), d.msg);
      await kapat(lw);

      // 7) Sayfa doldu ama yazici hata verdi: fisler sayfada kalir, gosterge uyarir; yazici duzelince yazdirilir
      process.env.H_PRINTFAIL = '1';
      { const r = await kapida([3302, 3312, 3291, 3321]); lw = r.lw; }
      beklenen('hata oncesi onizleme: sirada 2, yeni 4', !(await gorunum(lw, ['ssyyyy'])), await durum(lw));
      n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      console.log('7 yazici hatasi     ', JSON.stringify(d.msg.slice(-1)), '| sayfa:', JSON.stringify(sayfa().n), '|', await cip());
      beklenen('yazici hatasinda fisler sayfada kalir', sayfa().n === 6 && d.goz[0] === 'ssssss' && d.msg.some((m) => /✓ A4 sayfasına eklendi: 3–6\. gözler\. Sayfa yazdırılamadı: yazici kapali\. Fişler sayfada duruyor \(6 fiş\); yazıcıyı kontrol edip “Sayfayı şimdi yazdır”a basın\./.test(m))
        && d.dugme.yazdir === 'Sayfaya eklendi [kapali] [ana]' && d.dugme.simdi === 'Sayfayı şimdi yazdır [ana]' && isaret('cod:3321'), [sayfa(), d]);
      // her kapida odeme fisi kendi siparisinin anahtariyla durur (fis sayfadan cikarilirsa yalnizca o siparisin isareti geri alinir)
      beklenen('kapida odeme fisleri sayfada kendi anahtarlariyla', JSON.stringify(sayfa().anahtar) === '["geliver:S3313","geliver:S3320","cod:3302","cod:3312","cod:3291","cod:3321"]' && JSON.stringify(sayfa().ad.slice(2)) === '["#3302","#3312","#3291","#3321"]', sayfa());
      beklenen('dolu sayfa gostergede uyari rengiyle', (await cip()) === 'A4 sayfası 6/6 [dolu]', await cip());
      delete process.env.H_PRINTFAIL;
      n0 = PJOBS.length;
      d = await bas(lw, '#btnFlush');
      await isBitti(n0 + 1); job = sonIs();
      beklenen('yazici duzelince dolu sayfa yazdirilir', PJOBS.length === n0 + 1 && JSON.stringify(gozler(job)) === '["1,2,3,4,5,6"]' && dogru(job) && sayfa().n === 0 && d.msg.some((m) => /✓ Sayfa yazıcıya gönderildi: EPSON L3250 Series \(6 fiş\)\./.test(m)) && (await cip()) === 'A4 sayfası 0/6', [gozler(job), sayfa(), d.msg, await cip()]);
      await kapat(lw);

      // 8) Hazir HTML fis resme cevrilemezse kagit A4'te kalir (100x100 sayfa A4 etiket kagidina gitmez); dugme yeniden dener
      process.env.H_PDFFAIL = '1';
      lw = await deneme();
      beklenen('cevrilemeyen fis: uyari', await bekle(async () => (await durum(lw)).msg.some((m) => /Fiş A4 etiket sayfasına yerleştirilemedi: PDF hazırlanamadı\. Yeniden denemek için “Sayfaya ekle”ye basın/.test(m)), 15000, 200), await durum(lw));
      d = await durum(lw);
      beklenen('cevrilemeyen fis: kagit A4 kalir, fis kutusu acilmaz', d.kagit === 'a4x6' && d.kutu === 0 && d.goz[0] === '......' && d.dugme.yazdir === 'Sayfaya ekle [ana]', d);
      n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      beklenen('cevrilemeyen fis eklenmemeli', d.msg.some((m) => /Sayfaya eklenemedi: PDF hazırlanamadı/.test(m)) && PJOBS.length === n0 && sayfa().n === 0, [d.msg, sayfa()]);
      delete process.env.H_PDFFAIL;
      d = await bas(lw, '#btnPrint');
      console.log('8 cevirme hatasi    ', JSON.stringify({ onizleme: d.goz, msg: d.msg.slice(-1) }), '| sayfa:', sayfa().n);
      beklenen('yeniden denenince eklenmeli', sayfa().n === 1 && d.goz[0] === 's.....' && PJOBS.length === n0 && !d.msg.some((m) => /yerleştirilemedi/.test(m)), [sayfa(), d]);
      await kapat(lw);

      // 9) Hizalama sayfasi: alti gozun cercevesi, formdaki kaydirmayla; bekleyen sayfaya dokunmaz. Kaydirma kaydedilince fisler de kayar.
      await js(`openDrawer(true); gotoPref('set-kargo')`); await sleep(900);
      await shot('a9-tercihler');
      n0 = PJOBS.length;
      await js(`(() => { const f = document.querySelector('#settingsForm').elements; f['kargo.a4dx'].value = '1.5'; f['kargo.a4dy'].value = '-1'; document.querySelector('#btnA4Align').click(); })()`);
      await isBitti(n0 + 1); job = sonIs();
      console.log('9 hizalama sayfasi  ', JSON.stringify({ yazici: job.printer, kagit: job.pageSize, goz: gozler(job), ilk: job.pages && job.pages[0] && job.pages[0][0] }));
      beklenen('hizalama sayfasi: 6 goz, kaydirilmis; bekleyen sayfa ayni', job.printer === 'EPSON L3250 Series' && job.pageSize === 'A4' && JSON.stringify(gozler(job)) === '["1,2,3,4,5,6"]' && dogru(job, 1.5, -1, false) && sayfa().n === 1, [gozler(job), job.pages, sayfa()]);
      beklenen('hizalama bildirimi', await bekle(async () => /Hizalama sayfası yazıcıya gönderildi \(EPSON L3250 Series\)/.test(await metin('#toast')), 6000, 200), await metin('#toast'));
      await js(`document.querySelector('#btnSave').click()`);
      beklenen('kaydirma kaydedilmeli; yazici ve kagit geri alinmamali', await bekle(() => cfg().a4dx === 1.5 && cfg().a4dy === -1, 8000, 200) && cfg().paper === 'a4x6' && cfg().printer === 'EPSON L3250 Series', cfg());
      // deneme fisi eklenir ve yarim sayfa Windows yazdirma penceresiyle simdi yazdirilir: iki fis, kaydirilmis yerde
      lw = await deneme();
      beklenen('kaydirma sonrasi onizleme: sirada 1, yeni 1', !(await gorunum(lw, ['sy....'])), await durum(lw));
      n0 = PJOBS.length;
      d = await bas(lw, '#btnDialog');
      await isBitti(n0 + 1); job = sonIs();
      console.log('  kaydirilmis sayfa ', JSON.stringify({ goz: gozler(job), sessiz: job.silent, ilk: job.pages && job.pages[0] && job.pages[0][0] }), '| sayfa:', sayfa().n);
      beklenen('yazdirma penceresiyle: fis eklenir, yarim sayfa kaydirilmis yere yazdirilir', PJOBS.length === n0 + 1 && job.silent === false && JSON.stringify(gozler(job)) === '["1,2"]' && dogru(job, 1.5, -1) && !dogru(job) && sayfa().n === 0
        && d.msg.some((m) => /✓ A4 sayfasına eklendi: 2\. göz\. ✓ Sayfa yazıcıya gönderildi: EPSON L3250 Series \(2 fiş\)\./.test(m)), [gozler(job), job.silent, sayfa(), d.msg]);

      // 10) Termal yazici geri gelince: kagit 100x100, yazici etiket yazicisi secilir; fis hemen yazdirilir, bekleyen sayfa kullanilmaz
      await kapat(lw);
      lw = await deneme();
      await sec(lw, '#paper', '100');
      beklenen('100x100 + A4 yazici uyarisi', (await durum(lw)).msg.some((m) => /Seçili yazıcı A4 yazıcı görünüyor/.test(m)), (await durum(lw)).msg);
      await sec(lw, '#printer', 'ZJ-9210');
      d = await durum(lw);
      beklenen('termal yazici + 100x100: uyari yok', !d.msg.some((m) => /görünüyor/.test(m)), d.msg);
      beklenen('100x100 secilince fis kutusu ve Yazdır dugmesi geri gelir', d.kutu === 1 && d.sayfa === 0 && d.dugme.yazdir === 'Yazdır [ana]' && d.dugme.simdi === 'gizli' && /100×100 mm kağıda/.test(d.ipucu) && !d.msg.some((m) => /Sayfaya ekle/.test(m)), d);
      n0 = PJOBS.length;
      d = await bas(lw, '#btnPrint');
      await isBitti(n0 + 1); job = sonIs();
      console.log('10 termale donus    ', JSON.stringify({ yazici: job.printer, kagit: job.pageSize, goz: gozler(job) }), '| ayar:', JSON.stringify([cfg().paper, cfg().printer]), '|', await cip());
      beklenen('termal: 100x100 mm kagit, hemen yazdirilir', PJOBS.length === n0 + 1 && job.printer === 'ZJ-9210' && JSON.stringify(job.pageSize) === '{"width":100000,"height":100000}' && gozler(job).length === 0 && sayfa().n === 0 && d.msg.some((m) => /✓ Yazıcıya gönderildi: ZJ-9210/.test(m)), [job, d.msg]);
      beklenen('termal secimi kaydedilmeli', cfg().paper === '100' && cfg().printer === 'ZJ-9210' && cfg().a4dx === 1.5, cfg());
      beklenen('Tercihler kutulari termale donmeli, gosterge gizlenmeli', await js(`document.querySelector('#printerSelect').value === 'ZJ-9210' && document.querySelector('#paperSelect').value === '100' && document.querySelector('#a4Box').classList.contains('hidden')`) && (await cip()) === 'gizli', [await js(`JSON.stringify([document.querySelector('#printerSelect').value, document.querySelector('#paperSelect').value])`), await cip()]);
      await kapat(lw);

      // 11) Ayar kaydi: gecersiz kagit yok sayilir, kaydirma ±5 mm ile sinirlanir
      await js(`window.api.saveConfig({ kargo: { paper: 'a3', a4dx: 99, a4dy: 'x' } })`);
      console.log('11 ayar denetimi    ', JSON.stringify([cfg().paper, cfg().a4dx, cfg().a4dy]));
      beklenen('gecersiz etiket kagidi ayarlari duzeltilmeli', cfg().paper === '100' && cfg().a4dx === 5 && cfg().a4dy === 0 && cfg().printer === 'ZJ-9210', cfg());

      // 12) Yazdirilan A4 belgenin kendisi: 9 fis (4. gozden, kaydirmali) PDF'e cevrilir; sayfa sayisi, sayfa olcusu ve her fisin
      //     kagit uzerindeki yeri PDF'ten olculur (yazici yerine PDF: sayfalama ve mm yerlesimi ayni yerlesim motorundan gecer)
      lw = await deneme();
      {
        const ES = require(path.join(APP, 'src', 'renderer', 'etiketsayfa.js'));
        const DX = 1.5, DY = -1, BAS = 3, ADET = 9;
        const kare = await ljs(lw, `(() => { const c = document.createElement('canvas'); c.width = c.height = 240; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 240, 240); return c.toDataURL('image/png'); })()`);
        const f = path.join(OUT, 'a4-sayfa.html'); fs.writeFileSync(f, ES.sheetHtml(Array(ADET).fill(kare), { pos: BAS, dx: DX, dy: DY }));
        const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
        await pw.loadFile(f);
        const pdf = Buffer.from(await pw.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }));
        pw.destroy();
        fs.writeFileSync(path.join(OUT, 'a4-sayfa.pdf'), pdf);
        // kare fis goze oranini koruyarak sigar: 87,1 x 87,1 mm, gozun icinde yatayda ortali (kenardan 6 mm), ustten 3 mm
        const beklenenKutu = (i) => { const c = ES.cell(i, DX, DY); return [c.x + 6, c.y + 3, 87.1, 87.1]; };
        const bolge = [0, 1, 2, 3, 4, 5].map((i) => { const b = beklenenKutu(i); return [i + 1, b[0] - 2.5, b[1] - 2.5, b[0] + b[2] + 2.5, b[1] + b[3] + 2.5]; });
        const olcum = JSON.parse(await ljs(lw, `(async () => {
          const b = atob(${JSON.stringify(pdf.toString('base64'))}), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
          const doc = await pdfjsLib.getDocument({ data: u }).promise, K = 6, R = ${JSON.stringify(bolge)}, out = [];
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: K * 25.4 / 72 });
            const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
            const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
            await page.render({ canvasContext: x, viewport: v }).promise;
            const d = x.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height, kutu = [];
            let koyu = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) koyu++;
            for (const r of R) {
              let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
              for (let py = Math.max(0, Math.floor(r[2] * K)); py < Math.min(H, Math.ceil(r[4] * K)); py++) for (let px = Math.max(0, Math.floor(r[1] * K)); px < Math.min(W, Math.ceil(r[3] * K)); px++) {
                if (d[(py * W + px) * 4] < 128) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; } }
              kutu.push(x1 < 0 ? null : [x0 / K, y0 / K, (x1 + 1 - x0) / K, (y1 + 1 - y0) / K].map((q) => Math.round(q * 100) / 100));
            }
            out.push({ w: Math.round(v1.width * 25.4 / 72 * 10) / 10, h: Math.round(v1.height * 25.4 / 72 * 10) / 10, kutu, koyuMm2: Math.round(koyu / K / K) });
          }
          return JSON.stringify(out);
        })()`));
        const tutar = (k, i) => k && beklenenKutu(i).every((q, j) => Math.abs(q - k[j]) <= 0.35);
        console.log('12 PDF olcumu       ', JSON.stringify(olcum.map((p) => ({ w: p.w, h: p.h, dolu: p.kutu.map((k) => (k ? 1 : 0)).join(''), ilk: p.kutu.find(Boolean), koyuMm2: p.koyuMm2 }))));
        beklenen('PDF: iki A4 sayfa', olcum.length === 2 && olcum.every((p) => Math.abs(p.w - 210) <= 0.3 && Math.abs(p.h - 297) <= 0.3), olcum.map((p) => [p.w, p.h]));
        beklenen('PDF 1. sayfa: yalnizca 4-6. gozler dolu, yerleri dogru', olcum[0] && olcum[0].kutu.slice(0, 3).every((k) => k === null) && [3, 4, 5].every((i) => tutar(olcum[0].kutu[i], i)), olcum[0] && olcum[0].kutu);
        beklenen('PDF 2. sayfa: alti goz dolu, yerleri dogru', olcum[1] && [0, 1, 2, 3, 4, 5].every((i) => tutar(olcum[1].kutu[i], i)), olcum[1] && olcum[1].kutu);
        // goz disinda baski yok: koyu alan fis sayisi x 87,1 x 87,1 mm kadar olmali
        beklenen('PDF: goz disinda baski olmamali', olcum.length === 2 && Math.abs(olcum[0].koyuMm2 - 3 * 87.1 * 87.1) < 3 * 87.1 * 87.1 * 0.02 && Math.abs(olcum[1].koyuMm2 - 6 * 87.1 * 87.1) < 6 * 87.1 * 87.1 * 0.02, olcum.map((p) => p.koyuMm2));

        // 13) Ayni anda gelen fisler: hicbiri kaybolmaz, ayni goze iki fis dusmez, sayfa bir kez yazdirilir (6 fis), yedinci bekler
        n0 = PJOBS.length;
        const gonder = (ad) => `window.lapi.print({ printer: 'EPSON L3250 Series', paper: 'a4x6', entries: [{ src: ${JSON.stringify(kare)}, title: ${JSON.stringify(ad)}, keys: [] }], flush: false, silent: true })`;
        const yedi = JSON.parse(await ljs(lw, `Promise.all([${[1, 2, 3, 4, 5, 6, 7].map((n) => gonder('es' + n)).join(', ')}]).then((r) => JSON.stringify(r.map((x) => (x.a4 ? [x.a4.first, x.a4.printed, x.a4.count] : x.error))))`));
        await isBitti(n0 + 1);
        console.log('13 es zamanli       ', JSON.stringify(yedi), JSON.stringify(PJOBS.slice(n0).map(gozler)), '| sayfa:', JSON.stringify(sayfa()));
        beklenen('es zamanli 7 fis: sirayla 1-6. gozler, 6. fisle tek sayfa, 7. fis yeni sayfada', JSON.stringify(yedi) === '[[0,0,1],[1,0,2],[2,0,3],[3,0,4],[4,0,5],[5,6,0],[0,0,1]]' && PJOBS.length === n0 + 1 && JSON.stringify(gozler(sonIs())) === '["1,2,3,4,5,6"]' && sayfa().n === 1 && sayfa().ad[0] === 'es7' && sayfa().son === 6, [yedi, PJOBS.slice(n0).map(gozler), sayfa()]);
        // resim olmayan adres sayfaya girmez; bos sayfa "simdi yazdir" ile yazdirilmaz
        const kotu = JSON.parse(await ljs(lw, `window.lapi.print({ printer: 'EPSON L3250 Series', paper: 'a4x6', entries: [{ src: 'https://ornek.invalid/x.png', keys: ['cod:9999'] }, { src: 'javascript:alert(1)' }], flush: false, silent: true }).then((r) => JSON.stringify(r))`));
        beklenen('resim olmayan adres eklenmemeli', /Sayfaya eklenecek fiş yok/.test(kotu.error || '') && PJOBS.length === n0 + 1 && sayfa().n === 1 && !isaret('cod:9999'), [kotu, PJOBS.length - n0, sayfa()]);
        await ljs(lw, `window.lapi.sheetRemove(${JSON.stringify(0)})`);   // bilinmeyen numara: hicbir sey cikmaz
        beklenen('bilinmeyen fis cikarilmaz', sayfa().n === 1, sayfa());
        const bos = JSON.parse(await ljs(lw, `window.lapi.sheet().then((s) => window.lapi.sheetRemove(s.items[0].id)).then(() => window.lapi.print({ printer: 'EPSON L3250 Series', paper: 'a4x6', entries: [], flush: true, silent: true })).then((r) => JSON.stringify(r))`));
        beklenen('bos sayfa yazdirilmamali', /Sayfada fiş yok/.test(bos.error || '') && PJOBS.length === n0 + 1 && sayfa().n === 0, [bos, PJOBS.length - n0, sayfa()]);

        // 14) Paketleme'de okutulan fis sayfayi doldurursa sayfa o anda yazdirilir; ekran 6 fisin yapistirilacagini soyler
        await ljs(lw, `window.lapi.print({ printer: 'EPSON L3250 Series', paper: 'a4x6', entries: [${[1, 2, 3, 4, 5].map((n) => `{ src: ${JSON.stringify(kare)}, title: 'bekleyen ${n}', keys: [] }`).join(', ')}], flush: false, silent: true }).then(() => true)`);
        await kapat(lw);
        await js(`window.api.labelMark(['geliver:S3311'], false)`);   // fisi yazdirilmamis sayilsin: paketlerken yeniden istenir
        await js(`setView('pack')`); await sleep(1000);
        n0 = PJOBS.length;
        await submit(Kod.pieceCode(3311, 0, 1, '50x70', 'Beyaz'), 900);
        await submit(Kod.colorCode('BEYAZ'), 400);
        await bekle(async () => { const x = JSON.parse(await state()) || {}; return x.no === 3311 && x.done; }, 25000, 200);
        await isBitti(n0 + 1);
        console.log('14 paketleme, dolu  ', await state(), '|', JSON.stringify(PJOBS.slice(n0).map(gozler)), '| sayfa:', JSON.stringify(sayfa()), '|', await cip());
        beklenen('paketlemede 6. fisle sayfa yazdirilir', PJOBS.length === n0 + 1 && sonIs().printer === 'EPSON L3250 Series' && JSON.stringify(gozler(sonIs())) === '["1,2,3,4,5,6"]' && sayfa().n === 0 && sayfa().son === 6 && isaret('geliver:S3311'), [PJOBS.slice(n0).map(gozler), sayfa()]);
        beklenen('paketleme iletisi: sayfa doldu', /Kargo fişi A4 sayfasına eklendi \(6\. göz\)\. Sayfa doldu ve yazdırıldı: 6 fişi bekleyen paketlere yapıştırın\. Sıradaki baskıyı okutun\./.test(await metin('#pkCard')) && /Fiş A4 sayfasıyla yazdırıldı/.test(await metin('#pkCard')) && (await cip()) === 'A4 sayfası 0/6', [await metin('#pkCard'), await cip()]);
      }
      await kapat(lw);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'not') {
    try {
      const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'yok: ' + ${JSON.stringify(sel)}; b.click(); return 'ok'; })()`);
      const setText = (t) => js(`(() => { const e = document.querySelector('#noteText'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input')); return document.querySelector('#noteCount').textContent + ' | ' + (document.querySelector('#noteMsg').classList.contains('hidden') ? '' : document.querySelector('#noteMsg').textContent) + ' | kaydet: ' + !document.querySelector('#noteSave').disabled; })()`);
      const modal = () => js(`JSON.stringify({ no: document.querySelector('#noteNo').value, yazi: document.querySelector('#noteText').value.slice(0, 60), kim: document.querySelector('#noteWho').textContent, kaydet: document.querySelector('#noteSave').textContent + (document.querySelector('#noteSave').disabled ? ' (kapali)' : ''), sil: !document.querySelector('#noteDelete').classList.contains('hidden'), shopify: !document.querySelector('#noteUseShop').classList.contains('hidden'), uyari: document.querySelector('#noteMsg').classList.contains('hidden') ? '' : document.querySelector('#noteMsg').textContent })`);
      const plan = () => js(`window.api.plan(true).then((p) => JSON.stringify(p.sheets.map((s) => s.printerName + ': ' + s.items.map((i) => '#' + i.order + (i.note ? ' NOT' : '') + ' ' + i.sizeLabel).join(', '))))`);
      await js(`setView('orders')`); await sleep(1800);
      // 1) siparis cekmecesinden: Shopify notu oneri olarak gelir
      await js(`openOrder(3302)`); await sleep(1800); await shot('n1-cekmece');
      console.log('1 cekmece dugmesi   ', await js(`(document.querySelector('[data-odnote]') || {}).textContent`), await click('[data-odnote]')); await sleep(1200);
      console.log('  pencere           ', await modal()); await shot('n2-shopify-notu');
      // 2) elle yazilan not, canli onizleme
      console.log('  yazi              ', await setText('Canım babacığım,\nDoğum günün kutlu olsun. Seninle her maçı izlemek hayatımın en güzel anıları.\n\nİyi ki varsın.\nKızın Defne')); await sleep(400); await shot('n3-onizleme');
      console.log('  cok uzun          ', await setText('Bu çok uzun bir nottur ve karta sığmayacak kadar uzamaya devam eder. '.repeat(14))); await sleep(300); await shot('n4-sigmiyor');
      await click('#noteClose'); await sleep(300);
      // 3) sirada bekleyen siparise kart: posteriyle ayni yaziciya dizilir
      await js(`setView('plan')`); await sleep(1200);
      console.log('2 once              ', await plan());
      // Sayfalarin basilacak boyu (son tasarimin alti): kart bosluga girdiyse degismez
      const beklenen = (ad, kosul, ek) => { if (!kosul) console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek)); };
      const boylar = () => js(`window.api.plan(true).then((p) => JSON.stringify(p.sheets.map((s) => ({ yazici: s.printerName, boy: Math.round(Math.max(...s.items.map((i) => i.yMm + i.hMm)) * 10) / 10, not: s.items.filter((i) => i.note).map((i) => '#' + i.order + ' ' + i.sizeLabel + ' @' + Math.round(i.xMm) + ',' + Math.round(i.yMm) + (i.rotated ? ' yatik' : '')), parca: s.items.length }))))`).then(JSON.parse);
      const once = await boylar();
      console.log('  not karti dugmesi ', await click('#btnNoteNew')); await sleep(600);
      await js(`(() => { const e = document.querySelector('#noteNo'); e.value = '3321'; e.dispatchEvent(new Event('input')); })()`); await sleep(1200);
      console.log('  pencere           ', await modal());
      console.log('  yazi              ', await setText('Aslı’cığım, yeni evin hayırlı olsun!\nDuvarına yakışsın.\n\nSevgiyle, Elif'));
      console.log('  kaydet            ', await click('#noteSave')); await sleep(2500);
      console.log('  toast             ', await js(`document.querySelector('#toast').textContent`), '| pencere kapandi:', await js(`document.querySelector('#noteBg').classList.contains('hidden')`));
      await sleep(15500);   // klasor onbellegi
      await js(`refreshAll()`); await sleep(2500);
      console.log('3 sonra             ', await plan()); await shot('n5-sirada');
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), f = path.join(ROOT, 'BASKI', day, '10x10', '3321-10x10-NotKarti.png');
      console.log('  dosya             ', fs.existsSync(f) ? fs.statSync(f).size + ' bayt' : 'YOK');
      if (fs.existsSync(f)) fs.copyFileSync(f, path.join(OUT, 'n-kart-3321.png'));
      const olcu = fs.existsSync(f) ? require('electron').nativeImage.createFromPath(f).getSize() : {};
      beklenen('kart dosyasi 10x10 cm / 300 dpi degil', olcu.width === 1181 && olcu.height === 1181, olcu);
      const sonra = await boylar();
      console.log('  sayfa boylari     ', JSON.stringify(once.map((x) => x.boy)), '->', JSON.stringify(sonra.map((x) => x.boy)), '| kart:', JSON.stringify(sonra.map((x) => x.not)));
      beklenen('kart posterinin sayfasindaki bosluga girmedi', sonra.length === once.length && sonra.some((x) => /4600/.test(x.yazici) && x.not.length === 1 && /^#3321 10x10/.test(x.not[0])), sonra);
      beklenen('kart ruloyu uzatti', JSON.stringify(sonra.map((x) => x.boy)) === JSON.stringify(once.map((x) => x.boy)), sonra);
      // 3b) eski surumde kaydedilmis 10x15 kart: kart olarak taninir, kendi ebadinda dizilir; guncellenince 10x10 olur
      const eskiDir = path.join(ROOT, 'BASKI', day, '10x15'), eski = path.join(eskiDir, '3320-10x15-NotKarti.png'), yeni = path.join(ROOT, 'BASKI', day, '10x10', '3320-10x10-NotKarti.png');
      fs.mkdirSync(eskiDir, { recursive: true }); fs.copyFileSync(f, eski);
      await sleep(15500); await js(`refreshAll()`); await sleep(2500);
      const eskiPlan = await boylar(), eskiDurum = JSON.parse(await js(`window.api.noteGet(3320).then((r) => JSON.stringify({ state: r.state, thumb: (r.thumb || '').split(/[\\\\/]/).pop() }))`));
      console.log('3b eski ebat kart   ', JSON.stringify(eskiDurum), '|', JSON.stringify(eskiPlan.map((x) => x.yazici.replace('Canon ', '') + ' ' + x.boy + ' ' + x.not.join(';'))));
      beklenen('eski ebattaki kart taninmadi', eskiDurum.state === 'sirada' && eskiDurum.thumb === '3320-10x15-NotKarti.png', eskiDurum);
      beklenen('eski kart kendi ebadinda, 30x42 nin yanindaki bosluga dizilmedi', eskiPlan.some((x) => /2600/.test(x.yazici) && x.not.length === 1 && /^#3320 10x15/.test(x.not[0])) && JSON.stringify(eskiPlan.map((x) => x.boy)) === JSON.stringify(once.map((x) => x.boy)), eskiPlan);
      await js(`openNote(3320)`); await sleep(1300);
      console.log('  pencere           ', await modal());
      console.log('  yazi              ', await setText('Kaan, 22 yaşın kutlu olsun!\nFormanı duvarında görmek için sabırsızlanıyorum.'));
      console.log('  guncelle          ', await click('#noteSave')); await sleep(2500);
      console.log('  toast             ', await js(`document.querySelector('#toast').textContent`), '| eski dosya:', fs.existsSync(eski) ? 'DURUYOR' : 'kalkti', '| yeni dosya:', fs.existsSync(yeni) ? 'var' : 'YOK');
      beklenen('eski ebattaki kartin yerine 10x10 kart yazilmadi', !fs.existsSync(eski) && fs.existsSync(yeni));
      await sleep(15500); await js(`refreshAll()`); await sleep(2500);
      const yeniPlan = await boylar();
      console.log('  sonra             ', JSON.stringify(yeniPlan.map((x) => x.yazici.replace('Canon ', '') + ' ' + x.boy + ' ' + x.not.join(';')))); await shot('n5b-iki-kart');
      beklenen('guncellenen kart 10x10 olarak dizilmedi / rulo uzadi', yeniPlan.some((x) => /2600/.test(x.yazici) && x.not.length === 1 && /^#3320 10x10/.test(x.not[0])) && JSON.stringify(yeniPlan.map((x) => x.boy)) === JSON.stringify(once.map((x) => x.boy)), yeniPlan);
      if (fs.existsSync(yeni)) fs.copyFileSync(yeni, path.join(OUT, 'n-kart-3320.png'));
      // 4) yeniden ac: guncelle / sil
      await click('#btnNoteNew'); await sleep(400);
      await js(`(() => { const e = document.querySelector('#noteNo'); e.value = '3321'; e.dispatchEvent(new Event('input')); })()`); await sleep(1200);
      console.log('4 yeniden ac        ', await modal()); await shot('n6-duzenle');
      await js(`(() => { const e = document.querySelector('#noteNo'); e.value = '9999'; e.dispatchEvent(new Event('input')); })()`); await sleep(1200);
      console.log('  bilinmeyen siparis', await modal());
      await click('#noteClose'); await sleep(300);
      // 5) paketleme hatirlatmasi + parca sayisi (kart parca sayilmaz)
      await js(`setView('pack')`); await sleep(900); await js(`pkSubmit('3321')`); await sleep(2500);
      console.log('5 paketleme         ', await js(`JSON.stringify({ parca: PK.info.pieces.length, kart: PK.info.noteCard, yazi: (document.querySelector('.od-note.card') || {}).textContent })`)); await shot('n7-paketleme');
      await js(`pkClose()`); await sleep(300);
      // 6) dosyalar listesi ve cekmece
      await js(`setView('orders')`); await sleep(1500); await js(`openOrder(3321)`); await sleep(2000); await shot('n8-cekmece-kartli');
      console.log('6 cekmece           ', await js(`JSON.stringify({ dosyalar: [...document.querySelectorAll('.od-file')].map((b) => b.textContent.trim().slice(0, 40)), dugme: (document.querySelector('[data-odnote]') || {}).textContent })`));
      await js(`closeOrder()`);
      // 7) sil
      await js(`openNote(3321)`); await sleep(1200); console.log('7 sil               ', await click('#noteDelete')); await sleep(1500);
      console.log('  dosya             ', fs.existsSync(f) ? 'DURUYOR' : 'silindi', '| toast:', await js(`document.querySelector('#toast').textContent`));
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  if (process.env.H_SCEN === 'trendyol') {
    try {
      const beklenen = (ad, kosul, ek) => { if (!kosul) console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek)); };
      const NO = 10777000169, NO2 = 10777000170, NO3 = 10777000171;
      const day = fs.readdirSync(path.join(ROOT, 'BASKI')).find((d) => /SIPARISLER$/.test(d)), dp = path.join(ROOT, 'BASKI', day);
      const st = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8'));
      const md5 = (f) => require('crypto').createHash('md5').update(fs.readFileSync(f)).digest('hex');
      const liste = async () => JSON.parse(await js(`window.api.tyList().then((r) => JSON.stringify(r))`));
      const kayit = async (no) => (await liste()).rows.find((r) => r.no === no) || null;
      const bekle = async (fn, ms = 30000, step = 400) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(step); } };
      const yaz = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'yok'; el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
      const sec = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'yok'; el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
      const tikla = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'yok'; el.click(); return 'ok'; })()`);
      const metin = (sel) => js(`((document.querySelector(${JSON.stringify(sel)}) || {}).textContent || '').replace(/\\s+/g, ' ').trim()`);
      const gizli = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || { classList: { contains: () => true } }).classList.contains('hidden')`);
      const askOpen = () => js(`!document.querySelector('#askBg').classList.contains('hidden')`);
      const onayla = async (n = 1) => { const a = await bekle(askOpen, 8000, 200); if (a) await js(`document.querySelector('#askBtns [data-ask="${n}"]').click()`); await sleep(300); return a; };
      const uretim = () => TIB.tools.filter((x) => x.name === 'generate-test-design-tool');
      // Urun arar; ilk sonuc beklenen urun olunca doner (onceki aramanin sonuclari ekranda kalmis olabilir)
      const ara = async (q, re) => { await yaz('.ty-q', q); return bekle(() => js(`${re}.test((document.querySelector('.ty-res') || {}).textContent || '')`), 8000, 200); };
      const plan = async () => JSON.parse(await js(`window.api.plan(false).then((p) => JSON.stringify({ nos: p.sheets.flatMap((s) => s.items.map((i) => i.order)), held: p.held.map((h) => [h.order, h.reason]), tekrar: p.tekrar }))`));

      // 18-25) Trendyol API: siparisi numarasindan okuma. H_FROM=api ile yalnizca bu adimlar kosar (hizli deneme icin)
      const apiAdimlari = async () => { const ord = () => metin('#tyOrd');
        const urunler = async () => JSON.parse(await js(`JSON.stringify(TYD ? TYD.items.map((it) => ({ urun: it.prod ? it.prod.name : null, ebat: it.size, renk: it.color, adet: it.qty, q: it.q, hata: it.error || '', not: it.note || '' })) : null)`));
        const okundu = (re, ms = 9000) => bekle(async () => re.test(await ord()), ms, 150);
        const cozuldu = (n, ms = 9000) => bekle(async () => { const u = await urunler(); return u && u.length === n && u.every((x) => x.urun || x.not || x.hata) ? u : null; }, ms, 150);
        const yeni = async () => { await js(`closeTy(); setView('trendyol')`); await sleep(250); await tikla('#btnTyNew'); await sleep(300); };
        await js(`closeOrder(); document.querySelector('#drawer').classList.remove('open'); setView('trendyol')`); await sleep(500);

        // API bilgileri girilmemis: pencere eskisi gibi calisir, Trendyol'a istek gitmez
        await yeni(); await yaz('#tyNo', '10666000101'); await sleep(1400);
        beklenen('API bilgisi yokken Trendyol’a istek gitti', TYAPI.calls.length === 0, TYAPI.calls.length);
        beklenen('API bilgisi yokken ozet kutusu gorunuyor', await gizli('#tyOrd'), await ord());
        beklenen('API bilgisi yokken yan ipucu', /Ebat ve çerçeve rengi Trendyol siparişinde yazar/.test(await metin('#tySideHint')), await metin('#tySideHint'));
        const off = JSON.parse(await js(`window.api.tyOrder('10666000101').then((x) => JSON.stringify(x))`));
        beklenen('API bilgisi yokken siparis okundu', off.off === true, off);

        // baglanti denemesi (kaydetmeden): yanlis ve dogru bilgiler
        const bad = JSON.parse(await js(`window.api.tyApiTest({ sellerId: '${TYAPI.seller}', apiKey: 'yanlis-anahtar', apiSecret: 'yanlis-sifre' }).then((x) => JSON.stringify(x))`));
        const badId = JSON.parse(await js(`window.api.tyApiTest({ sellerId: '999', apiKey: '${TYAPI.key}', apiSecret: '${TYAPI.secret}' }).then((x) => JSON.stringify(x))`));
        const ok = JSON.parse(await js(`window.api.tyApiTest({ sellerId: ' ${TYAPI.seller} ', apiKey: ' ${TYAPI.key} ', apiSecret: '${TYAPI.secret}' }).then((x) => JSON.stringify(x))`));
        console.log('18 baglanti         ', JSON.stringify(ok), '|', JSON.stringify(bad).slice(0, 120), '|', JSON.stringify(badId).slice(0, 120));
        beklenen('yanlis API bilgisi kabul edildi', !!bad.error && /API Key ya da API Secret Key hatalı/.test(bad.error) && !/yanlis-/.test(bad.error), bad);
        beklenen('yanlis Satici ID kabul edildi', !!badId.error && /403|Satıcı ID/.test(badId.error) && !badId.error.includes(TYAPI.key), badId);
        beklenen('Trendyol baglanti denemesi', ok.ok === true && ok.total === Object.values(TY_ORDERS).flat().length, ok);

        // Tercihler'den kaydet: gizli kutular arayuze acik donmez; maskeyle yeniden kaydetmek bilgiyi bozmaz
        await js(`openDrawer(true); setTimeout(() => gotoPref('set-ty'), 150)`); await sleep(700);
        await yaz('[name="trendyol.sellerId"]', ' ' + TYAPI.seller + ' '); await yaz('[name="trendyol.apiKey"]', TYAPI.key); await yaz('[name="trendyol.apiSecret"]', TYAPI.secret);
        await tikla('#btnTyApiTest');
        beklenen('Tercihler’deki deneme dugmesi', await bekle(async () => /Bağlantı tamam/.test(await metin('#tyApiTestOut')), 8000, 150), await metin('#tyApiTestOut'));
        await js(`document.querySelector('#btnTyApiTest').scrollIntoView({ block: 'center' })`); await shot('t18-tercihler-api');
        await tikla('#btnSave'); await sleep(900);
        const c1 = JSON.parse(await js(`window.api.init().then((d) => JSON.stringify(d.config.trendyol))`));
        beklenen('API bilgileri arayuze acik dondu', c1.sellerId === TYAPI.seller && c1.apiKey === '••••••••' && c1.apiSecret === '••••••••', { sellerId: c1.sellerId, apiKey: c1.apiKey === TYAPI.key ? 'ACIK' : c1.apiKey, apiSecret: c1.apiSecret === TYAPI.secret ? 'ACIK' : c1.apiSecret });
        await js(`openDrawer(true)`); await sleep(500); await tikla('#btnSave'); await sleep(900);   // kutularda maske varken yeniden kaydet
        const cf = JSON.parse(fs.readFileSync(path.join(ROOT, 'ud', 'config.json'), 'utf8')).trendyol;
        beklenen('maskeyle kaydedince API bilgisi bozuldu', cf.apiKey === TYAPI.key && cf.apiSecret === TYAPI.secret && cf.sellerId === TYAPI.seller && cf.tibToken === 'deneme-token', { sellerId: cf.sellerId, key: cf.apiKey === TYAPI.key, secret: cf.apiSecret === TYAPI.secret, tib: cf.tibToken === 'deneme-token' });
        await js(`loadTy()`); await sleep(500);
        beklenen('liste API’nin acik oldugunu bildirmedi', (await js(`TY.api`)) === true);

        // 18b) Trendyol'dan gelenler: hazirlanmayi bekleyenler kendiliginden listelenir (Yeni + Hazirlaniyor; iptal ve odemesi bekleyen gelmez)
        const gelen = async () => JSON.parse(await js(`JSON.stringify(TY.inbox.orders.map((o) => o.no))`));
        await js(`closeTy(); document.querySelector('#drawer').classList.remove('open'); document.querySelector('#drawerBg').classList.add('hidden'); setView('trendyol'); loadTy(true)`); await bekle(async () => (await gelen()).length > 0, 8000, 200);
        console.log('18b gelenler        ', JSON.stringify(await gelen()), '|', await metin('#tyInbox .ty-in-head'), '| sayi:', await metin('[data-count="tynew"]'));
        beklenen('onay bekleyenler yanlis', JSON.stringify(await gelen()) === JSON.stringify([10666000101, 10666000102, 10666000105]), await gelen());
        beklenen('gelen kutusu basligi', /onay bekleyen 3 sipariş/.test(await metin('#tyInbox .ty-in-head')), await metin('#tyInbox .ty-in-head'));
        beklenen('sol menude bekleyen sayisi yok', (await metin('[data-count="tynew"]')) === '3' && !(await gizli('[data-count="tynew"]')), await metin('[data-count="tynew"]'));
        beklenen('gelen satirinda alici ve urun yok', /#10666000102/.test(await metin('#tyInbox')) && /Zeynep Arslan/.test(await metin('#tyInbox')) && /3 ürün/.test(await metin('#tyInbox')) && /30x42 Beyaz/.test(await metin('#tyInbox')), (await metin('#tyInbox')).slice(0, 400));
        await shot('t18b-gelenler');
        // kaldir / geri getir
        await tikla('[data-tyinhide="10666000105"]'); await bekle(async () => (await gelen()).length === 2, 5000, 150);
        beklenen('kaldirilan siparis listeden cikmadi', JSON.stringify(await gelen()) === JSON.stringify([10666000101, 10666000102]) && /Kaldırılan 1 siparişi göster/.test(await metin('#tyInbox')), [await gelen(), await metin('#tyInbox .ty-in-head')]);
        await tikla('[data-tyinrestore]'); await bekle(async () => (await gelen()).length === 3, 5000, 150);
        beklenen('geri getirilen siparis gelmedi', (await gelen()).length === 3 && !/Kaldırılan/.test(await metin('#tyInbox')), await gelen());
        // sonradan gelen siparis bildirilir
        TY_ORDERS[10666000106] = [tyPkg(10666000106, 9010, 'Created', 'Sonradan Gelen', [tyLine(10, 'TH-8011113889853-BYZ-30x42', TY_NAME, '30x42', 'Beyaz')])];
        await js(`loadTy(true)`); await bekle(async () => (await gelen()).length === 4, 8000, 200);
        { const lg = JSON.stringify(JSON.parse(await js(`window.api.init().then((d) => JSON.stringify(d.logs))`)));
          beklenen('yeni gelen siparis bildirilmedi', (await gelen()).includes(10666000106) && /Trendyol: 1 yeni sipariş onay bekliyor \(#10666000106\)/.test(lg), [await gelen(), (lg.match(/Trendyol: [^"]{0,80}/g) || []).slice(-3)]);
          beklenen('acilistaki bekleyenler de bildirildi', !/yeni sipariş onay bekliyor \(#10666000101/.test(lg)); }
        delete TY_ORDERS[10666000106];
        await js(`loadTy(true)`); await bekle(async () => (await gelen()).length === 3, 8000, 200);

        // 19) numara yazilinca: alici adi, urun, ebat, cerceve ve adet kendiliginden dolar; yazilan yerden odak alinmaz
        const once = TYAPI.calls.length;
        await js(`closeTy(); setView('trendyol')`); await sleep(300); await tikla('[data-tyin="10666000101"]'); await sleep(300);
        beklenen('gelen kutusundan pencere acilmadi', !(await gizli('#tyBg')) && (await js(`document.querySelector('#tyNo').value`)) === '10666000101');
        beklenen('gelen kutusundan acilan pencerenin basligi / ipucu', (await metin('#tyTitle')) === 'Trendyol siparişini kontrol et ve onayla' && /Kişiselleştirme notunu Trendyol’da açıp kopyalayın ve kutuya yapıştırın: isim ve numara alanlara yazılır\. Kontrol edip onaylayınca tasarım hazırlanır/.test(await metin('#tySideHint')), [await metin('#tyTitle'), await metin('#tySideHint')]);
        beklenen('siparis Trendyol’dan okunmadi', await okundu(/Trendyol’dan okundu/), await ord());
        const u1 = await cozuldu(1);
        console.log('19 numaradan okuma  ', await ord(), '|', JSON.stringify(u1), '| ad:', await js(`document.querySelector('#tyName').value`));
        beklenen('alici adi dolmadi', (await js(`document.querySelector('#tyName').value`)) === 'Kaan Yıldız');
        beklenen('ozet: ad, urun sayisi, durum', /Kaan Yıldız · 1 ürün · Yeni/.test(await ord()), await ord());
        beklenen('urun, ebat, cerceve kendiliginden secilmedi', u1 && u1[0].urun && /^Kadıköy Sarı Lacivert Yeni Sezon/.test(u1[0].urun) && u1[0].ebat === '50x70' && u1[0].renk === 'Siyah' && u1[0].adet === 1, u1);
        beklenen('urunler dolarken odak mesaj kutusundan alindi', (await js(`document.activeElement && document.activeElement.id`)) === 'tyMsg', await js(`document.activeElement && (document.activeElement.id || document.activeElement.tagName)`));
        const sor = TYAPI.calls.slice(once).filter((c) => /orderNumber=/.test(c.q));   // arka plandaki liste okumasi sayilmaz
        beklenen('tek siparis icin birden fazla istek', sor.length === 1, sor);
        beklenen('onay dugmesi', (await metin('#tySave')) === 'Onayla ve baskıya gönder', await metin('#tySave'));
        beklenen('istek bicimi (v2, kimlik, yonlendirme izlenmez)', sor.every((c) => /\/424242\/v2\/orders$/.test(c.path) && c.ua === '424242 - SelfIntegration' && c.redirect === 'manual' && c.method === 'GET' && /orderNumber=10666000101/.test(c.q)), TYAPI.calls.slice(once));
        // musterinin Trendyol'daki mesaji kendiliginden gelir (ayni musterinin sorusu); baska musterinin sorusu gelmez
        const mesaj = () => js(`document.querySelector('#tyMsg').value`);
        beklenen('musterinin mesaji kendiliginden gelmedi', await bekle(async () => (await mesaj()) === 'isim: Kaan\nnumara: 7', 8000, 200), await mesaj());
        beklenen('mesajin kaynagi yazmiyor', !(await gizli('#tyMsgSrc')) && /Trendyol’daki müşteri mesajlarından alındı \(\d\d\/\d\d \d\d:\d\d\)\. Bu siparişe ait olduğunu kontrol edin\./.test(await metin('#tyMsgSrc')), await metin('#tyMsgSrc'));
        beklenen('soru servisine tek istek (son iki hafta, satici numarasiyla)', TYAPI.qnaCalls.length === 1 && /supplierId=424242/.test(TYAPI.qnaCalls[0]) && /startDate=\d{13}&endDate=\d{13}/.test(TYAPI.qnaCalls[0]) && !/880101/.test(TYAPI.qnaCalls[0]), TYAPI.qnaCalls);
        // nottaki isim ve numara alanlara kendiliginden yazilir ve isaretlenir (personel yalnizca kontrol eder)
        const alan = (id) => js(`(() => { const el = document.querySelector('[data-tyf$="|${id}"]'); return el ? JSON.stringify([el.value, el.closest('.ty-f').classList.contains('auto')]) : 'null'; })()`).then(JSON.parse);
        beklenen('isim / numara nottan yazilmadi', await bekle(async () => JSON.stringify([await alan('layer-462046'), await alan('layer-353418')]) === '[["Kaan",true],["7",true]]', 6000, 200), [await alan('layer-462046'), await alan('layer-353418')]);
        beklenen('nottan yazilan alanda uyari yok', /nottan yazıldı · kontrol edin/.test(await js(`(() => { const el = document.querySelector('.ty-f.auto .ty-auto'); return el && getComputedStyle(el).display !== 'none' ? el.textContent : ''; })()`)));
        beklenen('kisisellestirme notu dugmesi', !(await gizli('#tyNoteOpen')) && (await js(`document.querySelector('#tyNoteOpen').dataset.url`)) === 'https://partner.trendyol.com/questions/orders?packageNumber=9001', await js(`document.querySelector('#tyNoteOpen').dataset.url`));
        await shot('t19-numaradan-okuma');
        const uretimOnce2 = uretim().length;
        await tikla('#tySave');
        beklenen('numaradan okunan siparis kaydedilemedi', await bekle(() => gizli('#tyBg'), 12000, 200), await metin('#tyErr'));
        { const g = uretim().slice(uretimOnce2), k = await kayit(10666000101);
          beklenen('uretim istegi (numaradan okunan)', g.length === 1 && JSON.stringify(g[0].args) === JSON.stringify({ campaign_id: 1087200, customization_data: { 'layer-462046': 'Kaan', 'layer-353418': '7' }, variant_id: 7620302, templates: { 1486394: 'template-624733' } }), g.map((x) => x.args));
          beklenen('kayitta alici adi ve mesaj', !!k && k.name === 'Kaan Yıldız' && k.msg === 'isim: Kaan\nnumara: 7', k && { name: k.name, msg: k.msg }); }
        beklenen('onaylanan siparis hala onay bekleyenlerde', await bekle(async () => !(await gelen()).includes(10666000101), 6000, 200), await gelen());

        // 19b) kargo fisi: Trendyol'un hazir etiketi istenir, resme cevrilir, onizleme penceresinde acilir; yazdirilinca isaretlenir
        { const TN = String(7330000000000000 + 9001), fisOnce = PRINTED.length;
          // Baski al: sayfadaki Trendyol siparisinin fis dugmesi (tasarim basilinca fis hemen pesine yazdirilir); siparis panelinde fis bilgisi
          const sh2 = path.join(dp, '_Sayfalar', 'Sayfa-31-2600S');
          fs.mkdirSync(path.dirname(sh2), { recursive: true }); fs.writeFileSync(sh2 + '.psd', '8BPS');
          fs.writeFileSync(sh2 + '.json', JSON.stringify({ title: 'Sayfa-31-2600S', printer: 'a', printerName: 'Canon 2600S', widthMm: 609.6, lengthMm: 720, created: Date.now() + 2000,
            items: [{ name: '10666000101-50x70-Siyah', fileName: '10666000101-50x70-Siyah.png', order: 10666000101, size: '50x70', color: 'Siyah', xMm: 3, yMm: 3, wMm: 500, hMm: 700 }] }));
          const satir = () => js(`(() => { const b = document.querySelector('#view-sheets [data-tylabel="10666000101"]'); const r = b && b.closest('.so-row'); return r ? r.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`);
          const panel = async () => { await js(`openOrder(10666000101)`); await bekle(() => js(`/Trendyol/.test(document.querySelector('#odBody').textContent)`), 8000, 200); const t = await metin('#odBody'); await js(`closeOrder()`); return t; };
          await js(`SHEET_TAB = 'todo'; setView('sheets'); loadSheets()`);
          beklenen('Baski al satirinda Trendyol fis dugmesi yok', await bekle(async () => /Trendyol · Fişi yazdır/.test(await satir()), 20000, 400), await satir());
          await shot('t19a-baski-al-satiri');
          { const t = await panel(); beklenen('siparis panelinde Trendyol fisi (yazdirilmadi)', /Trendyol · hazır kargo etiketi ?Fiş yazdırılmadı/.test(t) && /Kargo fişi yazdır/.test(t), t.slice(0, 500)); }
          await js(`setView('trendyol'); loadTy()`); await sleep(700);
          beklenen('kartta kargo fisi dugmesi yok', (await metin('#tyList [data-tylabel="10666000101"]')) === 'Kargo fişi', await metin('#tyList [data-tylabel="10666000101"]'));
          await tikla('#tyList [data-tylabel="10666000101"]');
          const lw = await bekle(() => BrowserWindow.getAllWindows().find((w) => /labels\.html/.test(w.webContents.getURL())) || null, 15000, 200);
          beklenen('etiket penceresi acilmadi', !!lw, await metin('#toast'));
          if (lw) {
            const ljs = (c) => lw.webContents.executeJavaScript(c, true);
            await bekle(() => ljs(`PAGES.length > 0 || document.querySelectorAll('.msg').length > 1`).catch(() => false), 12000, 200);
            const li = JSON.parse(await ljs(`JSON.stringify({ sayfa: PAGES.length, baslik: document.querySelector('#title').textContent, olcu: PAGES[0] ? [PAGES[0].wMm, PAGES[0].hMm] : null, anahtar: PAGES.map((p) => p.key), ad: PAGES[0] && PAGES[0].title, msg: document.querySelector('#msgs').textContent.slice(0, 260), kagit: [...document.querySelector('#paper').options].map((o) => o.value).join(',') + '|' + document.querySelector('#paper').value + '|' + document.querySelectorAll('.lbl').length })`));
            console.log('19b etiket          ', JSON.stringify(li), '|', TYAPI.labelCalls.join(', '));
            beklenen('etiket onizlemesi', li.sayfa === 1 && li.baslik === 'Trendyol · #10666000101' && JSON.stringify(li.olcu) === '[100,100]' && li.anahtar[0] === 'trendyol:10666000101' && /Kaan Yıldız · Trendyol Express/.test(li.ad) && li.kagit === '100,a4x6|100|1', li);
            beklenen('etiket istekleri (once oku, yoksa iste, sonra oku)', JSON.stringify(TYAPI.labelCalls) === JSON.stringify(['GET ' + TN, 'POST ' + TN, 'GET ' + TN]), TYAPI.labelCalls);
            await shot('t19b-etiket', lw);
            await ljs(`document.querySelector('#btnPrint').click()`);
            beklenen('etiket yazdirilmadi', await bekle(() => PRINTED.length === fisOnce + 1, 8000, 200), PRINTED.length - fisOnce);
            beklenen('yazdirilan fis isaretlenmedi', await bekle(() => !!(st().labelsPrinted || {})['trendyol:10666000101'], 6000, 200), Object.keys(st().labelsPrinted || {}).filter((k) => /trendyol/.test(k)));
            lw.destroy(); await sleep(300);
          }
          // yazdirma olayi listeleri kendisi yeniler (loadTy cagrilmadan)
          beklenen('kartta fis yazdirildi isareti yok', await bekle(async () => (await metin('#tyList [data-tylabel="10666000101"]')) === '✓ Kargo fişi', 8000, 200), await metin('#tyList [data-tylabel="10666000101"]'));
          await js(`SHEET_TAB = 'todo'; setView('sheets'); loadSheets()`);
          beklenen('Baski al satirinda fis yazdirildi isareti yok', await bekle(async () => /✓ Fiş/.test(await satir()), 15000, 400) && !/Fişi yazdır/.test(await satir()), await satir());
          { const t = await panel(); beklenen('siparis panelinde Trendyol fisi (yazdirildi)', /Trendyol · hazır kargo etiketi ?Fiş yazdırıldı/.test(t) && /Fişi tekrar yazdır/.test(t), t.slice(0, 500)); }
          // ayni dugme Baski al satirindan da etiket penceresini acar (tek pencere)
          { const n0 = TYAPI.labelCalls.length;
            await js(`document.querySelector('#view-sheets [data-tylabel="10666000101"]').click()`);
            const w3 = await bekle(() => BrowserWindow.getAllWindows().filter((w) => /labels\.html/.test(w.webContents.getURL())), 10000, 200);
            await sleep(600);
            const say = BrowserWindow.getAllWindows().filter((w) => /labels\.html/.test(w.webContents.getURL())).length;
            beklenen('Baski al satirindaki dugme etiket penceresini acmadi / iki kez acti', !!w3 && say === 1 && JSON.stringify(TYAPI.labelCalls.slice(n0)) === JSON.stringify(['GET ' + TN]), [say, TYAPI.labelCalls.slice(n0)]);
            for (const w of BrowserWindow.getAllWindows()) if (/labels\.html/.test(w.webContents.getURL())) w.destroy();
            await sleep(300); }
          fs.rmSync(sh2 + '.psd', { force: true }); fs.rmSync(sh2 + '.json', { force: true });
          await js(`setView('trendyol'); loadTy()`); await sleep(500);
          // ikinci kez: etiket hazir, yeniden talep gonderilmez
          const n2 = TYAPI.labelCalls.length;
          const r2 = JSON.parse(await js(`window.api.tyLabel(10666000101).then((x) => JSON.stringify(x))`));
          const lw2 = await bekle(() => BrowserWindow.getAllWindows().find((w) => /labels\.html/.test(w.webContents.getURL())) || null, 8000, 150);   // pencere acilir acilmaz adresi bos olur
          beklenen('ikinci istekte yeniden etiket talebi gonderildi', r2.ok === true && JSON.stringify(TYAPI.labelCalls.slice(n2)) === JSON.stringify(['GET ' + TN]), [r2, TYAPI.labelCalls.slice(n2)]);
          if (lw2) lw2.destroy();
          // Trendyol etiket vermiyor: anlasilir ileti, pencere acilmaz
          process.env.H_TYNOLABEL = '1';
          const r3 = JSON.parse(await js(`window.api.tyLabel(10666000102).then((x) => JSON.stringify(x))`).catch((e) => JSON.stringify({ error: String(e) })));
          delete process.env.H_TYNOLABEL;
          beklenen('etiket verilmeyince ileti', !!r3.error && /hazır etiket vermedi/.test(r3.error) && /Trendyol panelinden/.test(r3.error) && !BrowserWindow.getAllWindows().some((w) => /labels\.html/.test(w.webContents.getURL())), r3);
          // Paketleme: Trendyol siparisinde fis buradan (fisi yazdirilmis: yalnizca paketlendi)
          await js(`setView('pack')`); await sleep(900); await submit('10666000101', 2200);
          const pk = JSON.parse(await state()), btn = await metin('.pk-go span'), sub = await metin('.pk-actsub');
          console.log('    paketleme       ', JSON.stringify(pk), '|', btn, '|', sub);
          beklenen('paketlemede fisi yazdirilmis Trendyol siparisi', btn === 'Paketlendi' && /Trendyol · fiş .* yazdırılmış/.test(sub), [btn, sub]);
          beklenen('fisi yazdirilmis Trendyol siparisinde kart basligi', /Fişi yazdırılmış\. Enter’a basınca paketlendi olarak işaretlenir/.test(await metin('.pk-bt')) && /Fiş .* yazdırıldı/.test(await metin('.pk-side')), [await metin('.pk-bt'), (await metin('.pk-side')).slice(0, 200)]);
          await js(`pkClose()`); }

        // 20) iki urun: ilki 2 adet (ipucu), ikincisinin urunu Teeinblue'da yok (Trendyol satiri gosterilir)
        await yeni();
        beklenen('API acikken elle acilan pencerenin basligi / ipucu', (await metin('#tyTitle')) === 'Yeni Trendyol siparişi' && (await metin('#tySave')) === 'Baskı dosyasını oluştur' && /Numarayı yazınca alıcı adı, ürün, ebat ve çerçeve Trendyol’dan gelir/.test(await metin('#tySideHint')), [await metin('#tyTitle'), await metin('#tySave'), await metin('#tySideHint')]);
        await yaz('#tyNo', '10666000102');
        await okundu(/Trendyol’dan okundu/); const u2 = await cozuldu(2);
        console.log('20 iki urun         ', await ord(), '|', JSON.stringify(u2));
        beklenen('ozet: 3 urun, Hazirlaniyor', /Zeynep Arslan · 3 ürün · Hazırlanıyor/.test(await ord()), await ord());
        await sleep(900);
        beklenen('mesaji olmayan musteride mesaj kutusu doldu', (await mesaj()) === '' && (await gizli('#tyMsgSrc')), [await mesaj(), await metin('#tyMsgSrc')]);
        beklenen('ilk urun cozulmedi (30x42 Beyaz, 2 adet)', u2 && u2[0].urun && /^Sarı Lacivert Baba ve 1 Çocuk/.test(u2[0].urun) && u2[0].ebat === '30x42' && u2[0].renk === 'Beyaz' && u2[0].adet === 2, u2);
        beklenen('bilinmeyen urun secilmis gorunuyor', u2 && !u2[1].urun && /Teeinblue’da bulunamadı/.test(u2[1].not), u2);
        beklenen('2 adet ipucu yok', /bu üründen 2 adet alınmış/.test(await metin('#tyItems')), (await metin('#tyItems')).slice(0, 300));
        beklenen('cozulemeyen urunde Trendyol satiri yok', /Trendyol’daki satır: Listede Olmayan Poster Tablo · 50x70 · Siyah/.test(await metin('#tyItems')), (await metin('#tyItems')).slice(-300));
        await shot('t20-iki-urun');
        // kaydetmeye calis: secilmemis urun durdurur
        await sec('[data-tytpl]', 'template-125253'); await sleep(200);
        await yaz('#tyMsg', 'isim: Hakan numara: 7'); await sleep(600);
        beklenen('iki urunlu / iki kisilik sipariste alanlar nottan dolduruldu', (await js(`['layer-374969', 'layer-506421', 'layer-817305', 'layer-394607'].map((id) => document.querySelector('[data-tyf$="|' + id + '"]').value).join('|')`)) === '|||' && (await js(`document.querySelectorAll('.ty-f.auto').length`)) === 0, await js(`[...document.querySelectorAll('[data-tyf]')].map((el) => el.value).join('|')`));
        await yaz('#tyMsg', ''); await sleep(350);
        await yaz('[data-tyf$="|layer-374969"]', 'Hakan'); await yaz('[data-tyf$="|layer-506421"]', '7'); await yaz('[data-tyf$="|layer-817305"]', 'Can'); await yaz('[data-tyf$="|layer-394607"]', '9');
        await tikla('#tySave'); await sleep(250);
        beklenen('urunu secilmemis siparis kaydedildi', /2\. ürün: Ürünü seçin/.test(await metin('#tyErr')) && !(await gizli('#tyBg')), await metin('#tyErr'));

        // 21) numara degisince: urunler onceki siparisten kalmis uyarisi, kayit durur; yeni siparis okununca urunler degisir
        await yaz('#tyNo', '1066600010'); await sleep(200);
        beklenen('numara degisince eski urun uyarisi cikmadi', /#10666000102 siparişinden doldurulmuştu; numara değişti/.test(await ord()), await ord());
        await yaz('#tyNo', '10666000999');   // Trendyol'da olmayan numara
        beklenen('bulunamayan numara uyarisi', await okundu(/sipariş bulunamadı/), await ord());
        beklenen('bulunamayan numarada "Ürünleri temizle" yok', (await js(`!!document.querySelector('#tyOrd [data-tyord="clear"]')`)) === true);
        await tikla('#tySave'); await sleep(250);
        beklenen('baska siparisin urunleriyle kaydedildi', /Ürünler #10666000102 siparişinden doldurulmuştu, numara ise #10666000999/.test(await metin('#tyErr')) && !(await gizli('#tyBg')), await metin('#tyErr'));
        await shot('t21-numara-degisti');
        await yaz('#tyNo', '10666000101'); await okundu(/Kaan Yıldız/); const u3 = await cozuldu(1);
        console.log('21 numara degisti   ', await ord(), '|', JSON.stringify(u3), '| ad:', await js(`document.querySelector('#tyName').value`));
        beklenen('yeni siparis okununca urunler degismedi', u3 && u3.length === 1 && /^Kadıköy/.test(u3[0].urun || ''), u3);
        beklenen('kendiliginden gelen alici adi yeni siparise gore degismedi', (await js(`document.querySelector('#tyName').value`)) === 'Kaan Yıldız');
        beklenen('numara degisince yeni siparisin mesaji gelmedi', await bekle(async () => (await mesaj()) === 'isim: Kaan\nnumara: 7', 8000, 200), await mesaj());
        // "Ürünleri temizle"
        await yaz('#tyNo', '10666000998'); await okundu(/sipariş bulunamadı/);
        beklenen('baska numaraya gecince onceki siparisin mesaji / not dugmesi kaldi', (await mesaj()) === '' && (await gizli('#tyMsgSrc')) && (await gizli('#tyNoteOpen')) && (await js(`document.querySelector('#tyNoteOpen').dataset.url`)) === '', [await mesaj(), await metin('#tyMsgSrc'), await js(`document.querySelector('#tyNoteOpen').dataset.url`)]);
        await tikla('#tyOrd [data-tyord="clear"]'); await sleep(200);
        const u4 = await urunler();
        beklenen('"Ürünleri temizle" urunleri bosaltmadi', u4 && u4.length === 1 && !u4[0].urun && !u4[0].q && (await js(`TYD.appliedNo`)) === 0, u4);

        // 21b) yapistirilan kisisellestirme notu: isim ve numara alanlara yazilir; personelin degistirdigi alana dokunulmaz; cok kisilik not okunmaz
        { await yeni(); await yaz('#tyMsg', 'Poyraz 04'); await sleep(400);   // not, siparis okunmadan once yapistirildi: urun gelince alanlar dolar
          await yaz('#tyNo', '10666000105'); await okundu(/Trendyol’dan okundu/); await cozuldu(1);
          const alan = (id) => js(`(() => { const el = document.querySelector('[data-tyf$="|${id}"]'); return el ? JSON.stringify([el.value, el.closest('.ty-f').classList.contains('auto')]) : 'null'; })()`).then(JSON.parse);
          const ikisi = async () => JSON.stringify([await alan('layer-462046'), await alan('layer-353418')]);
          beklenen('not dugmesi canli paketin numarasiyla acilmiyor', !(await gizli('#tyNoteOpen')) && (await js(`document.querySelector('#tyNoteOpen').dataset.url`)) === 'https://partner.trendyol.com/questions/orders?packageNumber=9006', await js(`document.querySelector('#tyNoteOpen').dataset.url`));
          beklenen('elle yapistirilan not siparis okununca silindi', (await js(`document.querySelector('#tyMsg').value`)) === 'Poyraz 04');
          beklenen('yapistirilan nottan isim / numara yazilmadi', await bekle(async () => (await ikisi()) === '[["Poyraz",true],["04",true]]', 5000, 150), await ikisi());
          await shot('t21b-nottan-doldurma');
          // personel ismi duzeltir: isaret kalkar; not degisince yalnizca nottan gelmis alan degisir
          await yaz('[data-tyf$="|layer-462046"]', 'POYRAZ'); await sleep(150);
          beklenen('elle degistirilen alanda isaret kaldi', (await ikisi()) === '[["POYRAZ",false],["04",true]]', await ikisi());
          await yaz('#tyMsg', 'isim: Deniz numara: 9');
          beklenen('not degisince: elle yazilan isim korunmadi / numara guncellenmedi', await bekle(async () => (await ikisi()) === '[["POYRAZ",false],["9",true]]', 5000, 150), await ikisi());
          await yaz('#tyMsg', 'Çocuk 12 numara isim EFE Baba 08 numara isim HAKAN'); await sleep(600);
          beklenen('cok kisilik nottan alan dolduruldu', (await ikisi()) === '[["POYRAZ",false],["9",true]]', await ikisi());
          // siparise ikinci urun eklenince notun hangi urune ait oldugu belli olmaz: alanlara yazilmaz
          await tikla('#tyAdd'); await sleep(300);
          await yaz('#tyMsg', 'isim: Can numara: 4'); await sleep(600);
          beklenen('iki urunlu sipariste nottan dolduruldu', (await js(`TYD.items.length`)) === 2 && (await ikisi()) === '[["POYRAZ",false],["9",true]]', [await js(`TYD.items.length`), await ikisi()]);
          await js(`closeTy()`); }

        // 22) iptal edilmis / odeme onayi bekleyen / bolunmus paket
        await yeni(); await yaz('#tyNo', '10666000103'); await okundu(/iptal edilmiş/);
        console.log('22 iptal            ', await ord(), '|', JSON.stringify(await urunler()));
        beklenen('iptal siparis uyarisi', /İptal edildi/.test(await ord()) && /Basmayın/.test(await ord()), await ord());
        beklenen('iptal sipariste urun dolduruldu', (await urunler()).every((x) => !x.urun && !x.q), await urunler());
        await shot('t22-iptal');
        await yeni(); await yaz('#tyNo', '10666000104'); await okundu(/ödemeyi henüz onaylamadı/); await cozuldu(1);
        beklenen('odeme bekleyen siparis uyarisi', /Ödeme onayı bekleniyor/.test(await ord()), await ord());
        // odemesi onaylanmamis siparis: ilk basista durur, ikinci basista olusturulur
        await yaz('[data-tyf$="|layer-462046"]', 'Mert'); await yaz('[data-tyf$="|layer-353418"]', '9');
        const uretim22 = uretim().length;
        await tikla('#tySave'); await sleep(300);
        beklenen('odemesi onaylanmamis siparis ilk basista olusturuldu', /ödemesini henüz onaylamadı.*bir kez daha basın/.test(await metin('#tyErr')) && !(await gizli('#tyBg')) && uretim().length === uretim22, await metin('#tyErr'));
        await tikla('#tySave');
        beklenen('ikinci basista olusturulmadi', await bekle(() => gizli('#tyBg'), 12000, 200) && uretim().length === uretim22 + 1, await metin('#tyErr'));
        await yeni(); await yaz('#tyNo', '10666000105'); await okundu(/Trendyol’dan okundu/); const u5 = await cozuldu(1);
        console.log('   bolunmus paket   ', await ord(), '|', JSON.stringify(u5));
        beklenen('bolunmus pakette yalnizca canli urun gelmeli', u5 && u5.length === 1 && /^Kadıköy/.test(u5[0].urun || '') && /Bölünen Paket · 1 ürün · Yeni/.test(await ord()), [u5, await ord()]);

        // 23) elle secilmis urune dokunulmaz; "Ürünleri Trendyol’dan doldur" ile degisir. Enter formu gondermez, okur
        await yeni();
        await yaz('.ty-q', 'sarı lacivert baba 1 çocuk'); await bekle(() => js(`document.querySelectorAll('.ty-res').length`), 8000, 200); await tikla('.ty-res');
        await bekle(() => js(`!!document.querySelector('[data-tytpl]')`), 8000, 200);
        await yaz('#tyName', 'Elle Yazılan Ad'); await yaz('#tyMsg', 'elle yazdım: Efe 4');
        await js(`(() => { const el = document.querySelector('#tyNo'); el.value = '10666000101'; el.focus(); })()`);
        const kayitOnce3 = (await liste()).rows.length;
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
        beklenen('Enter siparisi okumadi', await okundu(/Kaan Yıldız/), await ord());
        const u6 = await urunler();
        console.log('23 elle secilmis    ', await ord(), '|', JSON.stringify(u6), '| hata:', await metin('#tyErr'));
        beklenen('Enter formu gonderdi', (await gizli('#tyErr')) && !(await gizli('#tyBg')) && (await liste()).rows.length === kayitOnce3, await metin('#tyErr'));
        beklenen('elle yazilan alici adi degistirildi', (await js(`document.querySelector('#tyName').value`)) === 'Elle Yazılan Ad', await js(`document.querySelector('#tyName').value`));
        beklenen('elle yazilan mesaj degistirildi / bulunan mesaj gosterilmedi', await bekle(async () => !(await gizli('#tyMsgSrc')), 8000, 200) && (await mesaj()) === 'elle yazdım: Efe 4' && /Bu müşterinin Trendyol’da 1 mesajı var .*“isim: Kaan \/ numara: 7”/.test(await metin('#tyMsgSrc')), [await mesaj(), await metin('#tyMsgSrc')]);
        beklenen('elle secilen urun degistirildi', u6 && u6.length === 1 && /^Sarı Lacivert Baba ve 1 Çocuk/.test(u6[0].urun || ''), u6);
        beklenen('"Ürünleri Trendyol’dan doldur" dugmesi yok', (await js(`!!document.querySelector('#tyOrd [data-tyord="fill"]')`)) === true, await ord());
        await tikla('#tyOrd [data-tyord="fill"]'); const u7 = await cozuldu(1);
        beklenen('doldur dugmesi urunleri degistirmedi', u7 && /^Kadıköy/.test(u7[0].urun || '') && (await js(`!document.querySelector('#tyOrd [data-tyord="fill"]')`)) === true, u7);

        // 24) duzeltme penceresinde Trendyol'a istek gitmez; Trendyol yanit vermezse pencere yine kullanilir
        const n24 = TYAPI.calls.length;
        await js(`closeTy(); openTy(10666000101)`); await sleep(1500);
        beklenen('duzeltme penceresinde Trendyol’a istek gitti', TYAPI.calls.length === n24 && (await gizli('#tyOrd')), [TYAPI.calls.length - n24, await ord()]);
        process.env.H_TYQNADOWN = '1';
        { const q0 = TYAPI.qnaCalls.length;
          await yeni(); await yaz('#tyNo', '10666000101'); await okundu(/Kaan Yıldız/); await cozuldu(1);
          await bekle(() => TYAPI.qnaCalls.length > q0, 8000, 150); await sleep(500);
          beklenen('soru servisi yanit vermeyince pencere bozuldu', TYAPI.qnaCalls.length === q0 + 1 && (await mesaj()) === '' && (await gizli('#tyMsgSrc')) && (await gizli('#tyErr')) && /Trendyol’dan okundu/.test(await ord()), [TYAPI.qnaCalls.length - q0, await mesaj(), await metin('#tyErr'), await ord()]); }
        delete process.env.H_TYQNADOWN;
        process.env.H_TYDOWN = '1';
        await yeni(); await yaz('#tyNo', '10666000101');
        beklenen('Trendyol yanit vermeyince ileti yok', await okundu(/Trendyol yanıt vermedi \(HTTP 503: bakim\)/), await ord());
        await yaz('.ty-q', 'sarı lacivert baba 1 çocuk');
        beklenen('Trendyol yanit vermezken urun aranamadi', (await bekle(() => js(`document.querySelectorAll('.ty-res').length`), 8000, 200)) >= 1);
        delete process.env.H_TYDOWN;
        await js(`closeTy()`);

        // 24b) Paketleme: fisi yazdirilmamis Trendyol siparisinde fis paketlemede cikar ve siparis paketlenir
        { await yeni(); await yaz('#tyNo', '10666000105'); await okundu(/Trendyol’dan okundu/); await cozuldu(1);
          await yaz('[data-tyf$="|layer-462046"]', 'Efe'); await yaz('[data-tyf$="|layer-353418"]', '4');
          await tikla('#tySave');
          beklenen('bolunmus paket siparisi kaydedilmedi', await bekle(() => gizli('#tyBg'), 12000, 200), await metin('#tyErr'));
          const TN5 = String(7330000000000000 + 9006), fis0 = PRINTED.length, lc0 = TYAPI.labelCalls.length;
          await js(`setView('pack')`); await sleep(900); await submit('10666000105', 2200);
          const btn5 = await metin('.pk-go span'), sub5 = await metin('.pk-actsub');
          beklenen('paketlemede fisi yazdirilmamis Trendyol siparisi', btn5 === 'Fişi yazdır ve paketle' && /Trendyol · hazır kargo etiketi/.test(sub5), [btn5, sub5]);
          beklenen('paketleme karti basligi fisin buradan ciktigini soylemiyor', /Enter’a basınca kargo fişi yazdırılır/.test(await metin('.pk-bt')) && /Hazır etiket buradan yazdırılır/.test(await metin('.pk-side')) && !/panelinden/.test(await metin('#pkCard')), await metin('.pk-bt'));
          await shot('t24b-paketleme-trendyol');
          await js(`pkGo()`);
          const ok5 = await bekle(async () => { const s = JSON.parse(await state()); return s && s.done ? s : null; }, 20000, 300);
          console.log('24b paketleme fisi  ', JSON.stringify(ok5 || JSON.parse(await state())), '| yazdirilan:', PRINTED.slice(fis0).join(','), '|', TYAPI.labelCalls.slice(lc0).join(', '));
          beklenen('Trendyol fisi paketlemede yazdirilmadi', !!ok5 && PRINTED.length === fis0 + 1 && /ZJ-9210/.test(PRINTED[PRINTED.length - 1]), [ok5, PRINTED.slice(fis0)]);
          beklenen('paketlemede yazdirilan fis isaretlenmedi / siparis paketlenmedi', !!(st().labelsPrinted || {})['trendyol:10666000105'] && !!(st().packed || {})['10666000105'], [Object.keys(st().labelsPrinted || {}).filter((k) => /trendyol/.test(k)), Object.keys(st().packed || {})]);
          beklenen('paketlemede etiket yanlis gonderiden istendi (iptal / eski paket)', JSON.stringify(TYAPI.labelCalls.slice(lc0)) === JSON.stringify(['GET ' + TN5, 'POST ' + TN5, 'GET ' + TN5]), TYAPI.labelCalls.slice(lc0));
          await js(`pkClose()`); await sleep(300);
          // odemesi onaylanmamis siparis: fis yazdirilmaz, siparis paketlenmez; ekranda ne yapilacagi yazar
          const fis1 = PRINTED.length;
          await submit('10666000104', 2200); await tikla('[data-pkcolor]'); await sleep(400);   // beyaz cerceve: once renk onaylanir
          await js(`pkGo()`);
          const e4 = await bekle(async () => { const a = await js(`JSON.stringify(PK && PK.alert)`); return a && a !== 'null' ? JSON.parse(a) : null; }, 15000, 300);
          console.log('    odeme bekleyen  ', JSON.stringify(e4), '|', await state());
          beklenen('odemesi onaylanmamis sipariste fis yazdirildi / paketlendi', !!e4 && e4.title === 'Kargo fişi hazırlanamadı' && /ödemeyi henüz onaylamadı; kargo fişi hazırlanamaz\. Paket işaretlenmedi\.$/.test(e4.text) && !/Açılan pencereden|Fiş yazdırmadan/.test(e4.text)
            && PRINTED.length === fis1 && !(st().packed || {})['10666000104'] && !BrowserWindow.getAllWindows().some((w) => /labels\.html/.test(w.webContents.getURL())),
            [e4, PRINTED.length - fis1, !!(st().packed || {})['10666000104'], BrowserWindow.getAllWindows().map((w) => w.webContents.getURL().split('/').pop())]);
          await shot('t24c-fis-hazirlanamadi');
          // Trendyol hazir etiket vermiyorsa (ornegin kargoyu satici oduyorsa): fis panelden yazdirilir, "Fiş yazdırmadan paketle" onerilir
          const p4 = TY_ORDERS[10666000104][0], eski4 = JSON.stringify(p4);
          const dene = async () => { await js(`PK.alert = null; pkGo()`); return bekle(async () => { const a = await js(`JSON.stringify(PK && !PK.busy && PK.alert)`); return a && a !== 'null' && a !== 'false' ? JSON.parse(a) : null; }, 15000, 300); };
          p4.status = p4.shipmentPackageStatus = 'Created'; process.env.H_TYNOLABEL = '1';
          const e5 = await dene(); delete process.env.H_TYNOLABEL;
          beklenen('etiket verilmeyince paketleme iletisi', !!e5 && /hazır etiket vermedi/.test(e5.text) && /Paket işaretlenmedi\. Fişi Trendyol panelinden yazdırdıysanız “Fiş yazdırmadan paketle”ye basın\.$/.test(e5.text) && !(st().packed || {})['10666000104'], e5);
          // onaydan sonra Trendyol'da iptal edilen siparis: fis yazdirilmaz, gonderilmemesi soylenir
          p4.status = p4.shipmentPackageStatus = 'Cancelled'; for (const l of p4.lines) l.orderLineItemStatusName = 'Cancelled';
          const e6 = await dene();
          console.log('    etiket yok/iptal', JSON.stringify(e5 && e5.text.slice(0, 90)), '|', JSON.stringify(e6 && e6.text));
          beklenen('iptal edilen sipariste paketleme iletisi', !!e6 && /iptal edilmiş; kargo fişi yazdırılmaz\. Paket işaretlenmedi\. Bu siparişi göndermeyin\.$/.test(e6.text) && !/Fiş yazdırmadan paketle/.test(e6.text) && PRINTED.length === fis1 && !(st().packed || {})['10666000104'], e6);
          Object.assign(p4, JSON.parse(eski4));
          await js(`pkClose()`); }

        // 25) API bilgileri hicbir yere yazilmadi mi (gunluk, durum dosyalari, arayuz); kisisel bilgi arayuze gecmedi mi
        const logs = JSON.stringify(JSON.parse(await js(`window.api.init().then((d) => JSON.stringify(d.logs))`)));
        const dosyalar = fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8') + fs.readFileSync(path.join(ROOT, 'BASKI', '.tuhalf', 'ortak-durum.json'), 'utf8');
        const B64 = Buffer.from(TYAPI.key + ':' + TYAPI.secret).toString('base64');
        beklenen('API bilgisi gunlukte / durum dosyasinda', ![TYAPI.key, TYAPI.secret, B64].some((x) => logs.includes(x) || dosyalar.includes(x)));
        const sip = JSON.stringify(JSON.parse(await js(`window.api.tyOrder('10666000101').then((x) => JSON.stringify(x))`)));
        beklenen('adres / telefon / e-posta arayuze gecti', !/Gizli Mah|0555|gizli@|11111111111|Hesap|880101/.test(sip) && /Kaan Yıldız/.test(sip), sip.slice(0, 200));
        { const ms = JSON.parse(await js(`window.api.tyMessages('10666000101').then((x) => JSON.stringify(x))`)), mj = JSON.stringify(ms), gk = JSON.stringify(JSON.parse(await js(`window.api.tyList().then((x) => JSON.stringify(x.inbox))`)));
          beklenen('mesajlar: yalnizca metin, tarih ve urun adi', ms.list.length === 2 && ms.list.every((m) => JSON.stringify(Object.keys(m).sort()) === '["at","product","text"]') && !/880101|880999|K\*\*\*|kargo ucreti/.test(mj), mj);
          beklenen('musteri numarasi gunlukte / durum dosyasinda / gelen kutusunda', !/8801\d\d/.test(logs) && !/8801\d\d/.test(dosyalar) && !/8801\d\d|Gizli Mah|0555|gizli@/.test(gk), [/8801\d\d/.test(logs), /8801\d\d/.test(dosyalar), gk.slice(0, 200)]); }
        beklenen('adres / telefon durum dosyasina yazildi', !/Gizli Mah|05551112233|gizli@ornek/.test(dosyalar));
        beklenen('Trendyol’a etiket talebi disinda yazma istegi gitti', TYAPI.calls.every((c) => c.redirect === 'manual' && (c.method === 'GET' || (c.method === 'POST' && /\/common-label\/\d+$/.test(c.path)))), TYAPI.calls.filter((c) => c.method !== 'GET').map((c) => c.method + ' ' + c.path));
        beklenen('Trendyol disinda bir adrese API istegi', !calls.some((c) => /trendyol/i.test(c) && !/^(GET|POST) apigw\.trendyol\.com\/integration\/(order\/sellers|sellers|qna\/sellers)\//.test(c)), calls.filter((c) => /trendyol/i.test(c)).slice(0, 3));
        console.log('25 Trendyol istekleri:', TYAPI.calls.length);
      };
      if (process.env.H_NOTOKEN === '1') {
        // Token girilmemis: kurulum kutusu gorunur, kayit yapilamaz
        await js(`setView('trendyol')`); await sleep(900);
        beklenen('token yokken kurulum kutusu gizli', !(await gizli('#tySetup')));
        const r = JSON.parse(await js(`window.api.tySave({ no: '${NO}', items: [] }).then((x) => JSON.stringify(x))`));
        beklenen('token yokken kayit yapildi', !!r.error && /Teeinblue bağlı değil/.test(r.error), r);
        const t = JSON.parse(await js(`window.api.tyTest('').then((x) => JSON.stringify(x))`));
        beklenen('token yokken baglanti denemesi', !!t.error, t);
        beklenen('token yokken Teeinblue cagrildi', TIB.tools.length === 0, TIB.tools.length);
        await shot('t0-token-yok');
        console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
        return app.exit(0);
      }

      if (process.env.H_FROM === 'api') { await apiAdimlari(); console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok'); return app.exit(0); }
      // 0) Baglanti denemesi + bos ekran
      { const ok = JSON.parse(await js(`window.api.tyTest('').then((x) => JSON.stringify(x))`)), bad = JSON.parse(await js(`window.api.tyTest('yanlis-token').then((x) => JSON.stringify(x))`));
        console.log('0 baglanti          ', JSON.stringify(ok), '|', JSON.stringify(bad));
        beklenen('baglanti denemesi', ok.ok && ok.total === TIB_CAMPS.length, ok);
        beklenen('yanlis token kabul edildi', !!bad.error && /token/i.test(bad.error) && !/yanlis-token/.test(JSON.stringify(bad)), bad); }
      await js(`setView('trendyol')`); await sleep(900);
      beklenen('token varken kurulum kutusu gorunuyor', await gizli('#tySetup'));
      await shot('t0-bos');

      // 1) Yeni siparis: urun arama, ebat / cerceve, sablon, alanlar
      await tikla('#btnTyNew'); await sleep(300);
      await yaz('#tyNo', String(NO)); await yaz('#tyName', 'Ahmet Yılmaz'); await yaz('#tyMsg', 'baba ahmet 10 numara, çocuk ali 8 numara olsun');
      await yaz('.ty-q', 'sarı lacivert baba 1 çocuk');
      const kac = await bekle(() => js(`document.querySelectorAll('.ty-res').length`), 8000, 200);
      beklenen('urun arama sonuc vermedi', kac >= 1, kac);
      beklenen('ilk sonuc yanlis urun', /^Sarı Lacivert Baba ve 1 Çocuk/.test(await metin('.ty-res')), await metin('.ty-res'));
      await shot('t1-arama');
      await tikla('.ty-res');
      beklenen('urun acilmadi', await bekle(() => js(`!!document.querySelector('[data-tytpl]')`), 8000, 200));
      await tikla('[data-tysize$="|50x70"]'); await tikla('[data-tycolor$="|Siyah"]');
      await tikla('#tySave'); await sleep(250);
      beklenen('sablon secilmeden kaydedildi', /Aile ve çocuk seçimi/.test(await metin('#tyErr')) && !(await gizli('#tyBg')), await metin('#tyErr'));
      await sec('[data-tytpl]', 'template-523266'); await sleep(150);
      await yaz('[data-tyf$="|layer-k1"]', 'Ahmet');
      // yanlis sablon secildi: dogrusuna gecince ayni adli alana yazilan tasinir
      await sec('[data-tytpl]', 'template-125253'); await sleep(150);
      beklenen('sablon degisince ayni adli alan tasinmadi', (await js(`document.querySelector('[data-tyf$="|layer-374969"]').value`)) === 'Ahmet');
      beklenen('atki yazisi varsayilanla dolmadi', (await js(`document.querySelector('[data-tyf$="|layer-810183"]').value`)) === SCARF);
      await tikla('#tySave'); await sleep(250);
      beklenen('zorunlu alan bosken kaydedildi', /Baba numarası/.test(await metin('#tyErr')), await metin('#tyErr'));
      await yaz('[data-tyf$="|layer-506421"]', '10'); await yaz('[data-tyf$="|layer-817305"]', 'Ali'); await yaz('[data-tyf$="|layer-394607"]', '8');
      await shot('t2-pencere');
      await tikla('#tySave');
      beklenen('kayit sonrasi pencere kapanmadi', await bekle(() => gizli('#tyBg'), 12000, 200), await metin('#tyErr'));
      { const g = uretim();
        console.log('1 uretim istegi     ', JSON.stringify(g[0] && g[0].args));
        beklenen('uretim istegi sayisi', g.length === 1, g.length);
        beklenen('uretim istegi icerigi', g[0] && JSON.stringify(g[0].args) === JSON.stringify({ campaign_id: 1087194, customization_data: { 'layer-374969': 'Ahmet', 'layer-506421': '10', 'layer-817305': 'Ali', 'layer-394607': '8', 'layer-810183': SCARF }, variant_id: 7620302, templates: { 1510093: 'template-125253' } }), g[0] && g[0].args); }
      const f1 = path.join(dp, '50x70', `${NO}-50x70-Siyah.png`);
      const r1 = await bekle(async () => { const r = await kayit(NO); return r && r.items[0].state === 'sirada' ? r : null; }, 30000);
      console.log('2 dosya hazir       ', JSON.stringify(r1 && { ad: r1.name, durum: r1.items.map((i) => i.state), dosya: r1.items.map((i) => i.fileName) }), '| klasorde:', fs.existsSync(f1));
      beklenen('baski dosyasi dogru klasore dogru adla inmedi', !!r1 && fs.existsSync(f1), fs.readdirSync(path.join(dp, '50x70')).filter((x) => /^1077/.test(x)));
      beklenen('kayittaki bilgiler', r1 && r1.name === 'Ahmet Yılmaz' && r1.msg.includes('ali 8') && r1.items[0].lines.some((l) => l[0] === 'Baba ismi' && l[1] === 'Ahmet') && r1.items[0].tname === 'Baba + 1 Çocuk · Erkek', r1);
      await js(`loadTy()`); await sleep(1200); await shot('t3-hazir');
      const m1 = md5(f1);
      { const p = await plan(); beklenen('dosya dizilecek tasarimlara girmedi', p.nos.includes(NO), p); }
      // ayni numara ikinci kez eklenemez
      { const r = JSON.parse(await js(`window.api.tySave({ no: '${NO}', name: 'x', items: [] }).then((x) => JSON.stringify(x))`)); beklenen('ayni numara ikinci kez eklendi', r.exists && /kayıt var/.test(r.error), r); }
      // Shopify siparis numarasi (7 rakamdan kisa) Trendyol numarasi sayilmaz
      { const r = JSON.parse(await js(`window.api.tySave({ no: '3301', name: 'x', items: [] }).then((x) => JSON.stringify(x))`)); beklenen('kisa numara kabul edildi', !!r.error && r.field === 'no', r); }

      // 2) Duzeltme: yeni dosya gelene kadar eski dosya dizilmez, paketlenmez; gelince degisir
      await tikla(`[data-tyedit="${NO}"]`);
      beklenen('duzeltme penceresi dolmadi', await bekle(() => js(`!!document.querySelector('[data-tyf$="|layer-817305"]') && document.querySelector('[data-tyf$="|layer-817305"]').value === 'Ali'`), 8000, 200));
      beklenen('duzeltmede numara degistirilebiliyor', await js(`document.querySelector('#tyNo').disabled && document.querySelector('#tyNo').value === '${NO}'`));
      beklenen('duzeltmede ebat / cerceve / sablon secili gelmedi', await js(`!!document.querySelector('[data-tysize$="|50x70"].on') && !!document.querySelector('[data-tycolor$="|Siyah"].on') && document.querySelector('[data-tytpl]').value === 'template-125253'`));
      await yaz('[data-tyf$="|layer-817305"]', 'Ali Kemal');
      await shot('t4-duzelt');
      await tikla('#tySave');
      beklenen('duzeltme kaydedilmedi', await bekle(() => gizli('#tyBg'), 12000, 200), await metin('#tyErr'));
      await sleep(1500);
      { const r = await kayit(NO), p = await plan();
        console.log('3 duzeltme suruyor  ', JSON.stringify(r && r.items.map((i) => i.state)), '| plan:', JSON.stringify(p));
        beklenen('duzeltme surerken durum', r && r.items[0].state === 'bekliyor', r && r.items);
        beklenen('duzeltme surerken eski dosya dizilecekler arasinda', !p.nos.includes(NO) && p.held.some((h) => h[0] === NO && /Trendyol/.test(h[1])), p);
        await js(`loadTy()`); await sleep(900); await shot('t5-hazirlaniyor');
        await js(`setView('pack')`); await sleep(800); await submit(String(NO), 1800);
        const s = JSON.parse(await state());
        console.log('  paketleme         ', JSON.stringify(s));
        beklenen('duzeltme surerken paketleme durmadi', s && /stop/.test(s.st) && /düzeltiliyor/.test(s.title || ''), s);
        await shot('t6-paketleme-duzeltiliyor'); await js(`pkClose()`); }
      const r2 = await bekle(async () => { const r = await kayit(NO); return r && r.items[0].state === 'sirada' ? r : null; }, 45000);
      { const p = await plan();
        console.log('4 duzeltme bitti    ', JSON.stringify(r2 && r2.items.map((i) => [i.state, i.lines.find((l) => /çocuğun ismi/.test(l[0]))])), '| dosya degisti:', fs.existsSync(f1) && md5(f1) !== m1, '| uretim:', uretim().length);
        beklenen('duzeltilen dosya gelmedi', !!r2);
        beklenen('duzeltilen dosyanin icerigi ayni kaldi', fs.existsSync(f1) && md5(f1) !== m1);
        beklenen('duzeltme sonrasi ikinci kopya olustu', fs.readdirSync(path.join(dp, '50x70')).filter((x) => x.startsWith(String(NO))).length === 1, fs.readdirSync(path.join(dp, '50x70')).filter((x) => x.startsWith(String(NO))));
        beklenen('duzeltme sonrasi dizilecekler arasina donmedi', p.nos.includes(NO) && !p.held.some((h) => h[0] === NO), p);
        beklenen('duzeltme icin tek uretim istegi', uretim().length === 2, uretim().length); }
      // duzeltilen hali basilmadan eldeki (eski) baski paketlenmez
      await js(`setView('pack')`); await sleep(600); await submit(String(NO), 1800);
      { const s = JSON.parse(await state()); console.log('5 basilmadan paket  ', JSON.stringify(s)); beklenen('duzeltilen hali basilmadan paketleme durmadi', s && /stop/.test(s.st) && /basılmadı/.test(s.title || ''), s); await js(`pkClose()`); }
      // yalnizca musteri adi degisirse dosya yeniden uretilmez
      { const g0 = uretim().length;
        await js(`setView('trendyol')`); await sleep(500); await tikla(`[data-tyedit="${NO}"]`);
        await bekle(() => js(`!!document.querySelector('[data-tyf$="|layer-817305"]')`), 8000, 200);
        await yaz('#tyName', 'Ahmet Yılmaz (iş)'); await tikla('#tySave'); await bekle(() => gizli('#tyBg'), 12000, 200); await sleep(800);
        const r = await kayit(NO);
        beklenen('yalnizca ad degisince dosya yeniden uretildi', uretim().length === g0 && r.name === 'Ahmet Yılmaz (iş)' && r.items[0].state === 'sirada', { n: uretim().length, r }); }

      // 3) Basildi -> paketleme: Trendyol karti, fissiz paketlendi
      { const dz = path.join(dp, '50x70', '_Dizildi'); fs.renameSync(f1, path.join(dz, path.basename(f1)));
        const sh = path.join(dp, '_Sayfalar', 'Sayfa-09-4600S');
        fs.writeFileSync(sh + '.psd', '8BPS');
        fs.writeFileSync(sh + '.json', JSON.stringify({ title: 'Sayfa-09-4600S', printer: 'b', printerName: 'Canon 4600S', widthMm: 1117.6, lengthMm: 720, created: Date.now() + 1000,
          items: [{ name: `${NO}-50x70-Siyah`, fileName: `${NO}-50x70-Siyah.png`, order: NO, size: '50x70', color: 'Siyah', xMm: 3, yMm: 3, wMm: 500, hMm: 700 }] }));
        await sleep(1200);
        let r = await kayit(NO);
        beklenen('dizilmis dosyanin durumu', r.items[0].state === 'dizildi' && r.items[0].sheets.includes('Sayfa-09-4600S'), r.items[0]);
        await js(`window.api.markPrinted(${JSON.stringify(sh + '.psd')}, true)`); await sleep(900);
        r = await kayit(NO);
        beklenen('basilmis dosyanin durumu', r.items[0].state === 'basildi', r.items[0]);
        const pl = JSON.parse(await js(`window.api.packList(true).then((x) => JSON.stringify(x.waiting.filter((w) => w.no === ${NO})))`));
        beklenen('paketlenecekler listesinde yok', pl.length === 1 && pl[0].ty && pl[0].name === 'Ahmet Yılmaz (iş)', pl);
        await js(`setView('pack')`); await sleep(900); await submit(String(NO), 2000);
        const s = JSON.parse(await state()), btn = await metin('.pk-go span'), chip = await metin('.pk-side .chip.ty');
        console.log('6 paketleme karti   ', JSON.stringify(s), '|', btn, '|', chip, '|', calls.filter((c) => /graphql/.test(c)).length);
        beklenen('paketleme karti hazir degil', s && /ok/.test(s.st) && btn === 'Paketlendi işaretle' && chip === 'Trendyol', { s, btn, chip });
        beklenen('paketleme kartinda musterinin istedigi yok', /ali 8 numara/.test(await metin('.od-note.ty')), await metin('.od-note.ty'));
        await shot('t7-paketleme');
        await js(`pkGo()`); await sleep(1800);
        const s2 = JSON.parse(await state());
        beklenen('Trendyol siparisi paketlenmedi', s2 && s2.done && !!(st().packed || {})[NO] && PRINTED.length === 0, { s2, fis: PRINTED.length });
        await shot('t8-paketlendi'); await js(`pkClose()`); }

      // 4) Yeniden bas (kirik / kayip): paketlenmis siparis tekrar baski olarak siraya girer
      await js(`setView('trendyol')`); await sleep(700); await tikla('#tyFilter [data-f="all"]'); await sleep(300);
      js(`document.querySelector('[data-tyrequeue^="${NO}|"]').click()`);
      beklenen('yeniden bas onayi acilmadi', await onayla(1));
      { const r = await bekle(async () => { const x = await kayit(NO); return x && x.items[0].state === 'sirada' ? x : null; }, 15000), p = await plan();
        console.log('7 yeniden bas       ', JSON.stringify(r && r.items.map((i) => i.state)), JSON.stringify(p));
        beklenen('yeniden bas: dosya siraya girmedi', !!r && fs.existsSync(f1) && p.nos.includes(NO) && p.tekrar.includes(NO), p);
        beklenen('yeniden bas icin yeni uretim istendi', uretim().length === 2, uretim().length); }

      // 5) Oturum kapanmis + uretilemeyen tasarim + yeniden dene + sil
      TIB.session = 'oturum-2';
      { const r = JSON.parse(await js(`window.api.tyProduct(1087200).then((x) => JSON.stringify(x))`));
        beklenen('oturum kapaninca urun okunamadi', !r.error && r.form.templates[0].fields.length === 2 && TIB.inits >= 2, { r: r.error, inits: TIB.inits });
        const s = JSON.parse(await js(`window.api.tySave({ no: '${NO2}', name: 'Zeynep Kaya', msg: '', items: [{ cid: 1087200, vid: 7620299, tid: 'template-624733', qty: 2, values: { 'layer-462046': 'HATA', 'layer-353418': '7' } }] }).then((x) => JSON.stringify(x))`));
        beklenen('ikinci siparis kaydedilmedi', s.ok, s);
        const x = await bekle(async () => { const y = await kayit(NO2); return y && y.items[0].state === 'hata' ? y : null; }, 30000);
        console.log('8 uretilemedi       ', JSON.stringify(x && x.items.map((i) => [i.state, i.error])));
        beklenen('uretilemeyen tasarim hata olarak gorunmedi', !!x && /Font could not be loaded/.test(x.items[0].error), x && x.items);
        await js(`setView('trendyol')`); await sleep(900);
        beklenen('menude hata sayisi', (await metin('[data-count="tyerr"]')) === '1' && !(await gizli('[data-count="tyerr"]')), await metin('[data-count="tyerr"]'));
        await shot('t9-hata');
        const g0 = uretim().length;
        await tikla(`[data-tyretry^="${NO2}|"]`); await sleep(2500);
        beklenen('yeniden dene yeni uretim istemedi', uretim().length === g0 + 1, uretim().length - g0);
        beklenen('cok adetli dosya adi', Ty.stemsOf({ no: NO2, items: [{ size: '30x42', color: 'Siyah', qty: 2 }] })[0] === `${NO2}-30x42-Siyah-2Adet`);
        js(`document.querySelector('[data-tydel="${NO2}"]').click()`);
        beklenen('silme onayi acilmadi', await onayla(1));
        await sleep(1200);
        beklenen('silinen kayit listede', !(await kayit(NO2)) && (st().trendyol || {})[NO2].del === true, (st().trendyol || {})[NO2]); }
      // gunluk sinir dolmus: Teeinblue'nun iletisi + aciklama
      { const s = JSON.parse(await js(`window.api.tySave({ no: '${NO3}', name: '', msg: '', items: [{ cid: 1087200, vid: 7620299, tid: 'template-624733', qty: 1, values: { 'layer-462046': 'SINIR', 'layer-353418': '1' } }] }).then((x) => JSON.stringify(x))`));
        const x = await bekle(async () => { const y = await kayit(NO3); return y && y.items[0].state === 'hata' ? y : null; }, 10000);
        console.log('9 gunluk sinir      ', JSON.stringify(s), JSON.stringify(x && x.items[0].error));
        beklenen('gunluk sinir iletisi', !!x && /limit reached/.test(x.items[0].error) && /03:00/.test(x.items[0].error), x && x.items[0]);
        js(`window.api.tyDelete(${NO3})`); await onayla(1); await sleep(600); }

      // 6) Bu ekrandan hazirlanamayan urun (harita) + kosullu alan + stok koduyla secim
      await js(`setView('trendyol')`); await sleep(500); await tikla('#btnTyNew'); await sleep(300);
      beklenen('harita urunu bulunamadi', await ara('sokak haritası', /^Sokak Haritası/)); await tikla('.ty-res');
      beklenen('harita urunu icin uyari cikmadi', await bekle(() => js(`/hazırlanamıyor/.test((document.querySelector('.ty-fields .note-msg') || {}).textContent || '')`), 8000, 200), await metin('.ty-fields'));
      await shot('t10-harita');
      await tikla('[data-tychange]'); await sleep(200);
      beklenen('takim tasarla urunu bulunamadi', await ara('kendi takımını tasarla', /^Kendi Takımını Tasarla/)); await tikla('.ty-res');
      beklenen('takim tasarla urunu acilmadi', await bekle(() => js(`!!document.querySelector('[data-tyf$="|layer-930865"]')`), 8000, 200));
      { const n = await js(`document.querySelector('[data-tyf$="|layer-930865"]').options.length`);
        beklenen('kalabalik secenek listesi tamamlanmadi', n === 27 || n === 28, n);
        beklenen('kosullu alan baslangicta gorunmuyor', await js(`!!document.querySelector('[data-tyf$="|layer-17603"]')`));
        await sec('[data-tyf$="|layer-930865"]', TEAMS[3].url);
        beklenen('takim secilince takim adi alani gizlenmedi', await bekle(() => js(`!document.querySelector('[data-tyf$="|layer-17603"]')`), 8000, 200));
        beklenen('renk secenekleri', await js(`[...document.querySelector('[data-tyf$="|layer-710053"]').options].some((o) => o.value === '#14213d')`)); }
      await shot('t11-kosullu');
      await tikla('[data-tychange]'); await sleep(200);
      await yaz('.ty-q', 'kgs_1087200_7620303');
      beklenen('stok koduyla urun ve varyant secilmedi', await bekle(() => js(`!!document.querySelector('[data-tysize$="|30x42"].on') && !!document.querySelector('[data-tycolor$="|Beyaz"].on') && /Kadıköy/.test(document.querySelector('.ty-sel span').textContent)`), 8000, 200), await metin('.ty-item'));
      await shot('t12-stok-kodu');
      // Trendyol'daki stok kodu / barkod: urun (magazadaki urun numarasindan), ebat ve cerceve kendiliginden secilir
      { const secili = (ad, ebat, renk) => bekle(() => js(`!!document.querySelector('[data-tysize$="|${ebat}"].on') && !!document.querySelector('[data-tycolor$="|${renk}"].on') && ${ad}.test((document.querySelector('.ty-sel span') || {}).textContent || '')`), 8000, 200);
        // stok koduyla secilen urunde "Degistir": kutu bosalir, ayni urun kendiliginden geri secilmez
        await tikla('[data-tychange]'); await sleep(900);
        beklenen('stok koduyla secilen urun "Degistir"den sonra geri secildi', await js(`!document.querySelector('.ty-sel') && document.querySelector('.ty-q').value === ''`), await metin('.ty-item'));
        await shot('t12a-bos-kutu');
        await yaz('.ty-q', 'TH-8124218507325-SYH-50x70');
        beklenen('Trendyol stok koduyla urun / ebat / cerceve secilmedi', await secili('/^Sarı Lacivert Baba ve 1 Çocuk/', '50x70', 'Siyah'), await metin('.ty-item'));
        await shot('t12b-trendyol-kodu');
        await tikla('[data-tychange]'); await sleep(200);
        await yaz('.ty-q', 'Barkod: THTB8011113889853BYZ3042');
        beklenen('Trendyol barkoduyla urun / ebat / cerceve secilmedi', await secili('/Kadıköy/', '30x42', 'Beyaz'), await metin('.ty-item'));
        // ayni adli iki takim urunu: kod dogru olani secer (ad ile aramada ikisi de cikar)
        await tikla('[data-tychange]'); await sleep(200);
        await yaz('.ty-q', 'th-8124218507326-ntr-50x70');
        beklenen('stok kodu yanlis takimin urununu secti', await secili('/^Sarı Kırmızı Baba ve 1 Çocuk/', '50x70', 'Naturel'), await metin('.ty-item'));
        // cerceve kodu taninmiyorsa urun ve ebat secilir, cerceve elle
        await tikla('[data-tychange]'); await sleep(200);
        await yaz('.ty-q', 'TH-8124218507325-CVZ-30x42');
        beklenen('bilinmeyen cerceve kodunda urun / ebat secilmedi', await bekle(() => js(`!!document.querySelector('[data-tysize$="|30x42"].on') && !document.querySelector('[data-tycolor].on') && /^Sarı Lacivert Baba ve 1 Çocuk/.test((document.querySelector('.ty-sel span') || {}).textContent || '')`), 8000, 200), await metin('.ty-item'));
        // Trendyol siparis ekranindaki urun satiri (ad + model kodu + ebat): urun ve ebat secilir; cerceve elle secilir
        // (addaki "Siyah" takim rengidir). Trendyol'daki adda takim adi yoktur: dogru urunu model kodu belirler.
        await tikla('[data-tychange]'); await sleep(200);
        await yaz('.ty-q', 'Yeşil Siyah Yeni Sezon Forma Arkası İsimli Numaralı Taraftar Çerçeveli Poster Tablo TH-8124218507326, 30 x 42');
        beklenen('Trendyol urun satiriyla urun / ebat secilmedi', await bekle(() => js(`!!document.querySelector('[data-tysize$="|30x42"].on') && !document.querySelector('[data-tycolor].on') && /^Sarı Kırmızı Baba ve 1 Çocuk/.test((document.querySelector('.ty-sel span') || {}).textContent || '')`), 8000, 200), await metin('.ty-item'));
        await shot('t12c-urun-satiri');
        // Teeinblue'da olmayan urunun kodu: ad ile aramaya yonlendirir (rastgele urun onermez)
        await tikla('[data-tychange]'); await sleep(200);
        await yaz('.ty-q', 'TH-7516831121469-SYH-50x70');
        beklenen('taninmayan stok kodunda aciklama yok', await bekle(() => js(`/stok kodunun ürünü Teeinblue’da bulunamadı/.test((document.querySelector('.ty-results') || {}).textContent || '') && !document.querySelector('.ty-res')`), 8000, 200), await metin('.ty-results')); }
      await tikla('#tyCancel'); await sleep(300);

      // 7) Iki urunlu siparis, ebat degisikligi, sayfaya dizilmis tasarimin duzeltilmesi, silme
      { const NO4 = 10777000172;
        const kaydet = async (o) => JSON.parse(await js(`window.api.tySave(${JSON.stringify(o)}).then((x) => JSON.stringify(x))`));
        const hazir = (ms = 40000) => bekle(async () => { const r = await kayit(NO4); return r && r.items.every((i) => i.state === 'sirada' || i.state === 'dizildi') ? r : null; }, ms);
        const k1 = { cid: 1087200, vid: 7620303, tid: 'template-624733', qty: 1, values: { 'layer-462046': 'Mehmet', 'layer-353418': '5' } };
        const k2 = { cid: 1087194, vid: 7620310, tid: 'template-523266', qty: 1, values: { 'layer-k1': 'Mehmet', 'layer-k2': '5', 'layer-k3': 'Elif', 'layer-k4': '7', 'layer-k5': SCARF } };
        let s = await kaydet({ no: String(NO4), name: 'Mehmet Demir', msg: '', items: [k1, k2] });
        beklenen('iki urunlu siparis kaydedilmedi', s.ok && s.needs === 2, s);
        let r = await hazir();
        const a1 = path.join(dp, '30x42', `${NO4}-30x42-Beyaz-Urun-1.png`), a2 = path.join(dp, '50x70', `${NO4}-50x70-Naturel-Urun-2.png`);
        console.log('10 iki urun         ', JSON.stringify(r && r.items.map((i) => [i.state, i.fileName])));
        beklenen('iki urunun dosyalari dogru adla inmedi', !!r && fs.existsSync(a1) && fs.existsSync(a2), fs.readdirSync(path.join(dp, '30x42')).concat(fs.readdirSync(path.join(dp, '50x70'))).filter((x) => x.startsWith(String(NO4))));
        await js(`loadTy()`); await sleep(900);
        beklenen('cok urunlu Trendyol siparisi isaretlenmedi', (await js(`qtyOf(${NO4})`)) === 2, await js(`qtyOf(${NO4})`));
        // ebat degisti (30x42 -> 50x70): eski addaki dosya kalkar, yenisi kendi ebat klasorune iner
        const ids = JSON.parse(await js(`window.api.tyGet(${NO4}).then((x) => JSON.stringify(x.rec.items.map((i) => i.id)))`));
        const g0 = uretim().length;
        s = await kaydet({ no: String(NO4), name: 'Mehmet Demir', msg: '', edit: true, items: [{ ...k1, id: ids[0], vid: 7620304 }, { ...k2, id: ids[1] }] });
        const b1 = path.join(dp, '50x70', `${NO4}-50x70-Beyaz-Urun-1.png`);
        r = await bekle(async () => { const x = await kayit(NO4); return x && x.items.every((i) => i.state === 'sirada') && fs.existsSync(b1) ? x : null; }, 40000);
        console.log('11 ebat degisti     ', JSON.stringify(r && r.items.map((i) => [i.state, i.fileName])), '| eski dosya duruyor:', fs.existsSync(a1), '| uretim:', uretim().length - g0);
        beklenen('ebat degisince yeni dosya inmedi / eski dosya kalkmadi', !!r && fs.existsSync(b1) && !fs.existsSync(a1) && fs.existsSync(a2), { yeni: fs.existsSync(b1), eski: fs.existsSync(a1) });
        beklenen('ebat degisikliginde yalnizca degisen urun yeniden uretilmedi', uretim().length - g0 === 1, uretim().length - g0);
        // ikinci urun bir sayfaya dizilmis ama basilmamis; tasarimi duzeltiliyor
        const dz = path.join(dp, '50x70', '_Dizildi', path.basename(a2)); fs.renameSync(a2, dz);
        const sh = path.join(dp, '_Sayfalar', 'Sayfa-11-4600S');
        fs.writeFileSync(sh + '.psd', '8BPS');
        fs.writeFileSync(sh + '.json', JSON.stringify({ title: 'Sayfa-11-4600S', printer: 'b', printerName: 'Canon 4600S', widthMm: 1117.6, lengthMm: 720, created: Date.now(),
          items: [{ name: path.basename(a2, '.png'), fileName: path.basename(a2), order: NO4, size: '50x70', color: 'Naturel', xMm: 3, yMm: 3, wMm: 500, hMm: 700 }] }));
        const m0 = md5(dz); await sleep(1100);
        s = await kaydet({ no: String(NO4), name: 'Mehmet Demir', msg: '', edit: true, items: [{ ...k1, id: ids[0], vid: 7620304 }, { ...k2, id: ids[1], values: { ...k2.values, 'layer-k3': 'Elif Su' } }] });
        r = await bekle(async () => { const x = await kayit(NO4); return x && x.items[1].state === 'dizildi' && !x.items[1].old && fs.existsSync(dz) && md5(dz) !== m0 ? x : null; }, 40000);
        const sayfa = JSON.parse(await js(`window.api.sheets().then((l) => JSON.stringify((l.find((x) => x.name === 'Sayfa-11-4600S') || {}).stale || null))`));
        console.log('12 sayfadaki duzeltme', JSON.stringify(r && r.items.map((i) => [i.state, i.sheets])), '| sayfa eski:', JSON.stringify(sayfa), '| siraya kopya dustu:', fs.existsSync(a2));
        beklenen('sayfaya dizilmis tasarim yerinde degismedi', !!r && !fs.existsSync(a2));
        beklenen('eski tasarimli sayfa isaretlenmedi (basilabilir)', Array.isArray(sayfa) && sayfa.includes(NO4), sayfa);
        await js(`setView('sheets')`); await sleep(1200); await shot('t13-sayfa-eski');
        await js(`openOrder(${NO4})`); await sleep(1500); await shot('t14-siparis-paneli');
        beklenen('siparis panelinde Trendyol bilgisi yok', /Elif Su/.test(await metin('#odBody')) && /Trendyol/.test(await metin('#odSub')), await metin('#odSub'));
        await js(`closeOrder()`);
        // sil: sirada bekleyen dosya silinir; sayfadaki dosya kalir, siparis "silindi" olarak bekletilir (sayfasi basilmaz)
        js(`window.api.tyDelete(${NO4})`); beklenen('silme onayi acilmadi (2)', await onayla(1));
        const silindi = await bekle(() => !fs.existsSync(b1), 15000);
        const oi = JSON.parse(await js(`window.api.orderInfo(${NO4}).then((x) => JSON.stringify({ hold: x.hold, del: x.trendyol && x.trendyol.deleted }))`));
        console.log('13 silindi          ', JSON.stringify({ siradaki: fs.existsSync(b1), sayfadaki: fs.existsSync(dz) }), JSON.stringify(oi));
        beklenen('silinen siparisin siradaki dosyasi kalkmadi', silindi && fs.existsSync(dz));
        beklenen('silinen siparis bekletilmiyor', oi.del === true && /silindi/.test(oi.hold || ''), oi);
        await js(`setView('pack')`); await sleep(500); await submit(String(NO4), 1800);
        { const st2 = JSON.parse(await state()); beklenen('silinen siparis paketlemede durmadi', st2 && /stop/.test(st2.st) && /silinmiş/.test(st2.title || ''), st2); await js(`pkClose()`); } }

      // Kisayollar, arama, numarayla indirme: Ctrl+8 Trendyol'u acar; pencere acikken kisayol ve barkod okuyucu arkadaki
      // ekrana gitmez; Ctrl+K Trendyol siparisini adiyla bulur; "numarayla indir" Trendyol siparisini Shopify'da aramaz
      { const tus = (keys, o = {}) => js(`(() => { for (const k of ${JSON.stringify(keys)}) document.body.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, ${JSON.stringify(o)}))); return VIEW; })()`);
        await js(`document.querySelector('#drawer').classList.remove('open'); setView('home')`); await sleep(400);
        const v8 = await tus(['8'], { ctrlKey: true }); await sleep(500);
        beklenen('Ctrl+8 Trendyol ekranini acmadi', v8 === 'trendyol', v8);
        await tikla('#btnTyNew'); await sleep(300);
        await js(`document.activeElement && document.activeElement.blur()`);
        const v1 = await tus(['1'], { ctrlKey: true });
        beklenen('pencere acikken Ctrl+1 sayfa degistirdi', v1 === 'trendyol', v1);
        const vs = await tus(['3', '3', '0', '1', 'Enter']); await sleep(400);
        beklenen('pencere acikken okutulan kod Paketleme’ye gitti', vs === 'trendyol' && (await js(`VIEW`)) === 'trendyol' && !(await gizli('#tyBg')), vs);
        await js(`closeTy()`);
        const ilk = (await liste()).rows.find((x) => x.name);
        beklenen('listede adi olan Trendyol siparisi yok', !!ilk);
        if (ilk) {
          await js(`openPalette()`); await sleep(300);
          await yaz('#palInput', ilk.name.split(' ')[0].toLocaleLowerCase('tr')); await sleep(300);
          const pal = await metin('#palList');
          beklenen('Ctrl+K Trendyol siparisini adiyla bulmadi', pal.includes('#' + ilk.no) && /Trendyol ·/.test(pal), pal.slice(0, 200));
          await yaz('#palInput', String(ilk.no)); await sleep(300);
          const pal2 = await metin('#palList');
          beklenen('Ctrl+K Trendyol numarasini bulmadi', pal2.includes('#' + ilk.no) && /Trendyol ·/.test(pal2) && !/Siparişi aç/.test(pal2), pal2.slice(0, 200));
          await js(`closePalette()`);
          // Siparisler ekrani: Trendyol siparisi adsiz / tarihsiz bir satir olarak degil, adi ve "Trendyol" etiketiyle gorunur
          const od = JSON.parse(await js(`window.api.ordersDetail(true, 14).then((x) => JSON.stringify(x.rows.find((o) => o.no === ${ilk.no}) || null))`));
          beklenen('Siparisler: Trendyol siparisinin adi / tarihi yok', !!od && od.ty === true && od.name === ilk.name && !!od.createdAt, od && { ty: od.ty, name: od.name, createdAt: od.createdAt });
          await js(`setView('orders')`);
          const satirHtml = await bekle(() => js(`(() => { const tr = [...document.querySelectorAll('#ordRows tr')].find((x) => x.textContent.includes('#${ilk.no}')); return tr ? tr.textContent.replace(/\\s+/g, ' ') : ''; })()`), 10000, 300);
          beklenen('Siparisler: Trendyol satirinda ad / etiket yok', !!satirHtml && satirHtml.includes(ilk.name) && /Trendyol/.test(satirHtml), satirHtml && satirHtml.slice(0, 200));
          await shot('t16-siparisler');
          const bek = JSON.parse(await js(`JSON.stringify([printState({ no: 1, hold: 'Trendyol: düzeltilen tasarım hazırlanıyor', local: { files: [{ printed: false, sheets: [] }] } }), printState({ no: 1, hold: 'Trendyol siparişi silindi', local: { files: [{ printed: false, sheets: [] }] } }), printState({ no: 1, hold: 'Havale bekleniyor', local: { files: [{ printed: false, sheets: [] }] } })].map((x) => [x.key, x.html.replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim()]))`));
          beklenen('Trendyol bekletmesi "odeme bekleniyor" diye gosterildi', bek[0][0] === 'tyhold' && /Bekletiliyor/.test(bek[0][1]) && !/Ödeme/.test(bek[0][1]) && /Basılmayacak/.test(bek[1][1]) && bek[2][0] === 'hold' && /Ödeme bekleniyor/.test(bek[2][1]), bek);
          const etk = JSON.parse(await js(`JSON.stringify(['Trendyol: düzeltilen tasarım hazırlanıyor', 'Trendyol siparişi silindi', 'Sipariş iptal edildi', 'Ödeme iade edildi', 'Ödeme bekleniyor (havale)'].map(holdLabel))`));
          beklenen('bekletme etiketleri yanlis', JSON.stringify(etk) === JSON.stringify(['Bekletiliyor', 'Basılmayacak', 'Basılmayacak', 'Basılmayacak', 'Ödeme bekleniyor']), etk);
          const bn = JSON.parse(await js(`window.api.byNo('${ilk.no}').then((x) => JSON.stringify(x))`));
          const satir = (bn.rows || [])[0] || {};
          console.log('15 kisayol / arama  ', JSON.stringify({ v8, v1, vs }), '| numarayla indir:', JSON.stringify(satir));
          beklenen('numarayla indir Trendyol siparisini Shopify’da aradi', satir.state === 'hata' && /Trendyol ekranındaki/.test(satir.text || ''), bn);
        } }

      // Tercihler: baglanti denemesi dugmesi; kaydedince token korunur; Teeinblue disinda bir adres kaydedilmez
      { await js(`document.querySelector('#btnTySetup').click()`); await sleep(700);
        await tikla('#btnTyTest');
        beklenen('Tercihler: baglanti denemesi sonucu yazmadi', await bekle(() => js(`/Bağlantı tamam/.test(document.querySelector('#tyTestOut').textContent)`), 8000, 200), await metin('#tyTestOut'));
        await shot('t15-tercihler');
        // Teeinblue'nun guvenlik duvari (Cloudflare) istegi keserse: "token gecersiz" denmez, duvarin kestigi ve Ray ID yazilir
        TIB.block = true; await tikla('#btnTyTest');
        const duvar = await bekle(async () => { const t = await metin('#tyTestOut'); return /güvenlik duvarı \(Cloudflare\)/.test(t) ? t : null; }, 8000, 200);
        beklenen('Cloudflare engeli "token gecersiz" diye gosterildi', !!duvar && /Ray ID: 9d2f0c1a2b3c4d5e-IST/.test(duvar) && /mcp\.teeinblue\.com/.test(duvar) && !/token’ı geçersiz/.test(duvar), await metin('#tyTestOut'));
        await shot('t15b-guvenlik-duvari');
        TIB.block = false;
        // Kutuya Teeinblue panelinin adresi yazilirsa: istek gonderilmez, ne yapilacagi soylenir
        const netOnce = TIB.net.length;
        await yaz('[name="trendyol.tibUrl"]', 'https://portal.teeinblue.com/mcp'); await tikla('#btnTyTest');
        beklenen('Tercihler: panel adresi icin aciklama yok', await bekle(() => js(`/panelinin adresi/.test(document.querySelector('#tyTestOut').textContent)`), 8000, 200), await metin('#tyTestOut'));
        await yaz('[name="trendyol.tibUrl"]', 'https://ornek.invalid/mcp'); await tikla('#btnTyTest');
        beklenen('Tercihler: baska adrese deneme yapildi', await bekle(() => js(`/başka bir adrese gönderilmez/.test(document.querySelector('#tyTestOut').textContent)`), 8000, 200), await metin('#tyTestOut'));
        beklenen('token baska adrese gonderildi', !calls.some((c) => /ornek\.invalid|portal\.teeinblue/.test(c)) && TIB.net.length === netOnce, [calls.filter((c) => /ornek|portal/.test(c)), TIB.net.slice(netOnce)]);
        await tikla('#btnSave'); await sleep(900);
        const c2 = JSON.parse(await js(`window.api.init().then((d) => JSON.stringify(d.config.trendyol))`)), t2 = JSON.parse(await js(`window.api.tyTest('', null).then((x) => JSON.stringify(x))`));
        console.log('14 tercihler        ', JSON.stringify(c2), JSON.stringify(t2));
        beklenen('Teeinblue disinda bir adres kaydedildi', c2.tibUrl === '', c2);
        beklenen('ayarlar kaydedilince token bozuldu', t2.ok === true, t2); }

      // 7) Token hicbir yere yazilmadi mi (gunluk, durum dosyasi, ekrandaki ayar)
      { const cfg = JSON.parse(await js(`window.api.init().then((d) => JSON.stringify(d.config.trendyol))`)), logs = JSON.parse(await js(`window.api.init().then((d) => JSON.stringify(d.logs))`));
        beklenen('token ekrana acik gitti', cfg.tibToken && cfg.tibToken !== 'deneme-token', cfg);
        beklenen('token gunlukte / durum dosyasinda', !/deneme-token/.test(JSON.stringify(logs)) && !/deneme-token/.test(fs.readFileSync(path.join(ROOT, 'ud', 'state.json'), 'utf8')) && !/deneme-token/.test(fs.readFileSync(path.join(ROOT, 'BASKI', '.tuhalf', 'ortak-durum.json'), 'utf8'))); }
      // 8) Dosyalari resetle: Trendyol kayitlari kalir, dosyalar kendiliginden geri inmez; "Yeniden indir" ile gelir
      { await js(`closeOrder(); document.querySelector('#drawer').classList.remove('open'); setView('trendyol')`); await sleep(500);
        const acik = (await liste()).rows.filter((x) => !x.packed || x.tekrar);
        const hedef = acik.find((x) => x.items.some((it) => it.state === 'sirada')) || acik[0];
        beklenen('reset icin acik Trendyol siparisi yok', !!hedef, acik.map((x) => [x.no, x.items.map((it) => it.state)]));
        if (hedef) {
          const uretimOnce = uretim().length, kayitOnce = (await liste()).rows.map((x) => x.no).sort();
          js(`window.api.resetFiles()`);
          const acildi = await bekle(askOpen, 8000, 200), det = await metin('#askDetail');
          beklenen('reset uyarisinda Trendyol bilgisi yok', !!acildi && /Trendyol: \d+ açık siparişin baskı dosyası da silinir/.test(det), det.slice(-220));
          await onayla(1);
          const yok = await bekle(async () => { const x = await kayit(hedef.no); return x && x.items.every((it) => it.state === 'yok') ? x : null; }, 15000);
          await sleep(1500);   // kendiliginden yeniden inmemeli
          const x1 = await kayit(hedef.no), dosyaVar = () => fs.existsSync(path.join(ROOT, 'BASKI')) && fs.readdirSync(path.join(ROOT, 'BASKI'), { recursive: true }).some((f) => String(f).includes(String(hedef.no)) && /\.png$/i.test(String(f)));
          const kayitSonra = (await liste()).rows.map((x) => x.no).sort();
          console.log('16 reset            ', JSON.stringify(x1 && x1.items.map((it) => it.state)), '| dosya:', dosyaVar(), '| yeni uretim:', uretim().length - uretimOnce, '| kayit:', kayitOnce.length, '->', kayitSonra.length);
          beklenen('reset Trendyol kayitlarini sildi', kayitOnce.length > 0 && JSON.stringify(kayitOnce) === JSON.stringify(kayitSonra), [kayitOnce, kayitSonra]);
          beklenen('reset sonrasi Trendyol kaydi kayboldu ya da dosya kendiliginden indi', !!yok && !!x1 && x1.items.every((it) => it.state === 'yok') && !dosyaVar() && uretim().length === uretimOnce, x1 && x1.items.map((it) => it.state));
          await js(`loadTy()`); await sleep(700); await shot('t17-reset-sonrasi');
          beklenen('reset sonrasi "Yeniden indir" dugmesi yok', /Dosya klasörde yok/.test(await metin('#tyList')) && /Yeniden indir/.test(await metin('#tyList')));
          js(`window.api.tyRequeue(${hedef.no}, ${JSON.stringify(x1.items[0].id)}).then((r) => { window.__rq = JSON.stringify(r); })`);
          const a2 = await bekle(askOpen, 8000, 200), baslik = await metin('#askTitle');
          beklenen('eksik dosyada "yeniden indir" sorusu cikmadi', !!a2 && /Dosya yeniden indirilsin mi/.test(baslik), baslik);
          await onayla(1);
          const geldi = await bekle(async () => { const x = await kayit(hedef.no); return x && x.items[0].state === 'sirada' && dosyaVar() ? x : null; }, 20000);
          console.log('17 yeniden indir    ', JSON.stringify(geldi && geldi.items.map((it) => it.state)), await js(`window.__rq || ''`));
          beklenen('"Yeniden indir" dosyayi geri getirmedi', !!geldi, await js(`window.__rq || ''`));
          beklenen('yeniden indirme Teeinblue’da yeni uretim yapti', uretim().length === uretimOnce, uretim().length - uretimOnce);
        } }
      await apiAdimlari();   // 18-25: Trendyol API (siparisi numarasindan okuma)
      beklenen('Teeinblue istegi Node fetch ile gitti (Chromium ag altyapisi kullanilmali)', TIB.node === 0, TIB.node);
      beklenen('teeinblue oturumundan baska bir adrese istek gitti', TIB.net.length > 0 && TIB.net.every((h) => h === 'mcp.teeinblue.com'), [...new Set(TIB.net)]);
      console.log('Teeinblue cagrilari:', TIB.tools.length, JSON.stringify(TIB.tools.reduce((a, x) => { a[x.name] = (a[x.name] || 0) + 1; return a; }, {})), '| oturum:', TIB.inits);
    } catch (e) { console.log('HATA', e && e.stack || e); }
    console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
    return app.exit(0);
  }
  const type = async (text, gap) => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: ch }); win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: ch }); if (gap) await sleep(gap); }
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); };
  try {
    // --- Paketleme: bos ekran + listeler ---
    await js(`setView('pack')`); await sleep(1200);
    await shot('01-bos');
    // --- numara yazildi (okuyucu yok): hazir, Enter bekliyor ---
    await submit('3301'); await log('3301 yazildi'); await shot('02-hazir');
    await js(`pkGo()`); await sleep(1800); await log('3301 Enter'); await shot('03-paketlendi');
    // --- ayni siparis ikinci kez ---
    await submit(Kod.pieceCode(3301, 0, 1, '30x42', 'Siyah')); await log('3301 ikinci kez'); await shot('04-ikinci-kez');
    // --- iptal, sorunlu, havale, yok ---
    await submit(Kod.pieceCode(3304, 0, 1, '30x42', 'Siyah')); await log('3304 iptal'); await shot('05-iptal');
    await submit(Kod.pieceCode(3305, 0, 1, '50x70', 'Siyah')); await log('3305 sorunlu'); await shot('06-sorunlu');
    await submit('3310'); await log('3310 havale'); await shot('07-havale');
    await submit('9999'); await log('9999 yok'); await shot('08-yok');
    await submit('abc'); await log('abc');
    // --- basildiktan sonra degismis ---
    await submit(Kod.pieceCode(3308, 0, 1, '30x42', 'Siyah')); await log('3308 degisti'); await shot('09-degisti');
    // --- siyah disi: renk onayi ---
    await submit(Kod.pieceCode(3302, 0, 1, '50x70', 'Naturel')); await log('3302 naturel'); await shot('10-renk-onayi');
    await submit(Kod.colorCode('BEYAZ'), 500); await log('3302 yanlis kart'); await shot('11-yanlis-renk');
    await submit(Kod.colorCode('NATUREL'), 2200); await log('3302 dogru kart'); await shot('12-renk-tamam');
    // --- cok urunlu ---
    await submit(Kod.pieceCode(3303, 1, 1, '50x70', 'Siyah')); await log('3303 1/2'); await shot('13-cok-urun-1');
    await submit(Kod.pieceCode(3311, 0, 1, '50x70', 'Beyaz')); await log('3303 + baska siparis'); await shot('13b-baska-siparis');
    await submit('8800003301', 500); await log('3303 + takip barkodu'); await shot('13c-taninmadi');
    await submit(Kod.pieceCode(3303, 2, 1, '30x42', 'Beyaz')); await log('3303 2/2'); await shot('14-cok-urun-2');
    await submit(Kod.colorCode('BEYAZ'), 2200); await log('3303 beyaz kart'); await shot('15-cok-urun-tamam');
    // --- kargo alinmamis (ucretli): sormadan almaz ---
    await submit(Kod.pieceCode(3307, 0, 1, '50x70', 'Siyah')); await log('3307 kargo al'); await shot('16-kargo-al');
    // Enter -> satin alma onayi acilir; o sirada okutulan kod onayi kendiliginden vermemeli
    win.focus(); win.webContents.focus();
    js(`pkGo()`); await sleep(1800); await shot('16b-satin-alma-onayi');
    const askOpen = () => js(`!document.querySelector('#askBg').classList.contains('hidden')`);
    console.log('onay penceresi acik:'.padEnd(26), await askOpen());
    await type(Kod.pieceCode(3311, 0, 1, '50x70', 'Beyaz'), 0); await sleep(700);
    console.log('okutma sonrasi hala acik:'.padEnd(26), await askOpen(), '| satin alma cagrisi:', calls.filter((c) => /transactions/.test(c)).length);
    await sleep(500); await type('', 0); await sleep(1500);   // bilerek basilan Enter: onaylar
    console.log('Enter sonrasi acik:'.padEnd(26), await askOpen(), '| satin alma cagrisi:', calls.filter((c) => /transactions/.test(c)).length);
    await sleep(3500); await log('3307 satin alindi'); await shot('16c-satin-alindi');
    { const st = JSON.parse(await state()) || {}; if (!st.done) console.log('HATA satin alma sonrasi paket tamamlanmadi:', JSON.stringify(st), await js(`JSON.stringify(PK && PK.alert)`)); }
    // --- cercevesiz + baskisiz urun ---
    await submit(Kod.pieceCode(3309, 0, 1, '30x42', 'Cercevesiz')); await log('3309 cercevesiz'); await shot('17-cercevesiz');
    // --- 2 adet ---
    await submit(Kod.pieceCode(3312, 0, 1, '30x42', 'Siyah')); await log('3312 1/2 adet'); await shot('18-iki-adet');
    await js(`pkClose()`); await sleep(300);
    // --- listeler ---
    await js(`document.querySelector('.main').scrollTop = 0; PK_TAB = 'waiting'; loadPackList()`); await sleep(900);
    await js(`document.querySelector('#pkTab').scrollIntoView({ block: 'start' })`); await shot('19-liste-bekleyen');
    await js(`PK_TAB = 'shelf'; renderPkList()`); await shot('20-liste-raf');
    await js(`PK_TAB = 'today'; renderPkList()`); await shot('21-liste-bugun');
    // --- diger ekranlar ---
    await js(`setView('home')`); await sleep(1200); await shot('22-bugun');
    // --- okuyucu baska ekranda kullanildi: Paketleme kendiliginden acilir ---
    await js(`document.activeElement && document.activeElement.blur()`);
    win.focus(); win.webContents.focus();
    await type(Kod.pieceCode(3311, 0, 1, '50x70', 'Beyaz'), 0); await sleep(1500);
    console.log('okuyucu (Bugun ekraninda)'.padEnd(26), await js('VIEW'), await state()); await shot('22b-okuyucu-baska-ekran');
    await js(`pkClose(); setView('home')`); await sleep(400); await js(`document.activeElement && document.activeElement.blur()`);
    await type('3311', 150); await sleep(900);
    console.log('elle yavas yazi (Bugun)'.padEnd(26), await js('VIEW'));
    // --- Paketleme ekraninda odak baska yerdeyken okutma ---
    await js(`setView('pack')`); await sleep(500); await js(`document.activeElement && document.activeElement.blur()`);
    await type(Kod.pieceCode(3313, 0, 1, '50x70', 'Ceviz'), 0); await sleep(1500);
    console.log('okuyucu (odak disarida)'.padEnd(26), await state());
    await type('c', 0); await sleep(1800); console.log('C tusu (ceviz onayi)'.padEnd(26), await state()); await shot('22c-ceviz-tamam');
    await js(`pkClose(); setView('home')`); await sleep(600);
    await js(`setView('plan')`); await sleep(1200); await shot('23-baski-sirasi');
    await js(`setView('orders')`); await sleep(2000); await shot('24-siparisler');
    await js(`setView('sheets')`); await sleep(1200); await shot('25-sayfalar');
    // Yazici secimi "Baski al" ekraninda da var: rulosu biten yazici buradan devre disi birakilir, hepsi digerine dizilir
    { const bek = (ad, kosul, ek) => { if (!kosul) console.log('HATA', ad, ek == null ? '' : typeof ek === 'string' ? ek : JSON.stringify(ek)); };
      const pl = async () => JSON.parse(await js(`window.api.plan(true).then((p) => JSON.stringify({ mode: p.mode, pr: p.sheets.map((s) => s.printer), n: p.placed, skipped: p.skipped }))`));
      const seg = (id) => js(`JSON.stringify([...document.querySelectorAll('#${id} button')].map((b) => [b.dataset.pmode, b.textContent, b.classList.contains('active')]))`);
      const p0 = await pl();
      bek('Baski al ekraninda yazici secimi yok', !(await js(`document.querySelector('#pMode2').classList.contains('hidden')`)) && /"b","Sadece Canon 4600S",false/.test(await seg('pModeSeg2')) && /"a","Sadece Canon 2600S",false/.test(await seg('pModeSeg2')) && /"both","İki yazıcıya dağıt",true/.test(await seg('pModeSeg2')), await seg('pModeSeg2'));
      bek('baslangicta iki yaziciya dagitilmiyor', p0.mode === 'both' && p0.pr.includes('a') && p0.pr.includes('b'), p0);
      await js(`document.querySelector('#pModeSeg2 [data-pmode="b"]').click()`); await sleep(1500);
      const p1 = await pl();
      bek('"Sadece 4600S" secilince tasarimlar 4600S icin dizilmedi', p1.mode === 'b' && p1.pr.length > 0 && p1.pr.every((x) => x === 'b') && p1.n === p0.n && !(p1.skipped || []).length, p1);
      bek('secim iki ekranda da gorunmuyor', /"b","Sadece Canon 4600S",true/.test(await seg('pModeSeg2')) && /"b","Sadece Canon 4600S",true/.test(await seg('pModeSeg')) && /Canon 4600S için diziliyor/.test(await js(`document.querySelector('#pModeNote2').textContent`)), [await seg('pModeSeg2'), await seg('pModeSeg')]);
      // basilacak sayfa hic yokken dizme cagrisi bos durum kutusundadir; ustteki kucuk dugme ikinci kez gosterilmez
      bek('dizme cagrisi iki kez gosterildi', (await js(`document.querySelector('#pModeGo').classList.contains('hidden')`)) === true && /dizilmeyi bekliyor/.test(await js(`document.querySelector('#sheets .empty-state').textContent`)));
      bek('secim sonrasi bilgi yok', /tüm ebatlar Canon 4600S için dizilir/.test(await js(`document.querySelector('#toast').textContent`)), await js(`document.querySelector('#toast').textContent`));
      await shot('25a-sadece-4600s');
      await js(`document.querySelector('#sheets .empty-state [data-view="plan"]').click()`); await sleep(900);
      bek('"Tasarimlari dizmeye git" dizme ekranina goturmedi', (await js(`VIEW`)) === 'plan', await js(`VIEW`));
      await shot('25a2-dizme-ekrani');
      await js(`document.querySelector('#pModeSeg [data-pmode="both"]').click()`); await sleep(1500);
      const p2 = await pl();
      bek('"Iki yaziciya dagit"a donulmedi', p2.mode === 'both' && p2.pr.includes('a') && p2.pr.includes('b') && /"both","İki yazıcıya dağıt",true/.test(await seg('pModeSeg2')), p2);
      console.log('yazici secimi'.padEnd(26), JSON.stringify([p0, p1, p2].map((x) => [x.mode, x.pr.join(''), x.n])));
      await js(`setView('sheets')`); await sleep(600); }
    await js(`setView('kargo')`); await sleep(2200); await shot('25b-kargo');
    await js(`setView('sorunlu')`); await sleep(1200); await shot('25c-sorunlu');
    await js(`setView('adres')`); await sleep(1200); await shot('25d-adres');
    await js(`openOrder(3301)`); await sleep(1800); await shot('25e-siparis-detay'); await js(`closeOrder()`); await sleep(300);
    await js(`openDrawer(true); setTimeout(() => gotoPref('set-kod'), 200)`); await sleep(900); await shot('26-tercih-kod');
    await js(`gotoPref('set-pack')`); await sleep(600); await shot('27-tercih-paket');
    await js(`openDrawer(false)`); await sleep(300);
    // --- renk kartlari ---
    await js(`window.api.packCards()`); await sleep(2500);
    const lw = BrowserWindow.getAllWindows().find((w) => /labels\.html/.test(w.webContents.getURL()));
    if (lw) { lw.setSize(1000, 820); await shot('28-renk-kartlari', lw); lw.destroy(); } else console.log('renk kartlari penceresi acilmadi');
  } catch (e) { console.log('HATA', e && e.stack || e); }
  console.log('resimler:', OUT);
  console.log('yazdirilan:', PRINTED.join(', ') || '-');
  console.log('konsol hatalari:', errs.length ? '\n  ' + errs.join('\n  ') : 'yok');
  const uniq = [...new Set(calls.map((c) => c.replace(/\d{4,}/g, 'N')))];
  console.log('ag cagrilari (' + calls.length + '):\n  ' + uniq.slice(0, 40).join('\n  '));
  app.exit(0);
});
