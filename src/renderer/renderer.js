'use strict';
const $ = (s) => document.querySelector(s);
const eyeBtn = (no) => `<button class="eye" data-od="${esc(no)}" title="Siparişi önizle"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>`;
// Birden fazla urunlu siparis: personel atlamasin diye her yerde belirgin isaret
let ORDQ = new Map();
let TYQ = new Map();   // Trendyol siparisleri: siparis no -> urun adedi (Shopify listesinde yoklar)
let TYL = new Map();   // Trendyol siparisleri: siparis no -> kargo fisinin yazdirildigi an
let PACKED = new Map(), PACKED_PK = new Map();
const packedAtOf = (no) => PACKED_PK.get(Number(no)) || PACKED.get(Number(no)) || null;
function buildQty() { buildNotes(); PACKED = new Map(); for (const o of (typeof ORD !== 'undefined' && ORD.rows) || []) if (o.packedAt) PACKED.set(Number(o.no), o.packedAt); ORDQ = new Map(); for (const o of (typeof ORD !== 'undefined' && ORD.rows) || []) if (o.items && o.items.length) ORDQ.set(Number(o.no), o.items.reduce((a, i) => a + (Number(i.qty) || 1), 0)); }
const qtyOf = (no) => ORDQ.get(Number(no)) || TYQ.get(Number(no)) || 0;
// Musteri notlari (hediye paketi, ozel istek...) — personel atlamasin diye her listede gosterilir
let NOTES = new Map();
function buildNotes() { NOTES = new Map(); for (const o of (typeof ORD !== 'undefined' && ORD.rows) || []) if (o.note) NOTES.set(Number(o.no), o.note); }
const noteOf = (no) => NOTES.get(Number(no)) || '';
const noteHtml = (no, cls = '') => { const n = noteOf(no); return n ? `<div class="cnote ${cls}" title="${esc(n)}"><b>Müşteri notu</b><span>${esc(n)}</span></div>` : ''; };
const multiBadge = (no) => { const n = qtyOf(no); return n > 1 ? `<span class="qty-badge" title="Bu siparişte ${n} ürün var — hepsini birlikte hazırlayıp aynı pakete koyun">${n} ürün</span>` : ''; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '—');
let CFG = null, STATUS = {}, SHEETS = [], PLAN = null, ORDR = null, PSFOUND = null;

const ICON_EMPTY = '<svg viewBox="0 0 24 24"><path d="M3 7h18M5 7l1 13h12l1-13M9 7V4h6v3"/></svg>';

function toast(msg, isErr) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (isErr ? ' error' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3500);
}

// ---------- Uygulama ici onay penceresi ----------
const ASK_ICON = {
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-5M12 8h.01"/></svg>',
  question: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/></svg>',
  warning: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  error: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
};
const ASKQ = [];
function showAsk(a) {
  if (!$('#askBg').classList.contains('hidden')) { ASKQ.push(a); return; }
  $('#askBox').className = 'ask ' + (a.danger ? 'danger' : a.type);
  $('#askIco').innerHTML = ASK_ICON[a.type] || ASK_ICON.info;
  $('#askTitle').textContent = a.title; $('#askMsg').textContent = a.message;
  $('#askDetail').textContent = a.detail; $('#askDetail').classList.toggle('hidden', !a.detail);
  const order = a.buttons.map((t, i) => i);
  $('#askBtns').innerHTML = order.map((i) => `<button class="btn ${i === a.cancelId ? 'ghost' : a.danger ? 'danger' : 'primary'}" data-ask="${i}">${esc(a.buttons[i])}</button>`).join('');
  $('#askBg').classList.remove('hidden');
  const reply = (i) => {
    $('#askBg').classList.add('hidden'); document.removeEventListener('keydown', key, true);
    window.api.askReply(a.id, i);
    if (ASKQ.length) setTimeout(() => showAsk(ASKQ.shift()), 120);
  };
  // Barkod okuyucu rakamlari yazip Enter'a basar: onay penceresi acikken okutulan kod (ya da basili tutulan Enter)
  // satin alma gibi bir islemi kendiliginden onaylamasin.
  const opened = performance.now(); let lastDigit = 0;
  const key = (e) => {
    if (/^\d$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { lastDigit = performance.now(); e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Escape') { e.preventDefault(); reply(a.cancelId); }
    else if (e.key === 'Enter' && !a.danger) {
      e.preventDefault();
      if (e.repeat || performance.now() - lastDigit < 400 || performance.now() - opened < 350) return;
      reply(a.defaultId);
    }
  };
  document.addEventListener('keydown', key, true);
  $('#askBtns').onclick = (e) => { const b = e.target.closest('[data-ask]'); if (b) reply(Number(b.dataset.ask)); };
  $('#askBg').onclick = (e) => { if (e.target.id === 'askBg') reply(a.cancelId); };
  setTimeout(() => { const d = $(`#askBtns [data-ask="${a.danger ? a.cancelId : a.defaultId}"]`); if (d) d.focus(); }, 30);
}
window.api.on('ask', showAsk);

// ---------- Sag tik menusu: kes / kopyala / yapistir / tumunu sec ----------
// Yazi kutularinda dort komut; secili metinde "Kopyala"; secim yoksa imlecin altindaki yazi ("Kopyala: ...").
const CTX = { open: false, inp: null, items: [] };
const CTX_TYPES = /^(text|search|url|tel|email|password|number|)$/;
const CTX_SKIP = 'button, a, select, summary, label, nav, h1, h2, h3, h4, th, .btn, .seg, #ctx';
function ctxOwnText(t) {
  if (!t || !t.closest || t.closest(CTX_SKIP)) return '';
  let own = '';
  for (const n of t.childNodes) if (n.nodeType === 3) own += n.nodeValue;
  if (!own.trim()) return '';
  const s = String(t.innerText || t.textContent || '').trim();
  return s.length <= 800 ? s : '';
}
function ctxItems(t) {
  const inp = t && t.closest ? t.closest('input, textarea') : null;
  const sel = String(window.getSelection() || '');
  if (inp && !inp.disabled && (inp.tagName === 'TEXTAREA' || CTX_TYPES.test(inp.getAttribute('type') || ''))) {
    let has = !!sel;
    try { if (inp.selectionStart != null) has = inp.selectionEnd > inp.selectionStart; } catch { /* sayi kutusunda secim okunamaz */ }
    const secret = inp.type === 'password', ro = inp.readOnly;
    return { inp, items: [
      { id: 'cut', label: 'Kes', key: 'Ctrl+X', off: !has || ro || secret },
      { id: 'copy', label: 'Kopyala', key: 'Ctrl+C', off: !has || secret },
      { id: 'paste', label: 'Yapıştır', key: 'Ctrl+V', off: ro },
      { sep: true },
      { id: 'selectAll', label: 'Tümünü seç', key: 'Ctrl+A', off: !inp.value },
    ] };
  }
  if (sel.trim()) return { inp: null, items: [{ id: 'copy', label: 'Kopyala', key: 'Ctrl+C' }] };
  const own = ctxOwnText(t);
  return { inp: null, items: own ? [{ id: 'text', text: own, label: `Kopyala: “${own.length > 34 ? own.slice(0, 33).trim() + '…' : own}”` }] : [] };
}
function ctxClose() { if (!CTX.open) return; CTX.open = false; CTX.items = []; CTX.inp = null; $('#ctx').classList.add('hidden'); }
function ctxOpen(e) {
  if (e.target.closest && e.target.closest('#ctx')) { e.preventDefault(); return; }
  e.preventDefault();
  ctxClose();
  const r = ctxItems(e.target);
  if (!r.items.length) return;
  const m = $('#ctx');
  m.innerHTML = r.items.map((it, i) => (it.sep ? '<div class="ctx-sep"></div>'
    : `<button type="button" class="ctx-item" role="menuitem" data-ctx="${i}"${it.off ? ' disabled' : ''}><span>${esc(it.label)}</span>${it.key ? `<kbd>${it.key}</kbd>` : ''}</button>`)).join('');
  CTX.items = r.items; CTX.inp = r.inp; CTX.open = true;
  m.classList.remove('hidden');
  const b = m.getBoundingClientRect(), pad = 8;
  m.style.left = Math.max(pad, Math.min(e.clientX, window.innerWidth - b.width - pad)) + 'px';
  m.style.top = Math.max(pad, Math.min(e.clientY, window.innerHeight - b.height - pad)) + 'px';
  // Panoda yazi yoksa "Yapistir" soluk kalir
  const paste = r.items.findIndex((it) => it.id === 'paste');
  if (paste >= 0 && !r.items[paste].off) {
    const items = r.items;
    window.api.clipHas().then((has) => {
      if (has || CTX.items !== items) return;
      items[paste].off = true; const el = m.querySelector(`[data-ctx="${paste}"]`); if (el) el.disabled = true;
    }).catch(() => {});
  }
}
async function ctxRun(i) {
  const it = CTX.items[i], inp = CTX.inp;
  if (!it || it.off || it.sep) return;
  ctxClose();
  try {
    if (it.id === 'text') { await window.api.clipWrite(it.text); toast('Kopyalandı'); return; }
    if (inp && document.activeElement !== inp) inp.focus();
    await window.api.editCmd(it.id);
  } catch { toast('İşlem yapılamadı', true); }
}
document.addEventListener('contextmenu', ctxOpen);
// Menuye basmak odagi ve secimi kutudan almasin
$('#ctx').addEventListener('mousedown', (e) => e.preventDefault());
$('#ctx').addEventListener('click', (e) => { const b = e.target.closest('[data-ctx]'); if (b && !b.disabled) ctxRun(Number(b.dataset.ctx)); });
window.addEventListener('mousedown', (e) => { if (CTX.open && !(e.target.closest && e.target.closest('#ctx'))) ctxClose(); }, true);
window.addEventListener('keydown', (e) => {
  if (!CTX.open) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ctxClose(); }   // yalnizca menu kapanir, arkadaki pencere degil
  else if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) ctxClose();
}, true);
window.addEventListener('blur', ctxClose);
window.addEventListener('resize', ctxClose);
document.addEventListener('scroll', ctxClose, true);

function dayLabel(name) {
  const m = name.match(/^(\d\d)-(\d\d)-(\d\d)/); if (!m) return name;
  const d = new Date(2000 + +m[3], +m[2] - 1, +m[1]);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d - today) / 864e5);
  const base = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
  return diff === 0 ? `Bugün · ${base}` : diff === 1 ? `Yarın · ${base}` : diff === -1 ? `Dün · ${base}` : base;
}

// ---------- Durum ----------
function renderStatus() {
  const el = $('#topStatus');
  el.className = 'top-status' + (STATUS.running ? ' busy' : STATUS.lastError ? ' error' : '');
  $('#statusText').textContent = STATUS.running ? 'Siparişler kontrol ediliyor…'
    : STATUS.lastError ? 'Hata: ' + STATUS.lastError
    : `Son kontrol ${fmtTime(STATUS.lastCheck)} · Sonraki ${fmtTime(STATUS.nextCheck)}`;
  $('#btnCheck').disabled = false;
  $('#btnCheck').classList.toggle('busy', !!STATUS.running);

  const job = STATUS.job;
  $('#jobOverlay').classList.toggle('hidden', !job);
  if (job) {
    $('#jobTitle').textContent = job.kind === 'print' ? 'Yazdırılıyor' : 'Sayfalar hazırlanıyor';
    $('#jobLabel').textContent = job.label || '';
    $('#jobBar').style.width = (job.total ? Math.round((job.done / job.total) * 100) : 5) + '%';
  }
}

// ---------- Siparisler ----------
// Bekletme etiketi: iptal / iade ve silinen Trendyol siparisi basilmaz; Trendyol duzeltmesi odeme beklemesi degildir
// Adres hatasi: adres duzelene kadar basilmaz (ana surec: adres.js). Sorunlu siparis de odeme beklemesi degildir
const isAddrHold = (h) => /^Adres hatası/.test(h || '');
const holdLabel = (h) => (isAddrHold(h) ? 'Adres hatası' : /^Sorunlu/.test(h) ? 'Sorunlu' : /iptal|iade|silindi/i.test(h) ? 'Basılmayacak' : /^Trendyol/.test(h) ? 'Bekletiliyor' : 'Ödeme bekleniyor');
function orderRow(f) {
  const i = f.info || {};
  const img = f.thumb ? `style="background-image:url('${window.api.fileUrl(f.thumb)}')"` : '';
  const where = f.sheets && f.sheets.length ? f.sheets.map((x) => x.name).join(', ')
    : f.done ? 'Dizilmez' : f.hold ? f.hold : f.partial ? f.partial : f.waiting ? 'Bekliyor · sonraki dizilimde' : f.status === 'pending' ? 'Sırada' : 'Dizildi';
  const chip = f.printed
    ? `<span class="chip printed">Basıldı${f.printedAt ? ' ' + fmtTime(f.printedAt) : ''}</span>`
    : f.done ? `<span class="chip printed" title="Bu siparişin işi bitmiş: tasarımı dizilmez">${f.done}</span>`
    : f.hold ? `<span class="chip hold" title="${esc(f.hold)}">${holdLabel(f.hold)}</span>`
    : '<span class="chip unprinted">Basılmadı</span>';
  return `<div class="order ${f.status}${f.printed ? ' is-printed' : ''}" data-path="${esc(f.path)}" title="Klasörde göster">
    <div class="thumb" ${img}></div>
    <div>
      <div class="order-file">${f.isNew ? '<span class="new-dot" title="Yeni"></span>' : ''}${esc(f.name)}</div>
      <div class="order-meta">${i.size ? `<span class="tag">${esc(i.size)}</span>` : ''}${i.color ? `<span class="tag">${esc(colorLabel(i.color))}</span>` : ''}${i.qty > 1 ? `<span class="tag">${i.qty} adet</span>` : ''}</div>
    </div>
    <div class="order-right">${f.tekrar ? '<span class="chip tekrar" title="Kırık ya da kayıp giden sipariş için yeniden basılıyor">Tekrar baskı</span>' : ''}${chip}<span class="muted small">${esc(where)}</span></div>
  </div>`;
}

const ordersAl = window.Yenile.sonIstek(), planAl = window.Yenile.sonIstek(), sheetsAl = window.Yenile.sonIstek(), ordPageAl = window.Yenile.sonIstek();
async function loadOrders() {
  const al = await ordersAl(() => window.api.orders());
  if (!al.guncel) return;   // daha yeni bir istek var: gec gelen eski cevap ekrana yazilmaz
  const r = al.veri;
  ORDR = r;
  if (!r.exists) {
    $('#orders').innerHTML = `<div class="empty">${ICON_EMPTY}<div>İndirme klasörü bulunamadı</div><code>${esc(r.root || '—')}</code><div class="small" style="margin-top:10px">Ayarlar &gt; Klasörler bölümünden doğru klasörü seçin.</div></div>`;
    $('#ordersSummary').textContent = 'Klasör bulunamadı';
    return;
  }
  let unprinted = 0, total = 0;
  const html = r.groups.map((g) => {
    unprinted += g.files.filter((f) => !f.printed).length; total += g.files.length;
    const rows = g.files.map(orderRow).join('');
    return `<div class="day"><div class="day-head"><b>${esc(dayLabel(g.name))}</b><button data-open="${esc(g.path)}">Klasörü aç ↗</button></div>${rows || '<p class="muted small">Dosya yok</p>'}</div>`;
  }).join('');
  $('#orders').innerHTML = html || `<div class="empty">${ICON_EMPTY}<div>Henüz indirilen sipariş yok</div><code>${esc(r.root)}</code></div>`;
  $('#ordersSummary').textContent = total ? `${total} dosya · ${unprinted} basılmadı` + (r.newCount ? ` · ${r.newCount} yeni` : '') + ' · son 7 gün' : 'Yeni siparişler otomatik iner';
  setNewDots(r.newCount || 0);
}

// ---------- Yerlesim ----------
// Cerceve rengi dosya adindan: 2276-30x42-Naturel-Urun-1.png -> Naturel
const FRAME_TR = { CERCEVESIZ: 'Çerçevesiz', NATUREL: 'Naturel', SIYAH: 'Siyah', BEYAZ: 'Beyaz', CEVIZ: 'Ceviz', ALTIN: 'Altın', GUMUS: 'Gümüş' };
const isNoteColor = (c) => String(c || '').toLowerCase() === 'notkarti';
const colorLabel = (c) => (isNoteColor(c) ? 'Not kartı' : c);
function frameOf(i) {
  const raw = i.color || (String(i.fileName || i.name || '').match(/^\d+-[^-]+-([^-.]+)/) || [])[1] || '';
  if (i.note || isNoteColor(raw)) return { label: 'Not kartı', cls: 'f-note' };
  if (!raw || /^renk-?yok$/i.test(raw)) return null;
  const key = raw.toUpperCase().replace(/[^A-Z]/g, '');
  const cls = { SIYAH: 'f-black', BEYAZ: 'f-white', NATUREL: 'f-wood', CEVIZ: 'f-walnut', CERCEVESIZ: 'f-none' }[key] || 'f-other';
  return { label: FRAME_TR[key] || raw, cls };
}
function paperHtml(sheet, items) {
  // Yazici son ogeden sonra keser: onizleme de basilacak uzunlukta gosterilir
  const used = items.length ? Math.max(...items.map((i) => i.yMm + i.hMm)) + (CFG ? Number(CFG.print.marginMm) || 0 : 0) : sheet.lengthMm;
  const w = sheet.widthMm, h = Math.min(sheet.lengthMm, Math.max(used, 50));
  const slots = items.map((i) => {
    const bg = i.thumb ? `background-image:url('${window.api.fileUrl(i.thumb)}');` : '';
    const box = `left:${(i.xMm / w) * 100}%;top:${(i.yMm / h) * 100}%;width:${(i.wMm / w) * 100}%;height:${(i.hMm / h) * 100}%;`;
    // 90 derece cevrik baskida gorseli de cevir
    const inner = i.rotated
      ? `<div class="img" style="${bg}width:${(i.hMm / i.wMm) * 100}%;height:${(i.wMm / i.hMm) * 100}%;transform:translate(-50%,-50%) rotate(90deg)"></div>`
      : `<div class="img" style="${bg}width:100%;height:100%;left:0;top:0"></div>`;
    // Not karti kucuk bir parcadir: yazi sigmiyorsa yalnizca isaret gosterilir
    if (i.note || isNoteColor(i.color)) return `<div class="slot note" style="${box}" title="#${esc(i.order)} not kartı (${esc(String(i.sizeLabel || '10x10').replace('x', ' × '))} cm)">${inner}${i.wMm / w > 0.2 ? `<span>#${esc(i.order)} · Not kartı</span>` : '<i></i>'}</div>`;
    const q = i.card ? 0 : qtyOf(i.order);
    const fr = i.card ? null : frameOf(i);
    return `<div class="slot${i.card ? ' card' : ''}${q > 1 ? ' is-multi' : ''}${i.tekrar ? ' is-tekrar' : ''}" style="${box}" title="${esc(i.name)}${i.tekrar ? ' — tekrar baskı' : ''}${q > 1 ? ` — bu siparişte ${q} ürün var` : ''}">${inner}<span>${i.card ? 'Kart' : '#' + esc(i.order)}${i.tekrar ? ' · Tekrar' : ''}${q > 1 ? ` · ${q} ürün` : ''}${!i.card && noteOf(i.order) ? ' · Not' : ''}</span>${fr ? `<em class="frame ${fr.cls}" title="Çerçeve rengi">${esc(fr.label)}</em>` : ''}</div>`;
  }).join('');
  return `<div class="paper" style="aspect-ratio:${w}/${h}">${slots}</div>`;
}

let FORCE = false;
// Doluluk: yazici son tasarimdan sonra keser; sayfanin KULLANILAN boyuna gore hesaplanir
const usedLen = (s) => Math.min(s.lengthMm || Infinity, Math.max(0, ...(s.items || []).map((i) => i.yMm + i.hMm)) + (CFG ? Number(CFG.print.marginMm) || 0 : 0));
const fillOf = (s) => { if (s.fill != null) return s.fill; const a = (s.widthMm || (CFG ? CFG.print.rollWidthMm : 0)) * usedLen(s); return a ? Math.min(100, Math.round(100 * (s.items || []).reduce((x, i) => x + i.wMm * i.hMm, 0) / a)) : 0; };
const minFill = () => (CFG && CFG.print && Number(CFG.print.minFill)) || 0;
const fillChip = (f) => `<span class="fill ${f < minFill() ? 'low' : f < 85 ? 'mid' : ''}" title="Tasarım ve kartların, basılacak alanda kapladığı yer. Yazıcı son tasarımdan sonra kestiği için sayfanın kalanı sayılmaz.">%${f} dolu</span>`;
const prName = (id) => { const P = (CFG && CFG.printers) || {}; return id === 'b' ? (P.b && P.b.name) || 'Canon 4600S' : (P.a && P.a.name) || 'Canon 2600S'; };
// "Baski al" ekraninda: dizilmeyi bekleyen tasarim varsa (or. yazici degisince bozulan sayfalar) dizme ekranina goturen dugme.
// Basilacak sayfa hic yoksa ayni cagri bos durum kutusunda zaten vardir; iki kez gosterilmez.
function renderPlanGo() {
  const n = PLAN ? PLAN.sheets.length : 0, two = !!PLAN && (PLAN.allPrinters || []).length > 1;
  const emptyTodo = SHEET_TAB !== 'done' && !SHEETS.some((s) => !s.printedAt);
  $('#pModeGo').classList.toggle('hidden', !two || !n || emptyTodo);
  $('#pModeGo').textContent = `${n} sayfa dizilmeyi bekliyor · Tasarımları diz`;
}
async function loadPlan() {
  const al = await planAl(() => window.api.plan(true));
  if (!al.guncel) return;
  const p = al.veri;
  PLAN = p;
  for (const el of document.querySelectorAll('[data-count="plan"]')) { el.textContent = p.sheets.length; el.classList.toggle('hidden', !p.sheets.length); }
  const sor = (p.held || []).filter((h) => h.sorunlu), tyh = (p.held || []).filter((h) => h.ty), adr = (p.held || []).filter((h) => h.adres), pay = (p.held || []).filter((h) => !h.sorunlu && !h.ty && !h.adres);
  const adrN = new Set(adr.map((h) => h.order)).size;
  $('#planSummary').textContent = (p.count ? `${p.placed} baskı → ${p.sheets.length} sayfa` : 'Dizilecek dosya yok')
    + (sor.length ? ` · ${new Set(sor.map((h) => h.order)).size} sorunlu sipariş çıkarıldı` : '') + (adrN ? ` · adresi hatalı ${adrN} sipariş dizilmedi` : '') + (pay.length ? ` · ${pay.length} ödeme bekliyor` : '') + (tyh.length ? ` · ${tyh.length} Trendyol baskısı bekletiliyor` : '') + (p.shipped.length ? ` · gönderilmiş ${p.shipped.length} sipariş dizilmedi` : '') + ((p.packed || []).length ? ` · paketlenmiş ${p.packed.length} sipariş dizilmedi` : '') + ((p.tekrar || []).length ? ` · ${p.tekrar.length} tekrar baskı` : '');
  $('#planSummary').title = [(p.shipped || []).length ? 'Gönderilmiş: ' + p.shipped.map((n) => '#' + n).join(', ') : '', (p.packed || []).length ? 'Paketlenmiş: ' + p.packed.map((n) => '#' + n).join(', ') : '', (p.tekrar || []).length ? 'Tekrar baskı: ' + p.tekrar.map((n) => '#' + n).join(', ') : ''].filter(Boolean).join('\n');
  renderLab(p); renderHandPick(); renderNoteHint(p);
  $('#adrBox').classList.toggle('hidden', !adr.length);
  $('#adrTitle').textContent = `Adres hatası (${adrN})`;
  // off: kargo listesinde artik gorunmeyen (liste gun sayisinin disinda kalmis) siparis kendiliginden acilmaz, nedeni yazilir
  $('#adrList').innerHTML = adr.map((h) => `<span class="tag hold" title="${esc(h.reason)}">${esc(h.name)} · ${esc(h.reason.replace(/^Adres hatası:?\s*/, '') || 'adres hatası')}${h.off ? ' · kargo listesinde yok' : ''}</span>`).join('');
  $('#adrNote').classList.toggle('hidden', !adr.some((h) => h.off));
  $('#sorBox').classList.toggle('hidden', !sor.length);
  $('#sorTitle').textContent = `Sorunlu siparişler (${new Set(sor.map((h) => h.order)).size})`;
  $('#sorList').innerHTML = sor.map((h) => `<span class="tag err" title="${esc(h.reason)}">${esc(h.name)} · ${esc(h.reason.replace(/^Sorunlu:?\s*/, '') || 'sorunlu')}</span>`).join('');
  $('#heldBox').classList.toggle('hidden', !(pay.length + tyh.length));
  $('#heldTitle').textContent = !tyh.length ? `Ödeme bekleniyor (${pay.length})` : !pay.length ? `Trendyol: bekletilen baskı (${tyh.length})` : `Bekletilenler (${pay.length + tyh.length})`;
  $('#heldList').innerHTML = pay.concat(tyh).map((h) => `<span class="tag hold" title="${esc(h.reason)}">${esc(h.name)} · ${esc(h.reason)}</span>`).join('');
  // Yazici secimi iki ekranda da durur ("Tasarimlari diz" ve "Baski al"): rulosu biten yazici buradan devre disi birakilir
  const two = (p.allPrinters || []).length > 1;
  for (const suf of ['', '2']) {
    $('#pMode' + suf).classList.toggle('hidden', !two);
    if (!two) continue;
    $('#pModeSeg' + suf).innerHTML = [{ id: 'both', name: 'İki yazıcıya dağıt' }, ...p.allPrinters.map((x) => ({ id: x.id, name: `Sadece ${x.name}` }))]
      .map((x) => `<button data-pmode="${x.id}" class="${p.mode === x.id ? 'active' : ''}">${esc(x.name)}</button>`).join('');
    $('#pModeNote' + suf).textContent = p.mode === 'both' ? 'Tasarımlar ebadına göre ayrılır.' : `Tüm ebatlar ${p.printers[0].name} için diziliyor.`;
  }
  renderPlanGo();
  $('#btnBuild').disabled = !p.sheets.length || !!STATUS.job;
  $('#btnBuild').lastChild.textContent = p.sheets.length ? `Sayfaları hazırla (${p.sheets.length})` : 'Sayfaları hazırla';
  const fmt = (n) => String(n).replace('.', ',');
  $('#rollInfo').textContent = (p.printers || []).map((x) => `${x.name}: ${fmt(x.width)} mm${x.sizes.length ? ' (' + x.sizes.join(', ') + ')' : ''}`).join(' · ');
  const fills = p.sheets.map(fillOf);
  if (fills.length) $('#planSummary').textContent += ` · ortalama doluluk %${Math.round(fills.reduce((a, b) => a + b, 0) / fills.length)}`;
  if (p.skipped.length) $('#planSummary').textContent += ` · ${p.skipped.length} baskı ruloya sığmıyor`;
  let html = '', n = 0;
  for (const pr of p.printers || [{ id: 'a', name: prName('a') }]) {
    const list = p.sheets.filter((s) => (s.printer || 'a') === pr.id);
    if (!list.length) continue;
    const prNotes = list.reduce((a, s) => a + s.items.filter((i) => i.note).length, 0);
    html += `<div class="pr-head"><span class="pr-dot pr-${esc(pr.id)}"></span><b>${esc(pr.name)}</b><span class="muted small">${list.length} sayfa · ${list.reduce((a, s) => a + s.items.filter((i) => !i.card && !i.note).length, 0)} baskı${prNotes ? ` · ${prNotes} not kartı` : ''}${pr.sizes && pr.sizes.length ? ' · ' + esc(pr.sizes.join(', ')) : p.mode === 'both' ? ' · diğer ebatlar' : ' · tüm ebatlar'}</span></div>`;
    html += list.map((s) => {
      n++;
      const notes = s.items.filter((i) => i.note).length, designs = s.items.filter((i) => !i.card && !i.note).length, f = fillOf(s), again = s.items.filter((i) => i.tekrar).length;
      return `<div class="artboard">
      <div class="artboard-title"><b>Sayfa ${n}</b><span>${designs} baskı${again ? ` · ${again} tekrar` : ''}${notes ? ` · ${notes} not kartı` : ''}${s.cards ? ` · ${s.cards} kart` : ''} ${fillChip(f)} <span class="muted">${Math.round(usedLen(s) / 10)} cm</span></span></div>
      ${paperHtml(s, s.items)}
    </div>`;
    }).join('');
  }
  if (p.skipped.length) html += `<div class="artboard"><div class="waiting"><b>Ruloya sığmayan</b><div class="muted small">${p.skipped.map(esc).join('<br>')}</div></div></div>`;
  if (p.bad.length) html += `<div class="artboard"><div class="waiting"><b>Adı okunamayan</b><div class="muted small">${p.bad.map(esc).join('<br>')}</div></div></div>`;
  $('#plan').innerHTML = html || '<p class="muted small">Yeni dosyalar indikçe yerleşim burada oluşur.</p>';
  // Baski alti kodu: acik mi, kapali mi (kapaliyken nasil acilacagi)
  const kodOn = !!(CFG && CFG.print && CFG.print.strip && CFG.print.strip.enabled);
  $('#kodTip').className = 'kod-tip' + (kodOn ? ' on' : '');
  $('#kodTip').innerHTML = kodOn
    ? '<span class="kod-dot"></span><div><b>Baskı altı kodu açık</b><span>Yeni hazırlanan sayfalarda her tasarımın alt kenarına barkod, sipariş numarası ve çerçeve rengi basılır.</span></div><button class="btn ghost small" data-prefs="kod">Ayarlar</button>'
    : '<span class="kod-dot"></span><div><b>Baskı altı kodu kapalı</b><span>Açınca kesilen her baskı kime ait olduğunu üstünde taşır ve Paketleme ekranı bu kodu okur. Şerit çerçevenin altında kalır; açtıktan sonra ilk baskıyı çerçeveye takıp görünmediğine bakın. Trendyol baskılarında şerit kapalıyken de basılır.</span></div><button class="btn small" data-prefs="kod">Aç ve ayarla</button>';
}

// ---------- Hazir sayfalar ----------
// Liste bu bilgisayardaki kayitlardan gelir; kargo listesi (kartlardaki fis dugmeleri) beklenmez: henuz yoksa arkadan
// istenir, gelince kartlar yeniden cizilir. Kargo servisi yavasken ya da okunamazken de sayfalar hemen gorunur.
let KG_BEKLE = null;
async function loadSheets() {
  const al = await sheetsAl(() => window.api.sheets());
  if (!al.guncel) return;   // daha yeni bir istek var: gec gelen eski cevap basilmis sayfayi "Basilacaklar"a geri yazmasin
  SHEETS = al.veri;
  renderSheets();
  if (!KG && !KG_BEKLE) KG_BEKLE = window.api.kargo(false).then((k) => { if (k && !k.error && !KG) { KG = k; renderSheets(); } }).catch(() => {}).then(() => { KG_BEKLE = null; });
}
function renderSheets() {
  const unprinted = SHEETS.filter((s) => !s.printedAt), toPrint = unprinted.filter((s) => !(s.meta && s.meta.direct));
  $('#btnPrintAll').disabled = !toPrint.length || !!STATUS.job;
  $('#btnPrintAll').lastChild.textContent = toPrint.length ? `Basılmamışları bas (${toPrint.length})` : 'Basılmamışları bas';
  // Hepsini yeniden diz: yalnizca "Basilacaklar"da; basilmamis sayfa yoksa ya da bir is surerken kapali
  $('#btnSheetsReset').classList.toggle('hidden', SHEET_TAB === 'done');
  $('#btnSheetsReset').disabled = !unprinted.length || !!STATUS.job || RESETTING;
  $('#sheetsCount').textContent = unprinted.length;
  $('#sheetsCount').classList.toggle('hidden', !unprinted.length);
  renderPlanGo();
  const list = SHEETS.filter((s) => (SHEET_TAB === 'done' ? !!s.printedAt : !s.printedAt));
  if (SHEET_TAB === 'done') list.sort((a, b) => b.printedAt - a.printedAt);
  else list.sort((a, b) => String((a.meta && a.meta.printer) || 'a').localeCompare(String((b.meta && b.meta.printer) || 'a')) || a.path.localeCompare(b.path));
  let lastDay = '', lastPr = '';
  $('#sheets').innerHTML = list.map((s) => {
    let head = '';
    if (SHEET_TAB === 'done') { const d = new Date(s.printedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' }); if (d !== lastDay) { lastDay = d; head = `<div class="sheet-day">${esc(d)}</div>`; } }
    else { const pr = (s.meta && s.meta.printer) || 'a'; if (pr !== lastPr) { lastPr = pr; head = `<div class="sheet-day"><span class="pr-dot pr-${esc(pr)}"></span>${esc((s.meta && s.meta.printerName) || prName(pr))}</div>`; } }
    return head + sheetCard(s);
  }).join('') || (SHEET_TAB === 'done'
    ? '<div class="empty-state"><span class="es-ic">⟲</span><b>Henüz basılan sayfa yok</b><span>Basılan sayfalar burada gün gün listelenir; yanlış işaretleneni “Basılmadı” yapabilirsiniz.</span></div>'
    : `<div class="empty-state"><span class="es-ic">✓</span><b>Basılacak sayfa yok</b><span>${PLAN && PLAN.sheets.length ? `${PLAN.sheets.length} sayfa dizilmeyi bekliyor.` : 'Yeni siparişler gelince “Tasarımları diz” ekranında dizilir.'}</span>${PLAN && PLAN.sheets.length ? '<button class="btn primary" data-view="plan">Tasarımları dizmeye git</button>' : ''}</div>`);
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-pmode],[data-relay]');
  if (!t || t.classList.contains('active')) return;
  t.disabled = true;
  const r = t.dataset.relay ? await window.api.sheetRelay(t.dataset.relay) : await window.api.printerMode(t.dataset.pmode);
  t.disabled = false;
  if (r && r.error) toast(r.error, true);
  else if (r && r.failed && r.failed.length) toast(`Yeniden dizilemedi: ${(r.why && r.why.length ? r.why : r.failed).join(' · ')}`, true);
  else if (r && r.count) toast(`${r.count} sayfa bozuldu, tasarımları yeniden dizilecek. “Tasarımları diz” ekranında “Sayfaları hazırla”ya basın.`);
  else if (t.dataset.pmode && r && r.ok) { const pr = ((PLAN && PLAN.allPrinters) || []).find((x) => x.id === t.dataset.pmode); toast(pr ? `Bundan sonra tüm ebatlar ${pr.name} için dizilir.` : 'Tasarımlar ebadına göre iki yazıcıya dağıtılır.'); }
  refreshAll();
});
// Kargo fisi yazdirilmis ama tasarimi hala sirada duran siparisler: secili kalanlar "basildi" isaretlenir
const LAB_PICK = new Map();   // siparis no -> secili mi (elle degistirilenler); yoksa kesin olanlar secili gelir
const labOn = (x) => (LAB_PICK.has(x.order) ? LAB_PICK.get(x.order) : !!x.sure);
function renderLab(p) {
  const lab = (p && p.labeled) || [];
  for (const n of [...LAB_PICK.keys()]) if (!lab.some((x) => x.order === n)) LAB_PICK.delete(n);
  $('#labBox').classList.toggle('hidden', !lab.length);
  if (!lab.length) return;
  const on = lab.filter(labOn).length;
  $('#labTitle').textContent = `Kargo fişi yazdırılmış ${lab.length} sipariş hâlâ dizilecekler arasında`;
  $('#labList').innerHTML = lab.map((x) => `<button type="button" class="pick${labOn(x) ? ' on' : ''}" data-lab="${x.order}" title="${x.sure ? 'Kargo fişi, tasarım dosyası yeniden indirilmeden önce yazdırılmış' : 'Kargo fişi yazdırılmış'}">#${x.order}</button>`).join('');
  $('#btnLabMark').textContent = on ? `Seçilen ${on} siparişi basıldı işaretle` : 'Basıldı işaretle';
  $('#btnLabMark').disabled = !on;
}
const handMsg = (r) => {
  const l = (a) => a.map((n) => '#' + n).join(', '), on = Object.entries(r.onSheet || {}), msg = [];
  if ((r.ok || []).length) msg.push(r.ok.length > 6 ? `${r.ok.length} sipariş basıldı işaretlendi` : `Basıldı işaretlendi: ${l(r.ok)}`);
  // Elle basilan siparis hazir sayfadaydi: sayfa basildi isaretlendi ya da bozuldu (kalan tasarimlar yeniden dizilir)
  if ((r.sheetsMarked || []).length) msg.push(`${r.sheetsMarked.join(', ')} “Baskı al”da basıldı işaretlendi`);
  if ((r.sheetsUndone || []).length) msg.push(`${r.sheetsUndone.join(', ')} bozuldu, kalan tasarımlar yeniden dizilecek`);
  if ((r.sheetsFailed || []).length) msg.push(`${r.sheetsFailed.join(', ')} bozulamadı`);
  if (r.sheetError) msg.push(r.sheetError);
  for (const [n, s] of on) msg.push(`#${n} hazır sayfada (${s.join(', ')}): “Baskı al” ekranından işaretleyin`);
  if ((r.missing || []).length) msg.push(`Dosyası bulunamadı: ${l(r.missing)}`);
  if ((r.kept || []).length) msg.push(r.kept.length > 6 ? `${r.kept.length} sipariş dizilecek` : `Dizilecek: ${l(r.kept)}`);
  toast(msg.join(' · ') || 'İşaretlenecek sipariş yok', !!(on.length || (r.missing || []).length || (r.sheetsFailed || []).length || r.sheetError));
};
async function resolveLab(keepAll) {
  const lab = (PLAN && PLAN.labeled) || [];
  const keep = lab.filter((x) => keepAll || !labOn(x)).map((x) => x.order), printed = keepAll ? [] : lab.filter(labOn).map((x) => x.order);
  for (const b of [$('#btnLabMark'), $('#btnLabKeep')]) b.disabled = true;
  try {
    const r = await window.api.labeledResolve({ printed, keep });
    if (r.error) return toast(r.error, true);
    LAB_PICK.clear(); handMsg(r);
  } finally { $('#btnLabKeep').disabled = false; refreshAll(); }
}
$('#labList').onclick = (e) => { const b = e.target.closest('[data-lab]'); if (!b) return; const x = ((PLAN && PLAN.labeled) || []).find((y) => y.order === Number(b.dataset.lab)); if (!x) return; LAB_PICK.set(x.order, !labOn(x)); renderLab(PLAN); };
$('#btnLabMark').onclick = () => resolveLab(false);
$('#btnLabKeep').onclick = () => resolveLab(true);
// Elle basilanlar: numara yazilir ya da siradaki siparisler listesinden secilir
const handSet = () => new Set(($('#handNos').value.match(/\d+/g) || []).map(Number));
function renderHandPick() {
  const box = $('#handPick');
  if (box.classList.contains('hidden')) return;
  const lab = new Set(((PLAN && PLAN.labeled) || []).map((x) => x.order));
  const nos = [...new Set(((PLAN && PLAN.sheets) || []).flatMap((s) => s.items).filter((i) => !i.card && i.order).map((i) => Number(i.order)))].filter((n) => !lab.has(n)).sort((a, b) => a - b);
  const sel = handSet(), bought = (n) => !!(KG && (KG.geliver || []).some((r) => Number(r.no) === n && r.kind === 'ready'));
  box.innerHTML = nos.length
    ? nos.map((n) => `<button type="button" class="pick${sel.has(n) ? ' on' : ''}${bought(n) ? ' bought' : ''}" data-hand="${n}"${bought(n) ? ' title="Kargosu alınmış"' : ''}>#${n}</button>`).join('') + (nos.some(bought) ? '<span class="muted small pick-note"><i></i>kargosu alınmış</span>' : '')
    : '<span class="muted small">Dizilecek başka sipariş yok.</span>';
}
$('#btnHandPick').onclick = () => { const h = $('#handPick').classList.toggle('hidden'); $('#btnHandPick').textContent = h ? 'Listeden seç' : 'Listeyi gizle'; renderHandPick(); };
$('#handPick').onclick = (e) => {
  const b = e.target.closest('[data-hand]'); if (!b) return;
  const s = handSet(), n = Number(b.dataset.hand);
  if (s.has(n)) s.delete(n); else s.add(n);
  $('#handNos').value = [...s].sort((a, b) => a - b).join(', '); renderHandPick();
};
$('#handNos').oninput = renderHandPick;
$('#handForm').onsubmit = async (e) => {
  e.preventDefault();
  const r = await window.api.handPrinted($('#handNos').value);
  if (r.error) return toast(r.error, true);
  handMsg(r);
  $('#handNos').value = [...Object.keys(r.onSheet || {}), ...(r.missing || [])].join(', ');
  refreshAll();
};
// Numarayla indir: tasarimi eksik kalan siparis ya da kirik / kayip giden siparisin tekrar baskisi
$('#btnByNo').onclick = () => { $('#byNoForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#byNoNos').focus({ preventScroll: true }); };
function renderByNo(r) {
  const box = $('#byNoResult'), rows = (r && r.rows) || [];
  box.classList.toggle('hidden', !rows.length);
  const cls = { hata: 'err', sayfada: 'wait', tekrar: 'tekrar', ok: 'ok', vazgec: '' };
  box.innerHTML = rows.map((x) => `<span class="tag ${cls[x.state] || ''}"><b>#${x.no}</b>${x.name ? ' ' + esc(x.name) : ''} · ${esc(x.text)}</span>`).join('');
}
$('#byNoForm').onsubmit = async (e) => {
  e.preventDefault();
  const el = $('#byNoNos'), btn = e.target.querySelector('button[type="submit"]');
  if (btn.disabled) return;
  if (!(el.value.match(/\d+/g) || []).length) return toast('Sipariş numarası yazın (ör. 3155, 3215)', true);
  btn.disabled = true; btn.textContent = 'İndiriliyor…';
  let r;
  try { r = await window.api.byNo(el.value); } catch (err) { r = { error: String(err.message || err) }; }
  btn.disabled = false; btn.textContent = 'Tasarımını indir';
  renderByNo(r);
  if (r.error) return toast(r.error, true);
  const ok = r.rows.filter((x) => x.state === 'ok' || x.state === 'tekrar'), bad = r.rows.filter((x) => x.state === 'hata'), wait = r.rows.filter((x) => x.state === 'sayfada');
  el.value = bad.map((x) => x.ref || x.no).join(', ');   // indirilemeyen numara (yazildigi gibi, or. 3215-2) kutuda kalir: duzeltilip yeniden denenebilir
  toast(ok.length ? `${ok.length} siparişin tasarımı dizilecek tasarımlara eklendi` + (bad.length ? ` · ${bad.length} sipariş indirilemedi` : '')
    : bad.length ? 'İndirilemedi; nedeni numaranın yanında yazıyor' : wait.length ? 'Tasarım zaten bir sayfada basılmayı bekliyor' : 'Vazgeçildi', !ok.length && !!bad.length);
  refreshAll();
};
// Siradaki siparislerden musteri notu olanlar: not karti hazirlamak icin tek tik (kart hazirsa isaretli)
function renderNoteHint(p) {
  const items = ((p && p.sheets) || []).flatMap((s) => s.items).filter((i) => !i.card && i.order);
  const carded = new Set(items.filter((i) => i.note).map((i) => Number(i.order)));
  const nos = [...new Set(items.map((i) => Number(i.order)))].filter((n) => noteOf(n) || carded.has(n)).sort((a, b) => a - b);
  $('#noteHint').classList.toggle('hidden', !nos.length);
  if (nos.length) $('#noteHint').innerHTML = `<b>Müşteri notu olan siparişler</b>${nos.map((n) => `<button type="button" class="pick${carded.has(n) ? ' on' : ''}" data-notecard="${n}" title="${esc(noteOf(n) || 'Not kartı hazır')}">#${n}${carded.has(n) ? ' · kart hazır' : ''}</button>`).join('')}<span class="muted small">Not kartı hazırlamak için numaraya tıklayın.</span>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-notecard]'); if (b) openNote(b.dataset.notecard); });
// ---------- Not karti ----------
// Musterinin notu yapistirilir ya da yazilir; cerceveli kart ekranda cizilir (notkarti.js) ve baski dosyasi olarak kaydedilir.
let NOTE = null, NOTE_T = null, NOTE_SEQ = 0;
const NOTE_STATE = { sirada: 'Kart hazır · dizilmeyi bekliyor', dizildi: 'Kart sayfaya dizildi', basildi: 'Kart basıldı' };
function noteDraw() {
  const text = $('#noteText').value, no = parseInt($('#noteNo').value, 10) || '';
  const r = window.NoteCard.draw($('#noteCanvas'), { text: text || 'Notunuz burada görünür.', no }, 5);
  const n = window.NoteCard.clean(text).length, empty = !n;
  $('#noteCanvas').classList.toggle('empty', empty);
  $('#noteCount').textContent = empty ? '' : `${n} karakter · ${String(r.pt).replace('.', ',')} punto`;
  const over = !empty && r.over;
  const msg = over ? 'Not karta sığmıyor. Kısaltın; kart en küçük yazıyla bile dolu.' : (NOTE && NOTE.warn) || '';
  $('#noteMsg').textContent = msg; $('#noteMsg').classList.toggle('hidden', !msg); $('#noteMsg').classList.toggle('bad', over);
  $('#noteSave').disabled = empty || over || !(no > 0) || !!(NOTE && NOTE.busy);
  return { over, empty };
}
async function noteLoad() {
  const no = parseInt($('#noteNo').value, 10), seq = ++NOTE_SEQ;
  if (!(no > 0)) { NOTE = null; $('#noteWho').innerHTML = ''; $('#noteDelete').classList.add('hidden'); $('#noteUseShop').classList.add('hidden'); $('#noteSave').textContent = 'Kartı baskıya ekle'; noteDraw(); return; }
  const r = await window.api.noteGet(no);
  if (seq !== NOTE_SEQ || r.error) return;
  const typed = $('#noteText').value.trim(), was = NOTE && NOTE.no === no;
  NOTE = { no, info: r, warn: '' };
  const has = r.state !== 'yok';
  // Kayitli kartin yazisi; kart yoksa Shopify'daki musteri notu oneri olarak gelir (elle yazilmis bir sey varsa dokunulmaz)
  if (!was && (!typed || $('#noteText').dataset.auto === '1')) { $('#noteText').value = r.text || (has ? '' : r.shopNote) || ''; $('#noteText').dataset.auto = '1'; }
  $('#noteWho').innerHTML = `${r.name ? `<b>${esc(r.name)}</b>` : r.known ? '' : '<span class="warn-text">Bu numarayla indirilmiş sipariş yok; numarayı kontrol edin.</span>'}${has ? `<span class="chip ${r.state === 'basildi' ? 'printed' : 'ready'}">${NOTE_STATE[r.state]}${r.sheets.length ? ' · ' + esc(r.sheets.join(', ')) : ''}</span>` : ''}`;
  NOTE.warn = r.shipped ? 'Bu sipariş gönderilmiş görünüyor; kart dizilmez.' : r.hold ? `Sipariş bekletiliyor (${r.hold}); kart da onunla birlikte bekler.` : r.state === 'dizildi' ? 'Kart bir sayfaya dizilmiş. Değiştirirseniz o sayfayı “Baskı al” ekranında yeniden dizin.' : r.state === 'basildi' ? 'Bu kart basılmış. Kaydederseniz yenisi yeniden basılmak üzere sıraya girer.' : '';
  $('#noteSave').textContent = has ? 'Kartı güncelle' : 'Kartı baskıya ekle';
  $('#noteDelete').classList.toggle('hidden', r.state !== 'sirada');
  $('#noteUseShop').classList.toggle('hidden', !r.shopNote || window.NoteCard.clean($('#noteText').value) === window.NoteCard.clean(r.shopNote));
  noteDraw();
}
async function openNote(no) {
  NOTE = null; NOTE_SEQ++;
  $('#noteNo').value = no ? String(no).replace(/\D/g, '') : ''; $('#noteText').value = ''; $('#noteText').dataset.auto = '1';
  $('#noteWho').innerHTML = ''; $('#noteBg').classList.remove('hidden');
  await window.NoteCard.ready().catch(() => {});
  noteDraw();
  if (no) { await noteLoad(); $('#noteText').focus(); } else $('#noteNo').focus();
}
function closeNote() { $('#noteBg').classList.add('hidden'); NOTE = null; NOTE_SEQ++; }
$('#btnNoteNew').onclick = () => openNote();
$('#noteClose').onclick = closeNote;
$('#noteBg').onmousedown = (e) => { if (e.target.id === 'noteBg') closeNote(); };
$('#noteNo').oninput = () => { clearTimeout(NOTE_T); NOTE_T = setTimeout(noteLoad, 350); noteDraw(); };
$('#noteText').oninput = () => { $('#noteText').dataset.auto = ''; if (NOTE && NOTE.info) $('#noteUseShop').classList.toggle('hidden', !NOTE.info.shopNote || window.NoteCard.clean($('#noteText').value) === window.NoteCard.clean(NOTE.info.shopNote)); noteDraw(); };
$('#noteUseShop').onclick = () => { if (NOTE && NOTE.info) { $('#noteText').value = NOTE.info.shopNote; $('#noteText').dataset.auto = ''; $('#noteUseShop').classList.add('hidden'); noteDraw(); $('#noteText').focus(); } };
$('#noteForm').onsubmit = async (e) => {
  e.preventDefault();
  const no = parseInt($('#noteNo').value, 10), text = window.NoteCard.clean($('#noteText').value);
  if (!(no > 0) || !text) return;
  const b = $('#noteSave'), label = b.textContent;
  b.disabled = true; b.textContent = 'Hazırlanıyor…';
  try {
    const card = await window.NoteCard.png({ text, no });
    if (card.info.over) { noteDraw(); return; }
    const r = await window.api.noteSave({ no, text, bytes: card.bytes });
    if (r.error) return toast(r.error, true);
    closeNote();
    toast(r.shipped ? `#${no} not kartı kaydedildi, ama sipariş gönderilmiş görünüyor; dizilmez` : r.hold ? `#${no} not kartı kaydedildi; sipariş bekletildiği için o da bekliyor`
      : r.state === 'dizildi' ? `#${no} not kartı güncellendi · ${r.sheets.join(', ')} sayfasını “Baskı al”da yeniden dizin` : `#${no} not kartı ${r.was === 'yok' ? 'hazır' : 'güncellendi'} · “Tasarımları diz”de sırada`, !!r.shipped);
    refreshAll();
  } finally { b.textContent = label; if (!$('#noteBg').classList.contains('hidden')) noteDraw(); }
};
$('#noteDelete').onclick = async () => {
  if (!NOTE) return;
  const r = await window.api.noteDelete(NOTE.no);
  if (r.error) return toast(r.error, true);
  toast(`#${NOTE.no} not kartı silindi`); closeNote(); refreshAll();
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#noteBg').classList.contains('hidden') && $('#askBg').classList.contains('hidden')) { e.stopPropagation(); closeNote(); } }, true);
let SHEET_TAB = 'todo';
let RESETTING = false;   // "Hepsini yeniden diz" surerken (onay penceresi dahil) dugme kapali kalir; araya giren yenileme acmaz
var KGO_HOLD = false;   // ana ekrandan belirli bir sekmeyle gelinince Kargo fişleri 'Tüm siparişler'e dönmesin
// Sayfadaki siparisler: tasarim basilinca fisi hemen pesine basmak icin her siparisin fis dugmesi
function sheetOrders(m) {
  if (!m) return '';
  const nos = [...new Set(m.items.filter((i) => !i.card && i.order).map((i) => Number(i.order)))].sort((a, b) => a - b);
  if (!nos.length) return '';
  const rows = nos.map((no) => {
    const cod = KG && (KG.cod || []).find((r) => Number(r.no) === no);
    const gel = KG && (KG.geliver || []).find((r) => Number(r.no) === no);
    const sr = sorOf(no);
    let lab = '';
    if (sr) lab = '<span class="chip err">Sorunlu · fiş basmayın</span>';
    else if (cod) lab = cod.sorun ? '<span class="chip err">Adres hatası</span>' : cod.printedAt ? `<span class="chip printed">✓ Fiş</span><button class="btn ghost small" data-kprint="cod:${esc(cod.id)}" title="Tekrar yazdır">↻</button>` : `<button class="btn small kbtn cod" data-kprint="cod:${esc(cod.id)}">Kapıda · Fişi yazdır</button>`;
    else if (gel) lab = gel.printedAt || gel.status === 'LABEL_PRINTED' ? `<span class="chip printed">✓ Fiş</span><button class="btn ghost small" data-kprint="geliver:${esc(gel.id)}" title="Tekrar yazdır">↻</button>` : (gel.pdfUrl || gel.labelUrl) ? `<button class="btn small kbtn gel" data-kprint="geliver:${esc(gel.id)}">Geliver · Fişi yazdır</button>` : (KG.errors || []).some((e) => e.geliver && Number(e.no) === no) ? '<span class="chip err">Adres hatası</span>'
      : `<span class="chip pending" title="${esc(gel.statusText || '')}">Geliver · kargo alınmadı</span>`;
    else if (TYQ.has(no)) lab = !TY.api ? '<span class="chip ty" title="Kargo barkodu Trendyol panelinden yazdırılır">Trendyol · barkod panelden</span>'
      : TYL.get(no) ? `<span class="chip printed">✓ Fiş</span><button class="btn ghost small" data-tylabel="${no}" title="Tekrar yazdır">↻</button>`
      : `<button class="btn small kbtn ty" data-tylabel="${no}" title="Trendyol’un hazır kargo etiketini yazdırır">Trendyol · Fişi yazdır</button>`;
    else lab = '<span class="muted small">kargo kaydı yok</span>';
    const q = qtyOf(no);
    return `<div class="so-row${sr ? ' sor' : ''}"><span class="so-no">${eyeBtn(no)}#${no}</span>${q > 1 ? `<span class="qty-badge">${q} ürün</span>` : ''}${noteOf(no) ? '<span class="tag note-t">Not</span>' : ''}<span class="grow"></span>${packedAtOf(no) ? '<span class="chip packed">✓ Paketlendi</span>' : ''}${lab}</div>`;
  }).join('');
  return `<div class="sheet-orders"><div class="so-head">Siparişler ve kargo fişleri</div>${rows}</div>`;
}
// Sayfadaki siparisler neden "daha once basilmis" gorunuyor: paketlenmis ya da kargo fisi yazdirilmis
function maybeWhy(m, all) {
  const p = (m.packed || []).filter((n) => m.nos.includes(n)).length, n = m.nos.length;
  if (p === n) return all ? 'Sayfadaki bütün siparişler paketlenmiş.' : (n > 1 ? 'Bu siparişler paketlenmiş.' : 'Bu sipariş paketlenmiş.');
  if (p) return all ? 'Sayfadaki bütün siparişler paketlenmiş ya da kargo fişleri yazdırılmış.' : 'Paketlenmiş ya da kargo fişi yazdırılmış.';
  return all ? `Sayfadaki bütün siparişlerin kargo fişi ${m.sure ? 'tasarım dosyası yeniden indirilmeden önce ' : ''}yazdırılmış.` : 'Kargo fişi, tasarım dosyası yeniden indirilmeden önce yazdırılmış.';
}
function sheetCard(s) {
  {
    const m = s.meta;
    const preview = m ? paperHtml(m, m.items) : '<div class="paper" style="aspect-ratio:610/420"></div>';
    const chip = s.printedAt ? `<span class="chip printed" title="${esc(s.printedBy ? s.printedBy + ' bilgisayarında basıldı' : '')}">Basıldı ${fmtTime(s.printedAt)}${s.printedBy ? ' · ' + esc(s.printedBy) : ''}</span>` : '<span class="chip ready">Baskıya hazır</span>';
    const f = m ? fillOf(m) : null;
    const bad = m ? [...new Set(m.items.filter((i) => !i.card && sorOf(i.order)).map((i) => i.order))] : [];
    return `<div class="sheet-card${s.printedAt ? ' is-printed' : ''}">
      ${preview}
      <div class="sheet-info"><b>${esc(s.name)}</b>${chip}</div>
      <div class="muted small">${m && (m.printerName || m.printer) ? `<span class="pr-dot pr-${esc(m.printer || 'a')}"></span>${esc(m.printerName || prName(m.printer))} · ` : ''}${esc(dayLabel(s.folder))}${m ? ` · ${m.items.filter((i) => !i.card && !i.note).length} baskı` : ''}${m && m.items.some((i) => i.tekrar) ? ` · ${m.items.filter((i) => i.tekrar).length} tekrar` : ''}${m && m.items.some((i) => i.note) ? ` · ${m.items.filter((i) => i.note).length} not kartı` : ''}${m && m.items.some((i) => i.card) ? ` · ${m.items.filter((i) => i.card).length} kart` : ''} ${f != null ? fillChip(f) : ''}</div>
      ${bad.length ? `<div class="od-warn sor small"><b>Sorunlu sipariş var: ${bad.map((n) => '#' + n).join(', ')}</b><span>Bu sayfayı basmayın; Photoshop'ta o tasarımı çıkarın ya da sorun çözülünce basın.</span></div>` : ''}
      ${!s.printedAt && s.adres && s.adres.length ? `<div class="od-warn sor small"><b>Adresi hatalı sipariş var: ${s.adres.map((n) => '#' + n).join(', ')}</b><span>Bu sayfa basılmaz. Adres düzelince basılabilir; beklemeden basmak için adresi hatalıyı çıkarın.</span><button class="btn small" data-relay="${esc(s.path)}">Adresi hatalıyı çıkar, yeniden diz</button></div>` : ''}
      ${!s.printedAt && s.cancelled && s.cancelled.length ? `<div class="od-warn sor small"><b>İptal edilen sipariş var: ${s.cancelled.map((n) => '#' + n).join(', ')}</b><span>Bu sayfayı basmayın.</span><button class="btn small" data-relay="${esc(s.path)}">İptali çıkar, yeniden diz</button></div>` : ''}
      ${!s.printedAt && s.maybe && s.maybe.all ? `<div class="od-warn lab small"><b>Daha önce basılmış olabilir</b><span>${maybeWhy(s.maybe, true)} Basıldıysa “Basıldı işaretle”ye basın.</span></div>` : ''}
      ${!s.printedAt && s.maybe && !s.maybe.all ? `<div class="od-warn lab small"><b>Daha önce basılmış olabilir: ${s.maybe.nos.map((n) => '#' + n).join(', ')}</b><span>${maybeWhy(s.maybe, false)}</span><button class="btn small" data-relay="${esc(s.path)}">Basılmışı çıkar, yeniden diz</button></div>` : ''}
      ${s.stale && s.stale.length ? `<div class="od-warn sor small"><b>Tasarımı güncellenen sipariş var: ${s.stale.map((n) => '#' + n).join(', ')}</b><span>Bu sayfada eski hali duruyor, basmayın.</span><button class="btn small" data-relay="${esc(s.path)}">Yeni tasarımla yeniden diz</button></div>` : ''}
      ${sheetOrders(m)}
      <div class="sheet-actions">
        ${m && m.direct ? (s.printedAt ? '<span class="muted small">' + (m.manual ? 'Elle basıldı' : 'Photoshop olmadan basıldı') + '</span>' : `<button class="btn small" data-relay="${esc(s.path)}">Yeniden diz</button>`) : `
        <button class="btn print small${s.printedAt ? ' done' : ''}" data-print="${esc(s.path)}"><svg viewBox="0 0 24 24"><path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/></svg>${s.printedAt ? 'Tekrar bas' : 'Print'}</button>
        <button class="btn small ps" data-ps="${esc(s.path)}" title="PSD dosyasını Photoshop'ta aç">Photoshop'ta aç</button>
        <button class="btn ghost small" data-show="${esc(s.path)}" title="Klasörde göster">Klasörde göster</button>`}
        <button class="btn ghost small${s.printedAt ? ' done' : ''}" data-mark="${esc(s.path)}" data-on="${s.printedAt ? '' : '1'}" title="${s.printedAt ? 'Basılmadı olarak işaretle' : 'Photoshop\'tan elle bastıysanız işaretleyin'}">${s.printedAt ? '✓ Basıldı' : 'Basıldı işaretle'}</button>
        ${!s.printedAt && m && !m.direct ? `<button class="btn ghost small wide" data-relay="${esc(s.path)}" title="Sayfayı bozar; tasarımları, dizilmeyi bekleyenlerle birlikte yeniden dizilir. Yarı boş sayfaya tasarım eklemek için kullanın.">Yeniden diz</button>` : ''}
      </div>
    </div>`;
  }
}
$('#sheetTab').onclick = (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; SHEET_TAB = b.dataset.t; for (const x of $('#sheetTab').children) x.classList.toggle('active', x === b); renderSheets(); loadSheets(); };

// ---------- Yenileme ----------
// Yerel listeler (indirilen dosyalar, dizilecek tasarimlar, hazir sayfalar ve "basildi" isaretleri) bu bilgisayardaki
// kayitlardan okunur ve AGI BEKLEMEZ: sayfa basilinca ya da isaretlenince liste hemen degisir.
// Shopify'daki siparis listesi (urun adedi, musteri notu, odeme) ile sorunlu listesi ayri bir sirada, arkadan yenilenir;
// bir sey degistiyse yerel listeler bir kez daha okunur. (Eskiden hepsi sirayla yukleniyordu: Shopify yavasken basilan
// sayfa, siparis listesi gelene kadar "Basilacaklar"da gorunmeye devam ediyordu.)
const localNow = () => Promise.all([loadOrders(), loadPlan(), loadSheets()])
  .then(() => { loadPackList().then(() => { if (VIEW === 'home') renderHome(); }).catch(() => {}); renderHome(); try { if (VIEW === 'kargo' && KG) renderKargo(); } catch { /* */ } }).catch((e) => toast(e.message, true));
// Yerel listeleri etkileyen uzak bilgi: sorunlu siparisler (sorSig); siparislerin odemesi / gonderimi / iptali, paketlenmesi,
// musteri notu ve urun adedi (ordSig). Degisince yerel listeler yeniden okunur (loadOrdersPage kim cagirirsa cagirsin bakar).
const sorSig = () => JSON.stringify(Object.entries(SOR || {}).map(([k, v]) => [k, (v && v.not) || '']).sort());
const ordSig = () => JSON.stringify(((ORD && ORD.rows) || []).map((o) => [o.no, o.hold || '', o.fulfillment || '', o.financial || '', !!o.cancelled, o.packedAt || 0, o.note || '', o.tekrarAt || 0, o.refreshedAt || 0, (o.items || []).reduce((a, i) => a + (Number(i.qty) || 1), 0)]));
const remoteNow = () => { const once = sorSig();
  return loadSorunlu(false).catch(() => {}).then(() => { if (sorSig() !== once) refreshLocal(); return loadOrdersPage(false, VIEW === 'orders'); }).catch(() => {}); };
const refreshLocal = window.Yenile.tekSira(localNow), refreshRemote = window.Yenile.tekSira(remoteNow);
function refreshAll() { refreshRemote(); return refreshLocal(); }

// ---------- Etkinlik ----------
const LOGS = [];
let ACT_F = 'all';
function addLog(e) {
  LOGS.push(e); if (LOGS.length > 400) LOGS.shift();
  if (VIEW === 'home') renderFeed();
  const row = document.createElement('div');
  row.className = 'log ' + e.level + (ACT_F === 'ok' && e.level !== 'ok' || ACT_F === 'bad' && !/warn|error/.test(e.level) ? ' f-hide' : '');
  row.innerHTML = `<time>${new Date(e.t).toLocaleTimeString('tr-TR')}</time><span>${esc(e.msg)}</span>`;
  const list = $('#logList'); list.prepend(row);
  while (list.children.length > 300) list.lastChild.remove();
  $('#lastLog').textContent = e.msg;
}

// ---------- Ayarlar ----------
function fillSettings(c) {
  for (const el of $('#settingsForm').elements) {
    if (!el.name) continue;
    const v = el.name.split('.').reduce((o, k) => (o ? o[k] : undefined), c);
    if (el.type === 'checkbox') el.checked = !!v;
    else el.value = Array.isArray(v) ? v.join(', ') : (v ?? '');
  }
  if ($('#phoneOn')) $('#phoneOn').checked = !(c.phone && c.phone.enabled === false);
  syncPaper();
}
// Etiket kagidi: A4 secilince kaydirma ayari gorunur; aciklama secime gore degisir
function syncPaper() {
  const v = $('#paperSelect').value || '100';
  if (!$('#paperSelect').value) $('#paperSelect').value = v;
  $('#a4Box').classList.toggle('hidden', v !== 'a4x6');
  $('#paperHelp').textContent = v === 'a4x6'
    ? 'Termal yazıcı yokken: fiş hemen yazdırılmaz, bekleyen A4 sayfasının sıradaki gözüne eklenir; 6 fiş olunca sayfa kendiliğinden yazdırılır. Yarım sayfa üst şeritteki “A4 sayfası” düğmesinden yazdırılır. Yazıcı ayarında kâğıt A4, ölçek %100 olmalı.'
    : v === 'own' ? 'Fiş, kargo firmasının verdiği ölçüde yazdırılır (rulodaki etiket o ölçüdeyse).' : 'Fişler 100×100 mm etikete sığdırılarak yazdırılır.';
  renderA4Chip();
}
$('#paperSelect').onchange = syncPaper;
$('#btnA4Align').onclick = async () => {
  const b = $('#btnA4Align'), f = $('#settingsForm').elements; b.disabled = true;
  try {
    const r = await window.api.labelsAlign({ printer: $('#printerSelect').value, dx: Number(f['kargo.a4dx'].value) || 0, dy: Number(f['kargo.a4dy'].value) || 0 });
    if (r && r.error) toast('Hizalama sayfası yazdırılamadı: ' + r.error, true);
    else toast(`Hizalama sayfası yazıcıya gönderildi (${(r && r.printer) || 'varsayılan yazıcı'}). Düz A4 kâğıt kullanın.`);
  } finally { b.disabled = false; }
};
// Fis penceresinde secilen yazici / kagit kaydedilir: Tercihler'deki kutular eski degerle kalip kaydederken geri almasin
window.api.on('label-prefs', (k) => {
  if (!CFG || !k) return;
  CFG.kargo = { ...(CFG.kargo || {}), printer: k.printer, paper: k.paper };
  const sel = $('#printerSelect');
  if (![...sel.options].some((o) => o.value === k.printer)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(k.printer)}">${esc(k.printer)}</option>`);
  sel.value = k.printer; $('#paperSelect').value = k.paper || '100'; syncPaper(); renderA4Chip();
});
// Bekleyen A4 etiket sayfasi: ust seritte kac fis bekledigi gorunur (etiket kagidi A4 seciliyken ya da sayfada fis varken).
// Tiklaninca sayfa penceresi acilir: fisler gorulur, yarim sayfa yazdirilir.
let A4S = { cap: 6, count: 0 };
function renderA4Chip() {
  const b = $('#btnA4'), on = A4S.count > 0 || !!(CFG && CFG.kargo && CFG.kargo.paper === 'a4x6');
  b.classList.toggle('hidden', !on);
  b.classList.toggle('full', A4S.count >= A4S.cap);
  b.classList.toggle('has', A4S.count > 0 && A4S.count < A4S.cap);
  $('#a4Text').textContent = `A4 sayfası ${Math.min(A4S.count, 99)}/${A4S.cap}`;
}
window.api.on('a4-sheet', (x) => { if (x && typeof x.count === 'number') { A4S = { cap: x.cap || 6, count: x.count }; renderA4Chip(); } });
$('#btnA4').onclick = async () => { const r = await window.api.labelsOpen('sheet'); if (r && r.error) toast(r.error, true); };
function readSettings() {
  const out = { print: {}, kargo: {}, roles: {}, printers: {} };
  for (const el of $('#settingsForm').elements) {
    if (!el.name || el.disabled) continue;
    let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
    if (el.name === 'print.portraitLocked') v = v.split(',').map((x) => x.trim()).filter(Boolean);
    const parts = el.name.split('.');
    let o = out;
    for (const k of parts.slice(0, -1)) o = o[k] || (o[k] = {});
    o[parts[parts.length - 1]] = v;
  }
  return out;
}
async function renderStations() {
  try {
    const r = await window.api.stations();
    $('#pcList').innerHTML = r.list.length ? r.list.map((x) => `<div class="pc-row"><span class="pc-dot ${Date.now() - x.seen < 15 * 60000 ? 'on' : ''}"></span><b>${esc(x.name)}</b>${x.me ? ' <span class="chip ready">bu bilgisayar</span>' : ''}<span class="grow"></span><span>${x.roles && x.roles.download === false ? 'indirme kapalı' : 'indiriyor'}</span><span>· v${esc(x.version || '?')}</span><span>· ${fmtD(x.seen)}</span></div>`).join('')
      : 'Henüz kayıt yok (indirme klasörü seçilince oluşur).';
    document.querySelector('[name="station"]').placeholder = r.host || 'Bilgisayar adı';
  } catch { /* */ }
}
document.addEventListener('click', (e) => { if (e.target.id === 'btnPcRefresh') renderStations(); });
// ---------- Pazartesi otomatik baski ayari ----------
async function renderAuto() {
  const c = (CFG && CFG.autoPrint) || {}, list = await window.api.printers();
  for (const sel of document.querySelectorAll('.auto-dev')) {
    const cur = c[sel.name.split('.')[1]] || '';
    sel.innerHTML = '<option value="">Seçin</option>' + list.map((p) => `<option value="${esc(p.name)}">${esc(p.label)}</option>`).join('') + (cur && !list.some((p) => p.name === cur) ? `<option value="${esc(cur)}">${esc(cur)} (bulunamadı)</option>` : '');
    sel.value = cur;
  }
  autoShow(); autoLast();
}
const autoShow = () => { const b = $('#autoPrinter').value !== 'a'; $('#autoDevB').classList.toggle('hidden', !b); $('#autoDevA').classList.toggle('hidden', b); };
async function autoLast(text) {
  const r = await window.api.autoPrintStatus();
  $('#autoLast').textContent = text || (r.last ? `Son sonuç (${fmtD(r.last.at)}): ${r.last.text}` : 'Henüz denenmedi. Açmadan önce ofisteyken bir kez deneyin.');
}
$('#autoPrinter').onchange = autoShow;
window.api.on('auto-print', () => autoLast());
const autoOpts = () => { const printer = $('#autoPrinter').value; return { printer, device: document.querySelector(`[name="autoPrint.device${printer === 'a' ? 'A' : 'B'}"]`).value }; };
for (const [id, fn, wait] of [['#btnAutoCheck', 'autoPrintCheck', 'Yazıcıya bakılıyor…'], ['#btnAutoTest', 'autoPrintTest', 'Siparişler kontrol ediliyor, sayfalar hazırlanıyor…']]) $(id).onclick = async () => {
  $('#btnAutoCheck').disabled = $('#btnAutoTest').disabled = true; $('#autoLast').textContent = wait;
  let r; try { r = await window.api[fn](autoOpts()); } catch (e) { r = { error: e.message }; }
  $('#btnAutoCheck').disabled = $('#btnAutoTest').disabled = false;
  if (r.canceled) autoLast(); else autoLast(r.error && !r.text ? r.error : r.text);
  if (r.error) toast(r.error, true);
};
function setPsFound(p) { PSFOUND = p || null; $('#psFound').textContent = p ? `Bulundu: ${p}` : 'Photoshop bulunamadı — konumunu seçin.'; }
function openDrawer(open) {
  if (open) renderStations(); $('#drawer').classList.toggle('open', open); $('#drawerBg').classList.toggle('hidden', !open); }

// ---------- Olaylar ----------
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-open],[data-print],[data-show],[data-pick],[data-mark],[data-ps],[data-view],[data-goto],[data-scroll],[data-url],[data-kprint],[data-kunmark],[data-import],[data-prefs],[data-gsync],[data-codok],[data-gbuy],[data-glogin],[data-kgo],[data-copy],[data-tylabel],#btnKargoTest,.order,.ord-file');
  if (!t) return;
  if (t.dataset.tylabel) return tyLabelPrint(t);
  if (t.dataset.import) return doImport();
  if (t.dataset.kgo) { KFILTER = t.dataset.kgo === 'offer' ? 'geliver' : t.dataset.kgo; KPAGE = 1; KGO_HOLD = true; }
  if (t.dataset.copy) { try { await navigator.clipboard.writeText(t.dataset.copy); toast(`${t.dataset.copy} kopyalandı · ${t.dataset.copyhint || 'takip sayfasındaki kutuya yapıştırın'}`); } catch { /* */ } }
  if (t.dataset.codok) {
    t.disabled = true; t.textContent = 'Denetleniyor…';
    const r = await window.api.codAddrOk(t.dataset.codok);
    if (r.error) { toast(r.error, true); t.disabled = false; t.textContent = 'Düzelttim'; return; }
    await loadKargo(true);
    const still = (KG.errors || []).find((x) => x.gid === t.dataset.codok);
    toast(still ? `Adres hâlâ çözülemedi: ${still.error}` : 'Adres düzeldi; kapıda ödeme fişi yazdırılabilir.', !!still);
    return;
  }
  if (t.dataset.gsync) {
    t.disabled = true; t.textContent = 'Aktarılıyor…';
    const r = await window.api.geliverSync(t.dataset.gsync);
    if (r.canceled || r.error) { if (r.error) toast(r.error, true); t.disabled = false; t.textContent = "Geliver'e aktar"; return; }
    toast(`Adres Geliver'e aktarıldı: ${r.address.districtName} / ${r.address.cityName}`);
    return loadKargo(true);
  }
  if (t.dataset.prefs) { openDrawer(true); setTimeout(() => gotoPref('set-' + t.dataset.prefs), 150); return; }
  if (t.dataset.url) return window.api.openUrl(t.dataset.url);
  if (t.dataset.kprint) return printKargo([t.dataset.kprint]);
  if (t.dataset.glogin) { ev.stopPropagation(); toast('Geliver penceresinde giriş yapın; bakiye görünce pencere kendiliğinden kapanır.'); await window.api.geliverLogin(); return; }
  if (t.dataset.gbuy) {
    const id = t.dataset.gbuy, label = t.textContent;
    t.disabled = true; t.textContent = 'Satın alınıyor…';
    const r = await window.api.geliverBuy(id);
    if (r.canceled || r.error) { if (r.error) toast(r.error, true); t.disabled = false; t.textContent = label; return; }
    toast(r.already ? 'Bu gönderinin kargosu zaten alınmış. Fiş hazırlanıyor…' : `HepsiJet etiketi satın alındı (${money(r.total)}). Fiş hazırlanıyor…`);
    for (let i = 0; i < 4; i++) {   // etiketin olusmasi birkac saniye surebilir
      await new Promise((ok) => setTimeout(ok, 2500));
      const k2 = await window.api.kargo(true);
      if (!k2.error) { KG = k2; renderKargo(); }
      const row = KG && (KG.geliver || []).find((x) => x.id === id);
      if (row && (row.pdfUrl || row.labelUrl)) { const o = await window.api.labelsOpen('geliver', [id]); if (o && o.error) toast(o.error, true); return; }
    }
    toast('Etiket birazdan hazır olur; Kargo fişleri listesinden yazdırın.');
    return;
  }
  if (t.id === 'btnKargoTest' || t.closest('#btnKargoTest')) { const r = await window.api.labelsOpen('test'); if (r && r.error) toast(r.error, true); return; }
  if (t.dataset.kunmark) { await window.api.labelMark([t.dataset.kunmark], false); return loadKargo(false); }
  if (t.dataset.view) return setView(t.dataset.view);
  if (t.dataset.goto) return gotoPref(t.dataset.goto);
  if (t.dataset.scroll) { $('#orders').scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (t.dataset.ps) { const r = await window.api.openInPhotoshop(t.dataset.ps); if (r && r.canceled) return; if (r && r.error) toast(r.error, true); else toast('Photoshop\'ta açılıyor…'); return; }
  if (t.dataset.mark) { await window.api.markPrinted(t.dataset.mark, !!t.dataset.on); return refreshAll(); }
  if (t.dataset.open) return window.api.openPath(t.dataset.open);
  if (t.dataset.show) return window.api.showItem(t.dataset.show);
  if (t.dataset.pick) {
    const p = await window.api.pick(t.dataset.pick);
    if (p) $(`[name="${t.dataset.target}"]`).value = p;
    return;
  }
  if (t.dataset.print) return doPrint([t.dataset.print], !t.classList.contains('done'));
  if (t.classList.contains('order') || t.classList.contains('ord-file')) return window.api.showItem(t.dataset.path);
});

// ilk: ekranda "basilmamis" gorunen sayfalar basiliyor ("Print", "Basilmamislari bas"). Kayitta basilmis cikan sayfa
// (ekran eski kalmis ya da sayfa baska bilgisayarda basilmis) sorulmadan yeniden basilmaz; "Tekrar bas" bilerek yeniden basar.
async function doPrint(paths, ilk) {
  const r = await window.api.print(paths, { ilk: !!ilk });
  if (r.error) return toast(r.error, true);
  if (r.canceled) return;
  const zaten = r.already ? `${r.already} sayfa zaten basılmıştı, yeniden basılmadı` : '';
  if (r.marked && !r.files.length) return toast(`${r.marked} sayfa basıldı olarak işaretlendi` + (zaten ? ' · ' + zaten : ''));
  if (zaten && !r.files.length) return toast(zaten);
  const ok = r.files.filter((f) => f.ok).length, total = paths.length - (r.marked || 0) - (r.already || 0);
  toast((ok === total ? `${ok} sayfa yazıcıya gönderildi` : `${ok}/${total} sayfa gönderildi, hatalar etkinlikte`) + (zaten ? ' · ' + zaten : ''), ok !== total);
}

$('#btnCheck').onclick = async () => {
  toast('Shopify kontrol ediliyor…');
  const r = await window.api.checkNow();
  if (!r) return;
  if (r.busy) toast('Kontrol zaten sürüyor, birazdan biter.');
  else if (r.error) toast(r.error, true);
  else toast(r.files && r.files.length ? `${r.files.length} yeni baskı dosyası indi` : `Yeni baskı dosyası yok${r.pending && r.pending.length ? ' · bekleyen: ' + r.pending.join(', ') : ''}`);
};
$('#btnBuild').onclick = async () => {
  const bb = $('#btnBuild'); if (bb.disabled) return;
  bb.disabled = true;   // kargo fisleri kontrol edilirken ikinci kez basilmasin
  let r;
  try { r = await window.api.build(FORCE); } finally { bb.disabled = !(PLAN && PLAN.sheets.length) || !!STATUS.job; }
  if (r.error) toast(r.error, true);
  else if (r.canceled) { /* vazgecildi */ }
  else if (!(r.sheets || []).length) { toast(r.marked ? `${r.marked} sipariş basıldı işaretlendi · dizilecek başka tasarım yok` : 'Dizilecek tasarım yok'); refreshAll(); }
  else { toast(`${(r.sheets || []).filter((s) => s.ok).length} sayfa hazır · Photoshop'ta kontrol edip Print'e basın`); setView('sheets'); }
  FORCE = false;
};

// ---------- Gorunum (Yerlesim / Sayfalar / Siparisler) ----------
let VIEW = 'home';
function setView(v) {
  VIEW = v;
  for (const el of document.querySelectorAll('.view')) el.classList.toggle('hidden', el.id !== 'view-' + v);
  for (const el of document.querySelectorAll('.nav-item[data-view]')) el.classList.toggle('active', el.dataset.view === v);
  document.querySelector('.main').scrollTop = 0;
  if (v === 'home') renderHome();
  if (v === 'orders') loadOrdersPage(false, true);
  if (v === 'kargo') { if (!KGO_HOLD) { KFILTER = 'all'; KSEL.clear(); KPAGE = 1; } KGO_HOLD = false; KSTATE = 'open'; KQ = ''; $('#kargoSearch').value = ''; }
  if (v === 'kargo' || v === 'adres') loadKargo(false);
  if (v === 'sorunlu') loadSorunlu(true);
  if (v === 'trendyol') loadTy();
  if (v === 'pack') openPack();
}
function setNewDots(n) {
  for (const el of document.querySelectorAll('.new-dot[title="Yeni sipariş"]')) el.classList.toggle('hidden', !n);
}

// ---------- Siparisler sayfasi ----------
let ORD = { rows: [] }, ORD_FILTER = 'all';
// ---------- Sorunlu siparisler ----------
let SOR = {};
const sorOf = (no) => SOR[Number(no)] || null;
function setSorCount() { const n = Object.keys(SOR).length; for (const el of document.querySelectorAll('[data-count="sorunlu"]')) { el.textContent = n; el.classList.toggle('hidden', !n); } }
async function loadSorunlu(force) { try { SOR = (await window.api.sorunluList(!!force)) || {}; } catch { /* */ } setSorCount(); if (VIEW === 'sorunlu') renderSorunlu(); return SOR; }
const redoMsg = (r) => { const n = ((r.files || []).length) + ((r.updated || []).length);
  return r.error ? r.error : r.busy ? 'Kontrol sürüyor, birazdan tekrar deneyin' : n ? `${n} dosya indi` : r.same ? 'Dosya zaten güncel, tasarım değişmemiş' : 'Baskı linki yok' + (r.pending && r.pending.length ? ' · ' + r.pending.join(', ') : ''); };
function renderSorunlu() {
  const byNo = new Map((ORD.rows || []).map((o) => [Number(o.no), o]));
  const list = Object.entries(SOR).map(([no, v]) => ({ no: Number(no), ...v })).sort((a, b) => (b.at || 0) - (a.at || 0));
  $('#sorRows').innerHTML = list.map((x) => {
    const o = byNo.get(x.no) || {};
    const ps = o.local ? `${o.local.files.length} dosya${o.local.files.some((f) => f.printed) ? ' · bir kısmı basıldı' : ''}` : 'dosya yok';
    return `<tr class="held">
      <td class="no"><div class="no-wrap">${eyeBtn(x.no)}<span>#${x.no}</span>${multiBadge(x.no)}</div></td>
      <td>${esc(o.name || '—')}${o.city ? `<div class="sub">${esc(o.city)}</div>` : ''}</td>
      <td><b>${esc(x.not || '—')}</b></td>
      <td>${esc(x.by || '—')}<div class="sub">${fmtD(x.at)}</div></td>
      <td>${o.refreshedAt > (x.at || 0) ? `<span class="chip printed">Yeni tasarım indi ${fmtTime(o.refreshedAt)}</span><div class="sub">Düzeldiyse “Sorun çözüldü”ye basın</div>` : ''}<span class="chip err">Durduruldu</span><div class="sub">${esc(ps)} · dizilecek tasarımlardan çıkarıldı, fiş uyarılı</div></td>
      <td><div class="act"><button class="btn small" data-odredo-s="${x.no}" title="Müşteri tasarımı değiştirdiyse yeni dosyayı indirir">Dosyayı yeniden indir</button><button class="btn primary small" data-sorok="${x.no}">Sorun çözüldü</button></div></td></tr>`;
  }).join('') || '<tr><td colspan="6" class="muted">✓ Sorunlu sipariş yok.</td></tr>';
}
$('#sorForm').onsubmit = async (e) => {
  e.preventDefault();
  const no = parseInt(String($('#sorNo').value).replace(/\D/g, ''), 10);
  if (!no) { toast('Sipariş numarasını yazın', true); $('#sorNo').focus(); return; }
  const r = await window.api.sorunluSet(no, $('#sorNot').value, false);
  if (r.error) return toast(r.error, true);
  SOR = r.liste || SOR; $('#sorNo').value = ''; $('#sorNot').value = '';
  toast(`#${no} sorunlu olarak eklendi; baskı ve kargo durduruldu`); setSorCount(); renderSorunlu(); refreshAll();
};
$('#btnSorRefresh').onclick = () => loadSorunlu(true);
$('#sorRows').onclick = async (e) => {
  const ok = e.target.closest('[data-sorok]'), redo = e.target.closest('[data-odredo-s]');
  if (ok) {
    ok.disabled = true;
    const r = await window.api.sorunluSet(Number(ok.dataset.sorok), '', true);
    if (r.error) { ok.disabled = false; return toast(r.error, true); }
    SOR = r.liste || {}; toast(`#${ok.dataset.sorok} dizilecek tasarımlara geri alındı`); setSorCount(); renderSorunlu(); refreshAll();
  } else if (redo) {
    redo.disabled = true; redo.textContent = 'İndiriliyor…';
    const r = await window.api.redownloadOne(redo.dataset.odredoS);
    toast(redoMsg(r), !!r.error);
    redo.disabled = false; redo.textContent = 'Dosyayı yeniden indir';
  }
};
const FIN = { PAID: 'Ödendi', PENDING: 'Ödenmedi', AUTHORIZED: 'Onaylandı', PARTIALLY_PAID: 'Kısmen ödendi', REFUNDED: 'İade edildi', PARTIALLY_REFUNDED: 'Kısmen iade', VOIDED: 'İptal', EXPIRED: 'Süresi doldu' };
const FUL = { FULFILLED: 'Gönderildi', UNFULFILLED: 'Gönderilmedi', PARTIALLY_FULFILLED: 'Kısmen gönderildi', IN_PROGRESS: 'Hazırlanıyor', ON_HOLD: 'Beklemede', SCHEDULED: 'Planlandı', OPEN: 'Açık', PENDING_FULFILLMENT: 'Bekliyor', RESTOCKED: 'Stoğa döndü' };
const isCod = (g) => (g || []).some((x) => /cash on delivery|cod\b|kap[ıi]da/i.test(x));
// Odeme yontemi grubu (filtre icin)
function payCat(o) {
  const g = (o.gateways || []).join(' ');
  if (isCod(o.gateways)) return 'cod';
  if (/paytr|kredi|kart|card|iyzico|stripe|shopify.?payments|param/i.test(g)) return 'card';   // "Banka Kartı" karttir
  if (/havale|eft|banka|bank|transfer|manual|elden/i.test(g)) return 'havale';
  return 'other';
}
let ORD_PAY = 'all', ORD_RANGE = '14', OPAGE = 1, OSIZE = 25;
try { OSIZE = Number(localStorage.getItem('ordPageSize')) || 25; ORD_RANGE = localStorage.getItem('ordRange') || '14'; } catch { /* */ }
const RANGE_FETCH = { today: 2, yesterday: 2 };
function inOrdRange(t) {
  if (!t) return ORD_RANGE !== 'today' && ORD_RANGE !== 'yesterday';
  const x = Date.parse(t); const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  if (ORD_RANGE === 'today') return x >= d0.getTime();
  if (ORD_RANGE === 'yesterday') return x >= d0.getTime() - 864e5 && x < d0.getTime();
  return x >= Date.now() - (Number(ORD_RANGE) || 14) * 864e5;
}
function payCell(o) {
  if (o.ty) return '<span class="chip ty">Trendyol</span>';
  if (!o.financial) return '<span class="muted">—</span>';
  const cod = isCod(o.gateways), st = FIN[o.financial] || o.financial;
  const cls = /REFUND|VOID/.test(o.financial) ? 'refund' : o.financial === 'PAID' ? 'paid' : cod ? 'cod' : 'pending';
  const label = cod && o.financial === 'PENDING' ? 'Kapıda ödeme' : st;
  const sub = cod ? (o.financial === 'PENDING' ? 'Teslimatta tahsil' : 'Kapıda ödeme') : (o.gateways || []).join(', ');
  return `<span class="chip ${cls}">${esc(label)}</span>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`;
}
function printState(o) {
  const sr = sorOf(o.no);
  if (sr) return { key: 'sorunlu', html: `<span class="chip err">Sorunlu</span><div class="sub">${esc(sr.not || 'baskı durduruldu')}</div>` };
  // Tekrar baski (kirik / kayip): siparis gonderilmis ya da paketlenmis olsa da yeni baskisinin durumu gosterilir
  const tk = o.tekrarAt ? '<span class="chip tekrar">Tekrar baskı</span> ' : '';
  // Shopify'da "gonderildi" = basildi, paketlendi, gonderildi
  if (!tk && o.fulfillment === 'FULFILLED') return { key: 'printed', html: '<span class="chip printed">Gönderildi</span>' };
  // Paketlenmis = basilmis (paketlendikten sonra tasarimi duzeltilen siparis haric)
  if (!tk && o.packedAt && !(o.refreshedAt >= o.packedAt)) return { key: 'printed', html: '<span class="chip printed">Paketlendi</span>' };
  const l = o.local;
  if (!l || !l.files.length) return { key: 'nofile', html: tk + '<span class="muted small">Dosya yok</span>' };
  const n = l.files.filter((f) => f.printed).length;
  if (n === l.files.length) return { key: 'printed', html: tk + '<span class="chip printed">Basıldı</span>' };
  // Trendyol bekletmesi odeme beklemesi degildir (silinmis ya da tasarimi duzeltiliyor): ayri sayilir
  if (o.hold) return { key: /^Trendyol/.test(o.hold) ? 'tyhold' : isAddrHold(o.hold) ? 'adres' : 'hold', html: `<span class="chip hold">${holdLabel(o.hold)}</span><div class="sub">${esc(o.hold)}</div>` };
  const sheets = [...new Set(l.files.flatMap((f) => f.sheets))];
  return { key: 'unprinted', html: `${tk}<span class="chip ${n ? 'partial' : 'unprinted'}">${n ? `Kısmen (${n}/${l.files.length})` : 'Basılmadı'}</span><div class="sub">${sheets.length ? esc(sheets.join(', ')) : 'Sırada'}</div>` };
}
function renderOrdersPage() {
  const q = ($('#ordSearch').value || '').trim().toLocaleLowerCase('tr');
  const fmtDate = (t) => { if (!t) return '—'; const d = new Date(t); return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); };
  const money = (o) => (o.total == null ? '—' : o.total.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (o.currency === 'TRY' ? ' ₺' : ' ' + o.currency));
  const rows = ORD.rows.filter((o) => {
    const ps = printState(o).key;
    if (ORD_FILTER === 'note') { if (!o.note) return false; } else if (ORD_FILTER !== 'all' && ps !== ORD_FILTER) return false;
    if (!inOrdRange(o.createdAt)) return false;
    if (ORD_PAY !== 'all' && payCat(o) !== ORD_PAY) return false;
    if (!q) return true;
    return [String(o.no), o.name, o.city, o.shipping, ...(o.local ? o.local.files.map((f) => f.name) : [])].join(' ').toLocaleLowerCase('tr').includes(q);
  });
  const pages = Math.max(1, Math.ceil(rows.length / OSIZE));
  if (OPAGE > pages) OPAGE = pages;
  $('#ordPager').innerHTML = pagerHtml({ total: rows.length, pages }, OPAGE, OSIZE);
  $('#ordRows').innerHTML = rows.slice((OPAGE - 1) * OSIZE, OPAGE * OSIZE).map((o) => {
    const ps = printState(o);
    const files = o.local ? o.local.files.map((f) => `<div class="ord-file" data-path="${esc(f.path)}" title="Klasörde göster">${f.isNew ? '<span class="new-dot" title="Yeni"></span>' : ''}<span class="tag">${esc(f.size || '?')}</span><span class="fname">${esc(f.name)}</span></div>`).join('') : '';
    const items = !files && o.items && o.items.length ? `<div class="sub">${o.items.map((i) => esc(`${i.qty}× ${i.title}${i.variant ? ' / ' + i.variant : ''}`)).join('<br>')}</div>` : '';
    return `<tr class="${o.cancelled ? 'cancelled' : ''}${qtyOf(o.no) > 1 ? ' is-multi' : ''}${o.note ? ' has-note' : ''}${o.ty ? ' is-ty' : ''}">
      <td class="no"><div class="no-wrap">${eyeBtn(o.no)}<span>#${o.no}</span>${multiBadge(o.no)}</div>${o.cancelled ? '<div class="sub">İptal</div>' : ''}</td>
      <td>${fmtDate(o.createdAt)}</td>
      <td>${o.name ? esc(o.name) : '<span class="muted">—</span>'}${o.city ? `<div class="sub">${esc(o.city)}</div>` : ''}${noteHtml(o.no)}</td>
      <td>${payCell(o)}</td>
      <td>${o.shipping ? esc(o.shipping) : '<span class="muted">—</span>'}${o.fulfillment ? `<div class="sub">${esc(FUL[o.fulfillment] || o.fulfillment)}</div>` : ''}${o.packedAt && o.fulfillment !== 'FULFILLED' ? `<div class="pk-chipline"><span class="chip packed" title="${esc(o.packedBy ? o.packedBy + ' bilgisayarında paketlendi' : 'Paketlendi, kargoyu bekliyor')}">Paketlendi ${fmtD(o.packedAt)}</span></div>` : ''}</td>
      <td class="num">${money(o)}</td>
      <td><div class="ord-files">${files || items || '<span class="muted small">—</span>'}</div></td>
      <td>${ps.html}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="8" class="muted">Gösterilecek sipariş yok.</td></tr>';
  const inR = ORD.rows.filter((o) => inOrdRange(o.createdAt));
  const cnt = (k) => inR.filter((o) => printState(o).key === k).length;
  const nN = inR.filter((o) => o.note && !o.cancelled).length;
  $('#ordNoteCnt').textContent = nN ? String(nN) : '';
  $('#ordInfo').textContent = `${inR.length} sipariş · ${cnt('unprinted')} basılmadı · ${cnt('hold')} ödeme bekliyor` + (cnt('adres') ? ` · ${cnt('adres')} adres hatası` : '') + (ORD.fetchedAt ? ` · Shopify ${fmtTime(ORD.fetchedAt)}` : '');
}
async function loadOrdersPage(force, markSeen) {
  if (!ORD.rows.length) $('#ordRows').innerHTML = '<tr><td colspan="8" class="muted">Siparişler yükleniyor…</td></tr>';
  const al = await ordPageAl(() => window.api.ordersDetail(force, RANGE_FETCH[ORD_RANGE] || Number(ORD_RANGE) || 14));
  if (!al.guncel) return;
  const r = al.veri, once = ordSig();
  ORD = r; buildQty();
  const notes = [];
  if (r.error) notes.push(r.error);
  if (r.rows.length && !r.pii) notes.push('Müşteri adı ve şehir için Shopify uygulamasında “korunan müşteri verisi” (ad, adres) izni gerekiyor. İzin verilene kadar bu sütunlar boş kalır.');
  $('#ordNote').classList.toggle('hidden', !notes.length);
  $('#ordNote').textContent = notes.join(' ');
  renderOrdersPage();
  if (VIEW === 'sorunlu') renderSorunlu();
  if (ordSig() !== once) refreshLocal();   // urun adedi / not / odeme / gonderim degisti: dizilecekler, sayfalar ve kargo listesi yeniden cizilir
  if (markSeen) { await window.api.ordersSeen(); loadOrders(); }
}
$('#ordSearch').oninput = () => { OPAGE = 1; renderOrdersPage(); };
$('#ordRange').value = ORD_RANGE;
$('#ordRange').onchange = (e) => { ORD_RANGE = e.target.value; OPAGE = 1; try { localStorage.setItem('ordRange', ORD_RANGE); } catch { /* */ } renderOrdersPage(); loadOrdersPage(false); };
$('#ordPay').onchange = (e) => { ORD_PAY = e.target.value; OPAGE = 1; renderOrdersPage(); };
$('#ordPager').onclick = (e) => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; OPAGE = Number(b.dataset.pg); renderOrdersPage(); document.querySelector('#view-orders .ord-table').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
$('#ordPager').onchange = (e) => { if (!e.target.matches('[data-pgsize]')) return; OSIZE = Number(e.target.value) || 25; OPAGE = 1; try { localStorage.setItem('ordPageSize', String(OSIZE)); } catch { /* */ } renderOrdersPage(); };
// ---------- Gunun siparis sayisi (Bugun, Siparisler, Kargo fisleri basliklarinda) ----------
let TODAY = null;
async function loadToday(force) {
  try { const r = await window.api.todayStats(force); if (r && !r.error) TODAY = r; renderToday(r && r.error); watchAlerts(); } catch { /* */ }
}
function renderToday(err) {
  for (const el of document.querySelectorAll('[data-today]')) {
    if (!TODAY) { el.querySelector('.tp-num').textContent = '–'; el.querySelector('small').textContent = err ? 'Shopify bağlı değil' : 'yükleniyor…'; continue; }
    const d = TODAY.today - TODAY.yesterdaySoFar;
    el.querySelector('.tp-num').textContent = TODAY.today;
    el.classList.toggle('up', d > 0); el.classList.toggle('down', d < 0);
    el.querySelector('small').innerHTML = `${money(TODAY.revenue)} <span class="tp-sep">·</span> <span class="tp-delta">${d > 0 ? '+' + d : d < 0 ? '−' + Math.abs(d) : '±0'}</span> düne göre`;
    el.title = `Bugün ${TODAY.today} sipariş · dün bu saate kadar ${TODAY.yesterdaySoFar}, dün toplam ${TODAY.yesterday} (iptaller hariç) · ${fmtTime(TODAY.at)}`;
  }
}
loadToday();
setInterval(() => loadToday(), 3 * 60000);
$('#ordFilter').onclick = (e) => {
  const b = e.target.closest('button[data-f]'); if (!b) return;
  ORD_FILTER = b.dataset.f;
  for (const x of $('#ordFilter').children) x.classList.toggle('active', x === b);
  renderOrdersPage();
};
// Siparisler > Yenile: once yeni siparislerin dosyalarini indir, sonra listeyi Shopify'dan tazele
$('#btnOrdRefresh').onclick = async () => {
  const b = $('#btnOrdRefresh'); const label = b.lastChild.textContent;
  b.disabled = true; b.classList.add('busy'); b.lastChild.textContent = 'Yenileniyor…';
  try {
    const r = await window.api.checkNow();
    await loadOrdersPage(true, true);
    if (r && r.error) toast(r.error, true);
    else if (r && r.busy) toast('Liste yenilendi · dosya kontrolü zaten sürüyor, bitince inecek');
    else if (r && r.files && r.files.length) toast(`Liste yenilendi · ${r.files.length} yeni baskı dosyası indi`);
    else toast('Liste yenilendi · yeni baskı dosyası yok' + (r && r.pending && r.pending.length ? ' · bekleyen: ' + r.pending.join(', ') : ''));
  } finally { b.disabled = false; b.classList.remove('busy'); b.lastChild.textContent = label; }
};
// ---------- Kargo fisleri ----------
let KG = null, KFILTER = 'all';   // all | cod | geliver — Kargo fişleri her açılışta 'Tüm siparişler' ile başlar
// open = gonderilmemis siparisler, en eskisi en ustte (once o cikmali) | all = eldeki butun gonderiler, en yenisi ustte
let KSTATE = 'open';
// Arama: siparis numarasi ya da alici adi. Sekmeye ve "Gönderilmedi / Tümü" secimine bakmadan butun kargolarda arar
// (aranan siparis gonderilmis olabilir; "yok" denmesin).
let KQ = '';
const kQuery = () => KQ.trim().toLocaleLowerCase('tr');
function kMatch(r, q) {
  const num = q.replace(/[#\s]/g, '');
  // Rakam: siparis numarasi. Takip numarasi ancak uzun yazilinca aranir (4 haneli numara baska kargonun takip numarasina denk gelmesin)
  if (/^\d+$/.test(num)) return String(r.no || '').includes(num) || (num.length >= 8 && String(r.tracking || '').includes(num));
  return String(r.nm || '').toLocaleLowerCase('tr').includes(q) || String(r.tracking || '').toLocaleLowerCase('tr').includes(q);
}
// Sayfalama: sayfa basina 10/25/50/100 siparis (secim hatirlanir)
let KPAGE = 1, KSIZE = 25;
try { KSIZE = Number(localStorage.getItem('kargoPageSize')) || 25; } catch { /* */ }
function pageRows(rows) {
  const pages = Math.max(1, Math.ceil(rows.length / KSIZE));
  if (KPAGE > pages) KPAGE = pages;
  if (KPAGE < 1) KPAGE = 1;
  return { list: rows.slice((KPAGE - 1) * KSIZE, KPAGE * KSIZE), pages, total: rows.length };
}
function pagerHtml(pg, page, size) {
  if (!pg.total) return '';
  const from = (page - 1) * size + 1, to = Math.min(pg.total, page * size);
  const nums = [];
  for (let i = 1; i <= pg.pages; i++) if (i === 1 || i === pg.pages || Math.abs(i - page) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
  return `<div class="pg-info">${from}–${to} / ${pg.total} sipariş</div>
    <div class="pg-nav">${pg.pages > 1 ? `<button class="pg-btn" data-pg="${page - 1}" ${page === 1 ? 'disabled' : ''} title="Önceki sayfa">‹</button>${nums.map((n) => (n === '…' ? '<span class="pg-gap">…</span>' : `<button class="pg-btn ${n === page ? 'active' : ''}" data-pg="${n}">${n}</button>`)).join('')}<button class="pg-btn" data-pg="${page + 1}" ${page === pg.pages ? 'disabled' : ''} title="Sonraki sayfa">›</button>` : ''}</div>
    <label class="pg-size">Sayfada <select data-pgsize>${[10, 25, 50, 100].map((n) => `<option value="${n}" ${n === size ? 'selected' : ''}>${n}</option>`).join('')}</select> sipariş</label>`;
}
function renderPager(pg) { $('#kargoPager').innerHTML = pagerHtml(pg, KPAGE, KSIZE); }
const KSEL = new Set();
const money = (n) => (n == null ? '—' : Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺');
const fmtD = (t) => { if (!t) return '—'; const d = new Date(t); return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); };
// Tek liste: kapida odeme (DHL) ve standart kargo (Geliver) siparis numarasina gore birlikte
// Satir anahtari "cod:<id>" ya da "geliver:<id>" (kapida odeme kimligi gid://... oldugu icin ilk ":" ayirir)
const kKey = (r) => `${r.type}:${r.id}`;
const kSplit = (k) => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)]; };
function kSelectable(r) { return r.type === 'cod' ? !r.sorun && (r.etiketli || r.gonderim !== 'FULFILLED') : !!(r.pdfUrl || r.labelUrl); }
const codTodo = (o) => o.gonderim !== 'FULFILLED' && !o.sorun && !o.printedAt;
const gelTodo = (s) => s.kind === 'ready' && !s.printedAt && !s.shipped && s.status !== 'LABEL_PRINTED';
// Gonderilmemis: kargo firmasina henuz verilmemis siparis (Shopify'da "Gönderildi" degil)
const GEL_OPEN = ['CREATED', 'GOT_OFFERS', 'OFFER_ACCEPTED', 'TRACKING_CODE_CREATED', 'LABEL_PRINTED', 'FAILED'];
const kCancelled = (r) => !!(r.pay && /iptal/i.test(r.pay.hold || ''));
// Odemesi gelmemis (havale) ya da iade edilmis: su an gonderilemez, listenin sonunda durur
const kWaiting = (r) => r.type === 'geliver' && r.kind === 'offer' && !!(r.pay && r.pay.hold);
const kOpen = (r) => (r.type === 'cod' ? r.gonderim !== 'FULFILLED' : GEL_OPEN.includes(r.status) && !r.shipped && !(r.kind === 'offer' && kCancelled(r)));
const byNoAsc = (a, b) => (Number(a.no) || 0) - (Number(b.no) || 0) || String(a.date).localeCompare(String(b.date));
function kRowsAll(any) {
  const cod = (KG.cod || []).map((o) => ({ ...o, type: 'cod', date: o.tarih, nm: o.ad }));
  const gel = (KG.geliver || []).map((r) => ({ ...r, type: 'geliver', date: r.createdAt, nm: r.name }));
  let rows = cod.concat(gel);
  if (any) return rows;
  if (KFILTER === 'cod') rows = rows.filter((r) => r.type === 'cod');
  else if (KFILTER === 'geliver') rows = rows.filter((r) => r.type === 'geliver');
  return rows;
}
function allKRows() {
  const q = kQuery();
  if (q) {
    const num = q.replace(/[#\s]/g, ''), exact = (r) => (String(r.no || '') === num ? 0 : 1);   // tam tutan numara en ustte
    return kRowsAll(true).filter((r) => kMatch(r, q)).sort((a, b) => exact(a) - exact(b) || byNoAsc(a, b));
  }
  const rows = kRowsAll();
  if (KSTATE === 'open') return rows.filter(kOpen).sort((a, b) => (kWaiting(a) - kWaiting(b)) || byNoAsc(a, b));
  return rows.sort((a, b) => byNoAsc(b, a));
}
function setCounts() {
  const todoCod = (KG.cod || []).filter(codTodo).length;
  const todoGel = (KG.geliver || []).filter(gelTodo).length;
  const offers = (KG.geliver || []).filter((s) => s.kind === 'offer' && !kCancelled(s)).length;
  const errs = (KG.errors || []).length;
  for (const el of document.querySelectorAll('[data-count="labels"]')) { el.textContent = todoCod + todoGel; el.classList.toggle('hidden', !(todoCod + todoGel)); }
  for (const el of document.querySelectorAll('[data-count="errors"]')) { el.textContent = errs; el.classList.toggle('hidden', !errs); }
  return { todoCod, todoGel, offers, errs };
}
// Teklif bekleyen Geliver gonderisi: odeme durumu personel icin net olsun
function offerStatus(r) {
  const p = r.pay;
  if (p && p.hold) {
    const why = /iptal/i.test(p.hold) ? 'Sipariş iptal — kargo ALMAYIN, Geliver\'deki gönderiyi iptal edin'
      : /iade/i.test(p.hold) ? 'Ödeme iade edildi — kargo ALMAYIN'
      : 'Havale gelmeden kargo SATIN ALMAYIN';
    return `<span class="chip err">⚠ ${esc(p.hold)}</span><div class="sub warn-text">${why}</div>`;
  }
  if (!p) return `<span class="chip cod">${esc(r.statusText)}</span><div class="sub">Ödeme durumu okunamadı — Shopify'dan kontrol edin</div>`;
  if (!p.paid) return `<span class="chip cod">Ödeme alınmadı</span><div class="sub">Shopify: ${esc(p.financial || '—')} · kargo almayın</div>`;
  return `<span class="chip paid">Ödendi</span><div class="sub">${r.hepsijet ? 'Kargo satın alınabilir' : 'HepsiJet teklifi yok — Geliver\'de açın'}</div>`;
}
// Ust ozet: kapida odeme / Geliver sayilari + Geliver bakiyesi (500 TL ve altinda kirmizi)
function balanceHtml() {
  if (!KG || !(CFG && CFG.kargo && CFG.kargo.geliverToken)) return '';
  const avg = KG.avgCost || 167.19, lim = KG.lowBalance || 500;
  if (KG.balance == null && KG.balancePending) return '<div class="ks-item bal na"><small>Geliver bakiyesi</small><b>…</b><span class="ks-sub">okunuyor</span></div>';
  if (KG.balance == null) return KG.balanceLogin
    ? `<div class="ks-item bal na"><small>Geliver bakiyesi</small><b>—</b><span class="bal-link warn" data-glogin="1">Giriş yap</span></div>`
    : `<div class="ks-item bal na"><small>Geliver bakiyesi</small><b>—</b><span class="bal-link" data-glogin="1" title="${esc(KG.balanceError || '')}">Bağlan</span></div>`;
  const low = KG.balance <= lim;
  return `<div class="ks-item bal${low ? ' low' : ''}" title="Ortalama HepsiJet kargo ${money(avg)} (KDV dahil) · güncellendi ${fmtTime(KG.at)}"><small>Geliver bakiyesi</small><b>${money(KG.balance)}</b><span class="ks-sub">≈${Math.floor(KG.balance / avg)} kargo</span>${low ? `<span class="bal-link warn" data-url="https://app.geliver.io/payment">⚠ Bakiye ekle</span>` : ''}</div>`;
}
// Ust sekmeler: Tum siparisler | Kapida odeme | Geliver (sayi = yazdirilacak fis)
function renderSummaryStrip(c) {
  const tab = (f, label, n, sub) => `<button class="ks-tab ${f}${KFILTER === f ? ' on' : ''}" data-kf="${f}"><span>${label}</span>${n ? `<b title="Yazdırılacak kargo fişi">${n}</b>` : ''}${sub ? `<small>${sub}</small>` : ''}</button>`;
  $('#kargoSum').innerHTML = `
    <div class="ks-tabs">${tab('all', 'Tüm kargolar', c.todoCod + c.todoGel)}${tab('cod', 'Kapıda ödeme · DHL', c.todoCod)}${tab('geliver', 'Standart kargo · Geliver', c.todoGel, c.offers ? c.offers + ' teklif bekliyor' : '')}</div>
    ${c.errs ? `<button class="ks-item err" data-view="adres"><small>Adres hatası</small><b>${c.errs}</b><span class="ks-sub">fişi alınamıyor</span></button>` : ''}
    <span class="grow"></span>${balanceHtml()}`;
}
const KPRINT_IC = '<svg viewBox="0 0 24 24"><path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/></svg>';
// Satirin en sagindaki kargo fisi dugmesi: basilmamissa renkli, basildiysa sakin gri, sorunluysa kirmizi
const kBtn = (key, done, sr, title) => `<button class="btn kfis${done ? ' done' : ''}${sr ? ' sor' : ''}" data-kprint="${esc(key)}" title="${esc(title)}">${KPRINT_IC}<span>${done ? 'Tekrar yazdır' : 'Kargo fişi'}</span></button>`;
const DHL_TAKIP = 'https://www.dhlecommerce.com.tr/gonderitakip';
const gelUrl = (id) => 'https://app.geliver.io/shipments/' + encodeURIComponent(id);
const GELIVER_TAKIP = 'https://geliver.io/takip';
function renderKargo() {
  if (!KG) return;
  const c = setCounts();
  renderSummaryStrip(c);
  const notes = [];
  const k = (CFG && CFG.kargo) || {};
  const needSetup = !k.codKey && !k.geliverToken;
  $('#kargoSetup').classList.toggle('hidden', !needSetup);
  if (needSetup) $('#kargoSetup').innerHTML = setupHtml(setupChecks().slice(3), 'Kargo bağlantıları kurulmamış', 'Size verilen ayar dosyasını “İçe aktar” ile açın; anahtarlar kendiliğinden girilir.');
  if (KG.codError && k.codKey) notes.push('Kapıda ödeme: ' + KG.codError);
  if (KG.geliverError && k.geliverToken) notes.push('Geliver: ' + KG.geliverError);
  if (KG.codTest) notes.push('Etiket sunucusu DENEME modunda: kapıda ödeme fişleri “ÖRNEK” yazılı çıkar, DHL\'e kaydedilmez.');
  $('#kargoNote').classList.toggle('hidden', !notes.length); $('#kargoNote').textContent = notes.join(' · ');
  const kq = kQuery(), kDays = Math.min(60, Math.max(14, Number(k.days) || 14));
  const rows = allKRows(), openN = kRowsAll().filter(kOpen).length;
  for (const b of $('#kargoState').children) { b.classList.toggle('active', b.dataset.ks === KSTATE); if (b.dataset.ks === 'open') b.textContent = openN ? `Gönderilmedi (${openN})` : 'Gönderilmedi'; }
  for (const key of [...KSEL]) if (!rows.some((r) => kKey(r) === key)) KSEL.delete(key);
  const pg = pageRows(rows);
  const all = pg.list.filter(kSelectable);
  $('#kargoHead').innerHTML = `<tr><th class="cb">${all.length ? `<input type="checkbox" id="kAll" title="Bu sayfadakilerin hepsini seç (${all.length})" ${all.every((r) => KSEL.has(kKey(r))) ? 'checked' : ''}>` : ''}</th><th>Sipariş</th><th>Tarih</th><th>Alıcı</th><th>Adres</th><th>Kargo · ödeme</th><th>Durum</th><th class="act-h">Fiş</th></tr>`;
  renderPager(pg);
  $('#kargoRows').innerHTML = pg.list.map((r, ix) => {
    const key = kKey(r), can = kSelectable(r), sr = sorOf(r.no);
    // Gonderilmeyenlerde odemesi beklenenler sonda, ayri baslik altinda
    const div = !kq && KSTATE === 'open' && kWaiting(r) && (ix === 0 || !kWaiting(pg.list[ix - 1])) ? '<tr class="k-div"><td colspan="8">Ödemesi beklenenler · havale gelince gönderilir</td></tr>' : '';
    let st, act = '', extra = '';
    if (r.type === 'cod') {
      st = r.sorun ? `<span class="chip err">Adres hatası</span><div class="sub">${esc(r.sorun)}</div>`
        : r.printedAt ? `<span class="chip printed">Yazdırıldı ${fmtTime(r.printedAt)}${r.printedBy ? ' · ' + esc(r.printedBy) : ''}</span>`
        : r.etiketli ? '<span class="chip ready">DHL\'e kayıtlı</span>'
        : r.gonderim === 'FULFILLED' ? '<span class="chip pending">Gönderildi</span>' : '<span class="chip unprinted">Yazdırılmadı</span>';
      if (can) act = kBtn(key, !!(r.printedAt || r.etiketli), sr, 'Kapıda ödeme · DHL fişi');
      if (r.etiketli || r.gonderim === 'FULFILLED') extra += `<button class="btn ghost small" data-url="${DHL_TAKIP}" data-copy="${esc(r.no)}" data-copyhint="DHL sayfasında “Sipariş Numarası ile Sorgulama”ya yapıştırın" title="DHL eCommerce gönderi takip sayfasını açar; sipariş numarası panoya kopyalanır">Takip</button>`;
      if (r.printedAt) extra += `<button class="btn ghost small" data-kunmark="cod:${esc(r.no)}" title="Yazdırılmadı olarak işaretle">↺</button>`;
      if (r.admin) extra += `<button class="btn ghost small" data-url="${esc(r.admin)}" title="Shopify'da aç">Shopify</button>`;
    } else {
      const ready = r.kind === 'ready', gp = r.status === 'LABEL_PRINTED';   // gp: fisi Geliver panelinden yazdirilmis
      st = r.printedAt ? `<span class="chip printed">Yazdırıldı ${fmtTime(r.printedAt)}${r.printedBy ? ' · ' + esc(r.printedBy) : ''}</span>`
        : ready && gp ? '<span class="chip printed" title="Fiş Geliver panelinden yazdırılmış">Geliver’de yazdırıldı</span>'
        : ready ? `<span class="chip unprinted">Yazdırılmadı</span><div class="sub">${esc(r.statusText)}</div>`
        : r.kind === 'offer' ? offerStatus(r)
        : `<span class="chip pending">${esc(r.statusText)}</span>`;
      if (r.shipped && !r.printedAt) st = '<span class="chip pending">Gönderildi</span>';
      // Kargosu alinmis ama siparis iptal edilmis: gonderilmesin, Geliver'deki gonderi iptal edilsin
      if (ready && !r.shipped && kCancelled(r)) st = '<span class="chip err">Sipariş iptal</span><div class="sub warn-text">Göndermeyin · Geliver\'deki gönderiyi iptal edin</div>';
      if (can) act = kBtn(key, !(ready && !r.printedAt && !gp), sr, 'Geliver fişi · önizleyip yazdırır (ücret yok)');
      else if (r.kind === 'offer' && r.pay && r.pay.paid && !r.pay.hold && r.hepsijet) act = `<button class="btn kfis buyk" data-gbuy="${esc(r.id)}" title="HepsiJet teklifini kabul edip etiketi satın alır (Geliver bakiyesinden düşer)"><span>HepsiJet ile al · ${money(r.hepsijet.total)}</span></button>`;
      if (r.printedAt) extra += `<button class="btn ghost small" data-kunmark="geliver:${esc(r.id)}" title="Yazdırılmadı olarak işaretle">↺</button>`;
      extra += `<button class="btn ghost small" data-url="${esc(gelUrl(r.id))}" title="Bu gönderinin Geliver sayfasını açar">Geliver</button>`;
      if (r.tracking) extra += `<button class="btn ghost small" data-url="${GELIVER_TAKIP}" data-copy="${esc(r.tracking)}" data-copyhint="Geliver takip sayfasındaki “Takip Numarası” kutusuna yapıştırın" title="Geliver gönderi takip sayfasını açar; takip numarası panoya kopyalanır">Takip</button>`;
    }
    if (sr) st = `<span class="chip err">Sorunlu</span><div class="sub warn-text">${esc(sr.not || 'Müşteri değişiklik istedi')} — fişi basmayın</div>` + st;
    if (r.packedAt || packedAtOf(r.no)) st += `<div class="pk-chipline"><span class="chip packed">Paketlendi ${fmtD(r.packedAt || packedAtOf(r.no))}</span></div>`;
    const ship = r.type === 'cod'
      ? `<span class="chip cod">Kapıda ödeme</span><div class="sub">DHL · tahsilat ${money(r.tutar)}</div>`
      : `<span class="chip ship">Standart kargo</span><div class="sub">Geliver · ${esc(r.provider || 'teklif bekliyor')}${r.price != null ? ' · ' + money(r.price) : ''}${r.pay && r.pay.paid ? ' · ödendi' : ''}</div>`;
    const place = r.type === 'cod' ? [r.ilce, r.il].filter(Boolean).join(' / ') || r.sehir : [r.district, r.city].filter(Boolean).join(' / ');
    const held = r.type === 'geliver' && r.kind === 'offer' && r.pay && r.pay.hold;
    return `${div}<tr class="k-${r.type}${KSEL.has(key) ? ' sel' : ''}${held || sr ? ' held' : ''}${qtyOf(r.no) > 1 ? ' is-multi' : ''}${noteOf(r.no) ? ' has-note' : ''}">
      <td class="cb">${can ? `<input type="checkbox" data-ksel="${esc(key)}" ${KSEL.has(key) ? 'checked' : ''}>` : ''}</td>
      <td class="no"><div class="no-wrap">${r.no ? eyeBtn(r.no) : ''}<span>#${esc(r.no || '?')}</span>${r.no ? multiBadge(r.no) : ''}</div></td><td>${fmtD(r.date)}</td>
      <td>${esc(r.nm) || '—'}${r.no ? noteHtml(r.no) : ''}</td>
      <td class="addr">${esc(r.adres || r.address || '')}${place ? `<div class="sub">${esc(place)}</div>` : ''}</td>
      <td>${ship}</td><td>${st}</td><td class="act-c"><div class="act">${extra}${act}</div></td></tr>`;
  }).join('') || `<tr><td colspan="8" class="muted">${kq ? `“${esc(KQ.trim())}” ile eşleşen kargo yok. Son ${kDays} günün kargolarında arandı${kDays < 60 ? '; daha eskisi için Tercihler › Kargo fişleri’nde gün sayısını artırın' : ''}.` : KSTATE === 'open' ? '✓ Gönderilmeyi bekleyen sipariş yok.' : 'Gösterilecek sipariş yok.'}</td></tr>`;
  $('#kargoState').classList.toggle('dim', !!kq);
  $('#btnKargoPrint').disabled = !KSEL.size;
  $('#btnKargoPrint').lastChild.textContent = KSEL.size ? `Seçilenleri yazdır (${KSEL.size})` : 'Seçilenleri yazdır';
  $('#kargoInfo').textContent = kq ? `${rows.length} sonuç · gönderilenler dahil, son ${kDays} gün` : `Son ${kDays} gün` + (KG.at ? ` · güncellendi ${fmtTime(KG.at)}` : '');
  const bulk = KFILTER !== 'cod' ? (KG.geliver || []).filter((x) => x.kind === 'offer' && x.pay && x.pay.paid && !x.pay.hold && x.hepsijet) : [];
  $('#btnBulkBuy').classList.toggle('hidden', bulk.length < 2);
  if (bulk.length >= 2) $('#btnBulkBuy').textContent = `Ödenmişlerin hepsini HepsiJet ile al (${bulk.length} · ${money(bulk.reduce((a, x) => a + x.hepsijet.total, 0))})`;
  watchAlerts();
  renderAdres();
}
function renderAdres() {
  const rows = KG.errors || [];
  $('#adresRows').innerHTML = rows.map((e) => {
    let fix = '', note = '';
    if (e.geliver) {
      if (e.canSync) {
        note = `<div class="fix-ok">✓ Shopify'da düzeltilmiş: ${esc(e.shopText)}</div>`;
        fix = `<button class="btn primary small" data-gsync="${esc(e.id)}">Geliver'e aktar</button>`;
      } else if (e.shopText) note = `<div class="sub">Shopify'daki adres de aynı: önce Shopify'da düzeltin, sonra Yenile.</div>`;
      else if (e.shopNote) note = `<div class="sub">${esc(e.shopNote)}</div>`;
    } else if (e.source === 'cod' && e.tagged && e.gid) {
      note = `<div class="sub">Shopify'da düzelttiyseniz “Düzelttim”e basın; adres yeniden denetlenir.</div>`;
      fix = `<button class="btn primary small" data-codok="${esc(e.gid)}">Düzelttim</button>`;
    }
    return `<tr>
    <td class="no"><div class="no-wrap">${e.no ? eyeBtn(e.no) : ''}<span>#${esc(e.no || '?')}</span>${e.no ? multiBadge(e.no) : ''}</div></td>
    <td>${e.source === 'cod' ? '<span class="chip cod">Kapıda ödeme · DHL</span>' : '<span class="chip ship">Geliver</span>'}</td>
    <td>${esc(e.name || '—')}</td>
    <td class="addr">${esc(e.address || '')}${e.city ? `<div class="sub">${esc(e.city)}</div>` : ''}</td>
    <td><span class="chip err">Adres hatası</span><div class="sub">${esc(e.error)}</div>${note}</td>
    <td><div class="act">${fix}${e.link ? `<button class="btn small" data-url="${esc(e.link)}">Shopify'da düzelt</button>` : ''}${e.geliver ? `<button class="btn ghost small" data-url="${esc(gelUrl(e.id))}">Geliver</button>` : ''}</div></td>
  </tr>`;
  }).join('') || `<tr><td colspan="6" class="muted">${KG.codError && KG.geliverError ? 'Kargo bilgileri alınamadı: ' + esc(KG.codError) : '✓ Adres hatası olan sipariş yok.'}</td></tr>`;
}
async function loadKargo(force) {
  const r = await window.api.kargo(force);
  if (r.error) { toast(r.error, true); return; }
  KG = r; renderKargo(); renderHome();
}
$('#kargoSum').onclick = (e) => { const b = e.target.closest('[data-kf]'); if (!b) return; KFILTER = b.dataset.kf; KQ = ''; $('#kargoSearch').value = ''; KSEL.clear(); KPAGE = 1; renderKargo(); };
$('#kargoState').onclick = (e) => {
  const b = e.target.closest('[data-ks]'); if (!b) return;
  // Arama acikken secime basilirsa arama kapanir (liste o secime doner)
  if (KQ) { KQ = ''; $('#kargoSearch').value = ''; } else if (b.dataset.ks === KSTATE) return;
  KSTATE = b.dataset.ks; KSEL.clear(); KPAGE = 1; renderKargo();
};
$('#kargoSearch').oninput = (e) => { KQ = e.target.value; KSEL.clear(); KPAGE = 1; renderKargo(); };
async function refreshKargoBtn(b) {
  const label = b.lastChild.textContent;
  b.disabled = true; b.lastChild.textContent = 'Yenileniyor…';
  try { await loadKargo(true); toast(`Güncellendi · ${(KG && KG.errors ? KG.errors.length : 0)} adres hatası`); }
  finally { b.disabled = false; b.lastChild.textContent = label; }
}
$('#kargoPager').onclick = (e) => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; KPAGE = Number(b.dataset.pg); renderKargo(); $('#view-kargo').scrollTop = 0; document.querySelector('.kargo-table').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
$('#kargoPager').onchange = (e) => { if (!e.target.matches('[data-pgsize]')) return; KSIZE = Number(e.target.value) || 25; KPAGE = 1; try { localStorage.setItem('kargoPageSize', String(KSIZE)); } catch { /* */ } renderKargo(); };
$('#btnKargoRefresh').onclick = () => refreshKargoBtn($('#btnKargoRefresh'));
$('#btnAdresRefresh').onclick = () => refreshKargoBtn($('#btnAdresRefresh'));
$('#kargoRows').onchange = $('#kargoHead').onchange = (e) => {
  if (e.target.id === 'kAll') {
    const rows = pageRows(allKRows()).list.filter(kSelectable);
    for (const r of rows) e.target.checked ? KSEL.add(kKey(r)) : KSEL.delete(kKey(r));
  } else if (e.target.dataset.ksel) { e.target.checked ? KSEL.add(e.target.dataset.ksel) : KSEL.delete(e.target.dataset.ksel); }
  renderKargo();
};
// Anahtarlar "cod:<id>" / "geliver:<id>": turlere ayrilip sirayla yazdirma penceresi acilir
async function printKargo(keys) {
  if (!keys.length) return;
  const b = $('#btnKargoPrint'); b.disabled = true;
  toast('Fişler hazırlanıyor…');
  try {
    const by = { cod: [], geliver: [] };
    for (const key of keys) { const [t, id] = kSplit(key); if (by[t]) by[t].push(id); }
    let ok = false;
    for (const t of ['cod', 'geliver']) {
      if (!by[t].length) continue;
      const r = await window.api.labelsOpen(t, by[t]);
      if (r && r.error) toast(r.error, true); else if (r && r.ok) ok = true;
    }
    if (ok) KSEL.clear();
    if (KG) renderKargo();
  } finally { b.disabled = !KSEL.size; }
}
$('#btnKargoPrint').onclick = () => printKargo([...KSEL]);
window.api.on('kargo-updated', () => {
  const ty = loadTy();   // Trendyol fisleri de bu olayla isaretlenir
  if (VIEW === 'kargo' || VIEW === 'adres') loadKargo(false);
  else window.api.kargo(false).then(async (r) => { await ty; if (!r.error) { KG = r; setCounts(); } if (VIEW === 'sheets') loadSheets(); });
});
// Fis penceresindeki dugmenin adi: A4 etiket kagidinda fis yazdirilmaz, sayfaya eklenir
const pkPrintWord = () => (CFG && CFG.kargo && CFG.kargo.paper === 'a4x6' ? '“Sayfaya ekle”ye' : '“Yazdır”a');
// Fis A4 etiket kagidinda bekleyen sayfaya eklenir: kacinci goz oldugu, sayfa dolduysa yazdirildigi soylenir
function pkA4Text(a) {
  const cell = a.first >= 0 ? (a.first % 6) + 1 : 0;
  const ekle = a.replaced && !a.added ? `Kargo fişi A4 sayfasında zaten vardı (${cell}. göz).` : `Kargo fişi A4 sayfasına eklendi (${cell}. göz).`;
  if (a.printed) return `${ekle} Sayfa doldu ve yazdırıldı: ${a.printed} fişi bekleyen paketlere yapıştırın.` + (a.count ? ` Kalan ${a.count} fiş yeni sayfada bekliyor.` : '') + ' Sıradaki baskıyı okutun.';
  if (a.printError) return `${ekle} Sayfa doldu ama yazdırılamadı (${a.printError}); yazıcıyı kontrol edip üstteki “A4 sayfası” düğmesinden yazdırın. Sıradaki baskıyı okutun.`;
  return `${ekle} Sayfada ${a.count}/6 fiş var; 6 olunca kendiliğinden yazdırılır. Paketi fişini bekleyenlerin yanına koyun; sıradaki baskıyı okutun.`;
}
async function loadPrinters() {
  const list = await window.api.printers();
  const sel = $('#printerSelect'), cur = (CFG && CFG.kargo && CFG.kargo.printer) || '';
  sel.innerHTML = '<option value="">Varsayılan yazıcı</option>' + list.map((p) => `<option value="${esc(p.name)}">${esc(p.label)}${p.isDefault ? ' (varsayılan)' : ''}</option>`).join('');
  if (cur && !list.some((p) => p.name === cur)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(cur)}">${esc(cur)} (bulunamadı)</option>`);
  sel.value = cur;
}
// Telefondan takip
let PHONE_URL = '';
$('#btnPhoneLink').onclick = async () => {
  const b = $('#btnPhoneLink'); b.disabled = true; b.textContent = 'Hazırlanıyor…';
  try {
    const r = await window.api.phoneLink();
    if (!r || r.error) { $('#phoneQr').innerHTML = `<span class="small" style="color:var(--bad)">${esc((r && r.error) || 'Bağlantı alınamadı')}</span>`; return; }
    PHONE_URL = r.url;
    $('#phoneQr').innerHTML = `<img src="${r.qr}" alt="Telefon bağlantısı QR kodu">`;
    $('#btnPhoneCopy').classList.remove('hidden');
    $('#phoneOn').checked = r.enabled !== false;
    if (r.store === false) toast('Sunucuda durum deposu henüz kurulmamış; sayfa boş görünebilir.', true);
  } finally { b.disabled = false; b.textContent = 'Telefon bağlantısını göster'; }
};
$('#btnPhoneCopy').onclick = () => { if (PHONE_URL) { navigator.clipboard.writeText(PHONE_URL); toast('Bağlantı kopyalandı'); } };
$('#phoneOn').onchange = (e) => window.api.phoneEnable(e.target.checked);
$('#btnExport').onclick = async () => { const r = await window.api.settingsExport(); if (r && r.ok) toast('Ayarlar kaydedildi: ' + r.file); };
$('#btnImport').onclick = doImport;

$('#btnResetFiles').onclick = async () => {
  const r = await window.api.resetFiles();
  if (r.error) return toast(r.error, true);
  if (r.canceled) return;
  toast(`Sıfırlandı: ${r.folders} klasör, ${r.files} dosya silindi`);
  ORD = { rows: [] };
  refreshAll();
};
$('#toolFolder').onclick = () => CFG && window.api.openPath(CFG.downloadDir);
$('#ordMode').onclick = (e) => {
  const b = e.target.closest('button[data-m]'); if (!b) return;
  for (const x of $('#ordMode').children) x.classList.toggle('active', x === b);
  $('#ordTableWrap').classList.toggle('hidden', b.dataset.m !== 'table');
  $('#ordFilesWrap').classList.toggle('hidden', b.dataset.m !== 'files');
};

// ---------- Bugun: gunun isleri (infografik) ----------
const IC = {
  down: '<svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="11" rx="1"/><rect x="13" y="3" width="8" height="5" rx="1"/><rect x="13" y="10" width="8" height="4" rx="1"/><rect x="3" y="16" width="18" height="5" rx="1"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><path d="M12 7v4M12 14h.01"/></svg>',
  card: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
};
function setupChecks() {
  const k = (CFG && CFG.kargo) || {};
  return [
    { ok: !!(CFG && CFG.shop && CFG.clientId && CFG.clientSecret), label: 'Shopify bağlantısı', fix: 'shop' },
    { ok: !!(ORDR && ORDR.exists), label: 'İndirme klasörü', fix: 'dirs' },
    { ok: !!PSFOUND, label: 'Photoshop', fix: 'print' },
    { ok: !!k.codKey, label: 'Kapıda ödeme (DHL) bağlantısı', fix: 'kargo' },
    { ok: !!k.geliverToken, label: 'Geliver bağlantısı', fix: 'kargo' },
    { ok: !!k.printer, label: 'Etiket yazıcısı seçildi', fix: 'kargo' },
  ];
}
function setupHtml(checks, title, text) {
  return `<h3>${esc(title)}</h3><p>${esc(text)}</p>
    <div class="checks">${checks.map((c) => `<div class="check-item ${c.ok ? 'ok' : 'no'}"><span class="ci">${c.ok ? '✓' : '!'}</span><span>${esc(c.label)}${c.ok ? '' : ' — eksik'}</span></div>`).join('')}</div>
    <div class="setup-actions"><button class="btn primary" data-import="1">Ayar dosyasını içe aktar…</button><button class="btn" data-prefs="${esc((checks.find((c) => !c.ok) || {}).fix || 'app')}">Tercihleri aç</button></div>`;
}
// ---------- Sesli / bildirimli uyarilar ----------
const WATCH = { orders: null, errors: null, low: null };
function beep(kind) {
  if (CFG && CFG.sound === false) return;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    // stop: paketleme durdu (uc alcak ses) · done: paket kapandi · tick: ara adim
    const notes = { bad: [[520, 0], [390, 0.16]], stop: [[300, 0], [300, 0.24], [300, 0.48]], done: [[660, 0], [880, 0.1], [1175, 0.2]], tick: [[880, 0]] }[kind] || [[740, 0], [988, 0.13]];
    for (const [f, t] of notes) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = kind === 'stop' ? 'square' : 'sine'; o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, ac.currentTime + t); g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.22);
      o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.25);
    }
    setTimeout(() => ac.close(), 1200);
  } catch { /* */ }
}
function watchAlerts() {
  if (TODAY) {
    if (WATCH.orders != null && TODAY.today > WATCH.orders) { const n = TODAY.today - WATCH.orders; beep('good'); window.api.notify('Yeni sipariş', `${n} yeni sipariş geldi · bugün toplam ${TODAY.today}`); }
    WATCH.orders = TODAY.today;
  }
  if (KG) {
    const e = (KG.errors || []).length;
    if (WATCH.errors != null && e > WATCH.errors) { beep('bad'); window.api.notify('Adres hatası', `${e - WATCH.errors} siparişte adres hatası var; kargo fişi alınamıyor.`); }
    WATCH.errors = e;
    if (KG.balance != null) {
      const low = KG.balance <= (KG.lowBalance || 500);
      if (WATCH.low === false && low) { beep('bad'); window.api.notify('Geliver bakiyesi azaldı', `Bakiye ${money(KG.balance)} — bakiye ekleyin.`); }
      WATCH.low = low;
    }
  }
}
async function renderSummary() {
  let d = {};
  try { d = await window.api.daySummary(); } catch { /* */ }
  $('#sumDate').textContent = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
  const cell = (n, l, c = '') => `<div class="sum-cell ${c}"><b>${n}</b><span>${l}</span></div>`;
  $('#homeSum').innerHTML = [
    cell(TODAY ? TODAY.today : '–', 'sipariş geldi', 'green'),
    cell(TODAY ? money(TODAY.revenue).replace(',00', '') : '–', 'ciro'),
    cell(d.files ?? '–', 'baskı dosyası indi'),
    cell(d.sheets ?? '–', 'sayfa basıldı'),
    cell(d.labels ?? '–', 'kargo fişi yazdırıldı'),
    cell(d.packed ?? '–', 'paket kapandı'),
    cell(d.bought ? money(d.spent).replace(',00', '') : '0 ₺', `kargo harcaması${d.bought ? ` (${d.bought})` : ''}`),
  ].join('');
}
function renderFeed() {
  const el = $('#homeFeed'); if (!el) return;
  const rows = LOGS.filter((e) => e.level !== 'info').slice(-7).reverse();
  el.innerHTML = rows.map((e) => `<div class="feed-row ${e.level}"><span class="feed-dot"></span><span class="feed-msg">${esc(e.msg)}</span><time>${fmtTime(e.t)}</time></div>`).join('') || '<div class="muted small">Bugün henüz bir olay yok.</div>';
}
function renderHome() {
  const checks = setupChecks();
  const missing = checks.filter((c) => !c.ok);
  const sc = $('#setupCard');
  sc.classList.toggle('hidden', !missing.length);
  if (missing.length) sc.innerHTML = setupHtml(checks, 'Kurulumu tamamlayın', 'Bazı bağlantılar eksik. En kolayı: diğer bilgisayardan ya da size verilen ayar dosyasını “İçe aktar” ile açmak.');
  const p = PLAN || { sheets: [], held: [], waiting: [], placed: 0, count: 0 };
  const unprintedSheets = (SHEETS || []).filter((s) => !s.printedAt).length;
  const newFiles = (ORDR && ORDR.newCount) || 0;
  const totalFiles = ORDR ? ORDR.groups.reduce((a, g) => a + g.files.length, 0) : 0;
  const todoCod = KG ? (KG.cod || []).filter((o) => o.gonderim !== 'FULFILLED' && !o.sorun && !o.printedAt).length : 0;
  const todoGel = KG ? (KG.geliver || []).filter((x) => x.kind === 'ready' && !x.printedAt && x.status !== 'LABEL_PRINTED').length : 0;
  // Baski alti kodu acikken baskilar kimligini ustunde tasir: fis onceden yazdirilmaz, paketlemede cikar
  const kodOn = !!(CFG && CFG.print && CFG.print.strip && CFG.print.strip.enabled);
  const pkc = (PKL && PKL.counts) || {};
  const steps = [
    { n: 1, ic: IC.down, c: 'c-blue', title: 'Siparişler indi', big: newFiles, unit: 'yeni dosya', sub: `Son 7 günde ${totalFiles} dosya. Program her ${CFG ? CFG.intervalMin : '?'} dakikada bir kendisi kontrol eder.`, btn: ['Siparişlere git', 'orders'], todo: false },
    { n: 2, ic: IC.grid, c: 'c-violet', title: 'Tasarımları diz', big: p.sheets.length, unit: 'sayfa', sub: p.placed ? `${p.placed} baskı dizilmeyi bekliyor.` : 'Dizilecek baskı yok.', btn: ['Tasarımları dizmeye git', 'plan'], todo: p.sheets.length > 0 },
    { n: 3, ic: IC.print, c: 'c-green', title: 'Baskı al', big: unprintedSheets, unit: 'sayfa', sub: unprintedSheets ? 'Photoshop’ta kontrol edip Print ile basın.' : 'Bekleyen baskı sayfası yok.', btn: ['Baskı almaya git', 'sheets'], todo: unprintedSheets > 0 },
    kodOn
      ? { n: 4, ic: IC.box, c: 'c-orange', title: 'Paketle', big: pkc.waiting == null ? '–' : pkc.waiting, unit: 'sipariş', sub: 'Baskıdaki kodu okutun; kargo fişi o anda çıkar. Fişleri önceden yazdırmayın.', btn: ['Paketlemeyi aç', 'pack'], todo: pkc.waiting > 0 }
      : { n: 4, ic: IC.box, c: 'c-orange', title: 'Kargo fişlerini yazdır', big: KG ? todoCod + todoGel : '–', unit: 'fiş', sub: KG ? `Kapıda ödeme ${todoCod} · Geliver ${todoGel}` : 'Kargo bağlantısı kurulunca görünür.', btn: ['Kargo fişlerine git', 'kargo'], todo: todoCod + todoGel > 0 },
  ];
  $('#homeFlow').innerHTML = steps.map((st) => `<div class="step ${st.todo ? 'todo' : st.big === 0 ? 'done' : ''}">
      <div class="step-top"><span class="step-no">${st.big === 0 && !st.todo ? '✓' : st.n}</span><span class="step-title">${esc(st.title)}</span><span class="step-ic ${st.c}">${st.ic}</span></div>
      <div class="step-big">${esc(st.big)}<small>${esc(st.unit)}</small></div>
      <div class="step-sub">${esc(st.sub)}</div>
      <button class="btn${st.todo ? ' primary' : ''}" data-view="${st.btn[1]}">${esc(st.btn[0])}</button>
    </div>`).join('');
  const alerts = [];
  const errs = KG ? (KG.errors || []).length : 0;
  if (errs) alerts.push({ c: 'red', ic: IC.pin, t: `${errs} siparişte adres hatası`, s: 'Kargo fişi alınamıyor, tasarımı da basılmıyor; Shopify’da düzeltin.', btn: ['İncele', 'adres'] });
  if (p.held && p.held.filter((h) => !h.sorunlu && !h.ty && !h.adres).length) alerts.push({ c: 'red', ic: IC.card, t: `${p.held.filter((h) => !h.sorunlu && !h.ty && !h.adres).length} baskı ödeme bekliyor`, s: 'Havale ödemesi gelmeden basılmaz.', btn: ['Gör', 'plan'] });
  { const te = TY.rows.reduce((a, r) => a + r.items.filter((it) => it.state === 'hata' || (it.state === 'iniyor' && it.error)).length, 0); if (te) alerts.push({ c: 'red', ic: IC.alert || IC.clock, t: `${te} Trendyol baskı dosyası hazırlanamadı`, s: 'Teeinblue dosyayı üretemedi; Trendyol ekranından yeniden deneyin.', btn: ['Gör', 'trendyol'] }); }
  { const so = Object.keys(SOR || {}).length; if (so) alerts.push({ c: 'red', ic: IC.alert || IC.clock, t: `${so} sorunlu sipariş`, s: 'Baskı ve kargo durduruldu; sorun çözülünce geri alın.', btn: ['Gör', 'sorunlu'] }); }
  if (pkc.shelfOld) alerts.push({ c: 'orange', ic: IC.box, t: `${pkc.shelfOld} paket önceki günden rafta`, s: 'Paketlendi ama kargo firması teslim almadı. Bugün ilk bunları verin; yeniden hazırlamayın.', btn: ['Gör', 'pack'] });
  // Siradaki is: personel ne yapacagini dusunmesin
  let nx;
  if (missing.length) nx = { t: 'Kurulumu tamamlayın', s: 'Eksik bağlantılar var; ayar dosyasını içe aktarmak en kolayı.', b: 'Ayar dosyasını içe aktar…', a: 'data-import="1"', c: 'blue' };
  else if (errs) nx = { t: `${errs} siparişte adres hatası var`, s: 'Kargo fişi alınamıyor, tasarımı da basılmıyor. Shopify’da düzeltip “Geliver’e aktar” ya da Yenile.', b: 'Adres hatalarını aç', a: 'data-view="adres"', c: 'red' };
  else if (unprintedSheets) nx = { t: `${unprintedSheets} hazır sayfa basılmayı bekliyor`, s: 'Photoshop’ta kontrol edip yazdırın.', b: 'Baskı almaya git', a: 'data-view="sheets"', c: 'green' };
  else if (p.sheets.length) nx = { t: `${p.sheets.length} sayfa hazırlanmayı bekliyor`, s: `${p.placed} baskı rulo sayfalarına dizilecek.`, b: 'Tasarımları dizmeye git', a: 'data-view="plan"', c: 'violet' };
  else if (kodOn && pkc.waiting) nx = { t: `${pkc.waiting} sipariş paketlenmeyi bekliyor`, s: 'Baskısı alındı. Paketleme ekranında kodu okutun; fiş orada çıkar.', b: 'Paketlemeyi aç', a: 'data-view="pack"', c: 'green' };
  else if (!kodOn && KG && todoCod + todoGel) nx = { t: `${todoCod + todoGel} kargo fişi yazdırılacak`, s: `Kapıda ödeme ${todoCod} · Geliver ${todoGel}`, b: 'Kargo fişlerine git', a: 'data-view="kargo"', c: 'orange' };
  else if (pkc.waiting) nx = { t: `${pkc.waiting} sipariş paketlenmeyi bekliyor`, s: 'Baskısı alındı. Paketleme ekranında sipariş numarasını yazın ya da fişteki barkodu okutun.', b: 'Paketlemeyi aç', a: 'data-view="pack"', c: 'green' };
  else if (KG && (KG.geliver || []).some((x) => x.kind === 'offer' && x.pay && x.pay.paid && x.hepsijet)) { const n = KG.geliver.filter((x) => x.kind === 'offer' && x.pay && x.pay.paid && x.hepsijet).length; nx = { t: `${n} ödenmiş siparişin kargosu alınmadı`, s: 'Geliver › Teklif bekleyen’den HepsiJet ile alın.', b: 'Teklif bekleyenleri aç', a: 'data-view="kargo" data-kgo="offer"', c: 'orange' }; }
  else nx = { t: 'Her şey yolunda', s: 'Bekleyen iş yok. Yeni sipariş gelince burada görünür.', b: '', a: '', c: 'ok' };
  $('#homeNext').className = 'next ' + nx.c + (missing.length ? ' hidden' : '');
  $('#homeNext').innerHTML = `<span class="next-ic">${nx.c === 'ok' ? '✓' : '→'}</span><div><small>Sıradaki iş</small><b>${esc(nx.t)}</b><span class="muted">${esc(nx.s)}</span></div>${nx.b ? `<button class="btn primary" ${nx.a}>${esc(nx.b)}</button>` : ''}`;
  renderSummary(); renderFeed();
  $('#homeAlerts').innerHTML = alerts.map((a) => `<div class="alert ${a.c}"><span class="a-ic c-${a.c}">${a.ic}</span><div><b>${esc(a.t)}</b><span class="muted">${esc(a.s)}</span></div><button class="btn small" data-view="${a.btn[1]}">${esc(a.btn[0])}</button></div>`).join('');
}
async function doImport() {
  const r = await window.api.settingsImport();
  if (!r || r.canceled) return;
  if (r.error) return toast(r.error, true);
  CFG = r.config; fillSettings(CFG); loadPrinters(); renderAuto(); toast('Ayarlar içe aktarıldı');
  KG = null; await loadKargo(true); renderHome();
}

// ---------- Tercihler gezinme ----------
function gotoPref(id) {
  const el = document.getElementById(id); if (!el) return;
  $('#settingsForm').scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' });
  for (const a of document.querySelectorAll('.pref-nav a')) a.classList.toggle('active', a.dataset.goto === id);
}
$('#settingsForm').addEventListener('scroll', () => {
  const f = $('#settingsForm'); let cur = 'set-app';
  for (const a of document.querySelectorAll('.pref-nav a')) { const h = document.getElementById(a.dataset.goto); if (h && h.offsetTop - 40 <= f.scrollTop) cur = a.dataset.goto; }
  if (f.scrollTop + f.clientHeight >= f.scrollHeight - 4) cur = 'set-reset';
  for (const a of document.querySelectorAll('.pref-nav a')) a.classList.toggle('active', a.dataset.goto === cur);
});
$('#btnCancel').onclick = () => { if (CFG) fillSettings(CFG); openDrawer(false); };
$('#btnRedownload').onclick = async () => {
  const n = parseInt($('#redoFrom').value, 10);
  if (!(n > 0)) return toast('Sipariş numarası girin (ör. 2266).', true);
  const b = $('#btnRedownload'); b.disabled = true; b.textContent = 'İndiriliyor…';
  try {
    const r = await window.api.redownload(n, $('#redoUnshipped').checked);
    if (r && r.busy) toast('Şu an kontrol yapılıyor, birazdan tekrar deneyin.', true);
    else if (r && r.error) toast(r.error, true);
    else { toast(`#${n} ve sonrası: ${r.files.length} dosya indi` + (r.skipped ? `, ${r.skipped} zaten vardı` : '') + (r.shipped ? `, gönderilmiş ${r.shipped} sipariş atlandı` : '') + (r.packedSkip ? `, paketlenmiş ${r.packedSkip} sipariş atlandı` : '') + (r.prepared ? `, kargo fişi yazdırılmış ${r.prepared} sipariş atlandı` : '')); refreshAll(); }
  } finally { b.disabled = false; b.textContent = 'Yeniden indir'; }
};
$('#btnPrintAll').onclick = () => doPrint(SHEETS.filter((s) => !s.printedAt).map((s) => s.path).reverse(), true);
// Hepsini yeniden diz: basilmamis sayfalarin hepsi bozulur, tasarimlari yeniden dizilir. Onay ve bozulamayan sayfalarin
// aciklamasi ana surecte programin kendi penceresiyle gosterilir; burada yalnizca sonuc bildirilir.
$('#btnSheetsReset').onclick = async () => {
  RESETTING = true; $('#btnSheetsReset').disabled = true;
  let r;
  try { r = await window.api.sheetsReset(); } catch (e) { r = { error: e.message }; } finally { RESETTING = false; }
  if (r && r.error) toast(r.error, true);
  else if (r && !r.canceled) {
    const kalan = (r.kept || 0) + ((r.failed || []).length);
    if (r.count) toast(`${r.count} sayfa bozuldu, tasarımları yeniden dizilecek. “Tasarımları diz” ekranında “Sayfaları hazırla”ya basın.${kalan ? ` ${kalan} sayfa yerinde kaldı.` : ''}`);
    else if (kalan) toast(`Sayfalar bozulamadı; ${kalan} sayfa yerinde kaldı.`, true);
    else toast('Bozulacak sayfa kalmamış.');   // onay beklerken sayfalar baska bilgisayarda basildi isaretlendi
  }
  $('#btnSheetsReset').lastChild.textContent = 'Hepsini yeniden diz';
  await refreshAll();
};
window.api.on('sheets-resetting', () => { $('#btnSheetsReset').lastChild.textContent = 'Bozuluyor…'; });
$('#btnSettings').onclick = () => openDrawer(true);
$('#btnCloseSettings').onclick = $('#drawerBg').onclick = () => openDrawer(false);
$('#btnSave').onclick = async () => {
  const r = await window.api.saveConfig(readSettings());
  CFG = r.config; fillSettings(CFG); setPsFound(r.photoshop); renderAuto(); openDrawer(false); toast('Ayarlar kaydedildi');
  $('#tyTestOut').textContent = ''; loadTy();
  if (CFG.kargo && (CFG.kargo.geliverToken || CFG.kargo.codKey)) window.api.kargo(true).then((x) => { if (!x.error) { KG = x; setCounts(); if (VIEW === 'kargo' || VIEW === 'adres') renderKargo(); } });
};
$('#actToggle').onclick = () => $('#activity').classList.toggle('open');
$('#actFilter').onclick = (e) => {
  const b = e.target.closest('button[data-f]'); if (!b) return;
  ACT_F = b.dataset.f;
  for (const x of $('#actFilter').children) x.classList.toggle('active', x === b);
  for (const row of $('#logList').children) row.classList.toggle('f-hide', ACT_F === 'ok' ? !row.classList.contains('ok') : ACT_F === 'bad' ? !(row.classList.contains('warn') || row.classList.contains('error')) : false);
};
$('#btnCopyLog').onclick = async () => {
  const txt = LOGS.slice(-200).map((e) => `${new Date(e.t).toLocaleString('tr-TR')} [${e.level}] ${e.msg}`).join('\n');
  try { await navigator.clipboard.writeText(`Tuhalf Print ${STATUS.version || ''}\n` + txt); toast('Etkinlik kopyalandı'); } catch { toast('Kopyalanamadı', true); }
};
$('#btnAllLogs').onclick = () => $('#activity').classList.add('open');
// Toplu HepsiJet alimi
$('#btnBulkBuy').onclick = async () => {
  const ids = (KG.geliver || []).filter((x) => x.kind === 'offer' && x.pay && x.pay.paid && !x.pay.hold && x.hepsijet).map((x) => x.id);
  if (!ids.length) return;
  const b = $('#btnBulkBuy'); const label = b.textContent; b.disabled = true; b.textContent = 'Kontrol ediliyor…';
  try {
    const r = await window.api.geliverBuyBulk(ids);
    if (r.canceled) return;
    if (r.error) { toast(r.error, true); return; }
    toast(`${r.bought.length} etiket alındı (${money(r.total)})` + (r.failed.length ? ` · ${r.failed.length} hata, etkinliğe bakın` : '') + '. Fişler hazırlanıyor…', !!r.failed.length);
    for (let i = 0; i < 5 && r.bought.length; i++) {
      await new Promise((ok) => setTimeout(ok, 2500));
      const k2 = await window.api.kargo(true); if (!k2.error) { KG = k2; renderKargo(); }
      const ready = (KG.geliver || []).filter((x) => r.bought.includes(x.id) && (x.pdfUrl || x.labelUrl)).map((x) => x.id);
      if (ready.length === r.bought.length || (i === 4 && ready.length)) { const o = await window.api.labelsOpen('geliver', ready); if (o && o.error) toast(o.error, true); return; }
    }
  } finally { b.disabled = false; b.textContent = label; }
};

// ---------- Guncelleme ----------
let UPD = {};
function renderUpdate() {
  const u = UPD, s = u.state;
  $('#updCurrent').textContent = 'v' + (u.current || '—');
  const when = u.checkedAt ? ` · son kontrol ${fmtTime(u.checkedAt)}` : '';
  const map = {
    dev: ['Geliştirme modunda güncelleme kontrolü kapalı.', 'Geliştirme', 'upd-idle'],
    idle: ['Güncellemeler otomatik kontrol edilir.', 'Bekliyor', 'upd-idle'],
    checking: ['Yeni sürüm aranıyor…', 'Kontrol ediliyor', 'upd-idle'],
    none: ['En güncel sürümü kullanıyorsunuz' + when + '.', 'Güncel', 'upd-ok'],
    available: [`v${u.latest} yayınlandı. İndirme sayfası açılır.`, 'Yeni sürüm', 'upd-new'],
    downloading: [`v${u.latest} indiriliyor… %${u.percent || 0}`, 'İndiriliyor', 'upd-new'],
    ready: [`v${u.latest} indirildi. Program kapanıp yeni sürümle açılır.`, 'Kuruluma hazır', 'upd-new'],
    error: [(u.error || 'Bilinmeyen hata') + when, 'Hata', 'upd-err'],
  };
  const [text, chip, cls] = map[s] || map.idle;
  $('#updText').textContent = text;
  $('#updChip').textContent = chip; $('#updChip').className = 'chip ' + cls;
  $('#updBarWrap').classList.toggle('hidden', s !== 'downloading');
  $('#updBar').style.width = (u.percent || 3) + '%';
  $('#updNotes').classList.toggle('hidden', !(u.notes && (s === 'ready' || s === 'available' || s === 'downloading')));
  $('#updNotes').textContent = u.notes || '';
  $('#btnUpdCheck').disabled = s === 'checking' || s === 'downloading' || s === 'dev';
  const inst = $('#btnUpdInstall');
  inst.classList.toggle('hidden', !(s === 'ready' || s === 'available'));
  inst.textContent = s === 'available' ? 'İndirme sayfasını aç' : 'Yeniden başlat ve güncelle';
  inst.disabled = !!STATUS.job;

  const top = $('#btnUpdateTop');
  top.classList.toggle('hidden', !['ready', 'available', 'downloading'].includes(s));
  top.classList.toggle('soft', s === 'downloading');
  $('#updTopText').textContent = s === 'downloading' ? `Güncelleme iniyor %${u.percent || 0}` : `v${u.latest} hazır · Güncelle`;
}
$('#btnUpdCheck').onclick = async () => { UPD = await window.api.updateCheck(); renderUpdate(); };
async function doInstall() {
  if (STATUS.job) return toast('Photoshop işlemi bitince güncelleyin.', true);
  const ok = await window.api.updateInstall();
  if (!ok) toast('Güncelleme şu an kurulamadı.', true);
}
$('#btnUpdInstall').onclick = doInstall;
$('#btnUpdateTop').onclick = () => (UPD.state === 'ready' ? doInstall() : openDrawer(true));
window.api.on('update', (u) => { UPD = u; renderUpdate(); });

window.api.on('status', (s) => { const wasJob = STATUS.job; STATUS = s; renderStatus(); renderUpdate(); if (wasJob && !s.job) refreshAll(); });
window.api.on('log', addLog);
window.api.on('refresh', () => { refreshAll(); loadToday(); loadTy(); });

(async () => {
  const d = await window.api.init();
  CFG = d.config; STATUS = d.status;
  document.body.classList.toggle('mac', d.status.platform === 'darwin');
  document.body.classList.toggle('win', d.status.platform === 'win32');
  $('#ver').textContent = `v${d.status.version}`;
  fillSettings(CFG); setPsFound(d.photoshop); loadPrinters(); renderAuto();
  if (d.a4) A4S = { cap: d.a4.cap || 6, count: d.a4.count || 0 };
  renderA4Chip();
  if (CFG.kargo && (CFG.kargo.geliverToken || CFG.kargo.codKey)) window.api.kargo(false).then((r) => { if (!r.error) { KG = r; setCounts(); renderHome(); } });
  setView('home');
  UPD = d.update || {}; renderUpdate();
  d.logs.forEach(addLog);
  renderStatus();
  loadTy();
  await refreshAll();
  // Coklu urun isaretleri icin siparis listesini arka planda yukle
  window.api.ordersDetail(false, 14).then((r) => { if (r && r.rows && !ORD.rows.length) { ORD = r; buildQty(); if (KG) renderKargo(); loadPlan(); loadSheets(); } }).catch(() => {});

  setInterval(renderStatus, 30000);
})();


// ================= Siparis detay paneli =================
let OD_NO = null;
async function openOrder(no) {
  no = Number(String(no).replace(/\D/g, ''));
  if (!no) return;
  OD_NO = no;
  $('#odNo').textContent = '#' + no; $('#odSub').textContent = 'Yükleniyor…';
  $('#odBody').innerHTML = '<div class="muted small">Yükleniyor…</div>'; $('#odPreview').innerHTML = '';
  $('#od').classList.add('open'); $('#odBg').classList.remove('hidden');
  const d = await window.api.orderInfo(no);
  if (OD_NO !== no) return;
  const row = (ORD.rows || []).find((o) => o.no === no) || d.order || {};
  const name = row.name || (d.cod && d.cod.ad) || (d.geliver && d.geliver.name) || '';
  const city = row.city || (d.cod && [d.cod.ilce, d.cod.il || d.cod.sehir].filter(Boolean).join(' / ')) || (d.geliver && [d.geliver.district, d.geliver.city].filter(Boolean).join(' / ')) || '';
  const T = d.trendyol || null;
  $('#odSub').textContent = T ? ['Trendyol', T.name, fmtD(T.createdAt)].filter(Boolean).join(' · ') : [name, city, row.createdAt ? fmtD(row.createdAt) : ''].filter(Boolean).join(' · ') || 'Sipariş bilgisi Shopify listesinde yok';
  const sec = (title, body) => `<section class="od-sec"><h5>${title}</h5>${body}</section>`;
  const parts = [];
  // durum ozeti
  const ps = row.no ? printState({ ...row, local: d.files.length ? { files: d.files.map((f) => ({ ...f, printed: d.sheets.length > 0 && d.sheets.every((x) => x.printedAt) })) } : null, hold: d.hold }) : null;
  parts.push(`<div class="od-chips">${row.financial ? payCell(row) : ''}${ps ? `<div>${ps.html}</div>` : ''}${d.addrError ? '<span class="chip err">Adres hatası</span>' : ''}</div>`);
  if (d.hold) parts.push(`<div class="od-warn">⚠ ${esc(d.hold)} — baskı ve kargo bekletiliyor.</div>`);
  const nq = (row.items || []).reduce((a, i) => a + (Number(i.qty) || 1), 0) || d.files.reduce((a, f) => a + (Number(f.qty) || 1), 0);
  const sr = sorOf(no);
  if (sr) parts.push(`<div class="od-warn sor"><b>Sorunlu sipariş · baskı ve kargo durduruldu</b><span>${esc(sr.not || 'Not yok')}</span><small>${esc(sr.by || '')}${sr.at ? ' · ' + fmtD(sr.at) : ''}</small></div>`);
  const odNote = row.note || noteOf(no);
  if (odNote) parts.push(`<div class="od-note"><b>Müşteri notu</b><span>${esc(odNote)}</span></div>`);
  if (nq > 1) parts.push(`<div class="od-multi"><b>${nq} ürünlü sipariş</b><span>Hepsini birlikte basıp aynı pakete koyun; tek fişle gönderilir.</span></div>`);
  if (T) {
    if (T.deleted) parts.push('<div class="od-warn sor"><b>Bu Trendyol siparişi silinmiş</b><span>Basmayın, paketlemeyin.</span></div>');
    if (T.msg) parts.push(`<div class="od-note ty"><b>Müşterinin mesajı</b><span>${esc(T.msg)}</span></div>`);
    parts.push(sec('Trendyol siparişi', `<ul class="od-items">${T.items.map((x) => `<li><b>${x.qty}×</b> ${esc(x.cname)}<span class="muted"> / ${esc(x.sizeLabel)} ${esc(x.color)}</span>${x.tname ? `<div class="muted small">${esc(x.tname)}</div>` : ''}${x.lines.length ? `<div class="od-tyvals">${x.lines.map((l) => `<span><i>${esc(l[0])}</i> <b>${esc(l[1])}</b></span>`).join('')}</div>` : ''}</li>`).join('')}</ul>`));
  }
  // gonderim adresi
  const A = d.address;
  const adrTxt = A ? [A.name, [A.address1, A.address2].filter(Boolean).join(' '), [A.zip, A.city, A.province].filter(Boolean).join(' '), A.phone].filter(Boolean)
    : d.cod ? [d.cod.ad, d.cod.adres, [d.cod.ilce, d.cod.il || d.cod.sehir].filter(Boolean).join(' / '), d.cod.telefon].filter(Boolean)
    : d.geliver ? [d.geliver.name, d.geliver.address, [d.geliver.district, d.geliver.city].filter(Boolean).join(' / '), d.geliver.phone].filter(Boolean) : [];
  if (adrTxt.length) parts.push(sec('Gönderim adresi', `<div class="od-addr">${adrTxt.map((x, i) => i === 0 ? `<b>${esc(x)}</b>` : `<span>${esc(x)}</span>`).join('')}</div>`));
  // urunler
  if (row.items && row.items.length) parts.push(sec('Ürünler', `<ul class="od-items">${row.items.map((i) => `<li><b>${i.qty}×</b> ${esc(i.title)}${i.variant ? `<span class="muted"> / ${esc(i.variant)}</span>` : ''}</li>`).join('')}</ul>${row.total != null ? `<div class="od-total">${money(row.total)} · ${esc(row.shipping || '')}</div>` : ''}`));
  // baski dosyalari (buyuk onizleme solda)
  parts.push(sec(`Baskı dosyaları (${d.files.length})`, d.files.length ? `<div class="od-files">${d.files.map((f, i) => `<button class="od-file" data-odfocus="${i}"><b>${esc(f.size || '?')}</b> ${esc(colorLabel(f.color) || '')}${f.qty > 1 ? ` · ${f.qty} adet` : ''}<span>${f.status === 'arranged' ? 'sayfaya dizildi' : 'dizilmeyi bekliyor'}</span></button>`).join('')}</div>` : '<div class="muted small">Bu siparişin dosyası inmemiş. “Dosyayı yeniden indir” ile deneyin.</div>'));
  const multi = d.files.length > 1;
  // Cok urunlu sipariste tek tasarim yeniden indirilebilir (yanlis kesilen, bozulan baski): sira, dosya adindaki Urun-N
  const pieceBtn = (f) => (!T && !f.note && f.urun > 0 && d.files.filter((x) => !x.note && x.urun > 0).length > 1
    ? `<button class="btn ghost small" data-odpiece="${no}-${f.urun}" title="Baskısı bozulan ya da yanlış kesilen tek tasarım için: “Numarayla indir”e ${no}-${f.urun} yazmakla aynıdır. Daha önce basıldıysa sorulur; öteki tasarımlar yeniden basılmaz.">Yalnızca bunu yeniden indir</button>` : '');
  $('#odPreview').className = 'od-preview' + (multi ? ' is-multi' : '') + (d.files.length ? '' : ' empty');
  $('#odPreview').innerHTML = d.files.length ? d.files.map((f, i) => `<figure class="od-art" id="odArt${i}"><div class="od-sheet"><img src="${window.api.fileUrl(f.preview || f.thumb || f.path)}" alt="${esc(f.name)}" decoding="async"></div><figcaption><b>${esc(f.size || '?')} ${esc(f.color || '')}</b><span>${esc(f.name)}</span><button class="btn ghost small" data-show="${esc(f.path)}">Klasörde göster</button>${pieceBtn(f)}</figcaption></figure>`).join('')
    : '<div class="od-none"><b>Tasarım dosyası yok</b><span>Sipariş gelince ya da “Dosyayı yeniden indir” ile burada görünür.</span></div>';
  if (d.sheets.length) parts.push(sec('Baskı sayfaları', d.sheets.map((x) => `<div class="od-line"><span>${esc(dayLabel(x.folder))} · <b>${esc(x.sheet)}</b></span>${x.printedAt ? `<span class="chip printed">Basıldı ${fmtTime(x.printedAt)}${x.printedBy ? ' · ' + esc(x.printedBy) : ''}</span>` : '<span class="chip ready">Basılmadı</span>'}</div>`).join('')));
  // kargo
  const kargo = [];
  if (d.cod) kargo.push(`<div class="od-line"><span><b>Kapıda ödeme (DHL)</b> · ${money(d.cod.tutar)}</span>${d.cod.printedAt ? `<span class="chip printed">Fiş yazdırıldı ${fmtTime(d.cod.printedAt)}${d.cod.printedBy ? ' · ' + esc(d.cod.printedBy) : ''}</span>` : d.cod.etiketli ? '<span class="chip ready">DHL\'e kayıtlı</span>' : '<span class="chip unprinted">Fiş yazdırılmadı</span>'}</div>`);
  if (d.geliver) kargo.push(`<div class="od-line"><span><b>Geliver</b> · ${esc(d.geliver.statusText || '')}${d.geliver.tracking ? ' · ' + esc(d.geliver.tracking) : ''}</span>${d.geliver.printedAt ? `<span class="chip printed">Fiş yazdırıldı ${fmtTime(d.geliver.printedAt)}</span>` : ''}</div>`);
  if (T && T.api && !T.deleted) kargo.push(`<div class="od-line"><span><b>Trendyol</b> · hazır kargo etiketi</span>${T.labelAt ? `<span class="chip printed">Fiş yazdırıldı ${fmtTime(T.labelAt)}</span>` : '<span class="chip unprinted">Fiş yazdırılmadı</span>'}</div>`);
  if (d.packed) kargo.push(`<div class="od-line"><span><b>Paketleme</b></span><span class="chip packed">Paketlendi ${fmtD(d.packed.at)}${d.packed.by ? ' · ' + esc(d.packed.by) : ''}</span></div>`);
  if (d.addrError) kargo.push(`<div class="od-warn">Adres hatası: ${esc(d.addrError.error || d.addrError.message || '')}</div>`);
  parts.push(sec('Kargo', kargo.join('') || (T ? '<div class="muted small">Kargo barkodu Trendyol panelinden yazdırılır.</div>' : '<div class="muted small">Kargo kaydı bulunamadı.</div>')));
  // islemler
  const acts = [];
  if (d.files.length) acts.push(`<button class="btn small" data-show="${esc(d.files[0].path)}">Klasörde göster</button>`);
  if (T) { if (!T.deleted) { acts.push(`<button class="btn small" data-odty="${no}">Trendyol’da düzelt</button>`); if (T.api) acts.push(`<button class="btn small" data-tylabel="${no}">${T.labelAt ? 'Fişi tekrar yazdır' : 'Kargo fişi yazdır'}</button>`); } }
  else acts.push(`<button class="btn small" data-odredo="${no}">Dosyayı yeniden indir</button>`);
  if (d.cod && !d.cod.sorun && (d.cod.etiketli || d.cod.gonderim !== 'FULFILLED')) acts.push(`<button class="btn small" data-odlabel="cod:${esc(d.cod.id)}">${d.cod.etiketli ? 'Fişi tekrar yazdır' : 'Kargo fişi yazdır'}</button>`);
  if (d.geliver && (d.geliver.pdfUrl || d.geliver.labelUrl)) acts.push(`<button class="btn small" data-odlabel="geliver:${esc(d.geliver.id)}">Kargo fişi yazdır</button>`);
  acts.push(`<button class="btn small" data-odnote="${no}" title="Müşterinin notundan çerçeveli bir kart hazırlar; tasarımlarla birlikte basılır">${d.files.some((f) => f.note) ? 'Not kartını düzenle' : 'Not kartı hazırla'}</button>`);
  acts.push(`<button class="btn small" data-odpack="${no}">${d.packed ? 'Paketlemede aç' : 'Paketle'}</button>`);
  if (d.addrError) acts.push('<button class="btn small" data-view="adres" data-odclose="1">Adres hatalarına git</button>');
  if (d.geliver) acts.push(`<button class="btn small ghost" data-url="${esc(gelUrl(d.geliver.id))}">Geliver'de aç</button>`);
  if (d.admin) acts.push(`<button class="btn small ghost" data-url="${esc(d.admin)}">Shopify'da aç</button>`);
  acts.push(sr ? `<button class="btn small primary" data-odsorok="${no}">Sorun çözüldü</button>` : `<button class="btn small danger" data-odsor="1">Sorunlu olarak işaretle</button>`);
  parts.push(`<div class="od-acts">${acts.join('')}</div>`);
  if (!sr) parts.push(`<form class="od-sorform hidden" id="odSorForm"><input id="odSorNot" placeholder="Ne değişecek? (ör. isim AHMET olacak)"><button class="btn small danger" type="submit">Kaydet · baskıdan çıkar</button></form>`);
  $('#odBody').innerHTML = parts.join('');
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'odSorForm') return;
  e.preventDefault();
  const no = OD_NO; if (!no) return;
  const r = await window.api.sorunluSet(Number(no), $('#odSorNot').value, false);
  if (r.error) return toast(r.error, true);
  SOR = r.liste || SOR; setSorCount(); toast(`#${no} sorunlu olarak işaretlendi; baskı ve kargo durduruldu`); openOrder(no); refreshAll();
});
function closeOrder() { OD_NO = null; $('#od').classList.remove('open'); $('#odBg').classList.add('hidden'); }
$('#odClose').onclick = closeOrder; $('#odBg').onclick = closeOrder;
$('#odBody').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-odredo],[data-odlabel],[data-odclose],[data-odfocus],[data-odsor],[data-odsorok],[data-odpack],[data-odnote],[data-odty]');
  if (!b) return;
  if (b.dataset.odty) { const n = b.dataset.odty; closeOrder(); openTy(n); return; }
  if (b.dataset.odnote) { const n = b.dataset.odnote; closeOrder(); openNote(n); return; }
  if (b.dataset.odpack) { const n = b.dataset.odpack; closeOrder(); setView('pack'); pkSubmit(n); return; }
  if (b.dataset.odsor) { $('#odSorForm').classList.remove('hidden'); b.classList.add('hidden'); $('#odSorNot').focus(); return; }
  if (b.dataset.odsorok) {
    const r = await window.api.sorunluSet(Number(b.dataset.odsorok), '', true);
    if (r.error) return toast(r.error, true);
    SOR = r.liste || {}; setSorCount(); toast('Sorun çözüldü; dizilecek tasarımlara geri alındı'); openOrder(b.dataset.odsorok); refreshAll(); return;
  }
  if (b.dataset.odfocus) { const el = $('#odArt' + b.dataset.odfocus); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (b.dataset.odclose) { closeOrder(); return; }
  if (b.dataset.odredo) {
    b.disabled = true; b.textContent = 'İndiriliyor…';
    const r = await window.api.redownloadOne(b.dataset.odredo);
    toast(redoMsg(r), !!r.error);
    openOrder(b.dataset.odredo); refreshAll(); return;
  }
  if (b.dataset.odlabel) {
    // Kapida odeme kimligi "gid://shopify/Order/..." oldugu icin sadece ilk ":" isaretinden bolunur
    const v = b.dataset.odlabel, i = v.indexOf(':');
    const kind = v.slice(0, i), id = v.slice(i + 1);
    const r = await window.api.labelsOpen(kind, [id]);
    if (r && r.error) toast(r.error, true);
  }
});
// Siparis panelinde tek tasarimi yeniden indir: "Numarayla indir"e 3215-2 yazmakla ayni akis (daha once basildiysa sorulur)
$('#odPreview').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-odpiece]');
  if (!b || b.disabled) return;
  const ref = b.dataset.odpiece, no = ref.split('-')[0];
  b.disabled = true; b.textContent = 'İndiriliyor…';
  let r;
  try { r = await window.api.byNo(ref); } catch (err) { r = { error: String(err.message || err) }; }
  const row = ((r && r.rows) || [])[0];
  toast(r.error ? r.error : row ? `#${row.no} · ${row.text}` : 'İndirilemedi', !!r.error || !row || row.state === 'hata');
  if (OD_NO) openOrder(no);
  refreshAll();
});
// tablolardan ac: goz simgesi ya da satira tikla
document.addEventListener('click', (e) => {
  const eye = e.target.closest('[data-od]');
  if (eye) { e.stopPropagation(); openOrder(eye.dataset.od); return; }
  if (e.target.closest('button, a, input, select, label, .ord-file, [data-path], [data-url], [data-show]')) return;
  const tr = e.target.closest('#ordRows tr, #kargoRows tr, #adresRows tr');
  if (!tr) return;
  const eyeB = tr.querySelector('[data-od]');
  if (eyeB) { openOrder(eyeB.dataset.od); return; }
  const m = (tr.querySelector('.no') || {}).textContent?.match(/#(\d{3,6})/);
  if (m) openOrder(m[1]);
});

// ================= Hizli arama (Ctrl+K) =================
// Sira degistirilmez: Ctrl+1..8 kisayollari bu siraya baglidir (yeni sayfa sona eklenir)
const PAGES = [['home', 'Bugün'], ['plan', 'Tasarımları diz'], ['sheets', 'Baskı al'], ['orders', 'Siparişler'], ['kargo', 'Kargo fişleri'], ['adres', 'Adres hataları'], ['pack', 'Paketleme'], ['trendyol', 'Trendyol']];
let PAL = [], PAL_I = 0;
async function openPalette() {
  $('#palBg').classList.remove('hidden'); $('#palInput').value = ''; $('#palInput').focus();
  if (!ORD.rows || !ORD.rows.length) { try { ORD = await window.api.ordersDetail(false, 30); buildQty(); } catch { /* */ } }
  renderPalette();
}
function closePalette() { $('#palBg').classList.add('hidden'); }
function renderPalette() {
  const q = $('#palInput').value.trim().toLocaleLowerCase('tr');
  const items = [];
  for (const [v, t] of PAGES) if (!q || t.toLocaleLowerCase('tr').includes(q)) items.push({ kind: 'page', v, t, s: 'Sayfaya git' });
  const seen = new Set();
  const add = (no, t, s) => { if (seen.has(no)) return; seen.add(no); items.push({ kind: 'order', no, t, s }); };
  if (q) {
    for (const o of ORD.rows || []) {
      const hay = [String(o.no), o.name, o.city, ...(o.gateways || [])].join(' ').toLocaleLowerCase('tr');
      if (hay.includes(q.replace('#', ''))) add(o.no, `#${o.no} ${o.name || ''}`, [o.ty ? 'Trendyol' : '', o.city, o.createdAt ? fmtD(o.createdAt) : '', o.total != null ? money(o.total) : ''].filter(Boolean).join(' · '));
      if (items.length > 40) break;
    }
    for (const r of (KG && KG.cod) || []) if ([r.no, r.ad, r.sehir].join(' ').toLocaleLowerCase('tr').includes(q.replace('#', ''))) add(Number(r.no), `#${r.no} ${r.ad || ''}`, 'Kapıda ödeme · ' + (r.sehir || ''));
    for (const r of (KG && KG.geliver) || []) if ([r.no, r.name, r.city].join(' ').toLocaleLowerCase('tr').includes(q.replace('#', ''))) add(Number(r.no), `#${r.no} ${r.name || ''}`, 'Geliver · ' + (r.city || ''));
    for (const r of TY.rows) if ([r.no, r.name].join(' ').toLocaleLowerCase('tr').includes(q.replace('#', ''))) add(Number(r.no), `#${r.no} ${r.name || ''}`, 'Trendyol · ' + fmtD(r.createdAt));
    if (/^\d{3,}$/.test(q.replace('#', '')) && !seen.has(Number(q.replace('#', '')))) add(Number(q.replace('#', '')), '#' + q.replace('#', ''), 'Siparişi aç');
  }
  PAL = items.slice(0, 30); PAL_I = Math.min(PAL_I, Math.max(0, PAL.length - 1));
  $('#palList').innerHTML = PAL.map((it, i) => `<div class="pal-item ${i === PAL_I ? 'on' : ''}" data-pal="${i}"><span class="pal-k k-${it.kind}">${it.kind === 'page' ? '→' : '#'}</span><div><b>${esc(it.t)}</b><small>${esc(it.s)}</small></div></div>`).join('') || '<div class="muted small" style="padding:14px">Sonuç yok</div>';
}
function palGo(i) {
  const it = PAL[i]; if (!it) return;
  closePalette();
  if (it.kind === 'page') setView(it.v); else openOrder(it.no);
}
$('#palInput').oninput = () => { PAL_I = 0; renderPalette(); };
$('#palInput').onkeydown = (e) => {
  if (e.key === 'ArrowDown') { PAL_I = Math.min(PAL.length - 1, PAL_I + 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { PAL_I = Math.max(0, PAL_I - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') { palGo(PAL_I); e.preventDefault(); }
  else if (e.key === 'Escape') { closePalette(); e.preventDefault(); }
};
$('#palList').onclick = (e) => { const it = e.target.closest('[data-pal]'); if (it) palGo(Number(it.dataset.pal)); };
$('#palBg').onclick = (e) => { if (e.target.id === 'palBg') closePalette(); };
$('#btnPal').onclick = openPalette;

// ================= Klavye kisayollari =================
document.addEventListener('keydown', (e) => {
  if (!$('#askBg').classList.contains('hidden')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape') { if (!$('#palBg').classList.contains('hidden')) closePalette(); else if ($('#od').classList.contains('open')) closeOrder(); return; }
  if ((e.ctrlKey || e.metaKey) && /^[1-8]$/.test(e.key)) { e.preventDefault(); if (!modalOpen()) setView(PAGES[Number(e.key) - 1][0]); return; }
  if (e.key === 'F5') {
    e.preventDefault();
    if (VIEW === 'orders') $('#btnOrdRefresh').click();
    else if (VIEW === 'kargo') $('#btnKargoRefresh').click();
    else if (VIEW === 'adres') $('#btnAdresRefresh').click();
    else if (VIEW === 'pack') { loadPackList(true).then(() => toast('Yenilendi')); }
    else if (VIEW === 'trendyol') { loadTy().then(() => toast('Yenilendi')); }
    else { refreshAll(); loadToday(true); toast('Yenilendi'); }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'p' && VIEW === 'kargo') { e.preventDefault(); if (!$('#btnKargoPrint').disabled) $('#btnKargoPrint').click(); }
});

// ================= Paketleme =================
// Paket kapanmadan once son kontrol: baskidaki kod okutulur ya da siparis numarasi yazilir; ana surec siparisin o anki
// halini Shopify'dan sorar. Iptal / sorunlu / degismis / zaten paketlenmis siparis kirmizi durur. Sorun yoksa fis cikar.
let PK = null;   // acik kart: { info, checked:Set, colors:Set, extras:Set, busy, done, error, hint, loading }
let PKL = { waiting: [], shelf: [], today: [], counts: {} }, PK_TAB = 'waiting', PK_SEQ = 0, PK_NONBLACK = false;
try { PK_NONBLACK = localStorage.getItem('pkNonBlack') === '1'; } catch { /* */ }
// Liste sirasi: siparis numarasi (kucukten buyuge) ya da zaman. Sutun basligina tiklaninca degisir, secim hatirlanir
let PK_SORT = { key: 'no', dir: 1 };
try { const s = JSON.parse(localStorage.getItem('pkSort') || 'null'); if (s && (s.key === 'no' || s.key === 'at') && (s.dir === 1 || s.dir === -1)) PK_SORT = s; } catch { /* */ }
const pkCmp = (a, b) => (PK_SORT.key === 'no' ? (Number(a.no) || 0) - (Number(b.no) || 0) : ((a.at || 0) - (b.at || 0)) || ((Number(a.no) || 0) - (Number(b.no) || 0))) * PK_SORT.dir;
const pkOpt = () => (CFG && CFG.pack) || {};
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const trKey = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z]/g, '');
const frLetter = (f) => trKey(f.none ? 'cercevesiz' : f.label).slice(0, 1);
const frName = (f) => (f.none ? 'Çerçevesiz' : f.label ? f.label + ' çerçeve' : 'Çerçeve');
const agoText = (t) => { const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'şimdi'; if (m < 60) return m + ' dk önce'; const h = Math.floor(m / 60); return h < 24 ? h + ' sa önce' : Math.floor(h / 24) + ' gün önce'; };
const PK_IC = {
  stop: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/></svg>',
  ok: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/></svg>',
  done: '<svg viewBox="0 0 24 24"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  wait: '<svg viewBox="0 0 24 24"><path d="M4 7v10M7 7v10M10 7v10M14 7v10M17 7v10M20 7v10"/></svg>',
  color: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="1"/><rect x="8" y="8" width="8" height="8"/></svg>',
};
// Paketin kapanmasi icin eksik kalanlar: okutulmamis baskilar, isaretlenmemis baskisiz urunler, onaylanmamis renkler
function pkNeed() {
  const i = PK.info, need = { pieces: i.pieces.filter((p) => !PK.checked.has(p.key)), colors: [], extras: [] };
  if (pkOpt().colorConfirm !== false) {
    const seen = new Set();
    for (const p of i.pieces) { const f = p.frame; if (f.black || !f.key || seen.has(f.key)) continue; seen.add(f.key); if (!PK.colors.has(f.key)) need.colors.push(f); }
  }
  need.extras = (i.others || []).map((_, n) => n).filter((n) => !PK.extras.has(n));
  return need;
}
function pkReady() {
  if (!PK || !PK.info || PK.done || PK.busy || PK.loading) return false;
  const i = PK.info;
  if (i.verdict.state === 'stop' || i.action.kind === 'none') return false;
  const n = pkNeed();
  return !n.pieces.length && !n.colors.length && !n.extras.length;
}
function pkPiece(p) {
  const stop = PK.info.verdict.state === 'stop';
  const on = !stop && PK.checked.has(p.key), f = p.frame;
  const img = p.thumb ? `<img src="${window.api.fileUrl(p.thumb)}" alt="" decoding="async">` : '<div class="pk-noimg">Görsel yok</div>';
  const fr = f.none ? 'ÇERÇEVESİZ' : f.label ? f.label.toLocaleUpperCase('tr') + ' ÇERÇEVE' : 'RENK BELİRTİLMEMİŞ';
  return `<button type="button" class="pk-piece${on ? ' on' : ''}" data-pkpiece="${esc(p.key)}" title="${stop ? '' : on ? 'Bu baskı pakette' : 'Okutulmadı — okuyucu yoksa tıklayarak işaretleyin'}">
    <div class="pk-art">${img}${p.n > 1 ? `<span class="pk-kn">${p.k}/${p.n}</span>` : ''}<span class="pk-tick">${on ? '✓' : ''}</span></div>
    <div class="pk-frame ${esc(f.cls)}${f.black ? '' : ' loud'}">${esc(fr)}</div>
    <div class="pk-meta"><b>${esc(p.size || '?')}</b><span>${stop ? '' : on ? 'pakette' : 'okutun'}</span></div>
  </button>`;
}
function renderPk() {
  const el = $('#pkCard');
  const band = (st, title, sub, no) => `<div class="pk-band"><span class="pk-ic">${PK_IC[st] || PK_IC.wait}</span><div class="pk-bt"><b>${esc(title)}</b><span>${esc(sub)}</span></div>${no ? `<div class="pk-no">#${esc(no)}</div>` : ''}</div>`;
  if (!PK) {
    el.className = 'pk-card idle';
    el.innerHTML = `<div class="pk-idle">${PK_IC.wait}<b>Baskının alt kenarındaki kodu okutun</b><span>Kod yoksa ya da okuyucu yoksa sipariş numarasını yazıp Enter’a basın. Kapıda ödeme fişindeki barkod da okutulabilir.</span></div>`;
    return;
  }
  if (PK.loading) { el.className = 'pk-card loading'; el.innerHTML = `<div class="pk-idle"><div class="pk-spin"></div><b>${esc(PK.loading)} kontrol ediliyor…</b><span>Siparişin şu anki hali Shopify’dan soruluyor.</span></div>`; return; }
  if (PK.error) { el.className = 'pk-card stop'; el.innerHTML = band('stop', 'Okunamadı', PK.error, '') ; return; }
  const i = PK.info, v = i.verdict, a = i.action, c = i.cargo || {}, need = pkNeed();
  let st, title, sub;
  if (PK.done) {
    st = 'done'; title = 'Paketlendi';
    sub = PK.done.label === 'printed' && PK.done.a4 ? pkA4Text(PK.done.a4) : i.ty ? 'Trendyol barkodunu pakete yapıştırıp rafa koyun; sıradaki baskıyı okutun.' : PK.done.label === 'printed' ? 'Kargo fişi yazdırıldı. Fişi pakete yapıştırıp rafa koyun; sıradaki baskıyı okutun.' : PK.done.label === 'already' ? 'Fişi önceden yazdırılmıştı. Paketi rafa koyun; sıradaki baskıyı okutun.' : 'Fiş yazdırılmadan işaretlendi. Sıradaki baskıyı okutun.';
  } else if (v.state === 'stop') { st = 'stop'; title = v.stops[0].title; sub = v.stops[0].text; }
  else if (PK.busy) { st = 'wait'; title = PK.busy; sub = 'Lütfen bekleyin.'; }
  else if (need.pieces.length) {
    st = 'wait';
    title = i.pieces.length > 1 ? `${i.pieces.length} ürünün ${i.pieces.length - need.pieces.length} tanesi okutuldu` : 'Baskıyı okutun';
    sub = i.pieces.length > 1 ? 'Bu siparişin tüm ürünleri aynı pakete girer. Kalan baskıları okutun; okuyucu yoksa görsele tıklayın.' : 'Baskıdaki kodu okutun ya da görsele tıklayın.';
  } else if (need.extras.length) { st = 'wait'; title = 'Baskısız ürün var'; sub = 'Listedeki ürünü pakete koyup işaretleyin.'; }
  else if (need.colors.length) {
    const f = need.colors[0];
    const which = i.pieces.length > 1 ? i.pieces.filter((p) => p.frame.key === f.key).map((p) => `${p.size} (${p.k}/${p.n})`).join(', ') : '';
    st = 'color'; title = f.none ? 'Çerçevesiz ürün' : `${f.label} çerçeve`;
    sub = f.none ? `${which ? which + ' baskı' : 'Bu ürün'} çerçevesiz gidecek; çerçeveye koymayın. Onaylamak için düğmeye basın.`
      : `${which ? which + ' baskı siyah çerçeveye girmez.' : 'Bu sipariş siyah değil.'} ${f.label} çerçeveyi takın, sonra rafındaki renk kartını okutun ya da düğmeye basın.`;
  } else if (v.state === 'warn') { st = 'warn'; title = 'Kontrol edip onaylayın'; sub = v.warns[0].text; }
  else if (i.note) {
    // Musteri notu (hediye paketi, fiyat gorunmesin...) okunmadan paket kapanmasin: fis kendiliginden cikmaz
    const n = i.note.length > 170 ? i.note.slice(0, 170) + '…' : i.note;
    st = 'warn'; title = 'Müşteri notu var'; sub = `“${n}” — Notu uygulayıp Enter’a basın.`;
  } else {
    st = 'ok'; title = 'Hazır';
    sub = i.ty && a.kind === 'nolabel' ? 'Trendyol barkodunu pakete yapıştırın. Enter’a basınca paketlendi olarak işaretlenir.' : a.kind === 'mark' ? 'Fişi yazdırılmış. Enter’a basınca paketlendi olarak işaretlenir.' : a.kind === 'nolabel' ? 'Enter’a basınca fişsiz paketlendi olarak işaretlenir.' : a.kind === 'buy' ? 'Enter’a basınca kargo satın alınır, fiş yazdırılır.' : 'Enter’a basınca kargo fişi yazdırılır.';
  }
  const o = i.order;
  const payChip = i.ty ? '<span class="chip ty">Trendyol</span>' : !o ? '<span class="chip pending">Shopify’da yok</span>'
    : o.cod ? `<span class="chip cod">Kapıda ödeme</span>${c.amount != null ? ` <b>${money(c.amount)}</b> tahsil edilecek` : ''}`
    : o.paid ? '<span class="chip paid">Ödendi</span>' : `<span class="chip err">${esc(FIN[o.financial] || o.financial || 'Ödenmedi')}</span>`;
  const labelLine = i.ty && c.type !== 'trendyol' ? 'Barkodu Trendyol panelinden yazdırın' : !c.type ? 'Kargo kaydı yok'
    : PK.done && PK.done.label === 'printed' ? (PK.done.a4 ? (PK.done.a4.printed ? 'Fiş A4 sayfasıyla yazdırıldı' : `Fiş A4 sayfasında bekliyor (${PK.done.a4.count}/6)`) : 'Fiş şimdi yazdırıldı')
    : c.labelAt ? `Fiş ${fmtD(c.labelAt)} yazdırıldı${c.labelBy ? ' · ' + esc(c.labelBy) : ''}`
    : c.type === 'trendyol' ? 'Hazır etiket buradan yazdırılır'
    : c.type === 'cod' ? (c.registered ? 'DHL’e kayıtlı, fiş bu bilgisayarda yazdırılmadı' : 'Fiş yazdırılmadı')
    : c.kind === 'ready' ? 'Kargo alındı, fiş yazdırılmadı' : c.kind === 'offer' ? `Kargo alınmadı${c.price ? ' · ' + money(c.price) : ''}` : esc(c.statusText || '');
  const rest = v.stops.slice(st === 'stop' ? 1 : 0).map((x) => `<div class="pk-msg stop"><b>${esc(x.title)}</b><span>${esc(x.text)}</span></div>`).join('')
    + v.warns.slice(st === 'warn' ? 1 : 0).map((x) => `<div class="pk-msg warn"><span>${esc(x.text)}</span></div>`).join('');
  const colorBtns = PK.done || v.state === 'stop' ? '' : need.colors.map((f) => `<button type="button" class="pk-color ${esc(f.cls)}" data-pkcolor="${esc(f.key)}"><b>${esc(f.none ? 'ÇERÇEVESİZ' : f.label.toLocaleUpperCase('tr'))}</b><span>${f.none ? 'Çerçeveye koymadım' : 'Bu renkte çerçeve taktım'}</span><kbd>${esc(frLetter(f).toUpperCase())}</kbd></button>`).join('');
  const alertBox = PK.alert && !PK.done ? `<div class="pk-alert"><b>${esc(PK.alert.title)}</b><span>${esc(PK.alert.text)}</span></div>` : '';
  const extras = (i.others || []).length ? `<div class="pk-extras"><small>Baskısı olmayan ürünler (pakete girer)</small>${i.others.map((x, n) => `<label class="pk-extra"><input type="checkbox" data-pkextra="${n}" ${PK.extras.has(n) ? 'checked' : ''} ${PK.done ? 'disabled' : ''}><span><b>${x.qty}×</b> ${esc(x.title)}${x.variant ? ` <i>${esc(x.variant)}</i>` : ''}</span></label>`).join('')}</div>` : '';
  const ready = pkReady();
  const acts = [];
  if (!PK.done && v.state !== 'stop' && a.kind !== 'none') {
    acts.push(`<button type="button" class="btn primary pk-go${a.kind === 'buy' ? ' buyc' : ''}" data-pkgo="1" ${ready ? '' : 'disabled'}><span>${esc(a.label)}${a.kind === 'buy' && a.price ? ' · ' + money(a.price) : ''}</span><kbd>Enter</kbd></button>`);
    if (a.sub) acts.push(`<div class="pk-actsub">${esc(a.sub)}</div>`);
  }
  const sec = [];
  if (!PK.done && v.state !== 'stop' && (a.kind === 'print' || a.kind === 'buy')) sec.push(`<button type="button" class="btn ghost small" data-pknolabel="1" ${ready ? '' : 'disabled'} title="Fiş elinizdeyse (önceden basıldıysa) yeniden yazdırmadan paketlendi işaretler">Fiş yazdırmadan paketle</button>`);
  // Yeniden gonderilecek tekrar baskida eldeki fis ilk gonderinindir: yeniden yazdirma dugmesi gosterilmez
  if (c.type && !v.resend && (PK.done || c.labelAt || v.stops.some((x) => x.code === 'paketlendi'))) sec.push('<button type="button" class="btn ghost small" data-pkreprint="1">Fişi tekrar yazdır</button>');
  if (PK.done || v.stops.some((x) => x.code === 'paketlendi')) sec.push('<button type="button" class="btn ghost small" data-pkundo="1" title="Yanlışlıkla işaretlendiyse geri alır">Paketlendi işaretini kaldır</button>');
  if (v.stops.some((x) => x.code === 'sorunlu')) sec.push('<button type="button" class="btn ghost small" data-view="sorunlu">Sorunlu siparişler</button>');
  if (v.stops.some((x) => x.code === 'adres')) sec.push('<button type="button" class="btn ghost small" data-view="adres">Adres hataları</button>');
  sec.push(`<button type="button" class="btn ghost small" data-od="${i.no}">Siparişi aç</button>`);
  sec.push('<button type="button" class="btn ghost small" data-pkclose="1">Kapat <kbd>Esc</kbd></button>');
  el.className = 'pk-card ' + st;
  el.innerHTML = band(st, title, sub, i.no) + `<div class="pk-body">
    <div class="pk-left">
      ${alertBox}<div class="pk-work${i.pieces.length === 1 ? ' one' : ''}">
        <div class="pk-pieces${i.pieces.length > 2 ? ' many' : i.pieces.length === 1 ? ' one' : ''}">${i.pieces.map(pkPiece).join('') || '<div class="pk-nopiece">Bu siparişte baskı yok.</div>'}</div>
        ${extras || colorBtns ? `<div class="pk-todo">${extras}${colorBtns ? `<div class="pk-colors">${colorBtns}</div>` : ''}</div>` : ''}
      </div>
    </div>
    <div class="pk-side">
      <div class="pk-who"><b>${esc((o && o.name) || 'Müşteri adı yok')}</b><span>${esc((o && o.city) || '')}</span></div>
      <div class="pk-row"><small>Ödeme</small><div>${payChip}</div></div>
      <div class="pk-row"><small>Kargo</small><div><b>${esc(c.title || '—')}</b><span>${labelLine}</span></div></div>
      ${o ? `<div class="pk-row"><small>Sipariş</small><div><span>${fmtD(o.createdAt)}${o.total != null ? ' · ' + money(o.total) : ''}${o.edited ? ' · düzenlenmiş' : ''}</span></div></div>` : ''}
      ${i.note ? `<div class="od-note"><b>Müşteri notu</b><span>${esc(i.note)}</span></div>` : ''}
      ${i.ty && (i.ty.msg || i.ty.items.some((x) => x.lines.length)) ? `<div class="od-note ty"><b>Müşterinin istediği</b>${i.ty.msg ? `<span>${esc(i.ty.msg)}</span>` : ''}${i.ty.items.map((x) => (x.lines.length ? `<small>${esc(x.lines.map((l) => l[1]).join(' · '))}</small>` : '')).join('')}</div>` : ''}
      ${i.noteCard && i.noteCard !== 'yok' ? `<div class="od-note card"><b>Not kartı var</b><span>${i.noteCard === 'basildi' ? 'Basılan not kartını pakete koyun.' : 'Not kartı henüz basılmadı; kartı basmadan paketi kapatmayın.'}</span></div>` : ''}
      ${rest}${PK.hint ? `<div class="pk-msg info"><span>${esc(PK.hint)}</span></div>` : ''}
      <div class="pk-acts">${acts.join('')}</div>
      <div class="pk-sec">${sec.join('')}</div>
    </div>
  </div>`;
}
// Pencere (Trendyol siparisi, not karti) acikken klavye ve okuyucu arkadaki ekrana gitmez
const modalOpen = () => !$('#tyBg').classList.contains('hidden') || !$('#noteBg').classList.contains('hidden');
function pkFocus() { if (VIEW === 'pack' && !modalOpen()) { const el = $('#pkInput'); if (el && document.activeElement !== el) el.focus({ preventScroll: true }); } }
function pkClose() { PK_SEQ++; PK = null; renderPk(); pkFocus(); }
async function pkSubmit(raw) {
  const text = String(raw || '').trim();
  if (!text) { if (pkReady()) pkGo(); else if (PK && PK.info && !PK.done && PK.info.verdict.state !== 'stop') pkWhy(); return; }
  if (PK && PK.busy) { beep('bad'); toast('Önceki paket işlemi sürüyor; bitince tekrar okutun', true); return; }
  const seq = ++PK_SEQ;
  const prev = PK;
  const digits = text.replace(/\D/g, '');
  if (!(prev && prev.info && !prev.done)) { PK = { loading: digits.length > 9 ? 'Baskı' : '#' + (digits || text) }; renderPk(); }
  const r = await window.api.packScan(text);
  if (seq !== PK_SEQ) return;
  if (r.color) { PK = prev && prev.info ? prev : null; renderPk(); pkColor(r.color, true); return; }
  const open = prev && prev.info && !prev.done && prev.info.verdict.state !== 'stop';
  if (r.error) {
    if (open) { PK = prev; PK.alert = { title: 'Kod tanınmadı', text: r.error }; renderPk(); pkShake(); } else { PK = { error: r.error }; renderPk(); }
    beep('stop'); return;
  }
  const same = prev && prev.info && prev.info.no === r.no && !prev.done;
  // Cok urunlu paketin ortasinda baska siparisin baskisi okutuldu: paketler karismasin diye ekran degismez
  if (open && !same && prev.info.pieces.length > 1 && prev.checked.size > 0 && prev.checked.size < prev.info.pieces.length) {
    PK = prev; PK.alert = { title: 'Bu baskı başka siparişin', text: `Okuttuğunuz baskı #${r.no} numaralı siparişe ait; #${prev.info.no} paketine koymayın. Bu paketten vazgeçmek için Esc’e basın.` };
    renderPk(); pkShake(); beep('stop'); return;
  }
  if (open && !same) toast(`#${prev.info.no} paketlenmeden geçildi`, true);
  PK = { info: r, checked: same ? prev.checked : new Set(), colors: same ? prev.colors : new Set(), extras: same ? prev.extras : new Set(), scanned: !!(r.scanned || (same && prev.scanned)) };
  if (r.scanKey) PK.checked.add(r.scanKey);
  else if (!r.scanned && r.pieces.length === 1) PK.checked.add(r.pieces[0].key);   // numara elle yazildi: eldeki tek baski
  renderPk();
  if (r.verdict.state === 'stop') { beep('stop'); return; }
  if (pkReady()) { beep('good'); pkAuto(); } else beep('tick');
}
// Kod okutulduysa ve hicbir uyari yoksa fis sormadan yazdirilir (ucretli kargo alimi haric)
function pkAuto() {
  if (!pkReady() || pkOpt().autoPrint === false) return;
  const i = PK.info;
  if (PK.scanned && i.verdict.state === 'ok' && i.action.kind !== 'buy' && !i.note) pkGo();
}
// Enter'a basildi ama paket hazir degil: neyin eksik oldugunu soyle
function pkWhy() {
  const n = pkNeed();
  beep('bad');
  toast(n.pieces.length ? `${n.pieces.length} baskı daha okutulmalı` : n.extras.length ? 'Baskısız ürünü pakete koyup işaretleyin' : n.colors.length ? `${frName(n.colors[0])} onayı bekleniyor (${frLetter(n.colors[0]).toUpperCase()})` : 'Bu sipariş paketlenemez', true);
}
function pkShake() { const el = $('#pkCard'); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
function pkColor(key, fromCard) {
  if (!PK || !PK.info || PK.done || PK.info.verdict.state === 'stop') { beep('bad'); toast('Önce siparişin baskısını okutun', true); return; }
  const pending = pkNeed().colors;
  const f = pending.find((x) => x.key === key);
  if (!f) {
    const has = PK.info.pieces.some((p) => p.frame.key === key);
    if (has) { beep('tick'); toast('Bu renk zaten onaylandı'); return; }
    const want = [...new Set(PK.info.pieces.map((p) => frName(p.frame)))].join(', ');
    PK.alert = { title: 'Yanlış renk', text: `${fromCard ? 'Okuttuğunuz kart başka bir rengin rafına ait. ' : ''}Bu sipariş ${want} istiyor.` };
    renderPk(); pkShake(); beep('stop');
    return;
  }
  PK.alert = null; PK.colors.add(key); renderPk();
  if (pkReady()) { beep('good'); pkAuto(); } else beep('tick');
}
async function pkGo(opts = {}) {
  // paketlendikten hemen sonra da "Fişi tekrar yazdır" calisir (fis kotu ciktiysa); baska islem yeniden baslatilmaz
  if (!PK || !PK.info || PK.busy || (PK.done && !opts.reprint)) return;
  const i = PK.info, a = i.action;
  if (!opts.reprint && !pkReady()) return pkWhy();
  const buy = a.kind === 'buy' && !opts.noLabel && !opts.reprint;
  PK.hint = ''; PK.alert = null; PK.busy = buy ? 'Kargo satın alınıyor…' : opts.noLabel || a.kind === 'mark' || a.kind === 'nolabel' ? 'İşaretleniyor…' : 'Fiş yazdırılıyor…';
  renderPk();
  const seq = PK_SEQ;
  try {
    if (buy) {
      const b = await window.api.geliverBuy(i.cargo.id);
      if (b.canceled) { PK.busy = null; renderPk(); pkFocus(); return; }
      if (b.error) throw new Error(b.error);
      PK.busy = b.already ? 'Kargo zaten alınmış, fiş hazırlanıyor…' : 'Kargo alındı, fiş hazırlanıyor…'; renderPk();
    }
    let r = null;
    for (let n = 0; n < (buy ? 6 : 1); n++) {   // satin alinan etiketin olusmasi birkac saniye surebilir
      if (n) await sleep(2500);
      r = await window.api.packDone(i.no, { noLabel: !!opts.noLabel || a.kind === 'nolabel', reprint: !!opts.reprint });
      if (!(buy && r.error && r.retry)) break;
    }
    if (seq !== PK_SEQ || !PK) return;
    PK.busy = null;
    if (r.preview) { PK.hint = `Fiş önizleme penceresinde açıldı. Yazıcıyı seçip ${pkPrintWord()} basın; sonra burada Enter’a basın.`; renderPk(); return; }
    if (r.error) {
      // siparis bu arada iptal edildi / paketlendi: kartin kendisi durur. Fis yazdirilamadiysa paket "paketlendi" olmaz.
      if (r.info) PK.info = r.info;
      if (!r.info || r.info.verdict.state !== 'stop') PK.alert = r.stage === 'label'
        ? (r.noWindow
          // iptal: gonderilmez. odeme onayi bekleyen / bulunamayan: beklenir. digerleri (etiket verilmedi, baglanti): fis panelden yazdirilabilir
          ? { title: 'Kargo fişi hazırlanamadı', text: `${String(r.error).replace(/[.\s]+$/, '')}. Paket işaretlenmedi.` + (r.code === 'iptal' ? ' Bu siparişi göndermeyin.' : r.code === 'bekliyor' || r.code === 'yok' ? '' : ' Fişi Trendyol panelinden yazdırdıysanız “Fiş yazdırmadan paketle”ye basın.') }
          : { title: 'Fiş yazdırılamadı', text: `${r.error}. Paket işaretlenmedi. Açılan pencereden yazıcıyı seçip ${pkPrintWord()} basın; sonra burada Enter’a basın.` })
        : { title: 'İşlem tamamlanamadı', text: r.error };
      renderPk(); pkShake(); beep('stop'); return;
    }
    if (opts.reprint && (PK.done || i.packed)) { toast(r.a4 ? `#${i.no} fişi A4 sayfasında: ${(r.a4.first % 6) + 1}. göz` + (r.a4.printed ? ' · sayfa yazdırıldı' : ` (${r.a4.count}/6)`) : `#${i.no} fişi yeniden yazdırıldı`); renderPk(); }
    else { PK.alert = null; PK.done = { at: (r.packed && r.packed.at) || Date.now(), label: r.label, a4: r.a4 || null }; if (r.label === 'printed') i.cargo.labelAt = Date.now(); renderPk(); beep('done'); }
    loadPackList();
  } catch (e) {
    if (PK) { PK.busy = null; PK.alert = { title: 'İşlem tamamlanamadı', text: e.message }; renderPk(); pkShake(); }
    beep('stop');
  } finally { pkFocus(); }
}
async function pkUndo(no) {
  const r = await window.api.packUndo(no);
  if (r && r.error) return toast(r.error, true);
  toast(`#${no} “paketlendi” işareti kaldırıldı`);
  if (PK && PK.info && PK.info.no === Number(no)) { PK = null; renderPk(); }
  loadPackList();
}
// ---------- Listeler ----------
function renderPkCounts() {
  const c = PKL.counts || {}, n = (x) => (x == null ? '–' : x);
  $('#pkCounts').innerHTML = `<button type="button" class="pk-stat${PK_TAB === 'waiting' ? ' on' : ''}" data-pktab="waiting" title="Basılmış, henüz paketlenmemiş siparişler"><b>${n(c.waiting)}</b><span>paketlenecek</span></button>
    <button type="button" class="pk-stat${PK_TAB === 'today' ? ' on' : ''}" data-pktab="today"><b>${n(c.today)}</b><span>bugün paketlendi</span></button>
    <button type="button" class="pk-stat${c.shelfOld ? ' warn' : ''}${PK_TAB === 'shelf' ? ' on' : ''}" data-pktab="shelf" title="Paketlendi ama kargo firması henüz teslim almadı"><b>${n(c.shelf)}</b><span>rafta, kargoyu bekliyor</span>${c.shelfOld ? `<em>önceki günden: ${c.shelfOld}</em>` : ''}</button>`;
  for (const el of document.querySelectorAll('[data-count="pack"]')) { el.textContent = c.waiting || 0; el.classList.toggle('hidden', !c.waiting); }
}
function renderPkList() {
  renderPkCounts();
  for (const b of $('#pkTab').children) b.classList.toggle('active', b.dataset.t === PK_TAB);
  $('#pkAuto').checked = pkOpt().autoPrint !== false;
  let rows = (PKL[PK_TAB] || []).slice();
  const nonBlack = (r) => (r.frames || []).some((f) => !f.black);
  const nb = PK_TAB === 'waiting' ? rows.filter(nonBlack).length : 0;
  $('#pkNonBlackWrap').classList.toggle('hidden', PK_TAB !== 'waiting' || !nb);
  $('#pkNonBlack').checked = PK_NONBLACK;
  rows.sort(PK_TAB === 'waiting' && PK_NONBLACK ? (a, b) => Number(nonBlack(b)) - Number(nonBlack(a)) || pkCmp(a, b) : pkCmp);
  const timeHead = PK_TAB === 'waiting' ? 'Basıldı' : 'Paketlendi';
  const sortTh = (key, label) => `<th><button type="button" class="th-sort${PK_SORT.key === key ? ' on' : ''}" data-pksort="${key}" title="${key === 'no' ? 'Sipariş numarasına göre sırala' : 'Zamana göre sırala'}">${label}<i>${PK_SORT.key === key ? (PK_SORT.dir > 0 ? '↑' : '↓') : ''}</i></button></th>`;
  $('#pkHead').innerHTML = `<tr>${sortTh('no', 'Sipariş')}<th>Müşteri</th><th>Ürün</th><th>Kargo</th>${sortTh('at', timeHead)}<th class="act-h"></th></tr>`;
  $('#pkRows').innerHTML = rows.slice(0, 200).map((r) => {
    const fr = (r.frames || []).map((f) => `<span class="pk-fr ${esc(f.cls)}">${esc(f.label || '—')} ${esc(f.size)}${f.qty > 1 ? ' ×' + f.qty : ''}</span>`).join('') || '<span class="muted small">—</span>';
    const kargo = r.ty ? '<span class="chip ty">Trendyol</span>' : !r.known ? '<span class="muted small">—</span>' : r.cod ? '<span class="chip cod">Kapıda ödeme</span>' : '<span class="chip ship">Standart kargo</span>';
    const when = `${fmtD(r.at)}<div class="sub">${agoText(r.at)}${r.by ? ' · ' + esc(r.by) : ''}</div>`;
    const flags = (r.tekrar ? '<span class="chip tekrar" title="Kırık ya da kayıp giden sipariş için yeniden basıldı">Tekrar baskı</span>' : '') + (r.sorunlu ? '<span class="chip err">Sorunlu</span>' : '') + (r.hold ? `<span class="chip hold">${esc(r.hold)}</span>` : '') + (r.note ? '<span class="tag note-t">Not</span>' : '')
      + (PK_TAB === 'shelf' && r.old ? '<span class="chip cod">Önceki günden</span>' : '') + (PK_TAB === 'today' && r.shipped ? '<span class="chip printed">Kargoya verildi</span>' : '');
    const act = PK_TAB === 'waiting' ? `<button class="btn small" data-pkload="${r.no}">Paketle</button>` : `<button class="btn ghost small" data-pkundo="${r.no}" title="Paketlendi işaretini kaldır">Geri al</button>`;
    return `<tr class="${r.sorunlu || r.hold ? 'held' : ''}${r.qty > 1 ? ' is-multi' : ''}">
      <td class="no"><div class="no-wrap">${eyeBtn(r.no)}<span>#${r.no}</span>${r.qty > 1 ? `<span class="qty-badge">${r.qty} ürün</span>` : ''}</div></td>
      <td>${esc(r.name || '—')}${r.city ? `<div class="sub">${esc(r.city)}</div>` : ''}${flags ? `<div class="pk-flags">${flags}</div>` : ''}</td>
      <td><div class="pk-frs">${fr}</div></td><td>${kargo}</td><td>${when}</td><td class="act-c"><div class="act">${act}</div></td></tr>`;
  }).join('') || `<tr><td colspan="6" class="muted">${PK_TAB === 'waiting' ? '✓ Basılıp paketlenmeyi bekleyen sipariş yok.' : PK_TAB === 'shelf' ? '✓ Rafta bekleyen paket yok.' : 'Bugün henüz paket kapanmadı.'}</td></tr>`;
  const c = PKL.counts || {};
  $('#pkListInfo').textContent = PK_TAB === 'waiting' ? (PKL.since ? `${fmtD(PKL.since)} sonrasında basılanlar listelenir` : '')
    : PK_TAB === 'shelf' ? (c.shelf ? `Kapıda ödeme ${c.shelfCod || 0} · standart kargo ${c.shelfStd || 0}` : '') : '';
}
async function loadPackList(force) {
  try { const r = await window.api.packList(force); if (r && !r.error) { PKL = r; PACKED_PK = new Map((r.shelf || []).concat(r.today || []).map((x) => [Number(x.no), x.at])); } } catch { /* */ }
  renderPkCounts();
  if (VIEW === 'pack') renderPkList();
  return PKL;
}
function openPack() {
  $('#pkAuto').checked = pkOpt().autoPrint !== false;
  renderPk(); renderPkList(); loadPackList(); setTimeout(pkFocus, 30);
}
$('#pkForm').onsubmit = (e) => { e.preventDefault(); const el = $('#pkInput'), v = el.value; el.value = ''; pkSubmit(v); };
$('#pkAuto').onchange = async (e) => { const r = await window.api.saveConfig({ pack: { autoPrint: e.target.checked } }); CFG = r.config; fillSettings(CFG); toast(e.target.checked ? 'Kod okutulunca fiş sormadan yazdırılacak' : 'Fiş için her seferinde Enter beklenecek'); pkFocus(); };
$('#pkHead').onclick = (e) => {
  const b = e.target.closest('[data-pksort]'); if (!b) return;
  const key = b.dataset.pksort;
  PK_SORT = PK_SORT.key === key ? { key, dir: -PK_SORT.dir } : { key, dir: key === 'no' ? 1 : -1 };   // numara: kucukten buyuge, zaman: en yeni ustte
  try { localStorage.setItem('pkSort', JSON.stringify(PK_SORT)); } catch { /* */ }
  renderPkList(); pkFocus();
};
$('#pkNonBlack').onchange = (e) => { PK_NONBLACK = e.target.checked; try { localStorage.setItem('pkNonBlack', PK_NONBLACK ? '1' : '0'); } catch { /* */ } renderPkList(); pkFocus(); };
$('#btnPkCards').onclick = async () => { const r = await window.api.packCards(); if (r && r.error) toast(r.error, true); };
$('#pkTab').onclick = (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; PK_TAB = b.dataset.t; renderPkList(); pkFocus(); };
$('#view-pack').addEventListener('click', (e) => {
  const t = e.target.closest('[data-pkpiece],[data-pkcolor],[data-pkgo],[data-pknolabel],[data-pkreprint],[data-pkundo],[data-pkclose],[data-pkload],[data-pktab]');
  if (!t) { if (!e.target.closest('input, select, label, a, [data-od]') && !String(window.getSelection()).length) setTimeout(pkFocus, 0); return; }
  if (t.dataset.pktab) { PK_TAB = t.dataset.pktab; renderPkList(); }
  else if (t.dataset.pkload) { $('.main').scrollTop = 0; pkSubmit(t.dataset.pkload); }
  else if (t.dataset.pkundo) pkUndo(t.dataset.pkundo === '1' ? PK.info.no : t.dataset.pkundo);
  else if (t.dataset.pkclose) pkClose();
  else if (!PK || !PK.info) { /* kart yok */ }
  else if (t.dataset.pkpiece) {
    if (PK.done || PK.busy || PK.info.verdict.state === 'stop') return;
    const k = t.dataset.pkpiece; if (PK.checked.has(k)) PK.checked.delete(k); else PK.checked.add(k);
    PK.alert = null; renderPk(); beep(pkReady() ? 'good' : 'tick');
  } else if (t.dataset.pkcolor) pkColor(t.dataset.pkcolor, false);
  else if (t.dataset.pkgo) pkGo();
  else if (t.dataset.pknolabel) pkGo({ noLabel: true });
  else if (t.dataset.pkreprint) { if (PK.done || PK.info.packed) pkGo({ reprint: true }); else pkGo(); }
  setTimeout(pkFocus, 0);
});
$('#view-pack').addEventListener('change', (e) => {
  if (!e.target.matches('[data-pkextra]') || !PK || !PK.info) return;
  const n = Number(e.target.dataset.pkextra); if (e.target.checked) PK.extras.add(n); else PK.extras.delete(n);
  renderPk(); beep(pkReady() ? 'good' : 'tick'); pkFocus();
});
let SCAN = { buf: '', last: 0 };
document.addEventListener('keydown', (e) => {
  if (VIEW === 'pack' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if ((t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || !$('#askBg').classList.contains('hidden') || !$('#palBg').classList.contains('hidden') || $('#drawer').classList.contains('open') || modalOpen()) { SCAN.buf = ''; return; }
  const now = performance.now();
  if (/^\d$/.test(e.key)) { SCAN.buf = now - SCAN.last < 60 || !SCAN.buf ? SCAN.buf + e.key : e.key; SCAN.last = now; return; }
  if (e.key === 'Enter' && SCAN.buf.length >= 4 && now - SCAN.last < 120) {
    const code = SCAN.buf; SCAN.buf = '';
    e.preventDefault(); e.stopPropagation();
    if ($('#od').classList.contains('open')) closeOrder();
    setView('pack'); pkSubmit(code);
    return;
  }
  SCAN.buf = '';
}, true);
// Klavye: okuyucu klavye gibi yazar. Rakamlar her zaman kod kutusuna gider; Enter paketi kapatir; Esc karti kapatir;
// cerceve renginin bas harfi renk onayidir.
document.addEventListener('keydown', (e) => {
  if (VIEW !== 'pack' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$('#askBg').classList.contains('hidden') || !$('#palBg').classList.contains('hidden') || $('#od').classList.contains('open') || $('#drawer').classList.contains('open') || modalOpen()) return;
  const inp = $('#pkInput'), t = e.target;
  if (t && t !== inp && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'checkbox') return;
  if (e.key === 'Escape') { if (PK) { e.preventDefault(); pkClose(); } return; }
  if (/^\d$/.test(e.key)) { if (document.activeElement !== inp) inp.focus(); return; }
  if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return; }
  if (e.key === 'Enter' && t !== inp) { e.preventDefault(); const v = inp.value; inp.value = ''; pkSubmit(v); return; }
  if (e.key.length === 1 && /\p{L}/u.test(e.key) && !inp.value && PK && PK.info && !PK.done && !PK.busy && PK.info.verdict.state !== 'stop') {
    const pending = pkNeed().colors;
    if (!pending.length) return;
    e.preventDefault();
    const hit = pending.find((f) => frLetter(f) === trKey(e.key));
    if (hit) pkColor(hit.key, false);
    else { beep('bad'); toast(`${frName(pending[0])} onayı için ${frLetter(pending[0]).toUpperCase()} tuşuna basın`, true); }
  }
});

// ================= Trendyol =================
// Trendyol siparisinde musterinin istedigi isim / numara buraya yazilir; baski dosyasini Teeinblue uretir (main.js "Trendyol").
let TY = { on: false, api: false, rows: [], inbox: { orders: [], at: 0, error: '', hidden: 0 }, filter: 'open', q: '' };
let TY_T = null;
const tyMin = (t) => { const m = Math.max(0, Math.round((Date.now() - (t || Date.now())) / 60000)); return m < 1 ? 'az önce başladı' : m + ' dk oldu'; };
const tyFold = (s) => String(s || '').toLocaleLowerCase('tr');
function tyCounts() {
  let err = 0, wait = 0;
  for (const r of TY.rows) for (const it of r.items) { if (it.state === 'hata' || (it.state === 'iniyor' && it.error)) err++; else if (it.state === 'bekliyor' || it.state === 'iniyor') wait++; }
  for (const el of document.querySelectorAll('[data-count="tyerr"]')) { el.textContent = err; el.classList.toggle('hidden', !err); }
  for (const el of document.querySelectorAll('[data-count="tywait"]')) { el.textContent = wait; el.classList.toggle('hidden', !wait || !!err); }
  const yeni = TY.api ? TY.inbox.orders.length : 0;
  for (const el of document.querySelectorAll('[data-count="tynew"]')) { el.textContent = yeni; el.classList.toggle('hidden', !yeni); }
  return { err, wait };
}
async function loadTy(force) {
  try { const r = await window.api.tyList(!!force); TY.on = !!r.on; TY.api = !!r.api; TY.inbox = r.inbox || { orders: [], at: 0, error: '', hidden: 0 }; TY.rows = r.rows || []; TYQ = new Map(TY.rows.map((x) => [x.no, x.items.reduce((a, it) => a + it.qty, 0)])); TYL = new Map(TY.rows.filter((x) => x.labelAt).map((x) => [x.no, x.labelAt])); } catch { /* */ }
  const c = tyCounts();
  if (VIEW === 'trendyol') renderTy();
  // Hazirlanan dosya varken liste kendiliginden yenilenir
  clearTimeout(TY_T);
  if (c.wait) TY_T = setTimeout(loadTy, VIEW === 'trendyol' ? 5000 : 20000);
  return TY;
}
function tyItemHtml(r, it) {
  const key = `${r.no}|${esc(it.id)}`;
  let chip = '', sub = '', act = '';
  if (it.state === 'bekliyor') { chip = '<span class="chip pending ty-busy">Teeinblue hazırlıyor</span>'; sub = `${tyMin(it.since)} · yaklaşık 2 dakika sürer`; }
  else if (it.state === 'iniyor') {
    chip = it.error ? '<span class="chip err">Dosya indirilemedi</span>' : '<span class="chip pending ty-busy">Dosya iniyor</span>';
    if (it.error) { sub = it.error + ' · kendiliğinden yeniden denenir'; act = `<button class="btn small" data-tyretry="${key}" title="Teeinblue’da baskı dosyasını yeniden üretir">Yeniden oluştur</button>`; }
  } else if (it.state === 'hata') { chip = '<span class="chip err">Hazırlanamadı</span>'; sub = it.error; act = `<button class="btn small" data-tyretry="${key}">Yeniden dene</button>`; }
  else if (it.state === 'sirada') chip = '<span class="chip unprinted">Dizilecek tasarımlarda</span>';
  else if (it.state === 'dizildi') chip = `<span class="chip ready">${esc(it.sheets.join(', ') || 'Sayfaya dizildi')} · basılmadı</span>`;
  else if (it.state === 'basildi') { chip = `<span class="chip printed">Basıldı${it.sheets.length ? ' · ' + esc(it.sheets.join(', ')) : ''}</span>`; act = `<button class="btn ghost small" data-tyrequeue="${key}" title="Baskısı bozulan, kırık ya da kayıp giden sipariş için">Yeniden bas</button>`; }
  else if (it.state === 'yok') { chip = '<span class="chip pending">Dosya klasörde yok</span>'; act = `<button class="btn small" data-tyrequeue="${key}">Yeniden indir</button>`; }
  const f = it.frame || {};
  const vals = it.lines.map((l) => `<span><i>${esc(l[0])}</i><b>${esc(l[1])}</b></span>`).join('');
  // Duzeltme surerken klasordeki dosya eski halidir: soluk gosterilir
  const img = it.thumb ? `<button type="button" class="ty-thumb${it.old ? ' old' : ''}" data-od="${r.no}" title="${it.old ? 'Eski hali · yenisi hazırlanıyor' : 'Büyük önizleme'}"><img src="${window.api.fileUrl(it.thumb)}" alt="" decoding="async"></button>`
    : `<div class="ty-thumb empty${it.state === 'bekliyor' || (it.state === 'iniyor' && !it.error) ? ' busy' : ''}"><span>${it.state === 'hata' ? '!' : ''}</span></div>`;
  return `<div class="ty-it${it.state === 'hata' || (it.state === 'iniyor' && it.error) ? ' bad' : ''}">
    ${img}
    <div class="ty-it-main">
      <div class="ty-it-h"><span class="ty-pname" title="${esc(it.cname)}">${esc(it.cname)}</span><span class="pk-fr ${esc(f.cls || '')}">${esc(f.label || '—')} ${esc(it.size)}${it.qty > 1 ? ' ×' + it.qty : ''}</span></div>
      ${it.tname ? `<div class="ty-tname">${esc(it.tname)}</div>` : ''}
      ${vals ? `<div class="ty-vals">${vals}</div>` : ''}
      <div class="ty-st">${chip}${sub ? `<span class="ty-sub">${esc(sub)}</span>` : ''}${act}</div>
    </div>
  </div>`;
}
// Trendyol'dan kendiliginden gelen, henuz onaylanmamis siparisler
function tyInboxHtml() {
  const ib = TY.inbox, rows = ib.orders || [];
  if (!TY.api) return '';
  const when = ib.at ? `son okuma ${fmtTime(ib.at)}` : 'okunuyor…';
  const head = `<div class="ty-in-head"><b>${rows.length ? `Trendyol’dan gelen · onay bekleyen ${rows.length} sipariş` : 'Trendyol’dan gelen yeni sipariş yok'}</b><span class="muted small">${when}</span><span class="grow"></span>${ib.hidden ? `<button type="button" class="btn ghost small" data-tyinrestore="1" title="“Kaldır” ile listeden çıkarılan siparişleri geri getirir">Kaldırılan ${ib.hidden} siparişi göster</button>` : ''}<button type="button" class="btn ghost small" data-tyinrefresh="1">Şimdi oku</button></div>`;
  const err = ib.error ? `<div class="ty-in-err warn-text">${esc(ib.error)}</div>` : '';
  const body = rows.map((o) => {
    const n = o.lines.reduce((a, l) => a + l.qty, 0), l0 = o.lines[0] || {};
    const prod = [l0.size, l0.color].filter(Boolean).join(' ') + (l0.name ? (l0.size || l0.color ? ' · ' : '') + l0.name : '');
    return `<div class="ty-in-row"><b class="ty-no">#${o.no}</b><span class="ty-in-name">${esc(o.name || 'Alıcı adı yok')}</span>${n > 1 ? `<span class="qty-badge">${n} ürün</span>` : ''}
      <span class="ty-in-prod" title="${esc(o.lines.map((l) => `${l.qty}× ${l.name} ${l.size} ${l.color}`.trim()).join('\n'))}">${esc(prod)}${o.lines.length > 1 ? ` <i>+${o.lines.length - 1} satır</i>` : ''}</span>
      <span class="ty-when">${o.orderDate ? fmtD(o.orderDate) : ''}</span>
      <button type="button" class="btn small primary" data-tyin="${o.no}">Kontrol et ve onayla</button><button type="button" class="btn ghost small" data-tyinhide="${o.no}" title="Bu ekrandan hazırlanmayacak siparişi (ör. başka yerde hazırlandı) listeden çıkarır; Trendyol’daki siparişe dokunmaz">Kaldır</button></div>`;
  }).join('');
  return head + err + body;
}
function renderTy() {
  $('#tySetup').classList.toggle('hidden', TY.on);
  { const html = tyInboxHtml(); const el = $('#tyInbox'); el.innerHTML = html; el.classList.toggle('hidden', !html); el.classList.toggle('has', !!(TY.inbox.orders || []).length); }
  for (const b of $('#tyFilter').children) b.classList.toggle('active', b.dataset.f === TY.filter);
  const q = tyFold(TY.q).trim();
  const open = TY.rows.filter((r) => !r.packed || r.tekrar);
  let rows = TY.filter === 'open' ? open : TY.rows;
  if (q) rows = TY.rows.filter((r) => String(r.no).includes(q.replace(/\D/g, '') || '\u0000') || tyFold(r.name).includes(q));
  $('#tyInfo').textContent = TY.rows.length ? `${open.length} açık · toplam ${TY.rows.length}` : '';
  $('#tyList').innerHTML = rows.map((r) => `<article class="ty-card${r.sorunlu || r.bos ? ' held' : ''}">
    <header class="ty-h">
      <div class="ty-who"><b class="ty-no">#${r.no}</b><span class="ty-name">${esc(r.name || 'Müşteri adı yazılmamış')}</span>${r.items.length > 1 || r.items.some((it) => it.qty > 1) ? `<span class="qty-badge">${r.items.reduce((a, it) => a + it.qty, 0)} ürün</span>` : ''}
        ${r.packed ? `<span class="chip packed">Paketlendi ${fmtD(r.packed.at)}</span>` : ''}${r.tekrar ? '<span class="chip tekrar" title="Kırık ya da kayıp giden sipariş için yeniden basılıyor">Tekrar baskı</span>' : ''}${r.sorunlu ? '<span class="chip err">Sorunlu</span>' : ''}${r.bos ? '<span class="chip err" title="Müşterinin mesajı var ama tasarıma hiçbir şey yazılmamış. Düzeltilene kadar dizilmez, basılmaz.">Müşterinin yazdıkları girilmemiş · Düzelt’e basın</span>' : ''}</div>
      <div class="ty-when">${fmtD(r.createdAt)}${r.by ? ' · ' + esc(r.by) : ''}</div>
      <div class="act">${TY.api ? `<button class="btn small${r.labelAt ? ' done' : ''}" data-tylabel="${r.no}" title="${r.labelAt ? 'Fiş ' + fmtD(r.labelAt) + ' yazdırıldı; yeniden yazdırmak için basın' : 'Trendyol’un hazır kargo etiketini yazdırır'}">${r.labelAt ? '✓ Kargo fişi' : 'Kargo fişi'}</button>` : ''}<button class="btn small" data-tyedit="${r.no}" title="İsim, numara, ebat ya da çerçeve yanlışsa düzeltin; baskı dosyası yeniden hazırlanır">Düzelt</button>${r.packed && !r.tekrar ? '' : `<button class="btn small" data-odpack2="${r.no}">Paketle</button>`}<button class="btn ghost small" data-tydel="${r.no}" title="Sipariş iptal edildiyse ya da yanlış numarayla eklendiyse">Sil</button></div>
    </header>
    ${r.msg ? `<div class="ty-msg"><i>Müşterinin mesajı</i><span>${esc(r.msg)}</span></div>` : ''}
    <div class="ty-its">${r.items.map((it) => tyItemHtml(r, it)).join('')}</div>
  </article>`).join('') || (q ? '<div class="empty-state"><b>Eşleşen sipariş yok</b><span>Numarayı ya da ismi kontrol edin.</span></div>'
    : !TY.rows.length ? `<div class="empty-state"><span class="es-ic">+</span><b>Henüz Trendyol siparişi hazırlanmadı</b><span>${TY.api ? 'Trendyol’dan gelen siparişler yukarıda listelenir; “Kontrol et ve onayla” ile hazırlayın. Numarayı elle girmek için “Yeni sipariş”.' : 'Trendyol’dan gelen siparişin numarasını ve müşterinin istediği isim / numarayı “Yeni sipariş” ile yazın.'} Baskı dosyası yaklaşık 2 dakikada hazırlanır.</span></div>`
    : '<div class="empty-state"><span class="es-ic">✓</span><b>Açık Trendyol siparişi yok</b><span>Hepsi paketlenmiş. Eski siparişler “Tümü”nde.</span></div>');
}
$('#btnTyRefresh').onclick = () => loadTy(true);
$('#btnTyNew').onclick = () => openTy();
$('#btnTySetup').onclick = () => { openDrawer(true); setTimeout(() => { const h = document.getElementById('set-ty'); if (h) $('#settingsForm').scrollTo({ top: h.offsetTop - 8 }); const i = document.querySelector('[name="trendyol.tibToken"]'); if (i) i.focus(); }, 180); };
$('#tyFilter').onclick = (e) => { const b = e.target.closest('button[data-f]'); if (!b) return; TY.filter = b.dataset.f; renderTy(); };
$('#tySearch').oninput = (e) => { TY.q = e.target.value; renderTy(); };
$('#tyInbox').onclick = async (e) => {
  const b = e.target.closest('[data-tyin],[data-tyinhide],[data-tyinrefresh],[data-tyinrestore]');
  if (!b) return;
  if (b.dataset.tyin) return openTy(null, b.dataset.tyin);
  b.disabled = true;
  try {
    if (b.dataset.tyinhide) { const r = await window.api.tyInboxHide(Number(b.dataset.tyinhide), true); if (r.error) toast(r.error, true); else toast(`#${b.dataset.tyinhide} listeden kaldırıldı`); await loadTy(); }
    else if (b.dataset.tyinrestore) { await window.api.tyInboxRestore(); await loadTy(); }
    else { await loadTy(true); if (TY.inbox.error) toast(TY.inbox.error, true); }
  } finally { b.disabled = false; }
};
window.api.on('ty-inbox', () => loadTy());
// Trendyol'un hazir kargo etiketi: onizleme penceresi acilir (Trendyol ekrani, Baski al satirlari, siparis paneli)
async function tyLabelPrint(b) {
  if (b.disabled) return;
  const old = b.innerHTML; b.disabled = true; b.textContent = 'Hazırlanıyor…';
  try { const r = await window.api.tyLabel(Number(b.dataset.tylabel)); if (r.error) toast(r.error, true); }
  catch (err) { toast(String(err.message || err), true); }
  finally { b.disabled = false; b.innerHTML = old; }
}
$('#tyList').onclick = async (e) => {
  const b = e.target.closest('[data-tyedit],[data-tydel],[data-tyretry],[data-tyrequeue],[data-odpack2]');
  if (!b) return;
  if (b.dataset.tyedit) return openTy(b.dataset.tyedit);
  if (b.dataset.odpack2) { setView('pack'); pkSubmit(b.dataset.odpack2); return; }
  b.disabled = true;
  try {
    if (b.dataset.tydel) {
      const r = await window.api.tyDelete(Number(b.dataset.tydel));
      if (r.error) toast(r.error, true); else if (r.ok) toast(`#${b.dataset.tydel} silindi`);
    } else {
      const [no, id] = (b.dataset.tyretry || b.dataset.tyrequeue).split('|');
      const r = b.dataset.tyretry ? await window.api.tyRetry(Number(no), id) : await window.api.tyRequeue(Number(no), id);
      if (r.error) toast(r.error, true);
      else if (r.onSheet && r.onSheet.length) toast(`Tasarım zaten ${r.onSheet.join(', ')} sayfasında basılmayı bekliyor`);
      else if (r.ok) toast(b.dataset.tyretry ? 'Baskı dosyası yeniden hazırlanıyor' : r.tekrar ? 'Tekrar baskı olarak dizilecek tasarımlara eklendi' : 'Dizilecek tasarımlara eklendi');
    }
  } finally { b.disabled = false; loadTy(); refreshAll(); }
};
$('#btnTyTest').onclick = async () => {
  const b = $('#btnTyTest'), out = $('#tyTestOut');
  b.disabled = true; out.className = 'muted small'; out.textContent = 'Deneniyor…';
  const r = await window.api.tyTest(document.querySelector('[name="trendyol.tibToken"]').value, document.querySelector('[name="trendyol.tibUrl"]').value).catch((e) => ({ error: String(e.message || e) }));
  b.disabled = false;
  out.className = 'small ' + (r.ok ? 'ok-text' : 'warn-text');
  out.textContent = r.ok ? `Bağlantı tamam · Teeinblue’da ${r.total} ürün görünüyor. “Tamam”a basıp kaydedin.` : r.error;
};

$('#btnTyApiTest').onclick = async () => {
  const b = $('#btnTyApiTest'), out = $('#tyApiTestOut'), v = (n) => document.querySelector(`[name="trendyol.${n}"]`).value;
  b.disabled = true; out.className = 'muted small'; out.textContent = 'Deneniyor…';
  const r = await window.api.tyApiTest({ sellerId: v('sellerId'), apiKey: v('apiKey'), apiSecret: v('apiSecret') }).catch((e) => ({ error: String(e.message || e) }));
  b.disabled = false;
  out.className = 'small ' + (r.ok ? 'ok-text' : 'warn-text');
  out.textContent = r.ok ? `Bağlantı tamam · Trendyol’da son günlerde ${r.total} sipariş paketi görünüyor. “Tamam”a basıp kaydedin.` : r.error;
};

// ---------- Trendyol siparis penceresi ----------
let TYD = null, TYD_SEQ = 0;
const TY_COLOR_ORDER = ['SIYAH', 'BEYAZ', 'NATUREL', 'CEVIZ', 'MESE', 'AHSAP', 'ALTIN', 'GUMUS'];
const tyArea = (sz) => { const m = String(sz).match(/([\d.]+)x([\d.]+)/); return m ? Number(m[1]) * Number(m[2]) : 0; };
const tyNewItem = () => ({ key: 'u' + (++TYD_SEQ), id: '', q: '', results: null, total: 0, loading: '', error: '', prod: null, size: '', color: '', qty: 1, tid: '', values: {}, visible: null });
const tyTpl = (it) => (it.prod ? it.prod.form.templates.find((t) => t.id === it.tid) || null : null);
const tyShown = (it, f) => (it.visible && f.id in it.visible ? it.visible[f.id] !== false : f.visible !== false);
const tyVid = (it) => { const v = it.prod && it.prod.variants.find((x) => x.size === it.size && x.color === it.color); return v ? v.id : 0; };
function tyDefaults(it) {
  const t = tyTpl(it);
  if (!t) return;
  for (const f of t.fields) if (!(f.id in it.values)) it.values[f.id] = f.type === 'toggle' ? !!f.def : f.type === 'select' ? (f.options.some((o) => o.value === f.def) ? f.def : '') : f.def || '';
}
function tyItemForm(it, i) {
  const many = TYD.items.length > 1;
  const head = `<div class="ty-ph"><b>${many ? `${i + 1}. ürün` : 'Ürün'}</b>${many ? `<button type="button" class="btn ghost small" data-tyrm="${it.key}">Kaldır</button>` : ''}</div>`;
  if (!it.prod) {
    const res = it.loading ? `<div class="ty-hint">${esc(it.loading)}</div>` : it.error ? `<div class="ty-hint warn-text">${esc(it.error)}</div>`
      : it.results == null ? '<div class="ty-hint">Trendyol siparişindeki <b>ürün satırını</b> (… TH-…, 15 x 21) ya da stok kodunu yapıştırın: ürün ve ebat kendiliğinden seçilir, stok kodunda çerçeve de. Kod yoksa ürün adından birkaç kelime yazın.</div>'
      : it.results.length ? it.results.map((c) => `<button type="button" class="ty-res" data-typick="${it.key}|${c.id}">${esc(c.name)}</button>`).join('')
      : `<div class="ty-hint">${esc(it.note || 'Bu adla ürün bulunamadı. Daha az kelime deneyin (ör. takım rengi + “baba 1 çocuk”).')}</div>`;
    const tyLine = it.ty && !it.loading ? `<div class="ty-hint ty-line">Trendyol’daki satır: <b>${esc(it.ty.name || it.ty.code || it.ty.barcode)}</b>${[it.ty.size, it.ty.color, it.ty.qty > 1 ? it.ty.qty + ' adet' : ''].filter(Boolean).map((x) => ' · ' + esc(x)).join('')}</div>` : '';
    return `<section class="ty-item" data-key="${it.key}">${head}<input class="ty-q" data-tyq="${it.key}" value="${esc(it.q)}" placeholder="Trendyol’daki ürün satırı, stok kodu ya da ürün adı" /><div class="ty-results">${res}</div>${tyLine}</section>`;
  }
  const p = it.prod, t = tyTpl(it);
  const sizes = [...new Map(p.variants.map((v) => [v.size, v])).values()].sort((a, b) => tyArea(a.size) - tyArea(b.size));
  const rank = (v) => { const k = TY_COLOR_ORDER.indexOf(v.frame.key); return v.frame.none ? 99 : k < 0 ? 50 : k; };
  const colors = [...new Map(p.variants.map((v) => [v.color, v])).values()].sort((a, b) => rank(a) - rank(b));
  const has = (size, color) => p.variants.some((v) => (!size || v.size === size) && (!color || v.color === color));
  const sizeP = sizes.map((v) => `<button type="button" class="ty-pill${it.size === v.size ? ' on' : ''}" data-tysize="${it.key}|${esc(v.size)}" ${has(v.size, it.color) ? '' : 'disabled'}>${esc(v.size)}</button>`).join('');
  const colorP = colors.map((v) => `<button type="button" class="ty-pill${it.color === v.color ? ' on' : ''}" data-tycolor="${it.key}|${esc(v.color)}" ${has(it.size, v.color) ? '' : 'disabled'}><i style="background:${/^#[0-9a-f]{3,8}$/i.test(v.hex) ? v.hex : '#888'}"></i>${esc(v.colorLabel || v.color)}</button>`).join('');
  const sel = p.form.selector.shown ? `<label class="ty-f wide"><span>${esc(p.form.selector.label)}</span><select data-tytpl="${it.key}"><option value="">Seçin…</option>${p.form.templates.map((x) => `<option value="${esc(x.id)}" ${x.id === it.tid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : '';
  let fields = '';
  if (t && t.blocked.length) fields = `<div class="note-msg bad">Bu ürün bu ekrandan hazırlanamıyor: ${esc(t.blocked.join(', '))} gerekiyor. Şimdilik Teeinblue panelinden hazırlanmalı.</div>`;
  else if (t) fields = t.fields.filter((f) => tyShown(it, f)).map((f) => {
    const v = it.values[f.id], opt = f.required ? '' : ' <small>isteğe bağlı</small>';
    if (f.type === 'toggle') return `<label class="ty-f check wide"><input type="checkbox" data-tyf="${it.key}|${esc(f.id)}" ${v ? 'checked' : ''} /> ${esc(f.label)}</label>`;
    if (f.type === 'select') return `<label class="ty-f"><span>${esc(f.label)}${opt}</span><select data-tyf="${it.key}|${esc(f.id)}">${f.required && f.options.some((o) => o.value === v) ? '' : '<option value="">Seçin…</option>'}${f.options.map((o) => `<option value="${esc(o.value)}" ${o.value === v ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>${f.partial ? '<small>Seçeneklerin tamamı okunamadı.</small>' : ''}</label>`;
    const auto = !!(it.noteAuto && it.noteAuto[f.id] != null && it.noteAuto[f.id] === v);   // nottan kendiliginden yazildi: personel kontrol eder
    return `<label class="ty-f${auto ? ' auto' : ''}"><span>${esc(f.label)}${opt}<small class="ty-auto">nottan yazıldı · kontrol edin</small></span><input data-tyf="${it.key}|${esc(f.id)}" value="${esc(v == null ? '' : v)}" /></label>`;
  }).join('') || '<div class="note-msg">Bu üründe yazılacak alan bulunamadı. Ürün kişiselleştirilebiliyorsa (isim, numara) kaydetmeyin: tasarım müşterinin yazdıkları olmadan hazırlanır.</div>';
  else if (p.form.selector.shown) fields = `<div class="ty-hint">Önce “${esc(p.form.selector.label)}” seçin; yazılacak alanlar ona göre gelir.</div>`;
  return `<section class="ty-item" data-key="${it.key}">${head}
    <div class="ty-sel"><span title="${esc(p.name)}">${esc(p.name)}</span><button type="button" class="btn ghost small" data-tychange="${it.key}">Değiştir</button></div>
    <div class="ty-var"><div><small>Ebat</small><div class="ty-pills">${sizeP}</div></div><div><small>Çerçeve</small><div class="ty-pills">${colorP}</div></div>
      <label class="ty-qty"><small>Adet</small><input type="number" min="1" max="20" data-tyqty="${it.key}" value="${it.qty}" /></label></div>
    ${it.ty && it.ty.qty > 1 ? `<div class="ty-hint ty-line">Trendyol’da bu üründen <b>${it.ty.qty} adet</b> alınmış. İsimler farklı olacaksa adedi 1 yapıp alttaki “Bu siparişe başka ürün ekle” ile diğerini ekleyin.</div>` : ''}
    <div class="ty-fields">${sel}${fields}</div>
  </section>`;
}
function tyRenderItems(focusSel) {
  if (!TYD) return;
  $('#tyItems').innerHTML = TYD.items.map(tyItemForm).join('');
  $('#tyAdd').classList.toggle('hidden', TYD.items.length >= 12 || !TYD.items.every((x) => x.prod));
  const side = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.ty-side') : null;
  if (focusSel && !side) { const el = $('#tyItems').querySelector(focusSel); if (el) { el.focus({ preventScroll: false }); if (el.select && el.tagName === 'INPUT' && el.type !== 'number') { const n = el.value.length; try { el.setSelectionRange(n, n); } catch { /* */ } } } }
}
const tyItem = (key) => (TYD ? TYD.items.find((x) => x.key === key) : null);
function tyError(msg) { const el = $('#tyErr'); el.textContent = msg || ''; el.classList.toggle('hidden', !msg); }
async function tyPick(it, cid, vid, size) {
  const seq = TYD.seq;
  it.loading = 'Ürün Teeinblue’dan okunuyor…'; it.error = ''; tyRenderItems();
  const r = await window.api.tyProduct(cid).catch((e) => ({ error: String(e.message || e) }));
  if (!TYD || TYD.seq !== seq || !TYD.items.includes(it)) return;
  it.loading = '';
  if (r.error) { it.error = r.error; tyRenderItems(`[data-tyq="${it.key}"]`); return; }
  it.prod = r; it.visible = null;
  const v = vid ? r.variants.find((x) => x.id === Number(vid)) : null;
  it.size = v ? v.size : size && r.variants.some((x) => x.size === size) ? size : new Set(r.variants.map((x) => x.size)).size === 1 ? r.variants[0].size : '';
  it.color = v ? v.color : new Set(r.variants.map((x) => x.color)).size === 1 ? r.variants[0].color : '';
  if (!r.form.templates.some((t) => t.id === it.tid)) it.tid = r.form.selector.shown ? '' : (r.form.templates[0] || {}).id || '';
  tyDefaults(it);
  tyRenderItems(r.form.selector.shown && !it.tid ? `[data-tytpl="${it.key}"]` : `[data-tyf^="${it.key}|"]`);
  tyFillFromNote();
}
let TYQ_T = null;
async function tySearchNow(it) {
  const q = it.q.trim();
  if (q.length < 2) { it.results = null; it.error = ''; }
  else {
    const seq = TYD.seq, asked = it.q;
    const r = await window.api.tyProducts(q).catch((e) => ({ error: String(e.message || e), list: [] }));
    if (!TYD || TYD.seq !== seq || it.q !== asked || it.prod) return;
    if (r.error) { it.error = r.error; it.results = null; }
    else if (r.sku && r.list.length === 1) { it.auto = true; return tyPick(it, r.list[0].id, r.sku.vid, r.sku.size); }   // stok kodu / barkod: urun kendiliginden secilir
    else { it.error = ''; it.results = r.list; it.note = r.note || ''; }
  }
  const box = $('#tyItems').querySelector(`[data-key="${it.key}"] .ty-results`);
  if (box) { const tmp = document.createElement('div'); tmp.innerHTML = tyItemForm(it, TYD.items.indexOf(it)); box.innerHTML = tmp.querySelector('.ty-results').innerHTML; }
}
// Kosullu alanlar: secime gore hangi alanlarin gorunecegini Teeinblue soyler
async function tyVisibility(it, focusSel) {
  const t = tyTpl(it);
  if (!t || !t.drivers.length) return;
  const seq = TYD.seq, tid = it.tid;
  const r = await window.api.tyVisible({ aid: it.prod.aid, tid, values: it.values }).catch(() => ({}));
  if (!TYD || TYD.seq !== seq || it.tid !== tid || !r.visible) return;
  it.visible = r.visible; tyRenderItems(focusSel);
}
// ---------- Siparisi Trendyol'dan okuma (Tercihler'de Trendyol API bilgileri girilmisse) ----------
// Numara yazilinca alici adi ve urun satirlari gelir; urun, ebat ve cerceve stok kodundan kendiliginden secilir.
// Musterinin istedigi isim / numara Trendyol'un API'sinde yoktur: mesaj elle yapistirilir.
let TYO_T = null;
function tyOrdShow(html, cls) { const el = $('#tyOrd'); el.innerHTML = html || ''; el.className = 'ty-ord' + (cls ? ' ' + cls : '') + (html ? '' : ' hidden'); }
const tyPristine = () => !!TYD && TYD.items.every((it) => !it.prod && !it.loading && !String(it.q || '').trim());
// Urunler baska bir siparisten doldurulmus, numara sonradan degismis mi?
const tyStaleNo = () => (TYD && TYD.appliedNo && String(TYD.appliedNo) !== $('#tyNo').value.trim() ? TYD.appliedNo : 0);
function tyApplyOrder(o) {
  if (!TYD || !o || !o.lines.length) return;
  TYD.appliedNo = o.no;
  TYD.items = o.lines.slice(0, 12).map((l) => ({ ...tyNewItem(), q: l.code || l.barcode || l.name, qty: Math.min(20, l.qty), ty: l }));
  tyRenderItems();
  for (const it of TYD.items) tySearchNow(it);
}
function tyOrdRender() {
  if (!TYD) return;
  if (!TYD.edit) $('#tySave').textContent = 'Baskı dosyasını oluştur';
  const stale = tyStaleNo(), o = TYD.order && String(TYD.order.no) === $('#tyNo').value.trim() ? TYD.order : null;
  // Kisisellestirme notu Trendyol panelinde paket numarasiyla acilir (Müşteri Soruları › Sipariş Soruları)
  { const pk = o && (o.packages || []).find((p) => /^\d{4,20}$/.test(String(p.id || ''))), nb = $('#tyNoteOpen');
    nb.classList.toggle('hidden', !pk); nb.dataset.url = pk ? 'https://partner.trendyol.com/questions/orders?packageNumber=' + pk.id : ''; }
  const clear = '<button type="button" class="btn ghost small" data-tyord="clear">Ürünleri temizle</button>';
  if (!o) {
    if (stale) tyOrdShow(`<span class="warn-text">Aşağıdaki ürünler #${stale} siparişinden doldurulmuştu; numara değişti.</span>${clear}`, 'bad');
    return;
  }
  const n = o.lines.reduce((a, l) => a + l.qty, 0);
  const parts = [o.name, o.lines.length ? `${n} ürün` : '', o.status].filter(Boolean).map(esc).join(' · ');
  const warn = o.cancelled ? 'Bu sipariş Trendyol’da iptal edilmiş. Basmayın.'
    : o.waiting ? 'Trendyol ödemeyi henüz onaylamadı. Durum “Yeni” olana kadar basmayın.'
    : o.shipped ? 'Bu sipariş Trendyol’da kargoya verilmiş görünüyor.'
    : o.lines.length > 12 ? `Siparişte ${o.lines.length} ürün satırı var; bu pencere en fazla 12 ürün alır. Kalanı ayrıca hazırlayın.`
    : o.dropped ? `İptal edilen ${o.dropped} ürün listeye alınmadı.` : '';
  const fill = o.lines.length && TYD.appliedNo !== o.no ? '<button type="button" class="btn ghost small" data-tyord="fill">Ürünleri Trendyol’dan doldur</button>' : '';
  if (!TYD.edit) $('#tySave').textContent = 'Onayla ve baskıya gönder';
  tyOrdShow(`<b>Trendyol’dan okundu</b><span>${parts || 'Sipariş bulundu'}</span>${warn ? `<span class="warn-text">${esc(warn)}</span>` : ''}${stale ? `<span class="warn-text">Aşağıdaki ürünler #${stale} siparişinden kalma.</span>` : ''}${fill}`, o.cancelled || o.waiting || stale ? 'bad' : 'ok');
}
async function tyFetchOrder(force) {
  clearTimeout(TYO_T);
  if (!TYD || TYD.edit || !TY.api) return;
  const no = $('#tyNo').value.trim();
  if (!/^[1-9]\d{7,13}$/.test(no)) return;
  if (!force && TYD.ordNo === no) return;
  const seq = TYD.seq;
  TYD.ordNo = no;
  tyMsgReset();   // onceki siparisten kendiliginden gelmis mesaj kalmasin
  tyOrdShow('<span>Trendyol’dan okunuyor…</span>');
  const r = await window.api.tyOrder(no).catch((e) => ({ error: String(e.message || e) }));
  if (!TYD || TYD.seq !== seq || $('#tyNo').value.trim() !== no) return;
  if (r.off) { TY.api = false; tyOrdShow(''); return; }
  const stale = tyStaleNo() ? '<button type="button" class="btn ghost small" data-tyord="clear">Ürünleri temizle</button>' : '';
  if (r.error) { TYD.ordNo = ''; tyOrdShow(`<span class="warn-text">${esc(r.error)}</span>${stale}`, 'bad'); return; }
  if (r.none) { tyOrdShow(`<span class="warn-text">Bu numarayla Trendyol’da sipariş bulunamadı. Numarayı kontrol edin; ürünü elle de seçebilirsiniz.</span>${stale}`, 'bad'); return; }
  const o = r.order;
  // Alici adi: bos kutuya ya da onceki siparisten kendiliginden gelmis ada yazilir; elle yazilan ad degismez
  const nameEl = $('#tyName');
  if (o.name && (!nameEl.value.trim() || nameEl.value === TYD.autoName)) { nameEl.value = o.name; TYD.autoName = o.name; }
  TYD.order = o;
  // Urunler: kutular bossa ya da onceki siparisten kendiliginden dolmussa doldurulur; elle secilen urunlere dokunulmaz
  if (o.lines.length && (tyPristine() || (TYD.appliedNo && TYD.appliedNo !== o.no))) tyApplyOrder(o);
  tyOrdRender();
  tyFetchMessages(no, seq);
}
// Kendiliginden gelmis mesaji ve kaynak notunu temizler, onceki siparisin not dugmesini gizler; elle yazilan mesaja dokunmaz
function tyMsgReset() {
  const el = $('#tyMsg'), src = $('#tyMsgSrc');
  $('#tyNoteOpen').classList.add('hidden'); $('#tyNoteOpen').dataset.url = '';
  if (TYD && TYD.autoMsg && el.value === TYD.autoMsg) el.value = '';
  if (TYD) TYD.autoMsg = '';
  src.textContent = ''; src.classList.add('hidden');
}
// Musterinin Trendyol'daki sorulari / mesajlari: bulunursa bos mesaj kutusuna oneri olarak yazilir (elle yazilana dokunulmaz).
// Sorular siparise degil musteriye gore eslesir: personel bu siparise ait oldugunu kontrol eder.
async function tyFetchMessages(no, seq) {
  const r = await window.api.tyMessages(no).catch(() => ({ list: [] }));
  if (!TYD || TYD.seq !== seq || TYD.edit || $('#tyNo').value.trim() !== no) return;
  // Soru servisi urun sorularini da verir ("kargo ne zaman gelir"): yalnizca kisisellestirme notuna benzeyenler (isim / numara) alinir
  const list = ((r && r.list) || []).filter((m) => m && m.text && window.TyNot.parse(m.text));
  if (!list.length) return;
  const el = $('#tyMsg'), src = $('#tyMsgSrc'), text = list.map((m) => m.text).join('\n');
  const filled = !el.value.trim() || el.value === TYD.autoMsg;
  if (filled) { el.value = text; TYD.autoMsg = text; }
  const last = list[list.length - 1];
  src.textContent = filled
    ? `Trendyol’daki müşteri mesajlarından alındı (${list.length > 1 ? list.length + ' mesaj · son: ' : ''}${last.at ? fmtD(last.at) : 'tarih yok'}). Bu siparişe ait olduğunu kontrol edin.`
    : `Bu müşterinin Trendyol’da ${list.length} mesajı var (son: ${last.at ? fmtD(last.at) : 'tarih yok'}): “${list.map((m) => m.text.replace(/\n/g, ' / ')).join(' · ').slice(0, 300)}”`;
  src.classList.remove('hidden');
  tyFillFromNote();
}
// Nottaki isim ve numarayi sablonun alanlarina yazar. Yalnizca tek urunlu sipariste ve tek isim + tek numara alani olan
// sablonda (tek kisilik forma tasarimi) calisir; bos ya da daha once nottan yazilmis alanlara yazar, personelin yazdigina
// dokunmaz. Yazilan alanlar isaretlenir: personel kontrol eder. Duzeltmede de calisir: kayitli deger personelin
// yazdigi sayilir, yalnizca bos kalmis alan dolar (alanlari okunamadan onaylanmis kayit boyle duzelir).
function tyFillFromNote() {
  if (!TYD || TYD.items.length !== 1) return;
  const note = window.TyNot.parse($('#tyMsg').value);
  const it = TYD.items[0], t = tyTpl(it);
  if (!note || !t || (t.blocked && t.blocked.length)) return;
  const fs = t.fields.filter((f) => f.type !== 'toggle' && f.type !== 'select' && tyShown(it, f));
  const nameF = fs.filter((f) => window.TyNot.labelKind(f.label) === 'name'), numF = fs.filter((f) => window.TyNot.labelKind(f.label) === 'number');
  if (nameF.length !== 1 || numF.length !== 1) return;
  it.noteAuto = it.noteAuto || {};   // alan -> nottan yazilan deger
  let changed = false;
  for (const [f, val] of [[nameF[0], note.name], [numF[0], note.number]]) {
    if (!val) continue;
    const cur = String(it.values[f.id] == null ? '' : it.values[f.id]);
    if (cur.trim() && cur !== it.noteAuto[f.id] && cur !== String(f.def || '')) continue;   // personel yazmis: dokunulmaz
    if (cur !== val || it.noteAuto[f.id] !== val) { it.values[f.id] = val; it.noteAuto[f.id] = val; changed = true; }
  }
  if (changed) { tyError(''); tyRenderItems(); }
}
let TYN_T = null;
$('#tyMsg').addEventListener('input', () => { clearTimeout(TYN_T); TYN_T = setTimeout(tyFillFromNote, 250); });
$('#tyOrd').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tyord]');
  if (!b || !TYD) return;
  if (b.dataset.tyord === 'fill' && TYD.order) tyApplyOrder(TYD.order);
  else if (b.dataset.tyord === 'clear') { TYD.appliedNo = 0; TYD.items = [tyNewItem()]; tyRenderItems(); tyOrdShow(''); }
  tyError(''); tyOrdRender();
});
$('#tyNo').addEventListener('keydown', (e) => { if (e.key === 'Enter' && TYD && !TYD.edit && TY.api) { e.preventDefault(); tyFetchOrder(true); } });
$('#tyNo').addEventListener('change', () => tyFetchOrder());   // kutudan cikinca (8 haneli numaralar icin de)

// no: duzeltilecek kayit; fromInbox: Trendyol'dan gelen, onay bekleyen siparisin numarasi (pencere dolu acilir)
async function openTy(no, fromInbox) {
  TYD = { seq: ++TYD_SEQ, edit: false, items: [tyNewItem()] };
  const seq = TYD.seq;
  $('#tyTitle').textContent = no ? 'Trendyol siparişini düzelt' : fromInbox ? 'Trendyol siparişini kontrol et ve onayla' : 'Yeni Trendyol siparişi';
  $('#tySave').textContent = no ? 'Kaydet ve dosyayı yenile' : 'Baskı dosyasını oluştur';
  $('#tyNo').value = no ? String(no) : ''; $('#tyNo').disabled = !!no; $('#tyName').value = ''; $('#tyMsg').value = '';
  tyError(''); $('#tySave').disabled = false;
  clearTimeout(TYO_T); tyOrdShow(''); tyMsgReset();
  $('#tySideHint').textContent = (fromInbox ? 'Ürün, ebat, çerçeve ve alıcı adı Trendyol’dan gelir. Kişiselleştirme notunu Trendyol’da açıp kopyalayın ve kutuya yapıştırın: isim ve numara alanlara yazılır. Kontrol edip onaylayınca tasarım hazırlanır ve dizilecek tasarımlara girer. ' : TY.api && !no ? 'Numarayı yazınca alıcı adı, ürün, ebat ve çerçeve Trendyol’dan gelir; kişiselleştirme notunu siz yapıştırın. ' : 'Ebat ve çerçeve rengi Trendyol siparişinde yazar. ') + 'Dosyanın hazırlanması yaklaşık 2 dakika sürer; beklemeniz gerekmez.';
  $('#tyBg').classList.remove('hidden');
  if (!no) {
    tyRenderItems(); $('#tyNo').focus(); if (!TY.on) tyError('Teeinblue bağlı değil. Önce Tercihler › Trendyol bölümüne Teeinblue token’ını girin.');
    if (fromInbox) { $('#tyNo').value = String(fromInbox).replace(/\D/g, ''); $('#tyMsg').focus(); tyFetchOrder(true); }
    return;
  }
  TYD.edit = true; TYD.items = [];
  $('#tyItems').innerHTML = '<div class="ty-hint">Kayıt okunuyor…</div>';
  const r = await window.api.tyGet(Number(no));
  if (!TYD || TYD.seq !== seq) return;
  if (r.error) { tyError(r.error); $('#tySave').disabled = true; $('#tyItems').innerHTML = ''; return; }
  $('#tyName').value = r.rec.name || ''; $('#tyMsg').value = r.rec.msg || '';
  if (r.packed) tyError('Bu sipariş paketlenmiş. Düzeltirseniz yeni baskı tekrar baskı olarak dizilir.');
  TYD.items = r.rec.items.map((x) => ({ ...tyNewItem(), id: x.id, q: x.cname, qty: x.qty, tid: x.tid, values: { ...x.values }, _cid: x.cid, _vid: x.vid, loading: 'Ürün Teeinblue’dan okunuyor…' }));
  tyRenderItems();
  await Promise.all(TYD.items.map(async (it) => {
    const p = await window.api.tyProduct(it._cid).catch((e) => ({ error: String(e.message || e) }));
    if (!TYD || TYD.seq !== seq) return;
    it.loading = '';
    if (p.error) { it.error = p.error; return; }
    it.prod = p;
    const v = p.variants.find((y) => y.id === it._vid);
    it.size = v ? v.size : ''; it.color = v ? v.color : '';
    if (!p.form.templates.some((t) => t.id === it.tid)) it.tid = p.form.selector.shown ? '' : (p.form.templates[0] || {}).id || '';
    tyDefaults(it);
  }));
  if (!TYD || TYD.seq !== seq) return;
  tyRenderItems();
  for (const it of TYD.items) tyVisibility(it);
  tyFillFromNote();   // alanlari bos kalmis kayit (alanlar okunamadan onaylanmis): musterinin mesajindaki isim / numara yazilir
}
function closeTy() { $('#tyBg').classList.add('hidden'); TYD = null; clearTimeout(TYQ_T); clearTimeout(TYO_T); clearTimeout(TYN_T); }
$('#tyClose').onclick = closeTy; $('#tyCancel').onclick = closeTy;
$('#tyBg').onmousedown = (e) => { if (e.target.id === 'tyBg') closeTy(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && TYD && !$('#tyBg').classList.contains('hidden') && $('#askBg').classList.contains('hidden')) { e.stopPropagation(); closeTy(); } }, true);
$('#tyAdd').onclick = () => { if (!TYD) return; const it = tyNewItem(); TYD.items.push(it); tyRenderItems(`[data-tyq="${it.key}"]`); };
$('#tyNo').oninput = () => {
  const el = $('#tyNo'); const d = el.value.replace(/[^\d]/g, ''); if (d !== el.value) el.value = d; tyError('');
  if (!TYD || TYD.edit || !TY.api) return;
  // Numara degisti: onceki okuma gecersiz. Tam bir numara yazilinca (9+ rakam) kisa bir beklemeyle Trendyol'dan okunur
  clearTimeout(TYO_T);
  if (TYD.ordNo !== d) { TYD.ordNo = ''; tyOrdShow(''); tyOrdRender(); }
  if (/^[1-9]\d{8,13}$/.test(d)) TYO_T = setTimeout(() => tyFetchOrder(), 800);
};
$('#tyItems').addEventListener('input', (e) => {
  if (!TYD) return;
  const el = e.target;
  if (el.dataset.tyq) { const it = tyItem(el.dataset.tyq); if (!it) return; it.q = el.value; clearTimeout(TYQ_T); TYQ_T = setTimeout(() => tySearchNow(it), 220); return; }
  if (el.dataset.tyqty) { const it = tyItem(el.dataset.tyqty); if (it) it.qty = Math.min(20, Math.max(1, parseInt(el.value, 10) || 1)); return; }
  if (el.dataset.tyf && el.tagName === 'INPUT' && el.type !== 'checkbox') {
    const [key, id] = el.dataset.tyf.split('|'); const it = tyItem(key); if (it) it.values[id] = el.value; tyError('');
    const lb = el.closest('.ty-f'); if (lb && !(it && it.noteAuto && it.noteAuto[id] === el.value)) lb.classList.remove('auto');
  }
});
$('#tyItems').addEventListener('change', (e) => {
  if (!TYD) return;
  const el = e.target;
  if (el.dataset.tytpl) {
    const it = tyItem(el.dataset.tytpl); if (!it) return;
    // Sablon degisince ayni adli alanlara yazilanlar tasinir (or. "Baba ismi"): yeniden yazmak gerekmesin
    const old = tyTpl(it), typed = new Map();
    if (old) for (const f of old.fields) { const v = it.values[f.id]; if (f.type === 'text' && String(v || '').trim() && v !== f.def) typed.set(f.label, v); }
    it.tid = el.value; it.visible = null;
    const t = tyTpl(it);
    if (t) for (const f of t.fields) if (f.type === 'text' && typed.has(f.label) && !String(it.values[f.id] || '').trim()) it.values[f.id] = typed.get(f.label);
    tyDefaults(it); tyError('');
    tyRenderItems(`[data-tyf^="${it.key}|"]`); tyVisibility(it); tyFillFromNote();
    return;
  }
  if (el.dataset.tyf && (el.tagName === 'SELECT' || el.type === 'checkbox')) {
    const [key, id] = el.dataset.tyf.split('|'); const it = tyItem(key); if (!it) return;
    it.values[id] = el.type === 'checkbox' ? el.checked : el.value; tyError('');
    const t = tyTpl(it);
    if (t && t.drivers.includes(id)) tyVisibility(it, `[data-tyf="${key}|${id}"]`);
  }
});
$('#tyItems').addEventListener('click', (e) => {
  if (!TYD) return;
  const b = e.target.closest('[data-typick],[data-tychange],[data-tysize],[data-tycolor],[data-tyrm]');
  if (!b) return;
  if (b.dataset.tyrm) { TYD.items = TYD.items.filter((x) => x.key !== b.dataset.tyrm); if (!TYD.items.length) TYD.items.push(tyNewItem()); tyRenderItems(); return; }
  const [key, val] = (b.dataset.typick || b.dataset.tychange || b.dataset.tysize || b.dataset.tycolor).split('|');
  const it = tyItem(key);
  if (!it) return;
  if (b.dataset.typick) { it.auto = false; tyPick(it, Number(val)); return; }
  if (b.dataset.tychange) {
    // Urun stok koduyla secildiyse kutu bosaltilir: ayni kod yeniden aranirsa ayni urun kendiliginden geri secilir, degistirilemez
    if (it.auto) { it.q = ''; it.auto = false; }
    it.prod = null; it.results = null; it.error = ''; it.tid = ''; it.values = {}; it.visible = null; it.size = ''; it.color = ''; tyRenderItems(`[data-tyq="${it.key}"]`); if (it.q.trim().length >= 2) tySearchNow(it); return;
  }
  if (b.dataset.tysize) it.size = it.size === val ? '' : val; else it.color = it.color === val ? '' : val;
  tyError(''); tyRenderItems();
});
$('#tyForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!TYD) return;
  const fail = (msg, sel) => { tyError(msg); const el = sel && document.querySelector(sel); if (el) el.focus(); };
  const no = $('#tyNo').value.trim();
  if (!/^[1-9]\d{7,13}$/.test(no)) return fail('Trendyol sipariş numarası 8-14 rakamdır. Trendyol panelindeki siparişten kopyalayın.', '#tyNo');
  if (tyStaleNo()) return fail(`Ürünler #${tyStaleNo()} siparişinden doldurulmuştu, numara ise #${no}. Numarayı kontrol edin; başka bir siparişse üstteki “Ürünleri temizle” ile ürünleri yeniden seçin.`, '#tyNo');
  const items = [];
  for (const [i, it] of TYD.items.entries()) {
    const n = TYD.items.length > 1 ? `${i + 1}. ürün: ` : '';
    if (!it.prod) return fail(n + 'Ürünü seçin.', `[data-tyq="${it.key}"]`);
    if (!it.size || !it.color || !tyVid(it)) return fail(n + (!it.size ? 'Ebat seçin.' : !it.color ? 'Çerçeve rengini seçin.' : 'Bu ebat ve çerçeve birlikte yok; başka bir seçim yapın.'));
    const t = tyTpl(it);
    if (!t) return fail(`${n}“${it.prod.form.selector.label}” seçin.`, `[data-tytpl="${it.key}"]`);
    if (t.blocked.length) return fail(n + 'Bu ürün bu ekrandan hazırlanamıyor.');
    const shown = t.fields.filter((f) => tyShown(it, f));
    for (const f of shown) { const v = it.values[f.id]; if (f.required && f.type !== 'toggle' && !String(v == null ? '' : v).trim()) return fail(`${n}“${f.label}” boş bırakılamaz.`, `[data-tyf="${it.key}|${f.id}"]`); }
    items.push({ id: it.id, cid: it.prod.id, vid: tyVid(it), tid: t.id, qty: it.qty, shown: shown.map((f) => f.id), values: Object.fromEntries(shown.map((f) => [f.id, it.values[f.id]])) });
  }
  // Trendyol'da iptal edilmis ya da odemesi onaylanmamis siparis: bir kez durdurulur, ikinci basista olusturulur
  const tyo = TYD.order && String(TYD.order.no) === no ? TYD.order : null;
  if (tyo && (tyo.cancelled || tyo.waiting) && TYD.warnedNo !== no) {
    TYD.warnedNo = no;
    return fail((tyo.cancelled ? 'Bu sipariş Trendyol’da iptal edilmiş görünüyor.' : 'Trendyol bu siparişin ödemesini henüz onaylamadı; durum “Yeni” olunca basılmalı.') + ' Yine de oluşturmak için düğmeye bir kez daha basın.');
  }
  const b = $('#tySave'), label = b.textContent;
  b.disabled = true; b.textContent = 'Teeinblue’ya gönderiliyor…'; tyError('');
  let r;
  try { r = await window.api.tySave({ no, name: $('#tyName').value, msg: $('#tyMsg').value, edit: TYD.edit, okEmpty: TYD.warnedEmpty === no, items }); } catch (err) { r = { error: String(err.message || err) }; }
  b.disabled = false; b.textContent = label;
  if (!TYD) return;
  if (r.canceled) return;
  // Musterinin mesaji var ama tasarima hicbir sey yazilmadi (yazilacak alan bulunamadi ya da alanlar bos birakildi):
  // kaydedilmeden bir kez durdurulur; ayni numarayla ikinci basista olusturulur (kayit "personel onayladi" diye isaretlenir)
  if (r.confirmEmpty) { TYD.warnedEmpty = no; return fail('Müşterinin mesajı var ama tasarıma hiçbir şey yazılmadı; tasarım müşterinin yazdıkları olmadan hazırlanır. Doğrusu buysa düğmeye bir kez daha basın.'); }
  if (r.error) return fail(r.error, r.field === 'no' ? '#tyNo' : null);
  const wasEdit = TYD.edit;
  closeTy();
  toast(r.needs ? `#${r.no} kaydedildi · baskı dosyası hazırlanıyor (yaklaşık 2 dakika)` : wasEdit ? `#${r.no} kaydedildi · tasarım bilgileri değişmediği için baskı dosyası yenilenmedi` : `#${r.no} kaydedildi`);
  if (VIEW !== 'trendyol') setView('trendyol'); else loadTy();
  refreshAll();
};
