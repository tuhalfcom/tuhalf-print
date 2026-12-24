'use strict';
// Not karti: musterinin notundan cerceveli, sik bir kart (10 x 10 cm). Baski dosyasi olarak kaydedilir, sayfadaki bos
// araliga dizilir; cevresindeki ince konturdan kesilip pakete konur. Cerceve bir futbol sahasinin cizgileridir: kenar
// cizgisi, kose yaylari ve orta yuvarlak. Yazi karta sigacak en buyuk boyda, ortali dizilir.
// (1.21'e kadar kart 10 x 15 cm idi. Kare kart dondurulmeden her bosluga girer; olculer asagidaki sabitlerdedir.)
(function () {
  const W = 100, H = 100;                        // kart (mm)
  const DPI = 300;
  const INK = '#161616', SOFT = '#9a9a9a';
  const CUT = '#707070', CUT_MM = 0.25;          // kesim konturu: kartin dis kenarinda ince, gorunur cizgi
  const SERIF = '"Not Karti"', SANS = '"Plex", sans-serif';
  const BOX = { x: 15.5, y: 26.6, w: 69, h: 47.6 };   // yazi alani (mm)
  const TOP = 17.2, BOT = 81.4, SIGN = 87.9;     // orta yuvarlak, penalti noktasi, imza (mm, ustten)
  const PT = 25.4 / 72;                          // 1 punto kac mm
  const MAX_PT = 24, MIN_PT = 10.5, LEAD = 1.27, PARA = 0.5;
  const MAX_CHARS = 450;

  const clean = (t) => String(t || '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  // Bir paragrafi verilen genislige sigdirir; sigmayan tek kelime harf harf bolunur
  function greedy(ctx, words, maxW) {
    const lines = [];
    let cur = '';
    for (let w of words) {
      while (ctx.measureText(w).width > maxW && w.length > 1) {
        let n = w.length - 1;
        while (n > 1 && ctx.measureText((cur ? cur + ' ' : '') + w.slice(0, n)).width > maxW) n--;
        if (cur && ctx.measureText(cur + ' ' + w.slice(0, n)).width > maxW) { lines.push(cur); cur = ''; continue; }
        lines.push((cur ? cur + ' ' : '') + w.slice(0, n)); cur = ''; w = w.slice(n);
      }
      const t = cur ? cur + ' ' + w : w;
      if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  // Ortali yazida satirlar dengeli dursun: ayni satir sayisini veren en dar genislik
  function balanced(ctx, para, maxW) {
    const words = para.split(' ').filter(Boolean);
    const base = greedy(ctx, words, maxW);
    if (base.length < 2) return base;
    let lo = maxW * 0.45, hi = maxW, best = base;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2, l = greedy(ctx, words, mid);
      if (l.length === base.length) { best = l; hi = mid; } else lo = mid;
    }
    return best;
  }
  // Karta sigan en buyuk punto. over: en kucuk puntoda da sigmiyor
  function layout(ctx, text, s) {
    const paras = clean(text).split('\n');
    let last = null;
    for (let pt = MAX_PT; pt >= MIN_PT - 1e-6; pt -= 0.5) {
      ctx.font = `italic 500 ${pt * PT * s}px ${SERIF}`;
      const lh = pt * PT * LEAD * s, rows = [];
      let h = 0, wide = 0;
      paras.forEach((p, i) => {
        if (!p) { rows.push(null); h += lh * PARA; return; }
        for (const l of balanced(ctx, p, BOX.w * s)) { rows.push(l); h += lh; wide = Math.max(wide, ctx.measureText(l).width); }
        if (i < paras.length - 1 && paras[i + 1]) h += 0;
      });
      last = { pt, lh, rows, h, over: h > BOX.h * s + 0.5 || wide > BOX.w * s + 0.5 };
      if (!last.over) return last;
    }
    return last;
  }

  /**
   * Karti cizer.
   * @param canvas   hedef
   * @param o        { text, no }
   * @param pxPerMm  olcek (baski icin DPI / 25.4)
   * @returns { pt, over, lines }
   */
  function draw(canvas, o, pxPerMm) {
    const s = pxPerMm || DPI / 25.4;
    canvas.width = Math.round(W * s); canvas.height = Math.round(H * s);
    const c = canvas.getContext('2d');
    const mm = (v) => v * s;
    c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
    // Kesim konturu: kartin dis kenari. Beyaz kagitta nereden kesilecegi belli olsun diye gorunur bir gri; cizgi
    // butunuyle kartin icinde kalir (tam piksel), kenardan tasmaz.
    c.strokeStyle = CUT; c.lineWidth = Math.max(1, Math.round(mm(CUT_MM)));
    c.strokeRect(c.lineWidth / 2, c.lineWidth / 2, canvas.width - c.lineWidth, canvas.height - c.lineWidth);
    // Saha cizgileri: kenar cizgisi + kose yaylari
    const m = 7, r = 4.6, x0 = mm(m), y0 = mm(m), x1 = mm(W - m), y1 = mm(H - m);
    c.strokeStyle = INK; c.lineWidth = Math.max(1, mm(0.26)); c.lineCap = 'butt';
    c.strokeRect(x0, y0, x1 - x0, y1 - y0);
    for (const [cx, cy, a] of [[x0, y0, 0], [x1, y0, Math.PI / 2], [x1, y1, Math.PI], [x0, y1, Math.PI * 1.5]]) { c.beginPath(); c.arc(cx, cy, mm(r), a, a + Math.PI / 2); c.stroke(); }
    // Orta cizgi + orta yuvarlak (ustte), penalti noktasi (altta)
    const cx = mm(W / 2), top = mm(TOP), bot = mm(BOT);
    c.beginPath(); c.moveTo(cx - mm(17), top); c.lineTo(cx + mm(17), top); c.stroke();
    c.beginPath(); c.arc(cx, top, mm(3.1), 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.stroke();
    c.beginPath(); c.moveTo(cx - mm(3.1), top); c.lineTo(cx + mm(3.1), top); c.stroke();
    c.fillStyle = INK; c.beginPath(); c.arc(cx, top, mm(0.42), 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(cx - mm(7), bot); c.lineTo(cx - mm(1.6), bot); c.moveTo(cx + mm(1.6), bot); c.lineTo(cx + mm(7), bot); c.stroke();
    c.beginPath(); c.arc(cx, bot, mm(0.42), 0, Math.PI * 2); c.fill();
    // Yazi
    const L = layout(c, o.text, s);
    c.font = `italic 500 ${L.pt * PT * s}px ${SERIF}`;
    c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.save();
    c.beginPath(); c.rect(mm(BOX.x - 2), mm(BOX.y - 2), mm(BOX.w + 4), mm(BOX.h + 4)); c.clip();
    let y = mm(BOX.y) + Math.max(0, (mm(BOX.h) - L.h) / 2) + L.lh * 0.78;
    for (const row of L.rows) { if (row === null) { y += L.lh * PARA; continue; } c.fillText(row, cx, y); y += L.lh; }
    c.restore();
    // Imza: tuhalf
    c.font = `600 ${6.4 * PT * s}px ${SANS}`; c.fillStyle = INK;
    try { c.letterSpacing = `${mm(0.62)}px`; } catch (e) { /* eski surum */ }
    c.fillText('TUHALF', cx + mm(0.31), mm(SIGN));
    try { c.letterSpacing = '0px'; } catch (e) { /* */ }
    // Siparis numarasi: paketle eslesmesi icin, cercevenin disinda kucuk
    if (o.no) { c.font = `500 ${5.4 * PT * s}px ${SANS}`; c.fillStyle = SOFT; c.textAlign = 'right'; c.fillText('#' + o.no, mm(W - m), mm(H - 2.6)); }
    return { pt: L.pt, over: L.over, lines: L.rows.filter((x) => x !== null).length };
  }

  // Yazi tipleri yuklenmeden cizilirse baska bir tiple cizilir: once bunu bekleyin
  const ready = () => Promise.all([document.fonts.load(`italic 500 40px ${SERIF}`, 'ğüşıöçĞÜŞİÖÇ abc'), document.fonts.load('600 12px "Plex"', 'TUHALF #1')]).then(() => document.fonts.ready);
  // Baski dosyasi: 300 dpi PNG (10 x 10 cm = 1181 x 1181 px)
  async function png(o) {
    await ready();
    const cv = document.createElement('canvas');
    const info = draw(cv, o, DPI / 25.4);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    return { info, bytes: new Uint8Array(await blob.arrayBuffer()), width: cv.width, height: cv.height };
  }
  window.NoteCard = { draw, png, ready, clean, W, H, DPI, MAX_CHARS, SIZE: '10x10' };
})();
