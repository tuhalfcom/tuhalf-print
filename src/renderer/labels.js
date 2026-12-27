'use strict';
/* Kargo fisi onizleme: Geliver PDF etiketlerini resme cevirir, DHL fislerini oldugu gibi gosterir,
   secilen yaziciya 100x100 mm basar. Termal etiket yazicisi yokken "A4 etiket kagidi" secilir: fisler 6'li A4 etiket
   sayfasinin gozlerine sirayla yerlesir (etiketsayfa.js), yarim kalan sayfa kaldigi gozden devam eder. */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
let JOB = null;
const PAGES = []; // { src, wMm, hMm, key }
let HTMLJOB = null; // { html, keys, count, title }
let TILES = '';     // 100x100 onizleme: fis kutulari
let SAVED_PAPER = '100';   // bu bilgisayarda en son kullanilan kagit
const ES = window.EtiketSayfa;
// A4 etiket kagidi: pos = yazdirmanin baslayacagi goz (0-5); touched = personel gozu kendi secti (secmediyse kayitli siradaki goz kullanilir)
const A4 = { pos: 0, touched: false };
let HPAGES = null;  // HTML fisin (kapida odeme, deneme fisi, renk kartlari) A4 icin resme cevrilmis sayfalari (Promise)
const isA4 = () => $('#paper').value === 'a4x6';

function msg(html, cls = '') { $('#msgs').insertAdjacentHTML('beforeend', `<div class="msg ${cls}">${html}</div>`); }
function b64ToBytes(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

// Fisin etrafindaki bos beyaz alani kirp (Geliver fisleri 100x130/150 gelir, alti genelde bos).
// Boylece 100x100 etikete sigdirilirken icerik olabildigince buyuk basilir.
function trimCanvas(c, pxPerMm, exact) {
  const { width: W, height: H } = c;
  const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  const dark = (x, y) => { const i = (y * W + x) * 4; return d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235; };
  let top = 0, bot = H - 1, left = 0, right = W - 1;
  const rowHas = (y) => { for (let x = 0; x < W; x += 2) if (dark(x, y)) return true; return false; };
  const colHas = (x) => { for (let y = top; y <= bot; y += 2) if (dark(x, y)) return true; return false; };
  while (top < bot && !rowHas(top)) top++;
  while (bot > top && !rowHas(bot)) bot--;
  while (left < right && !colHas(left)) left++;
  while (right > left && !colHas(right)) right--;
  // Dinamik etiket zaten 100x100: kirpilmaz; bos sayfa etiket harcamasin diye atlanir
  if (exact) return top >= bot ? null : { canvas: c, wMm: W / pxPerMm, hMm: H / pxPerMm };
  const pad = Math.round(1.5 * pxPerMm);
  top = Math.max(0, top - pad); left = Math.max(0, left - pad); bot = Math.min(H - 1, bot + pad); right = Math.min(W - 1, right + pad);
  const w = right - left + 1, h = bot - top + 1;
  if (w < 20 || h < 20) return { canvas: c, wMm: W / pxPerMm, hMm: H / pxPerMm };
  const o = document.createElement('canvas'); o.width = w; o.height = h;
  const x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(c, left, top, w, h, 0, 0, w, h);
  return { canvas: o, wMm: w / pxPerMm, hMm: h / pxPerMm };
}

async function renderPdf(item) {
  const doc = await pdfjsLib.getDocument({ data: b64ToBytes(item.pdf) }).promise;
  const out = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const wMm = v1.width * 25.4 / 72, hMm = v1.height * 25.4 / 72;
    const scale = (wMm / 25.4 * 300) / v1.width; // ~300 dpi
    const v = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: v }).promise;
    const t = trimCanvas(c, c.width / wMm, item.exact);
    if (!t) continue;
    const src = t.canvas.toDataURL('image/png');
    out.push({ src, full: t.canvas === c ? src : c.toDataURL('image/png'), wMm, hMm, cwMm: t.wMm, chMm: t.hMm, key: n === 1 ? item.key : null, title: item.title + (doc.numPages > 1 ? ` (${n}/${doc.numPages})` : '') });
  }
  return out;
}

// Hazir resim (Trendyol'un ZPL etiketi programda resme cevrilir). Etiket 100x100 ise oldugu gibi (1:1) basilir;
// olcusu bilinmiyorsa bos kenari kirpilir ve 100x100'e sigdirilir.
async function renderPng(item) {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('etiket resmi okunamadı')); img.src = 'data:image/png;base64,' + item.png; });
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0);
  const wMm = item.wMm || 100, hMm = item.hMm || (wMm * c.height) / c.width;
  const exact = Math.abs(wMm - 100) < 2 && Math.abs(hMm - 100) < 2;
  const t = trimCanvas(c, c.width / wMm, exact);
  if (!t) throw new Error('etiket boş geldi');
  const src = t.canvas.toDataURL('image/png');
  const size = exact ? { wMm, hMm } : { wMm: Math.round(t.wMm), hMm: Math.round(t.hMm) };   // olcusuz etikette kirpilmis icerik etiketin kendisi sayilir
  return [{ src, full: src, ...size, cwMm: t.wMm, chMm: t.hMm, key: item.key, title: item.title }];
}

// Kagit: '100' = 100x100 kagida sigdir, 'own' = fisin kendi olcusu
function paperSize() {
  const p = PAGES[0];
  return $('#paper').value === 'own' ? { w: p.wMm, h: p.hMm } : { w: 100, h: 100 };
}
function printHtmlFromPages(pages) {
  const { w, h } = paperSize();
  const own = $('#paper').value === 'own';
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${w}mm ${h}mm;margin:0}*{margin:0;padding:0}html,body{background:#fff}
img{display:block;width:${w}mm;height:${h}mm;object-fit:contain;object-position:center;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pages.map((p) => `<img src="${own ? (p.full || p.src) : p.src}">`).join('')}</body></html>`;
}

// A4 sayfaya yerlesecek fis resimleri: PDF / resim fisler hazirdir; HTML fis bir kez PDF'e, oradan resme cevrilir
function a4Pages() {
  if (PAGES.length) return Promise.resolve(PAGES);
  if (!HTMLJOB) return Promise.resolve([]);
  if (HPAGES) return HPAGES;
  const p = (async () => {
    const r = await window.lapi.htmlPdf({ html: HTMLJOB.html, printer: $('#printer').value });
    if (!r || r.error || !r.pdf) throw new Error((r && r.error) || 'fiş hazırlanamadı');
    const pages = await renderPdf({ pdf: r.pdf, exact: true, key: null, title: HTMLJOB.title || 'Fiş' });
    if (!pages.length) throw new Error('fiş boş geldi');
    // her sayfa bir siparisin fisiyse gozun altinda siparis numarasi gorunsun
    if (HTMLJOB.keys.length === pages.length) pages.forEach((pg, i) => { pg.title = '#' + String(HTMLJOB.keys[i]).split(':').pop(); });
    return pages;
  })();
  HPAGES = p;
  p.catch(() => { if (HPAGES === p) HPAGES = null; });   // hazirlanamadiysa sonraki denemede yeniden istenir
  return p;
}
// Kac numarali gozler: "3. göz", "1–3. gözler", birden fazla sayfada "4. gözden başlayarak 2 sayfa"
function a4Cells(a) {
  if (a.pages > 1) return `${a.start + 1}. gözden başlayarak ${a.pages} sayfa`;
  return a.count > 1 ? `${a.start + 1}–${a.start + a.count}. gözler` : `${a.start + 1}. göz`;
}

async function doPrint(silent) {
  const printer = $('#printer').value;
  const btns = [$('#btnPrint'), $('#btnDialog')]; btns.forEach((b) => { b.disabled = true; });
  $('#btnPrint').textContent = 'Gönderiliyor…';
  const paper = $('#paper').value;
  let r;
  try {
    if (paper === 'a4x6') {
      const pages = await a4Pages();
      r = await window.lapi.print({ printer, paper, srcs: pages.map((p) => p.src), pos: A4.touched ? A4.pos : null, keys: HTMLJOB ? HTMLJOB.keys : pages.map((p) => p.key).filter(Boolean), count: pages.length, silent });
    } else if (HTMLJOB) {
      // kagit yalnizca A4'ten donulurken kaydedilir (kayitli "fisin kendi olcusu" secimi bu fis yuzunden degismesin)
      r = await window.lapi.print({ printer, ...(SAVED_PAPER === 'a4x6' ? { paper } : {}), html: HTMLJOB.html, keys: HTMLJOB.keys, count: HTMLJOB.count, silent, wMm: 100, hMm: 100 });
    } else { const ps = paperSize(); r = await window.lapi.print({ printer, paper, html: printHtmlFromPages(PAGES), keys: PAGES.map((p) => p.key).filter(Boolean), count: PAGES.length, silent, wMm: ps.w, hMm: ps.h }); }
  } catch (e) { r = { error: String((e && e.message) || e) }; }
  $('#btnPrint').textContent = 'Yazdır'; btns.forEach((b) => { b.disabled = false; });
  $('#msgs').querySelectorAll('.msg.ok, .msg.perr').forEach((m) => m.remove());
  if (r.error) msg(`<b>Yazdırılamadı:</b> ${esc(r.error)}<br>Yazıcının açık ve doğru seçili olduğunu kontrol edin. Olmazsa “Yazdırma penceresiyle…” deneyin.`, 'perr');
  else {
    if (paper === 'a4x6' || !HTMLJOB || SAVED_PAPER === 'a4x6') SAVED_PAPER = paper;   // ana surec kagidi bu durumlarda kaydeder
    if (r.a4) {
      // sayfa onizlemesi siradaki gozden devam eder: yeniden yazdirilirsa ayni goze ikinci kez basilmaz
      A4.pos = r.a4.next; A4.touched = false;
      msg(`✓ Yazıcıya gönderildi: <b>${esc(printer || 'varsayılan yazıcı')}</b> · A4 etiket sayfasında ${a4Cells(r.a4)}. ${r.a4.next ? `Yarım sayfayı aynı yönde yazıcıya geri koyun; sıradaki fiş ${r.a4.next + 1}. göze yazdırılır.` : 'Sayfa doldu; sıradaki fiş yeni sayfanın 1. gözüne yazdırılır.'}`, 'ok');
      if (isA4()) renderA4();
    } else msg(`✓ Yazıcıya gönderildi: <b>${esc(printer || 'varsayılan yazıcı')}</b>`, 'ok');
  }
  return r;
}

// ---- Onizleme: 100x100 fis kutulari ya da A4 etiket sayfasi ----
function renderTiles() {
  $('#list').innerHTML = TILES || '<div class="loading">Gösterilecek fiş yok.</div>';
  const f = $('#frame');
  if (f && HTMLJOB) f.srcdoc = HTMLJOB.html.replace(/\$\{YAZICI\}/g, esc($('#printer').value || 'Varsayılan yazıcı'));
}
let A4SEQ = 0;
async function renderA4() {
  const seq = ++A4SEQ;
  if (!PAGES.length) $('#list').innerHTML = '<div class="loading">Fişler A4 etiket sayfasına yerleştiriliyor…</div>';
  let pages;
  try { pages = await a4Pages(); }
  catch (e) {
    // kagit secimi A4'te kalir: 100x100 sayfa A4 etiket kagidina yazdirilirsa fis goze oturmaz. "Yazdır" yeniden dener.
    if (seq !== A4SEQ) return;
    document.querySelectorAll('.msg.a4err').forEach((m) => m.remove());
    msg('Fiş A4 etiket sayfasına yerleştirilemedi: ' + esc((e && e.message) || e) + '. Yeniden denemek için “Yazdır”a basın.', 'a4err');
    $('#list').innerHTML = '<div class="loading">Fiş A4 etiket sayfasına yerleştirilemedi.</div>';
    return;
  }
  document.querySelectorAll('.msg.a4err').forEach((m) => m.remove());
  if (seq !== A4SEQ || !isA4()) return;
  const S = ES.S, lay = ES.layout(pages.length, A4.pos), pct = (v, of) => (v / of * 100).toFixed(3) + '%';
  const sheets = [];
  for (let p = 0; p < Math.max(1, lay.pages); p++) {
    let cells = '', names = '';
    for (let i = 0; i < ES.N; i++) {
      const c = ES.cell(i, 0, 0), k = lay.places.findIndex((pl) => pl.page === p && pl.cell === i), used = p === 0 && i < A4.pos;
      const style = `left:${pct(c.x, S.pageW)};top:${pct(c.y, S.pageH)};width:${pct(S.w, S.pageW)};height:${pct(S.h, S.pageH)}`;
      const pick = p === 0 ? `data-a4pos="${i}" title="Yazdırmaya ${i + 1}. gözden başla"` : 'disabled';
      cells += k >= 0
        ? `<button type="button" class="a4c full" style="${style}" ${pick}><img src="${pages[k].src}" alt=""><span class="n">${i + 1}</span></button>`
        : `<button type="button" class="a4c ${used ? 'used' : 'free'}" style="${style}" ${pick}><span class="n">${i + 1}</span>${used ? '<span class="st">kullanıldı</span>' : ''}</button>`;
      // hangi gozde hangi siparisin fisi var: sayfanin altinda yazar (fisin ustunu kapatmasin)
      if (k >= 0) names += `<span class="a4name"><b>${i + 1}</b>${esc(pages[k].title || 'Fiş')}</span>`;
    }
    sheets.push(`<div class="a4wrap"><div class="t">${lay.pages > 1 ? `Sayfa ${p + 1} / ${lay.pages}` : 'A4 etiket sayfası'}${p === 0 ? ` · ${A4.pos + 1}. gözden başlar` : ''}</div><div class="a4sheet">${cells}</div><div class="a4names">${names}</div></div>`);
  }
  $('#list').innerHTML = sheets.join('');
}
// Yazici ile kagit birbirini tutmuyor gorunuyorsa uyarilir (engellenmez): A4 sayfa termal etiket yazicisina giderse rulodaki
// etiketler, 100x100 sayfa A4 yaziciya giderse etiket sayfasi bosa harcanir. Yazici turu adindan tahmin edilir.
const THERMAL_RE = /zj|9210|zjiang|termal|thermal|etiket|label|xprinter|barkod|zebra|tsc|godex|argox/i;
const OFFICE_RE = /epson|ecotank|pixma|laserjet|deskjet|officejet|inkjet|brother|kyocera|ricoh|lexmark|xerox/i;
function paperWarn() {
  document.querySelectorAll('.msg.pwarn').forEach((m) => m.remove());
  const sel = $('#printer'), name = sel.value + ' ' + ((sel.selectedOptions[0] || {}).textContent || '');
  if (!sel.value || !$('#paper').value) return;
  if (isA4() && THERMAL_RE.test(name)) msg('Seçili yazıcı termal etiket yazıcısı görünüyor. A4 etiket kâğıdı için A4 basan yazıcıyı seçin; termal yazıcıyla yazdıracaksanız “Kağıt”tan 100 × 100 mm’yi seçin.', 'pwarn');
  else if (!isA4() && OFFICE_RE.test(name) && !THERMAL_RE.test(name)) msg('Seçili yazıcı A4 yazıcı görünüyor. İçinde A4 etiket kâğıdı varsa “Kağıt”tan “A4 etiket kâğıdı (6’lı)” seçin; yoksa fiş sayfanın köşesine yazdırılır.', 'info pwarn');
}
// Kagit secimi degisince onizleme, ipuclari ve alt yazi ona gore degisir
function applyPaper() {
  const a4 = isA4();
  document.querySelectorAll('.msg.a4err').forEach((m) => m.remove());
  document.querySelectorAll('.msg.fit').forEach((m) => m.classList.toggle('hidden', a4));
  document.querySelectorAll('.msg.a4only').forEach((m) => m.classList.toggle('hidden', !a4));
  $('#hint').textContent = a4
    ? 'Fişler A4 etiket kâğıdının (6’lı, 99,1 × 93,1 mm) gözlerine yazdırılır. Yazıcı ayarında kâğıt A4, ölçek %100 olmalı (sayfaya sığdır kapalı).'
    : 'Fişler 100×100 mm kağıda, kenar boşluğu olmadan yazdırılır. Yazıcı listede yoksa Windows\'ta yüklü olduğundan emin olun.';
  paperWarn();
  if (a4) renderA4(); else { A4SEQ++; renderTiles(); }
}

// Paketleme ekranindan gelen is: pencere gizlidir, fis kayitli etiket yazicisina kendiliginden gonderilir.
// Kayitli yazici bu bilgisayarda yoksa baska yaziciya basilmaz; pencere gorunur olur ve personel yaziciyi secer.
async function autoPrint(pr, ready) {
  const fail = (m) => { msg(esc(m), 'perr'); return window.lapi.autoDone({ error: m }); };
  if (!ready) return fail('Fiş hazırlanamadı' + (JOB.errors && JOB.errors[0] ? ': ' + JOB.errors[0] : '') + '.');
  if (!JOB.autoPrinter || !pr.list.some((p) => p.name === JOB.autoPrinter)) return fail(`Etiket yazıcısı (${JOB.autoPrinter || 'seçilmemiş'}) bu bilgisayarda bulunamadı. Yazıcıyı seçip “Yazdır”a basın.`);
  $('#printer').value = JOB.autoPrinter;
  const r = await doPrint(true);
  return window.lapi.autoDone(r && !r.error ? { ok: true, ...(r.a4 ? { a4: r.a4 } : {}) } : { error: (r && r.error) || 'Yazdırılamadı' });
}

async function main() {
  JOB = await window.lapi.job();
  if (!JOB) { $('#list').innerHTML = '<div class="loading">Gösterilecek fiş yok.</div>'; return; }
  document.title = JOB.title + ' — önizleme'; $('#title').textContent = JOB.title;
  if (JOB.note) msg(esc(JOB.note), 'info');
  if (JOB.errors && JOB.errors.length) msg(`<b>${JOB.errors.length} fiş hazırlanamadı:</b><ul>${JOB.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`);
  const pr = await window.lapi.printers();
  $('#printer').innerHTML = (pr.list.length ? '' : '<option value="">Yazıcı bulunamadı</option>') + pr.list.map((p) => `<option value="${esc(p.name)}">${esc(p.label)}${p.isDefault ? ' (varsayılan)' : ''}</option>`).join('');
  $('#printer').value = pr.selected || '';
  const parts = [];
  try {
    for (const it of JOB.items) {
      if (it.pdf) {
        const pages = await renderPdf(it);
        PAGES.push(...pages);
        parts.push(...pages.map((p) => `<div class="lbl"><div class="t">${esc(p.title)}</div><div class="sheet100"><img src="${p.src}"></div></div>`));
      } else if (it.png) {
        const pages = await renderPng(it);
        PAGES.push(...pages);
        parts.push(...pages.map((p) => `<div class="lbl"><div class="t">${esc(p.title)}</div><div class="sheet100"><img src="${p.src}"></div></div>`));
      } else if (it.html) {
        HTMLJOB = { html: it.html, keys: it.keys || (it.key ? [it.key] : []), count: it.count || 1, title: it.title };
        parts.push(`<div class="lbl"><div class="t">${esc(it.title)}</div><iframe sandbox="" id="frame"></iframe></div>`);
      }
    }
  } catch (e) { msg('Fiş gösterilemedi: ' + esc(e.message || e)); }
  TILES = parts.join('');
  const ready = PAGES.length || HTMLJOB;
  $('#btnPrint').disabled = !ready; $('#btnDialog').disabled = !ready;
  if (PAGES.length && PAGES.some((p) => Math.abs(p.wMm - PAGES[0].wMm) > 1 || Math.abs(p.hMm - PAGES[0].hMm) > 1)) msg('Fişlerin ölçüleri farklı; hepsi ilk fişin ölçüsünde yazdırılacak.', 'info fit');
  SAVED_PAPER = pr.paper || '100';
  A4.pos = ES.pos(pr.a4 && pr.a4.pos);
  if (ready) {
    // HTML fis (kapida odeme, deneme fisi) hep 100x100'dur; PDF / resim fislerde olcu ilk fisten okunur
    const w = PAGES.length ? Math.round(PAGES[0].wMm) : 100, h = PAGES.length ? Math.round(PAGES[0].hMm) : 100;
    const same = Math.abs(w - 100) < 2 && Math.abs(h - 100) < 2;
    $('#paper').innerHTML = `<option value="100">100 × 100 mm${same ? '' : ' (sığdır)'}</option>` + (same ? '' : `<option value="own">${w} × ${h} mm (fişin ölçüsü)</option>`)
      + '<option value="a4x6">A4 etiket kâğıdı (6’lı)</option>';
    $('#paper').value = pr.paper === 'a4x6' ? 'a4x6' : !same && pr.paper === 'own' ? 'own' : '100';
    $('#paper').classList.remove('hidden'); $('#paperLbl').classList.remove('hidden');
    if (!same) {
      const p0 = PAGES[0], k = Math.min(1, 100 / p0.cwMm, 100 / p0.chMm);
      msg(`${JOB.kind === 'trendyol' ? 'Trendyol etiketi' : 'Geliver fişi'} ${w}×${h} mm geliyor. Boş kenarları kırpıldı (içerik ${Math.round(p0.cwMm)}×${Math.round(p0.chMm)} mm) ve 100×100 etikete %${Math.round(k * 100)} ölçekte ortalanarak basılır. Etiket ruloda ${w}×${h} ise “Kağıt”tan fişin ölçüsünü seçin.`, 'info fit');
      msg('Yazıcının kendi ayarında (Denetim Masası › Aygıtlar ve Yazıcılar › Yazdırma tercihleri) kağıt boyutu 100×100 mm olmalı; orada 100×150 kalırsa altta boşluk olur.', 'info fit');
    }
    msg('Yarım kalan etiket sayfasını aynı yönde yazıcıya geri koyun: program kaldığı gözden devam eder. Başlangıç gözünü değiştirmek için sayfadaki göze tıklayın (yeni sayfa: 1. göz).', 'info a4only');
  }
  applyPaper();
  if (JOB.auto) await autoPrint(pr, ready);
}
$('#btnPrint').onclick = () => doPrint(true);
$('#btnDialog').onclick = () => doPrint(false);
$('#btnClose').onclick = () => window.close();
$('#paper').onchange = applyPaper;
// deneme fisinde yazici adi yazar: yazici degisince A4 icin hazirlanan resim yenilenir
$('#printer').onchange = () => { paperWarn(); if (HTMLJOB && HTMLJOB.html.includes('${YAZICI}')) { HPAGES = null; if (isA4()) renderA4(); else renderTiles(); } };
$('#list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a4pos]');
  if (!b || !isA4()) return;
  A4.pos = ES.pos(b.dataset.a4pos); A4.touched = true; renderA4();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
main().catch((e) => { msg('Hata: ' + esc(e.message || e)); if (JOB && JOB.auto) window.lapi.autoDone({ error: String(e.message || e) }); });
