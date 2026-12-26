'use strict';
// ZPL (Zebra etiket dili) -> PNG. Trendyol hazir kargo etiketini yalnizca ZPL olarak verir; etiket yazicisi ZPL bilmese de
// basilabilsin diye etiket programin icinde resme cevrilir ve diger kargo fisleri gibi yazdirilir. Internete cikmaz:
// cizimi zebrash (Go, WebAssembly) yapar; "zpl-renderer-js" paketinin dis-WASM surumu kullanilir.
// Electron'a bagli degildir (test edilebilir).
const fs = require('fs');

const DPMM = 8;   // etiketler 203 dpi (8 nokta / mm) icin yazilir
let engineP = null;
function engine() {
  if (!engineP) {
    engineP = (async () => {
      const R = require('zpl-renderer-js/external');
      await R.init({ wasmBytes: fs.readFileSync(require.resolve('zpl-renderer-js/wasm')) });
      return R;
    })();
    engineP.catch(() => { engineP = null; });   // yuklenemediyse sonraki denemede yeniden denensin
  }
  return engineP;
}

// Etiket alani: ^PW (genislik, nokta) ve ^LL (boy, nokta). Yazilmamissa 100 x 150 mm cizilir; bos kenari onizleme kirpar.
function sizeOf(zpl) {
  const num = (re) => { const m = String(zpl).match(re); return m ? Number(m[1]) : 0; };
  const pw = num(/\^PW(\d{2,5})/i), ll = num(/\^LL(\d{2,5})/i);
  const clamp = (v, lo, hi, def) => (v ? Math.min(hi, Math.max(lo, v)) : def);
  return { wMm: clamp(pw / DPMM, 40, 220, 100), hMm: clamp(ll / DPMM, 30, 320, 150) };
}

// Cizimde kullanilan olceklenebilir yazi tipinde (font 0) "ğ" ve "Ğ" yok, yerlerine bos kutu cikiyor: g / G yazilir.
// Yalnizca resme cevirirken yapilir; barkod ve karekod verisi rakam oldugu icin etkilenmez. (^FH ile onaltilik yazilmis hali de: _C4_9F)
function patch(zpl) {
  return String(zpl).replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
    .replace(/([_\\])C4\1(9F|9E)/gi, (_m, _i, lo) => (lo.toUpperCase() === '9F' ? 'g' : 'G'));
}

// zpls: ZPL metinleri. Donus: [{ png (base64), wMm, hMm }] — bir metinde birden fazla etiket (^XA..^XZ) olabilir.
async function render(zpls) {
  const R = await engine();
  const out = [];
  for (const z of Array.isArray(zpls) ? zpls : [zpls]) {
    const src = String(z || '');
    if (!/\^XA/i.test(src) || !/\^XZ/i.test(src)) throw new Error('Etiket ZPL biçiminde değil');
    const { wMm, hMm } = sizeOf(src);
    const pngs = await R.zplToBase64MultipleAsync(patch(src), wMm, hMm, DPMM);
    for (const png of pngs || []) if (png) out.push({ png, wMm, hMm });
  }
  if (!out.length) throw new Error('Etiket çizilemedi');
  return out;
}

module.exports = { render, sizeOf, patch, DPMM };
