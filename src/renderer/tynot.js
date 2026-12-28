'use strict';
// Trendyol "Kişiselleştirme Notu"ndan isim ve numara cikarma. Not, satici panelinde Müşteri Soruları › Sipariş Soruları ›
// "Kişiselleştirilebilir Ürün Talebi" yazismasinda durur; musteri serbest yazar. Yalnizca acik bicimler okunur:
//   "isim:Kaan numara:7" · "İSİM: MEHMET ALİ / NUMARA: 10" · "numara 45 isim Efe" · "isim Kaan 7 numara"   (anahtar sozcuklu)
//   "Poyraz 04" · "04 Poyraz" · "POYRAZ - 4"                                                                  (yalnizca isim + numara)
// Birden fazla isim ya da numara gecen notlar (baba - cocuk tasarimlari, atki yazisi...) okunmaz: alanlari personel doldurur.
// Tarayicida window.TyNot, testte module.exports.
(function (root) {
  const L = 'a-zçğöşüâîû';   // katlanmis (kucuk harfli) metindeki harfler
  // Turkce buyuk-kucuk harf: İ, I, ı -> i. Uzunluk degismez: katlanmis metindeki konumlar asil metinle aynidir.
  const fold = (s) => Array.from(String(s == null ? '' : s)).map((c) => {
    if (c === 'İ' || c === 'I' || c === 'ı') return 'i';
    const l = c.toLowerCase();
    return l.length === c.length ? l : c;
  }).join('');
  const NUM_KEY = '(?:forma\\s*)?(?:sirt\\s*)?(?:numara(?:si)?|no|nu|nr|sayi)';
  const NAME_KEY = '(?:isim|ismi|ad\\s+soyad|adi|ad|name)';
  // nezaket / dolgu sozcukleri: notun ya da ismin sonundan atilir
  const FILLER = '(?:olsun|olacak|yazilsin|yazilacak|yazin|yazar\\s*misiniz|lütfen|lutfen|teşekkürler|tesekkurler|teşekkür\\s+ederim|teşekkür\\s+ederiz|tşk|tsk|sağolun|sagolun)';
  // baba - cocuk gibi birden fazla kisilik tasarimlari ya da baska bir seyi anlatan notlar: yalin bicim sayilmaz
  const ROLE = new RegExp(`(^|[^${L}])(baba|anne|cocuk|çocuk|kiz|kız|kizim|oglum|oğlum|esim|eşim|kardes|kardeş|atki|kupa|adet|beden|kargo|hediye|fatura|renk|cerceve|çerçeve)([^${L}]|$)`);
  // isim olamayacak sozcukler (anahtarsiz isim ararken)
  const STOP = new RegExp(`(^|[^${L}])(forma|arka|arkasi|arkasina|sirt|sirtina|yazi|yazisi|tablo|poster|icin|için|ve|ile|bir|bu|su|şu)([^${L}]|$)`);
  const stripFiller = (f) => { let end = f.length; for (;;) { const m = f.slice(0, end).match(new RegExp(`(?:^|[\\s,.;:!\\-–]+)${FILLER}[\\s.!,;]*$`)); if (!m) break; end = m.index; } return end; };

  function cleanName(src, f, start, end) {
    end = start + stripFiller(f.slice(start, end));
    let s = src.slice(start, end).replace(/\s+/g, ' ').trim().replace(/^["'“”‘’(]+|["'“”‘’).,;:!\-–\s]+$/g, '').trim();
    if (!s || s.length > 30 || /\d/.test(s) || !new RegExp(`[${L}]`).test(fold(s)) || s.split(' ').length > 4) return '';
    return s;
  }

  /**
   * @returns { name, number, kind: 'anahtar' | 'yalin' } ya da null (okunamadi / birden fazla isim ya da numara var)
   */
  function parse(text) {
    const src = String(text == null ? '' : text).replace(/\r/g, '').slice(0, 300);
    const f = fold(src);
    if (!f.trim()) return null;
    // numaralar: "numara 7" ve "7 numara"
    const nums = [];
    const add = (start, end, value) => { if (!nums.some((n) => start < n.end && n.start < end)) nums.push({ start, end, value }); };
    let m;
    const reA = new RegExp(`(^|[^${L}0-9])(${NUM_KEY})(?![${L}])\\s*[:=.\\-–]?\\s*(\\d{1,3})(?![0-9])`, 'g');
    while ((m = reA.exec(f))) add(m.index + m[1].length, m.index + m[0].length, m[3]);
    const reB = new RegExp(`(^|[^0-9${L}])(\\d{1,3})\\s*(?:\\.|'|’)?\\s*(?:${NUM_KEY})(?![${L}])`, 'g');
    while ((m = reB.exec(f))) add(m.index + m[1].length, m.index + m[0].length, m[2]);
    // isim anahtarlari
    const names = [];
    const reN = new RegExp(`(^|[^${L}0-9])(${NAME_KEY})(?![${L}])\\s*[:=.\\-–]?\\s*`, 'g');
    while ((m = reN.exec(f))) names.push({ start: m.index + m[1].length, end: m.index + m[0].length });
    if (nums.length > 1 || names.length > 1) return null;
    if (nums.length || names.length) {
      let name = '';
      if (names.length) {
        const from = names[0].end;
        let to = f.length;
        const delim = f.slice(from).search(/[\n;,|/]/);
        if (delim >= 0) to = Math.min(to, from + delim);
        if (nums.length && nums[0].start >= from) to = Math.min(to, nums[0].start);
        name = cleanName(src, f, from, to);
      } else if (nums.length) {
        // "Kaan numara 7" / "7 numara Kaan": isim anahtari yok; numaranin yalnizca bir yaninda, en fazla iki sozcuklu bir ad varsa alinir
        const before = [0, nums[0].start], after = [nums[0].end, f.length];
        const has = ([x, y]) => new RegExp(`[${L}]`).test(f.slice(x, x + stripFiller(f.slice(x, y))));
        const side = has(before) && !has(after) ? before : has(after) && !has(before) ? after : null;
        if (side && !ROLE.test(f) && !STOP.test(f.slice(side[0], side[1]))) { const c = cleanName(src, f, side[0], side[1]); if (c && c.split(' ').length <= 2) name = c; }
      }
      const number = nums.length ? nums[0].value : '';
      return name || number ? { name, number, kind: 'anahtar' } : null;
    }
    // yalin bicim: notun tamami "isim numara" ya da "numara isim"
    if (ROLE.test(f)) return null;
    const g = f.slice(0, stripFiller(f));
    const NAME = `[${L}][${L} .'’\\-]{0,29}?`;
    let a = g.match(new RegExp(`^\\s*(${NAME})\\s*[\\-–,:/]?\\s*(\\d{1,3})\\s*[.!]?\\s*$`));
    let span = null, digits = '';
    if (a) { const at = g.indexOf(a[1]); span = [at, at + a[1].length]; digits = a[2]; }
    else {
      a = g.match(new RegExp(`^\\s*(\\d{1,3})\\s*[\\-–,:/]?\\s*(${NAME})\\s*[.!]?\\s*$`));
      if (a) { const at = g.lastIndexOf(a[2]); span = [at, at + a[2].length]; digits = a[1]; }
    }
    if (!span) return null;
    const bare = cleanName(src, f, span[0], span[1]);
    return bare ? { name: bare, number: digits, kind: 'yalin' } : null;
  }

  // Sablon alaninin etiketi: 'name' (isim yazilir), 'number' (numara yazilir) ya da ''
  function labelKind(label) {
    const f = fold(label);
    // ek almis halleri de tanir ("numarasını yazın", "isminizi yazın", "adınızı yazın"); "isimli", "adet", "adres" isim / numara degildir
    if (new RegExp(`(^|[^${L}])(numara(si|sini|n|ni|niz|nizi|yi)?|no|number|sayi)([^${L}]|$)`).test(f)) return 'number';
    if (new RegExp(`(^|[^${L}])((isim|ismi)(n|ni|niz|nizi|ler|leri|lerini)?|ad\\s+soyad|ad(i|in|ini|iniz|inizi)?|name)([^${L}]|$)`).test(f)) return 'name';
    return '';
  }

  const api = { parse, labelKind, fold };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TyNot = api;
})(typeof window !== 'undefined' ? window : globalThis);
