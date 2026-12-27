'use strict';
// A4 etiket kagidi: 6'li, 99,1 x 93,1 mm (Tanex TW-2006, Avery L7166 ve uyumlulari). 2 sutun x 3 satir.
// Kenar bosluklari: sol / sag 4,65 mm, ust / alt 8,85 mm; sutunlar arasi 2,5 mm, satirlar bitisik.
// Termal etiket yazicisi yokken kargo fisleri bu kagida murekkep puskurtmeli / lazer yaziciyla yazdirilir:
// fisler gozlere sirayla (soldan saga, yukaridan asagi) yerlesir; yarim kalan sayfa sonraki fiste kaldigi gozden devam eder.
// Tarayicida window.EtiketSayfa, testte module.exports.
(function (root) {
  const S = { pageW: 210, pageH: 297, cols: 2, rows: 3, w: 99.1, h: 93.1, left: 4.65, top: 8.85, pitchX: 101.6, pitchY: 93.1, inset: 3 };
  const N = S.cols * S.rows;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  // Kaydirma (mm): yazici kagidi birkac mm kacik aliyorsa duzeltmek icin; en fazla ±5 mm, 0,1 mm adim
  const shift = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.max(-5, Math.min(5, Math.round(n * 10) / 10)) : 0; };
  // Baslangic gozu: 0..5
  const pos = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? ((n % N) + N) % N : 0; };
  // i. gozun sol ust kosesi (mm, sayfanin sol ustune gore)
  function cell(i, dx, dy) {
    const k = pos(i), c = k % S.cols, r = Math.floor(k / S.cols);
    return { x: r3(S.left + c * S.pitchX + shift(dx)), y: r3(S.top + r * S.pitchY + shift(dy)) };
  }
  // count fis, start gozunden baslayarak yerlesir. Donus: { places: [{ page, cell }], pages, next (sonraki bos goz) }
  function layout(count, start) {
    const places = [];
    let p = pos(start), page = 0;
    const n = Math.max(0, Math.floor(Number(count)) || 0);
    for (let k = 0; k < n; k++) { places.push({ page, cell: p }); p++; if (p === N) { p = 0; page++; } }
    return { places, pages: n ? places[n - 1].page + 1 : 0, next: p };
  }
  const HEAD = '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:210mm 297mm;margin:0}*{margin:0;padding:0;box-sizing:border-box}html,body{background:#fff}'
    + '.pg{position:relative;width:210mm;height:296mm;overflow:hidden;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'
    + `.c{position:absolute;width:${S.w}mm;height:${S.h}mm;padding:${S.inset}mm}`;
  const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  // Yazdirilacak A4 sayfa(lar)i: her fis kendi gozunun icine, kenarlardan 3 mm iceride, oranini koruyarak sigdirilir
  function sheetHtml(srcs, o) {
    o = o || {};
    const lay = layout((srcs || []).length, o.pos);
    const pages = [];
    for (let p = 0; p < lay.pages; p++) {
      pages.push('<div class="pg">' + lay.places.map((pl, k) => {
        if (pl.page !== p) return '';
        const c = cell(pl.cell, o.dx, o.dy);
        return `<div class="c" data-cell="${pl.cell + 1}" style="left:${c.x}mm;top:${c.y}mm"><img src="${attr(srcs[k])}"></div>`;
      }).join('') + '</div>');
    }
    return HEAD + '.c img{display:block;width:100%;height:100%;object-fit:contain;object-position:center}</style></head><body>' + pages.join('') + '</body></html>';
  }
  // Hizalama sayfasi: alti gozun cercevesi. Duz A4 kagida yazdirilir, etiket sayfasinin ustune konup isiga tutulur.
  function alignHtml(o) {
    o = o || {};
    const tr = (v) => String(shift(v)).replace('.', ',');
    let cells = '';
    for (let i = 0; i < N; i++) {
      const c = cell(i, o.dx, o.dy);
      cells += `<div class="c" data-cell="${i + 1}" style="left:${c.x}mm;top:${c.y}mm"><div class="in"><b>${i + 1}</b>${i === 0
        ? `<span>Hizalama sayfası. Bu kâğıdı boş bir etiket sayfasının üstüne koyup ışığa tutun: düz çizgiler etiketlerin kenarına gelmeli. Fişler kesikli çizginin içine yazdırılır.</span><span>Çizgiler sağa kaçıksa “Sağa kaydır”ı, aşağı kaçıksa “Aşağı kaydır”ı kaçıklık kadar azaltın (sola / yukarı kaçıksa artırın) ve yeniden yazdırın.</span><span>Şu anki kaydırma: sağa ${tr(o.dx)} mm, aşağı ${tr(o.dy)} mm</span>`
        : ''}</div></div>`;
    }
    return HEAD + '.c{padding:0;border:0.25mm solid #000;border-radius:2mm}.in{position:absolute;inset:' + S.inset + 'mm;border:0.15mm dashed #777;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2.5mm;font-family:Arial,sans-serif;text-align:center;padding:5mm}'
      + '.in b{font-size:16mm;line-height:1}.in span{font-size:3.2mm;line-height:1.35}</style></head><body><div class="pg">' + cells + '</div></body></html>';
  }
  const api = { S, N, shift, pos, cell, layout, sheetHtml, alignHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EtiketSayfa = api;
})(typeof window !== 'undefined' ? window : globalThis);
