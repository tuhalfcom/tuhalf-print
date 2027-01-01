'use strict';
// Electron olmadan calisan testler: adlandirma, yerlesim, klasor tarama, Shopify indirme (sahte sunucu)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const N = require('../src/main/naming');
const F = require('../src/main/folders');
const { packAll } = require('../src/main/packer');
const { runDownload, downloadFile, fetchOrderDetails, holdReason } = require('../src/main/downloader');

let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log('  ✓ ' + name); };

(async () => {
  console.log('Adlandirma');
  await t('Siyah (Turkce I sorunu yok)', () => assert.deepStrictEqual(N.sizeAndColor('Çerçeveli Poster / Siyah / 30x42 cm', ['Siyah']), { size: '30x42', color: 'Siyah' }));
  await t('Cercevesiz', () => assert.strictEqual(N.sizeAndColor('Çerçevesiz Poster / 50x70 cm').color, 'Cercevesiz'));
  await t('Iki kelimeli renk', () => assert.strictEqual(N.sizeAndColor('Çerçeveli / Ahşap Ceviz / 21x30', ['Ceviz']).color, 'AhsapCeviz'));
  await t('Dosya adi', () => assert.strictEqual(N.buildName(2270, { size: '30x42', color: 'Siyah', qty: 2 }, 1, 2), '2270-30x42-Siyah-Urun-1-2Adet'));
  await t('Ad cozumleme', () => assert.deepStrictEqual(N.parseName('2270-30x42-Siyah-Urun-1-2Adet.png'),
    { order: 2270, wCm: 30, hCm: 42, size: '30x42', color: 'Siyah', urun: 1, qty: 2 }));

  console.log('Yerlesim');
  const cfg = { width: 609.6, maxLength: 720.01, margin: 3, gap: 1 };
  const mk = (l) => l.map((x, i) => { const [w, h] = x.split('x').map(Number); return { name: `${2266 + i}-${x}`, w: w * 10, h: h * 10 }; });
  const noOverlap = (s, g) => {
    for (let a = 0; a < s.items.length; a++) for (let b = a + 1; b < s.items.length; b++) {
      const A = s.items[a], B = s.items[b];
      assert.ok(A.x + A.w + g <= B.x + 1e-6 || B.x + B.w + g <= A.x + 1e-6 || A.y + A.h + g <= B.y + 1e-6 || B.y + B.h + g <= A.y + 1e-6, 'cakisma / 1 mm bosluk yok');
    }
    for (const p of s.items) assert.ok(p.x >= 3 - 1e-6 && p.y >= 3 - 1e-6 && p.x + p.w <= 606.6 + 1e-6 && p.y + p.h <= 717.01 + 1e-6, 'sayfa disi');
  };
  await t('Sayfa hep 609,6 x 720,01', () => {
    const r = packAll(mk(['30x42', '30x42', '21x30', '21x30']), cfg);
    r.sheets.forEach((s) => { assert.strictEqual(s.width, 609.6); assert.strictEqual(s.length, 720.01); });
  });
  await t('30x42 + 2 x 15x21 + yatay 21x30 (ornek dizilim), fazla 15x21 bekler', () => {
    const r = packAll(mk(['30x42', '15x21', '15x21', '21x30', '15x21']), cfg);
    assert.strictEqual(r.sheets.length, 1);
    const s = r.sheets[0], by = (n) => s.items.find((p) => p.item.name === n);
    assert.ok(!by('2266-30x42').rotated && by('2269-21x30').rotated);
    assert.ok(by('2267-15x21').x > 300 && by('2268-15x21').x > 300 && by('2269-21x30').x > 300, 'hepsi 30x42 nin saginda');
    assert.deepStrictEqual(r.waiting.map((i) => i.name), ['2270-15x21']);
    noOverlap(s, 1);
  });
  await t('Tek 30x42 bekler; "bekleyenleri de diz" ile yatay basilir', () => {
    assert.strictEqual(packAll(mk(['30x42']), cfg).sheets.length, 0);
    const r = packAll(mk(['30x42']), cfg, { force: true });
    assert.ok(r.sheets[0].items[0].rotated && r.sheets[0].items[0].w === 420);
  });
  await t('2 x 30x42 yan yana, 3. 21x30 bekler', () => {
    const r = packAll(mk(['30x42', '30x42', '21x30', '21x30', '21x30']), cfg);
    assert.strictEqual(r.sheets.length, 1); assert.strictEqual(r.waiting.length, 1);
    assert.ok(r.sheets[0].items.filter((p) => p.item.w === 300).every((p) => !p.rotated));
  });
  await t('Ara bosluk ayari 0 olsa bile tasarimlar arasi en az 1 mm', () => {
    const r = packAll(mk(['30x42', '15x21', '15x21', '21x30', '30x42', '30x42']), { ...cfg, gap: 0, card: { w: 90, h: 140, file: 'k' } });
    r.sheets.forEach((s) => noOverlap(s, 1));
  });
  await t('50x70 yanina ve bosluklara tesekkur karti', () => {
    const r = packAll(mk(['50x70']), { ...cfg, card: { w: 100, h: 200, file: 'k.png' } });
    const cards = r.sheets[0].items.filter((p) => p.item.isCard);
    assert.ok(cards.length >= 3 && cards.every((c) => c.x > 500)); noOverlap(r.sheets[0], 1);
  });
  await t('Karisik 60 siparis: cakisma yok, sayfa disina tasma yok', () => {
    const r = packAll(mk(Array.from({ length: 60 }, (_, i) => ['30x42', '21x30', '15x21', '50x70', '15x21'][(i * 7) % 5])), { ...cfg, card: { w: 90, h: 140, file: 'k' } });
    assert.ok(r.sheets.length > 5); r.sheets.forEach((s) => noOverlap(s, 1));
  });
  // --- Not kartlari: posterlerden sonra, once bos araliklara ---
  const cfgB = { width: 1117.6, maxLength: 1050, margin: 3, gap: 1 };
  const mkO = (l) => mk(l).map((x, i) => ({ ...x, order: 2266 + i }));
  const kart = (order, w = 100, h = 100) => ({ name: `${order}-not`, w, h, order, note: true });
  const boy = (sh) => Math.max(...sh.items.map((p) => p.y + p.h));
  const toplam = (r) => r.sheets.reduce((a, sh) => a + boy(sh), 0);
  const yerinde = (sh, c, g = 1) => {   // cakisma yok, en az g bosluk var, sayfanin icinde (her rulo olcusu icin)
    for (let a = 0; a < sh.items.length; a++) for (let b = a + 1; b < sh.items.length; b++) {
      const A = sh.items[a], B = sh.items[b];
      assert.ok(A.x + A.w + g <= B.x + 1e-6 || B.x + B.w + g <= A.x + 1e-6 || A.y + A.h + g <= B.y + 1e-6 || B.y + B.h + g <= A.y + 1e-6, `cakisma: ${A.item.name} / ${B.item.name}`);
    }
    for (const q of sh.items) assert.ok(q.x >= c.margin - 1e-6 && q.y >= c.margin - 1e-6 && q.x + q.w <= c.width - c.margin + 1e-6 && q.y + q.h <= c.maxLength - c.margin + 1e-6, `sayfa disi: ${q.item.name}`);
  };
  const sayfasi = (r, it) => r.sheets.findIndex((sh) => sh.items.some((q) => q.item === it));
  await t('Not karti: tek kalan posterin yanindaki bosluga girer, rulo uzamaz', () => {
    const its = mkO(['30x42', '30x42', '30x42']), k = kart(2266);
    const r0 = packAll(its.map((x) => ({ ...x })), cfg, { force: true }), r = packAll([k, ...its], cfg, { force: true });
    assert.strictEqual(r.sheets.length, 2); assert.strictEqual(sayfasi(r, k), 1, 'kendi sayfasinda bosluk yok: tek posterli sayfaya girer');
    assert.ok(Math.abs(toplam(r) - toplam(r0)) < 1e-6, 'rulo uzadi'); r.sheets.forEach((sh) => yerinde(sh, cfg));
    assert.strictEqual(r.waiting.length, 0);
  });
  await t('Not karti: bosluk yoksa kendi siparisinin sayfasinin altina, rulonun en az uzadigi yonde', () => {
    const its = mkO(['30x42', '30x42', '30x42', '30x42']), k = kart(2269, 100, 150);   // eski ebat (10x15): yatay girer
    const r0 = packAll(its.map((x) => ({ ...x })), cfg, { force: true }), r = packAll([...its.slice(0, 3), k, its[3]], cfg, { force: true });
    assert.strictEqual(sayfasi(r, k), 1); const q = r.sheets[1].items.find((x) => x.item === k);
    assert.ok(q.rotated && q.w === 150 && q.h === 100 && Math.abs(q.y - 424) < 1e-6 && Math.abs(q.x - 3) < 1e-6, JSON.stringify(q));
    assert.ok(Math.abs(toplam(r) - toplam(r0) - 101) < 1e-6); r.sheets.forEach((sh) => yerinde(sh, cfg));
    // Ikinci kart (baska siparisin): acilan seritteki bosluga girer, rulo bir daha uzamaz
    const k2 = kart(2266), r2 = packAll([k2, ...its.slice(0, 3), k, its[3]], cfg, { force: true });
    assert.ok(Math.abs(toplam(r2) - toplam(r0) - 101) < 1e-6, 'iki kart iki serit acti'); r2.sheets.forEach((sh) => yerinde(sh, cfg));
    assert.strictEqual(r2.sheets.reduce((a, sh) => a + sh.items.filter((x) => x.item.note).length, 0), 2);
  });
  await t('Not karti: 50x70 lerin yanindaki bos seride sigar (4600S), tek basina olanlar kendi sayfasina dizilir', () => {
    const its = mkO(['50x70', '50x70']), k = kart(2267);
    const r0 = packAll(its.map((x) => ({ ...x })), cfgB, { force: true }), r = packAll([...its, k], cfgB, { force: true });
    const q = r.sheets[0].items.find((x) => x.item === k);
    assert.ok(q && q.x > 1000 && Math.abs(toplam(r) - toplam(r0)) < 1e-6, JSON.stringify(q)); yerinde(r.sheets[0], cfgB);
    const only = packAll([kart(1), kart(2), kart(3, 88, 88)], cfg, { force: true });
    assert.strictEqual(only.sheets.length, 1); assert.strictEqual(only.sheets[0].items.length, 3); yerinde(only.sheets[0], cfg);
    assert.ok(only.sheets[0].items.every((x) => Math.abs(x.y - 3) < 1e-6), '10 cm den kucuk kart da ayni satira dizilir');
    assert.strictEqual(packAll([kart(1)], cfg).sheets.length, 0, '"bekleyenleri de diz" yokken tek kart bekler');
    assert.strictEqual(packAll([kart(1)], cfg).waiting.length, 1);
  });
  await t('Not karti: 400 rastgele parti — posterlerin yeri degismez, kartlar cakismaz, hepsi yerlesir', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const pickOf = (a) => a[Math.floor(rnd() * a.length)];
    for (let n = 0; n < 400; n++) {
      const big = n % 4 === 3, c = big ? cfgB : cfg;
      const sizes = big ? ['50x70', '50x70', '50x70', '70x100', '30x42'] : ['30x42', '30x42', '30x42', '30x42', '30x42', '30x42', '15x21', '21x30', '50x70'];
      const its = mkO(Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => pickOf(sizes)));
      const notes = Array.from({ length: Math.floor(rnd() * 4) }, (_, i) => { const [w, h] = pickOf([[100, 100], [100, 100], [100, 150], [88, 132], [85, 85]]); return { ...kart(pickOf(its).order, w, h), name: 'not' + i }; });
      const all = its.slice(); for (const k of notes) all.splice(Math.floor(rnd() * (all.length + 1)), 0, k);
      const r0 = packAll(its.map((x) => ({ ...x })), c, { force: true }), r = packAll(all, c, { force: true });
      r.sheets.forEach((sh) => yerinde(sh, c));
      // Posterler: kartlar yokmus gibi, ayni sayfada ayni yerde
      const yer = (res) => res.sheets.flatMap((sh, si) => sh.items.filter((q) => !q.item.note).map((q) => `${si}:${q.item.name}@${q.x.toFixed(2)},${q.y.toFixed(2)},${q.w}x${q.h}`)).sort().join('|');
      assert.strictEqual(yer(r), yer(r0), 'kart posterlerin dizimini degistirdi');
      for (const k of notes) assert.strictEqual(r.sheets.reduce((a, sh) => a + sh.items.filter((q) => q.item === k).length, 0), 1, 'kart yerlesmedi ya da iki kez yerlesti');
      assert.strictEqual(r.waiting.length, 0); assert.ok(toplam(r) >= toplam(r0) - 1e-6);
      // Kart en fazla kendi kisa kenari + bosluk kadar uzatir (yeni sayfa acilmadiysa)
      if (r.sheets.length === r0.sheets.length) assert.ok(toplam(r) - toplam(r0) <= notes.reduce((a, k) => a + Math.min(k.w, k.h) + 1, 0) + 1e-6, 'kart gereginden fazla kagit harcadi');
    }
  });

  console.log('Odeme durumu');
  await t('Havale: odeme bekleniyor + Standart kargo -> basilmaz', () =>
    assert.strictEqual(holdReason({ financial: 'PENDING', gateways: ['manual'], shipping: 'Standart' }), 'Ödeme bekleniyor (havale)'));
  await t('Kapida odeme beklemede olsa da basilir', () => {
    assert.strictEqual(holdReason({ financial: 'PENDING', gateways: ['Cash on Delivery (COD)'], shipping: 'Kapıda Ödeme' }), null);
    assert.strictEqual(holdReason({ financial: 'PENDING', gateways: ['Kapıda Ödeme'], shipping: 'Standart' }), null);
  });
  await t('Havale odemesi gelince (Odendi) basilir', () =>
    assert.strictEqual(holdReason({ financial: 'PAID', gateways: ['manual'], shipping: 'Standart' }), null));
  await t('Iptal / iade edilen siparis basilmaz', () => {
    assert.ok(holdReason({ cancelled: true, financial: 'PAID' }));
    assert.ok(holdReason({ financial: 'REFUNDED', shipping: 'Standart' }));
  });
  await t('Durumu bilinmeyen siparis engellenmez', () => assert.strictEqual(holdReason(undefined), null));

  console.log('Kargo fisleri');
  const K = require('../src/main/kargo');
  const now = Date.now(), ago = (h) => new Date(now - h * 3600e3).toISOString();
  const SH = (id, st, h, ek = {}) => ({ id, statusCode: st, createdAt: ago(h), order: { orderCode: '#' + id, orderNumber: '78' + id, sourceIdentifier: 'x.myshopify.com' },
    recipientAddress: { name: 'Ad ' + id, cityName: 'İzmir', districtName: 'Urla', address1: 'Sokak 1' }, responsiveLabelURL: LABEL_READY_URL(st, id), labelURL: null, trackingNumber: 'GLV' + id, ...ek });
  const LABEL_READY_URL = (st, id) => (['TRACKING_CODE_CREATED', 'OFFER_ACCEPTED', 'LABEL_PRINTED', 'SHIPPED'].includes(st) ? 'https://api.geliver.io/api/v1/responsivelabels/' + id + '/600d' : null);
  const pages = [[SH(2270, 'TRACKING_CODE_CREATED', 1), SH(2269, 'GOT_OFFERS', 2, { recipientAddress: { name: 'X', cityName: 'İzmir', districtName: null } }), SH(2268, 'SHIPPED', 3)],
    [SH(2267, 'GOT_OFFERS', 5, { hasError: true, lastErrorMessage: 'Alıcı ilçesi bulunamadı' }), SH(2200, 'DELIVERED', 24 * 30)]];
  const calls = [];
  const gf = async (url, o) => { calls.push([url, o.headers.Authorization]); const p = Number(new URL(url).searchParams.get('page'));
    return new Response(JSON.stringify({ result: true, totalPages: 2, data: pages[p - 1] || [] }), { status: 200 }); };
  const gl = await K.geliverShipments('tok', 14, gf);
  await t('Geliver: anahtarla sayfa sayfa ceker, eski gonderide durur', () => {
    assert.strictEqual(calls[0][1], 'Bearer tok'); assert.deepStrictEqual(gl.map((s) => s.no), [2270, 2269, 2268, 2267]);
  });
  await t('Geliver: basilacak / teklif bekleyen / bitmis ayrimi', () =>
    assert.deepStrictEqual(gl.map(K.geliverKind), ['ready', 'offer', 'done', 'offer']));
  await t('Geliver: adres hatalari (hata mesaji ve eksik ilce)', () =>
    assert.deepStrictEqual(gl.map(K.geliverAddressError), [null, 'İlçe bilgisi eksik', null, 'Alıcı ilçesi bulunamadı']));
  // --- Shopify'dan silinmis siparislerin gonderileri ---
  const GS = (id, no, gidNo, ek = {}) => ({ id, no, gid: String(gidNo), store: 's', kind: 'offer', ...ek });
  const FOUND = (o) => new Map(Object.entries(o));
  await t('Silinmis siparis: Shopify "yok" dedi + ayni kaynaktan tanik var + numara okunabilen aralikta', () => {
    const a = GS('g1', 3005, 7001), b = GS('g2', 3006, 7002), w = GS('w1', 3100, 7100, { kind: 'done' });
    const r = K.goneShipments([a, b], [a, b, w], FOUND({ 7001: null, 7002: { no: 3006 }, 7100: { no: 3100 } }), { oldest: 1001, newest: 3300 });
    assert.deepStrictEqual([...r], ['g1']);
  });
  await t('Silinmis siparis: sorulamayan kimlik, taniksiz kaynak ve aralik disi numara silinmis SAYILMAZ', () => {
    const a = GS('g1', 3005, 7001), w = GS('w1', 3100, 7100, { kind: 'done' }), ty = GS('g5', 3009, 555, { store: 'ty' });
    const rng = { oldest: 1001, newest: 3300 };
    assert.strictEqual(K.goneShipments([a], [a, w], FOUND({ 7100: { no: 3100 } }), rng).size, 0, 'sorulamadi');
    assert.strictEqual(K.goneShipments([ty], [ty, w], FOUND({ 555: null, 7100: { no: 3100 } }), rng).size, 0, 'baska kaynak (pazaryeri)');
    assert.strictEqual(K.goneShipments([a], [a], FOUND({ 7001: null }), rng).size, 0, 'tanik yok');
    assert.strictEqual(K.goneShipments([a], [a, w], FOUND({ 7001: null, 7100: { no: 3100 } }), { oldest: 3050, newest: 3300 }).size, 0, '60 gunden eski olabilir');
    assert.strictEqual(K.goneShipments([a], [a, w], FOUND({ 7001: null, 7100: { no: 3100 } }), null).size, 0, 'aralik bilinmiyor');
    const yeni = GS('g8', 3303, 7303), cok = GS('g9', 9900000, 7304);
    assert.deepStrictEqual([...K.goneShipments([yeni, cok], [yeni, cok, w], FOUND({ 7303: null, 7304: null, 7100: { no: 3100 } }), rng)], ['g8'], 'en son gelen siparis silinmis olabilir; ilgisiz buyuk numara olamaz');
    assert.strictEqual(K.goneShipments([GS('g0', 3005, '')], [w], FOUND({ 7100: { no: 3100 } }), rng).size, 0, 'kimliksiz gonderi');
  });
  await t('Silinmis siparis: listeden ve adres hatalarindan cikar; duran, baska kaynakli ve kargosu alinmis gonderi kalir', async () => {
    const T0 = 1e12, MIN = 60000;
    const mk = () => {
      const rows = [
        GS('g1', 3005, 7001), GS('g2', 3006, 7002), GS('g3', 3007, 7003), GS('g4', 3008, 7004), GS('g5', 3009, 555, { store: 'ty' }),
        GS('g6', 3010, 7006, { kind: 'ready' }), GS('g7', 3011, 7007), GS('w1', 3100, 7100, { kind: 'done' }), GS('w2', 3101, 7101, { kind: 'done' }), GS('w3', 3102, 7102, { kind: 'done' }),
      ];
      return { geliver: rows, errors: ['g1', 'g3', 'g4', 'g5', 'g6'].map((id) => { const r = rows.find((x) => x.id === id); return { geliver: true, id, gid: r.gid, no: r.no }; }).concat([{ source: 'cod', gid: 'gid://shopify/Order/1', no: 3200 }]) };
    };
    const shop = { 7003: { no: 3007, cancelled: false }, 7004: { no: 3008, cancelled: true }, 7007: { no: 3011, cancelled: false }, 7100: { no: 3100 }, 7101: { no: 3101 }, 7102: { no: 3102 } };
    const asked = [], named = [], news = [];
    let failId = false, failName = false;
    const presenceFn = async (gids) => { if (failId) throw new Error('ag'); asked.push(gids.map(String)); return { found: new Map(gids.map((g) => [String(g), shop[g] || null])), range: { oldest: 1001, newest: 3102 } }; };
    const byNameFn = async (nos) => { if (failName) return null; named.push(nos); return new Set(nos.filter((n) => Object.values(shop).some((o) => o.no === n))); };
    const verdicts = new Map();
    const pay = { 3011: { at: T0 - MIN }, 3006: { at: T0 - 5 * 24 * 60 * MIN, financial: 'PAID' } };   // #3011 az once bulundu; #3006 gunler once gorulmus
    const run = (now, p = pay) => K.pruneGone({ out: mk(), pay: p, verdicts, now, presenceFn, byNameFn, onNew: (r) => news.push(r.no) });
    const ids = (o) => [o.geliver.map((r) => r.id).join(','), o.errors.map((e) => e.id || 'cod').join(',')];

    let o = await run(T0);
    assert.deepStrictEqual(ids(o), ['g3,g4,g5,g6,g7,w1,w2,w3', 'g3,g5,cod'], 'silinen (g1,g2) listeden; silinen + iptal (g1,g4,g6) adres hatalarindan cikar');
    assert.deepStrictEqual(news, [3005, 3006, 3010]);
    assert.deepStrictEqual(asked[0], ['7001', '7002', '7003', '7004', '555', '7006', '7007', '7100'], 'adres hatalari + odemesi bayat teklifler; sonra ayni kaynaktan iki tanik (g7, w1)');
    assert.deepStrictEqual(named, [[3005, 3006, 3010]], 'baska kaynagin gonderisi ve duran siparis aday bile olmaz');

    o = await run(T0 + MIN);
    assert.deepStrictEqual(ids(o), ['g3,g4,g5,g6,g7,w1,w2,w3', 'g3,g5,cod']);
    assert.ok(!asked[1].includes('7001') && !asked[1].includes('7002') && asked[1].includes('7003'), 'karar verilen gonderi yarim saat yeniden sorulmaz');
    assert.strictEqual(news.length, 3, 'ayni siparis icin ikinci kez bildirilmez');

    failId = true;   // Shopify'a ulasilamiyor: karar korunur, yeni karar verilmez, iptal bilgisi son bilinenden
    o = await K.pruneGone({ out: mk(), pay: { ...pay, 3008: { at: T0, cancelled: true } }, verdicts, now: T0 + 2 * MIN, presenceFn, byNameFn });
    assert.deepStrictEqual(ids(o), ['g3,g4,g5,g6,g7,w1,w2,w3', 'g3,g5,cod']);
    o = await K.pruneGone({ out: mk(), pay, verdicts: new Map(), now: T0 + 2 * MIN, presenceFn, byNameFn });
    assert.deepStrictEqual(ids(o), ['g1,g2,g3,g4,g5,g6,g7,w1,w2,w3', 'g1,g3,g4,g5,g6,cod'], 'sorulamayinca hicbir sey silinmis sayilmaz');
    failId = false; failName = true;
    o = await K.pruneGone({ out: mk(), pay, verdicts: new Map(), now: T0 + 2 * MIN, presenceFn, byNameFn });
    assert.deepStrictEqual(ids(o), ['g1,g2,g3,g4,g5,g6,g7,w1,w2,w3', 'g1,g3,g5,g6,cod'], 'numarayla arama yapilamadiysa karar verilmez (iptal yine ayiklanir)');
    failName = false;

    const n = asked.length;
    o = await run(T0 + 31 * MIN);   // yarim saat sonra yeniden dogrulama
    assert.ok(asked[n].includes('7001') && asked[n].includes('7002') && asked[n].includes('7006'));
    assert.deepStrictEqual(ids(o), ['g3,g4,g5,g6,g7,w1,w2,w3', 'g3,g5,cod']);
    assert.strictEqual(news.length, 3);
    assert.strictEqual(verdicts.get('g1').at, T0 + 31 * MIN);

    shop[7002] = { no: 3006, cancelled: false };   // siparis duruyormus: karar geri alinir
    o = await run(T0 + 62 * MIN);
    assert.ok(o.geliver.some((r) => r.id === 'g2') && !verdicts.has('g2'));
    // Karardan sonra numarayla bulunan siparis (odeme bilgisi karardan yeni): karar hemen geri alinir
    shop[7001] = { no: 3005, cancelled: false };
    o = await run(T0 + 63 * MIN, { ...pay, 3005: { at: T0 + 62.5 * MIN } });
    assert.deepStrictEqual(ids(o), ['g1,g2,g3,g4,g5,g6,g7,w1,w2,w3', 'g1,g3,g5,cod']);
    // Yeni olusmus gonderi (10 dakikadan genc) icin karar verilmez; biraz sonra verilir
    const taze = (now) => { const o2 = mk(); o2.geliver.unshift(GS('g9', 3012, 7009, { createdAt: new Date(T0 + 70 * MIN).toISOString() })); return K.pruneGone({ out: o2, pay, verdicts, now, presenceFn, byNameFn }); };
    o = await taze(T0 + 75 * MIN);
    assert.ok(o.geliver.some((r) => r.id === 'g9') && !verdicts.has('g9'), 'yeni gonderi silinmis sayilmaz');
    o = await taze(T0 + 81 * MIN);
    assert.ok(!o.geliver.some((r) => r.id === 'g9') && verdicts.has('g9'));
    // Listeden dusen gonderinin karari tutulmaz
    const out2 = mk(); out2.geliver = out2.geliver.filter((r) => r.id !== 'g6'); out2.errors = out2.errors.filter((e) => e.id !== 'g6');
    await K.pruneGone({ out: out2, pay, verdicts, now: T0 + 64 * MIN, presenceFn, byNameFn });
    assert.ok(!verdicts.has('g6'));
  });
  await t('Geliver: anahtar yanlissa anlasilir hata', async () => {
    await assert.rejects(K.geliverShipments('kotu', 14, async () => new Response('{}', { status: 401 })), /Yetkisiz/);
    await assert.rejects(K.geliverShipments('', 14, gf), /anahtarı girilmemiş/);
  });
  let codCall;
  const cf = async (url, o) => { codCall = [url, o.headers.Authorization];
    return new Response(JSON.stringify(url.includes('/api/kapida') ? { siparisler: [{ id: 'gid://shopify/Order/1', no: '2271', sorun: 'ilçe bulunamadı' }], deneme: false }
      : { html: '<section>x</section>', etiketler: ['2271'], hatalar: [['#2272', 'Telefon yok']] }), { status: 200 }); };
  const co = await K.codOrders({ codUrl: 'https://w.dev/', codKey: 'k' }, 14, cf);
  await t('Kapida odeme: sunucudan liste ve adres sorunu', () => { assert.strictEqual(codCall[0], 'https://w.dev/api/kapida?gun=14'); assert.strictEqual(codCall[1], 'Bearer k'); assert.strictEqual(co.orders[0].sorun, 'ilçe bulunamadı'); });
  const cl = await K.codLabels({ codUrl: 'https://w.dev', codKey: 'k' }, ['gid://shopify/Order/1', 'gid://shopify/Order/2'], cf);
  await t('Kapida odeme: secilen siparislerin etiketi + hatalar', () => { assert.match(codCall[0], /\/api\/etiket\?ids=gid%3A%2F%2Fshopify%2FOrder%2F1%2Cgid/); assert.deepStrictEqual(cl.etiketler, ['2271']); assert.strictEqual(cl.hatalar.length, 1); });
  await t('Kapida odeme: sunucu ayarlanmamissa anlasilir hata', () => assert.rejects(K.codOrders({}, 14, cf), /ayarlanmamış/));

  const dist = async (url, o = {}) => {
    if ((o.method || 'GET') === 'PATCH') { global.PATCHED = JSON.parse(o.body); return new Response(JSON.stringify({ result: true, data: { id: 'sh1', statusCode: 'GOT_OFFERS', order: { orderCode: '#2187' }, recipientAddress: { name: 'M K', cityName: 'İstanbul', districtName: 'Fatih' } } }), { status: 200 }); }
    const cc = new URL(url).searchParams.get('cityCode');
    const list = { '34': ['Adalar', 'Fatih', 'Eyüpsultan', 'Beyoğlu'], '35': ['Urla', 'Konak'], '03': ['Merkez', 'Sandıklı', 'Dinar'] }[cc] || [];
    return new Response(JSON.stringify({ result: true, data: list.map((n, i) => ({ cityCode: cc, districtID: 1000 + i, name: n })) }), { status: 200 });
  };
  const A = (x) => K.toGeliverAddress('tok', { phone: '05321112233', ...x }, dist);
  await t('Adres duzeltme: Shopify adresi Geliver bicimine (il kodu + ilce kodu)', async () => {
    const r = await A({ name: 'M K', address1: 'Nişanca mahallesi alişan sokak No5 daire7', city: 'Fatih', province: 'İstanbul', provinceCode: 'TR-34', phone: '+905370630447' });
    assert.strictEqual(r.address.cityCode, '34'); assert.strictEqual(r.address.districtID, 1001); assert.strictEqual(r.address.districtName, 'Fatih');
    const r2 = await A({ address1: 'turkuaz sokak no 9', address2: 'Urla', city: 'İzmir' });
    assert.strictEqual(r2.address.cityCode, '35'); assert.strictEqual(r2.address.districtName, 'Urla');
  });
  await t('Geliver: HepsiJet teklifi secilir, sifir tutar yok sayilir, bakiye okunur', async () => {
    const m = K.mapShipment({ id: 's1', statusCode: 'GOT_OFFERS', totalAmount: '0', desi: '0', order: { orderCode: '#2269' },
      offers: { cheapest: { id: 'o1', providerCode: 'SURAT', totalAmount: '150' }, list: [
        { id: 'o1', providerCode: 'SURAT', totalAmount: '150' }, { id: 'o2', providerCode: 'HEPSIJET', providerServiceCode: 'HEPSIJET_STANDART', totalAmount: '167.19' },
        { id: 'o3', providerCode: 'HEPSIJET', totalAmount: '0' }] } });
    assert.strictEqual(m.hepsijet.id, 'o2'); assert.strictEqual(m.hepsijet.total, 167.19);
    assert.strictEqual(m.price, 167.19); assert.strictEqual(m.desi, null);
    assert.strictEqual(K.mapShipment({ id: 's2', offers: { list: [{ id: 'x', providerCode: 'ARAS', totalAmount: '99' }] } }).hepsijet, null);
    const f = async (u) => ({ ok: true, status: 200, text: async () => JSON.stringify(/organizations$/.test(u) ? { data: [{ id: 'org1' }] } : /org1\/balance/.test(u) ? { result: true, data: { balance: '1795.47', debt: 0 } } : {}) });
    assert.strictEqual(await K.geliverBalance('t', f), 1795.47);
    const fb = async (u) => ({ ok: true, status: 200, text: async () => JSON.stringify(/organizations$/.test(u) ? { data: [{ id: 'org1' }] } : /org1\/balance/.test(u) ? { data: { debitBalance: 0, totalBalance: 1795.47 } } : {}) });
    assert.strictEqual(await K.geliverBalance('t', fb), 1795.47);
    const f2 = async (u) => ({ ok: true, status: 200, text: async () => JSON.stringify(/user\/balance/.test(u) ? { result: true, data: { balance: '512.30' } } : {}) });
    assert.strictEqual(await K.geliverBalance('t', f2), 512.3);
    const f3 = async (u) => ({ ok: !/balance/.test(u), status: /balance/.test(u) ? 404 : 200, text: async () => JSON.stringify(/balance/.test(u) ? {} : { data: [{ id: 'o', creditBalance: 900, debitBalance: 100 }] }) });
    assert.strictEqual(await K.geliverBalance('t', f3), 800);
  });
  await t('Geliver adres: dogrudan yazma reddedilirse yeni adres olusturup baglar', async () => {
    const calls = [];
    const f = async (u, o) => { calls.push(o.method + ' ' + u.replace(/^.*v1/, '') + ' ' + o.body);
      if (o.method === 'PATCH' && /recipientAddress"/.test(o.body)) return { ok: false, status: 400, text: async () => JSON.stringify({ result: false, message: 'Recipient address' }) };
      if (o.method === 'POST') return { ok: true, status: 201, text: async () => JSON.stringify({ result: true, data: { id: 'adr9' } }) };
      return { ok: true, status: 200, text: async () => JSON.stringify({ result: true, data: { id: 'sh1', statusCode: 'GOT_OFFERS' } }) }; };
    const u = await K.updateGeliverAddress('tok', 'sh1', { name: 'Ali', cityCode: '34' }, f);
    assert.strictEqual(u.id, 'sh1'); assert.strictEqual(calls.length, 3); assert.match(calls[2], /recipientAddressID":"adr9/);
    const bad = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ result: false, message: 'Recipient address', additionalMessage: 'districtID invalid' }) });
    await assert.rejects(K.updateGeliverAddress('tok', 'sh1', { name: 'Ali' }, bad), /Recipient address — districtID invalid/);
  });
  await t('Ortak durum: iki bilgisayar basildi/fis/indirme bilgisini paylasir, en son degisiklik kazanir', async () => {
    const Sh = require('../src/main/shared');
    const rootA = path.join('X:', 'BASKI'), rootB = path.join('/mnt', 'paylasim', 'BASKI');
    const pA = path.join(rootA, '15-11-26-SIPARISLER', '_Sayfalar', 'Sayfa-01.psd');
    let S = {};
    let r = Sh.merge(S, { downloaded: ['o1'], printed: { [pA]: 1000 }, labels: { 'cod:1': 1000 }, arranged: { a: 1 }, arrangedAt: 1000 }, { root: rootA, station: 'A', now: 2000 });
    S = r.S;
    assert.strictEqual(S.printed['15-11-26-SIPARISLER/_Sayfalar/Sayfa-01.psd'].by, 'A');
    // B baska yoldan ayni klasoru goruyor
    r = Sh.merge(S, { downloaded: ['o2'], printed: {}, labels: {}, arranged: {}, arrangedAt: 0 }, { root: rootB, station: 'B', now: 3000 });
    const pB = path.join(rootB, '15-11-26-SIPARISLER', '_Sayfalar', 'Sayfa-01.psd');
    assert.strictEqual(r.L.printed[pB], 1000); assert.strictEqual(r.L.printedBy[pB], 'A');
    assert.deepStrictEqual(r.L.downloaded.sort(), ['o1', 'o2']); assert.strictEqual(r.L.labels['cod:1'], 1000);
    assert.deepStrictEqual(r.L.arranged, { a: 1 });
    S = r.S;
    // B "basilmadi" isaretler (daha yeni) -> A'da da kalkar
    r = Sh.merge(S, { printed: {}, printedOff: { [pB]: 4000 } }, { root: rootB, station: 'B', now: 4000 }); S = r.S;
    r = Sh.merge(S, { printed: { [pA]: 1000 } }, { root: rootA, station: 'A', now: 5000 });
    assert.strictEqual(r.L.printed[pA], undefined); assert.ok(Object.keys(r.S.stations).includes('B'));
  });
  await t('Ortak durum: sayfa hazirlama kilidi ayni anda tek bilgisayara verilir', async () => {
    const Sh = require('../src/main/shared');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-kilit-'));
    assert.ok(Sh.lock(dir, 'x', 'A').ok);
    const b = Sh.lock(dir, 'x', 'B'); assert.strictEqual(b.ok, false); assert.strictEqual(b.by, 'A');
    Sh.unlock(dir, 'x', 'A'); assert.ok(Sh.lock(dir, 'x', 'B').ok);
    Sh.write(dir, { v: 1 }); assert.strictEqual(Sh.read(dir).v, 1);
  });
  await t('Adres duzeltme (#2187): il yanlis secilmis (Afyon), adreste Fatih Istanbul yaziyor', async () => {
    const r = await A({ name: 'Mustafa Kapçak', address1: 'Alişan Sokak Nişanca Mahallesi Fatih İstanbul', address2: 'No5 daire7', city: 'İstanbul', zip: '034', province: 'Afyonkarahisar', provinceCode: 'TR-03' });
    assert.strictEqual(r.address.cityCode, '34'); assert.strictEqual(r.address.districtName, 'Fatih');
    assert.strictEqual(r.address.zip, ''); assert.match(r.note, /Afyonkarahisar/);
  });
  await t('Adres duzeltme: sadece il yazilmissa Merkez ilcesi', async () => {
    const r = await A({ address1: 'Cumhuriyet mah 5', city: 'Afyon', provinceCode: 'TR-03' });
    assert.strictEqual(r.address.cityCode, '03'); assert.strictEqual(r.address.districtName, 'Merkez');
  });
  await t('Adres duzeltme: il/ilce bulunamazsa anlasilir hata', async () => {
    assert.match((await A({ address1: 'x', city: 'Şehir' })).error, /il bulunamadı/);
    assert.match((await A({ address1: 'Nişanca mah', city: 'İstanbul', provinceCode: 'TR-34' })).error, /ilçe bulunamadı/);
  });
  await t('Adres duzeltme: Geliver adresi Shopify ile karsilastirilir', () => {
    const geliver = { address: 'Nişanca mahallesi alişan sokak No5 daire7', city: 'Şehir', district: 'İLÇE_BULUNAMADI' };
    assert.ok(K.addressChanged(geliver, { address1: 'Nişanca mahallesi alişan sokak No5 daire7', city: 'Fatih', provinceCode: 'TR-34' }));
    assert.ok(!K.addressChanged({ address: 'A sok 1', city: 'İstanbul', district: 'Fatih' }, { address1: 'A sok 1', city: 'Fatih', provinceCode: 'TR-34' }));
  });
  await t('Adres duzeltme: Geliver gonderisine PATCH ile yazilir', async () => {
    const r = await A({ name: 'M K', address1: 'Nişanca mah.', city: 'Fatih', provinceCode: 'TR-34', phone: '+905370630447' });
    const u = await K.updateGeliverAddress('tok', 'sh1', r.address, dist);
    assert.strictEqual(global.PATCHED.recipientAddress.districtID, 1001); assert.strictEqual(u.district, 'Fatih');
  });

  console.log('Klasorler');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-'));
  await t('Mesai sonrasi ertesi gun', () => {
    assert.strictEqual(F.dayFolderName(new Date(2026, 10, 14, 17, 59), '18:00'), '14-11-26-SIPARISLER');
    assert.strictEqual(F.dayFolderName(new Date(2026, 10, 14, 18, 1), '18:00'), '15-11-26-SIPARISLER');
    assert.strictEqual(F.orderDayFolderName(new Date(2026, 10, 15, 23, 50)), '15-11-26-SIPARISLER');
    assert.strictEqual(F.orderDayFolderName(new Date(2026, 10, 15, 0, 5)), '15-11-26-SIPARISLER');
  });
  const d1 = path.join(root, '13-11-26-SIPARISLER'), d2 = path.join(root, '14-11-26-SIPARISLER');
  fs.mkdirSync(d1); fs.mkdirSync(d2);
  fs.writeFileSync(path.join(d2, '2270-21x30-Beyaz.png'), 'x');
  fs.writeFileSync(path.join(d1, '2266-30x42-Siyah-2Adet.png'), 'x');
  fs.writeFileSync(path.join(d1, 'rastgele.png'), 'x');
  await t('Bekleyenler eskiden yeniye + adet', () => {
    const p = F.pendingItems(root, ['30x42']);
    assert.deepStrictEqual(p.items.map((i) => i.order), [2266, 2266, 2270]);
    assert.deepStrictEqual(p.bad, ['rastgele.png']);
    assert.ok(p.items[0].lockPortrait && !p.items[2].lockPortrait);
  });
  await t('Dizilmis kopyalar tekrar gelmez', () => {
    const p = F.pendingItems(root, [], { '2266-30x42-Siyah-2Adet.png': 1 });
    assert.deepStrictEqual(p.items.map((i) => `${i.order}/${i.copy}`), ['2266/2', '2270/1']);
  });
  await t('Dizildi klasorune tasima', () => {
    F.moveToArranged(path.join(d2, '2270-21x30-Beyaz.png'));
    assert.ok(fs.existsSync(path.join(d2, '_Dizildi', '2270-21x30-Beyaz.png')));
    const o = F.listOrders(root); assert.strictEqual(o[0].files[0].status, 'arranged');
  });

  console.log('Shopify indirme (sahte sunucu)');
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
  const old = new Date(Date.now() - 3600e3).toISOString();
  const fresh = new Date().toISOString();
  const orders = [
    { id: 'gid://1', name: '#2266', createdAt: old, cancelledAt: null, displayFinancialStatus: 'PENDING', paymentGatewayNames: ['Cash on Delivery (COD)'], shippingLine: { title: 'DHL eCommerce' }, shippingAddress: { name: 'Ali Veli', city: 'İstanbul' }, totalPriceSet: { shopMoney: { amount: '749.90', currencyCode: 'TRY' } }, lineItems: { nodes: [
      { id: 'l1', title: 'Forma Tablo', quantity: 1, variantTitle: 'Çerçeveli Poster / Siyah / 30x42 cm',
        customAttributes: [{ key: '_customization_id', value: 'a' }, { key: '_tib_design_link_1', value: 'URL/a.png' }] }] } },
    { id: 'gid://2', name: '#2267', createdAt: old, cancelledAt: null, lineItems: { nodes: [
      { id: 'l2', title: 'A', quantity: 2, variantTitle: 'Çerçeveli Poster / Beyaz / 21x30 cm', customAttributes: [{ key: '_tib_design_link_1', value: 'URL/b.png' }] },
      { id: 'l3', title: 'B', quantity: 1, variantTitle: 'Çerçevesiz Poster / 15x21 cm', customAttributes: [{ key: '_tib_design_link_1', value: 'URL/c.png' }] }] } },
    { id: 'gid://3', name: '#2268', createdAt: old, cancelledAt: null, lineItems: { nodes: [
      { id: 'l4', title: 'C', quantity: 1, variantTitle: 'Çerçeveli Poster / Siyah / 50x70 cm', customAttributes: [{ key: '_customization_id', value: 'x' }] }] } },
    { id: 'gid://4', name: '#2269', createdAt: fresh, cancelledAt: null, lineItems: { nodes: [] } },
    { id: 'gid://5', name: '#2265', createdAt: old, cancelledAt: null, lineItems: { nodes: [] } },
    { id: 'gid://6', name: '#2270', createdAt: old, cancelledAt: old, lineItems: { nodes: [] } },
  ];
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      if (req.url === '/admin/oauth/access_token') { res.end(JSON.stringify({ access_token: 'tok' })); return; }
      if (req.url.endsWith('/graphql.json')) {
        assert.strictEqual(req.headers['x-shopify-access-token'], 'tok');
        if (global.PRESENCE && body.includes('nodes(ids:')) { res.end(JSON.stringify(global.PRESENCE(JSON.parse(body).variables.ids))); return; }
        if (global.DENY_PII && body.includes('shippingAddress')) { res.end(JSON.stringify({ errors: [{ message: 'This app is not approved to access the Customer object.', extensions: { code: 'ACCESS_DENIED' } }] })); return; }
        const host = `http://127.0.0.1:${srv.address().port}`;
        const data = JSON.parse(JSON.stringify(orders).replace(/URL/g, host + '/f'));
        if (!body.includes('shippingAddress')) data.forEach((o) => delete o.shippingAddress);
        res.end(JSON.stringify({ data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: data } } })); return;
      }
      if (req.url.startsWith('/f/')) { (global.FILE_HITS = global.FILE_HITS || []).push(req.method + ' ' + req.url.split('?')[0]);
        if (global.FILE_FAIL && global.FILE_FAIL(req.url.split('?')[0])) { res.statusCode = 403; res.end(); return; }   // tasarim henuz uretilmemis
        res.setHeader('content-type', 'image/png'); const e = (global.EDITED || {})[req.url.split('?')[0]]; res.setHeader('last-modified', new Date(e ? e.at : Date.now() - 1800e3).toUTCString()); res.end(req.method === 'HEAD' ? '' : e ? e.body : PNG); return; }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const dl = path.join(root, 'dl');
  const done = new Set();
  const conf = { _baseUrl: `http://127.0.0.1:${srv.address().port}`, shop: 'x', clientId: 'a', clientSecret: 'b', apiVersion: '2026-10',
    downloadDir: dl, firstOrderNo: 2266, lookbackDays: 10, renderWaitMin: 5, missingWarnMin: 120, dayEnd: '23:59', colorWords: ['Siyah', 'Beyaz'] };
  const r = await runDownload(conf, done, () => {});
  await t('Dosyalar dogru adlarla indi', () => assert.deepStrictEqual(r.files.sort(),
    ['2266-30x42-Siyah.png', '2267-15x21-Cercevesiz-Urun-2.png', '2267-21x30-Beyaz-Urun-1-2Adet.png'].sort()));
  await t('Link yok / yeni / iptal / eski numara atlandi', () => {
    assert.ok(r.pending.some((p) => p.includes('#2268'))); assert.ok(r.pending.some((p) => p.includes('#2269')));
    assert.ok(!done.has('gid://6') && !done.has('gid://5') && !done.has('gid://3'));
  });
  const r2 = await runDownload(conf, done, () => {});
  await t('Ikinci calismada tekrar indirmez', () => assert.strictEqual(r2.files.length, 0));
  const det = await fetchOrderDetails(conf, 14);
  await t('Siparisler sayfasi: musteri, kapida odeme, kargo, tutar', () => {
    const o = det.orders.find((x) => x.no === 2266);
    assert.ok(det.pii); assert.strictEqual(o.name, 'Ali Veli'); assert.strictEqual(o.city, 'İstanbul');
    assert.strictEqual(o.financial, 'PENDING'); assert.deepStrictEqual(o.gateways, ['Cash on Delivery (COD)']);
    assert.strictEqual(o.shipping, 'DHL eCommerce'); assert.strictEqual(o.total, 749.9);
  });
  global.DENY_PII = true;
  const det2 = await fetchOrderDetails(conf, 14);
  global.DENY_PII = false;
  await t('Musteri verisi izni yoksa adsiz ama calisir', () => { assert.strictEqual(det2.pii, false); assert.strictEqual(det2.orders.find((x) => x.no === 2266).name, ''); });
  const DP = require('../src/main/downloader');
  await t('Siparis duruyor mu: kimlikle sorar; silinen "yok", duran siparis iptal bilgisiyle, okunabilen numara araligi', async () => {
    let got;
    global.PRESENCE = (ids) => { got = ids; return { data: { nodes: [{ id: ids[0], name: '#3007', cancelledAt: null }, null, { id: ids[2], name: '#3008', cancelledAt: '2026-12-01T00:00:00Z' }],
      oldest: { nodes: [{ name: '#1001' }] }, newest: { nodes: [{ name: '#3310' }] } } }; };
    const pr = await DP.fetchOrderPresence(conf, ['gid://shopify/Order/7003', '7001', 7004, '7001', null, '']);
    assert.deepStrictEqual(got, ['gid://shopify/Order/7003', 'gid://shopify/Order/7001', 'gid://shopify/Order/7004']);
    assert.deepStrictEqual([...pr.found], [['7003', { no: 3007, cancelled: false }], ['7001', null], ['7004', { no: 3008, cancelled: true }]]);
    assert.deepStrictEqual(pr.range, { oldest: 1001, newest: 3310 });
  });
  await t('Siparis duruyor mu: eksik / kimligi tutmayan yanit "sorulamadi" sayilir; Shopify hatasi disari cikar', async () => {
    global.PRESENCE = () => ({ data: { nodes: [null], oldest: { nodes: [] }, newest: { nodes: [] } } });
    const a = await DP.fetchOrderPresence(conf, ['7001', '7002']);
    assert.strictEqual(a.found.size, 0, 'yanit kimliklerle eslesmiyor'); assert.strictEqual(a.range, null);
    global.PRESENCE = () => ({ data: { nodes: [{ id: 'gid://shopify/Order/9999', name: '#1' }, {}], oldest: { nodes: [{ name: '#1001' }] }, newest: { nodes: [{ name: '#3310' }] } } });
    const b = await DP.fetchOrderPresence(conf, ['7001', '7002']);
    assert.strictEqual(b.found.size, 0, 'baska kimlikle donen ya da bos nesne ne "var" ne "yok" sayilir');
    global.PRESENCE = () => ({ errors: [{ message: 'x' }] });
    await assert.rejects(DP.fetchOrderPresence(conf, ['7001']), /Shopify hatası/);
    assert.strictEqual(await DP.fetchOrderPresence({ ...conf, shop: '' }, ['7001']), null);
    assert.strictEqual(await DP.fetchOrderPresence(conf, []), null);
    global.PRESENCE = null;
  });
  const r0 = await runDownload({ ...conf, ignoreBefore: Date.now() + 1000 }, new Set(), () => {});
  await t('Resetten sonra eski siparisler otomatik inmez', () => assert.strictEqual(r0.files.length, 0));
  const r3 = await runDownload({ ...conf, redownloadFrom: 2267 }, done, () => {});
  await t('Yeniden indir: dosya zaten varsa kopya olusturmaz', () => { assert.strictEqual(r3.files.length, 0); assert.strictEqual(r3.skipped, 2); });
  for (const wd of F.workDirs(r.folder)) for (const f of fs.readdirSync(wd)) if (f.startsWith('2267')) fs.rmSync(path.join(wd, f));
  orders.forEach((o) => { if (/2267/.test(o.name)) o.displayFulfillmentStatus = 'FULFILLED'; });
  const rs = await runDownload({ ...conf, redownloadFrom: 2267, redownloadUnshipped: true }, done, () => {});
  await t('Yeniden indir: sadece gonderilmemis secilince kargoya verilmis siparis inmez', () => { assert.deepStrictEqual(rs.files, []); assert.strictEqual(rs.shipped, 1); assert.strictEqual(rs.payments.find((p) => p.no === 2267).shipped, true); });
  orders.forEach((o) => { delete o.displayFulfillmentStatus; });
  const r4 = await runDownload({ ...conf, redownloadFrom: 2267 }, done, () => {});
  await t('Yeniden indir: #2267 ve sonrasi tekrar iner, oncekiler inmez (yeni bilgisayar)', () =>
    assert.deepStrictEqual(r4.files.sort(), ['2267-15x21-Cercevesiz-Urun-2.png', '2267-21x30-Beyaz-Urun-1-2Adet.png']));
  await t('Teeinblue duzeltmesi: ayni linkte yenilenen resim bulunur, eskisi degisir', async () => {
    const D = require('../src/main/downloader');
    const links = D.designLinks([...orders].map((o) => JSON.parse(JSON.stringify(o).replace(/URL/g, conf._baseUrl + '/f'))), done, conf.colorWords);
    assert.deepStrictEqual(links.map((l) => l.stem).sort(), ['2266-30x42-Siyah', '2267-15x21-Cercevesiz-Urun-2', '2267-21x30-Beyaz-Urun-1-2Adet']);
    assert.strictEqual((await D.findStale(dl, links)).length, 0);
    const f = F.listOrders(dl, 30).flatMap((g) => g.files).find((x) => x.name === '2266-30x42-Siyah.png').path;
    F.moveToArranged(f);
    global.EDITED = { '/f/a.png': { at: Date.now() + 5000, body: 'yeni-tasarim' } };
    const st = await D.findStale(dl, links);
    assert.deepStrictEqual(st.map((l) => [l.order, l.local.done]), [[2266, true]]);
    const meta = { created: Date.now() - 1000, items: [{ fileName: '2266-30x42-Siyah.png', order: 2266 }] };
    assert.deepStrictEqual(F.staleOrders({ ...meta, created: Date.now() + 1000 }, F.fileTimes(dl)), []);
    // Cop kutusu hata verirse eski dosya durur, gecici dosya kalmaz
    await assert.rejects(D.replaceDesign(st[0], { trash: async () => { throw new Error('kilitli'); } }));
    assert.deepStrictEqual(fs.readdirSync(path.dirname(st[0].local.path)), ['2266-30x42-Siyah.png']);
    assert.strictEqual(await D.replaceDesign(st[0], { trash: async (p) => fs.rmSync(p), requeue: true }), true);
    assert.strictEqual(fs.readFileSync(f, 'utf8'), 'yeni-tasarim');   // basilmis eski hali: yenisi siraya dondu
    assert.deepStrictEqual(F.staleOrders(meta, F.fileTimes(dl)), [2266]);
    // Icerik ayniysa dokunulmaz
    const again = (await D.findStale(dl, links, true)).find((l) => l.order === 2266);
    assert.strictEqual(await D.replaceDesign(again, { trash: async () => { throw new Error('dokunmamali'); } }), false);
    global.EDITED = {};
  });
  await t('musteri notu: not + sepet ozellikleri, sistem alanlari haric', () => {
    const { orderNote } = require('../src/main/downloader');
    assert.strictEqual(orderNote({ note: ' Hediye paketi olsun ', customAttributes: [{ key: '_teeinblue', value: 'x' }, { key: 'Hediye notu', value: 'İyi ki doğdun' }, { key: 'utm_source', value: 'ig' }, { key: 'Bos', value: ' ' }] }), 'Hediye paketi olsun');
    assert.strictEqual(orderNote({ note: null, customAttributes: [] }), '');
    assert.strictEqual(orderNote({ note: 'https://app.teeinblue.com/preview/abc\nhttps://cdn.shopify.com/x.png', customAttributes: [{ key: 'Personalization', value: 'https://teeinblue.com/p/1' }, { key: 'Design link', value: 'abc' }] }), '');
  });
  await t('duzenlenen siparis: kaldirilan urun basilmaz, tasarim yeni olcuye tasinir', () => {
    const { printItems } = require('../src/main/downloader');
    const L = (k) => [{ key: '_customization_id', value: 'c' }, { key: '_tib_design_link_1', value: 'https://x/' + k + '.png' }];
    const r = printItems([
      { title: 'Forma', variantTitle: 'Çerçeveli Poster / Siyah / 30x42 cm', quantity: 1, currentQuantity: 0, customAttributes: L('a') },
      { title: 'Forma', variantTitle: 'Çerçeveli Poster / Siyah / 50x70 cm', quantity: 1, currentQuantity: 1, customAttributes: [] },
      { title: 'Baska', variantTitle: 'Çerçeveli Poster / Beyaz / 30x42 cm', quantity: 2, currentQuantity: 1, customAttributes: L('b') },
      { title: 'Kaldirildi', variantTitle: 'Çerçeveli Poster / Beyaz / 30x42 cm', quantity: 1, currentQuantity: 0, customAttributes: L('c') },
    ], ['Siyah', 'Beyaz']);
    assert.strictEqual(r.items.length, 2);
    assert.strictEqual(r.items[0].url, 'https://x/a.png'); assert.strictEqual(r.items[0].size, '50x70'); assert.strictEqual(r.items[0].moved, true);
    assert.strictEqual(r.items[1].qty, 1);
    assert.strictEqual(r.missing, false);
  });
  await t('geliver telefon bicimi', () => {
    const K = require('../src/main/kargo');
    assert.strictEqual(K.geliverPhone('0545 600 60 14'), '+905456006014');
    assert.strictEqual(K.geliverPhone('+90 (545) 600-6014'), '+905456006014');
    assert.strictEqual(K.geliverPhone('5456006014'), '+905456006014');
    assert.strictEqual(K.geliverPhone('', '905456006014'), '+905456006014');
    assert.strictEqual(K.geliverPhone('0312 111 22 33'), '');
  });
  await t('ebat alt klasorleri: dosyalar gun klasoru altinda ebada gore', () => {
    const day = path.join(root, '22-12-26-SIPARISLER');
    for (const [d, n] of [['30x42', '2350-30x42-Siyah.png'], ['70x100', '2352-70x100-Siyah.png'], ['', '2349-30x42-Siyah.png']]) {
      fs.mkdirSync(path.join(day, d), { recursive: true }); fs.writeFileSync(path.join(day, d, n), 'x');
    }
    fs.mkdirSync(path.join(day, '_Sayfalar'), { recursive: true });
    assert.strictEqual(F.sizeDirName('30x42'), '30x42'); assert.strictEqual(F.sizeDirName(''), '');
    const it = F.pendingItems(root, [], {}).items.filter((i) => /^23(49|50|52)$/.test(String(i.order)));
    assert.deepStrictEqual(it.map((i) => i.order).sort(), [2349, 2350, 2352]);
    assert.strictEqual(it.find((i) => i.order === 2352).size, '70x100');
    F.moveToArranged(path.join(day, '70x100', '2352-70x100-Siyah.png'));
    assert.ok(fs.existsSync(path.join(day, '70x100', '_Dizildi', '2352-70x100-Siyah.png')));
    const files = F.listOrders(root, 30).flatMap((g) => g.files).filter((f) => /^23(49|50|52)-/.test(f.name));
    assert.strictEqual(files.length, 3); assert.strictEqual(files.find((f) => f.name.startsWith('2352')).status, 'arranged');
  });

  console.log('Baski alti kodu');
  const Kod = require('../src/main/kod');
  await t('baski kodu: sadece rakam, cift uzunluk, kontrol rakami; cozulunce ayni bilgiler', () => {
    for (const [o, u, c] of [[3208, 0, 1], [3207, 2, 1], [12045, 1, 3], [1234567, 0, 1], [9, 0, 1]]) {
      const code = Kod.pieceCode(o, u, c, '50x70', 'Naturel');
      assert.match(code, /^99\d+$/); assert.strictEqual(code.length % 2, 0); assert.ok(Kod.luhnOk(code));
      const p = Kod.parseCode(code);
      assert.deepStrictEqual([p.no, p.urun, p.copy, p.vh, p.scanned], [o, u, c, Kod.variantHash('50x70', 'Naturel'), true]);
    }
    assert.strictEqual(Kod.pieceCode(0, 0, 1, '', ''), null);
  });
  await t('elle yazilan siparis numarasi baski kodu sanilmaz; bozuk kod kabul edilmez', () => {
    assert.deepStrictEqual(Kod.parseCode('3208'), { no: 3208, scanned: false });
    assert.deepStrictEqual(Kod.parseCode(' #3208 '), { no: 3208, scanned: false });
    assert.deepStrictEqual(Kod.parseCode('1234567'), { no: 1234567, scanned: false });
    // kargo firmasinin takip barkodu (uzun sayi) siparis numarasi sanilmaz
    assert.strictEqual(Kod.parseCode('10923456781'), null); assert.strictEqual(Kod.parseCode('8800003301'), null);
    assert.strictEqual(Kod.parseCode(''), null); assert.strictEqual(Kod.parseCode('abc'), null);
    const code = Kod.pieceCode(3208, 0, 1, '30x42', 'Siyah');
    const bozuk = code.slice(0, 5) + String((Number(code[5]) + 1) % 10) + code.slice(6);   // bir rakami yanlis okunmus
    assert.strictEqual(Kod.parseCode(bozuk), null);
  });
  await t('olcu ya da renk degisince ozet degisir (eski baski yakalanir)', () => {
    assert.notStrictEqual(Kod.variantHash('30x42', 'Siyah'), Kod.variantHash('50x70', 'Siyah'));
    assert.notStrictEqual(Kod.variantHash('50x70', 'Siyah'), Kod.variantHash('50x70', 'Naturel'));
    assert.strictEqual(Kod.variantHash('50x70', 'Naturel'), Kod.variantHash('50X70', 'NATUREL'));
  });
  await t('renk karti kodu', () => {
    assert.deepStrictEqual(Kod.parseCode(Kod.colorCode('Naturel')), { color: 'NATUREL' });
    assert.deepStrictEqual(Kod.parseCode(Kod.colorCode('Beyaz')), { color: 'BEYAZ' });
    assert.strictEqual(Kod.colorCode('Mor'), null);
  });
  await t('Code 128: her simge 11 modul, tablo benzersiz, bilinen ornek dogru', () => {
    assert.strictEqual(Kod.C128.length, 107); assert.strictEqual(new Set(Kod.C128).size, 107);
    Kod.C128.forEach((p, i) => assert.strictEqual([...p].reduce((a, c) => a + Number(c), 0), i === 106 ? 13 : 11));
    // "1234" -> Baslangic C (105), 12, 34, kontrol (105 + 12*1 + 34*2) % 103 = 82, Bitis
    const mods = Kod.code128C('1234').join('');
    const pat = (v) => [...Kod.C128[v]].map((w, i) => String(i % 2 === 0 ? 1 : 0).repeat(Number(w))).join('');
    assert.strictEqual(mods, [105, 12, 34, 82, 106].map(pat).join(''));
    assert.throws(() => Kod.code128C('123'));
  });
  await t('serit: cercevesizde yok, siyah disi renk vurgulu, dar tasarimda yazi kisalir, PNG gecerli', () => {
    assert.strictEqual(Kod.makeStrip({ order: 3300, urun: 0, copy: 1, size: '21x30', color: 'Cercevesiz', k: 1, n: 1 }), null);
    const a = Kod.makeStrip({ order: 3207, urun: 1, copy: 1, size: '50x70', color: 'Naturel', k: 1, n: 2 }, { dpi: 300, heightMm: 3.2 });
    assert.strictEqual(a.text, '#3207 1/2 NATUREL 50X70'); assert.strictEqual(a.bitmap.height, 38);
    assert.ok(a.bitmap.width / 300 * 25.4 < 90, 'serit 90 mm den kisa');
    const dar = Kod.makeStrip({ order: 3207, urun: 1, copy: 1, size: '50x70', color: 'Naturel', k: 1, n: 2 }, { dpi: 300, maxWidthPx: 700 });
    assert.ok(dar.bitmap.width <= 700 && dar.text.length < a.text.length && dar.text.startsWith('#3207'));
    assert.strictEqual(Kod.makeStrip({ order: 3207, urun: 1, copy: 1, size: '50x70', color: 'Siyah', k: 1, n: 1 }, { maxWidthPx: 200 }), null);
    const png = Kod.png(a.bitmap, 300);
    assert.strictEqual(png.slice(1, 4).toString(), 'PNG'); assert.strictEqual(png.readUInt32BE(16), a.bitmap.width); assert.strictEqual(png.readUInt32BE(20), 38);
    assert.strictEqual(png[25], 2, 'RGB, saydamlik yok');
    const idat = png.indexOf('IDAT'); const raw = require('zlib').inflateSync(png.slice(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    assert.strictEqual(raw.length, (a.bitmap.width * 3 + 1) * 38);
  });
  await t('siparisin parcalari: 1/2 sirasi, adetli dosya, duzenlenen sipariste en yeni dosya', () => {
    const r2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-parca-'));
    const day = path.join(r2, '21-12-26-SIPARISLER');
    fs.mkdirSync(path.join(day, '50x70', '_Dizildi'), { recursive: true }); fs.mkdirSync(path.join(day, '30x42'), { recursive: true });
    fs.writeFileSync(path.join(day, '50x70', '_Dizildi', '3207-50x70-Naturel-Urun-1.png'), 'x');
    fs.writeFileSync(path.join(day, '30x42', '3207-30x42-Beyaz-Urun-2-2Adet.png'), 'x');
    fs.writeFileSync(path.join(day, '30x42', '3208-30x42-Siyah.png'), 'x');
    fs.writeFileSync(path.join(day, '50x70', '3208-50x70-Siyah.png'), 'x');
    fs.utimesSync(path.join(day, '30x42', '3208-30x42-Siyah.png'), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    const pc = F.orderPieces(r2);
    assert.strictEqual(pc.get(3207).total, 3);
    assert.deepStrictEqual([pc.get(3207).index.get('1-1'), pc.get(3207).index.get('2-1'), pc.get(3207).index.get('2-2')], [1, 2, 3]);
    assert.strictEqual(pc.get(3208).total, 1, 'eski olcunun dosyasi sayilmaz');
    fs.rmSync(r2, { recursive: true, force: true });
  });
  await t('Photoshop betigi (sahte Photoshop): serit alt kenarda, cevrik baskida tasarimla doner, hata baskiyi durdurmaz', () => {
    const { runJsx } = require('./ps-mock');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-jsx-'));
    const st = Kod.makeStrip({ order: 3207, urun: 1, copy: 1, size: '30x42', color: 'Naturel', k: 1, n: 2 }, { dpi: 300, heightMm: 3.2 });
    const stripFile = path.join(dir, 'kod-1.png'); fs.writeFileSync(stripFile, Kod.png(st.bitmap, 300));
    const px = (mm) => Math.round(mm * 300 / 25.4);
    const strip = { file: stripFile, leftMm: 8, bottomMm: 1 };
    const job = { dpi: 300, keepOpen: true, resultPath: path.join(dir, 'result.json'), progressPath: path.join(dir, 'progress.txt'), sheets: [{
      title: 'Sayfa-01', out: path.join(dir, 'Sayfa-01.psd'), widthMm: 609.6, lengthMm: 720.01, items: [
        { src: '/a.png', name: 'duz', xMm: 3, yMm: 3, wMm: 300, hMm: 420, rotated: false, card: false, strip },
        { src: '/b.png', name: 'cevrik', xMm: 304, yMm: 3, wMm: 210, hMm: 300, rotated: true, card: false, strip },
        { src: '/c.png', name: 'seritsiz', xMm: 3, yMm: 430, wMm: 150, hMm: 210, rotated: false, card: false, strip: null },
        { src: '/d.png', name: 'serit-dosyasi-yok', xMm: 160, yMm: 430, wMm: 150, hMm: 210, rotated: false, card: false, strip: { file: path.join(dir, 'yok.png'), leftMm: 8, bottomMm: 1 } },
        { src: '/kart.png', name: 'kart', xMm: 320, yMm: 430, wMm: 90, hMm: 140, rotated: false, card: true, strip: null }] }] };
    const jobPath = path.join(dir, 'job.json'); fs.writeFileSync(jobPath, JSON.stringify(job));
    const src = { '/a.png': { w: 3508, h: 4961 }, '/b.png': { w: 2481, h: 3508 }, '/c.png': { w: 1754, h: 2481 }, '/d.png': { w: 1754, h: 2481 }, '/kart.png': { w: 1063, h: 1654 } };
    const env = runJsx(path.join(__dirname, '..', 'src', 'jsx', 'build.jsx'), jobPath, src);
    const res = JSON.parse(fs.readFileSync(job.resultPath, 'utf8'));
    assert.strictEqual(res.ok, true); assert.strictEqual(res.sheets[0].ok, true, JSON.stringify(res.sheets[0].errors));
    assert.strictEqual(res.sheets[0].warnings.length, 1); assert.match(res.sheets[0].warnings[0], /serit-dosyasi-yok: kod eklenemedi/);
    const lay = Object.fromEntries(env.sheets[0].layers.map((l) => [l.name, l.marks]));
    const near = (a, b, m) => assert.ok(Math.abs(a - b) <= 1.01, `${m}: ${a} != ${b}`);
    // duz: tasarim (3,3) mm'de 300x420; serit soldan 8 mm, alt kenardan 1 mm
    const d = lay.duz.find((m) => m.name === 'tasarim'), s1 = lay.duz.find((m) => m.name === 'serit');
    near(d.x, px(3), 'tasarim x'); near(d.y, px(3), 'tasarim y'); near(d.w, px(300), 'tasarim en'); near(d.h, px(420), 'tasarim boy');
    near(s1.x - d.x, px(8), 'serit soldan'); near((d.y + d.h) - (s1.y + s1.h), px(1), 'serit alttan'); near(s1.h, 38, 'serit yuksekligi');
    assert.ok(s1.x + s1.w < d.x + d.w, 'serit tasarimin icinde');
    // cevrik (saat yonunde 90): tasarimin alt kenari sayfada sol kenar olur; serit o kenarda dikey durur
    const dc = lay.cevrik.find((m) => m.name === 'tasarim'), s2 = lay.cevrik.find((m) => m.name === 'serit');
    near(dc.w, px(300), 'cevrik en'); near(dc.h, px(210), 'cevrik boy'); near(dc.x, px(304), 'cevrik x');
    near(s2.x - dc.x, px(1), 'cevrik serit kenardan'); near(s2.y - dc.y, px(8), 'cevrik serit bastan'); near(s2.w, 38, 'cevrik serit kalinligi');
    // seritsiz ve hatali olanlarda sadece tasarim var; hic biri sayfanin ortasinda serit birakmamis
    assert.deepStrictEqual(lay.seritsiz.map((m) => m.name), ['tasarim']); assert.deepStrictEqual(lay['serit-dosyasi-yok'].map((m) => m.name), ['tasarim']);
    assert.deepStrictEqual(lay.kart.map((m) => m.name), ['tasarim']);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await t('ortak durum: paketlendi bilgisi bilgisayarlar arasinda paylasilir, geri alma kazanir', () => {
    const Sh = require('../src/main/shared');
    let r = Sh.merge({}, { packed: { 3208: 1000 } }, { root: '/x', station: 'Paket-1', now: 2000 });
    r = Sh.merge(r.S, {}, { root: '/y', station: 'Baski-1', now: 3000 });
    assert.strictEqual(r.L.packed['3208'], 1000); assert.strictEqual(r.L.packedBy['3208'], 'Paket-1');
    r = Sh.merge(r.S, { packedOff: { 3208: 4000 } }, { root: '/y', station: 'Baski-1', now: 4000 });
    r = Sh.merge(r.S, { packed: { 3208: 1000 } }, { root: '/x', station: 'Paket-1', now: 5000 });
    assert.strictEqual(r.L.packed['3208'], undefined); assert.strictEqual(r.L.packedOff['3208'], 4000);
  });

  await t('ortak durum: Trendyol listesinden kaldirilan siparis diger bilgisayarda da kalkar, geri getirme kazanir, eskiyen silinir', () => {
    const Sh = require('../src/main/shared');
    const D = 864e5;
    let r = Sh.merge({}, { tyHidden: { 10666000105: 1000 } }, { root: '/x', station: 'PC-1', now: 2000 });
    assert.deepStrictEqual([r.L.tyHidden, r.L.tyHiddenOff], [{ 10666000105: 1000 }, {}]);
    r = Sh.merge(r.S, {}, { root: '/y', station: 'PC-2', now: 3000 });                                   // diger bilgisayar gorur
    assert.deepStrictEqual(r.L.tyHidden, { 10666000105: 1000 });
    r = Sh.merge(r.S, { tyHiddenOff: { 10666000105: 4000 } }, { root: '/y', station: 'PC-2', now: 4000 });   // PC-2 geri getirdi
    assert.deepStrictEqual([r.L.tyHidden, r.L.tyHiddenOff], [{}, { 10666000105: 4000 }]);
    r = Sh.merge(r.S, { tyHidden: { 10666000105: 1000 } }, { root: '/x', station: 'PC-1', now: 5000 });      // PC-1'in eski bilgisi geri getirmeyi ezmez
    assert.deepStrictEqual([r.L.tyHidden, r.L.tyHiddenOff], [{}, { 10666000105: 4000 }]);
    r = Sh.merge(r.S, { tyHidden: { 10666000105: 6000 } }, { root: '/x', station: 'PC-1', now: 6000 });      // sonra yeniden kaldirilirsa o gecerli
    assert.deepStrictEqual([r.L.tyHidden, r.L.tyHiddenOff], [{ 10666000105: 6000 }, {}]);
    r = Sh.merge(r.S, {}, { root: '/x', station: 'PC-1', now: 6000 + 61 * D });                              // 60 gunden eski kayit silinir
    assert.deepStrictEqual([r.L.tyHidden, r.S.tyHidden], [{}, {}]);
    // eski surumun yazdigi dosyada alan yok: bos sayilir
    assert.deepStrictEqual(Sh.merge({ v: 1 }, {}, { root: '/x', station: 'PC-1', now: 1 }).L.tyHidden, {});
  });

  console.log('Paketleme');
  const Paket = require('../src/main/paket');
  const { fetchOrderForPack } = require('../src/main/downloader');
  await t('tek siparisin o anki hali Shopify\'dan (sahte sunucu); olmayan siparis null', async () => {
    const o = await fetchOrderForPack(conf, 2266);
    assert.strictEqual(o.no, 2266); assert.strictEqual(o.name, 'Ali Veli'); assert.strictEqual(o.financial, 'PENDING'); assert.strictEqual(o.cancelled, false);
    assert.strictEqual(o.lineItems.length, 1);
    assert.strictEqual(await fetchOrderForPack(conf, 9999), null);
    assert.strictEqual((await fetchOrderForPack(conf, 2270)).cancelled, true);
    global.DENY_PII = true; const o2 = await fetchOrderForPack(conf, 2266); global.DENY_PII = false;
    assert.strictEqual(o2.pii, false); assert.strictEqual(o2.name, ''); assert.strictEqual(o2.no, 2266);
  });
  await t('paketleme listesi: yalnizca istenen siparislerin kisa bilgisi; musteri bilgisi kapaliysa adsiz gelir', async () => {
    const { fetchOrderBriefs } = require('../src/main/downloader');
    const rows = await fetchOrderBriefs(conf, [2266, 2270, 9999]);
    assert.deepStrictEqual(rows.map((x) => x.no).sort(), [2266, 2270]);          // sunucu fazlasini dondurse de suzulur; olmayan siparis gelmez
    const o = rows.find((x) => x.no === 2266);
    assert.strictEqual(o.name, 'Ali Veli'); assert.strictEqual(o.cancelled, false); assert.strictEqual(rows.find((x) => x.no === 2270).cancelled, true);
    assert.deepStrictEqual(await fetchOrderBriefs(conf, []), []);
    global.DENY_PII = true; const r2 = await fetchOrderBriefs(conf, [2266]); global.DENY_PII = false;
    assert.strictEqual(r2.length, 1); assert.strictEqual(r2[0].name, '');
  });
  const LI = (title, variant, q, key) => ({ title, variantTitle: variant, quantity: q, currentQuantity: q, customAttributes: key ? [{ key: '_customization_id', value: key }, { key: '_tib_design_link_1', value: 'https://x/' + key + '.png' }] : [] });
  const two = [LI('Forma', 'Çerçeveli Poster / Naturel / 50x70 cm', 1, 'a'), LI('Baba Çocuk', 'Çerçeveli Poster / Beyaz / 30x42 cm', 2, 'b'), LI('Poster Çerçevesi', 'Siyah / 30x42', 1, null)];
  await t('parcalar: her tasarim adet kadar parca, dosya adi indirmeyle ayni, baskisiz urun ayri listede', () => {
    const r = Paket.piecesFromOrder(3207, two, ['Siyah', 'Beyaz', 'Naturel']);
    assert.deepStrictEqual(r.pieces.map((p) => `${p.key}:${p.k}/${p.n}:${p.name}`), ['1-1:1/3:3207-50x70-Naturel-Urun-1', '2-1:2/3:3207-30x42-Beyaz-Urun-2-2Adet', '2-2:3/3:3207-30x42-Beyaz-Urun-2-2Adet']);
    assert.deepStrictEqual(r.others, [{ title: 'Poster Çerçevesi', variant: 'Siyah / 30x42', qty: 1 }]);
    assert.strictEqual(r.pieces[0].frame.black, false); assert.strictEqual(r.pieces[0].frame.label, 'Naturel');
    const one = Paket.piecesFromOrder(3208, [LI('Forma', 'Çerçeveli Poster / Siyah / 30x42 cm', 1, 'c')], ['Siyah']);
    assert.strictEqual(one.pieces[0].key, '0-1'); assert.strictEqual(one.pieces[0].frame.black, true);
    assert.strictEqual(Paket.frameOf('Cercevesiz').none, true); assert.strictEqual(Paket.frameOf('').black, true);
    const f = Paket.piecesFromFiles([{ name: '3208-30x42-Siyah.png', urun: 0, qty: 1, size: '30x42', color: 'Siyah', mtime: 1 }, { name: '3208-50x70-Siyah.png', urun: 0, qty: 1, size: '50x70', color: 'Siyah', mtime: 2 }]);
    assert.strictEqual(f.length, 1); assert.strictEqual(f[0].size, '50x70');
  });
  const ord = (x = {}) => ({ no: 3207, cancelled: false, financial: 'PAID', fulfillment: 'UNFULFILLED', gateways: ['PayTR'], shipping: 'Standart Kargo', ...x });
  const P3 = Paket.piecesFromOrder(3207, two, ['Siyah', 'Beyaz', 'Naturel']).pieces;
  const gel = (x = {}) => ({ type: 'geliver', kind: 'ready', paid: true, hasOffer: true, ...x });
  const scanOf = (u, c, size, color) => Kod.parseCode(Kod.pieceCode(3207, u, c, size, color));
  const V = (x) => Paket.verdict({ no: 3207, order: ord(), pieces: P3, localCount: 2, cargo: gel(), ...x });
  await t('karar: sorunsuz siparis paketlenir; okutulan parca bulunur', () => {
    const v = V({ scan: scanOf(2, 2, '30x42', 'Beyaz') });
    assert.strictEqual(v.state, 'ok'); assert.deepStrictEqual(v.scan, { key: '2-2', exact: true });
    assert.strictEqual(V({ scan: { no: 3207, scanned: false } }).state, 'ok');
  });
  await t('karar: iptal, iade, havale, sorunlu, zaten paketlendi, kargoya verilmis durdurur', () => {
    const code = (x) => V(x).stops.map((s) => s.code);
    assert.deepStrictEqual(code({ order: ord({ cancelled: true }) }), ['iptal']);
    assert.deepStrictEqual(code({ order: ord({ financial: 'REFUNDED' }) }), ['iade']);
    assert.deepStrictEqual(code({ order: ord({ financial: 'PENDING', gateways: ['Havale/Eft'] }) }), ['havale']);
    assert.deepStrictEqual(code({ order: ord({ financial: 'PENDING', gateways: ['Cash on Delivery (COD)'], shipping: 'Kapıda Ödeme' }), cargo: { type: 'cod' } }), []);
    assert.deepStrictEqual(code({ sorunlu: { not: 'isim AHMET olacak', by: 'Telefon' } }), ['sorunlu']);
    assert.match(V({ sorunlu: { not: 'isim AHMET olacak' } }).stops[0].text, /isim AHMET olacak/);
    assert.deepStrictEqual(code({ packed: { at: Date.now() - 3600e3, by: 'Paket-1' } }), ['paketlendi']);
    assert.deepStrictEqual(code({ order: ord({ fulfillment: 'FULFILLED' }), cargo: { type: 'cod', shipped: true } }), ['gonderildi']);
    assert.deepStrictEqual(code({ cargo: gel({ kind: 'done', shipped: true }) }), ['gonderildi']);
    // etiket alinmis ama paket ofisteyse Shopify "gonderildi" dese de durdurmaz
    assert.deepStrictEqual(code({ order: ord({ fulfillment: 'FULFILLED' }), cargo: gel({ kind: 'ready' }) }), []);
    assert.strictEqual(V({ order: ord({ cancelled: true }) }).state, 'stop');
  });
  await t('karar: basildiktan sonra degisen siparis (eski olcu/renk, kaldirilan urun) durdurur', () => {
    const eski = V({ scan: scanOf(1, 1, '30x42', 'Naturel') });   // 1. urun artik 50x70
    assert.deepStrictEqual(eski.stops.map((s) => s.code), ['degisti']); assert.match(eski.stops[0].text, /50x70 Naturel/);
    assert.deepStrictEqual(V({ scan: scanOf(5, 1, '21x30', 'Siyah') }).stops.map((s) => s.code), ['degisti']);
    // urun sirasi kaymis ama ayni olcu ve renkte parca var: uyariyla kabul
    const kay = V({ scan: scanOf(0, 1, '50x70', 'Naturel') });
    assert.strictEqual(kay.state, 'warn'); assert.strictEqual(kay.scan.key, '1-1'); assert.strictEqual(kay.warns[0].code, 'degisti-uyari');
  });
  await t('karar: siparis yok / Shopify\'a ulasilamadi / adres hatasi / kargo kaydi yok', () => {
    assert.deepStrictEqual(Paket.verdict({ no: 9999, order: null, pieces: [], localCount: 0 }).stops.map((s) => s.code), ['yok']);
    const off = Paket.verdict({ no: 3207, order: null, shopError: 'zaman aşımı', pieces: P3, localCount: 2, cargo: { type: null } });
    assert.strictEqual(off.state, 'warn'); assert.deepStrictEqual(off.warns.map((w) => w.code), ['shopify-yok']);
    assert.deepStrictEqual(V({ cargo: { type: null } }).warns.map((w) => w.code), ['kargo-yok']);
    assert.match(V({ cargo: { type: null, error: 'Geliver 10 saniyede yanıt vermedi' } }).warns[0].text, /Geliver 10 saniyede/);
    assert.deepStrictEqual(V({ cargo: gel({ kind: 'offer', addrError: 'İlçe bilgisi eksik' }) }).stops.map((s) => s.code), ['adres']);
    assert.deepStrictEqual(V({ cargo: gel({ kind: 'offer', hasOffer: false }) }).warns.map((w) => w.code), ['teklif-yok']);
    assert.deepStrictEqual(V({ missing: true }).warns.map((w) => w.code), ['tasarim-yok']);
  });
  await t('karar: Shopify\'a ulasilamazsa okutulan baski indirilen dosyalarla eslesir', () => {
    const files = [{ name: '3207-50x70-Naturel.png', urun: 0, qty: 1, size: '50x70', color: 'Naturel', mtime: 1 }];
    const pieces = Paket.piecesFromFiles(files);
    const base = { no: 3207, order: null, shopError: 'fetch failed', pieces, missing: false, localCount: 1, sorunlu: null, packed: null, cargo: { type: null } };
    let v = Paket.verdict({ ...base, scan: Kod.parseCode(Kod.pieceCode(3207, 0, 1, '50x70', 'Naturel')) });
    assert.strictEqual(v.state, 'warn'); assert.deepStrictEqual(v.scan, { key: '0-1', exact: true });
    assert.ok(v.warns.some((w) => w.code === 'shopify-yok'));
    // eski olcuyle basilmis baski: en yeni dosya baska olcude -> durur
    v = Paket.verdict({ ...base, scan: Kod.parseCode(Kod.pieceCode(3207, 0, 1, '30x42', 'Naturel')) });
    assert.deepStrictEqual(v.stops.map((x) => x.code), ['degisti']);
    // dosyalarda hic olmayan urun: durdurmaz, uyarir
    v = Paket.verdict({ ...base, scan: Kod.parseCode(Kod.pieceCode(3207, 2, 1, '30x42', 'Siyah')) });
    assert.strictEqual(v.state, 'warn'); assert.ok(v.warns.some((w) => w.code === 'degisti-uyari'));
  });
  await t('islem: fis yazdir / sadece paketle / once kargo al / fissiz', () => {
    const A = (c, v = { state: 'ok' }) => Paket.actionOf(v, c).kind;
    assert.strictEqual(A({ type: 'cod' }), 'print'); assert.strictEqual(A(gel()), 'print');
    assert.strictEqual(A(gel({ labelAt: Date.now() })), 'mark');
    assert.strictEqual(A(gel({ kind: 'offer', price: 167.19 })), 'buy'); assert.strictEqual(Paket.actionOf({ state: 'ok' }, gel({ kind: 'offer', price: 167.19 })).price, 167.19);
    assert.strictEqual(A(gel({ kind: 'offer', paid: false })), 'nolabel'); assert.strictEqual(A({ type: null }), 'nolabel');
    assert.strictEqual(A({ type: 'cod' }, { state: 'stop' }), 'none');
  });
  await t('Geliver: siparisin gonderisi dizinden bulunur (liste ucunda siparise gore arama yok); yeni gonderi icin yalnizca ilk sayfa cekilir', async () => {
    const S = (no, st, h, gid) => SH(no, st, h, { order: { orderCode: '#' + no, orderNumber: gid } });
    const p1 = [S(3207, 'TRACKING_CODE_CREATED', 1, '7971127230525'), S(3100, 'SHIPPED', 5, '7971100000000')];
    const p2 = [S(3050, 'GOT_OFFERS', 30, '7971000000001'), S(3207, 'DELIVERED', 40, '555')];   // baska magazanin ayni numarali siparisi
    const seen = [];
    const f = async (url, o) => { const u = new URL(url); assert.strictEqual(o.headers.Authorization, 'Bearer tok');
      assert.deepStrictEqual([...u.searchParams.keys()].sort(), ['limit', 'page']);           // yalnizca belgelenmis parametreler
      const p = Number(u.searchParams.get('page')); seen.push(p);
      return new Response(JSON.stringify({ result: true, totalPages: 2, data: p === 1 ? p1 : p === 2 ? p2 : [] }), { status: 200 }); };
    const ix = K.shipmentIndex({ freshMs: 0 });
    let l = await ix.forOrder('tok', 3207, 'gid://shopify/Order/7971127230525', f);
    assert.deepStrictEqual(seen, [1, 2]);                                                       // ilk seferde tum sayfalar
    assert.strictEqual(l.length, 1); assert.strictEqual(l[0].gid, '7971127230525'); assert.strictEqual(K.geliverKind(l[0]), 'ready');
    l = await ix.forOrder('tok', 3050, 'gid://shopify/Order/7971000000001', f);
    assert.strictEqual(l.length, 1); assert.deepStrictEqual(seen, [1, 2]);                      // bilinen siparis: yeniden cekilmez
    p1.unshift(S(3300, 'OFFER_ACCEPTED', 0, '7972000000009'));                                  // az once olusan gonderi
    l = await ix.forOrder('tok', 3300, 'gid://shopify/Order/7972000000009', f);
    assert.strictEqual(l.length, 1); assert.deepStrictEqual(seen, [1, 2, 1]);                   // yalnizca ilk sayfa eklendi
    assert.deepStrictEqual(await ix.forOrder('tok', 9999, 'gid://shopify/Order/1', f), []);
    assert.deepStrictEqual(await K.shipmentIndex().forOrder('', 3207, 'x', f), []);            // anahtar yok: sorgu yapilmaz
    await assert.rejects(K.shipmentIndex().forOrder('tok', 1, '2', async () => new Response('{}', { status: 500 })), /HTTP 500/);
  });
  await t('iptal edilen siparisin tum dosyalari bulunur; bozulan sayfa siraya doner', async () => {
    const rt = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tp-iptal-'));
    const day = path.join(rt, '22-12-26-SIPARISLER');
    const put = (...p) => { const f = path.join(day, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
    put('30x42', '3001-30x42-Siyah.png'); put('50x70', '_Dizildi', '3001-50x70-Siyah-Urun-2.png'); put('_Duzenlendi', '3001-21x30-Siyah.png');
    put('50x70', '_Dizildi', '3002-50x70-Siyah.png'); put('50x70', '3003-50x70-Siyah-3Adet.png');
    const psd = put('_Sayfalar', 'Sayfa-01-4600S.psd');
    const items = ['3001-50x70-Siyah-Urun-2.png', '3002-50x70-Siyah.png', '3003-50x70-Siyah-3Adet.png'].map((n) => ({ fileName: n, order: parseInt(n, 10) }));
    fs.writeFileSync(psd.replace('.psd', '.json'), JSON.stringify({ items }));
    const gone = (no) => no === 3001;
    assert.strictEqual(F.filesOfOrders(rt, gone).length, 3);
    const arr = { '3003-50x70-Siyah-3Adet.png': 2 };
    const r = await F.undoSheet(rt, F.listSheets(rt)[0], arr, gone, async (p) => fs.rmSync(p));
    assert.deepStrictEqual([r.ok, r.restored], [true, 2]);
    assert.ok(fs.existsSync(path.join(day, '50x70', '3002-50x70-Siyah.png')));
    assert.ok(fs.existsSync(path.join(day, '50x70', '_Dizildi', '3001-50x70-Siyah-Urun-2.png')));   // iptal: siraya donmez
    assert.strictEqual(arr['3003-50x70-Siyah-3Adet.png'], 1);
    assert.strictEqual(F.listSheets(rt).length, 0); assert.strictEqual(F.nextSheetNo(path.dirname(psd)), 2);
    // Kaynagi olmayan sayfa bozulmaz
    const p2 = put('_Sayfalar', 'Sayfa-02-4600S.psd');
    fs.writeFileSync(p2.replace('.psd', '.json'), JSON.stringify({ items: [{ fileName: '3009-50x70-Siyah.png', order: 3009 }] }));
    assert.strictEqual((await F.undoSheet(rt, F.listSheets(rt)[0], arr, gone, async (p) => fs.rmSync(p))).ok, false);
    assert.ok(fs.existsSync(p2));
    fs.rmSync(rt, { recursive: true, force: true });
  });
  await t('sayfa bozma ya hep ya hic: yarida kalirsa tasinan dosyalar yerine doner, sayfa durur', async () => {
    const rt = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tp-geri-')), day = path.join(rt, '27-12-26-SIPARISLER');
    const put = (...p) => { const f = path.join(day, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
    const A = '3101-30x42-Siyah.png', B = '3102-30x42-Siyah.png', C = '3103-50x70-Siyah-2Adet.png';
    put('30x42', '_Dizildi', A); put('30x42', '_Dizildi', B); put('50x70', '_Dizildi', C);
    const psd = put('_Sayfalar', 'Sayfa-01-2600S.psd');
    fs.writeFileSync(psd.replace('.psd', '.json'), JSON.stringify({ items: [A, B, C, C].map((n) => ({ fileName: n, order: parseInt(n, 10) })) }));
    const dir = (n) => (n.includes('50x70') ? '50x70' : '30x42'), done = (n) => fs.existsSync(path.join(day, dir(n), '_Dizildi', n)), pend = (n) => fs.existsSync(path.join(day, dir(n), n));
    const yerinde = () => [A, B, C].every((n) => done(n) && !pend(n)) && fs.existsSync(psd) && F.listSheets(rt).length === 1;
    const arr = { 'baska.png': 1 }, rm = async (p) => fs.rmSync(p), sheet = () => F.listSheets(rt)[0];
    // 1) Ikinci dosya tasinamiyor (baska programda acik): ilk tasinan geri konur, sayfa ve dizili sayimi degismez
    const asil = fs.renameSync;
    fs.renameSync = (a, b) => { if (a.endsWith(path.join('_Dizildi', B))) throw Object.assign(new Error('dosya mesgul'), { code: 'EBUSY' }); return asil(a, b); };
    try { await assert.rejects(F.undoSheet(rt, sheet(), arr, () => false, rm), /^Error: 3102-30x42-Siyah\.png sıraya alınamadı \(EBUSY\); başka bir programda açıksa kapatın$/); } finally { fs.renameSync = asil; }
    assert.ok(yerinde()); assert.deepStrictEqual(arr, { 'baska.png': 1 });
    // 2) Dosyalarin hepsi tasindi ama sayfa kaldirilamadi: hepsi geri konur
    let cagri = 0;
    await assert.rejects(F.undoSheet(rt, sheet(), arr, () => false, async () => { cagri++; assert.ok([A, B, C].every(pend)); throw Object.assign(new Error('silinemedi'), { code: 'EPERM' }); }),
      /^Error: sayfa dosyası kaldırılamadı \(EPERM\); Photoshop’ta açıksa kapatın$/);
    assert.strictEqual(cagri, 1); assert.ok(yerinde()); assert.deepStrictEqual(arr, { 'baska.png': 1 });
    // 3) Dosyanin biri geri de konamiyorsa sirada kalir ve dizinde oyle gorunur (sayfa yine durur)
    const where = F.fileIndex(rt);
    fs.renameSync = (a, b) => { if (b.endsWith(path.join('_Dizildi', A))) throw new Error('geri konamadi'); return asil(a, b); };
    try { await assert.rejects(F.undoSheet(rt, sheet(), arr, () => false, async () => { throw new Error('silinemedi'); }, where), /sayfa dosyası kaldırılamadı \(silinemedi\)/); } finally { fs.renameSync = asil; }
    assert.ok(pend(A) && !done(A) && done(B) && done(C) && fs.existsSync(psd));
    assert.deepStrictEqual([where.get(A).done, where.get(B).done, where.get(C).done], [false, true, true]);
    assert.strictEqual(where.get(A).path, path.join(day, '30x42', A));
    // 4) Engel kalkinca ayni dizinle bozulur: sirada duran dosya yerinde kalir, digerleri tasinir; 2 adetlik dosyanin sayimi sifirlanir
    arr[A] = 1;   // (sirada duran dosyanin bir kopyasi bu sayfada dizili sayiliyordu)
    const r = await F.undoSheet(rt, sheet(), arr, () => false, rm, where);
    assert.deepStrictEqual([r.ok, r.restored, r.missing], [true, 3, []]);
    assert.ok([A, B, C].every((n) => pend(n) && !done(n))); assert.ok(!fs.existsSync(psd)); assert.strictEqual(F.listSheets(rt).length, 0);
    assert.deepStrictEqual(arr, { 'baska.png': 1 }); assert.ok([A, B, C].every((n) => where.get(n).done === false));
    fs.rmSync(rt, { recursive: true, force: true });
  });
  await t('dosya dizini: sirada duran dosya one gecer; birden cok sayfa tek dizinle bozulur', async () => {
    const rt = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tp-dizin-')), d1 = path.join(rt, '26-12-26-SIPARISLER'), d2 = path.join(rt, '27-12-26-SIPARISLER');
    const put = (day, ...p) => { const f = path.join(day, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
    const X = '3201-30x42-Siyah.png', Y = '3202-50x70-Siyah-3Adet.png', Z = '3203-30x42-Siyah.png', N = '3201-10x10-NotKarti.png';
    put(d1, '30x42', '_Dizildi', X); put(d2, '30x42', '_Dizildi', X);          // iki gunde de dizili: ilk bulunan (eski gun) gecerli
    put(d1, '50x70', '_Dizildi', Y); put(d1, '10x10', '_Dizildi', N);
    put(d1, '30x42', '_Dizildi', Z); put(d2, '30x42', Z);                      // hem dizili hem sirada (yeniden indirilmis): sirada duran gecerli
    put(d1, '_Duzenlendi', '3299-30x42-Siyah.png'); put(d1, '30x42', 'notlar.txt');   // tasarim klasoru / tasarim dosyasi degil
    const w = F.fileIndex(rt);
    assert.deepStrictEqual([...w.keys()].sort(), [N, X, Y, Z].sort());
    assert.deepStrictEqual(w.get(X), { path: path.join(d1, '30x42', '_Dizildi', X), done: true });
    assert.deepStrictEqual(w.get(Z), { path: path.join(d2, '30x42', Z), done: false });
    assert.strictEqual(F.fileIndex(path.join(rt, 'yok')).size, 0);
    // Bozulursa donecekler: tesekkur karti ve dosyasiz kayit sayilmaz, iptal edilen siparis atlanir, not karti doner, ayni dosya adedince sayilir
    const S = (items) => ({ meta: { items } }), it = (n, x = {}) => ({ fileName: n, order: parseInt(n, 10), ...x });
    let u = F.undoNeeds(S([it(X), it(Y), it(Y), it(N, { note: true }), { card: true }, it(Z, { card: true }), { order: 3201 }, it('3210-30x42-Siyah.png'), it('3211-30x42-Siyah.png')]), (no) => no === 3211, w);
    assert.deepStrictEqual([...u.need], [[X, 1], [Y, 2], [N, 1], ['3210-30x42-Siyah.png', 1]]); assert.deepStrictEqual(u.missing, ['3210-30x42-Siyah.png']);
    u = F.undoNeeds({ meta: null }, () => false, w); assert.deepStrictEqual([u.need.size, u.missing], [0, []]);
    // Bilgisi (.json) olmayan sayfa bozulmaz: icinde ne oldugu bilinmiyor
    let dokunuldu = 0;
    assert.deepStrictEqual(await F.undoSheet(rt, { name: 'Sayfa-09', path: path.join(d2, '_Sayfalar', 'Sayfa-09.psd'), meta: null }, {}, () => false, async () => { dokunuldu++; }, w), { ok: false, missing: [] });
    assert.strictEqual(dokunuldu, 0);
    // 3 adetlik dosyanin iki kopyasi bir sayfada, biri otekinde: ikisi de ayni dizinle bozulur, klasorler yeniden okunmaz
    const sd = path.join(d2, '_Sayfalar'); fs.mkdirSync(sd, { recursive: true });
    const sayfa = (ad, items) => { fs.writeFileSync(path.join(sd, ad + '.psd'), '8BPS'); fs.writeFileSync(path.join(sd, ad + '.json'), JSON.stringify({ items })); };
    sayfa('Sayfa-01-4600S', [it(Y), it(Y), it(X)]); sayfa('Sayfa-02-4600S', [it(Y), it(Z)]);
    const sheets = F.listSheets(rt).sort((a, b) => (a.name < b.name ? -1 : 1)), arr = { [Z]: 1 }, rm = async (p) => fs.rmSync(p);
    const oku = fs.readdirSync; let okuma = 0; fs.readdirSync = (...a) => { okuma++; return oku(...a); };
    try {
      let r = await F.undoSheet(rt, sheets[0], arr, () => false, rm, w);
      assert.deepStrictEqual([r.ok, r.restored], [true, 2]); assert.deepStrictEqual(arr, { [Z]: 1, [Y]: 1 });   // bir kopyasi oteki sayfada dizili
      assert.deepStrictEqual(w.get(Y), { path: path.join(d1, '50x70', Y), done: false }); assert.deepStrictEqual(w.get(X), { path: path.join(d1, '30x42', X), done: false });
      r = await F.undoSheet(rt, sheets[1], arr, () => false, rm, w);
      assert.deepStrictEqual([r.ok, r.restored], [true, 2]); assert.deepStrictEqual(arr, {});
    } finally { fs.readdirSync = oku; }
    assert.strictEqual(okuma, 0);
    assert.ok(fs.existsSync(path.join(d1, '50x70', Y)) && fs.existsSync(path.join(d1, '30x42', X)) && fs.existsSync(path.join(d2, '30x42', Z)));
    assert.ok(fs.existsSync(path.join(d2, '30x42', '_Dizildi', X)) && fs.existsSync(path.join(d1, '30x42', '_Dizildi', Z)));   // kullanilmayan kopyalara dokunulmaz
    assert.strictEqual(F.listSheets(rt).length, 0);
    fs.rmSync(rt, { recursive: true, force: true });
  });
  await t('pazartesi otomatik baski: zaman, aralik ve siparis secimi', () => {
    const Y = require('../src/main/yazdir');
    const mon = (h, m) => new Date(2026, 11, 28, h, m);
    assert.strictEqual(Y.due(mon(6, 29), '06:30', 0), false); assert.strictEqual(Y.due(mon(6, 30), '06:30', 0), true);
    assert.strictEqual(Y.due(mon(8, 31), '06:30', 0), false); assert.strictEqual(Y.due(new Date(2026, 11, 29, 6, 35), '06:30', 0), false);
    assert.strictEqual(Y.due(mon(6, 40), '06:30', mon(6, 30).getTime()), false); assert.strictEqual(Y.due(mon(6, 40), '', 0), false);
    const w = Y.weekend(mon(6, 30));
    assert.strictEqual(w.from, new Date(2026, 11, 26, 12, 0).getTime()); assert.strictEqual(w.to, mon(0, 0).getTime());
    const O = (no, d, x = {}) => ({ no, createdAt: d.toISOString(), note: '', ...x });
    const sun = new Date(2026, 11, 27, 15, 0);
    const r = Y.eligible([O(1, new Date(2026, 11, 26, 11, 59)), O(2, new Date(2026, 11, 26, 12, 0)), O(3, sun, { note: 'hediye' }), O(4, sun, { cancelled: true }),
      O(5, sun, { kotu: true }), O(6, mon(0, 1)), O(7, sun, { fulfillment: 'FULFILLED' }), O(8, sun)], { ...w, hold: (o) => o.kotu });
    assert.deepStrictEqual([...r.ok], [2, 8]); assert.deepStrictEqual(r.out, { iptal: 1, not: 1, tutulan: 1 });
  });
  await t('dogrudan basilan sayfa: PSD olmadan listelenir, bozulunca listeden cikar', async () => {
    const rt = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tp-direct-')), day = path.join(rt, '27-12-26-SIPARISLER');
    fs.mkdirSync(path.join(day, '_Sayfalar'), { recursive: true }); fs.mkdirSync(path.join(day, '50x70', '_Dizildi'), { recursive: true });
    fs.writeFileSync(path.join(day, '50x70', '_Dizildi', '3300-50x70-Siyah.png'), 'x');
    const js = path.join(day, '_Sayfalar', 'Sayfa-01-4600S.json');
    fs.writeFileSync(js, JSON.stringify({ direct: true, items: [{ fileName: '3300-50x70-Siyah.png', order: 3300 }] }));
    fs.writeFileSync(path.join(day, '_Sayfalar', 'Sayfa-02-4600S.json'), JSON.stringify({ items: [] }));   // bozulmus eski sayfa
    const l = F.listSheets(rt); assert.deepStrictEqual(l.map((s) => s.name), ['Sayfa-01-4600S']);
    assert.strictEqual((await F.undoSheet(rt, l[0], {}, () => false, async () => { throw new Error('PSD yok'); })).ok, true);
    assert.strictEqual(F.listSheets(rt).length, 0); assert.ok(fs.existsSync(path.join(day, '50x70', '3300-50x70-Siyah.png')));
    fs.rmSync(rt, { recursive: true, force: true });
  });
  await t('guncelleme: bilgisayar 5 dk kullanilmiyorsa ve is yoksa kendiliginden kurulur', () => {
    const U = require('../src/main/updater');
    const ok = { state: 'ready', enabled: true, busy: false, idleSec: 301 };
    assert.strictEqual(U.shouldAutoInstall(ok), true);
    assert.strictEqual(U.shouldAutoInstall({ ...ok, idleSec: 120 }), false);      // biri calisiyor
    assert.strictEqual(U.shouldAutoInstall({ ...ok, busy: true }), false);        // baski / kontrol / fis penceresi
    assert.strictEqual(U.shouldAutoInstall({ ...ok, enabled: false }), false);    // Tercihler'den kapatilmis
    assert.strictEqual(U.shouldAutoInstall({ ...ok, state: 'downloading' }), false);
  });
  console.log('Not karti');
  await t('ad: 3302-10x10-NotKarti.png bir tasarim gibi cozulur ama not karti oldugu bilinir (eski 10x15 kart da)', () => {
    assert.strictEqual(N.noteName(3302), '3302-10x10-NotKarti.png');
    const i = N.parseName(N.noteName('3302'));
    assert.deepStrictEqual(i, { order: 3302, wCm: 10, hCm: 10, size: '10x10', color: 'NotKarti', urun: 0, qty: 1 });
    assert.ok(N.isNote(i)); assert.ok(N.isNote('notkarti')); assert.ok(N.isNoteName('3302-10x10-NotKarti.png'));
    assert.deepStrictEqual(N.noteNames(3302), ['3302-10x10-NotKarti.png', '3302-10x15-NotKarti.png']);   // guncel ebat once
    assert.ok(N.isNoteName('3302-10x15-NotKarti.png')); assert.strictEqual(N.parseName('3302-10x15-NotKarti.png').hCm, 15);
    assert.ok(!N.isNote({ color: 'Siyah' })); assert.ok(!N.isNoteName('3302-30x42-Siyah.png')); assert.ok(!N.isNoteName('bozuk.png')); assert.ok(!N.isNote(null));
  });
  await t('not karti siraya girer ama urun sayilmaz: parca sayisi, siparis dosyalari', () => {
    const rt = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-not-')), day = path.join(rt, '24-12-26-SIPARISLER');
    for (const d of ['30x42', '50x70', '10x10', '10x15']) fs.mkdirSync(path.join(day, d), { recursive: true });
    fs.writeFileSync(path.join(day, '30x42', '3303-30x42-Beyaz-Urun-2.png'), 'x'); fs.writeFileSync(path.join(day, '50x70', '3303-50x70-Siyah-Urun-1.png'), 'x');
    fs.writeFileSync(path.join(day, '10x10', N.noteName(3303)), 'x');
    const q = F.pendingItems(rt, [], {}).items;
    assert.deepStrictEqual(q.map((i) => [i.fileName, !!i.note]), [['3303-10x10-NotKarti.png', true], ['3303-50x70-Siyah-Urun-1.png', false], ['3303-30x42-Beyaz-Urun-2.png', false]]);
    assert.strictEqual(q[0].w, 100); assert.strictEqual(q[0].h, 100);
    assert.strictEqual(F.orderPieces(rt).get(3303).total, 2);                                       // kart parca degil: baskilar 1/2, 2/2
    assert.strictEqual(F.listOrders(rt, 7)[0].files.length, 2); assert.strictEqual(F.listOrders(rt, 7, true)[0].files.length, 3);
    assert.strictEqual(F.fileTimes(rt).has('3303-10x10-NotKarti.png'), true);                       // kart degisince sayfasi "guncellendi" uyarisi versin
    assert.deepStrictEqual(F.filesOfOrders(rt, (n) => n === 3303).map((f) => f.name).sort(), ['3303-10x10-NotKarti.png', '3303-30x42-Beyaz-Urun-2.png', '3303-50x70-Siyah-Urun-1.png']);   // iptalde kart da silinir
    // Eski surumde kaydedilmis 10x15 kart: kart olarak taninir ve kendi ebadinda dizilir
    fs.writeFileSync(path.join(day, '10x15', N.noteName(3304, '10x15')), 'x');
    const eski = F.pendingItems(rt, [], {}).items.find((i) => i.order === 3304);
    assert.ok(eski.note); assert.strictEqual(eski.w, 100); assert.strictEqual(eski.h, 150);
    fs.rmSync(rt, { recursive: true, force: true });
  });
  await t('Shopify\'da duzenlenen siparis: eski tasarim kenara alinir, not karti yerinde kalir', async () => {
    const dl3 = path.join(root, 'dl-not'), dn = new Set();
    const first = await runDownload({ ...conf, downloadDir: dl3 }, dn, () => {});
    const old1 = first.files.find((f) => f.startsWith('2266-')); assert.ok(old1, '2266 inmedi');
    const dirOf = (n) => F.workDirs(first.folder).find((d) => fs.existsSync(path.join(d, n)));
    const d0 = dirOf(old1), nd = path.join(first.folder, '10x10'); fs.mkdirSync(nd, { recursive: true });
    fs.writeFileSync(path.join(nd, N.noteName(2266)), 'kart');
    const o = orders.find((x) => x.name === '#2266'), was = o.lineItems.nodes[0].variantTitle;
    o.edited = true; o.lineItems.nodes[0].variantTitle = 'Çerçeveli Poster / Siyah / 50x70 cm';
    try {
      const r = await runDownload({ ...conf, downloadDir: dl3 }, dn, () => {});
      assert.deepStrictEqual(r.edited, [2266]);                                                       // yeni dosya basilacak: "daha once basildi mi" diye sorulmaz
      assert.ok(!fs.existsSync(path.join(d0, old1)), 'eski tasarim sirada kaldi'); assert.ok(fs.existsSync(path.join(first.folder, '_Duzenlendi', old1)));
      assert.ok(fs.existsSync(path.join(nd, N.noteName(2266))), 'not karti kenara alindi');
      assert.ok(!fs.existsSync(path.join(first.folder, '_Duzenlendi', N.noteName(2266))));
    } finally { delete o.edited; o.lineItems.nodes[0].variantTitle = was; }
  });
  console.log('Ayni tasarimdan ikinci dosya ("-Kopya2") olusmaz');
  {
    // Bir siparisin yereldeki baski dosyalari (sirada ve _Dizildi'de), adiyla
    const yerel = (dir, no) => { const out = []; const yuru = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) yuru(p); else if (!no || e.name.startsWith(no + '-')) out.push(e.name); } }; if (fs.existsSync(dir)) yuru(dir); return out.sort(); };
    const U1 = '2267-21x30-Beyaz-Urun-1-2Adet.png', U2 = '2267-15x21-Cercevesiz-Urun-2.png';
    const cf = (d) => ({ ...conf, downloadDir: path.join(root, d), _retryMs: 1 });
    await t('cok urunlu siparis: bir tasarim inip digeri henuz hazir degilse, yeniden denemede inen tasarim yeniden inmez', async () => {
      const c = cf('dl-kismi'), dn = new Set(), logs = [], log = (lv, m) => logs.push(lv + ' ' + m);
      global.FILE_FAIL = (u) => u === '/f/c.png';   // #2267'nin 2. tasarimi Teeinblue'da henuz uretilmemis
      try {
        const r1 = await runDownload(c, dn, log);
        assert.deepStrictEqual(r1.files.filter((f) => f.startsWith('2267-')), [U1]);
        assert.ok(r1.errors.some((e) => /^#2267: HTTP 403/.test(e)), JSON.stringify(r1.errors));
        assert.ok(logs.some((l) => /^error #2267 indirilemedi, sonra tekrar denenecek/.test(l)));
        assert.ok(!dn.has('gid://2'), 'eksik tasarimi olan siparis indirildi sayildi'); assert.ok(dn.has('gid://1'));
        assert.deepStrictEqual(yerel(c.downloadDir, 2267), [U1]);
        // tasarim hala hazir degil: ilk tasarim yeniden inmez (istek bile atilmaz), ikinci kopya olusmaz
        global.FILE_HITS = [];
        const r2 = await runDownload(c, dn, log);
        assert.deepStrictEqual(r2.files, []); assert.ok(r2.errors.some((e) => /^#2267/.test(e))); assert.ok(!dn.has('gid://2'));
        assert.deepStrictEqual(yerel(c.downloadDir, 2267), [U1]);
        assert.ok(!global.FILE_HITS.includes('GET /f/b.png'), 'inmis tasarim yeniden istendi: ' + global.FILE_HITS.join(', '));
      } finally { global.FILE_FAIL = null; }
      // tasarim hazir: yalnizca eksik olan iner, siparis tamamlanir
      global.FILE_HITS = [];
      const r3 = await runDownload(c, dn, log);
      assert.deepStrictEqual(r3.files, [U2]); assert.deepStrictEqual(r3.errors, []); assert.ok(dn.has('gid://2'));
      assert.deepStrictEqual(yerel(c.downloadDir, 2267), [U2, U1].sort());
      assert.deepStrictEqual(global.FILE_HITS.filter((h) => h.startsWith('GET')), ['GET /f/c.png']);
      assert.deepStrictEqual(yerel(c.downloadDir).filter((f) => /Kopya|indiriliyor/.test(f)), []);
      assert.deepStrictEqual((await runDownload(c, dn, log)).files, []);
    });
    await t('indirilenler kaydedilemeden program kapanmissa (ya da kayit silinmisse) eldeki dosyalar yeniden inmez', async () => {
      const c = cf('dl-kayip'), dn = new Set();
      const r1 = await runDownload(c, dn, () => {});
      assert.strictEqual(r1.files.length, 3);
      const once = yerel(c.downloadDir);
      // biri dizilmis (_Dizildi'ye tasinmis), digerleri sirada; indirme kaydi bos
      const d1 = F.workDirs(r1.folder).find((d) => fs.existsSync(path.join(d, U1)));
      F.moveToArranged(path.join(d1, U1));
      global.FILE_HITS = [];
      const dn2 = new Set(), r2 = await runDownload(c, dn2, () => {});
      assert.deepStrictEqual(r2.files, []); assert.deepStrictEqual(r2.errors, []);
      assert.deepStrictEqual(yerel(c.downloadDir), once);                                       // ne eksik ne fazla; "-Kopya2" yok
      assert.deepStrictEqual(global.FILE_HITS.filter((h) => h.startsWith('GET')), []);
      assert.ok(dn2.has('gid://1') && dn2.has('gid://2'), 'eldeki dosyalarin siparisi indirildi sayilmadi');
      // dosyasi artik hic olmayan (silinmis) tasarim ise yeniden iner
      fs.rmSync(path.join(d1, '_Dizildi', U1));
      const r3 = await runDownload(c, new Set(), () => {});
      assert.deepStrictEqual(r3.files, [U1]); assert.deepStrictEqual(yerel(c.downloadDir), once);
      // tek siparis icin "yeniden indir": eldeki dosyalar yeniden inmez, guncel tasarimla degistirilmek uzere bildirilir
      global.FILE_HITS = [];
      const r4 = await runDownload({ ...c, redownloadFrom: 2267, redownloadOnly: 2267 }, new Set(), () => {});
      assert.deepStrictEqual(r4.files, []); assert.ok(!r4.skipped);
      assert.deepStrictEqual(r4.force.map((f) => [f.order, f.stem, f.url.replace(/^.*\/f\//, '')]), [[2267, U1.replace('.png', ''), 'b.png'], [2267, U2.replace('.png', ''), 'c.png']]);
      assert.deepStrictEqual(global.FILE_HITS.filter((h) => h.startsWith('GET')), []); assert.deepStrictEqual(yerel(c.downloadDir), once);
      // "... numaradan itibaren yeniden indir": eldeki dosyalar atlanir ve sayilir
      const r5 = await runDownload({ ...c, redownloadFrom: 2266 }, new Set(), () => {});
      assert.deepStrictEqual([r5.files, r5.skipped, r5.force], [[], 3, []]); assert.deepStrictEqual(yerel(c.downloadDir), once);
    });
    await t('ust uste binen iki indirme (uykudan uyanan eski kontrol + yenisi) ayni tasarimi iki kez koymaz', async () => {
      const c = cf('dl-ustuste');
      const [a, b] = await Promise.all([runDownload(c, new Set(), () => {}), runDownload(c, new Set(), () => {})]);
      assert.deepStrictEqual([a.errors, b.errors], [[], []]);
      assert.deepStrictEqual(yerel(c.downloadDir), ['2266-30x42-Siyah.png', U2, U1].sort());
      assert.deepStrictEqual([...new Set([...a.files, ...b.files])].sort(), ['2266-30x42-Siyah.png', U2, U1].sort());
    });
    await t('eskiyen kontrol (bilgisayar uyudu ya da yerine yenisi basladi) kalan siparisleri islemez; yeni kontrol kaldigi yerden surer', async () => {
      const A = '2266-30x42-Siyah.png';
      // siparisler arasinda eskidi
      const c1 = cf('dl-eski1'), dn1 = new Set();
      const inen = (d) => yerel(d).filter((f) => !f.startsWith('.')).length;   // yerine konmus dosyalar (gecici dosya sayilmaz)
      const r1 = await runDownload({ ...c1, alive: () => inen(c1.downloadDir) < 1 }, dn1, () => {});
      assert.strictEqual(r1.aborted, true); assert.deepStrictEqual(r1.files, [A]); assert.deepStrictEqual(r1.errors, []);
      assert.deepStrictEqual(yerel(c1.downloadDir), [A]); assert.deepStrictEqual([...dn1], ['gid://1']);
      // bir siparisin tasarimlari arasinda eskidi: inen tasarim kalir, siparis tamamlanmis sayilmaz
      const c2 = cf('dl-eski2'), dn2 = new Set();
      const r2 = await runDownload({ ...c2, alive: () => inen(c2.downloadDir) < 2 }, dn2, () => {});
      assert.strictEqual(r2.aborted, true); assert.deepStrictEqual(r2.errors, []);
      assert.deepStrictEqual(yerel(c2.downloadDir), [A, U1].sort()); assert.ok(dn2.has('gid://1') && !dn2.has('gid://2'));
      // indirme surerken eskidi: o dosya yerine konmaz, gecici dosya da kalmaz; hata sayilmaz
      const c3 = cf('dl-eski3'), dn3 = new Set(), lg3 = []; global.FILE_HITS = [];
      const r3 = await runDownload({ ...c3, alive: () => !global.FILE_HITS.includes('GET /f/b.png') }, dn3, (lv, m) => lg3.push(lv + ' ' + m));
      assert.strictEqual(r3.aborted, true); assert.deepStrictEqual(r3.errors, []); assert.ok(!lg3.some((l) => /^error/.test(l)), lg3.join(' | '));
      assert.deepStrictEqual(yerel(c3.downloadDir), [A]); assert.ok(!dn3.has('gid://2'));
      // daha ilk sipariste gecersiz: hicbir sey yapilmaz
      const c4 = cf('dl-eski4'), dn4 = new Set(); global.FILE_HITS = [];
      const r4 = await runDownload({ ...c4, alive: () => false }, dn4, () => {});
      assert.strictEqual(r4.aborted, true); assert.deepStrictEqual([r4.files, [...dn4], yerel(c4.downloadDir), global.FILE_HITS], [[], [], [], []]);
      // yeni kontrol kaldigi yerden surer: yalnizca eksikler iner, ikinci kopya olusmaz
      for (const [c, dn, want] of [[c1, dn1, [U1, U2]], [c2, dn2, [U2]], [c3, dn3, [U1, U2]], [c4, dn4, [A, U1, U2]]]) {
        const r = await runDownload({ ...c, alive: () => true }, dn, () => {});
        assert.ok(!r.aborted); assert.deepStrictEqual(r.files, want);
        assert.deepStrictEqual(yerel(c.downloadDir), [A, U2, U1].sort()); assert.ok(dn.has('gid://1') && dn.has('gid://2'));
      }
      // gecersiz kontrol, dosyalari yerelde olan siparisi de "indirildi" diye isaretlemez (hicbir siparise dokunmaz)
      const dn5 = new Set(), r5 = await runDownload({ ...c1, alive: () => false }, dn5, () => {});
      assert.strictEqual(r5.aborted, true); assert.deepStrictEqual([...dn5], []);
    });
    await t('downloadFile: baski dosyasinin adi doluysa eldeki kalir, yeni inen atilir; gecici adlarda -KopyaN surer', async () => {
      const d = path.join(root, 'dl-ad'); fs.mkdirSync(d, { recursive: true });
      const url = `${conf._baseUrl}/f/a.png`;
      assert.strictEqual(await downloadFile(url, d, '9001-30x42-Siyah', { keep: true }), '9001-30x42-Siyah.png');
      fs.writeFileSync(path.join(d, '9001-30x42-Siyah.png'), 'eldeki');
      assert.strictEqual(await downloadFile(url, d, '9001-30x42-Siyah', { keep: true }), '9001-30x42-Siyah.png');
      assert.deepStrictEqual(fs.readdirSync(d), ['9001-30x42-Siyah.png']);                          // ikinci kopya da gecici dosya da yok
      assert.strictEqual(fs.readFileSync(path.join(d, '9001-30x42-Siyah.png'), 'utf8'), 'eldeki');   // eldeki dosyaya dokunulmadi
      // gecici ad (".yeni-..."): cagiran hemen asil adina tasir; eski bir gecici dosya kalmissa ustune yazilmaz
      assert.strictEqual(await downloadFile(url, d, '.yeni-9001-30x42-Siyah'), '.yeni-9001-30x42-Siyah.png');
      assert.strictEqual(await downloadFile(url, d, '.yeni-9001-30x42-Siyah'), '.yeni-9001-30x42-Siyah-Kopya2.png');
      // inemeyen dosya: hata, geride gecici dosya kalmaz
      global.FILE_FAIL = (u) => u === '/f/a.png';
      try { await assert.rejects(downloadFile(url, d, '9002-30x42-Siyah', { keep: true, retryMs: 1 }), /HTTP 403/); } finally { global.FILE_FAIL = null; }
      assert.deepStrictEqual(fs.readdirSync(d).filter((f) => /9002|indiriliyor/.test(f)), []);
      // kontrol eskidiyse: denemeden once ve indirme bittikten sonra bakilir; dosya yerine konmaz, yeniden denenmez
      global.FILE_HITS = [];
      await assert.rejects(downloadFile(url, d, '9003-30x42-Siyah', { keep: true, alive: () => false }), (e) => e.stale === true);
      assert.deepStrictEqual(global.FILE_HITS, []);
      await assert.rejects(downloadFile(url, d, '9003-30x42-Siyah', { keep: true, retryMs: 1, alive: () => !global.FILE_HITS.length }), (e) => e.stale === true);
      assert.deepStrictEqual(global.FILE_HITS, ['GET /f/a.png']);                                     // tek istek: yeniden denenmedi
      assert.deepStrictEqual(fs.readdirSync(d).filter((f) => /9003|indiriliyor/.test(f)), []);
    });
  }
  console.log('Hazirlanmis siparisler (kargo fisi yazdirilmis)');
  const Hz = require('../src/main/hazir');
  await t('kanit: programdan yazdirilan fis, DHL etiketi, Geliver "etiket basildi", yolda', () => {
    const T = 1_800_000_000_000, upd = new Date(T - 5000).toISOString();
    const out = { cod: [{ no: 10, etiketli: true }, { no: 11, printedAt: T - 100 }, { no: 12 }, { no: 13, gonderim: 'FULFILLED' }],
      geliver: [{ no: 20, printedAt: T - 50, status: 'TRACKING_CODE_CREATED' }, { no: 21, status: 'LABEL_PRINTED', updatedAt: upd }, { no: 22, status: 'SHIPPED' },
        { no: 23, status: 'TRACKING_CODE_CREATED' }, { no: 24, status: 'GOT_OFFERS' }, { no: null, status: 'LABEL_PRINTED' }] };
    const m = Hz.collect({}, out, true, true, T);
    assert.deepStrictEqual(Object.keys(m).map(Number), [10, 11, 13, 20, 21, 22]);
    assert.deepStrictEqual(m[10], { at: 0, seen: T, t: 'cod' }); assert.strictEqual(m[11].at, T - 100);
    assert.strictEqual(m[20].at, T - 50); assert.strictEqual(m[21].at, T - 5000); assert.strictEqual(m[22].at, 0);
  });
  await t('kanit: okunamayan kaynagin son bilinen hali kalir, ilk gorulme zamani korunur', () => {
    const prev = { 10: { at: 0, seen: 500, t: 'cod' }, 20: { at: 700, seen: 700, t: 'gel' } };
    const m = Hz.collect(prev, { cod: [], geliver: [{ no: 20, printedAt: 700 }] }, false, true, 9000);
    assert.deepStrictEqual(m, { 10: { at: 0, seen: 500, t: 'cod' }, 20: { at: 700, seen: 700, t: 'gel' } });
    assert.deepStrictEqual(Hz.collect(prev, { cod: [{ no: 10, etiketli: true }], geliver: [] }, true, true, 9000), { 10: { at: 0, seen: 500, t: 'cod' } });   // fisi geri alinan duser
    // ayni siparisin iki gonderisi: en son yazdirilan zaman
    assert.strictEqual(Hz.collect({}, { geliver: [{ no: 5, printedAt: 100 }, { no: 5, printedAt: 900 }, { no: 5, status: 'SHIPPED' }] }, true, true, 1000)[5].at, 900);
  });
  await t('fisi yazdirilmis mi: "dizilsin" denen ve fisten sonra duzeltilen tasarim sayilmaz', () => {
    const d = { labeled: { 1: { at: 1000, seen: 1000, t: 'gel' }, 2: { at: 0, seen: 2000, t: 'cod' }, 3: { at: 1000, seen: 1000, t: 'gel' }, 4: { at: 1000, seen: 1000, t: 'gel' } },
      packed: { 5: 4000 }, forceLay: { 3: 5000 }, refreshed: { 4: 1500, 1: 900 } };
    assert.deepStrictEqual(Hz.info(d, 1), { at: 1000, known: true });     // tasarim fisten ONCE duzeltilmis: sayilir
    assert.deepStrictEqual(Hz.info(d, 2), { at: 2000, known: false });    // DHL etiketi var, zamani bilinmiyor
    assert.strictEqual(Hz.info(d, 3), null); assert.strictEqual(Hz.info(d, 4), null); assert.strictEqual(Hz.info(d, 9), null);
    assert.deepStrictEqual(Hz.info(d, '5'), { at: 4000, known: true });   // paketlenmis
    assert.strictEqual(Hz.info({}, 1), null); assert.strictEqual(Hz.info(null, 1), null);
  });
  await t('paketlenmis siparis: isi bitmis sayilir; sonradan duzeltilen ya da bilerek yeniden indirilen haric', () => {
    const d = { packed: { 1: 5000, 2: 5000, 3: 5000, 4: 5000 }, refreshed: { 2: 6000, 3: 4000 }, forceLay: { 4: 7000, 1: 100 } };
    assert.strictEqual(Hz.packed(d, 1), 5000);   // "dizilsin" karari paketlemeden ONCE verilmis: paketleme gecerli
    assert.strictEqual(Hz.packed(d, 2), 0);      // paketlendikten sonra tasarim duzeltilmis: yeniden basilacak
    assert.strictEqual(Hz.packed(d, 3), 5000);   // duzeltme paketlemeden once
    assert.strictEqual(Hz.packed(d, 4), 0);      // paketlendikten sonra bilerek yeniden indirilmis
    assert.strictEqual(Hz.packed(d, '1'), 5000); assert.strictEqual(Hz.packed(d, 9), 0); assert.strictEqual(Hz.packed({}, 1), 0); assert.strictEqual(Hz.packed(null, 1), 0);
  });
  await t('karar: yeniden indirilmis kesin; fisi az once yazdirilan (once fis, sonra baski) sorulmaz', () => {
    const H = 3600e3, now = 100 * H;
    assert.deepStrictEqual(Hz.judge({ at: now - 8 * H, known: true }, now - H, now), { at: now - 8 * H, sure: true });    // dosya fisten sonra inmis
    assert.deepStrictEqual(Hz.judge({ at: now - 10 * 60000, known: true }, now - 60000, now), { at: now - 10 * 60000, sure: true });
    assert.strictEqual(Hz.judge({ at: now - H, known: true }, now - 5 * H, now), null);                                   // olagan akis, ayni vardiya
    assert.deepStrictEqual(Hz.judge({ at: now - 7 * H, known: true }, now - 9 * H, now), { at: now - 7 * H, sure: false }); // dun aksam fis, tasarim hala sirada
    assert.deepStrictEqual(Hz.judge({ at: now - 60000, known: false }, now - 9 * H, now), { at: now - 60000, sure: false }); // zamani bilinmeyen (baska bilgisayar)
    assert.strictEqual(Hz.judge(null, now, now), null);
  });
  await t('yeniden indirme: kargo fisi yazdirilmis siparis inmez', async () => {
    const r = await runDownload({ ...conf, downloadDir: path.join(root, 'dl-hazir'), redownloadFrom: 2266, redownloadUnshipped: true, redownloadSkip: new Set([2267]) }, new Set(), () => {});
    assert.strictEqual(r.prepared, 1); assert.ok(!r.packedSkip);
    assert.ok(r.files.some((f) => f.startsWith('2266-')), '2266 inmedi'); assert.ok(!r.files.some((f) => f.startsWith('2267-')), '2267 indi');
    // paketlenmis siparis de inmez; ayri sayilir
    const r2 = await runDownload({ ...conf, downloadDir: path.join(root, 'dl-paket'), redownloadFrom: 2266, redownloadUnshipped: true, redownloadSkip: new Set([2266, 2267]), redownloadPacked: new Set([2266]) }, new Set(), () => {});
    assert.strictEqual(r2.packedSkip, 1); assert.strictEqual(r2.prepared, 1);
    assert.ok(!r2.files.some((f) => /^226[67]-/.test(f)), 'paketlenmis ya da fisli siparis indi');
  });
  await t('siradaki tasarimin indirilme zamani tasinir (fisle karsilastirmak icin)', () => {
    const rt = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mt-')), dir = path.join(rt, '24-12-26-SIPARISLER', '30x42');
    fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, '3300-30x42-Siyah.png'); fs.writeFileSync(f, 'x'); fs.utimesSync(f, 1700000000, 1700000000);
    const it = F.pendingItems(rt, [], {}).items[0];
    assert.strictEqual(it.order, 3300); assert.strictEqual(it.mtime, 1700000000000);
    fs.rmSync(rt, { recursive: true, force: true });
  });

  console.log('Baski al listesi');
  await t('basilmamis sayfalarin hepsi listelenir (70 sayfa hazirlansa da); basilanlardan yalnizca en son basilanlar', () => {
    const all = Array.from({ length: 70 }, (_, i) => ({ name: `Sayfa-${String(70 - i).padStart(2, '0')}`, path: `/b/Sayfa-${70 - i}.psd` }));   // yeniden eskiye
    assert.deepStrictEqual(F.pickSheets(all, {}).map((s) => s.name), all.map((s) => s.name));
    assert.strictEqual(F.pickSheets(all, null).length, 70);
    const printed = Object.fromEntries(all.slice(0, 50).map((s, i) => [s.path, 1000 + i]));   // en yeni 50 sayfa basilmis, eski 20 sayfa bekliyor
    const l = F.pickSheets(all, printed, 10);
    assert.deepStrictEqual(l.slice(0, 20).map((s) => s.name), all.slice(50).map((s) => s.name));   // bekleyenlerin hepsi, sirasi bozulmadan
    assert.deepStrictEqual(l.slice(20).map((s) => printed[s.path]), [1049, 1048, 1047, 1046, 1045, 1044, 1043, 1042, 1041, 1040]);
    assert.strictEqual(F.pickSheets(all, printed).length, 70);
  });

  console.log('Numarayla indir / tekrar baski');
  await t('tekrar baski istegi: siparis yeniden paketlenene kadar (en fazla 14 gun) acik; paketleme ve fis engeli kalkar', () => {
    const G = 864e5, now = 100 * G;
    const d = { tekrar: { 1: now - G, 2: now - G, 3: now - 20 * G, 4: now - G }, packed: { 1: now - 5 * G, 2: now - 3600e3, 3: now - 30 * G }, labeled: { 4: { at: now - 9 * G, seen: now - 9 * G, t: 'gel' } } };
    assert.strictEqual(Hz.tekrar(d, 1, now), now - G);     // eski paketleme istegi kapatmaz
    assert.strictEqual(Hz.tekrar(d, 2, now), 0);           // istekten SONRA paketlenmis: is bitti
    assert.strictEqual(Hz.tekrar(d, 3, now), 0);           // suresi dolmus
    assert.strictEqual(Hz.tekrar(d, 9, now), 0); assert.strictEqual(Hz.tekrar({}, 1, now), 0); assert.strictEqual(Hz.tekrar(null, 1, now), 0);
    const live = { tekrar: { 1: Date.now() - 1000, 4: Date.now() - 1000 }, packed: { 1: Date.now() - 5 * G }, labeled: { 4: { at: Date.now() - 9 * G, seen: 1, t: 'gel' } } };
    assert.strictEqual(Hz.packed(live, 1), 0);             // tekrar baski: "paketlendi" tasarimi durdurmaz
    assert.strictEqual(Hz.info(live, 4), null);            // fisi yazdirilmis diye de sorulmaz
    assert.strictEqual(Hz.info(live, 1), null);
    assert.ok(Hz.packed({ packed: { 1: 5000 } }, 1) === 5000 && Hz.info({ labeled: live.labeled }, 4));   // istek yoksa eskisi gibi
  });
  await t('ortak durum: tekrar baski istegi diger bilgisayara gecer, en yeni istek kalir, eskiyen silinir', () => {
    const Sh = require('../src/main/shared'), G = 864e5, now = 100 * G;
    let r = Sh.merge({}, { tekrar: { 3155: now - 1000 } }, { root: '/x', station: 'Ofis', now });
    r = Sh.merge(r.S, {}, { root: '/y', station: 'Baski', now });
    assert.deepStrictEqual(r.L.tekrar, { 3155: now - 1000 });
    r = Sh.merge(r.S, { tekrar: { 3155: now - 5000, 3160: now - 40 * G } }, { root: '/y', station: 'Baski', now });
    assert.deepStrictEqual(r.L.tekrar, { 3155: now - 1000 });
    assert.deepStrictEqual(Sh.merge({ v: 1 }, {}, { root: '/x', station: 'Eski', now }).L.tekrar, {});   // eski surumun yazdigi dosya
  });
  await t('paketleme: tekrar baski gonderilmis / paketlenmis diye durmaz; yeniden gonderilecekse eski fis yazdirilmaz', () => {
    const T = Date.now();
    // 1) kargoya verilmis siparis yeniden gonderilecek
    const a = V({ order: ord({ fulfillment: 'FULFILLED' }), cargo: gel({ kind: 'done', shipped: true, labelAt: T - 9e8 }), packed: { at: T - 9e8, by: 'Paket-1' }, tekrar: T - 1000 });
    assert.strictEqual(a.state, 'warn'); assert.deepStrictEqual(a.stops, []); assert.strictEqual(a.resend, true);
    assert.deepStrictEqual(a.warns.map((w) => w.code), ['tekrar']); assert.match(a.warns[0].text, /yeniden gönderilecek/);
    assert.deepStrictEqual(Paket.actionOf(a, gel({ kind: 'done', shipped: true, labelAt: T - 9e8 })).kind, 'nolabel');
    // adresi bozuk / kargo kaydi olmayan eski gonderi tekrar baskiyi durdurmaz (eldeki kayit ilk gonderinin)
    assert.strictEqual(V({ order: ord({ fulfillment: 'FULFILLED' }), cargo: { type: null, shipped: true }, tekrar: T }).warns.length, 1);
    // 2) paketlenmis ama henuz gitmemis: paket acilir, kargo fisi ayni kalir
    const b = V({ packed: { at: T - 3600e3, by: 'Paket-1' }, cargo: gel({ labelAt: T - 3600e3 }), tekrar: T - 1000 });
    assert.strictEqual(b.state, 'warn'); assert.strictEqual(b.resend, false); assert.match(b.warns[0].text, /eski baskıyı çıkarıp/);
    assert.strictEqual(Paket.actionOf(b, gel({ labelAt: T - 3600e3 })).kind, 'mark');
    // 3) iptal ve sorunlu yine durdurur; istek yoksa eski davranis
    assert.deepStrictEqual(V({ order: ord({ cancelled: true, fulfillment: 'FULFILLED' }), tekrar: T }).stops.map((x) => x.code), ['iptal']);
    assert.deepStrictEqual(V({ sorunlu: { not: 'x' }, tekrar: T }).stops.map((x) => x.code), ['sorunlu']);
    assert.deepStrictEqual(V({ packed: { at: T - 1000 }, tekrar: 0 }).stops.map((x) => x.code), ['paketlendi']);
    assert.strictEqual(V({}).resend, false);
  });
  await t('serit: tekrar baskida siparis numarasinin yaninda TEKRAR yazar, barkod ayni kalir', () => {
    const base = { order: 3155, urun: 0, copy: 1, size: '50x70', color: 'Naturel', k: 1, n: 1 };
    const a = Kod.makeStrip(base, { dpi: 300 }), b = Kod.makeStrip({ ...base, tekrar: true }, { dpi: 300 });
    assert.strictEqual(a.text, '#3155 NATUREL 50X70'); assert.strictEqual(b.text, '#3155 TEKRAR NATUREL 50X70');
    assert.strictEqual(a.code, b.code);
    // dar tasarimda yazi sondan kisalir: TEKRAR, renkten ve olcuden once gelir
    const dar = Kod.makeStrip({ ...base, tekrar: true }, { dpi: 300, maxWidthPx: 760 });
    assert.ok(dar && dar.text.startsWith('#3155 TEKRAR') && dar.text.length < b.text.length, dar && dar.text);
  });
  await t('numarayla indir: yoksa gun klasorune iner; siradaysa yenilenir; basilmamis sayfadaysa dokunulmaz; basilmissa yeniden siraya girer', async () => {
    const D = require('../src/main/downloader');
    const rt = path.join(root, 'by-no'), at = new Date(2026, 11, 20, 22, 58).toISOString();
    const items = [{ url: conf._baseUrl + '/f/a.png', size: '50x70', color: 'Naturel', qty: 1 }, { url: conf._baseUrl + '/f/b.png', size: '30x42', color: 'Siyah', qty: 1 }];
    const rm = async (p) => fs.rmSync(p);
    const day = path.join(rt, '20-12-26-SIPARISLER'), f1 = path.join(day, '50x70', '3155-50x70-Naturel-Urun-1.png'), f2 = path.join(day, '30x42', '3155-30x42-Siyah-Urun-2.png');
    // 1) yerelde yok: siparisin geldigi gunun klasorune, ebat alt klasorune
    let r = await D.fetchOrderDesigns({ root: rt, no: 3155, createdAt: at, items, trash: rm, arranged: {} });
    assert.deepStrictEqual(r, { files: ['3155-50x70-Naturel-Urun-1.png', '3155-30x42-Siyah-Urun-2.png'], kept: 0, onSheet: [] });
    assert.ok(fs.existsSync(f1) && fs.existsSync(f2));
    assert.deepStrictEqual(F.pendingItems(rt, [], {}).items.map((i) => i.fileName), ['3155-50x70-Naturel-Urun-1.png', '3155-30x42-Siyah-Urun-2.png']);
    // 2) sirada bekliyor: yenilenir, ikinci kopya olusmaz
    fs.writeFileSync(f1, 'eski');
    r = await D.fetchOrderDesigns({ root: rt, no: 3155, createdAt: at, items, trash: rm, arranged: {} });
    assert.strictEqual(r.kept, 2); assert.deepStrictEqual(fs.readdirSync(path.dirname(f1)), ['3155-50x70-Naturel-Urun-1.png']);
    assert.notStrictEqual(fs.readFileSync(f1, 'utf8'), 'eski');
    // 3) dizilmis: biri basilmamis sayfada (dokunulmaz), digeri basilmis (yeniden siraya girer, eski kopya kalkar)
    F.moveToArranged(f1); F.moveToArranged(f2);
    const arranged = { '3155-30x42-Siyah-Urun-2.png': 1, 'baska.png': 1 };
    r = await D.fetchOrderDesigns({ root: rt, no: 3155, createdAt: at, items, trash: rm, arranged, openSheets: (n) => (n.includes('50x70') ? ['Sayfa-07'] : []) });
    assert.deepStrictEqual(r, { files: ['3155-30x42-Siyah-Urun-2.png'], kept: 0, onSheet: ['Sayfa-07'] });
    assert.ok(fs.existsSync(f2) && !fs.existsSync(path.join(path.dirname(f2), '_Dizildi', path.basename(f2))), 'basilmis tasarim siraya donmedi');
    assert.ok(!fs.existsSync(f1) && fs.existsSync(path.join(path.dirname(f1), '_Dizildi', path.basename(f1))), 'sayfada bekleyen tasarima dokunuldu');
    assert.deepStrictEqual(arranged, { 'baska.png': 1 });
    // 4) isi bitmis siparis (tekrar baski): basilmamis gorunen eski sayfaya bakilmaz
    r = await D.fetchOrderDesigns({ root: rt, no: 3155, createdAt: at, items, trash: rm, arranged: {}, openSheets: null });
    assert.strictEqual(r.files.length, 2); assert.ok(fs.existsSync(f1) && fs.existsSync(f2));
    assert.deepStrictEqual(fs.readdirSync(path.join(path.dirname(f1), '_Dizildi')), []);
    // 5) eski dosya kaldirilamazsa (acik): eldeki durur, gecici dosya kalmaz
    await assert.rejects(D.fetchOrderDesigns({ root: rt, no: 3155, createdAt: at, items, trash: async () => { throw new Error('kilitli'); }, arranged: {} }), /kilitli/);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(f1)).filter((x) => x !== '_Dizildi'), ['3155-50x70-Naturel-Urun-1.png']);
    // yerel kopyalar: sirada / dizilmis ayrimi
    const cp = D.localCopies(rt, new Set(['3155-50x70-Naturel-Urun-1', '3155-30x42-Siyah-Urun-2', 'yok']));
    assert.ok(cp.get('3155-50x70-Naturel-Urun-1').pending && !cp.get('3155-50x70-Naturel-Urun-1').done && !cp.has('yok'));
  });
  await t('numarayla indir: 3215-2 yalnizca 2. tasarim; sirasiz numara butun siparis; eski yazilislar bozulmaz', () => {
    const P = (x) => N.parseOrderRefs(x);
    assert.deepStrictEqual(P('3215-2'), [{ no: 3215, only: [2] }]);
    assert.deepStrictEqual(P(' 3215 - 2 ; 3216/3'), [{ no: 3215, only: [2] }, { no: 3216, only: [3] }]);
    // eski kullanim: virgul, bosluk, noktali virgul; tekrar yazilan numara bir kez
    assert.deepStrictEqual(P('3295, 3296 3301,3311; 3320 3295'), [3295, 3296, 3301, 3311, 3320].map((no) => ({ no, only: null })));
    // tireden sonraki sayi tasarim sirasi olamayacak kadar buyukse (ya da 0 ise) iki ayri siparis numarasidir
    assert.deepStrictEqual(P('3155-3215'), [{ no: 3155, only: null }, { no: 3215, only: null }]);
    assert.deepStrictEqual(P('3155-31'), [{ no: 3155, only: null }, { no: 31, only: null }]);
    assert.deepStrictEqual(P(`3155-${N.MAX_PIECE}`), [{ no: 3155, only: [N.MAX_PIECE] }]);
    assert.deepStrictEqual(P('3155-0'), [{ no: 3155, only: null }]);
    // ayni siparisin birden cok tasarimi birlesir (sirali, tekrarsiz); butun siparis de yazildiysa butunu gecerli
    assert.deepStrictEqual(P('3215-2, 3215-1 3215-2'), [{ no: 3215, only: [1, 2] }]);
    assert.deepStrictEqual(P('3215-2 3215'), [{ no: 3215, only: null }]); assert.deepStrictEqual(P('3215, 3215-2'), [{ no: 3215, only: null }]);
    assert.deepStrictEqual(P('3216, 3215-2, 3214'), [{ no: 3216, only: null }, { no: 3215, only: [2] }, { no: 3214, only: null }]);   // yazilis sirasi
    for (const bos of ['', '   ', 'abc', null, undefined, '-', '0', '0-2']) assert.deepStrictEqual(P(bos), []);
    assert.deepStrictEqual(P('#3215-2.'), [{ no: 3215, only: [2] }]); assert.deepStrictEqual(P(3215), [{ no: 3215, only: null }]);
    // Yazilan siralar siparisteki tasarim sayisiyla karsilastirilir
    assert.deepStrictEqual(N.pickPieces([2], 2), { pick: [1], bad: [] });
    assert.deepStrictEqual(N.pickPieces([1, 3], 3), { pick: [0, 2], bad: [] });
    assert.deepStrictEqual(N.pickPieces([1, 2], 2), { pick: null, bad: [] });          // hepsi yazildi: butun siparis
    assert.deepStrictEqual(N.pickPieces([1], 1), { pick: null, bad: [] });             // tek tasarimli siparis
    assert.deepStrictEqual(N.pickPieces([3], 2), { pick: null, bad: [3] });            // olmayan sira: indirilmez
    assert.deepStrictEqual(N.pickPieces([1, 3], 2), { pick: null, bad: [3] });         // biri bile yoksa hicbiri indirilmez
    assert.deepStrictEqual(N.pickPieces(null, 2), { pick: null, bad: [] }); assert.deepStrictEqual(N.pickPieces([], 2), { pick: null, bad: [] });
    // Sira, dosya adindaki "Urun-N" ile aynidir
    const items = [{ size: '50x70', color: 'Siyah', qty: 1 }, { size: '30x42', color: 'Beyaz', qty: 2 }];
    const names = items.map((it, i) => N.buildName(3215, it, i + 1, items.length));
    assert.deepStrictEqual(N.pickPieces([2], items.length).pick.map((i) => names[i]), ['3215-30x42-Beyaz-Urun-2-2Adet']);
    assert.strictEqual(N.parseName(names[1] + '.png').urun, 2);
  });
  console.log('Trendyol');
  const Ty = require('../src/main/trendyol');
  const Tib = require('../src/main/teeinblue');
  const tyItem = (o = {}) => ({ cid: 1087194, cname: 'Sarı Lacivert Baba ve 1 Çocuk', vid: 7620302, size: '50x70', color: 'Siyah', sizeLabel: '50x70 cm', colorLabel: 'Siyah', aid: 1510093, tid: 'template-125253', tname: 'Baba + 1 Çocuk · Erkek',
    values: { 'layer-1': 'Ahmet', 'layer-2': '10' }, lines: [['Baba ismi', 'Ahmet'], ['Baba numarası', '10']], qty: 1, ...o });
  let tySeq = 0;
  const tyBuild = (input, old, now) => Ty.build(input, old, { now: now || 1000, station: 'PC-1', newId: () => 'u' + (++tySeq) });
  const ready = (rec, i, url = 'https://cdn.teeinblue.com/designs/x/x.png') => { const it = rec.items[i]; Object.assign(it, { did: 'd' + i, dsig: it.sig, dstat: 'hazir', durl: url }); return rec; };
  await t('trendyol: siparis numarasi 8-14 rakamdir; Shopify numarasi (7 rakama kadar) kabul edilmez', () => {
    assert.strictEqual(Ty.parseNo('10777000169'), 10777000169);
    assert.strictEqual(Ty.parseNo(' #1077 7000 169\n'), 10777000169);
    assert.strictEqual(Ty.parseNo('12345678'), 12345678);
    assert.strictEqual(Ty.parseNo('12345678901234'), 12345678901234);
    for (const bad of ['3229', '1234567', '123456789012345', '0123456789', '1077-7000-169', '10777000169a', '', null, undefined, '１０７７７０００１６９']) assert.strictEqual(Ty.parseNo(bad), null, String(bad));
    // baski alti kodu bu uzunluktaki numarayi tasir ve geri okur; elle yazilan uzun sayi ise Shopify siparisi sanilmaz
    const Kod = require('../src/main/kod');
    const code = Kod.pieceCode(10777000169, 1, 2, '50x70', 'Siyah');
    assert.ok(code && code.length % 2 === 0, code);
    assert.deepStrictEqual(Kod.parseCode(code), { no: 10777000169, urun: 1, copy: 2, vh: Kod.variantHash('50x70', 'Siyah'), scanned: true });
    assert.deepStrictEqual(Kod.parseCode(Kod.pieceCode(12345678901234, 0, 1, '30x42', 'Beyaz')).no, 12345678901234);
    assert.strictEqual(Kod.parseCode('10777000169'), null);
  });
  await t('trendyol: kayit dogrulanir; dosya adlari Shopify siparisleriyle ayni kuralla uretilir', () => {
    assert.match(tyBuild({ no: '3229', items: [tyItem()] }).error, /8-14 rakam/);
    assert.match(tyBuild({ no: '10777000169', items: [] }).error, /En az bir ürün/);
    assert.match(tyBuild({ no: '10777000169', items: [tyItem({ size: 'EbatYok' })] }).error, /ebadı okunamadı/);
    assert.match(tyBuild({ no: '10777000169', items: [tyItem({ color: '' })] }).error, /çerçeve rengi/);
    assert.match(tyBuild({ no: '10777000169', items: [tyItem({ qty: 21 })] }).error, /Adet/);
    assert.match(tyBuild({ no: '10777000169', items: Array.from({ length: 13 }, () => tyItem()) }).error, /en fazla 12/);
    const { rec } = tyBuild({ no: ' 10777000169 ', name: '  Ahmet   Yılmaz ', msg: ' baba 10\nçocuk 8 ', items: [tyItem()] }, null, 5000);
    assert.deepStrictEqual({ no: rec.no, name: rec.name, msg: rec.msg, createdAt: rec.createdAt, at: rec.at, by: rec.by }, { no: 10777000169, name: 'Ahmet Yılmaz', msg: 'baba 10\nçocuk 8', createdAt: 5000, at: 5000, by: 'PC-1' });
    assert.deepStrictEqual(Ty.stemsOf(rec), ['10777000169-50x70-Siyah']);
    assert.deepStrictEqual(Ty.stemsOf({ no: 10777000169, items: [tyItem({ qty: 2 }), tyItem({ size: '30x42', color: 'Naturel' })] }), ['10777000169-50x70-Siyah-Urun-1-2Adet', '10777000169-30x42-Naturel-Urun-2']);
    // uretilen ad, programin dosya adi kuralina uyar (siparis no, ebat, renk geri okunur)
    assert.deepStrictEqual(N.parseName(Ty.stemsOf(rec)[0] + '.png'), { order: 10777000169, wCm: 50, hCm: 70, size: '50x70', color: 'Siyah', urun: 0, qty: 1 });
    assert.strictEqual(Ty.designState(rec.items[0]), 'yok');
    assert.strictEqual(Ty.unfinished(rec), true); assert.strictEqual(Ty.stale(rec), false);
  });
  await t('trendyol: musterinin mesaji var ama hicbir alana bir sey girilmemis kayit basilmaz', () => {
    const it = (values) => ({ id: 'a', values });
    const R = (items, x = {}) => ({ no: 10666000101, msg: 'isim: Kaan numara: 7', items, ...x });
    assert.strictEqual(Ty.unfilled(R([it({})])), true);
    assert.strictEqual(Ty.unfilled(R([it({ a: '', b: '   ', c: false, d: null, e: undefined })])), true);   // bos yazi, kapali kutu: girilmis sayilmaz
    assert.strictEqual(Ty.unfilled(R([it({}), it(undefined), {}])), true);
    assert.strictEqual(Ty.unfilled(R([it({})], { msg: 'hediye paketi olsun' })), true);                  // isim / numara diye okunmayan mesaj da sayilir
    assert.strictEqual(Ty.unfilled(R([it({ a: 'Kaan' })])), false);                                       // bir alan bile doluysa personel formu gormustur
    assert.strictEqual(Ty.unfilled(R([it({}), it({ b: '7' })])), false);
    assert.strictEqual(Ty.unfilled(R([it({ c: true })])), false);
    assert.strictEqual(Ty.unfilled(R([it({ n: 0 })])), false);
    for (const msg of ['', '   ', '\n', null, undefined]) assert.strictEqual(Ty.unfilled(R([it({})], { msg })), false, JSON.stringify(msg));   // mesaj yok: alansiz urun olagan
    assert.strictEqual(Ty.unfilled(R([it({})], { okEmpty: true })), false);                               // personel uyariyi gorup onayladi
    assert.strictEqual(Ty.unfilled(R([it({})], { del: true })), false);
    assert.strictEqual(Ty.unfilled(R([])), false); assert.strictEqual(Ty.unfilled(R(undefined)), false);
    assert.strictEqual(Ty.unfilled(null), false); assert.strictEqual(Ty.unfilled(undefined), false);
    // kayit kurulurken onay tasinmaz (ne girdiden ne eski kayittan): onay her kayitta yeniden alinir
    const eski = { ...tyBuild({ no: '10666000101', msg: 'isim: Kaan', items: [tyItem({ values: {} })] }).rec, okEmpty: true };
    assert.strictEqual(Ty.unfilled(eski), false);
    const yeni = tyBuild({ no: '10666000101', msg: 'isim: Kaan', items: [tyItem({ values: {} })], okEmpty: true }, eski).rec;
    assert.ok(!('okEmpty' in yeni)); assert.strictEqual(Ty.unfilled(yeni), true);
    // kurulan kayitta degerler oldugu gibi durur: bos yazi ve kapali kutu "girilmemis" sayilir
    assert.strictEqual(Ty.unfilled(tyBuild({ no: '10666000101', msg: ' isim: Kaan ', items: [tyItem({ values: { a: '', b: false } })] }).rec), true);
    assert.strictEqual(Ty.unfilled(tyBuild({ no: '10666000101', msg: 'isim: Kaan', items: [tyItem({ values: { a: '', b: 'Kaan' } })] }).rec), false);
    assert.strictEqual(Ty.unfilled(tyBuild({ no: '10666000101', msg: '  ', items: [tyItem({ values: {} })] }).rec), false);
  });
  await t('trendyol: duzeltmede tasarim degismediyse is ve dosya bilgisi tasinir; degistiyse yeniden uretilir', () => {
    const { rec } = tyBuild({ no: '10777000169', name: 'A', items: [tyItem()] }, null, 1000);
    ready(rec, 0); rec.items[0].fstem = '10777000169-50x70-Siyah'; rec.items[0].fsig = rec.items[0].sig;
    const id = rec.items[0].id;
    // yalnizca ad / mesaj / satirlar degisti: ayni tasarim
    let r2 = tyBuild({ no: '10777000169', name: 'B', msg: 'not', items: [{ ...tyItem(), id }] }, rec, 2000).rec;
    assert.strictEqual(r2.items[0].id, id); assert.strictEqual(r2.createdAt, 1000); assert.strictEqual(r2.at, 2000);
    assert.strictEqual(Ty.designState(r2.items[0]), 'hazir'); assert.strictEqual(r2.items[0].durl, rec.items[0].durl);
    assert.strictEqual(Ty.stale(r2), false); assert.strictEqual(Ty.unfinished(r2), false);
    // deger degisti: yeni tasarim gerekir; yereldeki dosya eski kalir (dizilmez)
    r2 = tyBuild({ no: '10777000169', items: [{ ...tyItem({ values: { 'layer-1': 'Ahmet', 'layer-2': '11' } }), id }] }, rec, 2000).rec;
    assert.strictEqual(Ty.designState(r2.items[0]), 'yok'); assert.strictEqual(r2.items[0].durl, undefined);
    assert.strictEqual(r2.items[0].fstem, '10777000169-50x70-Siyah'); assert.strictEqual(Ty.stale(r2), true); assert.strictEqual(Ty.unfinished(r2), true);
    // degerlerin sirasi ozeti degistirmez; sablon, varyant ya da urun degisirse degisir
    assert.strictEqual(Ty.sigOf(tyItem({ values: { b: '2', a: '1' } })), Ty.sigOf(tyItem({ values: { a: '1', b: '2' } })));
    for (const o of [{ tid: 'template-2' }, { vid: 1 }, { cid: 2 }, { values: { 'layer-1': 'ahmet', 'layer-2': '10' } }]) assert.notStrictEqual(Ty.sigOf(tyItem(o)), Ty.sigOf(tyItem()), JSON.stringify(o));
    // adet degisirse tasarim ayni kalir (yalnizca dosya adi degisir)
    assert.strictEqual(Ty.sigOf(tyItem({ qty: 3 })), Ty.sigOf(tyItem()));
    // bilinmeyen kimlik yeni urun sayilir; ayni kimlik iki kez kullanilamaz
    r2 = tyBuild({ no: '10777000169', items: [{ ...tyItem(), id: 'yok' }, { ...tyItem(), id }, { ...tyItem(), id }] }, rec, 2000).rec;
    assert.deepStrictEqual(r2.items.map((x) => x.id === id), [false, true, false]);
    assert.strictEqual(new Set(r2.items.map((x) => x.id)).size, 3);
    // silinmis kayit eski sayilmaz
    r2 = tyBuild({ no: '10777000169', items: [{ ...tyItem(), id }] }, { no: 10777000169, del: true, at: 1500, createdAt: 1000, items: rec.items }, 2000).rec;
    assert.strictEqual(r2.createdAt, 2000); assert.strictEqual(Ty.designState(r2.items[0]), 'yok'); assert.strictEqual(r2.items[0].fstem, undefined);
  });
  await t('trendyol: dosya plani — yeni dosya iner, duzeltilen degisir, karsiligi kalmayan kalkar; yerine konmus dosya silinirse kendiliginden inmez', () => {
    const { rec } = tyBuild({ no: '10777000169', items: [tyItem()] });
    const S = '10777000169-50x70-Siyah', f = (stem, status = 'pending') => ({ stem, name: stem + '.png', path: '/b/' + stem + '.png', status });
    const ops = (r, local) => Ty.filePlan(r, local).map((a) => [a.op, a.stem]);
    // tasarim hazir degil: inecek dosya yok
    assert.deepStrictEqual(ops(rec, []), []);
    ready(rec, 0);
    const p = Ty.filePlan(rec, []);
    assert.deepStrictEqual(p, [{ op: 'download', i: 0, id: rec.items[0].id, sig: rec.items[0].sig, stem: S, url: rec.items[0].durl }]);
    // ayni adla baska bir dosya duruyor (elle konmus ya da eski tasarim): degistirilir
    assert.deepStrictEqual(ops(rec, [f(S)]), [['replace', S]]);
    assert.deepStrictEqual(ops(rec, [f(S, 'arranged')]), [['replace', S]]);
    // yerine kondu
    rec.items[0].fstem = S; rec.items[0].fsig = rec.items[0].sig;
    assert.deepStrictEqual(ops(rec, [f(S)]), []);
    // sonradan klasorden silindi (eski gun klasoru temizlendi, dosyalar sifirlandi): kendiliginden yeniden inmez
    assert.deepStrictEqual(ops(rec, []), []);
    // not karti ve baska siparisin dosyasi bu listeye zaten girmez; adi beklenmeyen dosya kaldirilir
    assert.deepStrictEqual(ops(rec, [f(S), f('10777000169-30x42-Siyah'), f('10777000169-50x70-Siyah-Urun-1', 'arranged')]), [['remove', '10777000169-30x42-Siyah'], ['remove', '10777000169-50x70-Siyah-Urun-1']]);
    assert.strictEqual(Ty.filePlan(rec, [f('10777000169-30x42-Siyah', 'arranged')])[0].status, 'arranged');
    // duzeltme: yeni tasarim hazir olana kadar dosyaya dokunulmaz, hazir olunca degistirilir
    const id = rec.items[0].id;
    let r2 = tyBuild({ no: '10777000169', items: [{ ...tyItem({ values: { 'layer-1': 'Ahmet', 'layer-2': '11' } }), id }] }, rec).rec;
    assert.deepStrictEqual(ops(r2, [f(S)]), []);
    ready(r2, 0, 'https://cdn.teeinblue.com/designs/y/y.png');
    assert.deepStrictEqual(Ty.filePlan(r2, [f(S)]).map((a) => [a.op, a.url]), [['replace', 'https://cdn.teeinblue.com/designs/y/y.png']]);
    // ebat degisti: eski addaki dosya kalkar, yenisi iner
    r2 = tyBuild({ no: '10777000169', items: [{ ...tyItem({ size: '30x42', vid: 7620299 }), id }] }, rec).rec; ready(r2, 0);
    assert.deepStrictEqual(ops(r2, [f(S)]), [['download', '10777000169-30x42-Siyah'], ['remove', S]]);
    assert.strictEqual(Ty.stale(r2), true);   // eski dosya kalkana ve yenisi gelene kadar siparis dizilmez
    // urun eklendi: adlar "-Urun-N" olur; ilk urunun tasarimi ayni, yeni adla yeniden iner
    r2 = tyBuild({ no: '10777000169', items: [{ ...tyItem(), id }, tyItem({ size: '30x42', vid: 7620299 })] }, rec).rec;
    assert.strictEqual(Ty.designState(r2.items[0]), 'hazir'); assert.strictEqual(Ty.designState(r2.items[1]), 'yok');
    assert.deepStrictEqual(ops(r2, [f(S)]), [['download', S + '-Urun-1'], ['remove', S]]);
    // urun kaldirildi / kayit silindi: dosyalari kalkar; baska siparisin kaydi yoksa da kalkar
    assert.deepStrictEqual(ops({ ...rec, del: true }, [f(S), f(S + '-Urun-2', 'arranged')]), [['remove', S], ['remove', S + '-Urun-2']]);
    assert.deepStrictEqual(ops(null, [f(S)]), [['remove', S]]);
    // tasarimi hazir olmayan urunun (bekleyen / hatali) elinde eski bir adres kalmis olsa da dosya indirilmez
    for (const dstat of ['bekliyor', 'hata']) { const r4 = tyBuild({ no: '10777000169', items: [tyItem()] }).rec; ready(r4, 0); r4.items[0].dstat = dstat; assert.deepStrictEqual(ops(r4, []), [], dstat); }
    { const r4 = tyBuild({ no: '10777000169', items: [tyItem()] }).rec; ready(r4, 0); r4.items[0].dsig = 'eski-ozet'; assert.deepStrictEqual(ops(r4, []), []); }
    // adresi olmayan "hazir" tasarim indirilmez
    const r3 = tyBuild({ no: '10777000169', items: [tyItem()] }).rec; ready(r3, 0, '');
    assert.deepStrictEqual(ops(r3, []), []);
  });
  await t('trendyol: ortak durum — en son degistirenin kaydi gecerli, silinen kayit geri gelmez, eskiyen dusulur', () => {
    const now = 200 * 864e5;
    const a = { no: 1, at: now - 5000, name: 'eski' }, b = { no: 1, at: now - 1000, name: 'yeni' };
    assert.strictEqual(Ty.mergeShared({ 1: a }, { 1: b }, now)[1].name, 'yeni');
    assert.strictEqual(Ty.mergeShared({ 1: b }, { 1: a }, now)[1].name, 'yeni');
    // baska bilgisayarda silindi: bu bilgisayardaki eski hali geri gelmez
    const del = { no: 1, del: true, at: now - 500 };
    assert.strictEqual(Ty.mergeShared({ 1: del }, { 1: b }, now)[1].del, true);
    assert.strictEqual(Ty.mergeShared({ 1: b }, { 1: del }, now)[1].del, true);
    // silindikten sonra yeniden eklendi
    assert.strictEqual(Ty.mergeShared({ 1: del }, { 1: { no: 1, at: now - 100, name: 'yeniden' } }, now)[1].name, 'yeniden');
    // sure: silinen 30 gun, digerleri 120 gun
    const m = Ty.mergeShared({ 1: { no: 1, del: true, at: now - 31 * 864e5 }, 2: { no: 2, del: true, at: now - 29 * 864e5 }, 3: { no: 3, at: now - 121 * 864e5 }, 4: { no: 4, at: now - 119 * 864e5 } }, {}, now);
    assert.deepStrictEqual(Object.keys(m), ['2', '4']);
    // bozuk girisler yok sayilir
    assert.deepStrictEqual(Ty.mergeShared({ 1: null, 2: 'x', 3: { no: 3 }, 4: { no: 4, at: 'dun' } }, undefined, now), {});
    // ortak durum dosyasindan gecer: iki bilgisayar birbirinin kaydini gorur
    const Shared = require('../src/main/shared');
    const opt = (station) => ({ root: '/b', station, roles: {}, version: '1', now });
    const r1 = Shared.merge({}, { trendyol: { 10777000169: { no: 10777000169, at: now - 10, name: 'A', items: [] } } }, opt('PC-1'));
    const r2 = Shared.merge(r1.S, { trendyol: { 10777000170: { no: 10777000170, at: now - 5, name: 'B', items: [] } } }, opt('PC-2'));
    assert.deepStrictEqual(Object.keys(r2.L.trendyol), ['10777000169', '10777000170']);
    const r3 = Shared.merge(r2.S, r1.L, opt('PC-1'));
    assert.deepStrictEqual(Object.values(r3.L.trendyol).map((x) => x.name), ['A', 'B']);
    // yerel kopya ortak dosyadaki nesneyle ayni nesne degildir (biri degisince digeri bozulmaz)
    r3.L.trendyol[10777000169].name = 'degisti'; assert.strictEqual(r3.S.trendyol[10777000169].name, 'A');
    // Trendyol kaydi olmayan eski durum dosyasi da calisir
    assert.deepStrictEqual(Shared.merge({ v: 1 }, {}, opt('PC-1')).L.trendyol, {});
  });
  await t('trendyol: urun arama — yapistirilan urun adina en yakin urun once gelir; stok kodundan urun ve varyant okunur', () => {
    const L = [{ id: 1, name: 'Sarı Lacivert Baba ve 1 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo' }, { id: 2, name: 'Sarı Lacivert Anne Baba ve 2 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo' },
      { id: 3, name: 'Sarı Kırmızı Baba ve 1 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo' }, { id: 4, name: 'Sarı Lacivert Yeni Sezon 26-27 Arkası İsimli Numaralı Forma Poster Tablo' }, { id: 5, name: 'Sokak Haritası - Klasik (İstanbul)' }, { id: 6, name: 'Efsane 10 Numara Poster' }];
    assert.strictEqual(Ty.search(L, 'sari lacivert baba 1 cocuk')[0].id, 1);
    assert.strictEqual(Ty.search(L, 'SARI LACİVERT BABA VE 1 ÇOCUK FORMA ARKASI İSİMLİ NUMARALI STADYUM POSTER TABLO')[0].id, 1);
    assert.strictEqual(Ty.search(L, 'Sarı Lacivert Anne Baba ve 2 Çocuk Forma Arkası İsimli Numaralı Stadyum Poster Tablo')[0].id, 2);
    assert.strictEqual(Ty.search(L, 'kırmızı baba')[0].id, 3);
    assert.strictEqual(Ty.search(L, 'yeni sezon lacivert')[0].id, 4);
    assert.strictEqual(Ty.search(L, 'ISTANBUL harita')[0].id, 5);   // buyuk I / İ, ek almis kelime
    assert.deepStrictEqual(Ty.search(L, '1').map((x) => x.id).sort(), [1, 3]);   // "1" yalnizca tam kelime olarak eslesir ("10" degil)
    assert.strictEqual(Ty.search(L, '10 numara')[0].id, 6);
    assert.deepStrictEqual(Ty.search(L, 'zzz'), []); assert.deepStrictEqual(Ty.search(L, '  '), []);
    assert.strictEqual(Ty.search(L, 'poster', 2).length, 2); assert.strictEqual(Ty.search(L, 'post').length, 5);   // on ek: en az 2 harf
    assert.deepStrictEqual(Ty.parseSku('kgs_1087194_7620302'), { cid: 1087194, vid: 7620302 });
    assert.deepStrictEqual(Ty.parseSku('Stok kodu: KGS-1087194-7620302 '), { cid: 1087194, vid: 7620302 });
    assert.strictEqual(Ty.parseSku('1087194_7620302'), null); assert.strictEqual(Ty.parseSku('Sarı Lacivert'), null);
    // Trendyol'daki stok kodu ve barkod: urun numarasi, cerceve, ebat
    assert.deepStrictEqual(Ty.parseTyCode('TH-8124218507325-SYH-50x70'), { pid: '8124218507325', color: 'Siyah', size: '50x70' });
    assert.deepStrictEqual(Ty.parseTyCode(' stok kodu: th-8124218507325-ntr-30x42\n'), { pid: '8124218507325', color: 'Naturel', size: '30x42' });
    assert.deepStrictEqual(Ty.parseTyCode('TH-818799-BYZ-21x30'), { pid: '818799', color: 'Beyaz', size: '21x30' });
    assert.deepStrictEqual(Ty.parseTyCode('THTB8124218507325SYH5070'), { pid: '8124218507325', color: 'Siyah', size: '50x70' });
    assert.deepStrictEqual(Ty.parseTyCode('Barkod THTB7698726748221NTR1521.'), { pid: '7698726748221', color: 'Naturel', size: '15x21' });
    assert.deepStrictEqual(Ty.parseTyCode('THTB8124218507325BYZ70100'), { pid: '8124218507325', color: 'Beyaz', size: '70x100' });
    assert.deepStrictEqual(Ty.parseTyCode('THTB8124218507325BYZ100140'), { pid: '8124218507325', color: 'Beyaz', size: '100x140' });
    assert.deepStrictEqual(Ty.parseTyCode('TH-8124218507325-CVZ-50x70'), { pid: '8124218507325', color: '', size: '50x70' });   // bilinmeyen cerceve kodu
    for (const bad of ['', 'kgs_1087200_7620303', 'baba 1 çocuk', 'baba 1 çocuk 15 x 21', '10777000169', 'TH-VG-BADEM-SYH-50x70', 'XTH-8124218507325-SYH-50x70', 'TH-8124218507325-SYH-50x70X', 'TH-8124218507325-SYH', 'THTB8124218507325SYH50', 'ATH-8124732801085, 15 x 21']) assert.strictEqual(Ty.parseTyCode(bad), null, bad);
    // Trendyol siparis ekranindaki urun satiri: urun adi + model kodu + ebat. Addaki renkler takim rengidir, cerceve degil
    assert.deepStrictEqual(Ty.parseTyCode('Yeşil Siyah Yeni Sezon Forma Arkası İsimli Numaralı Taraftar Çerçeveli Poster Tablo TH-8124732801085, 15 x 21'), { pid: '8124732801085', color: '', size: '15x21' });
    assert.deepStrictEqual(Ty.parseTyCode('Tuhalf Siyah Beyaz Yeni Sezon Forma Arkası Taraftar Çerçeveli Poster Tablo TH-8013716815933, 50 x 70'), { pid: '8013716815933', color: '', size: '50x70' });
    assert.deepStrictEqual(Ty.parseTyCode('TH-8124732801085'), { pid: '8124732801085', color: '', size: '' });
    assert.deepStrictEqual(Ty.parseTyCode('Forma 26-27 Poster TH-8124732801085'), { pid: '8124732801085', color: '', size: '' });   // 26-27 ebat degildir
    assert.deepStrictEqual(Ty.parseTyCode('th-8124732801085,70 x 100'), { pid: '8124732801085', color: '', size: '70x100' });
    assert.deepStrictEqual(Ty.parseTyCode('Model Kodu: TH-818799 Beden: 50 x 70'), { pid: '818799', color: '', size: '50x70' });
    assert.deepStrictEqual(Ty.parseTyCode('… Poster Tablo TH-8124732801085, 15 x 21, Siyah'), { pid: '8124732801085', color: 'Siyah', size: '15x21' });   // koddan sonra tek renk
    assert.deepStrictEqual(Ty.parseTyCode('… Poster Tablo TH-8124732801085, 30 x 42 Renk: Naturel'), { pid: '8124732801085', color: 'Naturel', size: '30x42' });
    assert.deepStrictEqual(Ty.parseTyCode('Sarı Lacivert Poster Tablo Beyaz Çerçeve 21x30 cm TH-8124732801085'), { pid: '8124732801085', color: 'Beyaz', size: '21x30' });
    assert.deepStrictEqual(Ty.parseTyCode('TH-8124732801085 Siyah Beyaz'), { pid: '8124732801085', color: '', size: '' });   // iki renk: tahmin edilmez
    assert.strictEqual(Ty.parseTyCode('TH-8124732801085-XYZ'), null);
    { const list = [{ id: 1087194, name: 'A', pid: '8124218507325' }, { id: 1087195, name: 'B', pid: '8124218507326' }, { id: 818799, name: 'C', pid: '7698726748221' }, { id: 5, name: 'D', pid: '' }];
      assert.strictEqual(Ty.campaignOfCode(list, Ty.parseTyCode('TH-8124218507326-SYH-50x70')).id, 1087195);   // magazadaki urun numarasi
      assert.strictEqual(Ty.campaignOfCode(list, Ty.parseTyCode('TH-818799-SYH-50x70')).id, 818799);            // Teeinblue urun numarasi (ilk yuklenen urun)
      assert.strictEqual(Ty.campaignOfCode(list, Ty.parseTyCode('TH-7698726748221-SYH-50x70')).id, 818799);
      assert.strictEqual(Ty.campaignOfCode(list, Ty.parseTyCode('TH-7516831121469-SYH-50x70')), null);
      assert.strictEqual(Ty.campaignOfCode(list, null), null); assert.strictEqual(Ty.campaignOfCode([{ id: 9, name: 'pid yok' }], { pid: '' }), null);
      const vs = [{ id: 1, size: '50x70', color: 'Siyah' }, { id: 2, size: '50x70', color: 'Beyaz' }, { id: 3, size: '30x42', color: 'Siyah' }, { id: 4, size: '30x42', color: 'siyah' }];
      assert.strictEqual(Ty.variantOfCode(vs, { pid: 'x', color: 'Beyaz', size: '50x70' }).id, 2);
      assert.strictEqual(Ty.variantOfCode(vs, { pid: 'x', color: 'Siyah', size: '30x42' }), null);   // iki secenek uyuyor: tahmin edilmez
      assert.strictEqual(Ty.variantOfCode(vs, { pid: 'x', color: '', size: '50x70' }), null);
      assert.strictEqual(Ty.variantOfCode(vs, { pid: 'x', color: 'Naturel', size: '50x70' }), null); assert.strictEqual(Ty.variantOfCode(null, null), null); }
  });
  await t('trendyol: paketleme — Shopify\'da aranmaz, kargo fişi istenmez; silinen, düzeltilen ve eski baskı durur', () => {
    const Paket = require('../src/main/paket'), Kod = require('../src/main/kod');
    const rec = tyBuild({ no: '10777000169', items: [tyItem({ qty: 2 }), tyItem({ size: '30x42', color: 'Naturel' })] }).rec;
    const pieces = Paket.piecesFromItems(rec.no, Ty.pieceItems(rec));
    assert.deepStrictEqual(pieces.map((p) => [p.key, p.name, p.size, p.frame.label, p.k, p.n]), [['1-1', '10777000169-50x70-Siyah-Urun-1-2Adet', '50x70', 'Siyah', 1, 3], ['1-2', '10777000169-50x70-Siyah-Urun-1-2Adet', '50x70', 'Siyah', 2, 3], ['2-1', '10777000169-30x42-Naturel-Urun-2', '30x42', 'Naturel', 3, 3]]);
    assert.deepStrictEqual(Paket.piecesFromItems(1, [{ size: '50x70', color: 'Siyah', qty: 1 }]).map((p) => p.key), ['0-1']);
    const base = { no: rec.no, order: null, shopError: null, pieces, missing: false, localCount: 0, sorunlu: null, packed: null, cargo: { type: null }, ty: { deleted: false, stale: false, oldPrint: false, fixedAt: 0 } };
    let v = Paket.verdict(base);
    assert.strictEqual(v.state, 'ok', JSON.stringify(v));   // "Shopify'da yok" ya da "kargo kaydi yok" uyarisi cikmaz
    assert.deepStrictEqual(Paket.actionOf(v, base.cargo, base.ty).kind, 'nolabel'); assert.match(Paket.actionOf(v, base.cargo, base.ty).sub, /Trendyol panelinden/);
    // dosyasi hic inmemis kayit da "siparis bulunamadi" demez
    assert.notStrictEqual(Paket.verdict({ ...base, pieces: [] }).stops.map((s) => s.code).join(), 'yok');
    v = Paket.verdict({ ...base, ty: { ...base.ty, deleted: true } });
    assert.deepStrictEqual([v.state, v.stops[0].code, Paket.actionOf(v, base.cargo, base.ty).kind], ['stop', 'iptal', 'none']);
    v = Paket.verdict({ ...base, ty: { ...base.ty, stale: true } });
    assert.deepStrictEqual([v.state, v.stops[0].title], ['stop', 'Tasarım düzeltiliyor']);
    v = Paket.verdict({ ...base, ty: { ...base.ty, oldPrint: true, fixedAt: Date.now() } });
    assert.deepStrictEqual([v.state, v.stops[0].title], ['stop', 'Düzeltilen tasarım basılmadı']);
    // baski dosyasi henuz hazir olmayan urun: uyari
    assert.deepStrictEqual(Paket.verdict({ ...base, missing: true }).warns.map((w) => w.code), ['tasarim-yok']);
    // sorunlu / zaten paketlenmis kurallari aynen gecerli
    assert.strictEqual(Paket.verdict({ ...base, sorunlu: { not: 'isim yanlis' } }).stops[0].code, 'sorunlu');
    assert.strictEqual(Paket.verdict({ ...base, packed: { at: Date.now(), by: 'PC-1' } }).stops[0].code, 'paketlendi');
    // okutulan baski: dogru parca; ebadi sonradan degisen urunun eski baskisi durur
    const scan = (urun, copy, size, color) => Kod.parseCode(Kod.pieceCode(rec.no, urun, copy, size, color));
    assert.deepStrictEqual(Paket.verdict({ ...base, scan: scan(2, 1, '30x42', 'Naturel') }).scan, { key: '2-1', exact: true });
    v = Paket.verdict({ ...base, scan: scan(2, 1, '50x70', 'Naturel') });
    assert.deepStrictEqual([v.state, v.stops[0].code], ['stop', 'degisti']);
    v = Paket.verdict({ ...base, scan: scan(5, 1, '21x30', 'Beyaz') });
    assert.deepStrictEqual([v.state, v.stops[0].code], ['stop', 'degisti']);
    // Trendyol olmayan siparislerde davranis degismedi
    assert.deepStrictEqual(Paket.verdict({ ...base, ty: null, localCount: 1 }).warns.map((w) => w.code), ['shopify-yok']);
    assert.strictEqual(Paket.actionOf({ state: 'ok', stops: [], warns: [] }, { type: null }).label, 'Fişsiz paketlendi işaretle');
    // Trendyol baglantisi kuruluysa (kargo turu 'trendyol') hazir etiket Paketleme'de yazdirilir; yazdirilmissa yalnizca paketlenir
    const okv = { state: 'ok', stops: [], warns: [] }, tyc = (o) => ({ type: 'trendyol', title: 'Trendyol', labelAt: 0, ...o });
    assert.deepStrictEqual(Paket.actionOf(okv, tyc(), {}), { kind: 'print', label: 'Fişi yazdır ve paketle', sub: 'Trendyol · hazır kargo etiketi' });
    const mk = Paket.actionOf(okv, tyc({ labelAt: Date.now() - 60000 }), {});
    assert.deepStrictEqual([mk.kind, mk.label, /^Trendyol · fiş .+ yazdırılmış$/.test(mk.sub)], ['mark', 'Paketlendi', true]);
    assert.strictEqual(Paket.actionOf(okv, { type: null, title: 'Trendyol', labelAt: 0 }, {}).kind, 'nolabel');             // baglanti yok: barkod panelden
    assert.strictEqual(Paket.actionOf({ ...okv, resend: true }, tyc(), {}).kind, 'nolabel');                              // tekrar gonderilecek baski: fis buradan cikmaz
    assert.strictEqual(Paket.actionOf({ state: 'stop', stops: [{ code: 'iptal' }], warns: [] }, tyc(), {}).kind, 'none');   // duran sipariste dugme yok
  });
  await t('trendyol: baski alti seridinde TRENDYOL yazar; uzun numarayla en kucuk ebada da sigar', () => {
    const Kod = require('../src/main/kod');
    const base = { order: 10777000169, urun: 0, copy: 1, size: '50x70', color: 'Naturel', k: 1, n: 1 };
    const a = Kod.makeStrip(base, { dpi: 300 }), b = Kod.makeStrip({ ...base, kanal: 'TRENDYOL' }, { dpi: 300 });
    assert.strictEqual(a.text, '#10777000169 NATUREL 50X70'); assert.strictEqual(b.text, '#10777000169 TRENDYOL NATUREL 50X70');
    assert.strictEqual(a.code, b.code);
    // 15x21: 150 mm genislik, iki yandan 8 mm bosluk
    const c = Kod.makeStrip({ ...base, size: '15x21', kanal: 'TRENDYOL', tekrar: true, k: 2, n: 3 }, { dpi: 300, maxWidthPx: Math.floor(((150 - 16) * 300) / 25.4) });
    assert.ok(c && c.text.startsWith('#10777000169 TRENDYOL'), c && c.text);
    assert.ok(c.bitmap.width <= Math.floor(((150 - 16) * 300) / 25.4));
  });
  await t('trendyol: serit ayari kapaliyken yalnizca Trendyol baskilarina serit hazirlanir', () => {
    const Kod = require('../src/main/kod');
    // karar: ayar kapali + Shopify -> yok; ayar kapali + Trendyol -> varsayilan olculer; ayar acik -> hepsi (olculer sinirlanir)
    assert.strictEqual(Kod.stripFor({ enabled: false }, ''), null);
    assert.strictEqual(Kod.stripFor(undefined, ''), null);
    assert.deepStrictEqual(Kod.stripFor({ enabled: false }, 'TRENDYOL'), { bottomMm: 1, leftMm: 8, heightMm: 3.2 });
    assert.deepStrictEqual(Kod.stripFor(undefined, 'TRENDYOL'), { bottomMm: 1, leftMm: 8, heightMm: 3.2 });
    assert.deepStrictEqual(Kod.stripFor({ enabled: false, bottomMm: 2, leftMm: 12, heightMm: 4 }, 'TRENDYOL'), { bottomMm: 2, leftMm: 12, heightMm: 4 });
    assert.deepStrictEqual(Kod.stripFor({ enabled: true, bottomMm: 99, leftMm: -5, heightMm: 1 }, ''), { bottomMm: 10, leftMm: 0, heightMm: 2 });
    const TY = 10666000101;
    const mk = () => [{ items: [
      { order: 3301, urun: 0, copy: 1, size: '50x70', color: 'Siyah', wMm: 500, hMm: 700, name: '3301-50x70-Siyah.png' },
      { order: TY, urun: 1, copy: 1, size: '50x70', color: 'Siyah', wMm: 700, hMm: 500, rotated: true, name: 'ty-50x70-Siyah.png' },
      { order: TY, urun: 0, copy: 1, size: '30x42', color: 'Cercevesiz', wMm: 300, hMm: 420, name: 'ty-cercevesiz.png' },   // cercevesiz: seridi gizleyecek cerceve yok
      { order: TY, note: true, wMm: 100, hMm: 100, name: 'ty-not.png' },                                                       // not karti pakete girer
      { card: true, wMm: 100, hMm: 150, name: 'kart.png' },
    ] }];
    const run = (cfg, extra = {}) => {
      const sheets = mk(), calls = { dir: 0, pieces: 0, warn: [] };
      let d = null;
      const r = Kod.prepareStrips(sheets, { cfg, dpi: 300, kanal: (no) => (no === TY ? 'TRENDYOL' : ''),
        pieces: () => { calls.pieces++; return new Map([[TY, { total: 2, index: new Map([['0-1', 1], ['1-1', 2]]) }]]); },
        dir: () => { calls.dir++; d = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-serit-')); return d; },
        warn: (i, e) => calls.warn.push(i.name + ': ' + e.message), ...extra });
      return { r, it: sheets[0].items, calls, d };
    };
    // ayar kapali: tek serit, o da Trendyol baskisinin
    const a = run({ enabled: false });
    assert.deepStrictEqual([a.r.count, a.calls.dir, a.calls.pieces, a.calls.warn], [1, 1, 1, []]);
    assert.strictEqual(a.r.dir, a.d);
    assert.deepStrictEqual(a.it.map((i) => !!i.strip), [false, true, false, false, false]);
    assert.deepStrictEqual({ ...a.it[1].strip, file: path.basename(a.it[1].strip.file) }, { file: 'kod-1.png', leftMm: 8, bottomMm: 1 });
    assert.deepStrictEqual(Kod.parseCode(a.it[1].kod), { no: TY, urun: 1, copy: 1, vh: Kod.variantHash('50x70', 'Siyah'), scanned: true });
    // dosyadaki serit: TRENDYOL ve 2/2 (siparisin ikinci parcasi) yazar; genislik tasarimin dik kenarina (500 mm) gore sinirlanir
    const want = Kod.makeStrip({ order: TY, urun: 1, copy: 1, size: '50x70', color: 'Siyah', k: 2, n: 2, tekrar: false, kanal: 'TRENDYOL' }, { dpi: 300, heightMm: 3.2, maxWidthPx: Math.floor(((500 - 16) * 300) / 25.4) });
    assert.strictEqual(want.text, '#10666000101 TRENDYOL 2/2 SIYAH 50X70');
    assert.ok(fs.readFileSync(a.it[1].strip.file).equals(Kod.png(want.bitmap, 300)), 'serit dosyasi beklenenden farkli');
    // ayar acik: Shopify baskisi da serit alir (TRENDYOL yazmaz)
    const b = run({ enabled: true, heightMm: 4 });
    assert.deepStrictEqual([b.r.count, b.calls.dir, b.calls.pieces], [2, 1, 1]);
    assert.deepStrictEqual(b.it.map((i) => !!i.strip), [true, true, false, false, false]);
    assert.ok(fs.readFileSync(b.it[0].strip.file).equals(Kod.png(Kod.makeStrip({ order: 3301, urun: 0, copy: 1, size: '50x70', color: 'Siyah', k: 1, n: 1, kanal: '' }, { dpi: 300, heightMm: 4, maxWidthPx: Math.floor(((500 - 16) * 300) / 25.4) }).bitmap, 300)));
    // Trendyol baskisi yokken ve ayar kapaliyken hicbir sey hazirlanmaz (klasor acilmaz, dosyalar okunmaz)
    const c = run({ enabled: false }, { kanal: () => '' });
    assert.deepStrictEqual([c.r, c.calls.dir, c.calls.pieces], [{ dir: null, count: 0 }, 0, 0]);
    assert.ok(c.it.every((i) => !i.strip && !i.kod));
    // bir baskida hata olursa digerleri etkilenmez
    const e = run({ enabled: true }, { pieces: () => { throw new Error('klasor okunamadi'); } });
    assert.deepStrictEqual([e.r.count, e.calls.warn.length], [0, 3]);
    assert.ok(/klasor okunamadi/.test(e.calls.warn[0]), e.calls.warn[0]);
    for (const x of [a, b]) fs.rmSync(x.d, { recursive: true, force: true });
  });

  await t('trendyol: kisisellestirme notundan isim ve numara okunur; birden fazla kisilik ya da belirsiz notlar okunmaz', () => {
    const T = require('../src/renderer/tynot.js');
    const P = (x) => { const r = T.parse(x); return r ? [r.name, r.number, r.kind] : null; };
    // anahtar sozcuklu
    assert.deepStrictEqual(P('isim:Kaan numara:7'), ['Kaan', '7', 'anahtar']);
    assert.deepStrictEqual(P('İSİM: MEHMET ALİ\r\nNUMARA: 10'), ['MEHMET ALİ', '10', 'anahtar']);
    assert.deepStrictEqual(P('ISIM KAAN NUMARA 9'), ['KAAN', '9', 'anahtar']);
    assert.deepStrictEqual(P('isim Kaan, numara 7'), ['Kaan', '7', 'anahtar']);
    assert.deepStrictEqual(P('Numara: 45 İsim: Efe'), ['Efe', '45', 'anahtar']);
    assert.deepStrictEqual(P('isim: Ali Veli numara: 9 teşekkürler'), ['Ali Veli', '9', 'anahtar']);
    assert.deepStrictEqual(P('numara: 9 isim: Ali Veli teşekkürler'), ['Ali Veli', '9', 'anahtar']);
    assert.deepStrictEqual(P('İsim Ömer Faruk Numara 61 teşekkür ederim'), ['Ömer Faruk', '61', 'anahtar']);
    assert.deepStrictEqual(P('forma numarası 23 isim Deniz'), ['Deniz', '23', 'anahtar']);
    assert.deepStrictEqual(P('isim: Ali no: 5'), ['Ali', '5', 'anahtar']);
    assert.deepStrictEqual(P('adet 2 isim Can numara 4'), ['Can', '4', 'anahtar']);
    assert.deepStrictEqual(P('isim:Zeynep numara:07'), ['Zeynep', '07', 'anahtar']);     // bastaki sifir korunur
    assert.deepStrictEqual(P('isim Kaan 7 numara'), ['Kaan', '7', 'anahtar']);
    assert.deepStrictEqual(P('Kaan numara 7'), ['Kaan', '7', 'anahtar']);
    assert.deepStrictEqual(P('7 numara Kaan'), ['Kaan', '7', 'anahtar']);
    assert.deepStrictEqual(P('isim: Kaan.'), ['Kaan', '', 'anahtar']);                    // yalnizca isim
    assert.deepStrictEqual(P('Sırt numarası 7 olsun'), ['', '7', 'anahtar']);             // yalnizca numara
    assert.deepStrictEqual(P('forma arkası Kaan numara 7'), ['', '7', 'anahtar']);        // isim oldugu belli degil: yalnizca numara
    assert.deepStrictEqual(P('isim: Ali 10 numara: 10'), ['', '10', 'anahtar']);          // isimde rakam olmaz
    assert.deepStrictEqual(P('isim: ' + 'a'.repeat(31) + ' numara: 7'), ['', '7', 'anahtar']);   // 30 harften uzun isim alinmaz
    assert.deepStrictEqual(P('Kaan numara 7 Yılmaz'), ['', '7', 'anahtar']);              // anahtarsiz isim numaranin iki yanindaysa alinmaz
    assert.strictEqual(P('isim: Ali isim: Veli numara: 7'), null);                         // iki isim: hangisi oldugu belli degil
    assert.strictEqual(P('isim Ali isim Veli'), null);
    // yalin: notun tamami isim + numara
    assert.deepStrictEqual(P('Poyraz 04'), ['Poyraz', '04', 'yalin']);
    assert.deepStrictEqual(P('04 Poyraz'), ['Poyraz', '04', 'yalin']);
    assert.deepStrictEqual(P('POYRAZ - 4'), ['POYRAZ', '4', 'yalin']);
    assert.deepStrictEqual(P('  Poyraz 04 olsun lütfen. '), ['Poyraz', '04', 'yalin']);
    assert.deepStrictEqual(P('Mehmet Ali Yılmaz 10'), ['Mehmet Ali Yılmaz', '10', 'yalin']);
    assert.deepStrictEqual(P('Adil 10'), ['Adil', '10', 'yalin']);                        // "adi" anahtar sozcugu sanilmaz
    // okunmaz: birden fazla isim / numara, baba - cocuk tasarimi, soru, baska bir sey
    for (const x of ['Çocuk 12 numara isim EFE Baba 08 numara isim HAKAN Atkıda BU SEVDA HİÇ BİTMEZ', 'baba ismi Ahmet 10 çocuk ismi Ali 8', 'isim Kaan numara 7 numara 9', 'Baba 10', 'çocuk Ali 8',
      'kargo ne zaman gelir', 'Ali 10 olur mu', 'not: hızlı gönderin', '2 adet', 'beden 42', 'Teşekkürler', '10', 'Poyraz', '', '   ', null, undefined, 'Poyraz 1234', 'x'.repeat(40) + ' 7']) assert.strictEqual(P(x), null, String(x));
    // sablon alanlari: etiketten isim / numara alani oldugu anlasilir
    assert.deepStrictEqual(['İsim yazın', 'Sırt numarası yazın', 'Baba ismi', 'Baba numarası', 'Çocuk adı', 'Forma No', 'Ad Soyad', 'Atkı yazısı', 'Yıl', 'Not', ''].map(T.labelKind),
      ['name', 'number', 'name', 'number', 'name', 'number', 'name', '', '', '', '']);
    // eski tip tasarimlardaki etiketler (ek almis hali): "numarasını", "isminizi", "adınızı"
    assert.deepStrictEqual(['Sırt numarasını yazın', 'Lütfen sırt numarası yazın', 'Lütfen numara yazın', 'Forma numaranız', 'Numaranızı yazın', 'Numarayı yazın'].map(T.labelKind), Array(6).fill('number'));
    assert.deepStrictEqual(['Lütfen isim yazın', 'İsminizi yazın', 'Çocuğun ismini yazın', 'İsimleri yazın', 'Adınızı yazın', 'Adını yaz', 'Takım adı'].map(T.labelKind), Array(7).fill('name'));
    assert.deepStrictEqual(['Adet', 'Adres', 'Adidas', 'Nota', 'Not', 'Normal', 'Kadın', 'İsimli poster', 'İsimsiz', 'Numaralı', 'Numarasız', 'Tarih', 'Lütfen temayı yazın', 'Kordinatlar'].map(T.labelKind), Array(14).fill(''));
  });

  console.log('Trendyol API (siparisi numarasindan okuma)');
  const TyApi = require('../src/main/tyapi');
  {
    const KEY = 'anahtar-GIZLI-1', SEC = 'sifre-GIZLI-2', B64 = Buffer.from(KEY + ':' + SEC).toString('base64');
    const cfg = { sellerId: ' 123456 ', apiKey: KEY, apiSecret: SEC };
    const leak = (e) => assert.ok(![KEY, SEC, B64].some((x) => (String(e.message) + String(e.stack) + JSON.stringify(e)).includes(x)), 'API bilgisi hata iletisinde');
    const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    const line = (o) => ({ quantity: 1, stockCode: 'TH-8124218507325-SYH-50x70', barcode: 'THTB8124218507325SYH5070', productName: 'Baba 2 Çocuk Forma Arkası Poster Tablo', productSize: '50x70', productColor: 'Siyah', lineId: 1, orderLineItemStatusName: 'Created', ...o });
    const pkg = (o) => ({ orderNumber: '10777000169', shipmentPackageId: 1, status: 'Created', shipmentPackageStatus: 'Created', orderDate: 1766700000000, customerFirstName: 'Hesap', customerLastName: 'Sahibi', cargoTrackingNumber: '7330012345678901', cargoProviderName: 'Trendyol Express',
      shipmentAddress: { firstName: 'Deniz', lastName: 'Kaya', fullName: 'Deniz  Kaya', address1: 'Gizli Sok. 1', phone: '05550000000' }, customerEmail: 'gizli@ornek.com', identityNumber: '11111111111', lines: [line()], ...o });
    // srv(fn): fn(url, init) -> Response; istekler kaydedilir
    const srv = (fn) => { const reqs = []; return { reqs, api: (c = cfg, o = {}) => TyApi.createApi(c, { fetchImpl: async (url, init) => { reqs.push({ url: String(url), init }); return fn(new URL(url), init, reqs.length); }, ...o }) }; };

    await t('trendyol api: istek yalnizca apigw.trendyol.com v2 siparis ucuna gider; Basic kimlik ve "{satici} - SelfIntegration" kimligiyle; yonlendirme izlenmez', async () => {
      const s = srv(() => J({ totalElements: 1, content: [pkg()] }));
      const o = await s.api().order('10777000169');
      assert.strictEqual(s.reqs.length, 1);
      const r = s.reqs[0], u = new URL(r.url);
      assert.strictEqual(u.origin + u.pathname, 'https://apigw.trendyol.com/integration/order/sellers/123456/v2/orders');
      assert.strictEqual(u.searchParams.get('orderNumber'), '10777000169'); assert.strictEqual(u.searchParams.get('startDate'), null);
      assert.strictEqual(r.init.method, 'GET'); assert.strictEqual(r.init.redirect, 'manual'); assert.ok(r.init.signal);
      assert.strictEqual(r.init.headers.Authorization, 'Basic ' + B64);
      assert.strictEqual(r.init.headers['User-Agent'], '123456 - SelfIntegration');
      // ozet: alici adi (hesap sahibi degil), durum, urun satiri; adres / telefon / e-posta / kimlik alinmaz
      assert.deepStrictEqual(o, { no: 10777000169, name: 'Deniz Kaya', statuses: ['Created'], status: 'Yeni', cancelled: false, waiting: false, shipped: false, orderDate: 1766700000000, dropped: 0,
        packages: [{ id: '1', tracking: '7330012345678901', provider: 'Trendyol Express', status: 'Created' }],
        lines: [{ code: 'TH-8124218507325-SYH-50x70', barcode: 'THTB8124218507325SYH5070', name: 'Baba 2 Çocuk Forma Arkası Poster Tablo', size: '50x70', color: 'Siyah', qty: 1 }] });
      assert.ok(!/Gizli Sok|0555|gizli@|11111111111/.test(JSON.stringify(o)), 'kisisel bilgi ozete gecti');
      // stok kodu, programin urun cozucusuyle okunur
      assert.deepStrictEqual(Ty.parseTyCode(o.lines[0].code), Ty.parseTyCode('TH-8124218507325-SYH-50x70'));
      assert.ok(Ty.parseTyCode(o.lines[0].code), 'stok kodu cozulmeli');
    });

    await t('trendyol api: bolunen / iptal edilen paketler — olu paket sayilmaz, iptal satiri listeye girmez, ayni satir iki kez sayilmaz', async () => {
      const S = (pkgs) => TyApi.summarize('10777000169', pkgs);
      // paket bolunmus: eski paket (UnPacked) iki satirla duruyor, yerine iki yeni paket acilmis (biri iptal)
      let o = S([pkg({ shipmentPackageId: 1, status: 'UnPacked', lines: [line({ lineId: 1 }), line({ lineId: 2, stockCode: 'TH-1-BYZ-30x42' })] }),
        pkg({ shipmentPackageId: 2, status: 'Picking', lines: [line({ lineId: 1, quantity: 2 })] }),
        pkg({ shipmentPackageId: 3, status: 'Cancelled', lines: [line({ lineId: 2, stockCode: 'TH-1-BYZ-30x42', orderLineItemStatusName: 'Cancelled' })] })]);
      assert.deepStrictEqual(o.lines.map((l) => l.code + '×' + l.qty), ['TH-8124218507325-SYH-50x70×2']);
      assert.deepStrictEqual([o.status, o.cancelled, o.statuses], ['Hazırlanıyor', false, ['Picking']]);
      // canli pakette iptal edilmis satir
      o = S([pkg({ lines: [line({ lineId: 1 }), line({ lineId: 2, orderLineItemStatusName: 'Cancelled' }), line({ lineId: 3, orderLineItemStatusName: 'UnSupplied' })] })]);
      assert.deepStrictEqual([o.lines.length, o.dropped, o.cancelled], [1, 2, false]);
      // ayni satir iki canli pakette gorunurse bir kez sayilir
      o = S([pkg({ shipmentPackageId: 1, lines: [line({ lineId: 7 })] }), pkg({ shipmentPackageId: 2, lines: [line({ lineId: 7 }), line({ lineId: 8, stockCode: 'TH-2-NTR-21x30' })] })]);
      assert.deepStrictEqual(o.lines.map((l) => l.code), ['TH-8124218507325-SYH-50x70', 'TH-2-NTR-21x30']);
      // siparisin tamami iptal
      o = S([pkg({ status: 'Cancelled', lines: [line({ orderLineItemStatusName: 'Cancelled' })] })]);
      assert.deepStrictEqual([o.lines.length, o.cancelled, o.status], [0, true, 'İptal edildi']);
      o = S([pkg({ status: 'UnSupplied' })]); assert.strictEqual(o.cancelled, true);
      // odeme onayi bekleyen, kargoya verilmis
      assert.deepStrictEqual([S([pkg({ status: 'Awaiting' })]).waiting, S([pkg({ status: 'Created' })]).waiting], [true, false]);
      assert.deepStrictEqual([S([pkg({ status: 'Shipped' })]).shipped, S([pkg({ status: 'Delivered' })]).shipped, S([pkg({ status: 'Created' })]).shipped], [true, true, false]);
      assert.strictEqual(S([pkg({ status: 'BilinmeyenDurum' })]).status, 'BilinmeyenDurum');
      // eski yanit bicimi (merchantSku, id) ve bozuk alanlar
      o = S([{ orderNumber: '10777000169', id: 5, status: 'Created', customerFirstName: 'Ece', customerLastName: 'Polat', lines: [{ id: 9, quantity: '3', merchantSku: 'TH-9-SYH-30x42', barcode: null }, null, { quantity: 500, stockCode: 'x'.repeat(300) }] }, null, 'x']);
      assert.deepStrictEqual([o.name, o.lines.map((l) => [l.code.length, l.qty])], ['Ece Polat', [[14, 3], [80, 99]]]);
      assert.deepStrictEqual(S([]).lines, []); assert.strictEqual(S(null).cancelled, false);
    });

    await t('trendyol api: bulunamayan siparis — son dort hafta ikiser haftalik araliklarla sorulur; baska siparisin paketi alinmaz', async () => {
      const T = 1767000000000;
      // hic yok: 3 sorgu, sonuc null
      let s = srv(() => J({ totalElements: 0, content: [] }));
      assert.strictEqual(await s.api(cfg, { now: () => T }).order(10777000169), null);
      assert.strictEqual(s.reqs.length, 3);
      const w = s.reqs.slice(1).map((r) => { const u = new URL(r.url); return [Number(u.searchParams.get('startDate')), Number(u.searchParams.get('endDate')), u.searchParams.get('orderNumber')]; });
      assert.ok(w.every((x) => x[2] === '10777000169' && x[1] - x[0] <= 14 * 864e5 && x[1] > x[0]), 'aralik iki haftayi asmamali');
      assert.deepStrictEqual([w[0][1], w[1][1] === w[0][0], T - w[1][0] >= 27 * 864e5], [T, true, true]);
      // ikinci aralikta bulunur: orada durur
      s = srv((u, _i, n) => J({ content: n === 2 ? [pkg()] : [] }));
      assert.strictEqual((await s.api().order('10777000169')).name, 'Deniz Kaya'); assert.strictEqual(s.reqs.length, 2);
      // yanitta baska numarali paket: sayilmaz
      s = srv(() => J({ content: [pkg({ orderNumber: '10777000170' })] }));
      assert.strictEqual(await s.api().order('10777000169'), null);
      // aralikli sorgu kabul edilmezse (400) "bulunamadi" sayilir, hata verilmez
      s = srv((u) => (u.searchParams.get('startDate') ? J({ errors: [{ message: 'tarih araligi' }] }, 400) : J({ content: [] })));
      assert.strictEqual(await s.api().order('10777000169'), null); assert.strictEqual(s.reqs.length, 2);
      // numara bicimi: istek gonderilmez
      s = srv(() => J({}));
      for (const no of ['', '3301', '0123456789', '123456789012345', 'abc']) await assert.rejects(s.api().order(no), (e) => e.code === 'no', String(no));
      assert.strictEqual(s.reqs.length, 0);
      assert.strictEqual((await srv(() => J({ content: [pkg({ orderNumber: 10777000169 })] })).api().order(' 10777000169 ')).no, 10777000169);
    });

    await t('trendyol api: hatalar anlasilir iletilere cevrilir; API bilgileri hicbirinde gecmez; yonlendirme izlenmez', async () => {
      const fails = async (res, code, re) => { const s = srv(() => res()); await assert.rejects(s.api().order('10777000169'), (e) => { leak(e); assert.ok(e instanceof TyApi.TrendyolError); return e.code === code && re.test(e.message); }, code); return s; };
      await fails(() => J({ timestamp: 1, exception: 'ClientApiAuthenticationException' }, 401), 'yetki', /API Key ya da API Secret Key hatalı.*ClientApiAuthenticationException/);
      await fails(() => J({ errors: [{ key: 'x', message: `anahtar ${KEY} sifre ${SEC} ${B64} yanlis` }] }, 401), 'yetki', /•••/);
      await fails(() => new Response('<html><title>Forbidden</title></html>', { status: 403, headers: { 'Content-Type': 'text/html' } }), 'yetki', /403.*Satıcı ID/);
      await fails(() => J({}, 429), 'sinir', /çok fazla istek/);
      await fails(() => J({ message: 'ic hata' }, 500), 'http', /HTTP 500: ic hata/);
      await fails(() => new Response('<html>bakim</html>', { status: 200 }), 'yanit', /anlaşılmayan/);
      await fails(() => new Response('null', { status: 200 }), 'yanit', /anlaşılmayan/);
      const r = await fails(() => new Response('', { status: 302, headers: { location: 'https://baska.ornek/' } }), 'adres', /yönlendirdi/);
      assert.strictEqual(r.reqs.length, 1); assert.ok(r.reqs.every((x) => x.url.startsWith('https://apigw.trendyol.com/')));
      await fails(() => { throw new TypeError('fetch failed'); }, 'ag', /ulaşılamadı/);
      await fails(() => { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; }, 'ag', /zamanında/);
      // ayar eksik / bozuk: istek gonderilmez
      for (const [c, code] of [[{}, 'yok'], [{ sellerId: '', apiKey: '', apiSecret: '' }, 'yok'], [{ sellerId: '12a', apiKey: KEY, apiSecret: SEC }, 'ayar'], [{ sellerId: '123', apiKey: KEY, apiSecret: ' ' }, 'ayar'], [{ sellerId: '123', apiKey: '', apiSecret: SEC }, 'ayar']]) {
        const s = srv(() => J({}));
        await assert.rejects(s.api(c).order('10777000169'), (e) => { leak(e); return e.code === code; }, JSON.stringify(c).length + code);
        assert.strictEqual(s.reqs.length, 0);
        assert.strictEqual(TyApi.configured(c), false);
      }
      assert.strictEqual(TyApi.configured(cfg), true);
      assert.strictEqual(TyApi.configured({ sellerId: 123456, apiKey: KEY, apiSecret: SEC }), true);
    });

    await t('trendyol api: v2 yolu yoksa (404) eski yol denenir ve hatirlanir; ikisi de yoksa Satici ID uyarisi; baglanti denemesi', async () => {
      let s = srv((u) => (/\/v2\/orders$/.test(u.pathname) ? J({}, 404) : J({ totalElements: 4, content: [pkg({ lines: [{ id: 1, quantity: 1, merchantSku: 'TH-9-SYH-30x42' }] })] })));
      const api = s.api();
      assert.strictEqual((await api.order('10777000169')).lines[0].code, 'TH-9-SYH-30x42');
      assert.deepStrictEqual(s.reqs.map((r) => new URL(r.url).pathname.replace(/^.*sellers\/123456/, '')), ['/v2/orders', '/orders']);
      await api.order('10777000169');
      assert.strictEqual(new URL(s.reqs[2].url).pathname.endsWith('/123456/orders'), true); assert.strictEqual(s.reqs.length, 3);
      s = srv(() => J({}, 404));
      await assert.rejects(s.api().order('10777000169'), (e) => e.code === 'yol' && /Satıcı ID/.test(e.message)); assert.strictEqual(s.reqs.length, 2);
      // baglanti denemesi
      s = srv(() => J({ totalElements: 37, content: [pkg()] }));
      assert.deepStrictEqual(await s.api().test(), { ok: true, total: 37 });
      assert.strictEqual(new URL(s.reqs[0].url).search, '?size=1');
      await assert.rejects(srv(() => J({}, 401)).api().test(), (e) => e.code === 'yetki');
    });

    await t('trendyol api: bekleyen siparisler — Yeni ve Hazirlaniyor paketleri siparise gore toplanir, en eski once; sayfalar okunur', async () => {
      const T = 1767000000000;
      const P = (no, id, st, date, lines) => pkg({ orderNumber: String(no), shipmentPackageId: id, status: st, shipmentPackageStatus: st, orderDate: date, lines });
      const data = { Created: [[P(10777000171, 3, 'Created', T - 1000, [line({ lineId: 31 })]), P(10777000170, 2, 'Created', T - 5000, [line({ lineId: 21 })])], [P(10777000172, 4, 'Created', T - 3000, [line({ lineId: 41, orderLineItemStatusName: 'Cancelled' })]), { orderNumber: 'abc', lines: [line()] }, null]],
        Picking: [[P(10777000170, 5, 'Picking', T - 5000, [line({ lineId: 22, stockCode: 'TH-2-NTR-21x30' })])]] };
      const s = srv((u) => { const st = u.searchParams.get('status'), pg = Number(u.searchParams.get('page')); return J({ totalPages: data[st].length, content: data[st][pg] || [] }); });
      const list = await s.api(cfg, { now: () => T }).list();
      // iptal satirindan baska urunu olmayan siparis listeye girmez; ayni siparisin iki paketi birlesir; en eski once
      assert.deepStrictEqual(list.map((o) => [o.no, o.lines.map((l) => l.code).join('+'), o.status]), [[10777000170, 'TH-8124218507325-SYH-50x70+TH-2-NTR-21x30', 'Yeni, Hazırlanıyor'], [10777000171, 'TH-8124218507325-SYH-50x70', 'Yeni']]);
      const q = s.reqs.map((r) => { const u = new URL(r.url); return [u.pathname.endsWith('/123456/v2/orders'), u.searchParams.get('status'), u.searchParams.get('page'), u.searchParams.get('size'), Number(u.searchParams.get('endDate')) - Number(u.searchParams.get('startDate')) <= 14 * 864e5, Number(u.searchParams.get('endDate')) === T]; });
      assert.deepStrictEqual(q, [[true, 'Created', '0', '200', true, true], [true, 'Created', '1', '200', true, true], [true, 'Picking', '0', '200', true, true]]);
      assert.ok(s.reqs.every((r) => r.init.method === 'GET'));
      // hata listeyi bos gostermez, firlatir
      await assert.rejects(srv(() => J({}, 401)).api().list(), (e) => e.code === 'yetki');
      // Trendyol tarih / siralama parametrelerini kabul etmezse (400): yalnizca durumla sorulur ve sonraki sorgular da oyle gider
      { const s3 = srv((u) => (u.searchParams.get('startDate') ? J({ errors: [{ message: 'gecersiz parametre' }] }, 400) : J({ totalPages: 1, content: u.searchParams.get('status') === 'Created' ? [pkg({ orderNumber: '10777000170' })] : [] })));
        assert.deepStrictEqual((await s3.api().list()).map((o) => o.no), [10777000170]);
        assert.deepStrictEqual(s3.reqs.map((r) => { const u = new URL(r.url); return [u.searchParams.get('status'), !!u.searchParams.get('startDate'), !!u.searchParams.get('orderByField')]; }),
          [['Created', true, true], ['Created', false, false], ['Picking', false, false]]);
        // sade sorgu da 400 donerse hata bildirilir
        await assert.rejects(srv(() => J({ errors: [{ message: 'olmadi' }] }, 400)).api().list(), (e) => e.code === 'http' && e.status === 400); }
    });

    await t('trendyol api: kargo takip numarasi 16+ rakamli sayi olarak gelse de bozulmaz', async () => {
      const raw = JSON.stringify({ content: [pkg({ cargoTrackingNumber: 'X' })] }).replace('"X"', '7330012345678901234');
      assert.ok(/"cargoTrackingNumber":7330012345678901234/.test(raw));
      const o = await srv(() => new Response(raw, { status: 200 })).api().order('10777000169');
      assert.strictEqual(o.packages[0].tracking, '7330012345678901234');
      // olu paketin takip numarasi verilmez
      const o2 = TyApi.summarize('10777000169', [pkg({ shipmentPackageId: 1, status: 'UnPacked' }), pkg({ shipmentPackageId: 2, status: 'Created', cargoTrackingNumber: 7330012345678902 })]);
      assert.deepStrictEqual(o2.packages, [{ id: '2', tracking: '7330012345678902', provider: 'Trendyol Express', status: 'Created' }]);
    });

    await t('trendyol api: hazir kargo etiketi — once hazir olan sorulur, yoksa talep gonderilir ve etiket gelene kadar sorulur', async () => {
      const Z = '^XA^FO20,20^FDdeneme^FS^XZ', TN = '7330012345678901';
      const path = `/integration/sellers/123456/common-label/${TN}`;
      // 1) etiket zaten hazir: yazma istegi gonderilmez
      let s = srv(() => J({ data: [{ label: Z, format: 'ZPL' }, { label: ' ' + Z + ' ', format: 'ZPL' }, { label: 'bozuk' }, null] }));
      assert.deepStrictEqual(await s.api().label(TN), [Z, Z]);
      assert.deepStrictEqual(s.reqs.map((r) => r.init.method + ' ' + new URL(r.url).pathname), ['GET ' + path]);
      // 2) hazir degil (400): talep (POST, govde {format:'ZPL'}) -> ikinci sorguda gelir
      let n = 0; const waits = [];
      s = srv((u, init) => { if (init.method === 'POST') return new Response('', { status: 200 }); n++; return n < 3 ? J({ errors: [{ message: 'yok' }] }, 400) : J({ data: [{ label: Z, format: 'ZPL' }] }); });
      assert.deepStrictEqual(await s.api(cfg, { sleep: async (ms) => { waits.push(ms); } }).label(TN), [Z]);
      assert.deepStrictEqual(s.reqs.map((r) => r.init.method), ['GET', 'POST', 'GET', 'GET']);
      const post = s.reqs[1];
      assert.strictEqual(new URL(post.url).origin + new URL(post.url).pathname, 'https://apigw.trendyol.com' + path);
      assert.deepStrictEqual(JSON.parse(post.init.body), { format: 'ZPL' });
      assert.strictEqual(post.init.headers['Content-Type'], 'application/json'); assert.strictEqual(post.init.headers.Authorization, 'Basic ' + B64); assert.strictEqual(post.init.redirect, 'manual');
      assert.ok(s.reqs.every((r) => r.init.headers['User-Agent'] === '123456 - SelfIntegration'));
      assert.deepStrictEqual(waits, [600, 1200]);
      // 3) Trendyol talebi kabul etmiyor (ortak etiket bu gonderide yok): anlasilir ileti, yeniden deneme yok
      s = srv((u, init) => (init.method === 'POST' ? J({ errors: [{ message: 'cargoTrackingNumber uygun degil' }] }, 400) : J({}, 400)));
      await assert.rejects(s.api(cfg, { sleep: async () => {} }).label(TN), (e) => { leak(e); return e.code === 'etiket' && /hazır etiket vermedi.*uygun degil.*Trendyol panelinden/.test(e.message); });
      assert.deepStrictEqual(s.reqs.map((r) => r.init.method), ['GET', 'POST']);
      // 4) talep alindi ama etiket gelmedi
      s = srv((u, init) => (init.method === 'POST' ? new Response('', { status: 200 }) : J({ data: [] })));
      await assert.rejects(s.api(cfg, { sleep: async () => {} }).label(TN), (e) => e.code === 'etiket' && /henüz hazırlamadı/.test(e.message));
      assert.deepStrictEqual(s.reqs.map((r) => r.init.method), ['GET', 'POST', 'GET', 'GET', 'GET', 'GET']);
      // 5) takip numarasi yok / bozuk: istek gonderilmez; kimlik hatasi oldugu gibi bildirilir
      s = srv(() => J({}));
      for (const tn of ['', null, 'abc', '12', '733001234567890x']) await assert.rejects(s.api().label(tn), (e) => e.code === 'takip', String(tn));
      assert.strictEqual(s.reqs.length, 0);
      await assert.rejects(srv(() => J({}, 401)).api().label(TN), (e) => e.code === 'yetki');
      await assert.rejects(srv((u, init) => (init.method === 'POST' ? J({}, 429) : J({}, 400))).api(cfg, { sleep: async () => {} }).label(TN), (e) => e.code === 'sinir');
    });

    await t('trendyol api: musterinin mesajlari — siparisin musterisiyle eslesen sorular alinir; baska musterinin sorusu, musteri numarasi ve kisisel bilgi disari cikmaz', async () => {
      const NOW = 1766800000000, D = 864e5;
      const q = (o) => ({ id: 1, text: 'isim: Kaan\n numara:   7 ', customerId: 4455667, userName: 'K*** Y***', creationDate: NOW - 3600e3, productName: 'Baba 2 Çocuk Forma Arkası Poster Tablo', public: false, status: 'WAITING_FOR_ANSWER', ...o });
      const QS = [q({ id: 3, text: 'kargo ne zaman gelir', creationDate: NOW - 600e3 }), q({ id: 2, customerId: 999, text: 'baska musterinin sorusu' }), q({ id: 1 }), q({ id: 1 }), q({ id: 4, text: '   ' }), null, 'bozuk'];
      let s = srv((u) => (/\/qna\//.test(u.pathname) ? J({ content: QS, totalPages: 1 }) : J({ content: [pkg({ customerId: 4455667 })] })));
      const r = await s.api(cfg, { now: () => NOW }).messages(' #10777000169 ');
      // eskiden yeniye; satir sonu korunur, bosluklar toparlanir; ayni soru iki kez alinmaz; bos metin alinmaz
      assert.deepStrictEqual(r, [{ text: 'isim: Kaan\nnumara: 7', at: NOW - 3600e3, product: 'Baba 2 Çocuk Forma Arkası Poster Tablo' }, { text: 'kargo ne zaman gelir', at: NOW - 600e3, product: 'Baba 2 Çocuk Forma Arkası Poster Tablo' }]);
      assert.ok(!/4455667|999|K\*\*\*|Gizli Sok|0555|gizli@|11111111111/.test(JSON.stringify(r)), 'musteri numarasi / kisisel bilgi disari cikti');
      // istekler: once siparis (musteri numarasi icin), sonra soru servisi; ikisi de ayni kimlikle, yalnizca okuma, son iki hafta
      assert.deepStrictEqual(s.reqs.map((x) => x.init.method + ' ' + new URL(x.url).pathname), ['GET /integration/order/sellers/123456/v2/orders', 'GET /integration/qna/sellers/123456/questions/filter']);
      const u2 = new URL(s.reqs[1].url);
      assert.strictEqual(u2.origin, 'https://apigw.trendyol.com');
      assert.deepStrictEqual([u2.searchParams.get('supplierId'), u2.searchParams.get('size'), u2.searchParams.get('page'), u2.searchParams.get('orderByDirection'), u2.searchParams.get('customerId')], ['123456', '50', '0', 'DESC', null]);
      assert.deepStrictEqual([Number(u2.searchParams.get('endDate')), Number(u2.searchParams.get('endDate')) - Number(u2.searchParams.get('startDate'))], [NOW, 14 * D - 60000]);
      assert.ok(s.reqs.every((x) => x.init.redirect === 'manual' && x.init.headers.Authorization === 'Basic ' + B64 && x.init.headers['User-Agent'] === '123456 - SelfIntegration'));
      // musteri numarasi 16+ rakamli sayi olarak gelse de eslesir (JSON sayisi olarak okunursa son rakamlari bozulurdu)
      const raw = (text) => new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
      s = srv((u) => (/\/qna\//.test(u.pathname)
        ? raw('{"totalPages":1,"content":[{"id":7,"text":"dogru musteri","customerId":9007199254740993,"creationDate":5},{"id":8,"text":"komsu numara","customerId":9007199254740992,"creationDate":6}]}')
        : raw('{"content":[{"orderNumber":"10777000169","status":"Created","customerId":9007199254740993,"lines":[]}]}')));
      assert.deepStrictEqual((await s.api().messages('10777000169')).map((m) => m.text), ['dogru musteri']);
      // sayfalar okunur (en fazla 4); en yeni 5 mesaj doner
      s = srv((u) => { if (!/\/qna\//.test(u.pathname)) return J({ content: [pkg({ customerId: 4455667 })] }); const p = Number(u.searchParams.get('page')); return J({ totalPages: 9, content: [q({ id: 100 + p * 2, text: 'm' + p * 2, creationDate: NOW - p * 2000 }), q({ id: 101 + p * 2, text: 'm' + (p * 2 + 1), creationDate: NOW - p * 2000 - 1000 })] }); });
      assert.deepStrictEqual((await s.api().messages('10777000169')).map((m) => m.text), ['m4', 'm3', 'm2', 'm1', 'm0']);
      assert.deepStrictEqual(s.reqs.slice(1).map((x) => new URL(x.url).searchParams.get('page')), ['0', '1', '2', '3']);
      // cagiranin bellegi (customers) verilirse siparis az once okunmussa yeniden sorulmaz; bellek 10 dakika gecerlidir, musteri numarasi disinda bir sey tutmaz
      { const mem = new Map(); let t0 = NOW;
        const s2 = srv((u) => (/\/qna\//.test(u.pathname) ? J({ content: QS, totalPages: 1 }) : J({ content: [pkg({ customerId: 4455667 })] })));
        const api = s2.api(cfg, { now: () => t0, customers: mem });
        await api.order('10777000169');
        assert.deepStrictEqual([...mem], [['10777000169', { cid: '4455667', at: NOW }]]);
        assert.strictEqual((await api.messages('10777000169')).length, 2);
        assert.deepStrictEqual(s2.reqs.map((x) => new URL(x.url).pathname.split('/')[2]), ['order', 'qna']);
        t0 = NOW + 11 * 60000;
        assert.strictEqual((await api.messages('10777000169')).length, 2);
        assert.deepStrictEqual(s2.reqs.map((x) => new URL(x.url).pathname.split('/')[2]), ['order', 'qna', 'order', 'qna']); }
      // siparis yoksa / musteri numarasi yoksa soru servisi hic sorulmaz
      s = srv(() => J({ content: [] }));
      assert.deepStrictEqual(await s.api().messages('10777000169'), []); assert.strictEqual(s.reqs.length, 1);
      s = srv(() => J({ content: [pkg({ customerId: undefined })] }));
      assert.deepStrictEqual(await s.api().messages('10777000169'), []); assert.strictEqual(s.reqs.length, 1);
      // soru servisi hata verirse hata bildirilir (cagiran sessizce gecer); API bilgisi iletide gecmez; bozuk numara istek gondermez
      s = srv((u) => (/\/qna\//.test(u.pathname) ? J({ message: 'bakim ' + KEY }, 503) : J({ content: [pkg({ customerId: 4455667 })] })));
      await assert.rejects(s.api().messages('10777000169'), (e) => { leak(e); return e.code === 'http' && e.status === 503; });
      s = srv(() => J({}));
      await assert.rejects(s.api().messages('123'), (e) => e.code === 'no'); assert.strictEqual(s.reqs.length, 0);
    });
  }

  console.log('Teeinblue baglantisi');
  // Sahte MCP sunucusu (fetch yerine gecer): kimlik, oturum, JSON ve olay akisi yanitlari
  const mcp = (opt = {}) => {
    const s = { reqs: [], inits: 0, session: opt.session === undefined ? 'oturum-1' : opt.session, n: 0, tools: opt.tools || {}, sse: opt.sse || 'sira' };
    s.fetch = async (url, o) => {
      const h = new Headers(o.headers), b = JSON.parse(o.body);
      s.reqs.push({ url, method: b.method, tool: b.params && b.params.name, args: b.params && b.params.arguments, auth: h.get('authorization'), ua: h.get('user-agent'), sid: h.get('mcp-session-id'), proto: h.get('mcp-protocol-version'), accept: h.get('accept') });
      if (opt.down) throw new TypeError('fetch failed');
      if (h.get('authorization') !== 'Bearer gizli-token-123') return new Response('{"message":"Unauthenticated."}', { status: 401 });
      const reply = (result, extra, error) => {
        const msg = JSON.stringify(error ? { jsonrpc: '2.0', id: b.id, error } : { jsonrpc: '2.0', id: b.id, result });
        const sse = s.sse === 'hep' || (s.sse === 'sira' && ++s.n % 2 === 0);
        // akista once baska iletiler (bildirim, baska istegin yaniti) gelebilir; yanit parcali da gelebilir
        if (sse) return new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); const all = `: ping\n\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":999999,"result":{}}\n\nevent: message\nid: 7\ndata: ${msg}\n\n`; const k = Math.floor(all.length / 2); c.enqueue(e.encode(all.slice(0, k))); c.enqueue(e.encode(all.slice(k))); c.close(); } }), { status: 200, headers: { 'Content-Type': 'text/event-stream', ...extra } });
        return new Response(msg, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra } });
      };
      if (b.method === 'initialize') { s.inits++; return reply({ protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'x', version: '1' } }, s.session ? { 'Mcp-Session-Id': s.session } : {}); }
      if (b.method === 'notifications/initialized') return new Response(null, { status: 202 });
      if (s.session && h.get('mcp-session-id') !== s.session) return new Response('{"error":"session"}', { status: opt.expiredStatus || 404 });
      const tool = s.tools[b.params.name];
      if (!tool) return reply(null, {}, { code: -32602, message: 'Unknown tool' });
      const out = tool(b.params.arguments);
      if (out && out.__error) return reply({ content: [{ type: 'text', text: out.__error }], isError: true });
      if (out && out.__structured) return reply({ content: [{ type: 'text', text: 'ozet' }], structuredContent: out.__structured });
      return reply({ content: [{ type: 'text', text: JSON.stringify(out) }] });
    };
    s.client = (token = 'gizli-token-123') => Tib.createClient({ token }, { fetchImpl: s.fetch, version: '9.9.9', timeoutMs: 2000 });
    return s;
  };
  await t('teeinblue: el sikisma, oturum, JSON ve olay akisi yanitlari; token yalnizca Authorization basliginda', async () => {
    for (const sse of ['yok', 'hep', 'sira']) {
      const s = mcp({ sse, tools: { 'list-campaigns-tool': (a) => ({ data: [{ id: 1, name: 'A' }], total: 1, per_page: a.per_page, current_page: 1, last_page: 1 }), yapili: () => ({ __structured: { tamam: true } }) } });
      const c = s.client();
      assert.deepStrictEqual(await Tib.campaigns(c), [{ id: 1, name: 'A', pid: '' }], sse);
      assert.deepStrictEqual(await c.call('yapili', {}), { tamam: true });
      assert.deepStrictEqual(s.reqs.map((r) => r.method), ['initialize', 'notifications/initialized', 'tools/call', 'tools/call'], sse);   // el sikisma bir kez
      assert.strictEqual(s.reqs[0].url, 'https://mcp.teeinblue.com/mcp');
      assert.ok(s.reqs.every((r) => r.auth === 'Bearer gizli-token-123' && /application\/json/.test(r.accept) && /text\/event-stream/.test(r.accept)));
      assert.ok(s.reqs.every((r) => r.ua === 'tuhalf-print/9.9.9'), JSON.stringify(s.reqs[0]));
      assert.deepStrictEqual(s.reqs.map((r) => r.sid), [null, 'oturum-1', 'oturum-1', 'oturum-1']);
      assert.deepStrictEqual(s.reqs.map((r) => r.proto), [null, '2025-03-26', '2025-03-26', '2025-03-26']);   // sunucunun bildirdigi surum
      assert.deepStrictEqual(s.reqs[2].args, { per_page: 100, page: 1, fields: [], sort: 'name', sort_type: 'asc' });
    }
    // ayni anda gelen iki istek tek el sikisma yapar
    const s = mcp({ tools: { a: () => ({ ok: 1 }) } }), c = s.client();
    await Promise.all([c.call('a'), c.call('a'), c.call('a')]);
    assert.strictEqual(s.inits, 1);
    // oturum numarasi vermeyen sunucu
    const s2 = mcp({ session: null, tools: { a: () => ({ ok: 1 }) } });
    assert.deepStrictEqual(await s2.client().call('a'), { ok: 1 });
    assert.strictEqual(s2.reqs[2].sid, null);
  });
  await t('teeinblue: hatalar anlasilir iletilere cevrilir ve token hicbirinde gecmez; kapanan oturum bir kez yeniden acilir', async () => {
    const leak = (e) => assert.ok(!/gizli-token|yanlis-token/.test(String(e.message) + String(e.stack) + JSON.stringify(e)), 'token hata iletisinde');
    // token yok / yanlis
    await assert.rejects(Tib.createClient({ token: '  ' }, { fetchImpl: async () => { throw new Error('cagrilmamali'); } }).call('a'), (e) => e.code === 'token-yok' && /Tercihler/.test(e.message));
    const s = mcp({ tools: { a: () => ({ ok: 1 }) } });
    await assert.rejects(s.client('yanlis-token').call('a'), (e) => { leak(e); return e.code === 'yetki' && /mcp:access/.test(e.message); });
    // baglanti adresi: token yalnizca Teeinblue'nun kendi adresine gider (yanlis adreste istek hic gonderilmez)
    assert.strictEqual(Tib.endpoint(''), 'https://mcp.teeinblue.com/mcp'); assert.strictEqual(Tib.endpoint(' https://mcp.teeinblue.com/mcp '), 'https://mcp.teeinblue.com/mcp');
    assert.strictEqual(Tib.endpoint('https://eu.mcp.teeinblue.com/mcp'), 'https://eu.mcp.teeinblue.com/mcp');
    for (const u of ['http://mcp.teeinblue.com/mcp', 'https://mcp.teeinblue.com.ornek.io/mcp', 'https://sahteteeinblue.com/mcp', 'https://a:b@mcp.teeinblue.com/mcp', 'mcp.teeinblue.com/mcp', 'file:///etc/passwd']) {
      let sent = 0;
      await assert.rejects(Tib.createClient({ token: 'gizli-token-123', url: u }, { fetchImpl: async () => { sent++; return new Response('{}'); } }).call('a'), (e) => { leak(e); return e.code === 'adres'; }, u);
      assert.strictEqual(sent, 0, u);
    }
    { const s9 = mcp({ tools: { a: () => ({ ok: 1 }) } }); await Tib.createClient({ token: 'gizli-token-123', url: 'https://eu.mcp.teeinblue.com/mcp' }, { fetchImpl: s9.fetch }).call('a'); assert.ok(s9.reqs.every((r) => r.url === 'https://eu.mcp.teeinblue.com/mcp')); }
    // yonlendirme kendiliginden izlenmez: teeinblue.com disina (ya da http'ye) hic istek gitmez; 307 / 308 teeinblue.com
    // icindeyse izlenir; 301'de istek yinelenmez, yeni adres soylenir
    { const s8 = mcp({ tools: { a: () => ({ ok: 1 }) } }), urls = [];
      const redir = (status, loc) => async (u, o) => {
        urls.push(String(u)); assert.strictEqual(o.redirect, 'manual');
        return String(u) === 'https://mcp.teeinblue.com/mcp' ? new Response(null, { status, headers: { Location: loc } }) : s8.fetch(u, o);
      };
      const cl = (status, loc) => Tib.createClient({ token: 'gizli-token-123' }, { fetchImpl: redir(status, loc) });
      for (const loc of ['https://kotu.ornek.io/mcp', 'http://mcp.teeinblue.com/mcp', 'https://mcp.teeinblue.com.ornek.io/mcp']) {
        urls.length = 0;
        await assert.rejects(cl(307, loc).call('a'), (e) => { leak(e); return e.code === 'adres' && /başka bir adrese/.test(e.message); }, loc);
        assert.deepStrictEqual(urls, ['https://mcp.teeinblue.com/mcp'], loc);   // ikinci istek hic gonderilmedi
      }
      urls.length = 0;
      await assert.rejects(cl(301, 'https://eu.mcp.teeinblue.com/mcp').call('a'), (e) => { leak(e); return e.code === 'adres' && e.message.includes('https://eu.mcp.teeinblue.com/mcp'); });
      assert.deepStrictEqual(urls, ['https://mcp.teeinblue.com/mcp']);
      urls.length = 0;
      assert.deepStrictEqual(await cl(308, '/v2/mcp').call('a'), { ok: 1 });
      assert.ok(urls.includes('https://mcp.teeinblue.com/v2/mcp') && urls.every((u) => /^https:\/\/mcp\.teeinblue\.com\//.test(u)), urls.join(' '));
      // kendine donen yonlendirme sonsuza kadar izlenmez
      urls.length = 0;
      await assert.rejects(Tib.createClient({ token: 'gizli-token-123' }, { fetchImpl: async (u) => { urls.push(String(u)); return new Response(null, { status: 307, headers: { Location: 'https://mcp.teeinblue.com/mcp' } }); } }).call('a'), (e) => e.code === 'adres');
      assert.strictEqual(urls.length, 3); }
    // Teeinblue'nun onundeki guvenlik duvari (Cloudflare) istegi keserse: istek Teeinblue'ya ulasmamistir, "token gecersiz"
    // denmez (1.23.1'de boyle gorunup yaniltti); duvarin kestigi, hangi adres ve Ray ID yazilir
    { const page = '<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title><style>body{margin:0;padding:0}</style><script>if (!navigator.cookieEnabled) { window.addEventListener(\'DOMContentLoaded\', function () {}) }</script></head><body><h1>Sorry, you have been blocked</h1><p>Cloudflare Ray ID: <strong>9d2f0c1a2b3c4d5e</strong></p></body></html>';
      const wall = (status, body, headers) => Tib.createClient({ token: 'gizli-token-123' }, { fetchImpl: async () => new Response(body, { status, headers }) }).call('a');
      await assert.rejects(wall(403, page, { 'Content-Type': 'text/html; charset=UTF-8', 'cf-ray': '9d2f0c1a2b3c4d5e-IST', server: 'cloudflare' }),
        (e) => { leak(e); return e.code === 'engel' && /güvenlik duvarı \(Cloudflare\)/.test(e.message) && /Ray ID: 9d2f0c1a2b3c4d5e-IST/.test(e.message) && /mcp\.teeinblue\.com/.test(e.message) && !/token’ı geçersiz/.test(e.message); });
      // Ray ID basliginda yoksa sayfadan okunur; dogrulama sayfasi ("Just a moment...") ve cf-mitigated basligi da duvardir
      await assert.rejects(wall(403, page, { 'Content-Type': 'text/html', server: 'cloudflare' }), (e) => e.code === 'engel' && /Ray ID: 9d2f0c1a2b3c4d5e\)/.test(e.message));
      await assert.rejects(wall(403, '<html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>', { 'Content-Type': 'text/html', 'cf-mitigated': 'challenge', 'cf-ray': 'abc123def4567890-IST' }), (e) => e.code === 'engel');
      await assert.rejects(wall(503, '', { 'cf-mitigated': 'challenge' }), (e) => e.code === 'engel');
      // Teeinblue'nun kendi yanitlari duvar sayilmaz: 403 JSON ve Cloudflare izi tasimayan HTML "yetki" olarak kalir
      await assert.rejects(wall(403, '{"message":"This action is unauthorized."}', { 'Content-Type': 'application/json', 'cf-ray': 'abc-IST', server: 'cloudflare' }), (e) => e.code === 'yetki' && /unauthorized/.test(e.message));
      await assert.rejects(wall(401, '{"message":"Unauthenticated."}', { 'Content-Type': 'application/json', 'cf-ray': 'abc-IST', server: 'cloudflare' }), (e) => e.code === 'yetki');
      await assert.rejects(wall(403, '<html><body>Forbidden</body></html>', { 'Content-Type': 'text/html' }), (e) => e.code === 'yetki');
      // Teeinblue'nun kendi HTML hata sayfasi da Cloudflare'dan gecer (cf-ray tasir) ama duvar sayfasi degildir
      await assert.rejects(wall(403, '<html><head><title>403 Forbidden</title></head><body>THIS ACTION IS UNAUTHORIZED.</body></html>', { 'Content-Type': 'text/html', 'cf-ray': 'abc-IST', server: 'cloudflare' }), (e) => e.code === 'yetki' && /UNAUTHORIZED/.test(e.message));
      await assert.rejects(wall(403, '<html><title>Attention Required! | Baska</title></html>', { 'Content-Type': 'text/html' }), (e) => e.code === 'yetki'); }
    // Kimlik basligi: varsayilan "tuhalf-print/<surum>"; userAgent: null ise baslik hic yazilmaz (Electron ag altyapisi kendi kimligini yollar)
    { const seenUa = [];
      const cl = (o) => Tib.createClient({ token: 'gizli-token-123' }, { version: '9.9.9', fetchImpl: async (u, i) => { seenUa.push(new Headers(i.headers).get('user-agent')); return new Response('{"message":"Unauthenticated."}', { status: 401, headers: { 'Content-Type': 'application/json' } }); }, ...o });
      await assert.rejects(cl({}).call('a')); await assert.rejects(cl({ userAgent: null }).call('a')); await assert.rejects(cl({ userAgent: 'x/1' }).call('a'));
      assert.deepStrictEqual(seenUa, ['tuhalf-print/9.9.9', null, 'x/1']); }
    // Electron'un ag altyapisi elle yonlendirmede yanit vermez, istegi iptal eder: yonlendirme izlenmemis sayilir
    await assert.rejects(Tib.createClient({ token: 'gizli-token-123' }, { fetchImpl: async () => { throw new Error('Redirect was cancelled'); } }).call('a'), (e) => { leak(e); return e.code === 'adres' && /başka bir adrese yönlendirdi/.test(e.message); });
    // Kutuya Teeinblue panelinin adresi yazilmissa istek gonderilmez
    { let sent = 0;
      await assert.rejects(Tib.createClient({ token: 'gizli-token-123', url: 'https://portal.teeinblue.com/mcp' }, { fetchImpl: async () => { sent++; return new Response('{}'); } }).call('a'), (e) => { leak(e); return e.code === 'adres' && /panelinin adresi/.test(e.message); });
      assert.strictEqual(sent, 0);
      assert.throws(() => Tib.endpoint('https://PORTAL.teeinblue.com/'), (e) => e.code === 'adres');
      assert.strictEqual(Tib.endpoint('https://mcp.teeinblue.com/mcp'), 'https://mcp.teeinblue.com/mcp'); assert.strictEqual(Tib.endpoint('https://eu.mcp.teeinblue.com/mcp'), 'https://eu.mcp.teeinblue.com/mcp'); }
    // ag yok / zaman asimi
    await assert.rejects(mcp({ down: true }).client().call('a'), (e) => { leak(e); return e.code === 'ag' && /ulaşılamadı/.test(e.message); });
    await assert.rejects(Tib.createClient({ token: 'gizli-token-123' }, { timeoutMs: 30, fetchImpl: (u, o) => new Promise((ok, no) => o.signal.addEventListener('abort', () => no(o.signal.reason))) }).call('a'), (e) => { leak(e); return e.code === 'ag' && /zamanında/.test(e.message); });
    // arac hatasi (or. gunluk sinir) ve bilinmeyen arac
    const s3 = mcp({ tools: { 'generate-test-design-tool': () => ({ __error: 'Daily test design limit reached (50/50).' }) } });
    await assert.rejects(Tib.startDesign(s3.client(), { campaignId: 1 }), (e) => { leak(e); return e.code === 'arac' && /limit reached/.test(e.message) && /03:00/.test(Tib.hint(e)); });
    await assert.rejects(s3.client().call('yok'), (e) => e.code === 'rpc' && /Unknown tool/.test(e.message));
    assert.strictEqual(Tib.hint(new Error('Campaign not found')), 'Campaign not found');
    // oturum kapandi (404 ya da 400): yeniden el sikisilir, istek bir kez daha gonderilir
    for (const st of [404, 400]) {
      const s4 = mcp({ expiredStatus: st, tools: { a: () => ({ ok: 1 }) } }), c = s4.client();
      await c.call('a'); s4.session = 'oturum-2';
      assert.deepStrictEqual(await c.call('a'), { ok: 1 });
      assert.strictEqual(s4.inits, 2); assert.strictEqual(s4.reqs[s4.reqs.length - 1].sid, 'oturum-2');
    }
    // oturum her seferinde reddediliyorsa sonsuza kadar denenmez
    const s5 = mcp({ tools: { a: () => ({ ok: 1 }) } }), c5 = s5.client();
    await c5.call('a');
    const f0 = s5.fetch; let n = 0;
    s5.fetch = null;
    const c6 = Tib.createClient({ token: 'gizli-token-123' }, { fetchImpl: async (u, o) => { const b = JSON.parse(o.body); if (b.method === 'tools/call') { n++; return new Response('{}', { status: 404 }); } return f0(u, o); } });
    await assert.rejects(c6.call('a'), (e) => e.code === 'http' && /HTTP 404/.test(e.message)); assert.strictEqual(n, 2);
    // bozuk yanit / yarida kesilen akis / HTTP 500
    const bad = (res) => Tib.createClient({ token: 'gizli-token-123' }, { fetchImpl: async (u, o) => (JSON.parse(o.body).method === 'tools/call' ? res() : f0(u, o)) }).call('a');
    await assert.rejects(bad(() => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } })), (e) => e.code === 'yanit');
    await assert.rejects(bad(() => new Response('event: message\ndata: {"jsonrpc":"2.0","id":1,"resu', { status: 200, headers: { 'Content-Type': 'text/event-stream' } })), (e) => e.code === 'yanit' && /yarıda/.test(e.message));
    await assert.rejects(bad(() => new Response('x', { status: 500 })), (e) => e.code === 'http' && /500/.test(e.message));
    // tanilama: sunucunun kisa iletisi hata metnine eklenir; yanitta token gecse bile gizlenir
    await assert.rejects(bad(() => new Response('<html><body><h1>Bad Gateway</h1> gizli-token-123</body></html>', { status: 502 })), (e) => { leak(e); return e.code === 'http' && /HTTP 502: Bad Gateway •••/.test(e.message); });
    await assert.rejects(bad(() => new Response('{"message":"Token lacks the mcp:access ability."}', { status: 403 })), (e) => e.code === 'yetki' && /Teeinblue: Token lacks the mcp:access ability/.test(e.message));
    await assert.rejects(bad(() => new Response('<html><title>Just a moment...</title></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=UTF-8' } })), (e) => e.code === 'yanit' && /text\/html: Just a moment/.test(e.message));
    await assert.rejects(bad(() => new Response('x', { status: 429 })), (e) => e.code === 'sinir');
  });
  await t('teeinblue: urun, form ve baski isi yanitlari sade nesnelere cevrilir', async () => {
    const V = (id, color, size, hex) => ({ campaign_product_id: 1, variant_id: id, campaign_mockup_id: 1, color, size, color_hex: hex });
    const TX = (id, label, extra = {}) => ({ layer_id: id, key: id, type: 'text', label, name: label + ' katmanı', required: true, hidden: false, visible_now: true, ...extra });
    const calls = [];
    const s = mcp({ tools: {
      'list-campaigns-tool': (a) => ({ data: a.page === 1 ? [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] : [{ id: 3, name: 'C' }], total: 3, per_page: 100, current_page: a.page, last_page: 2 }),
      'get-campaign-tool': (a) => { calls.push(a); return { id: a.campaign_id, name: 'Ürün', status: { value: 0, label: 'Active' }, campaign_products: [{ id: 1, campaign_variants: [V(11, 'Siyah', '50x70 cm', '#000000'), V(12, 'Naturel', '30x42 cm', '#c78a54'), V(13, 'Çerçevesiz', '21x30', '')] }],
        campaign_artworks: [{ id: 1, artwork_id: 77, printarea_id: 1 }, { id: 2, artwork_id: 77, printarea_id: 2 }] }; },
      'get-form-preview-tool': (a) => { calls.push(a); return { artwork_id: 77, template_selector: { shown: true, label: 'Aile seçimi', options: [] }, templates: [
        { template_id: 't1', template_name: 'Baba + 1', template_visible: true, fields: [TX('l1', 'Baba ismi'), TX('l2', 'Atkı', { required: false, default_value: 'MİRAS' }),
          TX('l3', 'Koordinat', { hidden: true, visible_now: false }),
          { layer_id: 'l4', key: 'l4', type: 'clipart-category', label: 'Saç', required: true, hidden: false, visible_now: true, default_value: 'u/a.webp', options: { source: 'category', category_id: 9, count: 2, items: [{ id: 1, name: 'Kumral', value: 'u/a.webp' }, { id: 2, name: 'Sarışın', value: 'u/b.webp' }] } },
          { layer_id: 'l5', key: 'l5', type: 'clipart-category', label: 'Takım', required: false, hidden: false, visible_now: true, options: { source: 'category', category_id: 5, count: 3, items: [{ id: 1, name: 'A', value: 'u/1.webp' }] } },
          { layer_id: 'l6', key: 'l6', type: 'color', label: 'Renk', required: false, hidden: false, visible_now: true, options: { source: 'category', category_id: 6, count: 1, items: [{ id: 1, name: 'Lacivert', value: '#14213d' }] } },
          { layer_id: 'l7', key: 'l7', type: 'toggle', label: 'QR', required: false, hidden: false, visible_now: true, default_value: true },
          TX('l8', 'Takım adı', { required: false, visible_now: a.customization_data ? a.customization_data.l5 === 'u/1.webp' : true, condition: { action: 'hide', dependencies: [{ element: 'l5', value: ['u/2.webp'] }] } })] },
        { template_id: 't2', template_name: 'Harita', template_visible: true, fields: [{ layer_id: 'm1', key: 'm1', type: 'maps', label: 'Konum', required: false, hidden: false, visible_now: true }, { layer_id: 'm2', key: 'm2', type: 'photo', label: 'Fotoğraf', required: true, hidden: false, visible_now: true }, { layer_id: 'm3', key: 'm3', type: 'qr-code', label: 'QR', hidden: true }] },
        { template_id: 't3', template_name: 'Gizli', template_visible: false, fields: [] }] }; },
      'list-cliparts-tool': (a) => { calls.push(a); return a.category_id === 5 ? { data: [{ id: 3, name: 'C', url: 'u/3.webp', color: null, position: 2 }, { id: 1, name: 'A', url: 'u/1.webp', color: null, position: 0 }, { id: 2, name: 'B', url: 'u/2.webp', color: null, position: 1 }], total: 3, per_page: 100, current_page: 1 } : { data: [], total: 0 }; },
      'generate-test-design-tool': (a) => { calls.push(a); return { test_design_id: 'td-1', status: 'processing', designs: [{ status: 'processing' }] }; },
      'get-test-design-tool': (a) => ({ processing: { status: 'processing', designs: [{ status: 'processing', width: 10, height: 20 }] },
        done: { status: 'done', designs: [{ status: 'done', url: 'https://cdn.teeinblue.com/designs/td/td-1.png', thumbnail_url: 'x', width: 5906, height: 8268, error_message: null }] },
        failed: { status: 'failed', designs: [{ status: 'failed', url: null, error_message: 'Font missing' }] }, empty: { status: 'done', designs: [] }, odd: { status: 'queued' } }[a.test_design_id]),
    } });
    const c = s.client();
    assert.deepStrictEqual(await Tib.campaigns(c), [{ id: 1, name: 'A', pid: '' }, { id: 2, name: 'B', pid: '' }, { id: 3, name: 'C', pid: '' }]);
    // bagli magaza ve urunlerin magazadaki (Shopify) urun numarasi: Trendyol stok kodu bu numarayi tasir
    { const seen = [];
      const inst = (list) => mcp({ tools: { 'list-instances-tool': (a) => { seen.push(a); return { data: list, total: list.length }; },
        'list-campaigns-tool': (a) => { seen.push(a); return { store_summary: { total: 3 }, data: [{ id: 1, name: 'A', instance: { status: { value: 5 }, need_sync: false, platform_linked_id: '8124218507325' } }, { id: 2, name: 'B', instance: null }, { id: 3, name: 'C' }], total: 3, per_page: 100, current_page: 1, last_page: 1 }; } } }).client();
      const shop = (id, dom, o) => ({ id, name: 'M' + id, platform_domain: dom, deleted_at: null, platform: { id: 1, name: 'shopify' }, ...o });
      const one = inst([shop(4242, 'ornek-magaza.myshopify.com')]);
      assert.strictEqual(await Tib.storeInstance(one, 'https://ORNEK-MAGAZA.myshopify.com/'), 4242);
      assert.strictEqual(await Tib.storeInstance(one, ''), 4242);   // tek magaza: adres yazilmamis olsa da o
      assert.strictEqual(await Tib.storeInstance(one, 'baska.myshopify.com'), 4242);
      const two = inst([shop(1, 'a.myshopify.com'), shop(2, 'b.myshopify.com'), shop(3, 'c.myshopify.com', { deleted_at: '2026-01-01' })]);
      assert.strictEqual(await Tib.storeInstance(two, 'b.myshopify.com'), 2);
      assert.strictEqual(await Tib.storeInstance(two, 'c.myshopify.com'), 0);   // kaldirilmis magaza secilmez
      assert.strictEqual(await Tib.storeInstance(two, 'x.myshopify.com'), 0);   // hangisi oldugu belli degil: tahmin edilmez
      assert.strictEqual(await Tib.storeInstance(inst([]), 'a.myshopify.com'), 0);
      seen.length = 0;
      assert.deepStrictEqual(await Tib.campaigns(one, 4242), [{ id: 1, name: 'A', pid: '8124218507325' }, { id: 2, name: 'B', pid: '' }, { id: 3, name: 'C', pid: '' }]);
      assert.deepStrictEqual(seen, [{ per_page: 100, page: 1, fields: [], sort: 'name', sort_type: 'asc', instance_id: 4242 }]);
      seen.length = 0; await Tib.campaigns(one, 0);
      assert.ok(!('instance_id' in seen[0])); }
    const camp = await Tib.campaign(c, '5', ['Siyah', 'Naturel']);
    assert.deepStrictEqual(calls.shift(), { campaign_id: 5, include: ['products', 'variants', 'artworks'] });
    assert.deepStrictEqual(camp, { id: 5, name: 'Ürün', archived: false, artworks: [77], variants: [
      { id: 11, colorLabel: 'Siyah', sizeLabel: '50x70 cm', size: '50x70', color: 'Siyah', hex: '#000000' }, { id: 12, colorLabel: 'Naturel', sizeLabel: '30x42 cm', size: '30x42', color: 'Naturel', hex: '#c78a54' },
      { id: 13, colorLabel: 'Çerçevesiz', sizeLabel: '21x30', size: '21x30', color: 'Cercevesiz', hex: '' }] });
    const form = await Tib.form(c, 77);
    assert.deepStrictEqual(form.selector, { label: 'Aile seçimi', shown: true });
    assert.deepStrictEqual(form.templates.map((x) => [x.id, x.name, x.blocked]), [['t1', 'Baba + 1', []], ['t2', 'Harita', ['Konum (harita konumu)', 'Fotoğraf (fotoğraf)']]]);   // gizli sablon gelmez
    const f = Object.fromEntries(form.templates[0].fields.map((x) => [x.id, x]));
    assert.deepStrictEqual(Object.keys(f), ['l1', 'l2', 'l4', 'l5', 'l6', 'l7', 'l8']);   // musterinin gormedigi alan (l3) yok
    assert.deepStrictEqual([f.l1.type, f.l1.required, f.l1.def, f.l2.def, f.l2.required], ['text', true, '', 'MİRAS', false]);
    assert.deepStrictEqual([f.l4.type, f.l4.def, f.l4.options, f.l4.partial], ['select', 'u/a.webp', [{ name: 'Kumral', value: 'u/a.webp' }, { name: 'Sarışın', value: 'u/b.webp' }], false]);
    assert.deepStrictEqual([f.l5.options.map((o) => o.name), f.l5.partial], [['A', 'B', 'C'], false]);   // ornek liste kategoriden tamamlandi, sirasina gore
    assert.deepStrictEqual([f.l6.type, f.l6.options], ['select', [{ name: 'Lacivert', value: '#14213d' }]]);
    assert.deepStrictEqual([f.l7.type, f.l7.def, f.l8.cond], ['toggle', true, true]);
    assert.deepStrictEqual(form.templates[0].drivers, ['l5']);
    assert.deepStrictEqual(calls.splice(0), [{ artwork_id: 77 }, { category_id: 5, per_page: 100, page: 1 }]);
    assert.deepStrictEqual(await Tib.visibility(c, 77, 't1', { l5: 'u/2.webp' }), { l1: true, l2: true, l4: true, l5: true, l6: true, l7: true, l8: false });
    assert.deepStrictEqual(calls.shift(), { artwork_id: 77, template_id: 't1', customization_data: { l5: 'u/2.webp' } });
    assert.deepStrictEqual(await Tib.startDesign(c, { campaignId: 5, variantId: 11, artworkId: 77, templateId: 't1', values: { l1: 'Ahmet' } }), { id: 'td-1' });
    assert.deepStrictEqual(calls.shift(), { campaign_id: 5, customization_data: { l1: 'Ahmet' }, variant_id: 11, templates: { 77: 't1' } });
    assert.deepStrictEqual(await Tib.design(c, 'processing'), { status: 'bekliyor', designs: [{ url: '', w: 10, h: 20, error: '' }], error: '' });
    assert.deepStrictEqual(await Tib.design(c, 'done'), { status: 'hazir', designs: [{ url: 'https://cdn.teeinblue.com/designs/td/td-1.png', w: 5906, h: 8268, error: '' }], error: '' });
    assert.deepStrictEqual((({ status, error }) => [status, error])(await Tib.design(c, 'failed')), ['hata', 'Font missing']);
    assert.strictEqual((await Tib.design(c, 'empty')).status, 'hata');     // "bitti" ama dosya yok
    assert.strictEqual((await Tib.design(c, 'odd')).status, 'bekliyor');   // bilinmeyen durum: beklenir
  });
  await t('teeinblue: eski tip tasarimda (form onizlemesi bos) alanlar tasarimin kendisinden okunur', async () => {
    const calls = [];
    const UYARI = ['template.positions lists "layer-2", which is not a layer of this template.'];
    const bosOnizleme = (id, tpls) => ({ artwork_id: id, template_selector: { shown: tpls.length > 1, label: 'Renk', options: [] }, templates: tpls.map((t) => ({ template_id: t, template_name: 'Ad ' + t, template_visible: true, field_count: 0, shown_now_count: 0, fields: [], warnings: UYARI, populate_warnings: [] })) });
    const yazi = (id, x) => ({ id, type: 'text', name: id, text: 'örnek', visible: true, editable: true, required: true, form_type: 'text', ...x });
    const resim = (id, x) => ({ id, type: 'clipart', name: id, visible: true, ...x });
    // Eski tip katmanlar: musterinin yazdigi yazi editable === true; sira positions'tan gelir
    const ESKI = { id: 900, schema_version: 1, templates: [
      { id: 't1', name: 'Forma', positions: ['layer-2', 'layer-1', 'layer-3', 'layer-4', 'layer-5', 'layer-6', 'layer-9'], layers: [
        resim('layer-1', { name: 'Arka plan' }),
        yazi('layer-2', { name: '10', text: '10', form_label: 'Lütfen sırt numarası yazın', form_input_type: 'number', form_placeholder: 'Numara' }),
        resim('layer-3', { name: 'İmza, kupa ve stadyum ekle', form_type: 'static', form_visibility: true }),                  // sabit resim (goster / gizle secenegi): sorulmaz
        yazi('layer-4', { name: 'isminiz', text: 'isminiz', required: false, form_label: ' İsim yazın ', max_length: 50 }),     // zorunlu degil: yine de zorunlu (bos kalirsa ornek yazi basilir)
        yazi('layer-5', { name: 'Slogan', text: 'SABİT YAZI', editable: null }),                                               // duzenlenemeyen yazi: alan degil
        yazi('layer-6', { name: 'Gizli', visible: false, form_label: 'Gizli alan' }),                                           // gorunmeyen katman: alan degil
        yazi('layer-7', { name: 'Etiketsiz', form_type: null, required: null }),                                               // positions'ta yok: sona eklenir, etiketi katman adi
        yazi('layer-8', { name: 'İsim', text: 'ÖRNEK İSİM', form_type: 'static', form_label: 'İsim yazın (sabit)' }),         // "static" ama duzenlenebilir yazi: gonderilen deger basilir, alan olur
        yazi('layer-9', { name: 'İsimler', form_type: 'linked', linked: 'layer-4', form_label: 'Bağlı yazı' }),
        resim('layer-10', { form_type: 'static', editable: null }), { id: 'layer-11', type: 'group', visible: true }, { id: 'layer-12', type: 'qr_code', visible: true, required: true },
        null, { type: 'text', editable: true }] },
      // formda kendi araci olan katmanlar bu ekrandan doldurulamaz: fotograf, resim secimi, harita, uzun yazi, sarki, kosullu yazi, bilinmeyen tur
      { id: 't2', name: 'Fotoğraflı', positions: [], layers: [yazi('layer-20', { form_label: 'Yazı' }), resim('layer-21', { form_type: 'photo', form_label: 'Fotoğrafınızı Yükleyin', required: true }),
        resim('layer-22', { form_type: 'clipart', form_label: 'Logo seçiniz', required: false, form_visibility: true }), resim('layer-23', { form_type: 'maps', form_label: 'Konum seçin' }),
        { id: 'layer-24', type: 'paragraph', visible: true, editable: true, form_label: 'Özel Yazı Yaz' }, { id: 'layer-25', type: 'qr_song', visible: true, editable: true, form_label: 'Şarkı ara' },
        yazi('layer-26', { form_label: 'Kendin yaz', dependency: { match_type: 'any', dependencies: [], show_by_default: false } }), yazi('layer-27', { form_type: 'dropdown', form_label: 'Seçenekli yazı' }),
        resim('layer-28', { form_type: 'upload' }), resim('layer-29', { form_type: 'photo', visible: false, form_label: 'Gizli fotoğraf' }), { id: 'layer-30', type: 'yeni_tur', visible: true, editable: true }] },
      { id: 't4', name: 'Alansız', layers: [resim('layer-40'), yazi('layer-41', { editable: false })] }] };
    const YENI = { id: 903, schema_version: 2, templates: [{ id: 't1', name: 'A', layers: [yazi('layer-50', { form_label: 'Eski anahtarlar kalmış' })] }] };   // yeni tipte alansiz sablon gercekten alansizdir
    const s = mcp({ tools: {
      'get-form-preview-tool': (a) => { calls.push(['form', a.artwork_id]); return a.artwork_id === 900 ? bosOnizleme(900, ['t1', 't2', 't3', 't4']) : a.artwork_id === 901 ? bosOnizleme(901, ['t1']) : a.artwork_id === 903 ? bosOnizleme(903, ['t1'])
        : { artwork_id: 902, template_selector: { shown: false }, templates: [{ template_id: 't1', template_name: 'A', template_visible: true, fields: [{ layer_id: 'l1', key: 'l1', type: 'text', label: 'İsim', required: true, hidden: false, visible_now: true }] }] }; },
      'get-artwork-tool': (a) => { calls.push(['tasarim', a.artwork_id]); if (a.artwork_id === 901) throw new Error('okunamadi'); return a.artwork_id === 903 ? YENI : ESKI; },
    } });
    const c = s.client();
    const f = await Tib.form(c, 900);
    assert.deepStrictEqual(calls.splice(0), [['form', 900], ['tasarim', 900]]);
    assert.deepStrictEqual(f.templates.map((t) => [t.id, t.fields.map((x) => x.id), t.blocked]), [
      ['t1', ['layer-2', 'layer-4', 'layer-9', 'layer-7', 'layer-8'], []],
      ['t2', ['layer-20'], ['Fotoğrafınızı Yükleyin (fotoğraf)', 'Logo seçiniz (resim seçimi)', 'Konum seçin (harita konumu)', 'Özel Yazı Yaz (uzun yazı)', 'Şarkı ara (şarkı seçimi)', 'Kendin yaz (koşullu alan)',
        'Seçenekli yazı (dropdown)', 'layer-28 (upload)', 'katman (yeni_tur)']],
      ['t3', [], []],                                                                         // tasarimda boyle bir sablon yok: oldugu gibi kalir
      ['t4', [], []]]);
    const alan = (id, label) => ({ id, type: 'text', label, required: true, def: '', options: [], partial: false, visible: true, cond: false });   // ornek yazi ("10", "isminiz") alana yazilmaz
    assert.deepStrictEqual(f.templates[0].fields, [alan('layer-2', 'Lütfen sırt numarası yazın'), alan('layer-4', 'İsim yazın'), alan('layer-9', 'Bağlı yazı'), alan('layer-7', 'Etiketsiz'), alan('layer-8', 'İsim yazın (sabit)')]);
    assert.deepStrictEqual(Object.keys(f.templates[0]).sort(), ['blocked', 'drivers', 'fields', 'id', 'name']);
    assert.deepStrictEqual(f.templates[0].drivers, []); assert.strictEqual(f.selector.shown, true);
    // Tasarim okunamazsa alansiz form sessizce kabul edilmez: hata yukari cikar
    await assert.rejects(Tib.form(c, 901)); assert.deepStrictEqual(calls.splice(0), [['form', 901], ['tasarim', 901]]);
    // Onizleme alan veriyorsa tasarim hic okunmaz
    assert.deepStrictEqual((await Tib.form(c, 902)).templates[0].fields.map((x) => x.id), ['l1']); assert.deepStrictEqual(calls.splice(0), [['form', 902]]);
    // Yeni tip tasarimda eski anahtarlara bakilmaz
    { const y = await Tib.form(c, 903); assert.deepStrictEqual([y.templates[0].fields, y.templates[0].blocked], [[], []]); assert.deepStrictEqual(calls.splice(0), [['form', 903], ['tasarim', 903]]); }
    assert.deepStrictEqual(Tib.legacyFields(null), { fields: [], blocked: [] }); assert.deepStrictEqual(Tib.legacyFields({}), { fields: [], blocked: [] });
    // surum bilgisi olmayan tasarim eski tip sayilir; etiketi de adi da olmayan yazi katmani "Yazı" diye gelir
    assert.deepStrictEqual(Tib.legacyFields({ layers: [yazi('layer-1', { form_label: 'İsim' }), { id: 'layer-2', type: 'text', editable: true }] }).fields.map((x) => x.label), ['İsim', 'Yazı']);
    { const s2 = mcp({ tools: { 'get-form-preview-tool': () => bosOnizleme(905, ['t1']), 'get-artwork-tool': () => ({ id: 905, templates: [{ id: 't1', layers: [yazi('layer-1', { form_label: 'İsim' })] }] }) } });
      assert.deepStrictEqual((await Tib.form(s2.client(), 905)).templates[0].fields.map((x) => x.id), ['layer-1']); }
    // Onizlemenin alan (ya da engel) verdigi sablona dokunulmaz; yalnizca bos gelen sablon tasarimdan okunur
    { const s3 = mcp({ tools: {
        'get-form-preview-tool': () => ({ artwork_id: 904, template_selector: { shown: true, label: 'Renk' }, templates: [
          { template_id: 't1', template_name: 'A', template_visible: true, fields: [{ layer_id: 'l1', key: 'l1', type: 'text', label: 'Önizlemeden', required: false, hidden: false, visible_now: true }] },
          { template_id: 't2', template_name: 'B', template_visible: true, fields: [{ layer_id: 'm1', key: 'm1', type: 'maps', label: 'Konum', required: true, hidden: false, visible_now: true }] },
          { template_id: 't3', template_name: 'C', template_visible: true, fields: [] }] }),
        'get-artwork-tool': () => ({ id: 904, schema_version: 1, templates: ['t1', 't2', 't3'].map((id) => ({ id, layers: [yazi('layer-' + id, { form_label: 'Tasarımdan ' + id })] })) }) } });
      const k = await Tib.form(s3.client(), 904);
      assert.deepStrictEqual(k.templates.map((t) => [t.fields.map((x) => x.label), t.blocked, t.fields.map((x) => x.required)]), [[['Önizlemeden'], [], [false]], [[], ['Konum (harita konumu)'], []], [['Tasarımdan t3'], [], [true]]]); }
  });
  await t('numarayla indir: yalnizca secilen urun indirilir, adlar yine butun siparise gore uretilir', async () => {
    const D = require('../src/main/downloader');
    const rt = path.join(root, 'only'), at = new Date(2026, 11, 26, 2, 0).toISOString();
    const items = [{ url: conf._baseUrl + '/f/a.png', size: '50x70', color: 'Siyah', qty: 1 }, { url: conf._baseUrl + '/f/b.png', size: '30x42', color: 'Naturel', qty: 2 }];
    const r = await D.fetchOrderDesigns({ root: rt, no: 10777000169, createdAt: at, items, only: new Set([1]), trash: async (p) => fs.rmSync(p), arranged: {} });
    assert.deepStrictEqual(r, { files: ['10777000169-30x42-Naturel-Urun-2-2Adet.png'], kept: 0, onSheet: [] });
    assert.deepStrictEqual(F.pendingItems(rt, [], {}).items.map((i) => [i.order, i.fileName, i.copy]), [[10777000169, '10777000169-30x42-Naturel-Urun-2-2Adet.png', 1], [10777000169, '10777000169-30x42-Naturel-Urun-2-2Adet.png', 2]]);
    assert.ok(!fs.existsSync(path.join(rt, '26-12-26-SIPARISLER', '50x70')));
  });
  // ---- A4 etiket kagidi (6'li, 99,1 x 93,1 mm): termal yazici yokken kargo fisleri bu kagida yazdirilir ----
  await t('A4 etiket sayfasi: goz yerleri (Tanex TW-2006 / Avery L7166 yerlesimi)', () => {
    const E = require('../src/renderer/etiketsayfa.js');
    assert.deepStrictEqual([E.N, E.S.w, E.S.h, E.S.inset], [6, 99.1, 93.1, 3]);
    // soldan saga, yukaridan asagi: 1 2 / 3 4 / 5 6
    assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map((i) => E.cell(i)), [{ x: 4.65, y: 8.85 }, { x: 106.25, y: 8.85 }, { x: 4.65, y: 101.95 }, { x: 106.25, y: 101.95 }, { x: 4.65, y: 195.05 }, { x: 106.25, y: 195.05 }]);
    // kenar bosluklari simetrik: sagda 4,65 mm, altta 8,85 mm kalir; sutunlar arasi 2,5 mm, satirlar bitisik
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    assert.ok(near(E.cell(1).x + E.S.w, 210 - 4.65) && near(E.cell(5).y + E.S.h, 297 - 8.85));
    assert.ok(near(E.cell(1).x - (E.cell(0).x + E.S.w), 2.5) && near(E.cell(2).y - (E.cell(0).y + E.S.h), 0));
    // kaydirma: mm, en fazla ±5; gecersiz deger 0
    assert.deepStrictEqual(E.cell(0, 1.5, -1), { x: 6.15, y: 7.85 });
    assert.deepStrictEqual([E.shift(9), E.shift(-9), E.shift('abc'), E.shift(undefined), E.shift('1.26'), E.shift(-0.04)].map((v) => v + 0), [5, -5, 0, 0, 1.3, 0]);
    assert.deepStrictEqual(E.cell(3, 99, -99), { x: 111.25, y: 96.95 });
    // baslangic gozu hep 0-5
    assert.deepStrictEqual([E.pos(0), E.pos(5), E.pos(6), E.pos('3'), E.pos(2.9), E.pos(undefined), E.pos('x'), E.pos(-1)], [0, 5, 0, 3, 2, 0, 0, 5]);
  });
  await t('A4 etiket sayfasi: fisler gozlere sirayla yerlesir, yarim sayfa kaldigi gozden devam eder', () => {
    const E = require('../src/renderer/etiketsayfa.js');
    assert.deepStrictEqual(E.layout(0, 3), { places: [], pages: 0, next: 3 });
    assert.deepStrictEqual(E.layout(1, 0), { places: [{ page: 0, cell: 0 }], pages: 1, next: 1 });
    assert.deepStrictEqual(E.layout(1, 5), { places: [{ page: 0, cell: 5 }], pages: 1, next: 0 });       // son goz: sayfa biter, yeni sayfa acilmaz
    assert.deepStrictEqual((({ pages, next }) => [pages, next])(E.layout(6, 0)), [1, 0]);
    assert.deepStrictEqual(E.layout(3, 4), { places: [{ page: 0, cell: 4 }, { page: 0, cell: 5 }, { page: 1, cell: 0 }], pages: 2, next: 1 });   // tasan fis yeni sayfanin 1. gozune
    assert.deepStrictEqual((({ pages, next, places }) => [pages, next, places[6]])(E.layout(7, 0)), [2, 1, { page: 1, cell: 0 }]);
    assert.deepStrictEqual((({ pages, next }) => [pages, next])(E.layout(12, 0)), [2, 0]);
    assert.deepStrictEqual((({ pages, next, places }) => [pages, next, places.filter((p) => p.page === 0).length, places.filter((p) => p.page === 2).length])(E.layout(13, 3)), [3, 4, 3, 4]);
    // tek tek yazdirilan 8 fis: her biri bir oncekinin biraktigi gozden; ayni goze iki kez yazdirilmaz
    let pos = 2; const used = [];
    for (let i = 0; i < 8; i++) { const l = E.layout(1, pos); used.push(l.places[0].cell); pos = l.next; }
    assert.deepStrictEqual([used, pos], [[2, 3, 4, 5, 0, 1, 2, 3], 4]);
    // gecersiz sayi / goz
    assert.deepStrictEqual(E.layout(-2, 9), { places: [], pages: 0, next: 3 });
  });
  await t('A4 etiket sayfasi: yazdirilacak belge ve hizalama sayfasi', () => {
    const E = require('../src/renderer/etiketsayfa.js');
    const A = 'data:image/png;base64,AAA', B = 'data:image/png;base64,BBB';
    const h = E.sheetHtml([A, B], { pos: 5 });
    assert.ok(h.includes('@page{size:210mm 297mm;margin:0}') && h.includes(`.c{position:absolute;width:99.1mm;height:93.1mm;padding:3mm}`) && h.includes('object-fit:contain'));
    const pg = h.split('<div class="pg">').slice(1);
    assert.strictEqual(pg.length, 2);                                   // 6. goz + yeni sayfanin 1. gozu
    assert.ok(pg[0].includes(`<div class="c" data-cell="6" style="left:106.25mm;top:195.05mm"><img src="${A}"></div>`) && !pg[0].includes(B));
    assert.ok(pg[1].includes(`<div class="c" data-cell="1" style="left:4.65mm;top:8.85mm"><img src="${B}"></div>`) && !pg[1].includes(A));
    // kaydirma her goze uygulanir
    assert.ok(E.sheetHtml([A], { pos: 3, dx: -2, dy: 0.5 }).includes('data-cell="4" style="left:104.25mm;top:102.45mm"'));
    // resim adresi nitelikten tasamaz; fis yoksa sayfa da yok
    assert.ok(E.sheetHtml(['x" onerror="alert(1)'], {}).includes('src="x&quot; onerror=&quot;alert(1)"'));
    assert.ok(!E.sheetHtml([], { pos: 2 }).includes('class="pg"') && !E.sheetHtml(null).includes('class="pg"'));
    // hizalama sayfasi: alti gozun cercevesi, resim yok; kaydirma degeri sayfada yazar
    const a = E.alignHtml({ dx: 1.5, dy: -1 });
    assert.deepStrictEqual([...a.matchAll(/data-cell="(\d)" style="left:([\d.]+)mm;top:([\d.]+)mm"/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]),
      [[1, 6.15, 7.85], [2, 107.75, 7.85], [3, 6.15, 100.95], [4, 107.75, 100.95], [5, 6.15, 194.05], [6, 107.75, 194.05]]);
    assert.ok(!a.includes('<img') && a.includes('sağa 1,5 mm, aşağı -1 mm') && (a.match(/class="pg"/g) || []).length === 1);
    assert.ok(E.alignHtml().includes('sağa 0 mm, aşağı 0 mm'));
  });
  await t('ayar ice aktarma: etiket yazicisi ve etiket kagidi ayarlari bu bilgisayarinkiyle kalir', () => {
    const K2 = require('../src/main/kargo');
    // ofis bilgisayari: Epson + A4 etiket kagidi; dosya termal yazicili bilgisayardan geliyor
    const cur = { geliverToken: 'eski', printer: 'EPSON L3250 Series', paper: 'a4x6', a4dx: 1.5, a4dy: -1, days: 14 };
    const file = { geliverToken: 'yeni', codKey: 'k', printer: 'ZJ-9210', paper: '100', a4dx: 0, a4dy: 0, days: 30, geliverLabel: 'standart' };
    assert.deepStrictEqual(K2.mergeImportedKargo(cur, file), { geliverToken: 'yeni', codKey: 'k', printer: 'EPSON L3250 Series', paper: 'a4x6', a4dx: 1.5, a4dy: -1, days: 30, geliverLabel: 'standart' });
    // yazici hic secilmemisse dosyadaki alinir; bu bilgisayarda kayitli olmayan kagit ayari dosyadan da alinmaz (varsayilan kalir)
    assert.deepStrictEqual(K2.mergeImportedKargo({ days: 14 }, { printer: 'ZJ-9210', paper: 'a4x6', a4dx: 2, days: 21 }), { days: 21, printer: 'ZJ-9210' });
    assert.deepStrictEqual(K2.mergeImportedKargo(null, null), { printer: '' });
    // girdiler degismez
    assert.deepStrictEqual([cur.paper, file.paper, file.printer], ['a4x6', '100', 'ZJ-9210']);
  });
  // ---- Bekleyen A4 etiket sayfasi: fisler sirayla gozlere eklenir, 6 olunca yazdirilir ----
  await t('A4 bekleyen sayfa: fisler sirayla eklenir, dolan sayfa yazdirilmak uzere ayrilir', () => {
    const { Sheet, CAP } = require('../src/main/a4sayfa');
    const P = (x) => 'data:image/png;base64,' + x;
    const f = path.join(root, 'a4', 'a4-sayfa.json');
    const sh = new Sheet(f);
    // zamanlar gercek saate yakin: "son yazdirilan" sayfa 12 saat sonra silindigi icin eski tarihle denenmez
    const [T1, T2, T3, T4, T5, T6] = [1, 2, 3, 4, 5, 6].map((n) => Date.now() - 60000 + n * 1000);
    assert.deepStrictEqual([CAP, sh.count(), sh.batch(false), sh.batch(true)], [6, 0, [], []]);
    // ilk fis 1. goze (sira 0), sonrakiler ardina; dosyaya yazilir
    assert.deepStrictEqual(sh.add([{ src: P('A'), title: '#3301 Emre', keys: ['geliver:S3301'] }], T1), { added: 1, replaced: 0, index: [0], skipped: 0 });
    assert.deepStrictEqual(sh.add([{ src: P('B'), title: '#3302', keys: ['cod:3302'] }, { src: P('C'), title: '#3312', keys: ['cod:3312'] }], T2), { added: 2, replaced: 0, index: [1, 2], skipped: 0 });
    assert.deepStrictEqual(sh.info(false), { cap: 6, count: 3, items: [{ id: 1, title: '#3301 Emre', keys: ['geliver:S3301'], at: T1 }, { id: 2, title: '#3302', keys: ['cod:3302'], at: T2 }, { id: 3, title: '#3312', keys: ['cod:3312'], at: T2 }], last: { count: 0, at: 0 } });
    assert.strictEqual(sh.info(true).items[1].src, P('B'));
    assert.ok(!('src' in sh.info(false).items[0]));
    // sayfa dolmadan yazdirilacak bir sey yok; "simdi yazdir" yarim sayfayi verir
    assert.deepStrictEqual([sh.batch(false).length, sh.batch(true).map((i) => i.id)], [0, [1, 2, 3]]);
    // 4 fis daha: 7 fis -> bir dolu sayfa (ilk 6), 1 fis yeni sayfada
    assert.deepStrictEqual(sh.add([4, 5, 6, 7].map((n) => ({ src: P('X' + n), title: 'f' + n, keys: ['k' + n] })), T3).index, [3, 4, 5, 6]);
    assert.deepStrictEqual([sh.count(), sh.batch(false).map((i) => i.id), sh.batch(true).length], [7, [1, 2, 3, 4, 5, 6], 7]);
    // yazdirilanlar sayfadan cikar, "son yazdirilan" olarak saklanir; kalan fis 1. goze kayar
    assert.strictEqual(sh.done([1, 2, 3, 4, 5, 6], T4), 6);
    assert.deepStrictEqual([sh.count(), sh.info(false).items.map((i) => i.id), sh.info(false).last, sh.last().map((i) => i.id)], [1, [7], { count: 6, at: T4 }, [1, 2, 3, 4, 5, 6]]);
    assert.strictEqual(sh.done([99], T5), 0);                         // bilinmeyen fis: hicbir sey degismez
    assert.deepStrictEqual(sh.info(false).last, { count: 6, at: T4 });
    // program kapanip acilinca bekleyen fis ve son sayfa yerinde; numaralar kaldigi yerden devam eder
    const again = new Sheet(f);
    assert.deepStrictEqual([again.count(), again.info(true).items[0].src, again.last().length], [1, P('X7'), 6]);
    assert.deepStrictEqual(again.add([{ src: P('Y'), title: 'yeni', keys: [] }], T6).index, [1]);
    assert.strictEqual(again.info(false).items[1].id, 8);
  });
  await t('A4 bekleyen sayfa: ayni siparisin fisi iki goz tutmaz; fis cikarilir; gecersiz girdi ve bozuk dosya', () => {
    const { Sheet, KEEP_LAST } = require('../src/main/a4sayfa');
    const P = (x) => 'data:image/png;base64,' + x;
    const f = path.join(root, 'a4b', 'a4-sayfa.json');
    const sh = new Sheet(f);
    sh.add([{ src: P('A'), title: '#1', keys: ['geliver:S1'] }, { src: P('B'), title: '#2', keys: ['cod:2'] }, { src: P('C'), title: 'Deneme fişi', keys: [] }], 1000);
    // ayni anahtar: yeni resim ayni gozde eskisinin yerine gecer (adres duzeltildi, fis yeniden istendi)
    assert.deepStrictEqual(sh.add([{ src: P('B2'), title: '', keys: ['cod:2', 'cod:22'] }], 2000), { added: 0, replaced: 1, index: [1], skipped: 0 });
    assert.deepStrictEqual(sh.info(true).items[1], { id: 2, title: '#2', keys: ['cod:2', 'cod:22'], at: 2000, src: P('B2') });
    assert.strictEqual(sh.count(), 3);
    // anahtarsiz fis (deneme fisi, renk karti) her seferinde yeni goze eklenir
    assert.deepStrictEqual(sh.add([{ src: P('C'), title: 'Deneme fişi', keys: [] }], 3000), { added: 1, replaced: 0, index: [3], skipped: 0 });
    // resim olmayan adres, bos girdi sayfaya girmez; dosya da degismez
    const before = fs.readFileSync(f, 'utf8');
    assert.deepStrictEqual(sh.add([{ src: 'https://ornek.invalid/x.png', keys: ['k'] }, { src: 'javascript:alert(1)' }, null, { src: 'data:image/png;base64,' }], 4000), { added: 0, replaced: 0, index: [], skipped: 4 });
    assert.deepStrictEqual(sh.add('x'), { added: 0, replaced: 0, index: [], skipped: 0 });
    assert.strictEqual(fs.readFileSync(f, 'utf8'), before);
    // fis sayfadan cikarilir: cikarilan fis doner (isareti geri almak icin), sonrakiler one kayar
    assert.deepStrictEqual((({ id, keys }) => [id, keys])(sh.remove(2)), [2, ['cod:2', 'cod:22']]);
    assert.deepStrictEqual([sh.remove(2), sh.remove('yok'), sh.info(false).items.map((i) => i.id)], [null, null, [1, 3, 4]]);
    assert.deepStrictEqual(new Sheet(f).info(false).items.map((i) => i.id), [1, 3, 4]);   // cikarma dosyaya da yazilir
    // uzun ad kisaltilir, anahtarlar tekillesir ve yalnizca yazi olanlar kalir
    sh.add([{ src: P('D'), title: 'x'.repeat(300), keys: ['a', 'a', 5, '', null, 'b'] }], 5000);
    assert.deepStrictEqual((({ title, keys }) => [title.length, keys])(sh.info(false).items[3]), [120, ['a', 'b']]);
    // "son yazdirilan" en fazla KEEP_LAST fis tutar (son sayfalar)
    const big = new Sheet(path.join(root, 'a4c', 'a4-sayfa.json'));
    big.add(Array.from({ length: 25 }, (_, n) => ({ src: P('Z' + n), title: 'f' + n, keys: ['z' + n] })), 6000);
    assert.strictEqual(big.done(big.batch(true).map((i) => i.id), Date.now()), 25);
    assert.deepStrictEqual([big.count(), big.last().length, big.last()[0].title, big.last()[KEEP_LAST - 1].title], [0, KEEP_LAST, 'f7', 'f24']);
    // "son yazdirilan" sayfa 12 saat sonra silinir (fis resimlerinde alici adresi var); bekleyen fisler sure dolsa da kalir
    const { LAST_TTL } = require('../src/main/a4sayfa');
    const fe = path.join(root, 'a4e', 'a4-sayfa.json'), old = new Sheet(fe), T0 = 1e12;
    const dosya = () => (({ items, last, lastAt }) => [items.length, last.length, lastAt])(JSON.parse(fs.readFileSync(fe, 'utf8')));
    old.add([1, 2, 3, 4].map((n) => ({ src: P('E' + n), title: 'e' + n, keys: ['e' + n] })), T0);
    old.done([1, 2], T0 + 1000);
    assert.strictEqual(LAST_TTL, 12 * 3600 * 1000);
    // tam 12. saatte hala durur; bir ms sonra son sayfa okunurken silinir (dosyadan da), bekleyen fisler kalir
    assert.deepStrictEqual([old.last(T0 + 1000 + LAST_TTL).length, old.info(false, T0 + 1000 + LAST_TTL).last], [2, { count: 2, at: T0 + 1000 }]);
    assert.deepStrictEqual([old.last(T0 + 1001 + LAST_TTL), old.count(), dosya()], [[], 2, [2, 0, 0]]);
    // ozet istenirken de silinir
    old.done([3], T0 + 5000);
    assert.deepStrictEqual(dosya(), [1, 1, T0 + 5000]);
    assert.deepStrictEqual([old.info(false, T0 + 5001 + LAST_TTL).last, old.count(), dosya()], [{ count: 0, at: 0 }, 1, [1, 0, 0]]);
    // program uzun sure kapali kaldiysa acilista silinir (pencere acilmadan, dosyadan da); bekleyen fis yerinde
    old.done([4], T0);
    assert.deepStrictEqual(dosya(), [0, 1, T0]);
    old.add([{ src: P('E5'), title: 'e5', keys: ['e5'] }], T0);
    const late = new Sheet(fe);   // simdiki zaman T0'dan cok sonra
    assert.deepStrictEqual(dosya(), [1, 0, 0]);
    assert.deepStrictEqual([late.count(), late.info(false).items[0].title], [1, 'e5']);
    // bozuk dosya / bozuk kayit: bos sayfayla ya da gecerli kayitlarla baslanir
    fs.writeFileSync(f, '{bozuk');
    assert.strictEqual(new Sheet(f).count(), 0);
    fs.writeFileSync(f, JSON.stringify({ items: [{ id: 5, src: P('A'), title: 't', keys: [], at: 1 }, { id: 'x', src: P('B') }, { id: 6, src: 'http://x' }, null], last: 'x', seq: 2 }));
    const part = new Sheet(f);
    assert.deepStrictEqual([part.count(), part.last(), part.add([{ src: P('N'), keys: [] }]).index, part.info(false).items[1].id], [1, [], [1], 6]);
    assert.strictEqual(new Sheet(path.join(root, 'a4-yok', 'yok.json')).count(), 0);
  });
  console.log('Adresi hatali siparis basilmaz');
  {
    const A = require('../src/main/adres');
    const T = 1_800_000_000_000, MIN = 60000, DAY = 864e5;
    const codErr = (no, error = "ilçe bulunamadı — Shopify'da adresin 'Şehir' alanına ilçeyi yazıp tekrar deneyin") => ({ source: 'cod', gid: 'gid://shopify/Order/7' + no, no: String(no), error });
    const gelErr = (no, error = 'İlçe bulunamadı. Lütfen ilçeyi girin.') => ({ source: 'geliver', geliver: true, id: 'S' + no, no, error });
    const cod = (no, ek = {}) => ({ id: 'gid://shopify/Order/7' + no, no: String(no), sorun: null, etiketli: false, gonderim: 'UNFULFILLED', ...ek });
    const gel = (no, ek = {}) => ({ id: 'S' + no, no, kind: 'offer', status: 'CREATED', ...ek });
    await t('bekletme nedeni kisa yazilir', () => {
      assert.strictEqual(A.brief("ilçe bulunamadı — Shopify'da adresin 'Şehir' alanına ilçeyi yazıp tekrar deneyin"), 'ilçe bulunamadı');
      assert.strictEqual(A.brief('Adres çelişkili ya da eksik (adres-kontrol) — Shopify\'da \'Şehir\' alanını "İlçe / İl" biçiminde düzeltin'), 'Adres çelişkili ya da eksik');
      assert.strictEqual(A.brief('İlçe bulunamadı. Lütfen ilçeyi girin.'), 'İlçe bulunamadı');
      assert.strictEqual(A.brief("Telefon numarası yok/geçersiz — Shopify'da düzeltin"), 'Telefon numarası yok/geçersiz');
      assert.strictEqual(A.brief('  İlçe   bilgisi\n eksik  '), 'İlçe bilgisi eksik');
      assert.deepStrictEqual([A.brief(''), A.brief(null), A.brief(undefined)], ['', '', '']);
      const uzun = A.brief('a'.repeat(40) + ' ' + 'b'.repeat(40));
      assert.strictEqual(uzun, 'a'.repeat(40) + ' ' + 'b'.repeat(16) + '…');
      assert.strictEqual(A.brief('a'.repeat(56) + ' ' + 'b'.repeat(30)), 'a'.repeat(56) + '…');   // kesim yerindeki bosluk atilir
      assert.strictEqual(A.brief('x'.repeat(60)).length, 60);
      assert.strictEqual(A.reason({ e: 'İlçe bilgisi eksik' }), 'Adres hatası: İlçe bilgisi eksik');
      assert.deepStrictEqual([A.reason({ e: '' }), A.reason(null)], ['Adres hatası', 'Adres hatası']);
      assert.deepStrictEqual(['Adres hatası', 'Adres hatası: ilçe bulunamadı', 'Ödeme bekleniyor (havale)', 'Sorunlu: Adres hatası var', 'Sipariş iptal edildi', '', null].map(A.isReason), [true, true, false, false, false, false, false]);
    });
    await t('yeni hata eklenir, suren hata yerinde kalir', () => {
      const out = { cod: [cod(3321, { sorun: 'x' }), cod(3322)], geliver: [gel(3331), gel(3335)], errors: [codErr(3321), gelErr(3331)] };
      const a = A.collect({}, out, true, true, T);
      assert.deepStrictEqual(a.next, { 3321: { e: codErr(3321).error, s: 'cod', at: T, seen: T }, 3331: { e: 'İlçe bulunamadı. Lütfen ilçeyi girin.', s: 'geliver', at: T, seen: T } });
      assert.deepStrictEqual([a.added.map((x) => [x.no, x.s]), a.cleared], [[[3321, 'cod'], [3331, 'geliver']], []]);
      // ayni liste biraz sonra: hicbir sey degismez (durum dosyasi yeniden yazilmasin)
      const b = A.collect(a.next, out, true, true, T + 5 * MIN);
      assert.deepStrictEqual([b.next, b.added, b.cleared], [a.next, [], []]);
      // uzun sure sonra: yalnizca "son gorulme" ilerler, ilk gorulme durur
      const c = A.collect(a.next, out, true, true, T + A.SEEN_STEP);
      assert.deepStrictEqual([c.next[3321].at, c.next[3321].seen, c.added, c.cleared], [T, T + A.SEEN_STEP, [], []]);
      // hata metni degisir: kayit guncellenir, "yeni" sayilmaz
      const d = A.collect(a.next, { ...out, errors: [codErr(3321, 'Telefon numarası yok/geçersiz — Shopify\'da düzeltin'), gelErr(3331)] }, true, true, T + MIN);
      assert.deepStrictEqual([d.next[3321].e, d.next[3321].at, d.added], ["Telefon numarası yok/geçersiz — Shopify'da düzeltin", T, []]);
      // onceki kayit hic yokken (null / bozuk) de calisir
      assert.deepStrictEqual(Object.keys(A.collect(null, out, true, true, T).next), ['3321', '3331']);
      assert.deepStrictEqual(Object.keys(A.collect('bozuk', out, true, true, T).next), ['3321', '3331']);
      assert.deepStrictEqual(A.collect({}, null, true, true, T), { next: {}, added: [], cleared: [] });
    });
    await t('duzelen adres: siparis listede ve hatasizsa kalkar', () => {
      const prev = { 3321: { e: 'ilçe bulunamadı', s: 'cod', at: T, seen: T }, 3331: { e: 'İlçe bulunamadı', s: 'geliver', at: T, seen: T } };
      const a = A.collect(prev, { cod: [cod(3321)], geliver: [gel(3331)], errors: [] }, true, true, T + MIN);
      assert.deepStrictEqual([a.next, a.added, a.cleared], [{}, [], [{ no: 3321, s: 'cod' }, { no: 3331, s: 'geliver' }]]);
      // yalnizca biri duzeldi
      const b = A.collect(prev, { cod: [cod(3321)], geliver: [gel(3331)], errors: [gelErr(3331)] }, true, true, T + MIN);
      assert.deepStrictEqual([Object.keys(b.next), b.cleared], [['3331'], [{ no: 3321, s: 'cod' }]]);
      // fisi yazdirilmis (DHL'e kayitli) kapida odeme siparisi adres yuzunden bekletilmez
      const c = A.collect(prev, { cod: [cod(3321, { etiketli: true, sorun: 'eski' })], geliver: [], errors: [] }, true, true, T + MIN);
      assert.deepStrictEqual([Object.keys(c.next), c.cleared], [['3331'], [{ no: 3321, s: 'cod' }]]);
      // odeme yontemi degismis: kapida odeme kaydi, siparis Geliver'de hatasiz gorununce kalkar
      const d = A.collect({ 3321: prev[3321] }, { cod: [], geliver: [gel(3321)], errors: [] }, true, true, T + MIN);
      assert.deepStrictEqual([d.next, d.cleared], [{}, [{ no: 3321, s: 'cod' }]]);
    });
    await t('emin olunamayan durumda eski karar kalir', () => {
      const prev = { 3321: { e: 'ilçe bulunamadı', s: 'cod', at: T, seen: T }, 3331: { e: 'İlçe bulunamadı', s: 'geliver', at: T, seen: T } };
      const ayni = (r) => assert.deepStrictEqual([r.next, r.added, r.cleared], [prev, [], []]);
      // kaynak okunamadi (liste bos gelir)
      ayni(A.collect(prev, { cod: [], geliver: [], errors: [] }, false, false, T + MIN));
      // kapida odeme okunamadi, Geliver okundu ve hata suruyor
      const a = A.collect(prev, { cod: [], geliver: [gel(3331)], errors: [gelErr(3331, 'İlçe bulunamadı')] }, false, true, T + MIN);
      assert.deepStrictEqual([a.next, a.cleared], [prev, []]);
      // Geliver okunamadi, kapida odeme duzeldi: yalnizca o kalkar
      const b = A.collect(prev, { cod: [cod(3321)], geliver: [], errors: [] }, true, false, T + MIN);
      assert.deepStrictEqual([b.next, b.cleared], [{ 3331: prev[3331] }, [{ no: 3321, s: 'cod' }]]);
      // okunamayan kaynagin (elde kalmis) satirlari kanit sayilmaz
      ayni(A.collect(prev, { cod: [cod(3321)], geliver: [gel(3331)], errors: [] }, false, false, T + MIN));
      assert.deepStrictEqual(A.collect(prev, { cod: [cod(3321)], geliver: [gel(3331)], errors: [] }, false, true, T + MIN).cleared, [{ no: 3331, s: 'geliver' }]);
      assert.deepStrictEqual(A.collect(prev, { cod: [cod(3321)], geliver: [gel(3331)], errors: [] }, true, false, T + MIN).cleared, [{ no: 3321, s: 'cod' }]);
      // sunucu adresi bu sefer denetleyemedi (islem siniri / DHL'e ulasilamadi): hatasiz sayilmaz
      ayni(A.collect(prev, { cod: [cod(3321, { kontrol: 'bekliyor' })], geliver: [], errors: [] }, true, false, T + MIN));
      ayni(A.collect(prev, { cod: [cod(3321, { kontrol: 'hata', kontrolNot: 'DHL girişi başarısız' })], geliver: [], errors: [] }, true, false, T + MIN));
      // kaynak okundu ama siparis listede yok (liste kirpilmis, siparis listeden dusmus olabilir)
      ayni(A.collect(prev, { cod: [cod(3322)], geliver: [gel(3335)], errors: [] }, true, true, T + MIN));
      // denetlenemeyen siparis icin yeni kayit da acilmaz
      assert.deepStrictEqual(A.collect({}, { cod: [cod(3321, { kontrol: 'bekliyor' })], geliver: [], errors: [] }, true, true, T).next, {});
      // cok eski kayit sessizce duser ("duzeldi" sayilmaz)
      const c = A.collect(prev, { cod: [], geliver: [], errors: [] }, false, false, T + A.KEEP_MS + 1);
      assert.deepStrictEqual([c.next, c.cleared], [{}, []]);
      const d = A.collect(prev, { cod: [], geliver: [], errors: [] }, false, false, T + A.KEEP_MS);
      assert.deepStrictEqual(Object.keys(d.next), ['3321', '3331']);
      // yakin zamanda gorulmus kayit, ilk gorulmesi cok eski olsa da durur
      const uzunSuren = { 3321: { e: 'x', s: 'cod', at: T, seen: T + 80 * DAY } };
      assert.deepStrictEqual(A.collect(uzunSuren, {}, false, false, T + 81 * DAY).next, uzunSuren);
      assert.deepStrictEqual(A.collect(uzunSuren, {}, false, false, T + 80 * DAY + A.KEEP_MS + 1).next, {});
      // "son gorulme" yoksa ilk gorulmeye bakilir
      assert.deepStrictEqual(A.collect({ 3321: { e: 'x', s: 'cod', at: T } }, {}, false, false, T + A.KEEP_MS + 1).next, {});
      assert.deepStrictEqual(Object.keys(A.collect({ 3321: { e: 'x', s: 'cod', at: T } }, {}, false, false, T + DAY).next), ['3321']);
    });
    await t('kargo fisi alinabilen gonderisi olan siparis bekletilmez', () => {
      // ayni siparisin iki gonderisi: biri hatali kalmis, digerinin etiketi hazir
      const out = { cod: [], geliver: [gel(3331), { ...gel(3331), id: 'S3331b', kind: 'ready', status: 'OFFER_ACCEPTED' }], errors: [gelErr(3331)] };
      assert.deepStrictEqual(A.collect({}, out, true, true, T), { next: {}, added: [], cleared: [] });
      const prev = { 3331: { e: 'İlçe bulunamadı', s: 'geliver', at: T, seen: T } };
      assert.deepStrictEqual(A.collect(prev, out, true, true, T + MIN).cleared, [{ no: 3331, s: 'geliver' }]);
      // yola cikmis gonderi de oyle; iptal edilmis gonderi "iyi" sayilmaz
      for (const st of ['SHIPPED', 'DELIVERED', 'RETURNED', 'RETURN_SHIPPED']) {
        assert.deepStrictEqual(A.collect({}, { geliver: [gel(3331), { ...gel(3331), id: 'x', kind: 'done', status: st }], errors: [gelErr(3331)] }, true, true, T).next, {}, st);
      }
      const iptal = A.collect({}, { geliver: [gel(3331), { ...gel(3331), id: 'x', kind: 'done', status: 'CANCELLED' }], errors: [gelErr(3331)] }, true, true, T);
      assert.deepStrictEqual(Object.keys(iptal.next), ['3331']);
      // kapida odeme hatasi Geliver gonderisine bakilmadan sayilir
      const k = A.collect({}, { cod: [cod(3321, { sorun: 'x' })], geliver: [{ ...gel(3321), kind: 'ready' }], errors: [codErr(3321)] }, true, true, T);
      assert.deepStrictEqual(Object.keys(k.next), ['3321']);
    });
    await t('otomatik baski: adresi henuz denetlenmemis siparis ayirt edilir', () => {
      const geldi = '2027-01-15T03:00:00Z', G = Date.parse(geldi);
      // kaynak, siparis geldikten en az 2 dakika sonra basariyla okunmus olmali
      assert.deepStrictEqual([A.checkedSince(geldi, G + A.CHECK_SLACK), A.checkedSince(geldi, G + A.CHECK_SLACK - 1), A.checkedSince(geldi, G), A.checkedSince(geldi, G - 3600e3)], [true, false, false, false]);
      assert.strictEqual(A.CHECK_SLACK, 120000);
      // kaynak hic okunmamis / zaman bilinmiyor / tarih bozuk: denetlenmemis
      assert.deepStrictEqual([A.checkedSince(geldi, 0), A.checkedSince(geldi, undefined), A.checkedSince('bozuk', G + 1e9), A.checkedSince(null, G), A.checkedSince(0, G)], [false, false, false, false, false]);
      // sayi olarak verilen zaman da olur
      assert.deepStrictEqual([A.checkedSince(G, G + 5 * MIN), A.checkedSince(G, String(G + 5 * MIN))], [true, true]);
    });
    await t('bozuk girdiler yok sayilir', () => {
      const out = { cod: [null, { no: 'abc' }, cod(3321, { sorun: 'x' })], geliver: [null, { no: null }, gel(0)],
        errors: [null, { source: 'cod', no: '', error: 'x' }, { source: 'geliver', no: 'yok', error: 'x' }, { source: 'cod', no: -5, error: 'x' }, { source: 'cod', no: 12.5, error: 'x' }, codErr(3321, 'y'.repeat(500)), codErr(3321, 'ikinci kez')] };
      const a = A.collect({ x: 1, 12: null, 13: 'metin', 0: { e: 'a', s: 'cod', at: T, seen: T } }, out, true, true, T);
      assert.deepStrictEqual([Object.keys(a.next), a.next[3321].e.length, a.added.length, a.cleared], [['3321'], 300, 1, []]);
      // kaynagi belirsiz hata Geliver sayilir
      assert.strictEqual(A.collect({}, { errors: [{ no: 7, error: 'z' }] }, true, true, T).next[7].s, 'geliver');
    });
  }
  console.log('Ekran yenileme (basilan sayfa "Basilacaklar"da kalmaz / geri donmez)');
  {
    const Y = require('../src/renderer/yenile.js');
    const soz = () => { let coz, reddet; const p = new Promise((a, b) => { coz = a; reddet = b; }); return { p, coz, reddet }; };
    const tik = () => new Promise((r) => setImmediate(r));
    await t('ust uste isteklerde yalnizca en son istegin cevabi gecerli (gec gelen eski cevap kullanilmaz)', async () => {
      const al = Y.sonIstek(), a = soz(), b = soz();
      const ra = al(() => a.p), rb = al(() => b.p);          // once A soruldu, sonra B
      b.coz('yeni'); a.coz('eski');                          // B once, A sonra cevaplandi
      assert.deepStrictEqual([await rb, await ra], [{ guncel: true, veri: 'yeni' }, { guncel: false, veri: 'eski' }]);
      // cevaplar sirayla gelse de eski istek gecersizdir (yenisi yolda)
      const c = soz(), d = soz(), rc = al(() => c.p), rd = al(() => d.p);
      c.coz(1); assert.deepStrictEqual(await rc, { guncel: false, veri: 1 });
      d.coz(2); assert.deepStrictEqual(await rd, { guncel: true, veri: 2 });
      // tek basina istek her zaman gecerli; her liste kendi sirasini tutar
      const baska = Y.sonIstek();
      assert.deepStrictEqual([await al(async () => 3), await baska(async () => 4), await al(async () => 5)], [{ guncel: true, veri: 3 }, { guncel: true, veri: 4 }, { guncel: true, veri: 5 }]);
      // istek hata verirse hata cagirana gider; sonraki istek etkilenmez
      await assert.rejects(al(() => Promise.reject(new Error('okunamadi'))), /okunamadi/);
      assert.deepStrictEqual(await al(async () => 6), { guncel: true, veri: 6 });
    });
    await t('yenileme sirasi: ayni anda tek calisma, ust uste istekler bir kez daha calistirir', async () => {
      const bekleyen = []; let n = 0; const adimlar = [];
      const zaman = (fn, ms) => { bekleyen.push({ fn, ms }); };
      const is = [soz(), soz(), soz()];
      const yenile = Y.tekSira(() => { const i = n++; adimlar.push('basla' + i); return is[i].p.then(() => adimlar.push('bit' + i)); }, 250, zaman);
      const p1 = yenile(); await tik();
      assert.deepStrictEqual([n, adimlar], [1, ['basla0']]);
      const p2 = yenile(), p3 = yenile();                     // surerken iki istek daha: ayni soz, ikinci calisma baslamaz
      assert.ok(p1 === p2 && p2 === p3); await tik();
      assert.strictEqual(n, 1);
      is[0].coz(); await p1;
      assert.deepStrictEqual([n, bekleyen.map((b) => b.ms)], [1, [250]]);   // bitince TEK bir yeniden calisma kurulur
      bekleyen.shift().fn(); await tik();
      assert.deepStrictEqual([n, adimlar], [2, ['basla0', 'bit0', 'basla1']]);
      is[1].coz(); await tik(); await tik();
      assert.deepStrictEqual([n, bekleyen.length], [2, 0]);   // arada istek gelmedi: yeniden calisma yok
      const p4 = yenile(); await tik(); is[2].coz(); await p4;
      assert.deepStrictEqual([n, adimlar, bekleyen.length], [3, ['basla0', 'bit0', 'basla1', 'bit1', 'basla2', 'bit2'], 0]);
    });
    await t('yenileme sirasi: yavas ag istegi yerel listeyi bekletmez; hata sirayi bozmaz', async () => {
      const ag = soz(); let yerelN = 0, agN = 0;
      const uzak = Y.tekSira(() => { agN++; return ag.p; }, 250, () => {}), yerel = Y.tekSira(async () => { yerelN++; }, 250, () => {});
      uzak();                                                 // Shopify cevabi bekleniyor
      await yerel(); await yerel();                           // yerel liste iki kez yenilendi, ag hala bekliyor
      assert.deepStrictEqual([agN, yerelN], [1, 2]);
      ag.coz();
      // calisma hata verse de (reddedilen soz, firlatilan hata) sira acik kalir
      let k = 0; const bozuk = Y.tekSira(() => { k++; if (k === 1) throw new Error('x'); if (k === 2) return Promise.reject(new Error('y')); return 'tamam'; }, 250, () => {});
      await bozuk(); await bozuk(); await bozuk();
      assert.strictEqual(k, 3);
    });
  }
  srv.close();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${pass} test gecti.`);
})().catch((e) => { console.error('\nTEST HATASI:', e); process.exit(1); });
