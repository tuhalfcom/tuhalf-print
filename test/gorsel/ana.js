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
// H_SCEN=silinen (Shopify'dan silinmis siparislerin Geliver gonderileri: adres hatalari ve kargo listesi;
//   H_IDFAIL=1: Shopify kimlik sorgusu basarisiz, H_OLDEST=3290: Shopify'da okunabilen en eski siparis #3290).
// Beklenmeyen bir sonuc "HATA ..." satiri olarak yazilir.
const { app, BrowserWindow } = require('electron');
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
const SORUNLU = { 3305: { not: 'İsim yanlış yazılmış, müşteri düzeltme istedi', by: 'Ümit', at: Date.now() - 40 * 60000 } };
const codLabel = (no) => `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:100mm 100mm;margin:0}body{margin:0;font-family:Arial;width:100mm;height:100mm;padding:6mm;box-sizing:border-box}h1{font-size:9mm;margin:0 0 3mm}p{font-size:4mm;margin:1mm 0}</style></head><body><h1>DHL · KAPIDA ÖDEME</h1><p><b>#${no}</b> ${byNo.get(no).shippingAddress.name}</p><p>Örnek fiş (deneme)</p></body></html>`;

// ---------- sahte fetch ----------
const calls = [];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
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
    return json({ data: { orders: { nodes, edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } });
  }
  if (/etiket\.deneme\.invalid$/.test(u.host)) {
    if (u.pathname === '/api/sorunlu') return json({ liste: SORUNLU });
    if (u.pathname === '/api/kapida') return json({ deneme: false, siparisler: ORDERS.filter(isCod).map((o) => ({ id: o.id, no: parseInt(o.name.slice(1), 10), ad: o.shippingAddress.name,
      il: o.shippingAddress.province, ilce: o.shippingAddress.city, tutar: Number(o.totalPriceSet.shopMoney.amount), tarih: o.createdAt, etiketli: o.tags.includes('dhl-etiket'), gonderim: o.displayFulfillmentStatus, sorun: null })) });
    if (u.pathname === '/api/etiket') {
      const nos = (u.searchParams.get('ids') || '').split(',').map((g) => [...byNo].find(([, o]) => o.id === g)).filter(Boolean).map(([n]) => n);
      return json({ html: nos.map(codLabel).join(''), etiketler: nos, hatalar: [], deneme: false });
    }
    return json({ ok: true, liste: {} });
  }
  if (u.host === 'api.geliver.io') {
    if ((opts.method || 'GET') === 'POST' && u.pathname.endsWith('/transactions')) {
      const id = JSON.parse(opts.body).offerID; const no = Number(String(id).replace(/\D/g, '')); const s = SHIP.get(no);
      Object.assign(s, { statusCode: 'OFFER_ACCEPTED', providerCode: 'HEPSIJET', totalAmount: '94.5', responsiveLabelURL: `https://geliver.invalid/l/${no}`, labelURL: `https://geliver.invalid/l/${no}.pdf` });
      return json({ result: true, data: s });
    }
    const one = u.pathname.match(/\/shipments\/([^/]+)$/);
    if (one) { const s = [...SHIP.values()].find((x) => x.id === one[1]); return s ? json({ result: true, data: s }) : json({ result: false }, 404); }
    if (u.pathname.endsWith('/shipments')) {
      // Gercek uc gibi: yalnizca sayfa ve limit; siparise gore suzme yok
      return json({ result: true, data: Number(u.searchParams.get('page') || 1) === 1 ? [...SHIP.values()].reverse() : [], totalPages: 1 });
    }
    if (process.env.H_NOBAL === '1') return json({ result: false, message: 'yetki yok' }, 403);   // bakiye okunamiyor
    return json({ result: true, data: { balance: 1840.25, amount: 1840.25 } });
  }
  if (u.host === 'geliver.invalid') return new Response(fs.readFileSync(path.join(ROOT, 'etiket.pdf')), { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  if (/teeinblue\.com$/.test(u.host)) return new Response(fs.readFileSync(path.join(ROOT, 'onizleme.png')), { status: 200, headers: { 'Content-Type': 'image/png' } });
  return json({}, 404);
};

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

if (process.env.H_SCEN === 'not') byNo.get(3320).note = 'Hediye olarak gidecek. Not: “İyi ki doğdun Kaan, nice mutlu yıllara!”';

// Yazici yok: yazdirma basarili sayilir, etiket yazicisi kurulu gorunur
const PRINTED = [];
app.on('web-contents-created', (_e, wc) => {
  wc.getPrintersAsync = async () => [{ name: 'ZJ-9210', displayName: 'ZJ-9210 Etiket', isDefault: false }, { name: 'Canon 2600S', displayName: 'Canon 2600S', isDefault: true }];
  wc.print = (o, cb) => { PRINTED.push(o.deviceName || '?'); setTimeout(() => cb && cb(process.env.H_PRINTFAIL !== '1', process.env.H_PRINTFAIL === '1' ? 'yazici kapali' : undefined), 120); };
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
      await js(`setView('home')`); await sleep(1500);
      console.log('2 bugun             ', await js(`(document.querySelector('#view-home') || {}).innerText.split('\\n').filter((x) => /sayfa/i.test(x)).slice(0, 4).join(' | ')`));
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
