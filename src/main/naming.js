'use strict';
// Dosya adlandirma: 2266-30x42-Siyah[-Urun-1][-2Adet].png
const TR = { 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O', 'ş': 's', 'Ş': 'S', 'ü': 'u', 'Ü': 'U' };

function toAscii(s) {
  return String(s || '')
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR[c])
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toTitle(key) {
  return key.split('-').filter(Boolean).map((p) => p[0] + p.slice(1).toLowerCase()).join('');
}

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s*[xX×*]\s*(\d+(?:[.,]\d+)?)/;

function sizeAndColor(variantTitle, colorWords) {
  const opts = String(variantTitle || '').split(/\s*\/\s*/).filter(Boolean);
  let size = null, color = null;
  const rest = [];
  for (const o of opts) {
    const m = !size && o.match(SIZE_RE);
    if (m) size = `${m[1]}x${m[2]}`.replace(/,/g, '.');
    else rest.push(o);
  }
  for (const o of rest) if (toAscii(o).includes('CERCEVESIZ')) color = 'CERCEVESIZ';
  if (!color) {
    const words = (colorWords || []).map(toAscii);
    outer: for (const o of rest) {
      const v = toAscii(o);
      for (const w of words) if (new RegExp(`(^|-)${w}($|-)`).test(v)) { color = v; break outer; }
    }
  }
  if (!color && rest.length) color = toAscii(rest[rest.length - 1]);
  return { size: size || 'EbatYok', color: toTitle(color || 'RENK-YOK') };
}

function buildName(orderNo, item, index, total) {
  let n = `${orderNo}-${item.size}-${item.color}`;
  if (total > 1) n += `-Urun-${index}`;
  if (item.qty > 1) n += `-${item.qty}Adet`;
  return n;
}

// Dosya adini cozer
const NAME_RE = /^(\d+)-(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)-(.+?)(?:-Urun-(\d+))?(?:-(\d+)Adet)?(?:-Kopya\d+)?\.(png|jpe?g|tiff?|psd)$/i;
function parseName(fileName) {
  const m = fileName.match(NAME_RE);
  if (!m) return null;
  return {
    order: parseInt(m[1], 10), wCm: parseFloat(m[2]), hCm: parseFloat(m[3]), size: `${m[2]}x${m[3]}`,
    color: m[4], urun: m[5] ? parseInt(m[5], 10) : 0, qty: m[6] ? parseInt(m[6], 10) : 1,
  };
}

// Not karti: musterinin notundan uretilen kart (10x10 cm). Dosyasi 2266-10x10-NotKarti.png; siparisin bir "urunu" degildir
// (parca sayisina, cerceve rengine, baski alti koduna girmez) ama baski dosyasi gibi dizilir ve basilir.
// 1.21'e kadar kart 10x15 cm idi: o adla kaydedilmis kartlar (sirada, dizilmis ya da basilmis) kart olarak taninmaya
// devam eder ve kendi ebadinda basilir (ebat dosya adindan okunur).
const NOTE_TAG = 'NotKarti', NOTE_SIZE = '10x10', NOTE_SIZES_OLD = ['10x15'];
const noteName = (orderNo, size = NOTE_SIZE) => `${Number(orderNo)}-${size}-${NOTE_TAG}.png`;
const noteNames = (orderNo) => [NOTE_SIZE, ...NOTE_SIZES_OLD].map((sz) => noteName(orderNo, sz));   // guncel ebat once
const isNote = (x) => String((x && typeof x === 'object' ? x.color : x) || '').toLowerCase() === 'notkarti';
const isNoteName = (fileName) => isNote(parseName(String(fileName || '')));

// "Numarayla indir" kutusuna yazilanlar: "3215" butun siparis, "3215-2" yalnizca 2. tasarim (dosya adindaki Urun-2).
// Tireden (ya da egik cizgiden) sonraki sayi 1..MAX_PIECE arasindaysa tasarim sirasidir; degilse ayri bir siparis
// numarasidir ("3155-3215" eskiden oldugu gibi iki siparis). Ayni siparis hem butun hem tek tasarim olarak yazildiysa
// butunu gecerlidir. Sonuc yazilis sirasiyla doner: [{ no, only: null | [1 tabanli, sirali tasarim siralari] }]
const MAX_PIECE = 30;
function parseOrderRefs(text) {
  const by = new Map();
  const add = (no, k) => {
    if (!(Number.isInteger(no) && no > 0)) return;
    if (!by.has(no)) by.set(no, k ? new Set([k]) : null);
    else if (!k) by.set(no, null);
    else if (by.get(no)) by.get(no).add(k);
  };
  for (const m of String(text == null ? '' : text).matchAll(/(\d+)(?:\s*[-/]\s*(\d+))?/g)) {
    const a = Number(m[1]), b = m[2] == null ? null : Number(m[2]);
    if (b == null) add(a, 0);
    else if (b >= 1 && b <= MAX_PIECE) add(a, b);
    else { add(a, 0); add(b, 0); }
  }
  return [...by].map(([no, set]) => ({ no, only: set ? [...set].sort((x, y) => x - y) : null }));
}
// Sirasi yazilan tasarimlar siparistekilerle karsilastirilir: pick = indirilecek tasarimlarin 0 tabanli yerleri
// (null: butun siparis), bad = sipariste olmayan siralar
function pickPieces(only, count) {
  if (!only || !only.length) return { pick: null, bad: [] };
  const bad = only.filter((k) => !(k >= 1 && k <= count)), ok = only.filter((k) => k >= 1 && k <= count);
  return { pick: bad.length || ok.length >= count ? null : ok.map((k) => k - 1), bad };
}

module.exports = { toAscii, toTitle, sizeAndColor, buildName, parseName, NAME_RE, NOTE_TAG, NOTE_SIZE, NOTE_SIZES_OLD, noteName, noteNames, isNote, isNoteName, parseOrderRefs, pickPieces, MAX_PIECE };
