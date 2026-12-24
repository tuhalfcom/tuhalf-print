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
const { runDownload, fetchOrderDetails, holdReason } = require('../src/main/downloader');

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
      if (req.url.startsWith('/f/')) { res.setHeader('content-type', 'image/png'); const e = (global.EDITED || {})[req.url.split('?')[0]]; res.setHeader('last-modified', new Date(e ? e.at : Date.now() - 1800e3).toUTCString()); res.end(req.method === 'HEAD' ? '' : e ? e.body : PNG); return; }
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
  srv.close();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${pass} test gecti.`);
})().catch((e) => { console.error('\nTEST HATASI:', e); process.exit(1); });
