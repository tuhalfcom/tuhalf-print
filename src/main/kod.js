'use strict';
// Baski alti kodu: her tasarimin alt kenarina basilan ince serit (Code 128 barkod + siparis no + cerceve rengi).
// Serit cercevenin ic payinin altinda kalir; kesilen her baski kime ait oldugunu ustunde tasir.
// Elektron'a ve dis kutuphanelere bagimli degildir (test edilebilir).
//
// Barkod yalnizca RAKAMDAN olusur: okuyucular bilgisayara klavye gibi yazar; Turkce klavye duzeninde
// harf ve isaretler bozulabilir, rakamlar bozulmaz. Rakamlar Code 128-C ile ikiser ikiser kodlanir (kisa barkod).
//
//   Baski kodu : 99 [0] <siparis no> <urun:2> <kopya:2> <olcu-renk ozeti:2> <kontrol:1>
//   Renk karti : 980 <renk:2> <kontrol:1>
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const pad2 = (n) => String(n).padStart(2, '0');

// Luhn kontrol rakami (elle yazilan siparis numarasi yanlislikla baski kodu sanilmasin, bozuk okuma kabul edilmesin)
function luhnDigit(digits) {
  let sum = 0, dbl = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return String((10 - (sum % 10)) % 10);
}
const luhnOk = (s) => /^\d{2,}$/.test(s) && luhnDigit(s.slice(0, -1)) === s.slice(-1);

// Olcu + cerceve rengi ozeti (2 rakam). Siparis basildiktan sonra Shopify'da olcu/renk degistirilirse
// eldeki eski baski bu ozetle yakalanir.
function variantHash(size, color) {
  const t = `${size || ''}|${color || ''}`.toUpperCase().replace(/[^A-Z0-9|.]/g, '');
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
  return pad2(h % 100);
}

function pieceCode(order, urun, copy, size, color) {
  const o = String(Math.trunc(Number(order)) || '');
  if (!/^[1-9]\d{0,13}$/.test(o)) return null;
  const u = Math.max(0, Math.min(99, Math.trunc(Number(urun)) || 0));
  const c = Math.max(1, Math.min(99, Math.trunc(Number(copy)) || 1));
  const body = o + pad2(u) + pad2(c) + variantHash(size, color);
  // Kontrol rakamiyla birlikte uzunluk cift olmali (Code 128-C ikiser rakam kodlar)
  const head = (2 + body.length + 1) % 2 ? '990' : '99';
  const s = head + body;
  return s + luhnDigit(s);
}

// Cerceve renkleri (renk kartlari). Sira degistirilmez: basilmis kartlar bu numaralari tasir.
const COLORS = [null, 'SIYAH', 'BEYAZ', 'NATUREL', 'CEVIZ', 'CERCEVESIZ', 'ALTIN', 'GUMUS', 'AHSAP', 'MESE'];
function colorKey(color) { return String(color || '').toUpperCase().replace(/İ/g, 'I').replace(/[^A-Z]/g, ''); }
function colorCode(color) {
  const i = COLORS.indexOf(colorKey(color));
  if (i < 1) return null;
  const s = '980' + pad2(i);
  return s + luhnDigit(s);
}

// Okutulan ya da elle yazilan metni cozer:
//   { no, urun, copy, vh, scanned: true }  baski kodu
//   { color: 'NATUREL' }                    renk karti
//   { no, scanned: false }                  elle yazilan siparis numarasi (ya da kapida odeme fisindeki barkod)
//   null                                    taninmayan kod: kargo firmasinin takip barkodu, yanlis okunmus baski kodu...
const ORDER_DIGITS = 7;
function parseCode(text) {
  const d = String(text == null ? '' : text).replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 6 && d.startsWith('980') && luhnOk(d)) {
    const c = COLORS[Number(d.slice(3, 5))];
    if (c) return { color: c };
  }
  if (d.length >= 10 && d.length % 2 === 0 && d.startsWith('99') && luhnOk(d)) {
    const body = d.slice(2, -1);
    const no = parseInt(body.slice(0, -6), 10);
    if (no > 0) return { no, urun: Number(body.slice(-6, -4)), copy: Number(body.slice(-4, -2)), vh: body.slice(-2), scanned: true };
  }
  // Siparis numarasi en cok 7 rakam: daha uzun bir sayi siparis degildir (takip barkodu baska siparisi acmasin)
  if (d.length > ORDER_DIGITS) return null;
  const no = parseInt(d, 10);
  return no > 0 ? { no, scanned: false } : null;
}

// ---------- Code 128 ----------
// Her simge 11 modul (bitis 13): cizgi/bosluk genislikleri, cizgiyle baslar.
const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
const START_C = 105, STOP = 106;

// Rakam dizisini (cift uzunlukta) modul dizisine cevirir: 1 = cizgi, 0 = bosluk
function code128C(digits) {
  if (!/^(\d\d)+$/.test(String(digits))) throw new Error('Code 128-C için çift sayıda rakam gerekir');
  const vals = [START_C];
  for (let i = 0; i < digits.length; i += 2) vals.push(Number(digits.slice(i, i + 2)));
  let sum = START_C;
  for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
  vals.push(sum % 103, STOP);
  const mods = [];
  for (const v of vals) {
    const p = C128[v];
    for (let i = 0; i < p.length; i++) for (let k = 0; k < Number(p[i]); k++) mods.push(i % 2 === 0 ? 1 : 0);
  }
  return mods;
}

// ---------- 5x7 nokta yazi (yazi tipi dosyasi gerektirmez; her bilgisayarda ayni cikar) ----------
const FONT = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '10001', '11001', '10101', '10011', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '10001', '01010', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
const TR = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'ç': 'C', 'ğ': 'G', 'ı': 'I', 'ö': 'O', 'ş': 'S', 'ü': 'U', '×': 'X' };
const plain = (s) => String(s == null ? '' : s).replace(/[ÇĞİÖŞÜçğıöşü×]/g, (c) => TR[c]).toUpperCase().replace(/[^0-9A-Z#/.\- ]/g, ' ');

// ---------- Serit ----------
/**
 * Seridin tek renk (1 = siyah) noktalarini uretir.
 * @param o.digits      barkod icerigi (cift sayida rakam)
 * @param o.parts       yazi parcalari: [{ t: '#3208' }, { t: 'NATUREL', inv: true }]  (inv: siyah kutuda beyaz yazi)
 * @param o.dpi         baski cozunurlugu
 * @param o.heightMm    serit yuksekligi
 * @param o.moduleMm    en ince cizgi genisligi
 * @param o.maxWidthPx  sigmasi gereken genislik; sigmayan yazi parcalari sondan atilir, barkod da sigmazsa null doner
 */
function stripBitmap(o) {
  const dpi = Number(o.dpi) || 300;
  const px = (mm) => Math.round((mm * dpi) / 25.4);
  const m = Math.max(2, px(Number(o.moduleMm) || 0.254));   // 300 dpi'de 3 piksel: her okuyucunun okudugu olcu
  const H = Math.max(16, px(Number(o.heightMm) || 3.2));
  const s = Math.max(1, Math.floor((H - 4) / 7));          // yazi olcegi (nokta basina piksel)
  const mods = code128C(o.digits);
  const qz = 10 * m;                                        // barkodun iki yanindaki sessiz bolge
  const barsW = qz + mods.length * m + qz;
  const adv = 6 * s, gap = 3 * s;
  const partW = (p) => plain(p.t).length * adv - s + (p.inv ? 4 * s : 0);
  let parts = (o.parts || []).filter((p) => p && plain(p.t).trim());
  const width = (ps) => barsW + ps.reduce((a, p) => a + partW(p) + gap, 0) + (ps.length ? gap : 0);
  const max = Number(o.maxWidthPx) || Infinity;
  while (parts.length && width(parts) > max) parts = parts.slice(0, -1);
  if (width(parts) > max) return null;
  const W = width(parts);
  const px1 = new Uint8Array(W * H);
  const rect = (x0, y0, w, h, v) => { for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++) px1.fill(v, y * W + Math.max(0, x0), y * W + Math.min(W, x0 + w)); };
  // barkod (ustte ve altta 1 piksel beyaz kalir)
  for (let i = 0; i < mods.length; i++) if (mods[i]) rect(qz + i * m, 1, m, H - 2, 1);
  // yazi
  const th = 7 * s, ty = Math.floor((H - th) / 2);
  let x = barsW;
  for (const p of parts) {
    const t = plain(p.t);
    if (p.inv) { rect(x, Math.max(0, ty - s), partW(p), th + 2 * s, 1); x += 2 * s; }
    for (const ch of t) {
      const g = FONT[ch] || FONT[' '];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '1') rect(x + c * s, ty + r * s, s, s, p.inv ? 0 : 1);
      x += adv;
    }
    x += -s + (p.inv ? 2 * s : 0) + gap;
  }
  return { width: W, height: H, data: px1, modulePx: m, parts: parts.length };
}

// ---------- PNG (8 bit RGB, saydamlik yok) ----------
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([head, td, crc]);
}
function png(bmp, dpi = 300) {
  const { width: W, height: H, data } = bmp;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0;
    for (let x = 0; x < W; x++) { const v = data[y * W + x] ? 0 : 255; raw[p++] = v; raw[p++] = v; raw[p++] = v; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  const phys = Buffer.alloc(9); const ppm = Math.round(dpi / 0.0254); phys.writeUInt32BE(ppm, 0); phys.writeUInt32BE(ppm, 4); phys[8] = 1;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('pHYs', phys),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * Bir baskinin seridini hazirlar.
 * @param it  { order, urun, copy, size, color, k, n, tekrar, kanal }   k/n: sipariste kacinci parca / toplam parca
 *            tekrar: tekrar baski (kirik / kayip icin yeniden basildi): seride TEKRAR yazilir, kesen kisi fazla baski sanmasin
 *            kanal: siparisin geldigi pazaryeri (TRENDYOL): kargo barkodu oradan cikar, paketleyen kisi seritte gorsun
 * @returns   { code, text, bitmap } ya da null (cercevesiz urun, sigmayan serit)
 */
function makeStrip(it, opts = {}) {
  const key = colorKey(it.color);
  if (!it.order || key === 'CERCEVESIZ') return null;        // cercevesiz posterde seridi gizleyecek cerceve yok
  const code = pieceCode(it.order, it.urun, it.copy, it.size, it.color);
  if (!code) return null;
  const black = key === 'SIYAH';
  const parts = [{ t: '#' + it.order }];
  if (it.kanal) parts.push({ t: String(it.kanal), inv: true });
  if (it.tekrar) parts.push({ t: 'TEKRAR', inv: true });
  if (it.n > 1) parts.push({ t: `${it.k}/${it.n}`, inv: true });
  if (key && key !== 'RENKYOK') parts.push({ t: key, inv: !black });
  if (it.size) parts.push({ t: String(it.size) });
  const bitmap = stripBitmap({ digits: code, parts, dpi: opts.dpi, heightMm: opts.heightMm, moduleMm: opts.moduleMm, maxWidthPx: opts.maxWidthPx });
  if (!bitmap) return null;
  return { code, text: parts.slice(0, bitmap.parts).map((p) => plain(p.t)).join(' '), bitmap };
}

// Serit olculeri (guvenli araliga cekilir)
function stripDims(s) {
  s = s || {};
  const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  return { bottomMm: num(s.bottomMm, 1, 0, 10), leftMm: num(s.leftMm, 8, 0, 60), heightMm: num(s.heightMm, 3.2, 2, 8) };
}
// Bir baskiya serit basilir mi: ayar ("Tasarimlarin alt kenarina kod bas") aciksa hepsine; kapaliysa yalnizca
// pazaryeri (Trendyol) baskilarina: o baskilar kesimde ve montajda Shopify siparislerinden ayirt edilmeli.
function stripFor(s, kanal) { return (s && s.enabled) || kanal ? stripDims(s) : null; }

/**
 * Sayfalardaki baskilarin seritlerini hazirlar: serit gorselini dosyaya yazar, baskiya strip ve kod alanlarini ekler.
 * @param sheets    [{ items: [{ order, urun, copy, size, color, wMm, hMm, rotated, tekrar, card, note, name }] }]
 * @param o.cfg     print.strip ayari ({ enabled, bottomMm, leftMm, heightMm })
 * @param o.dpi     baski cozunurlugu
 * @param o.kanal   (siparisNo) => 'TRENDYOL' | ''
 * @param o.pieces  () => Map(siparisNo -> { total, index: Map('urun-kopya' -> sira) })   yalnizca serit basilacaksa cagrilir
 * @param o.dir     () => seritlerin yazilacagi klasor                                     yalnizca serit basilacaksa cagrilir
 * @param o.warn    (baski, hata) => void
 * @returns { dir, count }   dir: serit yazilmadiysa null
 */
function prepareStrips(sheets, o = {}) {
  const dpi = Number(o.dpi) || 300;
  let dir = null, count = 0, pieces = null;
  for (const s of sheets || []) for (const i of s.items || []) {
    if (i.card || i.note || !i.order) continue;   // not karti pakete girer: altina kod basilmaz
    const kanal = (o.kanal && o.kanal(i.order)) || '';
    const strip = stripFor(o.cfg, kanal);
    if (!strip) continue;
    try {
      if (!pieces) pieces = (o.pieces && o.pieces()) || new Map();
      const pc = pieces.get(Number(i.order));
      const k = (pc && pc.index.get(`${i.urun || 0}-${i.copy || 1}`)) || 1;
      const portraitW = i.rotated ? i.hMm : i.wMm;
      const st = makeStrip({ order: i.order, urun: i.urun, copy: i.copy, size: i.size, color: i.color, k, n: Math.max(k, (pc && pc.total) || 1), tekrar: !!i.tekrar, kanal },
        { dpi, heightMm: strip.heightMm, maxWidthPx: Math.floor(((portraitW - 2 * strip.leftMm) * dpi) / 25.4) });
      if (!st) continue;
      if (!dir) dir = o.dir();
      const file = path.join(dir, `kod-${++count}.png`);
      fs.writeFileSync(file, png(st.bitmap, dpi));
      i.strip = { file, leftMm: strip.leftMm, bottomMm: strip.bottomMm };
      i.kod = st.code;
    } catch (e) { if (o.warn) o.warn(i, e); }
  }
  return { dir, count };
}

// Renk karti / ekran icin barkodu SVG olarak verir (mm olculeriyle)
function barsSvg(digits, { moduleMm = 0.5, heightMm = 18 } = {}) {
  const mods = code128C(digits);
  const w = (mods.length + 20) * moduleMm;
  let rects = '', run = 0;
  for (let i = 0; i <= mods.length; i++) {
    if (mods[i]) run++;
    else if (run) { rects += `<rect x="${((i - run + 10) * moduleMm).toFixed(3)}" y="0" width="${(run * moduleMm).toFixed(3)}" height="${heightMm}"/>`; run = 0; }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(2)}mm" height="${heightMm}mm" viewBox="0 0 ${w.toFixed(3)} ${heightMm}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

module.exports = { luhnDigit, luhnOk, variantHash, pieceCode, parseCode, colorCode, colorKey, COLORS, C128, code128C, stripBitmap, png, makeStrip, stripDims, stripFor, prepareStrips, barsSvg, plain };
