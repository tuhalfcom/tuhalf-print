'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, Notification, nativeImage, powerMonitor, powerSaveBlocker, session, clipboard, screen } = require('electron');
// Ag istekleri asla sonsuza kadar beklemesin (bilgisayar uykudan donunce ya da internet kopunca
// asili kalan bir istek otomatik kontrolu durduruyordu). Kendi suresi verilmeyen istekler 60 sn'de kesilir.
{
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (url, opts = {}) => nativeFetch(url, opts.signal ? opts : { ...opts, signal: AbortSignal.timeout(60000) });
}
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { JsonStore } = require('./store');
const { runDownload, findStale, replaceDesign, fetchOrderDetails, fetchPayStatuses, holdReason, fetchOrderAddresses, fetchOrderPresence, fetchOrderForPack, fetchOrderBriefs, isCodText, printItems, fetchOrderDesigns, fetchDesign, localCopies, shopHost } = require('./downloader');
const F = require('./folders');
const { packAll } = require('./packer');
const PS = require('./photoshop');
const { createUpdater } = require('./updater');
const { parseName, noteName, noteNames, isNote, NOTE_SIZE, buildName, parseOrderRefs, pickPieces } = require('./naming');
const K = require('./kargo');
const Shared = require('./shared');
const Kod = require('./kod');
const Paket = require('./paket');
const Yazdir = require('./yazdir');
const Hazir = require('./hazir');
const Adres = require('./adres');
const Ty = require('./trendyol');
const TyApi = require('./tyapi');
const Zpl = require('./zpl');
const Tib = require('./teeinblue');
const { labelPdf, htmlPdf } = require('./etiket');
const EtiketSayfa = require('../renderer/etiketsayfa');
const { Sheet: A4Sheet, CAP: A4_CAP } = require('./a4sayfa');

const ROOT = path.join(__dirname, '..', '..');
const ICON = path.join(ROOT, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const TRAY_ICON = path.join(ROOT, 'build', 'tray.png');
const JSX = (n) => path.join(ROOT, 'src', 'jsx', n);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let win = null, tray = null, timer = null, quitting = false;
let config, state, updater, a4;   // a4: bekleyen A4 etiket sayfasi (a4sayfa.js)
const logs = [];
const status = { running: false, lastCheck: null, nextCheck: null, lastError: null, job: null };

// ---------------- Ayarlar ----------------
function defaults() {
  return {
    shop: '', clientId: '', clientSecret: '', apiVersion: '2026-10',
    downloadDir: path.join(app.getPath('desktop'), 'BASKI'),
    firstOrderNo: 0, lookbackDays: 10, renderWaitMin: 5, missingWarnMin: 120,
    dayEnd: '18:00', intervalMin: 5, openAtLogin: true,
    colorWords: ['Siyah', 'Beyaz', 'Ahsap', 'Naturel', 'Ceviz', 'Gold', 'Altin', 'Gumus', 'Silver', 'Mese'],
    print: { rollWidthMm: 609.6, maxLengthMm: 720.01, marginMm: 3, gapMm: 1, dpi: 300, portraitLocked: [], minFill: 75,
      // Baski alti kodu: tasarimin alt kenarina barkod + siparis no + cerceve rengi seridi (cercevenin ic payinin altinda kalir).
      // Cercevede gorunmedigi denenmeden acilmasin diye varsayilan kapali.
      strip: { enabled: false, bottomMm: 1, leftMm: 8, heightMm: 3.2 } },
    // Paketleme: kod okutulunca fisi sormadan yazdir; siyah disi cercevede renk onayi iste
    pack: { autoPrint: true, colorConfirm: true, preview: false },
    // Iki yazici: buyuk ebatlar (50x70, 70x100) 44 inc rulolu buyuk yaziciya, kalan her sey kucuk yaziciya
    // mode: both = ebadina gore dagit, a / b = hepsini tek yaziciya diz (or. digerinin rulosu bitti)
    printers: { mode: 'both', a: { name: 'Canon 2600S' }, b: { name: 'Canon 4600S', enabled: true, sizes: '50x70, 70x100', rollWidthMm: 1117.6, maxLengthMm: 1050 } },
    // Pazartesi sabahi hafta sonu siparislerinin dolu sayfalarini kendiliginden bas (varsayilan kapali)
    autoPrint: { enabled: false, time: '06:30', printer: 'b', max: 5, deviceA: '', deviceB: '' },
    card: { enabled: true, file: '', wMm: 0, hMm: 0, maxPerSheet: 0 },
    // paper: 100 = termal 100x100 etiket, own = fisin kendi olcusu, a4x6 = A4 etiket kagidi (6'li, 99,1 x 93,1 mm): fisler
    // bekleyen sayfada toplanir, 6 olunca yazdirilir. a4dx / a4dy: yazicinin kagidi kacik almasina karsi kaydirma (mm)
    kargo: { geliverToken: '', codUrl: 'https://tuhalf-etiket.tuhalfcom.workers.dev', codKey: '', printer: '', days: 14, geliverLabel: 'dinamik', paper: '100', a4dx: 0, a4dy: 0,
      // addrHold: adresi hatali siparisin tasarimi adres duzelene kadar dizilmez / basilmaz (adres.js)
      addrHold: true },
    // Trendyol siparislerinin baski dosyasini Teeinblue uretir: Teeinblue paneli > AI Connection (MCP) > "mcp:access" yetkili token.
    // tibUrl: paneldeki "Endpoint URL" farkliysa (bos = https://mcp.teeinblue.com/mcp)
    trendyol: { tibToken: '', tibUrl: '', sellerId: '', apiKey: '', apiSecret: '' },
    photoshopPath: '', schema: 5,
    station: '', roles: { download: true }, sound: true, autoUpdate: true,
  };
}

// Eski PowerShell kurulumundan (Belgeler\tuhalf-baski) ayarlari ve gecmisi al
function importLegacy() {
  const dir = path.join(app.getPath('documents'), 'tuhalf-baski');
  const f = path.join(dir, 'ayarlar.json');
  if (!fs.existsSync(f) || config.data.shop) return false;
  try {
    const a = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
    const b = a.Baski || {};
    config.set({
      shop: a.MagazaAdresi || '', clientId: a.ClientId || '', clientSecret: a.ClientSecret || '',
      apiVersion: a.ApiSurumu || '2026-10',
      downloadDir: String(a.IndirmeKlasoru || '').replace(/%([^%]+)%/g, (m, v) => process.env[v] || m) || config.data.downloadDir,
      firstOrderNo: a.IlkSiparisNo || 0, lookbackDays: a.GeriyeDonukGun || 10,
      renderWaitMin: a.RenderBeklemeDakika || 5, missingWarnMin: a.EksikUyariDakika || 120,
      dayEnd: a.MesaiBitisSaati || '18:00', colorWords: a.RenkKelimeleri || config.data.colorWords,
      print: {
        rollWidthMm: b.RuloGenisligiMm || 610, maxLengthMm: b.MaksUzunlukMm || 720, marginMm: b.KenarBoslukMm ?? 3,
        gapMm: b.AraBoslukMm ?? 0, dpi: b.Dpi || 300, portraitLocked: b.DikKalacakEbatlar || ['30x42', '50x70'],
      },
    });
    const st = path.join(dir, 'veri', 'indirilen-siparisler.txt');
    if (fs.existsSync(st)) {
      const ids = fs.readFileSync(st, 'utf8').replace(/^﻿/, '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      state.set({ downloaded: Array.from(new Set([...(state.data.downloaded || []), ...ids])) });
    }
    log('ok', 'Eski kurulumdaki ayarlar ve indirme geçmişi aktarıldı.');
    if (process.platform === 'win32') {
      // Eski zamanlanmis gorev ayni dosyalari tekrar indirmesin
      require('child_process').execFile('schtasks', ['/Delete', '/TN', 'Tuhalf Baski Dosyalari', '/F'], (err) => {
        if (err) log('warn', 'Eski "Tuhalf Baski Dosyalari" görevi silinemedi; Görev Zamanlayıcı\'dan elle kaldırın.');
        else log('ok', 'Eski zamanlanmış görev kaldırıldı (artık Tuhalf Print indiriyor).');
      });
    }
    return true;
  } catch (e) { log('error', 'Eski ayarlar okunamadı: ' + e.message); return false; }
}

// ---------------- Log / olaylar ----------------
function log(level, msg) {
  const e = { t: Date.now(), level, msg };
  logs.push(e); if (logs.length > 300) logs.shift();
  try {
    const dir = path.join(app.getPath('userData'), 'log');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, new Date().toISOString().slice(0, 7) + '.log'),
      `${new Date().toLocaleString('tr-TR')}  [${level}] ${msg}\n`);
  } catch { /* */ }
  send('log', e);
}
function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); if (ch === 'refresh' || ch === 'kargo-updated') phoneSoon(); }
function pushStatus() { send('status', publicStatus()); }
function publicStatus() { return { ...status, platform: process.platform, version: app.getVersion() }; }
function notify(title, body) { try { if (Notification.isSupported()) new Notification({ title, body, icon: ICON }).show(); } catch { /* */ } }

// ---------------- Odeme durumu (havale bekleyen / iptal siparisler basilmaz) ----------------
function holdOf(no) { if (!no) return null; const sr = sorunluOf(no); if (sr) return 'Sorunlu' + (sr.not ? ': ' + sr.not : ''); return tyHold(no) || holdReason((state.data.pay || {})[no]) || addrHold(no); }
// ---------- Adresi hatali siparis basilmaz (adres.js) ----------
// "Adres hatalari" ekranindaki siparisin tasarimi adres duzelene kadar dizilmez, sayfasi basilmaz, otomatik baskiya girmez.
// Kayitlar kargo listesi her okundugunda guncellenir (syncAddrErr); program kapaninca da durur.
const addrOn = () => (config.data.kargo || {}).addrHold !== false;
const addrErrOf = (no) => (state.data.addrErr || {})[Number(no)] || null;
function addrHold(no) {
  no = Number(no);
  if (!no || !addrOn()) return null;
  const a = addrErrOf(no);
  // Isi bitmis siparis (gonderilmis / paketlenmis) ve Trendyol siparisi adres yuzunden bekletilmez
  if (!a || tyAny(no) || isShipped(no) || packedDone(no)) return null;
  return Adres.reason(a);
}
// Trendyol kayitlari (asagida "Trendyol"): siparis no -> kayit. Silinen kayit 30 gun "silindi" olarak durur.
const tyAll = () => state.data.trendyol || {};
const tyAny = (no) => tyAll()[Number(no)] || null;
const tyOf = (no) => { const r = tyAny(no); return r && !r.del ? r : null; };
// Silinmis siparisin ve duzeltmesi suren siparisin eski dosyasi dizilmez, sayfasi basilmaz
// Musterinin mesaji var ama tasarimin hicbir alanina bir sey girilmemis (alanlar okunamadan onaylanmis kayit): basilmaz
const tyHold = (no) => { const r = tyAny(no); return !r ? null : r.del ? 'Trendyol siparişi silindi' : Ty.stale(r) ? 'Trendyol: düzeltilen tasarım hazırlanıyor'
  : Ty.unfilled(r) ? 'Trendyol: müşterinin yazdıkları tasarıma girilmemiş (Trendyol ekranında “Düzelt”)' : null; };

// ---------- Sorunlu siparisler (musteri degisiklik istedi / yazim hatasi) ----------
// Liste etiket sunucusunda tutulur: telefondan ve programdan eklenir, tum bilgisayarlar ayni listeyi gorur.
// Sorunlu siparisin tasarimlari baski sirasindan cikar, kargo fisi uyarmadan yazdirilmaz.
function sorunluOf(no) { return (state.data.sorunlu || {})[Number(no)] || null; }
function kargoBase() { const k = config.data.kargo || {}; return k.codUrl && k.codKey ? { base: String(k.codUrl).trim().replace(/\/+$/, ''), key: k.codKey } : null; }
let sorunluAt = 0;
async function syncSorunlu(force) {
  const b = kargoBase(); if (!b) return state.data.sorunlu || {};
  if (!force && Date.now() - sorunluAt < 20000) return state.data.sorunlu || {};
  sorunluAt = Date.now();
  try {
    const r = await fetch(`${b.base}/api/sorunlu`, { headers: { Authorization: 'Bearer ' + b.key, Accept: 'application/json' } });
    if (!r.ok) return state.data.sorunlu || {};
    applySorunlu((await r.json()).liste || {});
  } catch { /* cevrimdisi: son bilinen liste kullanilir */ }
  return state.data.sorunlu || {};
}
function applySorunlu(liste) {
  const old = state.data.sorunlu || {};
  const a = JSON.stringify(Object.keys(old).sort().map((k) => [k, old[k].not])), b2 = JSON.stringify(Object.keys(liste).sort().map((k) => [k, liste[k].not]));
  if (a === b2) return;
  for (const k of Object.keys(liste)) if (!old[k]) { log('warn', `#${k} sorunlu olarak işaretlendi${liste[k].by ? ' (' + liste[k].by + ')' : ''}${liste[k].not ? ': ' + liste[k].not : ''} — baskı ve kargo durduruldu.`); notify(`#${k} sorunlu sipariş`, liste[k].not || 'Baskı ve kargo durduruldu'); }
  for (const k of Object.keys(old)) if (!liste[k]) log('ok', `#${k} sorunu çözüldü, dizilecek tasarımlara geri döndü.`);
  state.data.sorunlu = liste; state.save();
  plan.memo = null; kargoCache = null;
  send('refresh'); send('kargo-updated');
}
setInterval(() => { syncSorunlu(false).catch(() => {}); }, 45000);
ipcMain.handle('sorunlu-list', async (_e, force) => syncSorunlu(!!force));
ipcMain.handle('sorunlu-set', async (_e, no, not, sil) => {
  const b = kargoBase();
  if (!b) return { error: 'Önce Tercihler › Kargo’da etiket sunucusu girilmeli (sorunlu listesi orada tutulur).' };
  try {
    const r = await fetch(`${b.base}/api/sorunlu`, { method: 'POST', headers: { Authorization: 'Bearer ' + b.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ no, not: not || '', sil: !!sil, by: stationName() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: j.hata || (r.status === 404 ? 'Etiket sunucusu güncel değil' : `Sunucu yanıtı: HTTP ${r.status}`) };
    applySorunlu(j.liste || {});
    return { ok: true, liste: j.liste };
  } catch (e) { return { error: e.message }; }
});
// Yeni gelen musteri notlarini bir kez bildir (personel atlamasin)
function noteAlerts(list) {
  const seen = state.data.notesSeen || (state.data.notesSeen = {});
  let changed = false;
  for (const o of list || []) {
    if (!o.note || seen[o.no] || o.cancelled) continue;
    seen[o.no] = Date.now(); changed = true;
    const first = !state.data.notesInit;
    if (!first) { log('warn', `#${o.no} müşteri notu: ${o.note.replace(/\s+/g, ' ').slice(0, 140)}`); notify(`#${o.no} siparişinde müşteri notu var`, o.note.slice(0, 180)); }
  }
  if (!state.data.notesInit) { state.data.notesInit = Date.now(); changed = true; }
  const cut = Date.now() - 30 * 864e5;
  for (const k of Object.keys(seen)) if (seen[k] < cut) delete seen[k];
  if (changed) state.save();
}
function updatePay(list) {
  if (!list || !list.length) return;
  const pay = { ...(state.data.pay || {}) };
  const now = Date.now();
  let cancelled = false;
  for (const p of list) {
    if (!p.no) continue;
    if (p.cancelled && !(pay[p.no] || {}).cancelled) cancelled = true;
    const before = holdReason(pay[p.no]);
    pay[p.no] = { cancelled: p.cancelled, financial: p.financial, gateways: p.gateways, shipping: p.shipping, shipped: p.shipped !== undefined ? p.shipped : p.fulfillment !== undefined ? p.fulfillment === 'FULFILLED' : !!(pay[p.no] || {}).shipped, at: now };
    const after = holdReason(pay[p.no]);
    if (before && !after) log('ok', `#${p.no} ödemesi onaylandı, dizilecek tasarımlara alındı.`);
  }
  for (const k of Object.keys(pay)) if (now - pay[k].at > 120 * 864e5) delete pay[k];
  state.data.pay = pay; state.save();
  if (cancelled) setTimeout(() => purgeCancelled().catch(() => {}), 0);
}
// Siparis numaralarini Shopify'da arar ve odeme bilgisini tazeler. Donus: Shopify'in dondurdugu numaralar (Set);
// Shopify'a sorulamadiysa (ayar eksik / istek basarisiz) null. "Soruldu ama donmedi" = o numarada siparis yok.
async function refreshPay(nos) {
  const c = config.data;
  nos = [...new Set((nos || []).map(Number).filter(Boolean))];
  if (!nos.length || !c.shop || !c.clientId || !c.clientSecret) return null;
  try { const list = await fetchPayStatuses(c, nos); updatePay(list); return new Set(list.map((x) => x.no)); } catch { return null; }
}
// ---------- Iptal edilen siparislerin baski dosyalarini sil ----------
// Dosya klasorde kalirsa Bridge / Photoshop'tan yanlislikla basilabilir. Geri Donusum Kutusu'na gonderilir;
// ag klasorunde cop kutusu yoksa dogrudan silinir.
const isCancelled = (no) => !!((state.data.pay || {})[Number(no)] || {}).cancelled;
async function trash(p) { try { await shell.trashItem(p); } catch { /* cop kutusu yok */ } if (fs.existsSync(p)) fs.rmSync(p); }
let purging = false;
async function purgeCancelled() {
  const root = downloadDir();
  if (purging || status.job || !root || !fs.existsSync(root)) return;   // sayfa hazirlanirken dokunma, sonraki kontrolde silinir
  const files = F.filesOfOrders(root, isCancelled);
  if (!files.length) return;
  if (!Shared.lock(root, 'sayfa-hazirlama', stationName()).ok) return;
  purging = true;
  try {
    syncShared();
    const arranged = { ...(state.data.arranged || {}) }, gone = new Map();
    for (const f of files) {
      try { await trash(f.path); delete arranged[f.name]; gone.set(f.order, (gone.get(f.order) || 0) + 1); }
      catch (e) { log('warn', `#${f.order} iptal edildi ama ${f.name} silinemedi (dosya açık olabilir), tekrar denenecek: ${e.message}`); }
    }
    state.data.arranged = arranged; state.data.arrangedAt = Date.now(); state.save(); syncShared();
    const sheets = F.listSheets(root), printed = state.data.printed || {};
    for (const [no, n] of gone) {
      const on = sheets.filter((s) => ((s.meta && s.meta.items) || []).some((i) => !i.card && Number(i.order) === no));
      const todo = on.filter((s) => !printed[s.path]).map((s) => s.name), done = on.filter((s) => printed[s.path]).map((s) => s.name);
      const extra = (todo.length ? ` ${todo.join(', ')} sayfasında duruyor: “Baskı al” ekranından yeniden dizin.` : '') + (done.length ? ` ${done.join(', ')} ile basılmıştı: baskıyı ayırın.` : '');
      log('warn', `#${no} iptal edildi, ${n} baskı dosyası silindi.${extra}`);
      notify(`#${no} iptal edildi`, `Baskı dosyası silindi.${extra}`);
    }
  } finally { purging = false; Shared.unlock(root, 'sayfa-hazirlama', stationName()); send('refresh'); }
}
// ---------- Teeinblue'da duzeltilen tasarimi yenile ----------
// links: { order, stem, url }. force: degismis mi diye sormadan yeniden indir (kullanici istedi).
let freshenBusy = null, freshenOldAt = 0;
function freshen(links, force) {
  const run = async () => {
    const root = downloadDir(), changed = [];
    if (!links || !links.length || !root || !fs.existsSync(root)) return changed;
    const list = await findStale(root, links, force);
    if (!list.length) return changed;
    if (purging || status.job || !Shared.lock(root, 'sayfa-hazirlama', stationName()).ok) { if (force) throw new Error('Sayfa hazırlanıyor, bitince tekrar deneyin.'); return changed; }
    purging = true;
    try {
      syncShared();
      const arranged = { ...(state.data.arranged || {}) }, refreshed = { ...(state.data.refreshed || {}) }, printed = state.data.printed || {};
      const sheets = F.listSheets(root);
      for (const l of list) {
        const on = sheets.filter((s) => ((s.meta && s.meta.items) || []).some((i) => i.fileName === l.local.name));
        const todo = on.filter((s) => !printed[s.path]).map((s) => s.name), done = on.filter((s) => printed[s.path]).map((s) => s.name);
        try {
          if (!(await replaceDesign(l, { trash, requeue: !todo.length }))) continue;
          if (!todo.length) delete arranged[l.local.name];
          refreshed[l.order] = Date.now(); changed.push(l);
          const msg = done.length && !todo.length ? `Eski hali ${done.join(', ')} ile basılmıştı: o baskıyı ayırın, yenisi dizilecek tasarımlara eklendi.`
            : todo.length ? `${todo.join(', ')} sayfasında eski hali duruyor: “Baskı al” ekranından yeniden dizin.` : 'Eski dosya kaldırıldı.';
          log('warn', `#${l.order} tasarımı Teeinblue'da güncellendi, yeni dosya indi. ${msg}${sorunluOf(l.order) ? ' Sipariş hâlâ sorunlu listesinde: düzeldiyse “Sorun çözüldü”ye basın.' : ''}`);
          notify(`#${l.order} tasarımı güncellendi`, msg + (sorunluOf(l.order) ? ' Düzeldiyse “Sorun çözüldü”ye basın.' : ''));
        } catch (e) { log('warn', `#${l.order} için yeni tasarım alınamadı, eski dosyayı basmayın; tekrar denenecek (${e.message}).`); if (force) throw e; }
      }
      for (const k of Object.keys(refreshed)) if (Date.now() - refreshed[k] > 30 * 864e5) delete refreshed[k];
      state.data.arranged = arranged; state.data.refreshed = refreshed;
      if (changed.length) state.data.arrangedAt = Date.now();
      state.save(); syncShared();
    } finally { purging = false; Shared.unlock(root, 'sayfa-hazirlama', stationName()); if (changed.length) { send('refresh'); phoneSoon(); } }
    return changed;
  };
  const p = (freshenBusy || Promise.resolve()).catch(() => {}).then(run);
  freshenBusy = p.catch(() => {});
  return p;
}
const linksOf = (nos) => { const s = new Set(nos.map(Number)); return (state.data.links || []).filter((l) => s.has(l.order)); };
// Dizmeden / basmadan hemen once son bir bakis (internet yavassa isi en fazla 20 sn bekletir)
const freshenSoon = (nos) => Promise.race([freshen(linksOf(nos)), new Promise((r) => setTimeout(r, 20000))]).catch(() => {});
// Siradaki ve basilmamis sayfalardaki siparislerin guncel durumunu Shopify'dan sor (iptal / odeme)
async function refreshHeld(skip) {
  const root = downloadDir();
  if (!root || !fs.existsSync(root)) return;
  const nos = new Set();
  for (const it of F.pendingItems(root, [], state.data.arranged || {}).items) if (it.order && !(skip && skip.has(it.order)) && !tyAny(it.order)) nos.add(it.order);
  for (const s of F.listSheets(root)) if (!(state.data.printed || {})[s.path]) for (const i of (s.meta && s.meta.items) || []) { const no = Number(i.order); if (!i.card && no && !(skip && skip.has(no)) && !tyAny(no)) nos.add(no); }
  if (nos.size) updatePay(await fetchPayStatuses(config.data, Array.from(nos)));
}

// ---------------- Uygulama ici onay penceresi (Windows kutusu yerine kendi tasarimimiz) ----------------
let askSeq = 0;
const askWait = new Map();
function ask(o) {
  if (!win || win.isDestroyed()) return dialog.showMessageBox(o);
  const id = ++askSeq;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  return new Promise((resolve) => {
    askWait.set(id, resolve);
    win.webContents.send('ask', { id, type: o.type || 'info', title: o.title || '', message: o.message || '', detail: o.detail || '', buttons: o.buttons || ['Tamam'], defaultId: o.defaultId ?? 0, cancelId: o.cancelId ?? 0, danger: !!o.danger });
  });
}
ipcMain.on('ask-reply', (_e, id, response) => { const r = askWait.get(id); if (r) { askWait.delete(id); r({ response }); } });

// ---------------- Indirme dongusu ----------------
// Suren kontrol her sipariste ve her indirme denemesinde iz birakir (status.runBeat). Son izden bu yana bu kadar sure
// gectiyse kontrol takilmis (ya da bilgisayar kontrolun ortasinda uyumus) sayilir: yenisi baslatilir, eskisi birakilir.
const RUN_LIMIT_MS = 15 * 60000;
const runLimit = () => Number(config && config.data && config.data._runLimitMs) || RUN_LIMIT_MS;   // (_runLimitMs: denemeler icin)
const runStuck = () => status.running && Date.now() - (status.runBeat || status.runStart || 0) >= runLimit();
let retryIn = 0;
async function checkNow(opts = {}) {
  if (status.running && !runStuck()) return { busy: true };
  if (status.running) log('warn', 'Önceki kontrol yanıt vermedi; yeniden başlatılıyor.');
  const runId = (status.runId || 0) + 1;
  status.running = true; status.runId = runId; status.runStart = Date.now(); status.runBeat = status.runStart; status.lastError = null; pushStatus();
  syncShared();
  await syncSorunlu(false).catch(() => {});
  const done = new Set(state.data.downloaded || []);
  try {
    const redo = Number(opts.redownloadFrom) || 0;
    if (!redo && config.data.roles && config.data.roles.download === false) {
      // Bu bilgisayar indirme yapmiyor (indirmeyi ana bilgisayar yapar); ortak klasordeki dosyalari kullanir
      try { await refreshHeld(); } catch { /* */ }
      log('info', 'Bu bilgisayar indirme yapmıyor; ortak klasördeki dosyalar kullanılıyor.');
      send('refresh');
      return { files: [], pending: [], skippedRole: true };
    }
    log('info', redo ? `#${redo} ve sonraki siparişler yeniden indiriliyor…` : 'Yeni siparişler kontrol ediliyor…');
    // "Sadece hazirlanmamis siparisler": kargo fisi yazdirilmis / paketlenmis olanlar da inmez (yeniden basilmasin)
    let skipNos = null, packNos = null;
    if (redo && opts.unshipped && !opts.only) {
      try { await loadKargo(true); } catch (e) { log('warn', 'Kargo bilgisi okunamadı; kargo fişi yazdırılmış siparişler ayrılamadı: ' + e.message); }
      skipNos = new Set([...Object.keys(state.data.labeled || {}), ...Object.keys(state.data.packed || {})].map(Number).filter((n) => packedDone(n) || labelInfo(n)));
      packNos = new Set([...skipNos].filter((n) => packedDone(n)));
    }
    // Kendiliginden yapilan kontrol eskiyince birakilir: iki iz arasi sinirdan uzun (bilgisayar kontrolun ortasinda uyumus:
    // eldeki siparis listesi artik guncel degil, bu arada iptal edilmis ya da duzenlenmis siparisin tasarimi inerdi) ya da
    // yerine yenisi baslamis (iki kontrol ayni siparisleri birlikte indirirdi). Inen dosyalar yerinde kalir; yeni kontrol
    // kaldigi yerden surer. Elle istenen yeniden indirme birakilmaz, yalnizca iz birakir (ustune ikinci kontrol baslamasin).
    let stale = false;
    const alive = () => {
      if (stale || status.runId !== runId) return false;
      const now = Date.now();
      if (now - status.runBeat >= runLimit()) { stale = true; return false; }
      status.runBeat = now;
      return true;
    };
    const beat = () => { if (status.runId === runId) status.runBeat = Date.now(); return true; };
    const cfg = redo ? { ...config.data, redownloadFrom: redo, redownloadOnly: opts.only || 0, redownloadUnshipped: !!opts.unshipped, redownloadSkip: skipNos, redownloadPacked: packNos, lookbackDays: Math.max(120, config.data.lookbackDays || 0), alive: beat }
      : { ...config.data, ignoreBefore: state.data.resetAt || 0, alive };
    const r = await runDownload(cfg, done, log);
    if (!redo && (r.aborted || status.runId !== runId)) {
      // Yarida kalan kontrolun odeme / tasarim bilgisi kullanilmaz. Yerine yenisi baslamadiysa indirme kaydi yazilir ve
      // kontrol hemen yeniden yapilir; basladiysa durumu yenisi yazar.
      const mine = status.runId === runId;
      if (mine) { state.set({ downloaded: Array.from(done).slice(-8000) }); retryIn = 1; }
      log('warn', `Sipariş kontrolü yarıda bırakıldı (${mine ? 'bilgisayar uyudu ya da kontrol takıldı; yeniden yapılacak' : 'yerine yenisi başladı'})` + (r.files.length ? `; ${r.files.length} dosya inmişti.` : '.'));
      if (r.files.length) send('refresh');
      return { ...r, aborted: true };
    }
    retryIn = r.retryInMs || 0;   // yeni siparisin dosyasi hazir olunca beklemeden tekrar bak
    if (r.edited && r.edited.length) keepLaid(r.edited);   // Shopify'da degisen siparisin yeni dosyasi: fisi yazdirilmis olsa da basilacak
    updatePay(r.payments);
    // Yeni inen tasarimin siparisi adres hatalarinda: neden dizilmeyecegi etkinlikte yazsin (hata sonradan gorulurse syncAddrErr yazar)
    try {
      for (const no of new Set(r.files.map((f) => (parseName(path.basename(f)) || {}).order).filter(Boolean))) {
        const h = holdOf(no);
        if (Adres.isReason(h)) log('warn', `#${no}: ${h}. Tasarımı adres düzelene kadar dizilmez.`);
      }
    } catch { /* yalnizca bilgi satiri */ }
    try { await refreshHeld(new Set((r.payments || []).map((p) => p.no))); } catch (e) { log('warn', 'Ödeme durumu kontrol edilemedi: ' + e.message); }
    state.set({ downloaded: Array.from(done).slice(-8000) });
    if (r.links) {
      state.data.links = r.links; state.save();
      // Son 24 saatin siparisleri her kontrolde, daha eskiler saatte bir
      const all = Date.now() - freshenOldAt > 3600e3; if (all) freshenOldAt = Date.now();
      try { r.updated = await freshen(r.links.filter((l) => all || Date.now() - l.at < 864e5)); } catch (e) { log('warn', 'Güncellenen tasarımlar kontrol edilemedi: ' + e.message); }
    }
    if (r.force.length) { const u = await freshen(r.force, true); r.updated = u; r.same = r.force.length - u.length; }
    syncShared();
    if (redo) {
      log('ok', `Yeniden indirme bitti: ${r.files.length + ((r.updated || []).length)} dosya indi` + (r.same ? `, ${r.same} dosya zaten güncel` : '') + (r.skipped ? `, ${r.skipped} dosya zaten vardı` : '') + (r.shipped ? `, gönderilmiş ${r.shipped} sipariş atlandı` : '') + (r.packedSkip ? `, paketlenmiş ${r.packedSkip} sipariş atlandı` : '') + (r.prepared ? `, kargo fişi yazdırılmış ${r.prepared} sipariş atlandı` : '') + (r.files.length ? ` → ${r.folderName}` : '') + '.');
      if (r.files.length) send('refresh');
    } else
    log(r.files.length ? 'ok' : 'info', r.files.length ? `${r.files.length} dosya indi → ${r.folderName}` : 'Yeni baskı dosyası yok.');
    if (r.pending.length) log('info', 'Bekleyen: ' + r.pending.join(', '));
    if (r.files.length) notify('Tuhalf Print', `${r.files.length} yeni baskı dosyası indi`);
    detailCache = null;
    send('refresh');   // odeme durumu degismis olabilir: yeni dosya olmasa da ekranlari yenile
    const kk = config.data.kargo || {};
    if (kk.geliverToken || kk.codKey) kargoReload().then(() => send('kargo-updated'));
    return r;
  } catch (e) {
    status.lastError = e.message; log('error', e.message);
    return { error: e.message };
  } finally {
    purgeCancelled().catch((e) => log('warn', 'İptal edilen siparişlerin dosyaları silinemedi: ' + e.message));
    if (status.runId === runId) { status.running = false; status.lastCheck = Date.now(); schedule(); pushStatus(); }
  }
}

function schedule() {
  clearTimeout(timer);
  let ms = Math.max(5, config.data.intervalMin) * 60000;
  if (retryIn > 0) { ms = Math.min(ms, Math.max(30000, retryIn)); retryIn = 0; }
  status.nextCheck = Date.now() + ms;
  timer = setTimeout(checkNow, ms);
}

// ---------------- Yerlesim ----------------
// Ayarlardaki klasor yoksa (or. OneDrive masaustu) gercek masaustundeki BASKI klasorune dus
function downloadDir() {
  const d = config.data.downloadDir;
  if (d && fs.existsSync(d)) return d;
  const alt = path.join(app.getPath('desktop'), 'BASKI');
  return fs.existsSync(alt) ? alt : d;
}
// ---------- Ortak durum (cok bilgisayar) ----------
const stationName = () => (config.data.station || os.hostname() || 'Bilgisayar').trim();
let sharedCache = null, sharedMtime = 0, sharedWarnAt = 0;
function syncShared() {
  const root = downloadDir();
  if (!root || !fs.existsSync(root)) return false;
  const sig = () => JSON.stringify([state.data.printed, state.data.labelsPrinted, state.data.packed, state.data.arranged, (state.data.downloaded || []).length, state.data.tekrar,
    Object.entries(state.data.trendyol || {}).map(([k, r]) => [k, r && r.at]), Object.keys(state.data.tyHidden || {})]);
  try {
    const before = sig();
    const L = { downloaded: state.data.downloaded || [], printed: state.data.printed || {}, printedOff: state.data.printedOff || {},
      labels: state.data.labelsPrinted || {}, labelsOff: state.data.labelsOff || {}, packed: state.data.packed || {}, packedOff: state.data.packedOff || {},
      arranged: state.data.arranged || {}, arrangedAt: state.data.arrangedAt || 0, tekrar: state.data.tekrar || {}, trendyol: state.data.trendyol || {},
      tyHidden: state.data.tyHidden || {}, tyHiddenOff: state.data.tyHiddenOff || {} };
    const tyBefore = state.data.trendyol || {};
    const { S, L: out } = Shared.merge(Shared.read(root), L, { root, station: stationName(), roles: config.data.roles || {}, version: app.getVersion() });
    Shared.write(root, S);
    sharedMtime = Shared.mtime(root); sharedCache = S;
    Object.assign(state.data, { downloaded: out.downloaded.slice(-8000), printed: out.printed, printedOff: out.printedOff, printedBy: out.printedBy,
      labelsPrinted: out.labels, labelsOff: out.labelsOff, labelsBy: out.labelsBy, packed: out.packed, packedOff: out.packedOff, packedBy: out.packedBy,
      arranged: out.arranged, arrangedAt: out.arrangedAt, tekrar: out.tekrar || {}, trendyol: out.trendyol || {}, tyHidden: out.tyHidden || {}, tyHiddenOff: out.tyHiddenOff || {} });
    state.save();
    tyMark(tyBefore, state.data.trendyol);
    return before !== sig();
  } catch (e) {
    if (Date.now() - sharedWarnAt > 30 * 60000) { sharedWarnAt = Date.now(); log('warn', 'Ortak durum dosyası güncellenemedi: ' + e.message); }
    return false;
  }
}
// Diger bilgisayarlarin degisikliklerini yakala (ortak dosya degistiyse)
setInterval(() => {
  const root = downloadDir();
  if (!root || !fs.existsSync(root)) return;
  const m = Shared.mtime(root);
  if (m && m !== sharedMtime && syncShared()) { kargoCache = null; send('refresh'); send('kargo-updated'); }
}, 20000);

// Tesekkur karti kaldirildi (1.18): yerine siparise ozel not karti var (asagida "Not karti"). Eski sayfalardaki kartlar gorunmeye devam eder.
function cardCfg() { return null; }
function packCfg() {
  const p = config.data.print;
  return { width: +p.rollWidthMm, maxLength: +p.maxLengthMm, margin: +p.marginMm, gap: Math.max(1, +p.gapMm || 0), card: cardCfg() };
}
// ---------- Yazicilar ----------
// Kucuk yazici (a): print.* olculeri, ebat listesi bos = diger tum ebatlar. Buyuk yazici (b): kendi olculeri ve ebatlari.
const normSize = (s) => { const m = String(s || '').match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)/i); if (!m) return ''; const a = parseFloat(m[1].replace(',', '.')), b = parseFloat(m[2].replace(',', '.')); return `${Math.min(a, b)}x${Math.max(a, b)}`; };
function printerList() {
  const P = config.data.printers || {}, pr = config.data.print;
  const out = [{ id: 'a', name: (P.a && P.a.name) || 'Canon 2600S', width: +pr.rollWidthMm, maxLength: +pr.maxLengthMm, sizes: [] }];
  if (P.b && P.b.enabled !== false && +P.b.rollWidthMm > 0) out.push({ id: 'b', name: P.b.name || 'Canon 4600S', width: +P.b.rollWidthMm, maxLength: +P.b.maxLengthMm || 1050, sizes: String(P.b.sizes || '').split(/[,;]+/).map(normSize).filter(Boolean) });
  return out;
}
// Baski sirasindaki secim: iki yaziciya dagit ya da tek yazicida kal
function printerMode() { const m = (config.data.printers || {}).mode; return printerList().length > 1 && (m === 'a' || m === 'b') ? m : 'both'; }
function activePrinters() { const m = printerMode(), l = printerList(); return m === 'both' ? l : l.filter((p) => p.id === m); }
function printerFor(size) { const n = normSize(size), list = activePrinters(); return list.find((p) => p.sizes.includes(n)) || list[0]; }
const printerTag = (p) => ((p && p.name) || '').replace(/^canon\s*/i, '').replace(/[^\w.]+/g, '') || (p && p.id) || 'A';

// Doluluk: yazici son tasarimdan sonra keser, sayfanin kullanilan boyuna gore hesaplanir
function sheetFill(s) {
  const items = s.items || [];
  if (!items.length) return 0;
  const used = Math.min(s.lengthMm || Infinity, Math.max(...items.map((i) => i.yMm + i.hMm)) + (Number(config.data.print.marginMm) || 0));
  const a = (s.widthMm || 0) * used;
  return a ? Math.min(100, Math.round(100 * items.reduce((x, i) => x + i.wMm * i.hMm, 0) / a)) : 0;
}

const toSheet = (p, s) => ({
  printer: p.id, printerName: p.name, widthMm: s.width, lengthMm: s.length, cards: s.cards || 0,
  items: s.items.map((x) => ({ name: x.item.name, file: x.item.file, fileName: x.item.fileName || '', order: x.item.order || '',
    urun: x.item.urun || 0, copy: x.item.copy || 1, size: x.item.size || '', color: x.item.color || '',
    card: !!x.item.isCard, note: !!x.item.note, tekrar: !x.item.isCard && !x.item.note && !!tekrarAt(x.item.order), xMm: x.x, yMm: x.y, wMm: x.w, hMm: x.h, rotated: x.rotated,
    sizeLabel: x.item.isCard ? 'Kart' : `${x.item.w / 10}x${x.item.h / 10}` })),
});
// Her tasarim hemen bir sayfaya yerlesir (beklemez); ebadina gore dogru yaziciya ayrilir
// Shopify'da "gonderildi" = basildi, paketlendi, gonderildi: siparisin isi bitmistir, tekrar dizilmez
const isShipped = (no) => !!((state.data.pay || {})[Number(no)] || {}).shipped;
// ---------- Kargo fisi yazdirilmis siparisler (hazir.js) ----------
// Fisi yazdirilmis ama tasarimi hala dizilecekler arasinda duran siparis buyuk olasilikla daha once basilmistir
// (mesaide Photoshop'tan, ya da dosyalar yeniden indirilmeden once). Kendiliginden cikarilmaz: personele sorulur.
const labelInfo = (no) => Hazir.info(state.data, no);
// Paketlenmis siparis: isi bitmis (gonderilmis gibi). Tasarimi dizilmez, yeniden indirilmez
const packedDone = (no) => Hazir.packed(state.data, no);
// Tekrar baski (kirik / kayip): isi bitmis siparisin tasarimi bilerek yeniden istenmis; yeniden paketlenene kadar acik sayilir
const tekrarAt = (no) => Hazir.tekrar(state.data, no);
// Kargo listesindeki fis kanitlarini durum dosyasina isler
function syncLabeled(out, codOk = true, gelOk = true) {
  const next = Hazir.collect(state.data.labeled, out, codOk, gelOk);
  if (JSON.stringify(next) === JSON.stringify(state.data.labeled || {})) return false;
  state.data.labeled = next; state.save();
  return true;
}
// "Bu basilmadi, dizilsin": fisi yazdirilmis olsa da bir daha sorulmaz
function keepLaid(nos) {
  const f = { ...(state.data.forceLay || {}) }, now = Date.now();
  for (const n of nos) if (Number(n)) f[Number(n)] = now;
  for (const k of Object.keys(f)) if (now - f[k] > 60 * 864e5) delete f[k];
  state.data.forceLay = f; state.save();
}
// ---------- Adres hatalari: kargo listesinden durum dosyasina (adres.js) ----------
// Siparislerin tasarimi nerede: dizilmeyi bekliyor (pending) / hazir ama basilmamis sayfada (todo) / basilmis sayfada (done)
function designWhere(nos) {
  const want = new Set((nos || []).map(Number)), out = new Map();
  const get = (no) => { if (!out.has(no)) out.set(no, { pending: false, todo: [], done: [] }); return out.get(no); };
  const root = downloadDir();
  if (!want.size || !root || !fs.existsSync(root)) return out;
  try {
    for (const it of F.pendingItems(root, [], state.data.arranged || {}).items) if (!it.note && want.has(it.order)) get(it.order).pending = true;
    const printed = state.data.printed || {};
    for (const s of F.listSheets(root)) for (const i of (s.meta && s.meta.items) || []) {
      // eski sayfa kayitlarinda siparis numarasi yoktur: dosya adindan okunur
      const no = Number(i.order) || (parseName(String(i.fileName || '')) || {}).order || 0;
      if (i.card || i.note || !want.has(no)) continue;
      const w = get(no), list = printed[s.path] ? w.done : w.todo;
      if (!list.includes(s.name)) list.push(s.name);
    }
  } catch { /* klasor okunamadi: yer bilgisi olmadan devam */ }
  return out;
}
// Son basarili okuma (kaynak basina): adres hatalari bu listelerden gelir
const addrAt = { cod: 0, gel: 0 };
// Adres denetimi yapilamayan kaynaklar: ayarli ama "since" anindan beri okunamamis (liste bos donse de okunmus sayilir)
function addrStale(since) {
  const k = config.data.kargo || {}, out = [];
  if (!addrOn()) return out;
  if (k.codUrl && k.codKey && addrAt.cod < since) out.push('Kapıda ödeme listesi');
  if (k.geliverToken && addrAt.gel < since) out.push('Geliver listesi');
  return out;
}
// Otomatik baski icin: siparisin adresi henuz hic denetlenmediyse (kaynagi siparis geldikten sonra okunamadi) basilmaz.
// Kaynak ayarli degilse adres denetimi yoktur, siparis bu yuzden bekletilmez.
function addrUnchecked(o) {
  if (!addrOn() || !o) return null;
  const k = config.data.kargo || {};
  const cod = (o.gateways || []).concat(o.shipping || '').some((x) => isCodText(x));
  if (cod ? !(k.codUrl && k.codKey) : !k.geliverToken) return null;
  return Adres.checkedSince(o.createdAt, addrAt[cod ? 'cod' : 'gel']) ? null : 'Adresi henüz denetlenmedi';
}
let addrAtSaved = 0;
function syncAddrErr(out, codOk, gelOk) {
  if (codOk) addrAt.cod = Date.now();
  if (gelOk) addrAt.gel = Date.now();
  const before = JSON.stringify(state.data.addrErr || {});
  const { next, added, cleared } = Adres.collect(state.data.addrErr, out, codOk, gelOk);
  const first = !state.data.addrInit;
  // Son basarili okuma zamanlari program yeniden acilinca da bilinsin (en fazla 10 dakikada bir yazilir)
  state.data.addrAt = { ...addrAt };
  if (!first && JSON.stringify(next) === before) { if (Date.now() - addrAtSaved > 10 * 60000) { addrAtSaved = Date.now(); state.save(); } return false; }
  state.data.addrErr = next; if (first) state.data.addrInit = Date.now(); addrAtSaved = Date.now(); state.save();
  // Ilk okumada (surum guncellemesinden hemen sonra) eski hatalar tek tek bildirilmez; ayar kapaliyken de sessiz kalinir
  if (first || !addrOn() || (!added.length && !cleared.length)) return added.length + cleared.length > 0;
  const where = designWhere([...added, ...cleared].map((x) => x.no));
  for (const a of added) {
    const w = where.get(a.no), b = Adres.brief(a.e), why = b ? ` (${b})` : '';
    if (!w || tyAny(a.no) || isShipped(a.no) || packedDone(a.no)) continue;
    if (w.todo.length) {
      const msg = `${w.todo.join(', ')} basılmaz. Adresi düzeltin ya da “Baskı al” ekranında “Adresi hatalıyı çıkar, yeniden diz”e basın.`;
      log('warn', `#${a.no} adresi hatalı${why}: ${msg}`); notify(`#${a.no} adresi hatalı`, msg);
    } else if (w.pending) log('warn', `#${a.no} adresi hatalı${why}: tasarımı adres düzelene kadar dizilmez.`);
    else if (w.done.length && !labelInfo(a.no)) {
      const msg = 'Baskıyı ayırın; adres düzelmeden paketlemeyin.';
      log('warn', `#${a.no} basıldı ama adresi hatalı${why}. ${msg}`); notify(`#${a.no} basıldı ama adresi hatalı`, msg);
    }
  }
  for (const c of cleared) {
    const w = where.get(c.no);
    if (!w || holdOf(c.no)) continue;
    if (w.todo.length) log('ok', `#${c.no} adresi düzeldi: ${w.todo.join(', ')} basılabilir.`);
    else if (w.pending) log('ok', `#${c.no} adresi düzeldi, dizilecek tasarımlara alındı.`);
  }
  return true;
}
// Adresi denetlenmesi gereken, dizilmeyi bekleyen en yeni tasarimin inis ani (yoksa 0). Kargo listesi bundan SONRA okunmus
// olmalidir ki yeni gelen siparisin adresi denetlenmis olsun. (Dosya zamani indirmenin basladigi andir.)
const ADDR_MAX_AGE = 10 * 60000;   // adres hatalari en fazla bu kadar eski bir okumaya dayanabilir
function addrNewest() {
  const root = downloadDir();
  if (!addrOn() || !root || !fs.existsSync(root)) return 0;
  let t = 0;
  try {
    for (const it of F.pendingItems(root, [], state.data.arranged || {}).items) {
      if (it.note || !it.order || tyAny(it.order) || isShipped(it.order) || packedDone(it.order)) continue;
      if (it.mtime > t) t = it.mtime;
    }
  } catch { /* klasor okunamadi */ }
  return Math.min(t, Date.now());
}
// Fis bilgisi eskiyse tazeler; baski isini uzun sure bekletmez (program yeni acildiysa ve liste hic okunmadiysa biraz daha bekler)
// maxAge: bundan eski liste yeniden okunur · wait: okuma en fazla bu kadar beklenir (ms) · since: liste bu andan sonra okunmus olmali
let kargoBusy = null;   // suren okuma: ust uste istenirse ayni okuma beklenir
function kargoSoon(maxAge = 5 * 60000, wait = 0, since = 0) {
  const at = kargoCache ? kargoCache.at : 0;
  if (at && Date.now() - at < maxAge && at >= since) return Promise.resolve();
  return Promise.race([kargoReload(), new Promise((r) => setTimeout(r, wait || (lastKargo ? 5000 : 12000)))]);
}
// Kargo listesini simdi yeniden okur; suren bir okuma varsa o beklenir (hata vermez: okunamayan kaynak listede belirtilir)
function kargoReload() {
  if (!kargoBusy) kargoBusy = loadKargo(true).catch(() => {}).finally(() => { kargoBusy = null; });
  return kargoBusy;
}
function plan() {
  const all = F.pendingItems(downloadDir(), config.data.print.portraitLocked, state.data.arranged || {});
  const { bad, newestFolder } = all;
  const held = [], items = [];
  const shipped = new Set();
  const packedSet = new Set();
  // Adres yuzunden bekleyen siparis kargo listesinde artik gorunmuyorsa (liste okundugu halde: gun sayisinin disinda
  // kalmis) kendiliginden acilmaz; ekranda nedeni yazilir ("kargo listesinde yok")
  const kc = kargoCache || lastKargo;
  const errNos = kc ? new Set((kc.data.errors || []).map((e) => Number(e.no))) : null;
  const addrOff = (no) => { const a = addrErrOf(no); return !!(a && errNos && !errNos.has(Number(no)) && !(a.s === 'cod' ? kc.data.codError : kc.data.geliverError)); };
  for (const it of all.items) { if (isShipped(it.order) && !tekrarAt(it.order) && !sorunluOf(it.order)) { shipped.add(it.order); continue; }
    // Paketlenmis siparis basilmis demektir, dizilmez (not karti sonradan eklenebilir, o dizilir)
    if (!it.note && packedDone(it.order) && !sorunluOf(it.order)) { packedSet.add(it.order); continue; }
    const h = holdOf(it.order); if (h) held.push({ name: it.name, fileName: it.fileName, order: it.order, reason: h, sorunlu: !!sorunluOf(it.order), ty: !sorunluOf(it.order) && !!tyHold(it.order), adres: Adres.isReason(h), off: Adres.isReason(h) && addrOff(it.order) }); else items.push(it); }
  // Kargo fisi yazdirilmis siparisler: sure = dosya fisten SONRA inmis (yeniden indirilmis), neredeyse kesin basilmis
  const lab = new Map();
  for (const it of items) {
    if (it.note) continue;   // not karti sonradan eklenir: fisi yazdirilmis sipariste de basilmasi gerekir
    const j = Hazir.judge(labelInfo(it.order), it.mtime); if (!j) continue;
    const x = lab.get(it.order) || { order: it.order, at: j.at, sure: true };
    if (!j.sure) x.sure = false;
    lab.set(it.order, x);
  }
  const printers = activePrinters();
  const base = packCfg();
  const memoKey = JSON.stringify([items.map((i) => i.id + ':' + i.w + 'x' + i.h + (i.lockPortrait ? 'L' : '')), base, printers]);
  let groups;
  if (plan.memo && plan.memo.key === memoKey) groups = plan.memo.groups;
  else {
    // Not karti, siparisin posteriyle ayni yazicida basilir (ayni kisi kessin, ayni pakete girsin)
    const prOf = new Map();
    for (const it of items) if (!it.note && !prOf.has(it.order)) prOf.set(it.order, printerFor(it.size).id);
    const printerOf = (it) => (it.note && prOf.has(it.order) ? prOf.get(it.order) : printerFor(it.size).id);
    groups = printers.map((p) => {
      const its = items.filter((it) => printerOf(it) === p.id);
      return { p, res: its.length ? packAll(its, { ...base, width: p.width, maxLength: p.maxLength }, { force: true }) : { sheets: [], skipped: [], waiting: [] } };
    });
    plan.memo = { key: memoKey, groups };
  }
  const sheets = [], skipped = [];
  for (const { p, res } of groups) {
    skipped.push(...res.skipped.map((i) => `${i.name} — ${p.name} rulosuna sığmıyor${printerMode() !== 'both' ? ', diğer yazıcı seçilene kadar bekler' : ''}`));
    for (const s of res.sheets) sheets.push(toSheet(p, s));
  }
  for (const s of sheets) s.fill = sheetFill(s);
  return {
    sheets, skipped, waiting: [], waitingFiles: [], bad, newestFolder,
    printers: printers.map((p) => ({ id: p.id, name: p.name, width: p.width, maxLength: p.maxLength, sizes: p.sizes })),
    mode: printerMode(), allPrinters: printerList().map((p) => ({ id: p.id, name: p.name })),
    labeled: [...lab.values()].sort((a, b) => a.order - b.order), packed: [...packedSet].sort((a, b) => a - b),
    tekrar: [...new Set(items.filter((i) => !i.note && tekrarAt(i.order)).map((i) => i.order))].sort((a, b) => a - b),
    shipped: [...shipped].sort((a, b) => b - a), held, count: items.length, placed: sheets.reduce((a, s) => a + s.items.filter((i) => !i.card).length, 0), force: true,
  };
}

// Hazir sayfalari bozup tasarimlarini yeniden siraya koyar (iptal cikarma / yazici degisikligi)
async function relaySheets(list) {
  if (status.job || purging) throw new Error('Başka bir işlem sürüyor.');
  const root = downloadDir();
  const lk = Shared.lock(root, 'sayfa-hazirlama', stationName());
  if (!lk.ok) throw new Error(`Şu an “${lk.by}” bilgisayarı sayfa hazırlıyor. Bitince tekrar deneyin.`);
  try {
    purging = true;
    syncShared();
    const arranged = { ...(state.data.arranged || {}) };
    const where = F.fileIndex(root);   // dosyalarin yeri bir kez okunur: cok sayfa bozulurken klasorler her sayfa icin taranmaz
    let ok = 0; const failed = [], why = [];
    for (const s of list) {
      if ((state.data.printed || {})[s.path]) continue;
      try {
        const r = await F.undoSheet(root, s, arranged, isCancelled, trash, where);
        if (r.ok) { ok++; log('ok', `${s.name} bozuldu, ${r.restored} dosya yeniden dizilecek.`); }
        else { const w = r.missing.length ? `kaynak dosya bulunamadı (${r.missing.join(', ')})` : 'sayfa bilgisi yok'; failed.push(s.name); why.push(`${s.name}: ${w}`); log('warn', `${s.name} yeniden dizilemedi: ${w}.`); }
      } catch (e) { failed.push(s.name); why.push(`${s.name}: ${e.message}`); log('error', `${s.name} yeniden dizilemedi: ${e.message}`); }
    }
    state.data.arranged = arranged; state.data.arrangedAt = Date.now(); state.save(); syncShared();
    return { ok: true, count: ok, failed, why };
  } finally { purging = false; Shared.unlock(root, 'sayfa-hazirlama', stationName()); send('refresh'); }
}
const RELAY_NOTE = "Bu sayfalar Photoshop'ta açıksa kapatın, eskisini basmayın. Elle bastığınız sayfa varsa önce “Basıldı işaretle” yapın; yoksa tasarımları ikinci kez basılır.";
ipcMain.handle('sheet-relay', async (_e, p) => {
  try {
    const s = F.listSheets(downloadDir()).find((x) => x.path === p);
    if (!s) return { error: 'Sayfa bulunamadı.' };
    const c = await ask({ type: 'question', title: 'Sayfayı yeniden diz', noLink: true, defaultId: 1, cancelId: 0, buttons: ['Vazgeç', 'Yeniden diz'],
      message: `${s.name} bozulup tasarımları yeniden dizilsin mi? İptal edilen siparişler geri konmaz.`, detail: RELAY_NOTE });
    if (c.response !== 1) return { canceled: true };
    return await relaySheets([s]);
  } catch (e) { return { error: e.message }; }
});
// "Baski al" > Hepsini yeniden diz: hazirlanmis ama basilmamis butun sayfalar bozulur, tasarimlari (dizilmeyi bekleyenlerle
// birlikte) yeniden dizilmek uzere "Tasarimlari diz"e doner. Basilan sayfalara, "basildi" isaretlerine ve indirilen
// dosyalara dokunulmaz. Tasarim dosyasi klasorde bulunmayan sayfa bozulmaz (bozulursa o tasarim kaybolurdu): yerinde
// kalir, onayda soylenir. Tek sayfa icin sayfa kartindaki "Yeniden diz" ayni isi yapar (sheet-relay).
const bySheet = (a) => [...a].sort((x, y) => x.localeCompare(y, 'tr', { numeric: true }));   // Sayfa-09, Sayfa-10, Sayfa-12 …
const shortList = (a, max = 6) => bySheet(a).slice(0, max).join('\n') + (a.length > max ? `\n… ve ${a.length - max} sayfa daha` : '');
ipcMain.handle('sheets-reset', async () => {
  try {
    if (status.job || purging) return { error: 'Şu an bir işlem sürüyor, bitince tekrar deneyin.' };
    const root = downloadDir();
    if (!root || !fs.existsSync(root)) return { error: 'İndirme klasörü bulunamadı.' };
    syncShared();   // baska bilgisayarda "basildi" isaretlenen sayfa basilmamis sayilmasin
    const list = F.listSheets(root).filter((s) => !(state.data.printed || {})[s.path]);
    if (!list.length) return { error: 'Yeniden dizilecek sayfa yok: basılmamış sayfa bulunmuyor.' };
    const where = F.fileIndex(root), can = [], cant = [];
    for (const s of list) {
      const miss = F.undoNeeds(s, isCancelled, where).missing;
      if (s.meta && !miss.length) can.push(s); else cant.push(`${s.name}: ${miss.length ? 'tasarım dosyası klasörde yok (' + miss.join(', ') + ')' : 'içindeki tasarımlar bilinmiyor (bilgi dosyası yok)'}`);
    }
    const kept = cant.length ? `${cant.length} sayfa yerinde kalır, bozulamıyor:\n${shortList(cant)}` : '';
    if (!can.length) {
      await ask({ type: 'warning', title: 'Hepsini yeniden diz', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Tamam'],
        message: `Basılmamış ${list.length} sayfa bozulamıyor.`,
        detail: shortList(cant) + '\nBozulursa tasarımı kaybolur, bu yüzden yerinde bırakıldı. Sayfayı basabilir, basıldıysa “Basıldı işaretle” yapabilirsiniz.' });
      return { canceled: true };
    }
    // "baski" sayfa kartlarindaki gibi sayilir: tesekkur karti baski degildir, not karti ayri soylenir; iptal edilen siparis geri konmaz
    const items = can.flatMap((s) => s.meta.items || []).filter((i) => !i.card && i.fileName);
    const back = items.filter((i) => !isCancelled(Number(i.order))), n = back.filter((i) => !i.note).length, notes = back.length - n;
    const gone = new Set(items.filter((i) => isCancelled(Number(i.order))).map((i) => Number(i.order))).size;
    const what = [n ? `${n} baskı` : '', notes ? `${notes} not kartı` : ''].filter(Boolean).join(' ve ');
    const c = await ask({ type: 'warning', title: 'Hepsini yeniden diz', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Hepsini yeniden diz'],
      message: `Basılmamış ${can.length} sayfa bozulacak` + (what ? `; içindeki ${what} yeniden dizilmek üzere “Tasarımları diz”e dönecek.` : '; geri dönecek baskı yok.'),
      detail: [kept, gone ? `İptal edilen ${gone} siparişin baskısı geri konmaz.` : '', 'Basılanlar listesi, “basıldı” işaretleri ve indirilen dosyalar değişmez.', RELAY_NOTE].filter(Boolean).join('\n') });
    if (c.response !== 1) return { canceled: true };
    send('sheets-resetting', can.length);   // ekranda dugme "Bozuluyor…" olur (cok sayfada birkac saniye surebilir)
    const r = await relaySheets(can);
    if (r.count) log('ok', `Basılmamış sayfaların hepsi yeniden dizilecek: ${r.count} sayfa bozuldu; tasarımları “Tasarımları diz” ekranında.`);
    if (cant.length) log('warn', `${cant.length} sayfa bozulamadı, yerinde kaldı: ${bySheet(cant).join('; ')}.`);
    if (r.failed.length) {
      await ask({ type: 'warning', title: 'Bozulamayan sayfa var', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Tamam'],
        message: `${r.failed.length} sayfa bozulamadı, “Baskı al”da duruyor.`,
        detail: shortList(r.why) + '\nBu sayfalar ve tasarımları olduğu gibi duruyor. Sorunu giderince yeniden deneyebilirsiniz.' });
    }
    return { ok: true, count: r.count, failed: r.failed, kept: cant.length };
  } catch (e) { return { error: e.message }; }
});
ipcMain.handle('printer-mode', async (_e, mode) => {
  try {
    if (!['both', 'a', 'b'].includes(mode)) return { error: 'Geçersiz seçim.' };
    if (status.job) return { error: 'Sayfalar hazırlanırken yazıcı seçimi değiştirilemez.' };
    config.set({ printers: { mode } });
    const p = activePrinters()[0];
    log('info', mode === 'both' ? 'Tasarımlar ebadına göre iki yazıcıya dağıtılıyor.' : `Tüm tasarımlar ${p.name} yazıcısına diziliyor.`);
    send('refresh');
    if (mode === 'both') return { ok: true };
    // Diger yazici icin hazirlanmis, basilmamis sayfalar: bu yaziciya sigan tasarimi varsa yeniden dizmeyi oner
    const m = 2 * (Number(config.data.print.marginMm) || 0), W = p.width - m, L = p.maxLength - m;
    const fits = (i) => !i.card && ((i.wMm <= W && i.hMm <= L) || (i.hMm <= W && i.wMm <= L));
    const list = F.listSheets(downloadDir()).filter((s) => s.meta && !(state.data.printed || {})[s.path] && (s.meta.printer || 'a') !== mode && (s.meta.items || []).some(fits));
    if (!list.length) return { ok: true };
    const c = await ask({ type: 'question', title: 'Hazırlanmış sayfalar da taşınsın mı?', noLink: true, defaultId: 1, cancelId: 0, buttons: ['Olduğu gibi kalsın', `${p.name} için yeniden diz`],
      message: `Diğer yazıcı için hazırlanmış ${list.length} basılmamış sayfa var. Bozulup ${p.name} için yeniden dizilsin mi?`, detail: list.map((s) => s.name).join(', ') + '\n\n' + RELAY_NOTE });
    return c.response === 1 ? await relaySheets(list) : { ok: true };
  } catch (e) { return { error: e.message }; }
});

async function buildSheets(force) {
  if (!status.job && !purging) {
    // Kargo fisi yazdirilmis siparis hala sirada: daha once basilmis olabilir, dizmeden once sor.
    // Once kesin olanlar (dosyasi fisten sonra inmis), sonra yalnizca fisi yazdirilmis olanlar sorulur.
    // Adres hatalari icin de: liste 5 dakikadan eskiyse ya da dizilmeyi bekleyen en yeni tasarim indikten once okunduysa
    // yeniden okunur (en fazla 15 sn beklenir)
    const newest = addrNewest(), since = () => Math.max(newest, Date.now() - ADDR_MAX_AGE), at0 = kargoCache ? kargoCache.at : 0;
    await kargoSoon(5 * 60000, 15000, newest);
    // Liste taze gorunse de bir kaynagi okunamamis olabilir (kesinti gecmis olabilir): simdi bir kez daha denenir
    if (addrStale(since()).length && (kargoCache ? kargoCache.at : 0) === at0) await kargoSoon(0, 15000);
    // Adres denetimi yapilamadiysa (kaynak, en yeni tasarim indikten sonra ya da son 10 dakikada hic okunamadi) adresi hatali
    // bir siparis de dizilebilir: personel karar verir
    const stale = addrStale(since());
    if (stale.length && plan(force).sheets.length) {
      const c = await ask({ type: 'warning', title: 'Adres kontrolü yapılamadı', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Yine de hazırla'],
        message: `${stale.join(' ve ')} okunamadı; yeni gelen siparişlerin adresi kontrol edilemedi.`,
        detail: 'Adresi hatalı bir sipariş de dizilebilir. İnternet bağlantısını kontrol edip tekrar deneyin; beklemek istemiyorsanız yine de hazırlayın.' });
      if (c.response !== 1) return { canceled: true };
      log('warn', `Adres kontrolü yapılamadan sayfa hazırlanıyor (${stale.join(', ')} okunamadı).`);
    }
    const lab = plan(force).labeled;
    let marked = 0;
    for (const sure of [true, false]) {
      const nos = lab.filter((x) => !!x.sure === sure).map((x) => x.order), one = nos.length === 1;
      if (!nos.length) continue;
      const c = await ask({ type: 'warning', title: one ? 'Bu sipariş daha önce basıldı mı?' : 'Bu siparişler daha önce basıldı mı?', noLink: true, defaultId: sure ? 2 : 0, cancelId: 0,
        buttons: ['Vazgeç', one ? 'Basılmadı, diz' : 'Basılmadı, hepsini diz', one ? 'Basıldı, dizme' : 'Basıldı, bunları dizme'],
        message: sure ? `${nos.length} siparişin kargo fişi, tasarım dosyası yeniden indirilmeden önce yazdırılmış. Büyük olasılıkla daha önce basılıp ${one ? 'paketlendi' : 'paketlendiler'}.`
          : `${nos.length} siparişin kargo fişi yazdırılmış, ama tasarımı hâlâ dizilecekler arasında.`,
        detail: nos.map((n) => '#' + n).join(', ') + `\n\n“Basıldı” derseniz ${one ? 'bu tasarım' : 'bu tasarımlar'} dizilmez; “Baskı al › Basılanlar”da “Elle” sayfası olarak görünür.\nEmin değilseniz kargo rafına bakın: paketi hazır olan sipariş basılmıştır.` });
      if (c.response === 0) { if (marked) send('refresh'); return { canceled: true }; }
      if (c.response === 2) { const r = handPrint(nos, 'kargo fişi yazdırılmış'); if (r.error) throw new Error(r.error); marked += nos.length; }
      else { keepLaid(nos); log('info', `Kargo fişi yazdırılmış olsa da dizilecek: ${nos.map((n) => '#' + n).join(', ')}`); }
    }
    if (lab.length && !plan(force).sheets.length) { send('refresh'); return { sheets: [], marked }; }
  }
  if (!status.job) await freshenSoon(plan(force).sheets.flatMap((s) => s.items.map((i) => i.order)));
  if (purging) throw new Error('Baskı dosyaları düzenleniyor, birkaç saniye sonra tekrar deneyin.');
  if (status.job) throw new Error('Başka bir işlem sürüyor.');
  const root = downloadDir();
  const lk = Shared.lock(root, 'sayfa-hazirlama', stationName());
  if (!lk.ok) throw new Error(`Şu an “${lk.by}” bilgisayarı sayfa hazırlıyor. Bitince tekrar deneyin (aynı tasarım iki kez dizilmesin diye).`);
  try { syncShared(); return await buildSheetsInner(force); } finally { Shared.unlock(root, 'sayfa-hazirlama', stationName()); }
}
// Baski alti kodu serit gorselleri. Ayar kapaliyken yalnizca Trendyol baskilarina serit hazirlanir (Kod.stripFor).
function prepareStrips(jobSheets) {
  const r = Kod.prepareStrips(jobSheets, {
    cfg: (config.data.print || {}).strip, dpi: config.data.print.dpi,
    kanal: (no) => (tyAny(no) ? 'TRENDYOL' : ''),
    pieces: () => F.orderPieces(downloadDir()),
    dir: () => fs.mkdtempSync(path.join(os.tmpdir(), 'tuhalf-kod-')),
    warn: (i, e) => log('warn', `${i.name}: baskı altı kodu hazırlanamadı (${e.message})`),
  });
  return { stripDir: r.dir, stripCount: r.count };
}
async function buildSheetsInner(force) {
  const pl = plan(force);
  if (!pl.sheets.length) return { sheets: [], waiting: pl.waiting.length };
  const outDir = path.join(pl.newestFolder, '_Sayfalar');
  fs.mkdirSync(outDir, { recursive: true });
  let no = F.nextSheetNo(outDir);
  const jobSheets = pl.sheets.map((s) => {
    const title = `Sayfa-${F.pad(no++)}-${printerTag({ name: s.printerName, id: s.printer })}`;
    return { ...s, title, out: path.join(outDir, title + '.psd') };
  });
  status.job = { kind: 'build', done: 0, total: jobSheets.reduce((a, s) => a + s.items.length, 0), label: 'Photoshop başlatılıyor…' };
  pushStatus();
  const { stripDir, stripCount } = prepareStrips(jobSheets);
  try {
    const job = {
      dpi: config.data.print.dpi, keepOpen: true,
      sheets: jobSheets.map((s) => ({ title: s.title, out: s.out, widthMm: s.widthMm, lengthMm: s.lengthMm,
        items: s.items.map((i) => ({ src: i.file, name: i.name, xMm: i.xMm, yMm: i.yMm,
          wMm: i.rotated ? i.hMm : i.wMm, hMm: i.rotated ? i.wMm : i.hMm, rotated: i.rotated, card: i.card, strip: i.strip || null })) })),
    };
    const res = await PS.runJob(config.data.photoshopPath, JSX('build.jsx'), job, (d, t, l) => {
      status.job = { ...status.job, done: d, total: t, label: l }; pushStatus();
    });
    if (!res.ok) throw new Error('Photoshop hatası: ' + res.error);
    const okTitles = new Set(res.sheets.filter((s) => s.ok).map((s) => s.title));
    // Cok adetli dosyalar: tum kopyalari dizilince _Dizildi klasorune tasinir
    const arranged = { ...(state.data.arranged || {}) };
    const files = new Map();
    for (const s of jobSheets) {
      const r = res.sheets.find((x) => x.title === s.title);
      fs.writeFileSync(s.out.replace(/\.psd$/i, '.json'), JSON.stringify({ title: s.title, printer: s.printer, printerName: s.printerName, fill: s.fill, widthMm: s.widthMm, lengthMm: s.lengthMm,
        created: Date.now(), items: s.items.map(({ file, strip: _st, ...rest }) => rest), errors: r ? r.errors : ['sonuc yok'] }, null, 2));
      if (okTitles.has(s.title)) for (const it of s.items) {
        if (it.card) continue;
        arranged[it.fileName] = (arranged[it.fileName] || 0) + 1;
        files.set(it.fileName, it.file);
      }
    }
    for (const [name, file] of files) {
      const info = parseName(name);
      if (!info || arranged[name] >= info.qty) { F.moveToArranged(file); delete arranged[name]; }
    }
    state.data.arranged = arranged; state.data.arrangedAt = Date.now(); state.save();
    syncShared();
    for (const s of res.sheets) if (!s.ok) log('error', `${s.title}: ${s.errors.join('; ')}`);
    for (const s of res.sheets) for (const w of s.warnings || []) log('warn', `${s.title}: ${w}`);
    log('ok', `${okTitles.size} sayfa PSD olarak hazır, Photoshop'ta açık. Kontrol edip Print'e basın.` + (stripCount ? ` ${stripCount} baskıya alt kod eklendi.` : ''));
    notify('Tuhalf Print', `${okTitles.size} baskı sayfası hazır`);
    return res;
  } finally { status.job = null; pushStatus(); send('refresh'); if (stripDir) fs.rm(stripDir, { recursive: true, force: true }, () => {}); }
}

function sheetMeta(p) { try { return JSON.parse(fs.readFileSync(p.replace(/\.psd$/i, '.json'), 'utf8')); } catch { return null; } }
// Sayfada "daha once basilmis olabilir" siparis var mi? Fisi sayfa hazirlandiktan SONRA yazdirilan siparis sayilmaz (olagan akis).
// all: butun siparisler oyle (sayfanin kendisi basilmis olabilir) | degilse yalnizca kesin olanlar (dosyasi fisten sonra inmis)
function sheetLabeled(meta, times) {
  const items = ((meta && meta.items) || []).filter((i) => !i.card && !i.note && i.order);
  const nos = [...new Set(items.map((i) => Number(i.order)))].filter((n) => !tekrarAt(n));   // tekrar baski bilerek yeniden basilir: sorulmaz
  if (!nos.length) return null;
  const made = Number(meta.created) || 0, hit = [], strong = [], pk = [];
  for (const n of nos) {
    if (packedDone(n)) { hit.push(n); strong.push(n); pk.push(n); continue; }   // paketlenmis: sayfa "basildi" isaretlenmemis olsa da basilmistir
    const li = labelInfo(n);
    if (!li || (li.known && made && li.at >= made)) continue;
    const ft = Math.max(0, ...items.filter((i) => Number(i.order) === n).map((i) => (times && times.get(i.fileName)) || 0));
    const j = Hazir.judge(li, ft); if (!j) continue;
    hit.push(n); if (j.sure) strong.push(n);
  }
  if (hit.length === nos.length) return { nos, all: true, sure: strong.length === nos.length, packed: pk };
  return strong.length ? { nos: strong, all: false, sure: true, packed: pk } : null;
}
// Uyari metni: siparisler neden "daha once basilmis" gorunuyor (p: paketlenmis olanlarin sayisi, n: hepsi)
const doneWhy = (p, n, sure) => (p === n ? 'paketlenmiş' : p ? 'paketlenmiş ya da kargo fişleri yazdırılmış' : `kargo fişi ${sure ? 'tasarım dosyası yeniden indirilmeden önce ' : ''}yazdırılmış`);
function fillOfMeta(m) { return m.fill != null ? m.fill : sheetFill({ widthMm: m.widthMm, lengthMm: m.lengthMm, items: m.items || [] }); }
// "bugün 14:32" / "dün 09:10" / "28.12.2026 16:05"
const whenText = (t) => { const d = new Date(t), n = new Date(), gun = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), fark = Math.round((gun(n) - gun(d)) / 864e5);
  const saat = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return fark === 0 ? `bugün ${saat}` : fark === 1 ? `dün ${saat}` : `${d.toLocaleDateString('tr-TR')} ${saat}`; };
// opts.ilk: ekran bu sayfalari "basilmamis" gosteriyordu ("Print", "Basilmamislari bas"). Kayitta basilmis cikan sayfa (ekran
// eski kalmis ya da sayfa baska bilgisayarda basilmis) sorulmadan yeniden basilmaz: ayni sayfa iki kez cikmasin. Tek sayfada
// sorulur; toplu baskida basilmis olanlar atlanir. "Tekrar bas" (basilmis sayfanin karti) bilerek yeniden basar, sorulmaz.
async function printSheets(paths, opts) {
  if (status.job) throw new Error('Başka bir işlem sürüyor.');
  let already = 0;
  if (opts && opts.ilk) {
    syncShared();
    const pr = state.data.printed || {}, done = paths.filter((p) => pr[p]), ad = (p) => path.basename(p, '.psd');
    if (done.length && paths.length === 1) {
      const c = await ask({ type: 'warning', title: 'Bu sayfa daha önce basılmış', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Yeniden bas'],
        message: `${ad(done[0])} basıldı olarak kayıtlı (${whenText(pr[done[0]])}).`,
        detail: 'Liste yenilenmeden önce basılmış ya da başka bilgisayarda basılmış olabilir. Yeniden basarsanız aynı sayfa ikinci kez çıkar.' });
      send('refresh');
      if (c.response !== 1) return { canceled: true, files: [] };
      if (status.job) throw new Error('Başka bir işlem sürüyor.');
    } else if (done.length) {
      paths = paths.filter((p) => !pr[p]); already = done.length;
      log('info', `Zaten basılmış, yeniden basılmadı: ${bySheet(done.map(ad)).join(', ')}`);
      send('refresh');
      if (!paths.length) return { files: [], already };
    }
  }
  await Promise.all([freshenSoon(paths.flatMap((p) => ((sheetMeta(p) || {}).items || []).map((i) => i.order))), kargoSoon()]);
  if (status.job) throw new Error('Başka bir işlem sürüyor.');
  // Tasarimi sonradan duzeltilen siparis varsa sayfadaki resim eskidir: basilmaz
  const times = F.fileTimes(downloadDir());
  const eski = paths.map((p) => ({ p, nos: (state.data.printed || {})[p] ? [] : F.staleOrders(sheetMeta(p), times) })).filter((x) => x.nos.length);
  if (eski.length) {
    paths = paths.filter((p) => !eski.some((x) => x.p === p));
    const c = await ask({ type: 'warning', title: 'Tasarımı güncellenen sipariş var', noLink: true, defaultId: 0, cancelId: 0, buttons: paths.length ? ['Vazgeç', `Diğer ${paths.length} sayfayı bas`] : ['Tamam'],
      message: eski.map((x) => `${path.basename(x.p, '.psd')}: ${x.nos.map((n) => '#' + n).join(', ')}`).join('\n') + '\nBu sayfada tasarımın eski hali var, basılmayacak.', detail: 'Sayfa kartındaki “Yeni tasarımla yeniden diz”e basın, sonra sayfaları tekrar hazırlayın.' });
    if (!paths.length || c.response !== 1) return { canceled: true, files: [] };
  }
  // Sayfa hazirlandiktan sonra iptal edilen / odemesi geri cekilen / adresi hatali cikan siparis varsa o sayfa basilmaz
  const tutulan = [];
  paths = paths.filter((p) => {
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(p.replace(/\.psd$/i, '.json'), 'utf8')); } catch { return true; }
    const held = (meta.items || []).filter((i) => !i.card && holdOf(Number(i.order)));
    const bad = [...new Set(held.map((i) => `#${i.order} (${holdOf(Number(i.order))})`))];
    if (bad.length) {
      log('warn', `${path.basename(p)} basılmadı: ${bad.join(', ')}. Sayfayı Photoshop'ta düzeltip elle basabilirsiniz.`);
      tutulan.push({ p, bad, printed: !!(state.data.printed || {})[p], adres: held.some((i) => Adres.isReason(holdOf(Number(i.order)))), diger: held.some((i) => !Adres.isReason(holdOf(Number(i.order)))) });
    }
    return !bad.length;
  });
  if (tutulan.length) {
    // Neden basilmadigi sessizce gecilmez: personel sayfayi bastigini sanmasin
    const adres = tutulan.some((x) => x.adres), diger = tutulan.some((x) => x.diger);
    const c = await ask({ type: 'warning', title: adres && !diger ? 'Adresi hatalı sipariş var' : 'Bekletilen sipariş var', noLink: true, defaultId: 0, cancelId: 0,
      buttons: paths.length ? ['Vazgeç', `Diğer ${paths.length} sayfayı bas`] : ['Tamam'],
      message: tutulan.map((x) => `${path.basename(x.p, '.psd')}: ${x.bad.join(', ')}`).join('\n') + (tutulan.length === 1 ? '\nBu sayfa basılmadı.' : '\nBu sayfalar basılmadı.'),
      // Basilmamis sayfada "cikar, yeniden diz" dugmesi vardir; daha once basilmis sayfa bozulamaz (tek siparis numarayla yeniden indirilir)
      detail: [adres ? 'Adres düzelince sayfa basılabilir. ' + (tutulan.some((x) => x.adres && !x.printed)
        ? 'Beklemeden basmak için sayfa kartındaki “Adresi hatalıyı çıkar, yeniden diz”e basın; kalan tasarımlar yeniden dizilir.'
        : 'Bu sayfa daha önce basılmıştı; tek bir siparişi yeniden basmak için “Tasarımları diz” ekranındaki “Numarayla indir”i kullanın.') : '',
        diger ? 'Bekletilen sipariş çözülünce sayfa basılabilir; sayfayı Photoshop’ta düzeltip elle de basabilirsiniz.' : ''].filter(Boolean).join('\n') });
    if (!paths.length || c.response !== 1) return { canceled: true, files: [] };
  }
  paths = paths.filter((p) => fs.existsSync(p));   // dogrudan basilan sayfanin PSD'si yoktur
  if (!paths.length) return { files: [] };
  // Butun siparislerinin kargo fisi yazdirilmis ama "basildi" isaretlenmemis sayfa: daha once basilmis olabilir
  const labs = paths.map((p) => ({ p, m: (state.data.printed || {})[p] ? null : sheetLabeled(sheetMeta(p), times) })).filter((x) => x.m);
  const maybe = labs.filter((x) => x.m.all), part = labs.filter((x) => !x.m.all);
  let marked = 0;
  if (part.length) {
    const c = await ask({ type: 'warning', title: 'Sayfada daha önce basılmış sipariş olabilir', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Yine de bas'],
      message: part.map((x) => `${path.basename(x.p, '.psd')}: ${x.m.nos.map((n) => '#' + n).join(', ')}`).join('\n')
        + (() => { const all = part.flatMap((x) => x.m.nos), p = all.filter((n) => part.some((x) => x.m.packed.includes(n))).length; const one = all.length === 1; return p ? `\n${one ? 'Bu sipariş' : 'Bu siparişler'} ${doneWhy(p, all.length, true)}.` : `\n${one ? 'Bu siparişin' : 'Bu siparişlerin'} kargo fişi, tasarım dosyası yeniden indirilmeden önce yazdırılmış.`; })(),
      detail: 'Daha önce basıldılarsa vazgeçip sayfa kartındaki “Basılmışı çıkar, yeniden diz”e basın; kalan tasarımlar yeniden dizilir.' });
    if (c.response !== 1) return { canceled: true, files: [] };
    keepLaid(part.flatMap((x) => x.m.nos));
  }
  if (maybe.length) {
    const sure = maybe.every((x) => x.m.sure), nos = [...new Set(maybe.flatMap((x) => x.m.nos))];
    const pkN = nos.filter((n) => maybe.some((x) => x.m.packed.includes(n))).length;
    const c = await ask({ type: 'warning', title: maybe.length === 1 ? 'Bu sayfa daha önce basılmış olabilir' : 'Bu sayfalar daha önce basılmış olabilir', noLink: true, defaultId: sure ? 2 : 0, cancelId: 0,
      buttons: ['Vazgeç', 'Yine de bas', 'Basıldı işaretle'],
      message: `${maybe.map((x) => path.basename(x.p, '.psd')).join(', ')}: ${pkN ? `sayfadaki bütün siparişler ${doneWhy(pkN, nos.length, sure)}.` : `sayfadaki bütün siparişlerin ${doneWhy(0, nos.length, sure)}.`}`,
      detail: nos.map((n) => '#' + n).join(', ') + '\n\nTasarımlar program dışında basılmış ya da dosyalar yeniden indirilmiş olabilir. Emin değilseniz kargo rafına bakın: paketi hazır olan sipariş basılmıştır.' });
    if (c.response === 0) return { canceled: true, files: [] };
    if (c.response === 2) {
      syncShared();
      const printed = { ...(state.data.printed || {}) }, off = { ...(state.data.printedOff || {}) };
      for (const { p } of maybe) { printed[p] = Date.now(); delete off[p]; log('ok', `${path.basename(p)} basıldı olarak işaretlendi (siparişleri ${pkN ? 'paketlenmiş ya da ' : ''}kargo fişi yazdırılmış).`); }
      state.data.printed = printed; state.data.printedOff = off; state.save(); syncShared(); send('refresh');
      paths = paths.filter((p) => !maybe.some((x) => x.p === p)); marked = maybe.length;
      if (!paths.length) return { files: [], marked, already };
    } else keepLaid(nos);
  }
  // Az dolu sayfa uyarisi + hangi yaziciya basilacagi
  const metas = new Map(paths.map((p) => [p, sheetMeta(p)]));
  const minFill = Number(config.data.print.minFill) || 0;
  const low = paths.filter((p) => { const m = metas.get(p); return m && minFill && fillOfMeta(m) < minFill; });
  if (low.length) {
    const c = await ask({ type: 'warning', title: 'Sayfa tam dolu değil', noLink: true, defaultId: 0, cancelId: 0, buttons: ['İptal', 'Yine de bas'],
      message: low.length === 1 ? `${path.basename(low[0], '.psd')} %${fillOfMeta(metas.get(low[0]))} dolu. Yine de basılsın mı?` : `${low.length} sayfa %${minFill}'den az dolu. Yine de basılsın mı?`,
      detail: low.map((p) => `${path.basename(p, '.psd')}: %${fillOfMeta(metas.get(p))} dolu`).join('\n') + '\n\nYeni siparişler gelince bu tasarımların yanına başka tasarımlar dizilebilir.' });
    if (c.response !== 1) return { canceled: true, files: [] };
  }
  // Yaziciya gore sirala; yazici degisince Photoshop'un yazdirma penceresi acilir (dogru yaziciyi secmek icin)
  const prOf = (p) => (metas.get(p) && metas.get(p).printer) || 'a';
  const names = Object.fromEntries(printerList().map((x) => [x.id, x.name]));
  paths = paths.slice().sort((a, b) => prOf(a).localeCompare(prOf(b)));
  let cur = state.data.lastPrinter || 'a';
  const jobs = paths.map((p) => { const pr = prOf(p), dialog = pr !== cur; cur = pr; return { path: p, dialog, printer: pr }; });
  const switches = [...new Set(jobs.filter((j) => j.dialog).map((j) => names[j.printer] || j.printer))];
  if (switches.length) {
    const c = await ask({ type: 'info', title: 'Yazıcı seçimi', noLink: true, defaultId: 1, cancelId: 0, buttons: ['İptal', 'Tamam'],
      message: `Photoshop'un yazdırma penceresi açılacak: yazıcı olarak ${switches.join(' ve sonra ')} seçip “Yazdır”a basın.`,
      detail: 'Photoshop seçtiğiniz yazıcıyı hatırlar; aynı yazıcıya giden sonraki sayfalar sormadan basılır.' });
    if (c.response !== 1) return { canceled: true, files: [] };
  }
  status.job = { kind: 'print', done: 0, total: paths.length, label: 'Photoshop başlatılıyor…' }; pushStatus();
  try {
    const res = await PS.runJob(config.data.photoshopPath, JSX('print.jsx'), { files: jobs }, (d, t, l) => {
      status.job = { ...status.job, done: d, total: t, label: 'Yazdırılıyor: ' + l }; pushStatus();
    });
    syncShared();
    const printed = { ...(state.data.printed || {}) };
    const off = { ...(state.data.printedOff || {}) };
    for (const f of res.files) {
      if (f.ok) { printed[f.path] = Date.now(); delete off[f.path]; state.data.lastPrinter = prOf(f.path); log('ok', `Yazdırıldı: ${path.basename(f.path)} (${names[prOf(f.path)] || ''})`); }
      else log('error', `${path.basename(f.path)} yazdırılamadı: ${f.error}`);
    }
    state.data.printed = printed; state.data.printedOff = off; state.save();
    syncShared();
    return { ...res, marked, already };
  } finally { status.job = null; pushStatus(); send('refresh'); }
}

// ---------------- Pazartesi otomatik baski (Photoshop'suz, dogrudan yaziciya) ----------------
// Hafta sonu gelen siparislerin dolu sayfalarini personel gelmeden basar. Suphe varsa basmaz, personele birakir.
let autoRunning = false;
const autoCfg = () => config.data.autoPrint || {};
const waitIdle = async (ms) => { const end = Date.now() + ms; while ((status.running || status.job || purging) && Date.now() < end) await new Promise((r) => setTimeout(r, 2000)); return !(status.running || status.job || purging); };
function autoResult(r) {
  state.data.autoPrint = { ...r, at: Date.now() }; state.save();
  log(r.error ? 'error' : 'ok', `Otomatik baskı: ${r.text}`); notify('Otomatik baskı', r.text);
  send('auto-print'); send('refresh');
  if (phoneOn()) phonePush().catch(() => {});
  return r;
}
// Basilacak sayfalari secer. range yoksa (deneme) son 5 gunun siradaki siparisleri.
async function autoPlan(printerId, range) {
  if (config.data.roles && config.data.roles.download === false) throw new Error('Otomatik baskı, siparişleri indiren bilgisayarda çalışmalı.');
  if (!(await waitIdle(10 * 60000))) throw new Error('Program meşguldü, baskı başlatılmadı.');
  const c = await checkNow();
  if (!c || c.error || c.busy || c.aborted) throw new Error('Siparişler kontrol edilemedi: ' + ((c && c.error) || (c && c.aborted ? 'kontrol yarıda kaldı' : 'başka kontrol sürüyor')));
  // Adres hatalari: kargo listesi bu kontrolden sonra bir kez daha okunur. Okunamayan kaynak varsa baski yine yapilir, ama
  // o kaynagin son basarili okumasindan sonra gelen (adresi hic denetlenmemis) siparisler basilmaz (addrUnchecked).
  if (addrOn()) {
    const t0 = Date.now();
    await kargoReload();
    const stale = addrStale(t0);
    if (stale.length) log('warn', `Otomatik baskı: ${stale.join(' ve ')} okunamadı; adresi henüz denetlenmemiş siparişler basılmayacak.`);
  }
  const det = await fetchOrderDetails(config.data, 7);
  if (!det.pii) throw new Error('Müşteri notları okunamadığı için baskı başlatılmadı.');
  updatePay(det.orders);
  if (!(await waitIdle(5 * 60000))) throw new Error('Program meşguldü, baskı başlatılmadı.');
  const links = state.data.links || [], known = new Set(links.map((l) => l.order));
  const el = Yazdir.eligible(det.orders, { ...(range || { from: Date.now() - 5 * 864e5 }), hold: (o) => holdReason(o) || holdOf(o.no) || packedOf(o.no) || labelInfo(o.no) || addrUnchecked(o) });
  const p = printerList().find((x) => x.id === printerId);
  if (!p || !activePrinters().some((x) => x.id === printerId)) throw new Error('Seçili yazıcı “Tasarımları diz” ekranında kapalı.');
  // Teeinblue'da duzeltilen tasarimlar yenilenir; yenilenemeyen siparis basilmaz
  const mine = links.filter((l) => el.ok.has(l.order));
  await freshen(mine);
  for (const l of await findStale(downloadDir(), mine)) el.ok.delete(l.order);
  const all = F.pendingItems(downloadDir(), config.data.print.portraitLocked, state.data.arranged || {});
  const withNote = new Set(all.items.filter((i) => i.note).map((i) => i.order));
  const items = all.items.filter((i) => el.ok.has(i.order) && known.has(i.order) && !withNote.has(i.order) && printerFor(i.size).id === printerId && Yazdir.IMG_OK.test(i.fileName));
  const base = packCfg();
  if (base.card && !Yazdir.IMG_OK.test(base.card.file)) base.card = null;   // PSD kart dogrudan basilamaz
  const res = items.length ? packAll(items, { ...base, width: p.width, maxLength: p.maxLength }, { force: true }) : { sheets: [] };
  const sheets = res.sheets.map((x) => toSheet(p, x));
  for (const x of sheets) x.fill = sheetFill(x);
  return { p, sheets, out: el.out, folder: all.newestFolder };
}
const autoDevice = (id, o) => (o && o.device) || autoCfg()[id === 'b' ? 'deviceB' : 'deviceA'] || '';
const directJob = (s, device, extra) => {
  const margin = Number(config.data.print.marginMm) || 0;
  // Sayfa boyu = son tasarimin alti + kenar boslugu: rulo orada kesilir
  const len = Math.min(s.lengthMm, Math.max(...s.items.map((i) => i.yMm + i.hMm)) + margin);
  return { printer: device, title: s.title, dpi: Number(config.data.print.dpi) || 300, widthMm: s.widthMm, lengthMm: len,
    items: s.items.map((i) => ({ src: i.file, xMm: i.xMm, yMm: i.yMm, wMm: i.rotated ? i.hMm : i.wMm, hMm: i.rotated ? i.wMm : i.hMm, rotated: !!i.rotated, strip: i.strip || null })), ...extra };
};
// PSD'siz basilan sayfayi kaydeder: sayfa bilgisi, dosyalarin _Dizildi'ye tasinmasi, basildi isareti
function recordPrinted(s, extra) {
  const now = Date.now();
  fs.writeFileSync(s.out.replace(/\.psd$/i, '.json'), JSON.stringify({ title: s.title, direct: true, ...(extra || {}), printer: s.printer, printerName: s.printerName, fill: s.fill, widthMm: s.widthMm, lengthMm: s.lengthMm,
    created: now, items: s.items.map(({ file, strip: _st, ...rest }) => rest), errors: [] }, null, 2));
  const arranged = { ...(state.data.arranged || {}) }, files = new Map();
  for (const it of s.items) if (!it.card) { arranged[it.fileName] = (arranged[it.fileName] || 0) + 1; files.set(it.fileName, it.file); }
  for (const [name, file] of files) { const info = parseName(name); if (!info || arranged[name] >= info.qty) { try { F.moveToArranged(file); delete arranged[name]; } catch (e) { log('warn', `${name} taşınamadı: ${e.message}`); } } }
  state.data.arranged = arranged; state.data.arrangedAt = now;
  state.data.printed = { ...(state.data.printed || {}), [s.out]: now }; state.save(); syncShared();
}
// Sayfalari sirayla basar; her sayfa biter bitmez kaydedilir. Ilk hatada durur.
async function printDirect(sheets, folder, device, stop) {
  const root = downloadDir();
  if (purging || status.job) throw new Error('Başka bir işlem sürüyor.');
  const lk = Shared.lock(root, 'sayfa-hazirlama', stationName());
  if (!lk.ok) throw new Error(`Şu an “${lk.by}” bilgisayarı sayfa hazırlıyor.`);
  status.job = { kind: 'print', done: 0, total: sheets.length, label: 'Doğrudan baskı hazırlanıyor…' }; pushStatus();
  let sent = 0, error = '', stripDir = null;
  try {
    syncShared();
    const outDir = path.join(folder, '_Sayfalar'); fs.mkdirSync(outDir, { recursive: true });
    let no = F.nextSheetNo(outDir);
    for (const s of sheets) { s.title = `Sayfa-${F.pad(no++)}-${printerTag({ name: s.printerName, id: s.printer })}`; s.out = path.join(outDir, s.title + '.psd'); }
    ({ stripDir } = prepareStrips(sheets));
    for (const s of sheets) {
      if (stop && stop()) { error = 'Durduruldu.'; break; }
      Shared.lock(root, 'sayfa-hazirlama', stationName());   // uzun isler icin kilidi yenile
      status.job = { ...status.job, done: sent, label: `Yazdırılıyor: ${s.title}` }; pushStatus();
      const r = await Yazdir.run(directJob(s, device));
      if (!r.ok) { error = `${s.title}: ${r.error}`; break; }
      sent++;
      recordPrinted(s);
      log('ok', `Doğrudan yazdırıldı: ${s.title} (${[...new Set(s.items.filter((i) => !i.card).map((i) => '#' + i.order))].join(', ')})`);
    }
  } finally {
    status.job = null; pushStatus(); Shared.unlock(root, 'sayfa-hazirlama', stationName());
    if (stripDir) fs.rm(stripDir, { recursive: true, force: true }, () => {});
    send('refresh');
  }
  return { sent, error };
}
const skipText = (o) => [o.not && `${o.not} notlu`, o.tutulan && `${o.tutulan} bekletilen`].filter(Boolean).join(', ');
async function autoRun() {
  if (autoRunning) return;
  autoRunning = true;
  const c = autoCfg(), id = c.printer === 'a' ? 'a' : 'b';
  state.data.autoPrintRunAt = Date.now(); state.save();   // ayni gun ikinci kez baslamasin
  try {
    const device = autoDevice(id);
    if (!device) throw new Error('Windows yazıcısı seçilmemiş.');
    log('info', 'Pazartesi otomatik baskısı başlıyor…');
    const pl = await autoPlan(id, Yazdir.weekend(new Date()));
    const min = Number(config.data.print.minFill) || 75, full = pl.sheets.filter((s) => s.fill >= min);
    const list = full.slice(0, Math.max(1, Math.min(30, Number(c.max) || 5))), sk = skipText(pl.out);
    if (!list.length) return autoResult({ sent: 0, text: `Basılacak dolu sayfa yok.${sk ? ` Personele kalan sipariş: ${sk}.` : ''}` });
    const r = await printDirect(list, pl.folder, device, () => !autoCfg().enabled);
    const left = pl.sheets.length - r.sent;
    return autoResult({ sent: r.sent, error: r.error, text: `${r.sent} sayfa ${pl.p.name} yazıcısına basıldı${left ? `, ${left} sayfa personele kaldı` : ''}.${sk ? ` Basılmayan sipariş: ${sk}.` : ''}${r.error ? ' Durdu: ' + r.error : ''}` });
  } catch (e) { return autoResult({ sent: 0, error: e.message, text: 'Baskı yapılmadı: ' + e.message }); }
  finally { autoRunning = false; }
}
let awakeId = null;
function autoTick() {
  if (!config || !config.data) return;
  const c = autoCfg(), now = new Date(), awake = !!c.enabled && Yazdir.keepAwake(now);
  if (awake && awakeId == null) awakeId = powerSaveBlocker.start('prevent-app-suspension');
  if (!awake && awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
  if (c.enabled && !autoRunning && Yazdir.due(now, c.time, state.data.autoPrintRunAt)) autoRun();
}
setInterval(autoTick, 30000);
ipcMain.handle('auto-print-status', () => ({ last: state.data.autoPrint || null, running: autoRunning }));
// Kagit harcamadan: yazici var mi, sayfa olcusunu kabul ediyor mu
ipcMain.handle('auto-print-check', async (_e, o) => {
  const p = printerList().find((x) => x.id === o.printer), device = autoDevice(o.printer, o);
  if (!p) return { error: 'Büyük yazıcı kapalı.' };
  if (!device) return { error: 'Önce Windows yazıcısını seçin.' };
  const r = await Yazdir.run({ printer: device, title: 'Kontrol', dpi: 300, widthMm: p.width, lengthMm: 706, items: [], check: true });
  return r.ok ? { ok: true, text: `${p.name} hazır: ${String(r.paperW).replace('.', ',')} mm rulo ölçüsü kabul edildi, yan boşluk ${String(r.marginX).replace('.', ',')} mm.${r.marginX > (Number(config.data.print.marginMm) || 0) + 0.2 ? ' DİKKAT: yazıcının yan boşluğu programdakinden büyük, tasarımın kenarı kesilebilir.' : ''}` } : { error: r.error };
});
ipcMain.handle('auto-print-test', async (_e, o) => {
  if (autoRunning) return { error: 'Otomatik baskı zaten sürüyor.' };
  autoRunning = true;
  try {
    const device = autoDevice(o.printer, o);
    if (!device) return { error: 'Önce Windows yazıcısını seçin.' };
    const pl = await autoPlan(o.printer);
    const list = pl.sheets.slice().sort((a, b) => b.fill - a.fill).slice(0, 2);
    if (!list.length) return { error: `${pl.p.name} için dizilecek tasarım yok.` };
    const c = await ask({ type: 'question', title: 'Deneme baskısı', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', `${list.length} sayfayı bas`],
      message: `${list.length} gerçek sayfa Photoshop açılmadan ${pl.p.name} yazıcısına basılacak.`,
      detail: list.map((s, i) => `${i + 1}. sayfa (%${s.fill} dolu): ${[...new Set(s.items.filter((x) => !x.card).map((x) => '#' + x.order))].join(', ')}`).join('\n') + "\n\nBu siparişler basıldı sayılır. Bridge'den elle bastığınız sipariş varsa vazgeçin." });
    if (c.response !== 1) return { canceled: true };
    const r = await printDirect(list, pl.folder, device);
    return autoResult({ sent: r.sent, error: r.error, text: `Deneme: ${r.sent} sayfa ${pl.p.name} yazıcısına basıldı.${r.error ? ' Durdu: ' + r.error : ''}` });
  } catch (e) { return { error: e.message }; }
  finally { autoRunning = false; }
});

// ---------------- Kucuk resimler ----------------
// Onizleme/kucuk resimler: buyuk PNG'ler ana surecte senkron cozulmesin diye
// isletim sisteminin kucuk resim servisi (Windows Shell) ile arka planda uretilir ve onbellege alinir.
const THUMBS = new Map();
let thumbRunning = 0; const thumbWait = [];
const thumbSlot = () => new Promise((ok) => { if (thumbRunning < 3) { thumbRunning++; ok(); } else thumbWait.push(ok); });
const thumbFree = () => { const n = thumbWait.shift(); if (n) n(); else thumbRunning--; };
async function thumb(file, width = 360) {
  if (!file) return null;
  try {
    const st = await fs.promises.stat(file);
    const mk = `${file}|${st.size}|${st.mtimeMs}|${width}`;
    if (THUMBS.has(mk)) return THUMBS.get(mk);
    const key = crypto.createHash('md5').update(path.basename(file) + st.size + 'w' + width).digest('hex');
    const dir = path.join(app.getPath('userData'), 'thumbs');
    const out = path.join(dir, key + '.jpg');
    if (!fs.existsSync(out)) {
      await thumbSlot();
      try {
        let img = null;
        if (process.platform === 'win32' || process.platform === 'darwin') {
          try { img = await nativeImage.createThumbnailFromPath(file, { width, height: Math.round(width * 1.6) }); } catch { img = null; }
        }
        if (!img || img.isEmpty()) {
          const full = nativeImage.createFromPath(file);
          if (full.isEmpty()) return null;
          img = full.resize({ width, quality: 'good' });
        } else if (img.getSize().width > width * 1.05) img = img.resize({ width, quality: 'good' });
        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.writeFile(out, img.toJPEG(84));
      } finally { thumbFree(); }
    }
    THUMBS.set(mk, out);
    if (THUMBS.size > 3000) THUMBS.delete(THUMBS.keys().next().value);
    return out;
  } catch { return null; }
}
const thumbAll = (list, getFile, setKey = 'thumb', width) => Promise.all(list.map(async (x) => { x[setKey] = await thumb(getFile(x), width); }));

// ---------------- IPC ----------------
const MASK = '••••••••';
function safeConfig() {
  const c = { ...config.data, kargo: { ...(config.data.kargo || {}) }, trendyol: { ...(config.data.trendyol || {}) } };
  c.clientSecret = c.clientSecret ? MASK : '';
  c.trendyol.tibToken = c.trendyol.tibToken ? MASK : '';
  c.trendyol.apiKey = c.trendyol.apiKey ? MASK : '';
  c.trendyol.apiSecret = c.trendyol.apiSecret ? MASK : '';
  c.kargo.geliverToken = c.kargo.geliverToken ? MASK : '';
  c.kargo.codKey = c.kargo.codKey ? MASK : '';
  return c;
}

ipcMain.handle('init', () => ({ config: safeConfig(), status: publicStatus(), logs, photoshop: PS.findPhotoshop(config.data.photoshopPath), update: updater.status(), a4: a4.info(false) }));
ipcMain.handle('update-check', () => updater.check(true));
ipcMain.handle('update-install', () => updater.install());
ipcMain.handle('orders', async () => {
  const root = downloadDir();
  const exists = !!root && fs.existsSync(root);
  const groups = exists ? F.listOrders(root, 7, true) : [];
  const idx = F.sheetIndex(root, state.data.printed);
  const arranged = state.data.arranged || {};
  if (!state.data.ordersSeenAt) { state.data.ordersSeenAt = Date.now(); state.save(); }
  const seenAt = state.data.ordersSeenAt;
  let waiting = new Set();
  try { if (exists) waiting = new Set(plan(false).waitingFiles); } catch { /* */ }
  for (const g of groups) for (const f of g.files) {
    f.waiting = f.status === 'pending' && waiting.has(f.name);
    f.isNew = f.mtime > seenAt;
    f.hold = f.status === 'pending' ? holdOf(f.info && f.info.order) : null;
    const fno = f.info && f.info.order;
    f.tekrar = !!(fno && !isNote(f.info) && tekrarAt(fno));
    f.done = f.status === 'pending' && fno && !isNote(f.info) && !sorunluOf(fno) && !f.tekrar ? (isShipped(fno) ? 'Gönderildi' : packedDone(fno) ? 'Paketlendi' : '') : '';
    const sh = idx.get(f.name) || [];
    const qty = (f.info && f.info.qty) || 1;
    const allPlaced = f.status === 'arranged';
    f.sheets = sh.map((x) => ({ name: x.sheet, printed: !!x.printedAt, path: x.path }));
    f.printed = allPlaced && sh.length > 0 && sh.every((x) => x.printedAt);
    f.printedAt = f.printed ? Math.max(...sh.map((x) => x.printedAt)) : null;
    f.partial = !allPlaced && (arranged[f.name] || 0) > 0 ? `${arranged[f.name]}/${qty} dizildi` : '';
  }
  await thumbAll(groups.flatMap((g) => g.files), (f) => f.path);
  const newCount = groups.reduce((a, g) => a + g.files.filter((f) => f.isNew).length, 0);
  return { root, exists, groups, newCount };
});
ipcMain.handle('plan', async (_e, force) => {
  const p = plan(force);
  await thumbAll(p.sheets.flatMap((s) => s.items), (i) => i.file);
  return p;
});
ipcMain.handle('sheets', async () => {
  const thumbs = new Map();
  for (const g of F.listOrders(downloadDir(), 30, true)) for (const f of g.files) thumbs.set(f.name, f.path);
  const cardThumb = config.data.card && config.data.card.file && fs.existsSync(config.data.card.file) ? await thumb(config.data.card.file) : null;
  const list = F.pickSheets(F.listSheets(downloadDir()), state.data.printed), times = F.fileTimes(downloadDir());
  const items = [];
  const out = list.map((s) => {
    const meta = s.meta ? { ...s.meta, items: (s.meta.items || []).map((i) => ({ ...i })) } : null;
    if (meta) for (const i of meta.items) { if (i.card) i.thumb = cardThumb; else items.push(i); }
    const cancelled = [...new Set(((meta && meta.items) || []).filter((i) => !i.card && isCancelled(i.order)).map((i) => Number(i.order)))];
    // Sayfa hazirlandiktan sonra adresi hatali cikan siparis: sayfa basilmaz (printSheets), kartta nedeni gorunur
    const adres = (state.data.printed || {})[s.path] ? [] : [...new Set(((meta && meta.items) || []).filter((i) => !i.card && Adres.isReason(holdOf(Number(i.order)))).map((i) => Number(i.order)))];
    return { ...s, meta, cancelled, adres, maybe: (state.data.printed || {})[s.path] ? null : sheetLabeled(meta, times), stale: (state.data.printed || {})[s.path] ? [] : F.staleOrders(meta, times), printedAt: (state.data.printed || {})[s.path] || null, printedBy: (state.data.printedBy || {})[s.path] || '' };
  });
  await thumbAll(items, (i) => thumbs.get(i.fileName));
  return out;
});
ipcMain.handle('check-now', () => checkNow());
// Siparis detay paneli: tek sipariste dosyalar, sayfalar, odeme, kargo ve adres bir arada
ipcMain.handle('order-info', async (_e, no) => {
  no = Number(no);
  const root = downloadDir();
  const out = { no, files: [], sheets: [], pay: (state.data.pay || {})[no] || null, hold: holdOf(no), order: null, cod: null, geliver: null, addrError: null, admin: '', packed: packedOf(no) };
  try {
    if (root && fs.existsSync(root)) {
      const idx = F.sheetIndex(root, state.data.printed);
      const seen = new Set();
      for (const g of F.listOrders(root, 90, true)) for (const f of g.files) {
        if (!f.info || f.info.order !== no) continue;
        out.files.push({ name: f.name, path: f.path, folder: g.name, size: f.info.size, color: f.info.color, qty: f.info.qty, urun: f.info.urun || 0, status: f.status, note: isNote(f.info) });
        for (const sh of idx.get(f.name) || []) if (!seen.has(sh.path)) { seen.add(sh.path); out.sheets.push({ ...sh, printedBy: (state.data.printedBy || {})[sh.path] || '' }); }
      }
    }
    await Promise.all(out.files.map(async (f) => { f.thumb = await thumb(f.path); f.preview = await thumb(f.path, 1100); }));
  } catch (e) { out.fileError = e.message; }
  if (detailCache) out.order = (detailCache.data.orders || []).find((o) => o.no === no) || null;
  if (out.order) out.admin = shopAdminOrder(out.order.gid);
  { const t = tyAny(no); if (t) out.trendyol = { name: t.name || '', msg: t.msg || '', createdAt: t.createdAt, by: t.by || '', deleted: !!t.del, api: tyApiOn(), labelAt: (state.data.labelsPrinted || {})['trendyol:' + Number(no)] || 0, items: (t.items || []).map((it) => ({ cname: it.cname, sizeLabel: it.sizeLabel || it.size, color: it.color, qty: it.qty, tname: it.tname || '', lines: it.lines || [] })) }; }
  // Gonderim adresi (Shopify'daki guncel hali)
  if (out.order && out.order.gid) { try { const a = await fetchOrderAddresses(config.data, [out.order.gid]); out.address = Object.values(a)[0] || null; } catch { /* */ } }
  try {
    const k = await loadKargo(false);
    out.cod = (k.cod || []).find((r) => Number(r.no) === no) || null;
    out.geliver = (k.geliver || []).find((r) => Number(r.no) === no) || null;
    out.addrError = (k.errors || []).find((r) => Number(r.no) === no) || null;
    if (!out.admin) out.admin = (out.cod && out.cod.admin) || (out.geliver && out.geliver.admin) || '';
  } catch { /* kargo yok */ }
  return out;
});
ipcMain.handle('redownload-one', (_e, no) => {
  const n = parseInt(no, 10);
  if (!(n > 0)) return { error: 'Geçersiz sipariş no' };
  keepLaid([n]);   // bilerek yeniden indiriliyor: yeniden basilacak, "daha once basildi mi" diye sorulmaz
  return checkNow({ redownloadFrom: n, only: n });
});
// ---------- Numarayla indir / tekrar baski ----------
// Yazilan siparis numaralarinin tasarimi; baslangic numarasina, "gonderildi / paketlendi / fisi yazdirildi" durumuna
// bakilmadan indirilir ve dizilecek tasarimlara girer. Tasarim daha once basilmissa once sorulur (yanlis yazilan numara
// bos yere basilmasin). Siparisin isi bitmisse (gonderilmis ya da paketlenmis) bu bir TEKRAR BASKIdir (urun kirik gitti,
// kargo kayboldu): siparis yeniden paketlenene kadar acik sayilir.
const gunAy = (t) => { const d = new Date(t); return `${F.pad(d.getDate())}.${F.pad(d.getMonth() + 1)}`; };
let byNoBusy = false;
// list: siparis numaralari ya da parseOrderRefs sonucu ({ no, only }); only = yalnizca o siradaki tasarimlar (3215-2)
async function downloadByNo(list) {
  const refs = new Map();
  for (const x of list || []) {
    const r = x && typeof x === 'object' ? x : { no: Number(x), only: null };
    if (Number.isInteger(r.no) && r.no > 0 && !refs.has(r.no)) refs.set(r.no, r.only && r.only.length ? r.only : null);
  }
  const nos = [...refs.keys()];
  const refOf = (no) => (refs.get(no) ? refs.get(no).map((k) => `${no}-${k}`).join(', ') : String(no));   // kutuya geri yazilacak hali
  if (!nos.length) return { error: 'Sipariş numarası yazın (ör. 3155, 3215).' };
  if (nos.length > 20) return { error: 'Bir seferde en fazla 20 sipariş numarası yazın.' };
  const c = config.data, root = downloadDir();
  if (!c.shop || !c.clientId || !c.clientSecret) return { error: 'Shopify bağlı değil (Tercihler).' };
  if (!root) return { error: 'İndirme klasörü ayarlanmamış (Tercihler).' };
  if (byNoBusy) return { error: 'Önceki indirme sürüyor, bitince tekrar deneyin.' };
  byNoBusy = true;
  const rows = [];
  try {
    // 1) Siparislerin o anki hali
    await syncSorunlu(false).catch(() => {});
    syncShared();
    const jobs = [];
    for (const no of nos) {
      const ref = refOf(no);
      if (tyAny(no)) { rows.push({ no, ref, state: 'hata', text: 'Trendyol siparişi: Trendyol ekranındaki “Yeniden bas” ile yeniden basılır' }); continue; }
      let o;
      try { o = await withTimeout(fetchOrderForPack(c, no), 15000, 'Shopify 15 saniyede yanıt vermedi'); }
      catch (e) { rows.push({ no, ref, state: 'hata', text: String(e.message || e).slice(0, 140) }); continue; }
      if (!o) { rows.push({ no, ref, state: 'hata', text: 'Shopify’da bulunamadı' }); continue; }
      if (o.cancelled) { rows.push({ no, ref, name: o.name, state: 'hata', text: 'iptal edilmiş, indirilmedi' }); continue; }
      const { items, missing } = printItems(o.lineItems, c.colorWords);
      if (!items.length) { rows.push({ no, ref, name: o.name, state: 'hata', text: missing ? 'tasarım linki henüz oluşmamış' : 'bu siparişte baskı ürünü yok' }); continue; }
      // Tek tasarim (3215-2): sira, dosya adindaki Urun-2 ile aynidir. Olmayan sira ya da kesin olmayan sira indirilmez
      const { pick, bad } = pickPieces(refs.get(no), items.length);
      if (bad.length) { rows.push({ no, ref, name: o.name, state: 'hata', text: `${bad.join('. ve ')}. tasarım yok: bu siparişte ${items.length} tasarım var` }); continue; }
      if (pick && missing) { rows.push({ no, ref, name: o.name, state: 'hata', text: 'bir ürünün tasarım linki henüz oluşmamış, sıralar kesin değil: numarayı tek başına yazın' }); continue; }
      jobs.push({ no, ref, o, items, missing: !!missing, names: items.map((it, i) => buildName(no, it, i + 1, items.length)), pick,
        piece: pick ? `${pick.map((i) => i + 1).join('. ve ')}. tasarım` : '', has: (i) => !pick || pick.includes(i) });
    }
    // 2) Daha once basilmis tasarim: bilerek mi isteniyor? (yanlis yazilan numara bos yere basilmasin)
    //    tekrar: siparisin isi bitmis (gonderilmis / paketlenmis). Yalnizca basilmis olan siparis tekrar baski sayilmaz.
    const sheets0 = fs.existsSync(root) ? F.listSheets(root) : [], printed0 = state.data.printed || {};
    const onSheets = (name, done) => sheets0.filter((x) => !!printed0[x.path] === done && ((x.meta && x.meta.items) || []).some((i) => i.fileName === name)).map((x) => x.name);
    const copies0 = fs.existsSync(root) ? localCopies(root, new Set(jobs.flatMap((j) => j.names))) : new Map();
    for (const j of jobs) {
      const pk = packedOf(j.no);
      // dizilmis ve bekleyen (basilmamis) sayfasi olmayan tasarim: basilmis
      const was = j.names.filter((_n, i) => j.has(i)).map((n) => copies0.get(n)).filter((cp) => cp && !cp.pending && cp.done && !onSheets(cp.done.name, false).length);
      const on = [...new Set(was.flatMap((cp) => onSheets(cp.done.name, true)))];
      j.tekrar = j.o.fulfillment === 'FULFILLED' || !!pk;
      j.done = j.o.fulfillment === 'FULFILLED' ? 'Gönderildi' : pk ? `Paketlendi (${Paket.gunSaat(pk.at)})` : was.length ? 'Basıldı' + (on.length ? ` (${on.join(', ')})` : '') : '';
    }
    const fin = jobs.filter((j) => j.done);
    if (fin.length) {
      const line = (j) => [`#${j.no}`, j.o.name, (j.piece ? `yalnızca ${j.piece}: ` : '') + j.items.filter((_it, i) => j.has(i)).map((it) => `${it.size} ${Paket.frameOf(it.color).label || it.color}${it.qty > 1 ? ' ×' + it.qty : ''}`).join(', '), gunAy(j.o.createdAt), j.done].filter(Boolean).join(' · ');
      // Cok tasarimli siparisin tamami isteniyorsa tek tasarimin nasil yazilacagi hatirlatilir (ikisi de bos yere basilmasin)
      const cok = fin.find((j) => !j.pick && j.items.length > 1);
      const r = await ask({ type: 'question', title: 'Tekrar baskı', noLink: true, defaultId: 1, cancelId: 0, buttons: ['Vazgeç', fin.length === 1 ? 'Tekrar bas' : `${fin.length} siparişi tekrar bas`],
        message: fin.length === 1 ? `#${fin[0].no}${fin[0].piece ? ` (${fin[0].piece})` : ''} daha önce basılmış. ${fin[0].piece ? 'Yeniden' : 'Tasarımı yeniden'} basılsın mı?` : `${fin.length} sipariş daha önce basılmış. Tasarımları yeniden basılsın mı?`,
        detail: fin.map(line).join('\n') + '\n\nBaskısı bozulan, kırık ya da kayıp giden sipariş için kullanın. Tasarım yeniden iner ve dizilecek tasarımlara girer.'
          + (fin.some((j) => j.tekrar) ? ' Gönderilmiş ya da paketlenmiş sipariş “tekrar baskı” olarak dizilir; Paketleme ekranında yeniden paketlenir.' : '')
          + (cok ? `\n#${cok.no} siparişinde ${cok.items.length} tasarım var, hepsi basılır. Yalnızca birini basmak için vazgeçip numaranın sonuna sırasını yazın (ör. ${cok.no}-2).` : '') });
      if (r.response !== 1) for (const j of fin) { j.skip = true; rows.push({ no: j.no, ref: j.ref, name: j.o.name, state: 'vazgec', text: 'vazgeçildi' }); }
    }
    const todo = jobs.filter((j) => !j.skip);
    if (!todo.length) return { ok: true, rows: rows.sort((a, b) => a.no - b.no) };
    // 3) Indir (otomatik kontrol ve sayfa hazirlama ile ayni anda calismaz)
    if (status.job || purging) return { error: 'Sayfa hazırlanıyor, bitince tekrar deneyin.', rows };
    const t0 = Date.now(), checking = () => status.running && !runStuck();
    while (checking() && Date.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 400));
    if (checking()) return { error: 'Sipariş kontrolü sürüyor; bitince tekrar deneyin.', rows };
    const lk = Shared.lock(root, 'sayfa-hazirlama', stationName());
    if (!lk.ok) return { error: `Şu an “${lk.by}” bilgisayarı sayfa hazırlıyor. Bitince tekrar deneyin.`, rows };
    const runId = (status.runId || 0) + 1;
    status.running = true; status.runId = runId; status.runStart = Date.now(); pushStatus();
    purging = true;
    try {
      syncShared();
      fs.mkdirSync(root, { recursive: true });
      const sheets = F.listSheets(root), printed = state.data.printed || {};
      const openSheets = (name) => sheets.filter((x) => !printed[x.path] && ((x.meta && x.meta.items) || []).some((i) => i.fileName === name)).map((x) => x.name);
      const arranged = { ...(state.data.arranged || {}) }, before = JSON.stringify(arranged);
      const done = new Set(state.data.downloaded || []), tk = { ...(state.data.tekrar || {}) }, laid = [];
      for (const j of todo) {
        const row = { no: j.no, ref: j.ref, name: j.o.name, tekrar: j.tekrar, piece: j.piece };
        try {
          // Isi bitmis sipariste eski, basilmamis gorunen sayfa dikkate alinmaz (siparis hazirlanmis: o sayfa basilmistir)
          const r = await fetchOrderDesigns({ root, no: j.no, createdAt: j.o.createdAt, items: j.items, only: j.pick ? new Set(j.pick) : null, arranged, trash, openSheets: j.tekrar ? null : openSheets });
          done.add(j.o.gid);
          if (r.files.length) laid.push(j.no);
          if (j.tekrar && r.files.length) tk[j.no] = Date.now();
          updatePay([{ no: j.no, cancelled: false, financial: j.o.financial, gateways: j.o.gateways, shipping: j.o.shipping, fulfillment: j.o.fulfillment }]);
          row.files = r.files.length;
          if (!r.files.length) { row.state = 'sayfada'; row.text = `Baskı al › ${r.onSheet.join(', ')} sayfasında basılmayı bekliyor`; }
          else {
            row.state = j.tekrar ? 'tekrar' : 'ok';
            row.text = (j.piece ? `yalnızca ${j.piece}: ` : '') + (j.tekrar ? 'tekrar baskıya alındı' : j.done ? 'yeniden basılacak' : r.kept === r.files.length ? 'zaten sıradaydı, dosyası yenilendi' : 'indi') + (r.files.length > 1 ? ` (${r.files.length} dosya)` : '')
              + (r.onSheet.length ? ` · bir ürünü ${r.onSheet.join(', ')} sayfasında bekliyor` : '');
          }
          if (j.missing) row.text += ' · bir ürünün tasarım linki yok, o inmedi';
        } catch (e) { row.state = 'hata'; row.text = 'indirilemedi: ' + String(e.message || e).slice(0, 120); }
        rows.push(row);
      }
      for (const k of Object.keys(tk)) if (Date.now() - tk[k] > 30 * 864e5) delete tk[k];
      state.data.tekrar = tk; state.data.downloaded = Array.from(done).slice(-8000);
      if (JSON.stringify(arranged) !== before) { state.data.arranged = arranged; state.data.arrangedAt = Date.now(); }
      state.save();
      if (laid.length) keepLaid(laid);   // bilerek istendi: kargo fisi yazdirilmis olsa da "daha once basildi mi" diye sorulmaz
      syncShared();
    } finally {
      purging = false; Shared.unlock(root, 'sayfa-hazirlama', stationName());
      if (status.runId === runId) { status.running = false; schedule(); pushStatus(); }
    }
    for (const r of rows) {
      const h = (r.state === 'ok' || r.state === 'tekrar') ? holdOf(r.no) : null;
      if (h) r.text += ` · ${h}: dizilmez`;
    }
    rows.sort((a, b) => a.no - b.no);
    const okRows = rows.filter((r) => r.state === 'ok' || r.state === 'tekrar');
    if (okRows.length) log('ok', 'Numarayla indirildi: ' + okRows.map((r) => `#${r.no}${r.piece ? ` (yalnızca ${r.piece})` : ''}${r.state === 'tekrar' ? ' (tekrar baskı)' : ''}`).join(', ') + '. Dizilecek tasarımlara eklendi.');
    for (const r of rows) if (r.state === 'hata' || r.state === 'sayfada') log('warn', `#${r.no}: ${r.text}`);
    detailCache = null; packListCache = null;
    send('refresh');
    return { ok: true, rows };
  } finally { byNoBusy = false; }
}
ipcMain.handle('by-no', async (_e, text) => {
  try { return await downloadByNo(parseOrderRefs(text)); }
  catch (e) { log('error', 'Numarayla indirme: ' + e.message); return { error: e.message }; }
});
// Gun ozeti (Bugun sayfasi)
ipcMain.handle('day-summary', () => {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime();
  const root = downloadDir();
  let files = 0;
  try { if (root && fs.existsSync(root)) for (const g of F.listOrders(root, 3)) for (const f of g.files) if (f.mtime >= t0) files++; } catch { /* */ }
  const sheets = Object.values(state.data.printed || {}).filter((t) => t >= t0).length;
  const labels = Object.values(state.data.labelsPrinted || {}).filter((t) => t >= t0).length;
  const buys = (state.data.purchases || []).filter((x) => x.at >= t0);
  const packedToday = Object.values(state.data.packed || {}).filter((t) => t >= t0).length;
  return { files, sheets, labels, packed: packedToday, spent: buys.reduce((a, x) => a + (Number(x.total) || 0), 0), bought: buys.length };
});
ipcMain.handle('notify', (_e, t, b) => { if (!win || !win.isFocused()) notify(t, b); return true; });
ipcMain.handle('stations', () => {
  syncShared();
  const root = downloadDir();
  const list = Object.entries((sharedCache && sharedCache.stations) || {}).map(([name, v]) => ({ name, ...v, me: name === stationName() })).sort((a, b) => b.seen - a.seen);
  return { me: stationName(), host: os.hostname(), list, file: root ? Shared.fileOf(root) : '' };
});
// ---------- Not karti ----------
// Musterinin notundan uretilen 10x10 cm kart. Ekranda cizilir (notkarti.js), buraya PNG olarak gelir ve siparisin
// klasorune NNNN-10x10-NotKarti.png adiyla yazilir; oradan sonra her baski dosyasi gibi dizilir, basilir, iptalde silinir.
// Eski ebatta (10x15) kaydedilmis kart da kart sayilir (naming.js noteNames); ikisi birden varsa guncel ebattaki gecerlidir.
function noteState(no) {
  no = Number(no);
  const out = { no, state: 'yok', pending: null, done: null, sheets: [], printed: false };
  const root = downloadDir();
  if (!no || !root || !fs.existsSync(root)) return out;
  try {
    const dirs = F.listDayFolders(root).flatMap((f) => F.workDirs(f.path));
    for (const name of noteNames(no).reverse()) for (const d of dirs) {   // eski ebattan guncele: sonra bulunan gecerli olur
      const p = path.join(d, name), q = path.join(d, '_Dizildi', name);
      if (fs.existsSync(p)) out.pending = p;
      if (fs.existsSync(q)) out.done = q;
    }
    if (!out.pending && !out.done) return out;   // kart yok (siparislerin cogu): sayfalara bakmaya gerek yok
    const sh = F.sheetIndex(root, state.data.printed).get(path.basename(out.done || out.pending)) || [];
    out.sheets = sh.map((x) => ({ name: x.sheet, path: x.path, printedAt: x.printedAt }));
    out.printed = !!out.done && sh.length > 0 && sh.every((x) => x.printedAt);
  } catch { /* klasor okunamadi */ }
  out.state = out.pending ? 'sirada' : out.done ? (out.printed ? 'basildi' : 'dizildi') : 'yok';
  return out;
}
// Kartin yazilacagi klasor: siparisin dosyalarinin durdugu gun klasoru; yoksa siparisin geldigi gun; o da bilinmiyorsa bugun
function noteFolder(no) {
  const root = downloadDir();
  for (const g of F.listOrders(root, 90)) if (g.files.some((f) => f.info && f.info.order === no)) return g.path;
  const o = detailCache && (detailCache.data.orders || []).find((x) => x.no === no);
  return path.join(root, o && o.createdAt ? F.orderDayFolderName(o.createdAt) : F.dayFolderName(new Date(), config.data.dayEnd));
}
ipcMain.handle('note-get', (_e, n) => {
  const no = Number(n);
  if (!(no > 0)) return { error: 'Sipariş numarası yazın.' };
  const st = noteState(no), saved = (state.data.noteCards || {})[no] || null;
  const o = detailCache && (detailCache.data.orders || []).find((x) => x.no === no);
  return { no, state: st.state, sheets: st.sheets.map((x) => x.name), text: saved ? saved.text : '', savedAt: saved ? saved.at : null,
    shopNote: (o && o.note) || '', name: (o && o.name) || '', known: !!o || !!st.pending || !!st.done || F.listOrders(downloadDir(), 90).some((g) => g.files.some((f) => f.info && f.info.order === no)),
    hold: holdOf(no), shipped: isShipped(no), thumb: st.pending || st.done || null };
});
ipcMain.handle('note-save', async (_e, o) => {
  try {
    const no = Number(o && o.no), text = String((o && o.text) || '').trim(), bytes = o && o.bytes ? Buffer.from(o.bytes) : null;
    if (!(no > 0)) return { error: 'Sipariş numarası yazın.' };
    if (!text) return { error: 'Not boş.' };
    if (!bytes || bytes.length < 1000 || bytes.length > 12e6 || bytes.readUInt32BE(0) !== 0x89504e47) return { error: 'Kart görseli oluşturulamadı.' };
    const root = downloadDir();
    if (!root) return { error: 'İndirme klasörü seçilmemiş.' };
    if (status.job || purging) return { error: 'Başka bir işlem sürüyor, birazdan tekrar deneyin.' };
    const st = noteState(no);
    // Sirada bekleyen kart varsa o degisir. Dizilmis ama basilmamis kart yerinde degisir (sayfa "tasarimi guncellendi" uyarisi verir).
    // Basilmis kartin yenisi yeniden siraya girer. Eski ebatta (10x15) kaydedilmis kartin yerine yeni ebatta kart yazilir:
    // dosya adi ebadi tasir, eski adla yeni gorsel yazilmaz.
    const same = (p) => path.basename(p) === noteName(no);
    let target = null;
    if (st.pending) { if (same(st.pending)) target = st.pending; else await trash(st.pending); }
    else if (st.done && !st.printed) {
      if (!same(st.done)) return { error: `Kart eski ebatta ve ${st.sheets.map((x) => x.name).join(', ') || 'bir'} sayfasına dizilmiş. Önce “Baskı al” ekranında o sayfayı yeniden dizin, sonra kartı kaydedin.` };
      target = st.done;
    } else if (st.done) await trash(st.done);   // basilmis eski kart: yenisi siraya girer, ayni adla iki dosya kalmaz
    if (!target) { const dir = path.join(noteFolder(no), NOTE_SIZE); fs.mkdirSync(dir, { recursive: true }); target = path.join(dir, noteName(no)); }
    const tmp = target + '.tmp';
    fs.writeFileSync(tmp, bytes); fs.renameSync(tmp, target);
    state.data.noteCards = { ...(state.data.noteCards || {}), [no]: { text, at: Date.now(), by: stationName() } };
    for (const k of Object.keys(state.data.noteCards)) if (Date.now() - state.data.noteCards[k].at > 120 * 864e5) delete state.data.noteCards[k];
    state.save();
    const now = noteState(no);
    log('ok', `#${no} not kartı ${st.state === 'yok' ? 'hazırlandı' : 'güncellendi'}${now.state === 'dizildi' ? ` (${now.sheets.map((x) => x.name).join(', ')} sayfasında; sayfayı yeniden dizin)` : ''}.`);
    send('refresh');
    return { ok: true, state: now.state, was: st.state, sheets: now.sheets.map((x) => x.name), hold: holdOf(no), shipped: isShipped(no) };
  } catch (e) { log('error', 'Not kartı kaydedilemedi: ' + e.message); return { error: e.message }; }
});
ipcMain.handle('note-delete', async (_e, n) => {
  try {
    const no = Number(n), st = noteState(no);
    if (status.job || purging) return { error: 'Başka bir işlem sürüyor, birazdan tekrar deneyin.' };
    if (st.done && !st.printed && !st.pending) return { error: `Kart ${st.sheets.map((x) => x.name).join(', ')} sayfasına dizilmiş. Önce “Baskı al” ekranında o sayfayı yeniden dizin.` };
    if (st.pending) await trash(st.pending);
    if (state.data.noteCards && state.data.noteCards[no]) { const c = { ...state.data.noteCards }; delete c[no]; state.data.noteCards = c; state.save(); }
    if (st.pending) log('ok', `#${no} not kartı silindi.`);
    send('refresh');
    return { ok: true, removed: !!st.pending, printed: st.printed };
  } catch (e) { return { error: e.message }; }
});

// ---------- Siparisler sayfasi ----------
let detailCache = null; // { at, data }
ipcMain.handle('orders-seen', () => { state.data.ordersSeenAt = Date.now(); state.save(); return true; });
ipcMain.handle('orders-detail', async (_e, force, daysArg) => {
  const days = Math.min(90, Math.max(1, Number(daysArg) || 14));
  let remote = null, error = null, pii = true;
  const c = config.data;
  if (c.shop && c.clientId && c.clientSecret) {
    try {
      if (force || !detailCache || detailCache.days < days || Date.now() - detailCache.at > 60000) detailCache = { at: Date.now(), days, data: await fetchOrderDetails(c, days) };
      remote = detailCache.data.orders; pii = detailCache.data.pii;
    } catch (e) { error = e.message; }
  } else error = 'Shopify bilgileri girilmemiş; sadece indirilen dosyalar gösteriliyor.';
  const root = downloadDir();
  // Yerel dosyalar: siparis no -> dosyalar ve baski durumu. Shopify cevabindan SONRA okunur: cevap beklenirken (yavas internette
  // uzun surebilir) basilan / isaretlenen sayfa listede eski haliyle ("Basılmadı") gorunmesin
  const local = new Map();
  if (root && fs.existsSync(root)) {
    const idx = F.sheetIndex(root, state.data.printed);
    for (const g of F.listOrders(root, Math.max(30, days + 2), true)) for (const f of g.files) {
      const no = f.info && f.info.order; if (!no) continue;
      const sh = idx.get(f.name) || [];
      const printed = f.status === 'arranged' && sh.length > 0 && sh.every((x) => x.printedAt);
      if (!local.has(no)) local.set(no, { files: [], folder: g.path });
      local.get(no).files.push({ name: f.name, path: f.path, size: f.info.size, color: f.info.color, qty: f.info.qty, printed, sheets: sh.map((x) => x.sheet), isNew: f.mtime > (state.data.ordersSeenAt || Infinity), note: isNote(f.info) });
    }
  }
  const rows = new Map();
  if (remote) { updatePay(remote); noteAlerts(remote); }
  for (const o of remote || []) rows.set(o.no, { ...o, hold: sorunluOf(o.no) ? holdOf(o.no) : holdReason(o) || addrHold(o.no), sorunlu: sorunluOf(o.no), local: local.get(o.no) || null });
  for (const [no, l] of local) if (!rows.has(no)) rows.set(no, { no, hold: holdOf(no), sorunlu: sorunluOf(no), name: '', createdAt: null, financial: '', fulfillment: '', gateways: [], shipping: '', total: null, currency: '', items: [], local: l, onlyLocal: true });
  // Trendyol siparisi Shopify'da yoktur: adi ve tarihi Trendyol kaydindan gelir (dosyasi inmis olanlar listede gorunur)
  for (const r of rows.values()) { const t = r.onlyLocal ? tyAny(r.no) : null; if (t) { const d = new Date(t.createdAt || NaN); r.ty = true; r.name = t.name || ''; r.createdAt = isNaN(d) ? null : d.toISOString(); } }
  const list = Array.from(rows.values()).sort((a, b) => b.no - a.no);
  for (const r of list) { r.refreshedAt = (state.data.refreshed || {})[r.no] || null; const pk = packedOf(r.no); r.packedAt = pk ? pk.at : null; r.packedBy = pk ? pk.by : ''; r.tekrarAt = tekrarAt(r.no) || null; }
  packListCache = null;
  return { rows: list, error, pii, fetchedAt: detailCache ? detailCache.at : null };
});

// ---------- Gunun siparis sayisi (Bugun / Siparisler / Kargo fisleri basliklarinda) ----------
let statsCache = null;
async function todayStats(force) {
  const c = config.data;
  if (!(c.shop && c.clientId && c.clientSecret)) return { error: 'Shopify bağlı değil' };
  try {
    let orders;
    if (detailCache && Date.now() - detailCache.at < 3 * 60000 && detailCache.days >= 2) orders = detailCache.data.orders;
    else {
      if (force || !statsCache || Date.now() - statsCache.at > 3 * 60000) statsCache = { at: Date.now(), data: await fetchOrderDetails(c, 2) }; noteAlerts(statsCache.data.orders);
      orders = statsCache.data.orders;
    }
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const t0 = d0.getTime(), y0 = t0 - 864e5, nowOfDay = Date.now() - t0;
    const live = orders.filter((o) => !o.cancelled && o.createdAt);
    const today = live.filter((o) => Date.parse(o.createdAt) >= t0);
    const yest = live.filter((o) => { const x = Date.parse(o.createdAt); return x >= y0 && x < t0; });
    const yestSoFar = yest.filter((o) => Date.parse(o.createdAt) - y0 <= nowOfDay).length;
    return { today: today.length, revenue: today.reduce((a, o) => a + (Number(o.total) || 0), 0), yesterday: yest.length, yesterdaySoFar: yestSoFar, at: Date.now() };
  } catch (e) { return { error: e.message }; }
}
ipcMain.handle('today-stats', (_e, force) => todayStats(force));

// ---------- Telefondan takip ----------
// Durum ozeti etiket sunucusuna (Cloudflare) gonderilir; telefon gizli baglantiyla okur.
let phoneT = null, phoneLast = 0, phoneTry = 0, phoneBusy = false;
function phoneOn() { if (!config || !config.data) return false; const k = config.data.kargo || {}; return !!(k.codUrl && k.codKey) && (config.data.phone || {}).enabled !== false; }
function phoneSoon(ms = 20000) { if (!phoneOn()) return; clearTimeout(phoneT); phoneT = setTimeout(() => phonePush().catch(() => {}), Math.max(ms, 60000 - (Date.now() - phoneTry))); }
async function phoneSnapshot() {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime();
  const root = downloadDir();
  const out = { istasyon: stationName(), surum: app.getVersion(), sonKontrol: status.lastCheck, sonrakiKontrol: status.nextCheck };
  const st = await todayStats(false).catch(() => null);
  if (st && !st.error) out.bugun = { siparis: st.today, ciro: st.revenue, dunAyniSaat: st.yesterdaySoFar, dun: st.yesterday };
  // Baski
  const local = new Map();
  try {
    const p = plan(false);
    let hazir = 0;
    if (root && fs.existsSync(root)) {
      for (const sh of F.listSheets(root)) if (!(state.data.printed || {})[sh.path] && sh.mtime > Date.now() - 3 * 864e5) hazir++;
      const idx = F.sheetIndex(root, state.data.printed);
      for (const g of F.listOrders(root, 3, true)) for (const f of g.files) {
        const no = f.info && f.info.order; if (!no) continue;
        const sh = idx.get(f.name) || [];
        const printed = f.status === 'arranged' && sh.length > 0 && sh.every((x) => x.printedAt);
        const cur = local.get(no) || { all: true, any: false, arranged: true, files: [] };
        cur.any = true; cur.all = cur.all && printed; cur.arranged = cur.arranged && f.status === 'arranged';
        cur.files.push({ olcu: f.info.size || '', renk: isNote(f.info) ? 'Not kartı' : f.info.color || '', adet: f.info.qty || 1, path: f.path });
        local.set(no, cur);
      }
    }
    out.baski = { bekleyen: p.count, sayfa: p.sheets.length, tutulan: p.held.filter((h) => !h.adres).length, hazirBasilmadi: hazir, bugunBasilan: Object.values(state.data.printed || {}).filter((t) => t >= t0).length };
  } catch { /* */ }
  // Kargo
  try {
    const k = await loadKargo(false);
    const pay = state.data.pay || {};
    out.kargo = {
      geliverAlinacak: k.geliver.filter((r) => r.kind === 'offer' && !(r.pay && r.pay.hold)).length,
      havaleBekleyen: k.geliver.filter((r) => r.kind === 'offer' && r.pay && r.pay.hold).length,
      geliverYazdirilacak: k.geliver.filter((r) => r.kind === 'ready' && !r.printedAt && !r.shipped).length,
      kapidaYazdirilacak: k.cod.filter((r) => !r.printedAt && !r.etiketli && !r.sorun && r.gonderim !== 'FULFILLED').length,
      adresHatasi: k.errors.length, bakiye: k.balance, dusukBakiye: k.lowBalance,
      bugunFis: Object.values(state.data.labelsPrinted || {}).filter((t) => t >= t0).length,
      hata: [k.geliverError, k.codError].filter(Boolean).join(' · '),
    };
    void pay;
  } catch (e) { out.kargo = { hata: e.message }; }
  // Son siparisler
  const orders = (detailCache && detailCache.data.orders) || (statsCache && statsCache.data.orders) || [];
  const since = Date.now() - 3 * 864e5;
  out.siparisler = orders.slice().sort((a, b) => b.no - a.no).filter((o, i) => i < 20 || (Date.parse(o.createdAt) || 0) > since).slice(0, 80).map((o) => {
    const l = local.get(o.no);
    const kapida = (o.gateways || []).concat(o.shipping || '').some((x) => /cash on delivery|\bcod\b|kap[ıi]da/i.test(x));
    const baski = holdReason(o) ? 'tutuldu' : !l ? 'dosyayok' : l.all || packedDone(o.no) ? 'basildi' : l.arranged ? 'dizildi' : 'bekliyor';
    const dosyalar = l ? l.files.slice(0, 8).map((f) => ({ olcu: f.olcu, renk: f.renk, adet: f.adet, path: f.path })) : [];
    return { yenilendi: !!(state.data.refreshed || {})[o.no], not: o.note || '', il: o.il || '', ilce: o.ilce || '', yontem: (o.gateways || []).join(', '), urunler: (o.items || []).slice(0, 10).map((x) => ({ ad: [x.title, x.variant].filter(Boolean).join(' / '), adet: x.qty })), dosyalar, no: o.no, ad: o.name, sehir: o.city, tarih: Date.parse(o.createdAt) || null, tutar: o.total, odeme: o.financial === 'PAID' ? 'Ödendi' : (o.gateways || []).join(', ') || o.financial, odendi: o.financial === 'PAID', kapida, urun: (o.items || []).reduce((a, x) => a + (Number(x.qty) || 1), 0), baski, paket: (state.data.packed || {})[o.no] || null, iptal: !!o.cancelled };
  });
  out.olaylar = logs.slice(-12).reverse().map((e) => ({ t: e.t, seviye: e.level, mesaj: e.msg }));
  return out;
}
// Tasarim kucuk resimleri telefona bir kez yuklenir (ayni resim tekrar gonderilmez)
let phoneImgs = null;
async function phoneImages(base, key, snap) {
  if (!phoneImgs) {
    try { const r = await fetch(`${base}/api/durum-resimler`, { headers: { Authorization: 'Bearer ' + key } }); phoneImgs = new Set(r.ok ? (await r.json()).adlar || [] : []); } catch { phoneImgs = new Set(); }
  }
  let sent = 0;
  for (const o of snap.siparisler || []) for (const f of o.dosyalar || []) {
    const p = f.path; delete f.path;
    if (!p) continue;
    try {
      const t = await thumb(p, 480);
      if (!t) continue;
      const buf = await fs.promises.readFile(t);
      const ad = crypto.createHash('md5').update(buf).digest('hex');
      if (!phoneImgs.has(ad) && sent < 40) {
        const r = await fetch(`${base}/api/durum-resim?ad=${ad}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'image/jpeg' }, body: buf });
        if (r.ok) { phoneImgs.add(ad); sent++; }
      }
      if (phoneImgs.has(ad)) f.resim = ad;
    } catch { /* */ }
  }
}
let phoneHash = '';
async function phonePush() {
  if (!phoneOn() || phoneBusy) return;
  phoneBusy = true; phoneTry = Date.now();
  try {
    const k = config.data.kargo;
    const base = String(k.codUrl).trim().replace(/\/+$/, '');
    const snap = await phoneSnapshot();
    await phoneImages(base, k.codKey, snap);
    // Degisiklik yoksa en fazla 10 dakikada bir gonder (sunucu yazma kotasini korur)
    const h = crypto.createHash('md5').update(JSON.stringify({ ...snap, sonKontrol: 0, sonrakiKontrol: 0 })).digest('hex');
    if (h === phoneHash && Date.now() - phoneLast < 10 * 60000) return;
    const r = await fetch(`${base}/api/durum`, { method: 'POST', headers: { Authorization: 'Bearer ' + k.codKey, 'Content-Type': 'application/json' }, body: JSON.stringify(snap) });
    phoneLast = Date.now();
    if (r.ok) phoneHash = h;
    else if (Date.now() - (phonePush.errAt || 0) > 3600e3) { phonePush.errAt = Date.now(); log('warn', `Telefon durumu gönderilemedi (HTTP ${r.status}).`); }
  } catch (e) { phoneLast = Date.now(); if (Date.now() - (phonePush.errAt || 0) > 3600e3) { phonePush.errAt = Date.now(); log('warn', 'Telefon durumu gönderilemedi: ' + e.message); } }
  finally { phoneBusy = false; }
}
setInterval(() => phoneSoon(0), 5 * 60000);
setTimeout(() => phoneSoon(0), 40000);
ipcMain.handle('phone-link', async () => {
  const k = config.data.kargo || {};
  if (!k.codUrl || !k.codKey) return { error: 'Önce Tercihler › Kargo’da etiket sunucusu ve anahtarı girilmeli.' };
  try {
    const r = await fetch(`${String(k.codUrl).trim().replace(/\/+$/, '')}/api/durum-baglanti`, { headers: { Authorization: 'Bearer ' + k.codKey, Accept: 'application/json' } });
    if (r.status === 404) return { error: 'Etiket sunucusu henüz güncellenmemiş (telefon sayfası yok).' };
    if (!r.ok) return { error: `Sunucu yanıtı: HTTP ${r.status}` };
    const j = await r.json();
    phonePush().catch(() => {});
    const qr = await require('qrcode').toDataURL(j.url, { margin: 1, width: 360, errorCorrectionLevel: 'M' });
    return { url: j.url, qr, store: j.depo, enabled: (config.data.phone || {}).enabled !== false };
  } catch (e) { return { error: e.message }; }
});
ipcMain.handle('phone-enable', (_e, on) => { config.set({ phone: { ...(config.data.phone || {}), enabled: !!on } }); if (on) phoneSoon(0); return true; });

// ---------- Kargo fisleri ----------
let kargoCache = null; // { at, data }
let lastKargo = null;  // son okunan liste: fis penceresi yeni listeyi beklemeden bundan acilir
const shopAdminOrder = (gid) => {
  const id = String(gid || '').replace(/\D/g, '');
  const store = String(config.data.shop || '').replace(/\.myshopify\.com.*$/, '').replace(/^https?:\/\//, '');
  return id && store ? `https://admin.shopify.com/store/${store}/orders/${id}` : null;
};
// ---------- Geliver bakiyesi: Geliver panelinden (Ödemeler sayfasi) ----------
// Geliver'in API anahtari bakiye okumaya izin vermiyor; panelde gorunen bakiyeyi programin kendi
// Geliver oturumuyla (bir kez giris yapilir, hatirlanir) gizli pencerede okuruz.
const GELIVER_PART = 'persist:geliver';
let gelWeb = { at: 0, value: null, busy: null };
function parseTL(t) {
  let x = String(t).replace(/\s/g, '');
  if (x.includes(',') && x.includes('.')) x = x.replace(/\./g, '').replace(',', '.');
  else if (x.includes(',')) x = x.replace(',', '.');
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}
const BAL_JS = `(() => { const t = document.body ? document.body.innerText : ''; const m = t.match(/Bakiye\s*\n?\s*(-?[\d.,]+)\s*₺/); return { url: location.href, m: m ? m[1] : null }; })()`;
const isLoginUrl = (u) => /login|giris|signin|register|auth/i.test(new URL(u || 'https://x/').pathname);
function geliverWebBalance(force) {
  if (!force && gelWeb.value != null && Date.now() - gelWeb.at < 3 * 60000) return Promise.resolve(gelWeb.value);
  if (gelWeb.busy) return gelWeb.busy;
  gelWeb.busy = (async () => {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { partition: GELIVER_PART, sandbox: true } });
    try {
      w.loadURL('https://app.geliver.io/payment').catch(() => {});
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const r = await w.webContents.executeJavaScript(BAL_JS).catch(() => null);
        if (r && r.m != null) { const n = parseTL(r.m); if (n != null) { gelWeb = { at: Date.now(), value: n, busy: null }; return n; } }
        if (r && i > 3 && isLoginUrl(r.url)) { const e = new Error('Bakiyeyi görmek için programda bir kez Geliver\'e giriş yapın.'); e.login = true; throw e; }
      }
      throw new Error('Geliver ödeme sayfasında bakiye bulunamadı');
    } finally { if (!w.isDestroyed()) w.destroy(); gelWeb.busy = null; }
  })();
  return gelWeb.busy;
}
// Geliver'e giris penceresi (oturum programda saklanir); giris yapilinca bakiye okunur ve pencere kapanir
let gelLoginWin = null;
ipcMain.handle('geliver-login', () => {
  if (gelLoginWin && !gelLoginWin.isDestroyed()) { gelLoginWin.focus(); return true; }
  gelLoginWin = new BrowserWindow({ width: 1100, height: 820, parent: win, title: 'Geliver\'e giriş — Tuhalf Print', icon: ICON, autoHideMenuBar: true, backgroundColor: '#ffffff', webPreferences: { partition: GELIVER_PART, sandbox: true } });
  nativeEditMenu(gelLoginWin);
  gelLoginWin.loadURL('https://app.geliver.io/payment').catch(() => {});
  const timer = setInterval(async () => {
    if (!gelLoginWin || gelLoginWin.isDestroyed()) return clearInterval(timer);
    const r = await gelLoginWin.webContents.executeJavaScript(BAL_JS).catch(() => null);
    if (r && r.m != null && !isLoginUrl(r.url)) {
      clearInterval(timer);
      const n = parseTL(r.m);
      if (n != null) gelWeb = { at: Date.now(), value: n, busy: null };
      log('ok', `Geliver oturumu açıldı; bakiye ${n != null ? n.toLocaleString('tr-TR', { minimumFractionDigits: 2 }) + ' ₺' : 'okundu'}.`);
      setTimeout(() => { if (gelLoginWin && !gelLoginWin.isDestroyed()) gelLoginWin.close(); }, 800);
    }
  }, 1500);
  gelLoginWin.on('closed', () => { clearInterval(timer); gelLoginWin = null; kargoCache = null; if (bal.at) bal.at = 1; send('kargo-updated'); });
  return true;
});
let lastBalErr = 0;
// Bakiye arka planda okunur (Geliver panelini acmak 5-25 sn surebilir); kargo listesi onu beklemez
let bal = { at: 0, value: null, error: null, login: false, busy: false };
function refreshBalance(k, orgId) {
  if (bal.busy) return; bal.busy = true;
  (async () => {
    const before = JSON.stringify([bal.value, bal.error, bal.login]);
    try { bal.value = await K.geliverBalance(k.geliverToken, fetch, orgId); bal.error = null; bal.login = false; }
    catch {
      // API anahtari bakiyeye izin vermiyor: Geliver panelinden (programin kendi Geliver oturumuyla) oku
      try { bal.value = await geliverWebBalance(); bal.error = null; bal.login = false; }
      catch (e) { bal.value = null; bal.error = e.message; bal.login = !!e.login; }
    }
    bal.at = Date.now(); bal.busy = false;
    if (bal.error && !bal.login && Date.now() - lastBalErr > 30 * 60000) { lastBalErr = Date.now(); log('warn', 'Geliver bakiyesi okunamadı: ' + bal.error); }
    for (const c of [kargoCache, lastKargo]) if (c) putBalance(c.data);
    if (before !== JSON.stringify([bal.value, bal.error, bal.login])) send('kargo-updated');
  })().catch(() => { bal.busy = false; });
}
function putBalance(out) { out.balance = bal.value; out.balanceError = bal.error; out.balanceLogin = bal.login; out.balancePending = !bal.at; out.balanceAt = bal.at; }
const GELIVER_ORG = '60cdea33-45e2-4715-a87f-7ecd3b57bc0d';   // tuhalf Geliver organizasyonu
// ---------- Shopify'dan silinmis siparislerin Geliver gonderileri ----------
// Siparis Shopify'dan silinse de Geliver'deki gonderisi durur (adres hatasi, teklif bekliyor). Kurallar kargo.js
// pruneGone'da; burada yalnizca kararlar saklanir ve Shopify sorulari baglanir.
const goneShip = new Map();   // Geliver gonderi kimligi -> { at, no }
let dropGoneErr = false;      // ayiklama hatasi bir kez yazilir
const dropGone = (out) => K.pruneGone({
  out, pay: state.data.pay || {}, verdicts: goneShip,
  presenceFn: (gids) => fetchOrderPresence(config.data, gids), byNameFn: refreshPay,
  onNew: (r) => (r.kind === 'offer'
    ? log('info', `#${r.no} Shopify'da silinmiş: Geliver'deki gönderisi kargo listesinden ve adres hatalarından çıkarıldı.`)
    : log('warn', `#${r.no} Shopify'da silinmiş ama kargosu alınmış: göndermeyin, Geliver'deki gönderiyi iptal edin.`)),
});
async function loadKargo(force) {
  if (!force && kargoCache && Date.now() - kargoCache.at < 60000) return kargoCache.data;
  const k = config.data.kargo || {};
  const printed = state.data.labelsPrinted || {};
  const pay = state.data.pay || {};
  const out = { cod: [], geliver: [], errors: [], codError: null, geliverError: null, codTest: false, at: Date.now() };
  // En az 14 gun: gonderilmemis eski bir siparis listeden dusmesin
  const days = Math.min(60, Math.max(14, Number(k.days) || 14));
  const [g, c] = await Promise.allSettled([K.geliverShipments(k.geliverToken, days), K.codOrders(k, days)]);
  // Bakiye: Geliver panelinin kullandigi organizasyon bakiyesi (organizasyon kimligi gonderilerden ya da ayardan)
  const orgId = (g.status === 'fulfilled' && (g.value.find((x) => x.owner) || {}).owner) || k.geliverOrgId || GELIVER_ORG;
  putBalance(out);
  if (k.geliverToken && Date.now() - bal.at > 3 * 60000) refreshBalance(k, orgId);
  out.avgCost = Number(k.avgCost) || 167.19;   // HepsiJet ortalama kargo (KDV dahil)
  out.lowBalance = Number(k.lowBalance) || 500;
  // Kapida odeme
  const codNos = new Set();
  if (c.status === 'fulfilled') {
    out.codTest = c.value.test;
    for (const o of c.value.orders) {
      codNos.add(Number(o.no));
      const row = { ...o, printedAt: printed['cod:' + o.no] || null, printedBy: (state.data.labelsBy || {})['cod:' + o.no] || '', packedAt: (state.data.packed || {})[Number(o.no)] || null, admin: shopAdminOrder(o.id) };
      out.cod.push(row);
      if (o.sorun && !o.etiketli) out.errors.push({ source: 'cod', gid: o.id, tagged: !!o.kontrolEtiketi, no: o.no, name: o.ad, address: o.adres, city: [o.sehir, o.il].filter(Boolean).join(' / '), error: o.sorun, link: row.admin, at: o.tarih });
    }
  } else out.codError = c.reason.message;
  // Geliver (kapida odeme siparisleri DHL'e gider, burada gosterilmez)
  if (g.status === 'fulfilled') {
    for (const s of g.value) {
      const p = s.no ? pay[s.no] : null;
      const cod = codNos.has(s.no) || (p && (p.gateways || []).concat(p.shipping || '').some((x) => /cash on delivery|\bcod\b|kap[ıi]da/i.test(x))) || /KAPIDA/i.test(s.service || '');
      if (cod) continue;
      const row = { ...s, kind: K.geliverKind(s), printedAt: printed['geliver:' + s.id] || null, printedBy: (state.data.labelsBy || {})['geliver:' + s.id] || '', packedAt: (s.no && (state.data.packed || {})[Number(s.no)]) || null, shipped: isShipped(s.no), admin: shopAdminOrder(s.gid) };
      out.geliver.push(row);
      const err = K.geliverAddressError(s);
      if (err && row.kind !== 'done') out.errors.push({ source: 'geliver', id: s.id, gid: s.gid, no: s.no, name: s.name, address: s.address, city: [s.district, s.city].filter(Boolean).join(' / '), error: err, phone: s.phone || '', link: row.admin, geliver: true, at: s.createdAt, row: s });
    }
  } else out.geliverError = g.reason.message;
  // Teklif bekleyen Geliver gonderileri: odeme durumu (havalesi gelmemis siparise kargo alinmasin)
  const noPay = out.geliver.filter((r) => r.kind === 'offer' && r.no && !goneShip.has(r.id) && (!pay[r.no] || Date.now() - pay[r.no].at > 10 * 60000)).map((r) => r.no);
  if (noPay.length) await refreshPay(noPay);
  // Shopify'dan silinmis (ya da iptal edilmis) siparisler: gonderisi listeden / adres hatalarindan cikar
  // (Bu adimdaki beklenmeyen bir hata kargo listesini dusurmez: liste eskisi gibi, ayiklanmadan gosterilir.)
  if (g.status === 'fulfilled') { try { await dropGone(out); } catch (e) { if (!dropGoneErr) { dropGoneErr = true; log('warn', 'Silinen siparişler ayıklanamadı: ' + e.message); } } }
  const offerRows = out.geliver.filter((r) => r.kind === 'offer' && r.no);
  // Liste cevabinda teklifler eksik gelebilir: odemesi alinmis olanlarin tekliflerini tek tek oku
  const needOffer = offerRows.filter((r) => !r.hepsijet).slice(0, 25);
  await Promise.all(needOffer.map(async (r) => {
    try { const d = await K.geliverShipment(k.geliverToken, r.id); if (d.hepsijet) { r.hepsijet = d.hepsijet; r.price = r.price || d.hepsijet.total; r.provider = r.provider || d.hepsijet.provider; } } catch { /* */ }
  }));
  const pay2 = state.data.pay || {};
  for (const r of out.geliver) {
    const p = r.no ? pay2[r.no] : null;
    r.pay = p ? { financial: p.financial || '', paid: p.financial === 'PAID', hold: holdReason(p), gateways: p.gateways || [] } : null;
  }
  // Geliver adres hatalari: Shopify'daki guncel adres duzeltilmis mi? (Geliver adresi kendiliginden guncellemez)
  const gErr = out.errors.filter((e) => e.geliver && e.gid);
  if (gErr.length) {
    let addrs = {};
    try { addrs = await fetchOrderAddresses(config.data, gErr.map((e) => e.gid)); } catch { addrs = {}; }
    const missing = gErr.filter((e) => !addrs[String(e.gid).replace(/\D/g, '')]).map((e) => e.gid);
    if (missing.length) { try { Object.assign(addrs, await K.codAddresses(k, missing)); } catch { /* */ } }
    for (const e of gErr) {
      const a = addrs[String(e.gid).replace(/\D/g, '')];
      if (!a) { e.shopNote = 'Shopify adresi okunamadı'; continue; }
      e.shopAddr = a;
      e.shopText = [[a.address1, a.address2].filter(Boolean).join(' '), [a.city, a.province].filter(Boolean).join(' / ')].filter(Boolean).join(' — ');
      e.canSync = K.addressChanged(e.row, a);
    }
  }
  for (const e of out.errors) delete e.row;
  out.errors.sort((a, b) => (b.no || 0) - (a.no || 0));
  kargoCache = lastKargo = { at: Date.now(), data: out };
  // Adres hatalari: adresi hatali siparisin tasarimi basilmaz (bu adimdaki beklenmeyen bir hata kargo listesini dusurmez)
  let addrChanged = false;
  try { addrChanged = syncAddrErr(out, c.status === 'fulfilled', g.status === 'fulfilled'); } catch (e) { log('warn', 'Adres hataları işlenemedi: ' + e.message); }
  if (syncLabeled(out, c.status === 'fulfilled', g.status === 'fulfilled') || addrChanged) send('refresh');
  if (addrChanged) send('kargo-updated');   // ekrandaki kargo listesi de (sayfa kartlarindaki rozetler) yenilensin
  return out;
}

// 100x100 etiketi secili yaziciya sessizce basar. src: { html } ya da { url }
// Bir HTML'i yaziciya gonderir (gizli pencere). silent=false: Windows yazdirma penceresi acilir.
async function printHtml(html, { printer, wMm = 100, hMm = 100, silent = true }) {
  const w = new BrowserWindow({ show: false, width: 500, height: 500, useContentSize: true, webPreferences: { sandbox: true, javascript: true } });
  const tmp = path.join(app.getPath('temp'), `tuhalf-etiket-${Date.now()}.html`);
  try {
    fs.writeFileSync(tmp, html);
    await w.loadFile(tmp);
    await w.webContents.executeJavaScript(`Promise.all([...document.images].map((i) => i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; }))).then(() => document.fonts ? document.fonts.ready : 1).then(() => true)`).catch(() => true);
    await new Promise((r) => setTimeout(r, 300));
    await new Promise((resolve, reject) => {
      w.webContents.print({
        silent, printBackground: true, deviceName: printer || undefined,
        pageSize: Math.abs(wMm - 210) < 0.01 && Math.abs(hMm - 297) < 0.01 ? 'A4' : { width: Math.round(wMm * 1000), height: Math.round(hMm * 1000) }, margins: { marginType: 'none' },
      }, (ok, reason) => (ok ? resolve() : reject(new Error(reason === 'cancelled' ? 'İptal edildi' : reason || 'Yazdırılamadı'))));
    });
  } finally { if (!w.isDestroyed()) w.destroy(); setTimeout(() => fs.rm(tmp, () => {}), 60000); }
}
function markLabels(keys) {
  syncShared();
  const printed = { ...(state.data.labelsPrinted || {}) };
  const off = { ...(state.data.labelsOff || {}) };
  const now = Date.now();
  for (const k of keys) { printed[k] = now; delete off[k]; }
  state.data.labelsOff = off;
  for (const k of Object.keys(printed)) if (now - printed[k] > 90 * 864e5) delete printed[k];
  state.data.labelsPrinted = printed; state.save();
  syncShared();
  setRowsPrinted(keys, now);
}
// Eldeki kargo listesinde fislerin "yazdirildi" bilgisini gunceller (liste yeniden okunana kadar ekran ve dizilim dogru kalsin)
const labelKey = (r) => (r.id && r.provider !== undefined ? 'geliver:' + r.id : 'cod:' + r.no);
function setRowsPrinted(keys, at) {
  const seen = (kargoCache || lastKargo || {}).data;
  if (!seen) return;
  for (const r of [...seen.cod, ...seen.geliver]) if (keys.includes(labelKey(r))) r.printedAt = at;
  if (syncLabeled(seen)) send('refresh');
}

// Shopify'da duzeltilen adresi Geliver gonderisine aktar
ipcMain.handle('cod-addr-ok', async (_e, gid) => {
  try { await K.codAddressOk(config.data.kargo || {}, gid); log('info', 'Adres kontrol işareti kaldırıldı, adres yeniden denetleniyor.'); return { ok: true }; }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle('geliver-sync', async (_e, shipmentId) => {
  const k = config.data.kargo || {};
  try {
    const data = await loadKargo(false);
    const e = data.errors.find((x) => x.id === shipmentId);
    if (!e || !e.shopAddr) return { error: 'Shopify adresi bulunamadı; Yenile deyip tekrar deneyin.' };
    const r = await K.toGeliverAddress(k.geliverToken, e.shopAddr, undefined, (e.row && e.row.phone) || e.phone || '');
    if (r.error) return { error: r.error };
    const A = r.address;
    const ok = await ask({
      type: r.note ? 'warning' : 'question', title: `#${e.no} adresini Geliver'e aktar`, noLink: true, defaultId: 1, cancelId: 0,
      buttons: ['İptal', 'Geliver\'e aktar'],
      message: `Geliver'deki gönderiye şu adres yazılacak:`,
      detail: `${A.name}\n${[A.address1, A.address2].filter(Boolean).join(' ')}\n${A.districtName} / ${A.cityName}${A.zip ? '  ' + A.zip : ''}\n${A.phone}${r.note ? '\n\n⚠ ' + r.note : ''}`,
    });
    if (ok.response !== 1) return { canceled: true };
    const upd = await K.updateGeliverAddress(k.geliverToken, shipmentId, r.address);
    log('ok', `#${e.no} adresi Geliver'e aktarıldı: ${r.address.districtName} / ${r.address.cityName}`);
    kargoCache = null;
    return { ok: true, address: r.address, after: upd };
  } catch (err) { log('error', `Geliver adresi güncellenemedi: ${err.message}`); return { error: err.message }; }
});
ipcMain.handle('kargo', async (_e, force) => {
  try { return await loadKargo(force); } catch (e) { return { error: e.message }; }
});
ipcMain.handle('printers', async () => {
  try { return (await win.webContents.getPrintersAsync()).map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: p.isDefault })); } catch { return []; }
});
const tl = (n) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺';
// ---------- Kargo fisleri: once onizleme penceresi, sonra secilen yaziciya baski ----------
function testLabelHtml() {
  const bars = Array.from({ length: 46 }, (_, i) => `<i style="width:${[1, 2, 3, 1, 2][i % 5] * 0.35}mm"></i>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:100mm 100mm;margin:0}*{box-sizing:border-box;margin:0}html,body{width:100mm;height:100mm}
body{font-family:Arial,sans-serif;padding:1mm}.f{height:100%;padding:3mm;border:0.6mm solid #000;display:flex;flex-direction:column;gap:2.5mm}
h1{font-size:9mm;text-align:center;border:0.8mm solid #000;padding:1.5mm}.r{display:flex;justify-content:space-between;font-size:3.6mm}
.box{border:0.4mm solid #000;padding:2mm;font-size:3.8mm;line-height:1.35}.bc{display:flex;gap:0.35mm;height:16mm;justify-content:center}
.bc i{display:block;background:#000;height:100%}.s{font-size:3mm;text-align:center}.c{display:flex;justify-content:space-between;font-size:2.6mm}
</style></head><body><div class="f"><h1>DENEME FİŞİ</h1>
<div class="r"><b>Tuhalf Print</b><span>${new Date().toLocaleString('tr-TR')}</span></div>
<div class="box"><b>ALICI:</b> Örnek Müşteri<br>Örnek Mah. Deneme Sok. No:1<br>Kadıköy / İstanbul</div>
<div class="bc">${bars}</div><div class="s">Yazıcı: ${'${YAZICI}'}</div>
<div class="c"><span>◤ sol üst</span><span>100 × 100 mm</span><span>sağ üst ◥</span></div></div></body></html>`;
  return html;
}
// Geliver fisi: varsayilan "Dinamik etiket" (100x100); alinamazsa kargo firmasinin standart PDF'i
async function geliverItem(r, title) {
  const key = 'geliver:' + r.id;
  if ((config.data.kargo || {}).geliverLabel !== 'standart' && r.labelUrl) {
    try { return { key, title, pdf: await labelPdf(r.labelUrl), exact: true }; }
    catch (e) { log('warn', `${title}: dinamik etiket alınamadı, standart etiket kullanılıyor (${e.message}).`); }
  }
  if (!r.pdfUrl) throw new Error('Geliver bu gönderi için etiket vermedi (etiket satın alınmamış olabilir)');
  return { key, title, pdf: await fetchPdf(r.pdfUrl) };
}
// Fis penceresi icin liste: elde varsa beklemeden kullanilir, yoksa sunuculardan okunur
async function labelData(kind, ids) {
  const c = kargoCache || lastKargo;
  if (c && Date.now() - c.at < 30 * 60000) {
    const rows = kind === 'geliver' ? c.data.geliver : c.data.cod;
    if (ids.length && ids.every((id) => rows.some((r) => r.id === id && (kind !== 'geliver' || r.labelUrl || r.pdfUrl)))) return c.data;
  }
  return loadKargo(true);
}
let labelWin = null, labelJob = null;
// Fis penceresinin olcusu: ust satir (yazici + kagit secimi + dugmeler) tek satira sigsin; kucuk ekranda ekrandan tasmasin
function labelWinSize() {
  let sw = 1120, sh = 820;
  try { const a = screen.getPrimaryDisplay().workAreaSize; sw = a.width; sh = a.height; } catch { /* */ }
  return { width: Math.max(760, Math.min(1120, sw)), height: Math.max(560, Math.min(820, sh)) };
}
function openLabelWindow(job) {
  labelJob = job;
  if (labelWin && !labelWin.isDestroyed()) { labelWin.webContents.reload(); labelWin.show(); labelWin.focus(); return; }
  labelWin = new BrowserWindow({
    ...labelWinSize(), minWidth: 760, minHeight: 560, backgroundColor: '#16171b', title: 'Kargo fişleri — önizleme', icon: ICON, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'renderer', 'labels-preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  labelWin.loadFile(path.join(__dirname, '..', 'renderer', 'labels.html'));
  labelWin.on('closed', () => { labelWin = null; labelJob = null; });
}
async function fetchPdf(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`etiket indirilemedi (HTTP ${r.status})`);
  return Buffer.from(await r.arrayBuffer()).toString('base64');
}
ipcMain.handle('labels-open', async (_e, kind, ids = []) => {
  const k = config.data.kargo || {};
  try {
    if (kind === 'test') { openLabelWindow({ kind, title: 'Deneme fişi', items: [{ key: null, title: 'Deneme fişi', html: testLabelHtml() }], errors: [], note: 'Kargo firmasına hiçbir şey gönderilmedi.' }); return { ok: true }; }
    // Bekleyen A4 etiket sayfasi: sayfadaki fisler gorulur, yarim sayfa yazdirilir, fis cikarilir, son sayfa yeniden yazdirilir
    if (kind === 'sheet') { openLabelWindow({ kind, title: 'A4 etiket sayfası', items: [], errors: [] }); return { ok: true }; }
    const data = await labelData(kind, ids);
    // Sorunlu siparislerin fisi uyarmadan yazdirilmaz (sunucu yavassa son bilinen liste kullanilir)
    await Promise.race([syncSorunlu(false).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    const pool = kind === 'geliver' ? data.geliver : data.cod;
    const bad = pool.filter((r) => ids.includes(r.id) && sorunluOf(r.no));
    if (bad.length) {
      const c = await ask({
        type: 'warning', title: 'Sorunlu sipariş', noLink: true, defaultId: 0, cancelId: 0,
        buttons: bad.length < ids.length ? ['İptal', 'Sorunluları çıkar, diğerlerini yazdır', 'Yine de hepsini yazdır'] : ['İptal', 'Yine de yazdır'],
        message: `${bad.map((r) => '#' + r.no).join(', ')} sorunlu olarak işaretli. Müşteri değişiklik istemiş olabilir; fişi şimdi basmayın.`,
        detail: bad.map((r) => `#${r.no}: ${sorunluOf(r.no).not || 'not yok'}${sorunluOf(r.no).by ? ' (' + sorunluOf(r.no).by + ')' : ''}`).join('\n'),
      });
      if (c.response === 0) return { canceled: true };
      if (bad.length < ids.length && c.response === 1) ids = ids.filter((id) => !bad.some((r) => r.id === id));
    }
    if (kind === 'geliver') {
      const rows = data.geliver.filter((r) => ids.includes(r.id));
      if (!rows.length) return { error: 'Gönderi listede bulunamadı. Listeyi yenileyip tekrar deneyin.' };
      openLabelWindow((async () => {
        const items = [], errors = [];
        await Promise.all(rows.map(async (r) => {
          const title = `#${r.no || '?'} ${r.name || ''}`.trim();
          try { items.push(await geliverItem(r, title)); } catch (e) { errors.push(`${title}: ${e.message}`); }
        }));
        items.sort((a, b) => a.title.localeCompare(b.title, 'tr', { numeric: true }));
        return { kind, title: `Geliver · ${items.length} fiş`, items, errors };
      })());
      return { ok: true };
    }
    if (kind === 'cod') {
      const rows = data.cod.filter((r) => ids.includes(r.id));
      const yeni = rows.filter((r) => !r.etiketli);
      if (yeni.length && !data.codTest) {
        const c = await ask({
          type: 'question', title: 'DHL kaydı', noLink: true, defaultId: 1, cancelId: 0, buttons: ['İptal', 'Kaydet ve fişleri göster'],
          message: `${yeni.length} sipariş DHL'e yeni kargo olarak kaydedilecek.`,
          detail: `${yeni.map((r) => '#' + r.no).join(', ')}\n\nDHL'e daha önce kaydedilmiş siparişlerin fişi yeni kayıt açmadan tekrar gösterilir.`,
        });
        if (c.response !== 1) return { canceled: true };
      }
      openLabelWindow((async () => {
        const title = 'Kapıda ödeme (DHL)';
        try {
          const r = await K.codLabels(k, ids);
          kargoCache = null;
          for (const c of lastKargo ? lastKargo.data.cod : []) if ((r.etiketler || []).some((n) => Number(n) === Number(c.no)) && !r.deneme) c.etiketli = true;
          for (const [n, m] of r.hatalar || []) log('warn', `${n} etiketi hazırlanamadı: ${m}`);
          const errors = (r.hatalar || []).map(([n, m]) => `${n}: ${m}`);
          send('kargo-updated');
          if (!r.html || !(r.etiketler || []).length) return { kind, title, items: [], errors: errors.length ? errors : ['Etiket hazırlanamadı.'] };
          return { kind, title: `${title} · ${r.etiketler.length} fiş`, items: [{ keys: r.etiketler.map((no) => 'cod:' + no), title: r.etiketler.map((n) => '#' + n).join(', '), html: r.html, count: r.etiketler.length }], errors, note: r.deneme ? 'DENEME modu: fişler “ÖRNEK” yazılı, DHL\'e kaydedilmedi.' : '' };
        } catch (e) { log('error', 'Kargo fişleri hazırlanamadı: ' + e.message); return { kind, title, items: [], errors: [e.message] }; }
      })());
      return { ok: true };
    }
    return { error: 'Bilinmeyen fiş türü' };
  } catch (e) { log('error', 'Kargo fişleri hazırlanamadı: ' + e.message); return { error: e.message }; }
});
// Geliver: HepsiJet teklifini kabul edip etiketi satin al (bakiyeden duser) — her seferinde onay sorulur
// Satin alma oncesi kontrol (tek ve toplu alimda ortak): durum, Shopify odemesi, HepsiJet teklifi
async function buyCheck(k, id, payFresh, seen) {
  const s = await K.geliverShipment(k.geliverToken, id);
  const title = `#${s.no || '?'} ${s.name || ''}`.trim();
  if (!['CREATED', 'GOT_OFFERS', 'FAILED'].includes(s.status)) return { title, error: `etiket zaten alınmış ya da gönderi kapanmış (${s.statusText})` };
  // seen: Shopify'in az once numarayla aramada dondurdugu siparisler. Donmeyen siparis silinmistir: kargo alinmaz
  if (goneShip.has(s.id) || (seen && s.no && !seen.has(s.no))) return { title, error: 'Shopify\'da bulunamadı (sipariş silinmiş olabilir)' };
  const p = s.no ? (payFresh || state.data.pay || {})[s.no] : null;
  if (!p) return { title, error: 'Shopify ödeme durumu okunamadı' };
  const hold = holdReason(p);
  if (hold) return { title, error: hold };
  if (p.financial !== 'PAID') return { title, error: `ödeme “Ödendi” değil (${p.financial || 'bilinmiyor'})` };
  if (!s.hepsijet) return { title, error: 'HepsiJet teklifi yok' };
  return { title, s, o: s.hepsijet };
}
// Satin almadan once guncel bakiye (okunamazsa null: alim yine yapilabilir, yalnizca "yetersiz bakiye" on kontrolu atlanir)
async function balanceNow(k) {
  try { return await K.geliverBalance(k.geliverToken); }
  catch { try { return await geliverWebBalance(true); } catch { return null; } }
}
// Satin alma SONRASI kayitlar: bakiye onbellegi, alim gunlugu, ekran yenileme. Bu noktada para dusmus, etiket alinmistir;
// buradaki hicbir hata alimi "yapilamadi" gibi gosteremez. O yuzden hata disari cikmaz, yalnizca gunluge yazilir.
function afterBuy(list) {
  try {
    kargoCache = null; gelWeb.at = 0; bal.at = 1;
    if (list.length) {
      state.data.purchases = (state.data.purchases || []).filter((x) => Date.now() - x.at < 40 * 864e5).concat(list.map((x) => ({ at: Date.now(), no: x.no, total: x.total })));
      state.save();
    }
  } catch (e) { try { log('warn', 'Satın alma kaydı yazılamadı (alım yapıldı): ' + e.message); } catch { /* */ } }
  for (const x of list) { try { log('ok', `${x.title} HepsiJet etiketi satın alındı (${tl(x.total)}).`); } catch { /* */ } }
  try { send('kargo-updated'); } catch { /* */ }
}
// Toplu: odemesi alinmis tum secili gonderileri tek onayla HepsiJet ile al
ipcMain.handle('geliver-buy-bulk', async (_e, ids) => {
  const k = config.data.kargo || {};
  try {
    const nos = [];
    const pre = await Promise.all((ids || []).map((id) => K.geliverShipment(k.geliverToken, id).then((s) => { if (s.no) nos.push(s.no); return null; }).catch(() => null)));
    void pre;
    const seen = await refreshPay(nos);
    const checks = [];
    for (const id of ids || []) { try { checks.push({ id, ...(await buyCheck(k, id, undefined, seen)) }); } catch (e) { checks.push({ id, title: id, error: e.message }); } }
    const ok = checks.filter((c) => !c.error), bad = checks.filter((c) => c.error);
    if (!ok.length) return { error: 'Satın alınabilecek gönderi yok: ' + bad.map((b) => `${b.title} (${b.error})`).join(', ') };
    const total = ok.reduce((a, c) => a + c.o.total, 0);
    const bakiye = await balanceNow(k);
    if (bakiye != null && bakiye < total) return { error: `Geliver bakiyesi yetersiz: ${tl(bakiye)} (gereken ${tl(total)}). Bakiye ekleyin.` };
    const c = await ask({
      type: 'question', title: 'Toplu HepsiJet alımı', noLink: true, defaultId: 1, cancelId: 0, buttons: ['İptal', `${ok.length} etiketi satın al · ${tl(total)}`],
      message: `${ok.length} gönderi için HepsiJet kargo etiketi satın alınacak.`,
      detail: ok.map((x) => `${x.title} — ${tl(x.o.total)}`).join('\n') + `\n\nToplam: ${tl(total)} (Geliver bakiyesinden düşer)` + (bakiye != null ? `\nBakiye: ${tl(bakiye)} → ${tl(bakiye - total)}` : '') + (bad.length ? `\n\nAlınmayacak (${bad.length}):\n` + bad.map((b) => `${b.title} — ${b.error}`).join('\n') : ''),
    });
    if (c.response !== 1) return { canceled: true };
    const bought = [], failed = [], done = [];
    for (const x of ok) {
      try { await K.geliverBuy(k.geliverToken, x.o.id); }
      catch (e) { failed.push(`${x.title}: ${e.message}`); log('error', `${x.title} satın alınamadı: ${e.message}`); continue; }
      bought.push(x.s.id); done.push({ no: x.s.no, total: x.o.total, title: x.title });
    }
    afterBuy(done);
    return { ok: true, bought, failed, total: ok.filter((x) => bought.includes(x.s.id)).reduce((a, x) => a + x.o.total, 0), skipped: bad.map((b) => `${b.title} (${b.error})`) };
  } catch (e) { log('error', 'Toplu satın alma: ' + e.message); return { error: e.message }; }
});
ipcMain.handle('geliver-buy', async (_e, id) => {
  const k = config.data.kargo || {};
  try {
    const s = await K.geliverShipment(k.geliverToken, id);
    const title = `#${s.no || '?'} ${s.name || ''}`.trim();
    if (!['CREATED', 'GOT_OFFERS', 'FAILED'].includes(s.status)) {
      // Kargo zaten alinmis (ornegin az once alindi ama ekran yenilenmedi): ikinci kez alinmaz, fisi yazdirilabilir
      if (K.geliverKind(s) === 'ready' || ['OFFER_ACCEPTED', 'TRACKING_CODE_CREATED', 'LABEL_PRINTED'].includes(s.status)) {
        kargoCache = null;
        return { ok: true, already: true, id: s.id, pdfUrl: s.pdfUrl, total: 0 };
      }
      return { error: `${title}: gönderi kapanmış (${s.statusText}); kargo satın alınmadı.` };
    }
    // Shopify'dan silinmis siparise kargo alinmaz (eski odeme bilgisi "odendi" gosterse bile)
    const seen = s.no ? await refreshPay([s.no]) : null;
    if (goneShip.has(s.id) || (seen && !seen.has(s.no))) return { error: `${title}: Shopify'da bulunamadı (sipariş silinmiş olabilir). Kargo satın alınmadı.` };
    const p = s.no ? (state.data.pay || {})[s.no] : null;
    if (!p) return { error: `${title}: Shopify ödeme durumu okunamadı; satın alma yapılmadı.` };
    const hold = holdReason(p);
    if (hold) return { error: `${title}: ${hold}. Ödeme gelmeden kargo satın alınmaz.` };
    if (p.financial !== 'PAID') return { error: `${title}: Shopify'da ödeme “Ödendi” değil (${p.financial || 'bilinmiyor'}). Kargo satın alınmadı.` };
    const o = s.hepsijet;
    if (!o) return { error: `${title}: Geliver'de HepsiJet teklifi yok. Gönderiyi Geliver'de açıp teklif alın.` };
    const bakiye = await balanceNow(k);
    if (bakiye != null && bakiye < o.total) return { error: `Geliver bakiyesi yetersiz: ${tl(bakiye)} (gereken ${tl(o.total)}). Bakiye ekleyin.` };
    const c = await ask({
      type: 'question', title: 'HepsiJet ile satın al', noLink: true, defaultId: 1, cancelId: 0, buttons: ['İptal', `Satın al · ${tl(o.total)}`],
      message: `${title} için HepsiJet kargo etiketi satın alınacak.`,
      detail: `Tutar: ${tl(o.total)} (Geliver bakiyesinden düşer)${bakiye != null ? `\nBakiye: ${tl(bakiye)} → ${tl(bakiye - o.total)}` : ''}\nAlıcı: ${s.name} — ${[s.district, s.city].filter(Boolean).join(' / ')}\nÖdeme: Shopify'da ödendi ✓`,
    });
    if (c.response !== 1) return { canceled: true };
    const after = await K.geliverBuy(k.geliverToken, o.id);
    afterBuy([{ no: s.no, total: o.total, title }]);
    return { ok: true, id: s.id, pdfUrl: after && after.pdfUrl, total: o.total };
  } catch (e) { log('error', 'Geliver satın alma: ' + e.message); return { error: e.message }; }
});
// Paketleme ekrani fisi onizleme penceresi acmadan yazdirir: ayni pencere gizli acilir, fisi kayitli etiket yazicisina
// gonderip kapanir. Yazdirilamazsa pencere gorunur olur; personel yaziciyi secip elle yazdirir.
const autoJobs = new Map();   // webContents.id -> { job, finish }
function autoPrintJob(job, printer) {
  // onceki denemeden acik kalmis "yazdirilamadi" penceresi varsa kapat (pencereler birikmesin)
  if (labelWinAuto && !labelWinAuto.isDestroyed()) labelWinAuto.destroy();
  return new Promise((resolve) => {
    const w = new BrowserWindow({
      show: false, ...labelWinSize(), minWidth: 760, minHeight: 560, backgroundColor: '#16171b', title: 'Kargo fişi — yazdırılamadı', icon: ICON, autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, '..', 'renderer', 'labels-preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    const id = w.webContents.id;
    let done = false;
    const finish = (r) => {
      if (done) return; done = true; clearTimeout(tm); autoJobs.delete(id);
      if (r && r.ok) { if (!w.isDestroyed()) w.destroy(); }
      else if (!w.isDestroyed()) { labelWinAuto = w; w.show(); w.focus(); }
      resolve(r || { error: 'Fiş yazdırılamadı' });
    };
    const tm = setTimeout(() => finish({ error: 'Fiş 45 saniyede yazdırılamadı. Açılan pencereden yazıcıyı seçip elle yazdırın.' }), 45000);
    autoJobs.set(id, { job: { ...job, auto: true, autoPrinter: printer }, finish });
    w.on('closed', () => { if (labelWinAuto === w) labelWinAuto = null; finish({ error: 'Fiş penceresi kapandı' }); });
    w.loadFile(path.join(__dirname, '..', 'renderer', 'labels.html')).catch((e) => finish({ error: e.message }));
  });
}
let labelWinAuto = null;
ipcMain.handle('labels-job', async (e) => { const a = autoJobs.get(e.sender.id); return a ? a.job : await labelJob; });
ipcMain.handle('labels-auto-done', (e, r) => { const a = autoJobs.get(e.sender.id); if (a) a.finish(r || {}); return true; });
ipcMain.handle('labels-printers', async (e) => {
  let list = [];
  try { list = await e.sender.getPrintersAsync(); } catch { /* */ }
  const k = config.data.kargo || {};
  const names = list.map((p) => p.name);
  const pick = (k.printer && names.includes(k.printer) && k.printer)
    || (list.find((p) => /zj|9210|zjiang|termal|thermal|etiket|label|xprinter|barkod/i.test(p.name + ' ' + (p.displayName || ''))) || {}).name
    || (list.find((p) => p.isDefault) || {}).name || '';
  return { list: list.map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: p.isDefault })), selected: pick, paper: k.paper || '100', sheet: a4.info(true) };
});
// ---- A4 etiket kagidi (6'li): bekleyen sayfa ----
// "Yazdır" fisi hemen yazdirmaz; bekleyen sayfanin siradaki gozune ekler (a4sayfa.js). Sayfa dolunca (6 fis) kendiliginden
// yazdirilir; flush: yarim sayfa da simdi yazdirilir. Eklenen fis "yazdirildi" olarak isaretlenir (listelerde yeniden
// istenmesin); sayfadan cikarilirsa isaret geri alinir. Isler sirayla yurur: ayni anda gelen iki fis ayni goze dusmez.
let a4Chain = Promise.resolve();
const a4Lock = (fn) => { const p = a4Chain.then(fn, fn); a4Chain = p.catch(() => {}); return p; };
// Bekleyen sayfa degisince butun pencereler haberdar edilir (ust seritteki gosterge, acik fis pencereleri)
function a4Notify() {
  const brief = a4.info(false);
  for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.send('a4-sheet', brief); } catch { /* */ } }
}
const a4Html = (items) => EtiketSayfa.sheetHtml(items.map((i) => i.src), { pos: 0, dx: (config.data.kargo || {}).a4dx, dy: (config.data.kargo || {}).a4dy });
// Donus: { added, replaced, first (ilk eklenen fisin sayfadaki sirasi, 0'dan), total (yazdirmadan onceki fis sayisi), printed, sheets, count (sayfada kalan), printError }
function a4Submit({ entries = [], flush = false, printer = '', silent = true }) {
  return a4Lock(async () => {
    const r = a4.add(entries);
    if (!r.added && !r.replaced && (entries.length || !flush)) throw new Error('Sayfaya eklenecek fiş yok');
    const keys = [...new Set(entries.flatMap((e) => (Array.isArray(e && e.keys) ? e.keys : [])).filter((k) => typeof k === 'string' && k))];
    if (keys.length) markLabels(keys);
    const out = { added: r.added, replaced: r.replaced, first: r.index.length ? Math.min(...r.index) : -1, total: a4.count(), printed: 0, sheets: 0, count: a4.count(), printError: '' };
    const batch = a4.batch(flush);
    if (flush && !batch.length) throw new Error('Sayfada fiş yok');
    if (batch.length) {
      try {
        await printHtml(a4Html(batch), { printer, wMm: 210, hMm: 297, silent });
        out.printed = a4.done(batch.map((i) => i.id)); out.sheets = Math.ceil(batch.length / A4_CAP);
        log('ok', `A4 etiket sayfası yazıcıya gönderildi: ${out.printed} fiş${out.sheets > 1 ? ', ' + out.sheets + ' sayfa' : ''} (${printer || 'varsayılan yazıcı'})`);
      } catch (e) {
        // fisler sayfada kalir: yazici duzelince "Sayfayı şimdi yazdır" ya da siradaki fisle yeniden denenir
        out.printError = e.message;
        log(e.message === 'İptal edildi' ? 'warn' : 'error', `A4 etiket sayfası yazdırılamadı (${printer || 'varsayılan'}): ${e.message}. Fişler sayfada duruyor.`);
      }
    }
    out.count = a4.count();
    a4Notify();
    return out;
  });
}
ipcMain.handle('labels-sheet', () => a4.info(true));
// Bir fisi bekleyen sayfadan cikarir: yazdirildi isareti geri alinir, siparis listelerde yeniden "fişi yazdırılmadı" gorunur
ipcMain.handle('labels-sheet-remove', (_e, id) => a4Lock(async () => {
  const it = a4.remove(id);
  if (it && it.keys.length) { unmarkLabels(it.keys); send('kargo-updated'); }
  if (it) log('ok', `A4 etiket sayfasından çıkarıldı: ${it.title || 'fiş'}`);
  a4Notify();
  return a4.info(true);
}));
// Son yazdirilan sayfa(lar) yeniden yazdirilir (kagit sikisti, sayfa ters kondu); bekleyen sayfa degismez
ipcMain.handle('labels-sheet-reprint', (_e, o) => a4Lock(async () => {
  const items = a4.last(), printer = String((o && o.printer) || '');
  if (!items.length) return { error: 'Yeniden yazdırılacak sayfa yok' };
  try {
    await printHtml(a4Html(items), { printer, wMm: 210, hMm: 297, silent: !(o && o.silent === false) });
    log('ok', `Son A4 etiket sayfası yeniden yazıcıya gönderildi: ${items.length} fiş (${printer || 'varsayılan yazıcı'})`);
    return { ok: true, count: items.length };
  } catch (e) { log('error', `Son A4 etiket sayfası yazdırılamadı (${printer || 'varsayılan'}): ${e.message}`); return { error: e.message }; }
}));
// Hazir HTML fis (kapida odeme, deneme fisi, renk kartlari) A4 sayfaya yerlesebilsin diye PDF'e cevrilir; pencere sayfalari resme cevirir
ipcMain.handle('labels-html-pdf', async (_e, o) => {
  try {
    const printer = String((o && o.printer) || '');
    let html = String((o && o.html) || '').replace(/\$\{YAZICI\}/g, printer.replace(/[<>&]/g, '') || 'Varsayılan yazıcı');
    // Etiket sunucusunun "N siparişin etiketi hazırlanamadı" bilgi sayfasi (section.hata) etiket gozu harcamasin: uyari pencerede zaten yazar
    const gizle = '<style>section.hata{display:none!important}</style>';
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, gizle + '</head>') : gizle + html;
    return { pdf: await htmlPdf(html, { dir: app.getPath('temp') }) };
  } catch (e) { log('warn', 'Fiş A4 etiket sayfasına yerleştirilemedi: ' + e.message); return { error: e.message }; }
});
// Hizalama sayfasi: alti gozun cercevesi duz A4 kagida yazdirilir (kaydirma ayari bununla bulunur); siradaki gozu degistirmez
ipcMain.handle('labels-align', async (_e, o) => {
  const k = config.data.kargo || {};
  o = o || {};
  const printer = o.printer !== undefined ? String(o.printer || '') : (k.printer || '');
  try {
    await printHtml(EtiketSayfa.alignHtml({ dx: o.dx !== undefined ? o.dx : k.a4dx, dy: o.dy !== undefined ? o.dy : k.a4dy }), { printer, wMm: 210, hMm: 297, silent: true });
    log('ok', `A4 etiket kâğıdı hizalama sayfası yazıcıya gönderildi (${printer || 'varsayılan yazıcı'})`);
    return { ok: true, printer };
  } catch (e) { log('error', `Hizalama sayfası yazdırılamadı (${printer || 'varsayılan'}): ${e.message}`); return { error: e.message }; }
});
ipcMain.handle('labels-print', async (_e, o) => {
  const printer = o.printer || '';
  const html = String(o.html || '').replace(/\$\{YAZICI\}/g, printer.replace(/[<>&]/g, '') || 'Varsayılan yazıcı');
  try {
    // A4 etiket kagidi: fis bekleyen sayfaya eklenir; sayfa dolunca (ya da o.flush ile) yazdirilir
    const sheet = o.paper === 'a4x6' ? await a4Submit({ entries: Array.isArray(o.entries) ? o.entries : [], flush: !!o.flush, printer, silent: o.silent !== false }) : null;
    if (!sheet) await printHtml(html, { printer, wMm: o.wMm || 100, hMm: o.hMm || 100, silent: o.silent !== false });
    config.set({ kargo: { ...(config.data.kargo || {}), printer, ...(['100', 'own', 'a4x6'].includes(o.paper) ? { paper: o.paper } : {}) } });
    send('label-prefs', { printer: config.data.kargo.printer || '', paper: config.data.kargo.paper || '100' });   // Tercihler'deki kutular guncel kalsin
    if (!sheet && o.keys && o.keys.length) markLabels(o.keys);
    if (!sheet) log('ok', `${o.count || 1} kargo fişi yazıcıya gönderildi (${printer || 'varsayılan yazıcı'})`);
    else if (sheet.added || sheet.replaced) log('ok', `${sheet.added + sheet.replaced} kargo fişi A4 etiket sayfasına eklendi (${Math.min(sheet.total, A4_CAP)}/${A4_CAP})` + (sheet.replaced ? ' · sayfada zaten olan fiş yenilendi' : ''));
    send('kargo-updated');
    return sheet ? { ok: true, a4: sheet, sheet: a4.info(true) } : { ok: true };
  } catch (e) { log('error', `Kargo fişi yazdırılamadı (${printer || 'varsayılan'}): ${e.message}`); return { error: e.message }; }
});
ipcMain.handle('label-mark', (_e, keys, on) => {
  if (on) markLabels(keys);
  else unmarkLabels(keys);
  return true;
});
// Yazdirildi isaretini geri alir (diger bilgisayarlarla paylasilir)
function unmarkLabels(keys) {
  syncShared();
  const p = { ...(state.data.labelsPrinted || {}) }; const off = { ...(state.data.labelsOff || {}) };
  for (const k of keys) { delete p[k]; off[k] = Date.now(); }
  state.data.labelsPrinted = p; state.data.labelsOff = off; state.save(); syncShared(); setRowsPrinted(keys, null); kargoCache = null;
}
ipcMain.handle('open-url', (_e, u) => { if (/^https:\/\//.test(String(u))) shell.openExternal(u); return true; });

// ---------------- Trendyol ----------------
// Trendyol, Teeinblue ile konusmaz: musterinin istedigi isim / numara siparisten sonra mesajla gelir. Personel bunlari
// "Trendyol" ekranina yazar; baski dosyasini Teeinblue uretir (deneme baskisi), dosya BASKI klasorune iner ve diger
// siparisler gibi dizilir, basilir, paketlenir. Kargo barkodu Trendyol panelinden yazdirilir.
// Kayitlar ortak durum dosyasinda tutulur (trendyol.js): hangi bilgisayarda yazildiysa digerleri de gorur.
const tibToken = () => String(((config.data.trendyol || {}).tibToken) || '').trim();
const tibUrl = () => String(((config.data.trendyol || {}).tibUrl) || '').trim();
// Teeinblue istekleri programin Chromium ag altyapisiyla (Electron net) gider, Node'un fetch'iyle degil: 1.23.1'de Node
// istegi Teeinblue'nun guvenlik duvarinda (Cloudflare) kesildi, ayni agdaki tarayicinin istegi gecti. Ayri ve kalici
// olmayan bir oturum kullanilir (programin diger oturumlariyla cerez paylasmaz, diske yazmaz); kimlik Electron'un kendi
// kimligidir (userAgent: null), yonlendirme izlenmez.
const tibFetch = (url, init) => session.fromPartition('teeinblue').fetch(url, init);
const tibOpts = (extra) => ({ version: app.getVersion(), fetchImpl: tibFetch, userAgent: null, ...extra });
const tibOn = () => !!tibToken();
let tibClient = null, tibKey = '';
const tibCache = new Map();   // anahtar -> { at, p }
function tib() {
  const t = tibToken();
  if (!t) throw new Tib.TeeinblueError('Teeinblue bağlı değil. Tercihler › Trendyol bölümüne Teeinblue token’ını girin.', 'token-yok');
  const key = t + '\n' + tibUrl();
  if (!tibClient || tibKey !== key) { tibClient = Tib.createClient({ token: t, url: tibUrl() }, tibOpts()); tibKey = key; tibCache.clear(); }
  return tibClient;
}
function tibCached(key, ttl, fn) {
  const c = tibCache.get(key);
  if (c && Date.now() - c.at < ttl) return c.p;
  const p = Promise.resolve().then(fn);
  tibCache.set(key, { at: Date.now(), p });
  p.catch(() => { const x = tibCache.get(key); if (x && x.p === p) tibCache.delete(key); });
  return p;
}
const tyErr = (e) => (e instanceof Tib.TeeinblueError ? Tib.hint(e) : 'İşlem yapılamadı: ' + String((e && e.message) || e).slice(0, 200));
// Bagli magaza okunamazsa urun listesi yine gelir (ad ile arama calisir); yalnizca Trendyol stok kodundan urun bulunamaz
const tyInstance = () => tibCached('magaza', 6 * 3600e3, () => Tib.storeInstance(tib(), shopHost(config.data.shop || '')));
let tyInstWarn = 0;
const tyCampaigns = () => tibCached('urunler', 15 * 60000, async () => Tib.campaigns(tib(), await tyInstance().catch((e) => {
  if (Date.now() - tyInstWarn > 30 * 60000) { tyInstWarn = Date.now(); log('warn', 'Trendyol: Teeinblue’ya bağlı mağaza okunamadı; stok koduyla ürün bulunamaz, ürün adıyla aranır. ' + tyErr(e)); }
  return 0;
})));
const tyCampaign = (cid) => tibCached('urun:' + Number(cid), 10 * 60000, () => Tib.campaign(tib(), cid, config.data.colorWords));
const tyForm = (aid) => tibCached('form:' + Number(aid), 10 * 60000, () => Tib.form(tib(), aid));

// Kaydi gunceller (once diger bilgisayarlarin degisikligi alinir). fn(kaydin kopyasi | null) -> yeni kayit | null (degisiklik yok)
function tyUpdate(no, fn) {
  no = Number(no);
  syncShared();
  const cur = tyAny(no);
  const next = fn(cur ? JSON.parse(JSON.stringify(cur)) : null);
  if (!next) return cur;
  next.at = Math.max(Date.now(), cur && cur.at ? cur.at + 1 : 0);
  state.data.trendyol = { ...tyAll(), [no]: next };
  state.save(); syncShared();
  packListCache = null;
  return next;
}
// Siparisin yereldeki tasarim dosyalari (not karti haric): siradaki ve dizilmis
function tyLocal(no, groups) {
  const out = [], root = downloadDir();
  if (!groups && (!root || !fs.existsSync(root))) return out;
  for (const g of groups || F.listOrders(root, 120)) for (const f of g.files) {
    if (!f.info || f.info.order !== Number(no)) continue;
    out.push({ stem: f.name.replace(/\.[^.]+$/, '').replace(/-Kopya\d+$/, ''), name: f.name, path: f.path, status: f.status, mtime: f.mtime });
  }
  return out;
}

// ---------- Teeinblue isleri ----------
const tyStarting = new Set();
// Tasarimi henuz baslatilmamis urunler icin Teeinblue'da baski isi acar (her is gunluk sinirdan 1 kullanir)
async function tyStart(no) {
  no = Number(no);
  const rec = tyOf(no);
  if (!rec || !tibOn()) return;
  for (const it of rec.items) {
    const key = `${no}:${it.id}:${it.sig}`;
    if (Ty.designState(it) !== 'yok' || tyStarting.has(key)) continue;
    tyStarting.add(key);
    let res = null, err = '';
    try { res = await Tib.startDesign(tib(), { campaignId: it.cid, variantId: it.vid, artworkId: it.aid, templateId: it.tid, values: it.values }); }
    catch (e) { err = tyErr(e); }
    finally { tyStarting.delete(key); }
    tyUpdate(no, (cur) => {
      const x = cur && !cur.del && cur.items.find((y) => y.id === it.id);
      if (!x || x.sig !== it.sig) return null;   // bu arada yeniden duzeltilmis
      Object.assign(x, { did: res ? res.id : '', dsig: x.sig, dstat: res ? 'bekliyor' : 'hata', derr: err, durl: '', dat: Date.now() });
      return cur;
    });
    if (!res) { log('warn', `Trendyol #${no}: baskı dosyası başlatılamadı. ${err}`); notify(`Trendyol #${no}`, 'Baskı dosyası başlatılamadı: ' + err); }
  }
}
// Bekleyen islerin sonucunu sorar. true: bir sey degisti. Teeinblue'ya ulasilamazsa tyNet artar (izleme araligi acilir).
let tyNet = 0, tyAuthWarn = 0;
async function tyPoll() {
  if (!tibOn()) return false;
  let changed = false, asked = 0, failed = 0;
  try {
    for (const rec of Object.values(tyAll())) {
      if (!rec || rec.del) continue;
      for (const it of rec.items || []) {
        if (Ty.designState(it) !== 'bekliyor' || !it.did) continue;
        // Kaydi yazan bilgisayar sorar; o kapaliysa 5 dakika sonra token'i olan diger bilgisayar devralir
        if (rec.by !== stationName() && Date.now() - (it.dat || 0) < 5 * 60000) continue;
        let d;
        asked++;
        try { d = await Tib.design(tib(), it.did); }
        catch (e) {
          failed++;
          if (e.code !== 'yetki' && e.code !== 'adres' && e.code !== 'engel') continue;   // ag hatasi: sonraki turda
          if (Date.now() - tyAuthWarn > 30 * 60000) { tyAuthWarn = Date.now(); log('warn', e.code === 'adres' || e.code === 'engel' ? 'Trendyol: bekleyen baskı dosyaları alınamıyor. ' + tyErr(e) : 'Trendyol: Teeinblue token’ı kabul edilmedi; bekleyen baskı dosyaları alınamıyor. Tercihler › Trendyol bölümünden token’ı yenileyin.'); }
          failed = asked = 99; return changed;
        }
        if (d.status === 'bekliyor' && Date.now() - (it.dat || 0) < 80 * 60000) continue;
        const ok = d.status === 'hazir' && /^https:\/\//i.test(d.designs[0].url);
        const err = ok ? '' : d.status === 'bekliyor' ? 'Teeinblue baskı dosyasını 80 dakikada bitirmedi.' : d.error || 'Teeinblue baskı dosyasını üretemedi.';
        tyUpdate(rec.no, (cur) => {
          const x = cur && !cur.del && cur.items.find((y) => y.id === it.id);
          if (!x || x.did !== it.did || x.dstat !== 'bekliyor') return null;
          Object.assign(x, ok ? { dstat: 'hazir', derr: '', durl: d.designs[0].url, dw: d.designs[0].w, dh: d.designs[0].h } : { dstat: 'hata', derr: err, durl: '' });
          return cur;
        });
        changed = true;
        if (ok) { tyDirty.add(rec.no); if (d.designs.length > 1) log('warn', `Trendyol #${rec.no}: Teeinblue ${d.designs.length} baskı dosyası üretti; ilki kullanıldı.`); }
        else { log('warn', `Trendyol #${rec.no}: baskı dosyası üretilemedi. ${err}`); notify(`Trendyol #${rec.no}`, 'Baskı dosyası üretilemedi: ' + err); }
      }
    }
    return changed;
  } finally { tyNet = asked && failed === asked ? Math.min(tyNet + 1, 6) : 0; }
}

// ---------- Dosyalar: kayit ile BASKI klasorunu esitle ----------
const tyDirty = new Set();    // dosyalarina bakilacak siparisler
const tyLeft = new Map();     // no -> sayfaya dizilmis oldugu icin kaldirilamayan eski dosya sayisi (sayfa bozulunca yeniden bakilir)
const tyWarned = new Set();   // ayni dosya icin uyari bir kez yazilir
const tyDlErr = new Map();    // no -> son indirme hatasi (ekranda gosterilir)
const tyFail = new Map();     // no -> { n, at }: ust uste basarisiz indirme (araligi acarak yeniden denenir)
const tyFailed = (no, e) => { const f = tyFail.get(no) || { n: 0, at: 0 }; tyFail.set(no, { n: f.n + 1, at: Date.now() }); tyDlErr.set(no, String((e && e.message) || e).slice(0, 160)); };
const tyOk = (no) => { tyFail.delete(no); tyDlErr.delete(no); };
const tyWaits = (no) => { const f = tyFail.get(no); return !!f && f.n >= 2 && Date.now() - f.at < Math.min(10 * 60000, 15000 * 2 ** f.n); };
async function tySync(no) {
  no = Number(no);
  const root = downloadDir(), rec0 = tyAny(no);
  if (!root || !rec0) return true;
  if (!fs.existsSync(root)) return false;   // klasore su an ulasilamiyor (ag surucusu): sonraki turda
  // Dosyayi indirme yapan bilgisayar ya da kaydi yazan bilgisayar indirir (klasor ortak: kilit ayni dosyanin iki kez inmesini onler)
  if ((config.data.roles || {}).download === false && rec0.by !== stationName()) return true;
  if (!Ty.filePlan(rec0, tyLocal(no)).length) { tyLeft.delete(no); return true; }
  if (purging || status.job) return false;   // sayfa hazirlaniyor: sonraki turda
  if (!Shared.lock(root, 'sayfa-hazirlama', stationName()).ok) return false;
  const got = new Map();   // urun kimligi -> { stem, sig }: bu turda dosyasi yerine konan urunler
  let left = 0, fresh = false;
  purging = true;
  try {
    syncShared();
    const rec = tyAny(no), local = tyLocal(no);
    const acts = Ty.filePlan(rec, local);   // kilit alindiktan sonraki durum (baska bilgisayar indirmis olabilir)
    const sheets = F.listSheets(root), printed = state.data.printed || {};
    const arranged = { ...(state.data.arranged || {}) }, before = JSON.stringify(arranged);
    const onSheets = (name) => { const on = sheets.filter((s) => ((s.meta && s.meta.items) || []).some((i) => i.fileName === name)); return { todo: on.filter((s) => !printed[s.path]).map((s) => s.name), done: on.filter((s) => printed[s.path]).map((s) => s.name) }; };
    const warn = (key, title, msg) => { if (tyWarned.has(key)) return; tyWarned.add(key); log('warn', `${title}. ${msg}`); notify(title, msg); };
    for (const a of acts) {
      if (a.op === 'download') {
        try {
          const it = rec.items[a.i], sub = F.sizeDirName(it.size), day = path.join(root, F.orderDayFolderName(rec.createdAt));
          await fetchDesign({ url: a.url, dir: sub ? path.join(day, sub) : day, stem: a.stem, trash });
          got.set(a.id, { stem: a.stem, sig: a.sig }); tyOk(no);
        } catch (e) { tyFailed(no, e); }
      } else if (a.op === 'replace') {
        // Ayni adla eski tasarim duruyor (duzeltme): yenisi tam inmeden eskisine dokunulmaz. Dizilmis ama basilmamis sayfadaysa
        // dosya yerinde degisir (sayfa "tasarimi guncellendi" diye basilmaz, yeniden dizilir); basilmissa yeniden siraya girer.
        const fs1 = local.filter((x) => x.stem === a.stem), f = fs1.find((x) => x.status === 'pending') || fs1.sort((x, y) => y.mtime - x.mtime)[0];
        const { todo, done } = onSheets(f.name);
        try {
          const changed = await replaceDesign({ order: no, stem: a.stem, url: a.url, local: { name: f.name, path: f.path, mtime: f.mtime, done: f.status === 'arranged' } }, { trash, requeue: !todo.length });
          if (changed && f.status === 'arranged' && !todo.length) delete arranged[f.name];
          got.set(a.id, { stem: a.stem, sig: a.sig }); tyOk(no);
          if (changed) {
            fresh = true;
            if (todo.length) warn(`${f.name}|${a.sig}|t`, `Trendyol #${no} düzeltildi`, `${todo.join(', ')} sayfasında eski hali duruyor: o sayfayı basmayın, “Baskı al” ekranından yeniden dizin.`);
            else if (done.length) warn(`${f.name}|${a.sig}|d`, `Trendyol #${no} düzeltildi`, `Eski hali ${done.join(', ')} ile basılmıştı: o baskıyı ayırın. Yenisi dizilecek tasarımlara eklendi.`);
          }
        } catch (e) { tyFailed(no, e); }
      } else if (a.op === 'remove') {
        if (a.status === 'pending') { try { await trash(a.path); delete arranged[a.name]; } catch { left++; } continue; }
        // Sayfaya dizilmis dosya yerinde kalir (sayfanin kaydi bozulmasin); personel uyarilir
        const { todo, done } = onSheets(a.name);
        if (todo.length) left++;
        const what = !rec || rec.del ? 'silindi' : 'değiştirildi';
        if (todo.length) warn(`${a.name}|${todo.join()}`, `Trendyol #${no} ${what}`, `Eski baskı dosyası ${todo.join(', ')} sayfasında duruyor: o sayfayı basmayın, “Baskı al” ekranından yeniden dizin.`);
        else if (done.length) warn(`${a.name}|d`, `Trendyol #${no} ${what}`, `Eski hali ${done.join(', ')} ile basılmıştı: o baskıyı ayırın.`);
      }
    }
    if (fresh) state.data.refreshed = { ...(state.data.refreshed || {}), [no]: Date.now() };
    if (JSON.stringify(arranged) !== before) { state.data.arranged = arranged; state.data.arrangedAt = Date.now(); }
    state.save();
    // Dosyasi yerine konan urunler kayda islenir (kilit birakilmadan: diger bilgisayar ayni dosyayi yeniden indirmesin)
    if (got.size) {
      const r = tyUpdate(no, (cur) => {
        if (!cur || cur.del) return null;
        let ch = false;
        for (const it of cur.items) { const g = got.get(it.id); if (g && (it.fstem !== g.stem || it.fsig !== g.sig)) { it.fstem = g.stem; it.fsig = g.sig; ch = true; } }
        return ch ? cur : null;
      });
      if (r && !r.del && !Ty.stale(r)) {
        log('ok', `Trendyol #${no}: baskı dosyası hazır${r.name ? ' (' + r.name + ')' : ''}. Dizilecek tasarımlara eklendi.`);
        notify(`Trendyol #${no} hazır`, `Baskı dosyası indi${r.name ? ' (' + r.name + ')' : ''}; dizilecek tasarımlara eklendi.`);
      }
    } else syncShared();
  } finally { purging = false; Shared.unlock(root, 'sayfa-hazirlama', stationName()); }
  if (left) tyLeft.set(no, left); else tyLeft.delete(no);
  packListCache = null;
  send('refresh');
  const rest = Ty.filePlan(tyAny(no), tyLocal(no));
  return !rest.some((a) => a.op !== 'remove' || a.status === 'pending');   // geriye yalnizca dizilmis eski dosya kaldiysa is bitmistir (tyLeft izler)
}

// ---------- Izleme: bekleyen isler ve dosyalar ----------
let tyTimer = null, tyBusy = false, tySlow = 0;
function tyWork() {
  if (tyDirty.size) return 'hizli';
  let mine = false;
  for (const r of Object.values(tyAll())) if (r && !r.del) for (const it of r.items || []) { const s = Ty.designState(it); if (s === 'bekliyor' || (s === 'yok' && r.by === stationName())) mine = true; }
  return mine && tibOn() ? 'hizli' : tyLeft.size ? 'yavas' : '';
}
function tyArm(ms) {
  clearTimeout(tyTimer); tyTimer = null;
  const w = tyWork();
  if (!w) return;
  // Teeinblue'ya ulasilamiyorsa aralik acilir: 15 sn, 30 sn, 1 dk ... en cok 5 dk
  tyTimer = setTimeout(tyTick, ms != null ? ms : w === 'hizli' ? Math.min(5 * 60000, 15000 * 2 ** (tyDirty.size ? 0 : tyNet)) : 60000);
}
const tyKick = () => tyArm(400);
async function tyTick() {
  if (tyBusy) return;
  tyBusy = true;
  try {
    // yarida kalmis kayit (program kapanmis): bu bilgisayarin yazdigi, isi hic baslamamis urunler
    for (const r of Object.values(tyAll())) if (r && !r.del && r.by === stationName() && (r.items || []).some((it) => Ty.designState(it) === 'yok')) await tyStart(r.no);
    if (await tyPoll()) send('refresh');
    // sayfaya dizilmis eski dosyasi kalanlara dakikada bir bakilir (sayfa yeniden dizildiyse dosya kaldirilir)
    if (tyLeft.size && Date.now() - tySlow > 55000) { tySlow = Date.now(); for (const no of tyLeft.keys()) tyDirty.add(no); }
    for (const no of [...tyDirty]) {
      if (tyWaits(no)) continue;
      let ok = false;
      try { ok = await tySync(no); }
      catch (e) { if (!tyFail.has(no)) log('warn', `Trendyol #${no}: dosyalar düzenlenemedi (${e.message}); yeniden denenecek.`); tyFailed(no, e); }   // araligi acarak yeniden denenir
      if (ok) tyDirty.delete(no);
    }
  } catch (e) { log('warn', 'Trendyol işleri izlenemedi: ' + e.message); }
  finally { tyBusy = false; tyArm(); }
}
// Baska bilgisayarda degisen kayitlarin dosyalarina da bakilir
function tyMark(before, after) {
  let any = false;
  for (const [k, r] of Object.entries(after || {})) if (!before || !before[k] || before[k].at !== r.at) { tyDirty.add(Number(k)); any = true; }
  if (any) tyArm(tyBusy ? undefined : 1500);
}

// ---------- Ekran ----------
async function tyRows() {
  const root = downloadDir(), exists = !!root && fs.existsSync(root);
  const recs = Object.values(tyAll()).filter((r) => r && !r.del).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 300);
  const groups = exists && recs.length ? F.listOrders(root, 120) : [];
  const idx = exists && recs.length ? F.sheetIndex(root, state.data.printed) : new Map();
  const rows = recs.map((rec) => {
    const local = tyLocal(rec.no, groups), stems = Ty.stemsOf(rec);
    const items = rec.items.map((it, i) => {
      const fs1 = local.filter((x) => x.stem === stems[i]);
      const f = fs1.find((x) => x.status === 'pending') || fs1.sort((a, b) => b.mtime - a.mtime)[0] || null;
      const sh = f ? idx.get(f.name) || [] : [];
      const ds = Ty.designState(it), given = Ty.delivered(it, stems[i]);
      const printed = !!f && given && f.status === 'arranged' && sh.length > 0 && sh.every((x) => x.printedAt);
      // bekliyor: Teeinblue hazirliyor · iniyor: dosya indiriliyor · sirada: dizilecek · dizildi: sayfada, basilmadi · basildi
      // yok: dosyasi yerine konmustu, klasorde artik yok (kendiliginden yeniden inmez)
      const state1 = ds === 'hata' ? 'hata' : ds !== 'hazir' ? 'bekliyor' : !given ? 'iniyor' : !f ? 'yok' : f.status === 'pending' ? 'sirada' : printed ? 'basildi' : 'dizildi';
      return { id: it.id, cname: it.cname, size: it.size, sizeLabel: it.sizeLabel || it.size, frame: Paket.frameOf(it.color), qty: it.qty, tname: it.tname, lines: it.lines || [],
        state: state1, error: ds === 'hata' ? it.derr || 'Baskı dosyası üretilemedi.' : state1 === 'iniyor' ? tyDlErr.get(rec.no) || '' : '', since: it.dat || rec.at, old: !!f && !given,
        sheets: sh.map((x) => x.sheet), file: f ? f.path : '', fileName: f ? f.name : '' };
    });
    // bos: musterinin yazdiklari tasarima girilmemis (bkz. Ty.unfilled). Paketlenmis kayitta yapilacak bir sey kalmadigi
    // icin isaretlenmez; tekrar baskiya alinmissa yine isaretlenir (dizilmesi bekletilir).
    return { no: rec.no, name: rec.name, msg: rec.msg, createdAt: rec.createdAt, at: rec.at, by: rec.by, packed: packedOf(rec.no), tekrar: !!tekrarAt(rec.no), sorunlu: !!sorunluOf(rec.no), labelAt: (state.data.labelsPrinted || {})['trendyol:' + rec.no] || 0, bos: Ty.unfilled(rec) && (!packedOf(rec.no) || !!tekrarAt(rec.no)), items };
  });
  await thumbAll(rows.flatMap((r) => r.items).filter((x) => x.file), (x) => x.file);
  return rows;
}
ipcMain.handle('ty-list', async (_e, force) => {
  // Trendyol'dan gelenler arka planda yenilenir; ekran en fazla 2,5 saniye bekler (yavas baglantida eldeki liste gosterilir)
  await Promise.race([tyInboxRefresh(!!force).catch(() => {}), new Promise((r) => setTimeout(r, force ? 12000 : 2500))]);
  const inbox = { orders: tyPending(), at: tyInbox.at, error: tyInbox.error, hidden: tyHiddenNow().length };
  try { return { on: tibOn(), api: tyApiOn(), inbox, rows: await tyRows() }; } catch (e) { return { on: tibOn(), api: tyApiOn(), inbox, rows: [], error: e.message }; }
});
ipcMain.handle('ty-products', async (_e, q) => {
  try {
    const all = await tyCampaigns();
    const sku = Ty.parseSku(q);
    if (sku) { const c = all.find((x) => x.id === sku.cid); if (c) return { list: [c], sku, total: all.length }; }
    // Trendyol siparisindeki stok kodu ya da barkod: urun, ebat ve cerceve dogrudan bulunur
    const code = Ty.parseTyCode(q);
    if (code) {
      const c = Ty.campaignOfCode(all, code);
      if (!c) return { list: [], total: all.length, note: 'Bu stok kodunun ürünü Teeinblue’da bulunamadı. Ürünü adıyla arayın.' };
      let v = null;
      try { v = Ty.variantOfCode((await tyCampaign(c.id)).variants, code); } catch { /* urun secilir; ebat ve cerceve elle */ }
      return { list: [c], sku: { cid: c.id, vid: v ? v.id : null, size: code.size }, total: all.length };
    }
    return { list: Ty.search(all, q, 8), total: all.length };
  } catch (e) { return { error: tyErr(e), list: [] }; }
});
ipcMain.handle('ty-product', async (_e, cid) => {
  try {
    const c = await tyCampaign(cid);
    const variants = c.variants.filter((v) => /^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/.test(v.size)).map((v) => ({ ...v, frame: Paket.frameOf(v.color) }));
    if (!variants.length) return { error: 'Bu ürünün Teeinblue’da ebat / çerçeve seçeneği yok.' };
    if (c.artworks.length !== 1) return { error: c.artworks.length ? 'Bu üründe birden fazla tasarım var; bu ekrandan hazırlanamıyor.' : 'Bu ürüne Teeinblue’da tasarım bağlanmamış.' };
    return { id: c.id, name: c.name, variants, aid: c.artworks[0], form: await tyForm(c.artworks[0]) };
  } catch (e) { return { error: tyErr(e) }; }
});
ipcMain.handle('ty-visible', async (_e, o) => { try { return { visible: await Tib.visibility(tib(), o.aid, o.tid, o.values) }; } catch (e) { return { error: tyErr(e) }; } });
ipcMain.handle('ty-get', (_e, no) => { const r = tyOf(no); return r ? { rec: { no: r.no, name: r.name, msg: r.msg, items: r.items.map((it) => ({ id: it.id, cid: it.cid, cname: it.cname, vid: it.vid, tid: it.tid, values: it.values, qty: it.qty })) }, packed: !!packedOf(r.no) } : { error: 'Bu kayıt bulunamadı (silinmiş olabilir).' }; });
let tySaving = false;
ipcMain.handle('ty-save', async (_e, input) => {
  if (tySaving) return { error: 'Önceki kayıt işleniyor; birkaç saniye sonra yeniden deneyin.' };
  tySaving = true;
  try {
    const no = Ty.parseNo(input && input.no);
    if (!no) return { error: `Trendyol sipariş numarası ${Ty.NO_MIN}-${Ty.NO_MAX} rakamdır. Numarayı Trendyol panelindeki siparişten kopyalayın.`, field: 'no' };
    if (!tibOn()) return { error: 'Teeinblue bağlı değil. Tercihler › Trendyol bölümüne Teeinblue token’ını girin.' };
    const root = downloadDir();
    if (!root) return { error: 'İndirme klasörü ayarlanmamış (Tercihler).' };
    syncShared();
    const old = tyAny(no);
    if (old && !old.del && !input.edit) return { error: `Bu numarayla kayıt var${old.name ? ' (' + old.name + ')' : ''}. Listede “Düzelt”e basın.`, field: 'no', exists: true };
    if (input.edit && (!old || old.del)) return { error: 'Bu kayıt silinmiş; pencereyi kapatıp yeniden ekleyin.' };
    // Urunler Teeinblue'daki guncel haliyle dogrulanir (ebat, cerceve, alanlar)
    const items = [];
    for (const x of (input.items || [])) {
      const c = await tyCampaign(x.cid);
      const v = c.variants.find((y) => y.id === Number(x.vid));
      if (!v) return { error: `“${c.name}” için ebat ve çerçeve seçin.` };
      if (c.artworks.length !== 1) return { error: `“${c.name}” bu ekrandan hazırlanamıyor (Teeinblue’da tek tasarımı olmalı).` };
      const form = await tyForm(c.artworks[0]);
      const t = form.templates.find((y) => y.id === String(x.tid)) || (form.templates.length === 1 ? form.templates[0] : null);
      if (!t) return { error: `“${c.name}” için “${form.selector.label}” seçin.` };
      if (t.blocked.length) return { error: `“${c.name}” bu ekrandan hazırlanamıyor: ${t.blocked.join(', ')} gerekiyor.` };
      const shown = Array.isArray(x.shown) ? new Set(x.shown.map(String)) : null;
      const values = {}, lines = [];
      for (const f of t.fields) {
        if (shown ? !shown.has(f.id) : !f.visible) continue;   // kosullu alan gizliyse gonderilmez
        const raw = (x.values || {})[f.id];
        if (f.type === 'toggle') { values[f.id] = !!raw; if (raw) lines.push([f.label, 'Evet']); continue; }
        const val = String(raw == null ? '' : raw).trim();
        if (f.type === 'select') {
          const o = f.options.find((y) => y.value === val);
          if (!o) { if (f.required || val) return { error: `“${f.label}” için listeden seçim yapın.` }; continue; }
          values[f.id] = o.value; lines.push([f.label, o.name]); continue;
        }
        if (!val && f.required) return { error: `“${f.label}” boş bırakılamaz.` };
        if (val.length > 300) return { error: `“${f.label}” çok uzun.` };
        values[f.id] = val; if (val) lines.push([f.label, val]);
      }
      items.push({ id: x.id, cid: c.id, cname: c.name, vid: v.id, size: v.size, color: v.color, sizeLabel: v.sizeLabel, colorLabel: v.colorLabel, aid: c.artworks[0],
        tid: t.id, tname: form.selector.shown ? t.name : '', values, lines, qty: x.qty });
    }
    const b = Ty.build({ no, name: input.name, msg: input.msg, items }, old, { station: stationName() });
    if (b.error) return { error: b.error };
    const rec = b.rec;
    // Musterinin mesaji var ama hicbir alana bir sey yazilmamis (yazilacak alan bulunamadi ya da bos birakildi): tasarim
    // musterinin yazdiklari olmadan hazirlanir. Personele bir kez sorulur; onaylarsa kayit isaretlenir (yoksa dizilmez).
    if (Ty.unfilled(rec)) { if (!input.okEmpty) return { confirmEmpty: true }; rec.okEmpty = true; }
    // Dosyasi uretilmis bir urunun tasarimi degisti: eldeki baski (varsa) eskidi
    const fixed = rec.items.some((it) => it.fstem && it.fsig !== it.sig);
    if (fixed) rec.fixedAt = Date.now(); else if (old && !old.del && old.fixedAt) rec.fixedAt = old.fixedAt;
    const needs = rec.items.filter((it) => Ty.designState(it) === 'yok').length;
    // Paketlenmis siparis duzeltiliyorsa yeni baski "tekrar baski" olarak dizilir (yoksa paketlenmis siparis dizilmez)
    if (needs && packedOf(no)) {
      const a = await ask({ type: 'question', title: 'Bu sipariş paketlenmiş', noLink: true, defaultId: 1, cancelId: 0, buttons: ['Vazgeç', 'Düzelt ve yeniden bas'],
        message: `Trendyol #${no} ${Paket.gunSaat(packedOf(no).at)} paketlenmiş. Düzeltilirse yeni baskı dosyası hazırlanır ve tekrar baskı olarak dizilir.`,
        detail: 'Paketteki eski baskıyı çıkarıp yenisini koymanız gerekir. Paket kargoya verildiyse yeniden gönderilecek demektir.' });
      if (a.response !== 1) return { canceled: true };
      syncShared();
      state.data.tekrar = { ...(state.data.tekrar || {}), [no]: Date.now() }; state.save();
    }
    tyUpdate(no, () => rec);
    log('ok', `Trendyol #${no}${rec.name ? ' (' + rec.name + ')' : ''} ${old && !old.del ? 'düzeltildi' : 'eklendi'}` + (needs ? `; ${needs} baskı dosyası Teeinblue’da hazırlanıyor.` : '.'));
    tyDirty.add(no);
    await tyStart(no);
    tyKick();
    send('refresh');
    return { ok: true, no, needs };
  } catch (e) { return { error: tyErr(e) }; }
  finally { tySaving = false; }
});
// Uretilemeyen (ya da dosyasi indirilemeyen) tasarimi Teeinblue'da yeniden baslatir
ipcMain.handle('ty-retry', async (_e, no, id) => {
  try {
    no = Number(no);
    if (!tibOn()) return { error: 'Teeinblue bağlı değil (Tercihler › Trendyol).' };
    const r = tyUpdate(no, (cur) => {
      const x = cur && !cur.del && cur.items.find((y) => y.id === id);
      if (!x || Ty.designState(x) === 'bekliyor') return null;
      for (const k of Ty.DESIGN_KEYS) delete x[k];
      return cur;
    });
    if (!r || r.del) return { error: 'Bu kayıt bulunamadı.' };
    tyOk(no);
    await tyStart(no); tyKick(); send('refresh');
    return { ok: true };
  } catch (e) { return { error: tyErr(e) }; }
});
// Basilmis (ya da klasorden silinmis) tasarimi yeniden dizilecekler arasina koyar: kirik / kayip giden siparis, yanlis kesilen baski
ipcMain.handle('ty-requeue', async (_e, no, id) => {
  no = Number(no);
  const root = downloadDir(), rec = tyOf(no);
  if (!rec || !root) return { error: 'Bu kayıt bulunamadı.' };
  const i = rec.items.findIndex((y) => y.id === id), it = rec.items[i];
  if (!it || Ty.designState(it) !== 'hazir' || !it.durl) return { error: 'Bu ürünün baskı dosyası henüz hazır değil.' };
  if (status.job || purging) return { error: 'Sayfa hazırlanıyor, bitince tekrar deneyin.' };
  const pk = packedOf(no);
  // Dosya klasorde yoksa (dosyalar resetlenmis ya da elle silinmis) bu bir "yeniden indir"dir; varsa "yeniden bas"
  const stem0 = Ty.stemsOf(rec)[i], gone = !tyLocal(no).some((f) => f.stem === stem0);
  const a = await ask({ type: 'question', title: gone ? 'Dosya yeniden indirilsin mi?' : 'Yeniden basılsın mı?', noLink: true, defaultId: 1, cancelId: 0, buttons: ['Vazgeç', gone ? 'Yeniden indir' : 'Yeniden bas'],
    message: `Trendyol #${no}${rec.name ? ' · ' + rec.name : ''} — ${it.sizeLabel || it.size} ${Paket.frameOf(it.color).label || it.color}`,
    detail: (gone ? 'Baskı dosyası klasörde yok. Yeniden iner ve dizilecek tasarımlara girer; daha önce basıldıysa bir kez daha basılır.' : 'Baskısı bozulan, kırık ya da kayıp giden sipariş için kullanın. Tasarım yeniden iner ve dizilecek tasarımlara girer.')
      + (pk ? ' Sipariş paketlenmiş: “tekrar baskı” olarak dizilir, Paketleme ekranında yeniden paketlenir.' : '') });
  if (a.response !== 1) return { canceled: true };
  if (status.job || purging) return { error: 'Sayfa hazırlanıyor, bitince tekrar deneyin.' };
  const lk = Shared.lock(root, 'sayfa-hazirlama', stationName());
  if (!lk.ok) return { error: `Şu an “${lk.by}” bilgisayarı sayfa hazırlıyor. Bitince tekrar deneyin.` };
  purging = true;
  try {
    syncShared();
    const sheets = F.listSheets(root), printed = state.data.printed || {};
    const openSheets = (name) => sheets.filter((x) => !printed[x.path] && ((x.meta && x.meta.items) || []).some((y) => y.fileName === name)).map((x) => x.name);
    const arranged = { ...(state.data.arranged || {}) }, before = JSON.stringify(arranged);
    const all = rec.items.map((y) => ({ size: y.size, color: y.color, qty: y.qty, url: y.durl || '' }));
    const r = await fetchOrderDesigns({ root, no, createdAt: rec.createdAt, items: all, only: new Set([i]), arranged, trash, openSheets: pk ? null : openSheets });
    if (JSON.stringify(arranged) !== before) { state.data.arranged = arranged; state.data.arrangedAt = Date.now(); }
    if (pk && r.files.length) state.data.tekrar = { ...(state.data.tekrar || {}), [no]: Date.now() };
    state.save(); syncShared();
    if (!r.files.length) return { ok: true, onSheet: r.onSheet };
  } catch (e) { return { error: 'Dosya indirilemedi: ' + String(e.message || e).slice(0, 140) + '. Bağlantı sorun değilse “Yeniden oluştur”a basın.' }; }
  finally { purging = false; Shared.unlock(root, 'sayfa-hazirlama', stationName()); }
  const stem = Ty.stemsOf(rec)[i];
  tyUpdate(no, (cur) => { const x = cur && !cur.del && cur.items.find((y) => y.id === id); if (!x || x.sig !== it.sig) return null; x.fstem = stem; x.fsig = x.sig; return cur; });
  log('ok', `Trendyol #${no}: ${it.sizeLabel || it.size} tasarımı yeniden dizilecek tasarımlara eklendi${pk ? ' (tekrar baskı)' : ''}.`);
  packListCache = null; send('refresh');
  return { ok: true, tekrar: !!pk };
});
ipcMain.handle('ty-delete', async (_e, no) => {
  no = Number(no);
  const rec = tyOf(no);
  if (!rec) return { ok: true };
  const local = tyLocal(no), laid = local.filter((f) => f.status === 'arranged').length;
  const a = await ask({ type: 'warning', danger: true, title: 'Trendyol siparişi silinsin mi?', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Sil'],
    message: `#${no}${rec.name ? ' · ' + rec.name : ''}`,
    detail: (local.length ? `Dizilmeyi bekleyen ${local.length - laid} baskı dosyası silinir.` + (laid ? ` ${laid} dosya bir sayfaya dizilmiş: o sayfa basılmadıysa “Baskı al” ekranından yeniden dizin.` : '') : 'Baskı dosyası henüz inmemiş.')
      + '\nSipariş Trendyol’da iptal edildiyse ya da yanlış numarayla kaydedildiyse silin. Yazım hatası için silmeyin: “Düzelt”e basın.' });
  if (a.response !== 1) return { canceled: true };
  tyUpdate(no, (cur) => (cur ? { no, del: true, name: cur.name, by: stationName(), createdAt: cur.createdAt } : null));
  log('warn', `Trendyol #${no}${rec.name ? ' (' + rec.name + ')' : ''} silindi.`);
  tyDirty.add(no); tyKick(); send('refresh');
  return { ok: true };
});
// Baglanti denemesi: kutuya yeni yazilan token henuz kaydedilmemis olabilir, o deger denenir (kaydedilmez, gunluge yazilmaz)
// ---------- Trendyol satici API'si: siparisi numarasindan okuma (tyapi.js) ----------
// Satici ID / API Key / API Secret yalnizca bu bilgisayarin ayarlarinda durur (disa aktarilmaz, gunluge yazilmaz) ve
// yalnizca apigw.trendyol.com adresine gonderilir. Yalnizca okunur; ekrana alici adi, durum ve urun satirlari gecer.
const tyApiCfg = () => { const t = config.data.trendyol || {}; return { sellerId: t.sellerId, apiKey: t.apiKey, apiSecret: t.apiSecret }; };
const tyApiOn = () => TyApi.configured(tyApiCfg());
const tyApiErr = (e) => (e instanceof TyApi.TrendyolError ? e.message : 'Trendyol’dan okunamadı: ' + String((e && e.message) || e).slice(0, 160));
// ---------- Trendyol'dan kendiliginden gelen siparisler ----------
// Trendyol'da hazirlanmayi bekleyen (Yeni / Hazirlaniyor) siparisler birkac dakikada bir okunur. Programa henuz yazilmamis
// olanlar Trendyol ekraninda "onay bekleyenler" olarak listelenir; personel acip kontrol eder, onaylayinca baski dosyasi hazirlanir.
// Liste bellekte tutulur (alici adi ve urun satirlari); diske yalnizca "listeden kaldirildi" isaretleri yazilir.
const tyInbox = { at: 0, orders: [], error: '', busy: null, seen: new Set(), booted: false };
const tyHidden = () => state.data.tyHidden || {};
// Onay bekleyenler: programa yazilmamis (ya da kaydi silinmis) ve listeden kaldirilmamis siparisler
function tyPending() { const all = tyAll(), hid = tyHidden(); return tyInbox.orders.filter((o) => !(all[o.no] && !all[o.no].del) && !hid[o.no]); }
// Listeden kaldirilmis olup Trendyol'da hala hazirlanmayi bekleyenler ("Kaldırılan N siparişi göster")
function tyHiddenNow() { const all = tyAll(), hid = tyHidden(); return tyInbox.orders.filter((o) => hid[o.no] && !(all[o.no] && !all[o.no].del)); }
function tyInboxRefresh(force) {
  if (!tyApiOn()) { tyInbox.orders = []; tyInbox.error = ''; tyInbox.at = 0; return Promise.resolve(tyInbox); }
  if (tyInbox.busy) return tyInbox.busy;
  if (!force && Date.now() - tyInbox.at < 90000) return Promise.resolve(tyInbox);
  tyInbox.busy = (async () => {
    try {
      tyInbox.orders = await TyApi.createApi(tyApiCfg()).list();
      if (tyInbox.error) log('ok', 'Trendyol siparişleri yeniden okunabiliyor.');
      tyInbox.error = '';
      const pend = tyPending(), fresh = pend.filter((o) => !tyInbox.seen.has(o.no));
      for (const o of pend) tyInbox.seen.add(o.no);
      // Program acilirken bekleyenler bildirilmez (ekranda zaten gorunur); sonradan gelenler bildirilir
      if (fresh.length && tyInbox.booted) {
        const nos = fresh.map((o) => '#' + o.no).join(', ');
        log('info', `Trendyol: ${fresh.length} yeni sipariş onay bekliyor (${nos}).`);
        notify(fresh.length === 1 ? 'Yeni Trendyol siparişi' : `${fresh.length} yeni Trendyol siparişi`, fresh.length === 1 ? `#${fresh[0].no}${fresh[0].name ? ' · ' + fresh[0].name : ''} · Trendyol ekranında onay bekliyor` : `${nos} · Trendyol ekranında onay bekliyor`);
      }
      tyInbox.booted = true;
      if (fresh.length) send('ty-inbox');
    } catch (e) {
      const m = tyApiErr(e);
      if (m !== tyInbox.error) log('warn', 'Trendyol siparişleri okunamadı: ' + m);
      tyInbox.error = m;
    } finally { tyInbox.at = Date.now(); tyInbox.busy = null; }
    return tyInbox;
  })();
  return tyInbox.busy;
}
// "Kaldır": bu ekrandan hazirlanmayacak siparis listeden cikar (Trendyol'daki siparise dokunulmaz). Ortak durumla diger bilgisayarlara da gecer.
function tyHide(nos, on) {
  syncShared();
  const h = { ...tyHidden() }, off = { ...(state.data.tyHiddenOff || {}) }, now = Date.now();
  for (const no of nos) { if (on) { h[no] = now; delete off[no]; } else { delete h[no]; off[no] = now; } }
  state.data.tyHidden = h; state.data.tyHiddenOff = off; state.save();
  syncShared();
}
ipcMain.handle('ty-inbox-hide', (_e, no, on) => {
  no = Number(no);
  if (!Number.isSafeInteger(no) || no <= 0) return { error: 'Geçersiz sipariş numarası.' };
  tyHide([no], on !== false);
  if (on !== false) log('info', `Trendyol #${no} onay bekleyenler listesinden kaldırıldı.`);
  return { ok: true };
});
ipcMain.handle('ty-inbox-restore', () => { const nos = Object.keys(tyHidden()).map(Number); tyHide(nos, false); return { ok: true, count: nos.length }; });

// ---------- Trendyol'un hazir kargo etiketi ----------
// Etiket Trendyol'dan ZPL olarak istenir (tyapi.label), programin icinde resme cevrilir (zpl.js) ve diger kargo fisleri gibi
// onizleme penceresinden ya da Paketleme'de kendiliginden yazdirilir. Alici adresi programda saklanmaz.
async function tyLabelJob(no) {
  no = Number(no);
  const api = TyApi.createApi(tyApiCfg(), { timeoutMs: 25000 });
  const o = await api.order(no);
  if (!o) throw new TyApi.TrendyolError(`#${no} Trendyol’da bulunamadı; kargo fişi hazırlanamadı.`, 'yok');
  if (o.cancelled) throw new TyApi.TrendyolError(`#${no} Trendyol’da iptal edilmiş; kargo fişi yazdırılmaz.`, 'iptal');
  if (o.waiting) throw new TyApi.TrendyolError(`#${no}: Trendyol ödemeyi henüz onaylamadı; kargo fişi hazırlanamaz.`, 'bekliyor');
  const pk = o.packages.filter((p) => p.tracking);
  if (!pk.length) throw new TyApi.TrendyolError(`#${no}: Trendyol bu siparişe henüz kargo takip numarası vermemiş. Birazdan yeniden deneyin.`, 'takip');
  const items = [], errors = [];
  for (const p of pk) {
    try {
      const imgs = await Zpl.render(await api.label(p.tracking));
      for (const im of imgs) items.push({ key: items.length ? null : 'trendyol:' + no, title: `#${no}${o.name ? ' ' + o.name : ''}${p.provider ? ' · ' + p.provider : ''}`, png: im.png, wMm: im.wMm, hMm: im.hMm });
    } catch (e) { errors.push(e instanceof TyApi.TrendyolError ? e.message : 'Trendyol etiketi çizilemedi: ' + String((e && e.message) || e).slice(0, 140)); }
  }
  if (!items.length) throw new TyApi.TrendyolError(errors[0] || 'Trendyol etiketi hazırlanamadı.', 'etiket');
  return { kind: 'trendyol', title: `Trendyol · #${no}`, items, errors, note: 'Trendyol’un hazır kargo etiketi, resme çevrilerek basılır (“ğ” harfi “g” olarak çıkar; barkod etkilenmez).' };
}
ipcMain.handle('ty-label', async (_e, no) => {
  if (!tyApiOn()) return { error: 'Trendyol bağlantısı kurulmamış (Tercihler › Trendyol).' };
  try { openLabelWindow(await tyLabelJob(no)); return { ok: true }; }
  catch (e) { const m = tyApiErr(e); log('warn', `Trendyol #${Number(no)} kargo fişi hazırlanamadı: ${m}`); return { error: m }; }
});

const tyCust = new Map();   // siparis no -> musteri numarasi (yalnizca bellekte; mesajlari eslestirmek icin, bkz. tyapi.messages)
ipcMain.handle('ty-order', async (_e, no) => {
  if (!tyApiOn()) return { off: true };
  try {
    const o = await TyApi.createApi(tyApiCfg(), { customers: tyCust }).order(no);
    return o ? { order: o } : { none: true };
  } catch (e) { return { error: tyApiErr(e) }; }
});
// Musterinin Trendyol'daki sorulari / mesajlari: onay penceresinde "Müşterinin mesajı" kutusuna oneri olarak gelir.
// Bulunamazsa ya da okunamazsa pencere oldugu gibi calisir (hata gosterilmez, gunluge mesaj metni yazilmaz).
ipcMain.handle('ty-messages', async (_e, no) => {
  if (!tyApiOn()) return { list: [] };
  try { return { list: await TyApi.createApi(tyApiCfg(), { timeoutMs: 12000, customers: tyCust }).messages(no) }; }
  catch (e) { return { list: [], error: tyApiErr(e) }; }
});
ipcMain.handle('ty-api-test', async (_e, input) => {
  const cur = tyApiCfg(), i = input || {};
  const pick = (v, old) => { const x = String(v == null ? '' : v).trim(); return x && x !== MASK ? x : String(old || '').trim(); };
  const cfg = { sellerId: String(i.sellerId == null ? '' : i.sellerId).replace(/\D/g, '') || String(cur.sellerId || ''), apiKey: pick(i.apiKey, cur.apiKey), apiSecret: pick(i.apiSecret, cur.apiSecret) };
  try { return await TyApi.createApi(cfg, { timeoutMs: 25000 }).test(); } catch (e) { return { error: tyApiErr(e) }; }
});
ipcMain.handle('ty-test', async (_e, token, url) => {
  const t = String(token || '').trim();
  const use = t && t !== MASK ? t : tibToken();
  if (!use) return { error: 'Önce Teeinblue token’ını yazın.' };
  try {
    const c = Tib.createClient({ token: use, url: url == null ? tibUrl() : String(url) }, tibOpts({ timeoutMs: 25000 }));
    const r = await c.call('list-campaigns-tool', { per_page: 1, fields: [] });
    return { ok: true, total: Number(r.total) || 0 };
  } catch (e) { return { error: tyErr(e) }; }
});

// Program acilinca: yarida kalan isler ve son kayitlarin dosyalari
function tyBoot() {
  const now = Date.now();
  for (const r of Object.values(tyAll())) if (r && now - (r.at || 0) < (r.del ? 3 : 30) * 864e5) tyDirty.add(Number(r.no));
  tyArm(9000);
  // Trendyol'dan gelen siparisler: acilistan kisa sure sonra ve 2,5 dakikada bir okunur (API bilgileri girilmisse)
  setTimeout(() => { tyInboxRefresh(true).catch(() => {}); }, 12000);
  setInterval(() => { tyInboxRefresh(false).catch(() => {}); }, 150000);
}

// ---------------- Paketleme ----------------
// Paket kapanirken son kontrol. Baskidaki kod okutulur (ya da siparis numarasi yazilir); siparisin O ANKI hali
// Shopify'dan sorulur. Iptal, sorunlu, odemesi gelmemis, degismis, zaten paketlenmis siparis burada durur.
// Sorun yoksa kargo fisi yazdirilir ve siparis "Paketlendi" olur; kim neyi paketledi her bilgisayarda gorunur.
// Paketleme masasinda kimse uzun sure beklemesin: yanit gecikirse eldeki bilgiyle devam edilir (uyari gosterilir)
const withTimeout = (p, ms, msg) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(msg || 'zaman aşımı')), ms); })]).finally(() => clearTimeout(t)); };
const packedOf = (no) => { const at = (state.data.packed || {})[Number(no)]; return at ? { at, by: (state.data.packedBy || {})[Number(no)] || '' } : null; };
function setPacked(no, on) {
  syncShared();
  const p = { ...(state.data.packed || {}) }, off = { ...(state.data.packedOff || {}) }, by = { ...(state.data.packedBy || {}) };
  const now = Date.now();
  if (on) { p[no] = now; by[no] = stationName(); delete off[no]; } else { delete p[no]; delete by[no]; off[no] = now; }
  for (const k of Object.keys(p)) if (now - p[k] > 90 * 864e5) delete p[k];
  const gone = { ...(state.data.packedGone || {}) };
  delete gone[no]; for (const k of Object.keys(gone)) if (!p[k]) delete gone[k];
  state.data.packed = p; state.data.packedOff = off; state.data.packedBy = by; state.data.packedGone = gone; state.save();
  syncShared();
}
const SHIPPED = ['SHIPPED', 'DELIVERED', 'RETURNED', 'RETURN_SHIPPED'];
const gelIx = K.shipmentIndex();
// Siparisin kargosu: kapida odeme -> DHL (etiket sunucusu), digerleri -> Geliver'deki gonderi (o an sorulur)
async function packCargo(no, order) {
  const k = config.data.kargo || {};
  const labels = state.data.labelsPrinted || {}, by = state.data.labelsBy || {};
  if (!order) return { type: null };
  const tags = order.tags || [];
  if ((order.gateways || []).concat(order.shipping || '').some((x) => isCodText(x))) {
    const key = 'cod:' + no;
    const registered = tags.includes('dhl-etiket');
    // Adres denetimi etiket sunucusunda yapilir; kargo listesi yakin zamanda cekildiyse sonucu oradan okunur
    const row = kargoCache ? (kargoCache.data.cod || []).find((r) => Number(r.no) === no) : null;
    const addrError = registered ? null : row && row.sorun ? row.sorun : tags.includes('adres-kontrol') ? 'Adres çelişkili ya da eksik' : null;
    return { type: 'cod', id: order.gid, key, title: 'Kapıda ödeme · DHL', amount: order.outstanding != null && order.outstanding > 0 ? order.outstanding : order.total,
      registered, labelAt: labels[key] || null, labelBy: by[key] || '', shipped: order.fulfillment === 'FULFILLED', addrError,
      setup: !!(k.codUrl && k.codKey) };
  }
  if (!k.geliverToken) return { type: null };
  // Gonderi dizinden bulunur (Geliver'de siparise gore arama yok), guncel durumu tek gonderi sorgusuyla alinir
  let cand;
  try { cand = await withTimeout(gelIx.forOrder(k.geliverToken, no, order.gid), 20000, 'Geliver 20 saniyede yanıt vermedi'); } catch (e) { return { type: null, error: e.message }; }
  const list = await Promise.all(cand.slice(0, 4).map(async (x) => {
    try { const d = await withTimeout(K.geliverShipment(k.geliverToken, x.id), 8000); if (d && d.id) { const m = { ...x, ...d, no: d.no || x.no, gid: d.gid || x.gid }; gelIx.put(m); return m; } } catch { /* listedeki haliyle devam */ }
    return x;
  }));
  const live = list.filter((x) => !/^CANCEL/.test(x.status));
  const s = live.find((x) => K.geliverKind(x) === 'ready') || live.find((x) => SHIPPED.includes(x.status)) || live.find((x) => K.geliverKind(x) === 'offer') || live[0];
  if (!s) return { type: null };
  const kind = K.geliverKind(s);
  const key = 'geliver:' + s.id;
  const firm = /hepsi/i.test(s.provider || '') || (!s.provider && s.hepsijet) ? 'HepsiJet' : (s.provider || 'Geliver');
  return { type: 'geliver', id: s.id, key, title: 'Standart kargo · ' + firm, kind, status: s.status, statusText: s.statusText, provider: firm,
    price: s.hepsijet ? s.hepsijet.total : s.price, hasOffer: !!s.hepsijet, paid: order.financial === 'PAID',
    labelAt: labels[key] || null, labelBy: by[key] || '', shipped: SHIPPED.includes(s.status),
    addrError: kind === 'done' ? null : K.geliverAddressError(s), tracking: s.tracking || '' };
}
// Musterinin gordugu onizleme (Teeinblue) kucuk resim olarak: baski dosyasi bu bilgisayarda yoksa parcayi tanimak icin
async function previewThumb(url) {
  try {
    if (!/^https:\/\/[^/]*teeinblue\.com\//i.test(String(url || ''))) return null;
    const dir = path.join(app.getPath('userData'), 'thumbs');
    const out = path.join(dir, 'onizleme-' + crypto.createHash('md5').update(url).digest('hex') + '.jpg');
    if (fs.existsSync(out)) return out;
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const img = nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer()));
    if (img.isEmpty()) return null;
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(out, (img.getSize().width > 520 ? img.resize({ width: 480, quality: 'good' }) : img).toJPEG(84));
    return out;
  } catch { return null; }
}
// Siparisin indirilen dosyalari (basildi mi, hangi sayfada)
function packFiles(no) {
  const files = [];
  try {
    const root = downloadDir();
    if (!root || !fs.existsSync(root)) return files;
    const idx = F.sheetIndex(root, state.data.printed);
    for (const g of F.listOrders(root, tekrarAt(no) ? 400 : 45)) for (const f of g.files) {   // tekrar baski: siparisin klasoru eski olabilir
      if (!f.info || f.info.order !== no) continue;
      const sh = idx.get(f.name) || [];
      files.push({ name: f.name, path: f.path, mtime: f.mtime, size: f.info.size, color: f.info.color, qty: f.info.qty || 1, urun: f.info.urun || 0, status: f.status,
        printed: f.status === 'arranged' && sh.length > 0 && sh.every((x) => x.printedAt), sheets: sh.map((x) => x.sheet) });
    }
  } catch { /* klasor okunamadi: Shopify bilgisiyle devam edilir */ }
  return files;
}
// "Safranbolu / Karabük" + "Karabük" -> il iki kez yazilmasin
const cityText = (ilce, il) => (!ilce ? il || '' : !il || String(ilce).toLocaleLowerCase('tr').includes(String(il).toLocaleLowerCase('tr')) ? ilce : `${ilce} / ${il}`);
let lastPackInfo = null;   // az once sorulan siparis: kod okutulup fis hemen yazdirilirken ikinci kez sorulmaz
async function packInfo(no, scan) {
  no = Number(no);
  const c = config.data;
  // Trendyol siparisi: Shopify'da aranmaz; urunleri programa yazilan kayittan, kargo barkodu Trendyol panelinden
  syncShared();
  const tyRec = tyAny(no);
  // 1) Siparisin o anki hali + sorunlu listesi (telefondan az once isaretlenmis olabilir: her seferinde sunucudan)
  let order = null, shopError = null;
  const sor = withTimeout(syncSorunlu(true), 6000).catch(() => {});
  if (tyRec) { /* Shopify'da yok */ }
  else if (c.shop && c.clientId && c.clientSecret) { try { order = await withTimeout(fetchOrderForPack(c, no), 12000, 'Shopify 12 saniyede yanıt vermedi'); } catch (e) { shopError = String(e.message || e).slice(0, 120); } }
  else shopError = 'Shopify bağlı değil';
  await sor;
  if (order) {
    updatePay([{ no, cancelled: order.cancelled, financial: order.financial, gateways: order.gateways, shipping: order.shipping }]);
    briefs.set(no, { at: Date.now(), o: { gid: order.gid, no, name: order.name, city: order.city, il: order.il, ilce: order.ilce, createdAt: order.createdAt, cancelled: order.cancelled,
      financial: order.financial, fulfillment: order.fulfillment, gateways: order.gateways, shipping: order.shipping, note: order.note } });
  }
  // 2) Parcalar: Shopify'daki guncel urunler; ulasilamazsa indirilen dosyalar
  const files = packFiles(no);
  let pieces, missing = false, others = [];
  if (tyRec && !tyRec.del) { pieces = Paket.piecesFromItems(no, Ty.pieceItems(tyRec)); missing = Ty.unfinished(tyRec); }
  else if (order) ({ pieces, missing, others } = Paket.piecesFromOrder(no, order.lineItems, c.colorWords));
  else pieces = Paket.piecesFromFiles(files);
  const stem = (n) => n.replace(/\.[^.]+$/, '').replace(/-Kopya\d+$/, '');
  const newest = (l) => l.sort((a, b) => b.mtime - a.mtime)[0] || null;
  const previews = [];
  if (order) for (const li of order.lineItems) { const a = (li.customAttributes || []).find((x) => x.key === '_customization_image' && x.value); if (a && (li.currentQuantity == null ? li.quantity : li.currentQuantity) > 0) previews.push(a.value); }
  const perItem = new Map();   // urun sirasi -> onizleme adresi
  [...new Set(pieces.map((p) => p.urun))].forEach((u, i) => perItem.set(u, previews[i] || null));
  await Promise.all(pieces.map(async (p) => {
    const f = newest(files.filter((x) => stem(x.name) === p.name)) || newest(files.filter((x) => x.urun === p.urun));
    p.fileName = f ? f.name : ''; p.printed = !!(f && f.printed && stem(f.name) === p.name); p.sheet = (f && f.sheets[0]) || '';
    p.thumb = (f && (await thumb(f.path, 480))) || (await previewThumb(perItem.get(p.urun)));
  }));
  // 3) Kargo ve karar
  // Trendyol siparisi: API bilgileri girilmisse Trendyol'un hazir etiketi bu ekrandan yazdirilir; degilse barkod Trendyol panelinden
  const cargo = tyRec ? { type: tyApiOn() ? 'trendyol' : null, title: 'Trendyol', labelAt: (state.data.labelsPrinted || {})['trendyol:' + no] || 0 } : await packCargo(no, order);
  const packed = packedOf(no), tk = tekrarAt(no);
  // Duzeltilen tasarimin yeni hali basilmadan eldeki (eski) baski paketlenmesin
  const ty = tyRec ? { deleted: !!tyRec.del, stale: Ty.stale(tyRec), fixedAt: tyRec.fixedAt || 0, oldPrint: !!tyRec.fixedAt && !tyRec.del && pieces.some((p) => !p.printed) } : null;
  const v = Paket.verdict({ no, order, shopError, pieces, missing, localCount: files.length, scan, sorunlu: sorunluOf(no), packed, cargo, tekrar: tk, ty });
  const cod = cargo.type === 'cod';
  return lastPackInfo = {
    ok: true, no, at: Date.now(), scanned: !!(scan && scan.scanned), scanKey: v.scan ? v.scan.key : null,
    order: order ? { name: order.name, city: cityText(order.ilce, order.il) || order.city, createdAt: order.createdAt,
      total: order.total, financial: order.financial, fulfillment: order.fulfillment, paid: order.financial === 'PAID', cod, shipping: order.shipping, gateways: order.gateways, edited: order.edited }
      : tyRec ? { name: tyRec.name || '', city: '', createdAt: tyRec.createdAt, total: null, financial: '', fulfillment: '', paid: true, cod: false, shipping: 'Trendyol', gateways: [], edited: false } : null,
    ty: tyRec ? { msg: tyRec.msg || '', deleted: !!tyRec.del, items: (tyRec.items || []).map((it) => ({ tname: it.tname || '', lines: it.lines || [] })) } : null,
    note: order ? order.note : '', noteCard: noteState(no).state, pieces, others, cargo, packed, tekrar: tk || 0, verdict: v, action: Paket.actionOf(v, cargo, ty),
    admin: order ? shopAdminOrder(order.gid) : null, shopError,
  };
}
async function packScan(text) {
  // Elle yazilan Trendyol siparis numarasi (8+ rakam: baski kodu ya da takip barkodu sanilmasin diye kaydi / dosyasi olmali)
  const tn = /^[\s#]*\d[\d\s]*$/.test(String(text == null ? '' : text)) ? Ty.parseNo(text) : null;
  if (tn && (tyAny(tn) || packFiles(tn).length)) return packInfo(tn, { no: tn, scanned: false });
  const code = Kod.parseCode(text);
  if (!code) return { error: 'Bu kod tanınmadı. Baskının altındaki kodu yeniden okutun ya da sipariş numarasını yazıp Enter\'a basın. Kargo firmasının takip barkodu burada kullanılmaz.' };
  if (code.color) return { color: code.color, frame: Paket.frameOf(code.color) };
  return packInfo(code.no, code);
}
// Fisi hazirlar ve yazdirir. { ok } | { preview: true } (onizleme penceresi acildi) | { error }
async function packLabel(no, info) {
  const k = config.data.kargo || {};
  const c = info.cargo || {};
  const title = `#${no} ${(info.order && info.order.name) || ''}`.trim();
  let job;
  if (c.type === 'cod') {
    if (!k.codUrl || !k.codKey) return { error: 'Kapıda ödeme etiket sunucusu ayarlanmamış (Tercihler › Kargo fişleri).' };
    const r = await K.codLabels(k, [c.id]);
    kargoCache = null;
    if (!r.html || !(r.etiketler || []).length) return { error: ((r.hatalar || [])[0] || [])[1] || 'Kapıda ödeme fişi hazırlanamadı.' };
    job = { kind: 'cod', title: `Kapıda ödeme (DHL) · #${no}`, items: [{ keys: ['cod:' + no], title, html: r.html, count: 1 }], errors: [], note: r.deneme ? 'DENEME modu: fiş “ÖRNEK” yazılı, DHL\'e kaydedilmedi.' : '' };
  } else if (c.type === 'geliver') {
    const s = await K.geliverShipment(k.geliverToken, c.id);
    // retry: kargo az once satin alindiysa etiketin olusmasi birkac saniye surebilir (cagiran yeniden dener)
    if (!s.pdfUrl && !s.labelUrl) return { error: 'Geliver bu gönderi için etiket vermedi (kargo satın alınmamış olabilir)', retry: true };
    job = { kind: 'geliver', title: `Geliver · #${no}`, items: [await geliverItem({ ...s, id: c.id }, title)], errors: [] };
  } else if (c.type === 'trendyol') {
    // noWindow: etiket Trendyol'dan alinamadi; yazdirma penceresi acilmadi (ekrandaki ileti pencereden soz etmesin)
    try { job = await tyLabelJob(no); }
    catch (e) { const code = e instanceof TyApi.TrendyolError ? e.code : ''; return { error: tyApiErr(e), noWindow: true, code, retry: code === 'takip' || code === 'ag' }; }
  } else return { error: 'Bu sipariş için kargo kaydı yok.' };
  // Etiket yazicisi secilmediyse fis baska yaziciya gitmesin: onizleme penceresi acilir, yazici bir kez secilir
  if (!k.printer || (config.data.pack || {}).preview) { openLabelWindow(job); return { preview: true }; }
  return autoPrintJob(job, k.printer);
}
let packBusy = false;
async function packDone(no, opts = {}) {
  no = Number(no);
  if (packBusy) return { error: 'Önceki paket işlemi sürüyor.' };
  packBusy = true;
  try {
    // Ekran acik kalmis olabilir: fis basilmadan hemen once siparis yeniden sorulur (az once sorulduysa o yanit kullanilir)
    const fresh = lastPackInfo && lastPackInfo.no === no && Date.now() - lastPackInfo.at < 5000 && !lastPackInfo.shopError ? lastPackInfo : null;
    const info = fresh || await packInfo(no, null);
    const stops = info.verdict.stops.filter((x) => !(opts.reprint && x.code === 'paketlendi'));
    if (stops.length) return { error: `${stops[0].title}. ${stops[0].text}`, info };
    const c = info.cargo || {};
    let label = c.labelAt ? 'already' : 'none', a4r = null;   // a4r: fis A4 etiket kagidinda bekleyen sayfaya eklendiyse sonucu (hangi goz, sayfa yazdirildi mi)
    // Yeniden gonderilecek tekrar baski: eldeki kargo kaydi ilk gonderinin; fisi buradan yazdirilmaz
    if (!opts.noLabel && !info.verdict.resend && c.type && (opts.reprint || !c.labelAt)) {
      const r = await packLabel(no, info);
      if (r.preview) return { preview: true, info };
      if (!r.ok) return { error: r.error || 'Fiş yazdırılamadı', stage: 'label', retry: !!r.retry, noWindow: !!r.noWindow, code: r.code || '', info };
      label = 'printed'; a4r = r.a4 || null;
    }
    if (info.tekrar) {
      setPacked(no, true);   // paketlenme ani yenilenir: tekrar baski istegi boylece kapanir
      log('ok', `#${no} tekrar baskı paketlendi` + (info.verdict.resend ? ' · yeni gönderinin kargo fişi ayrıca hazırlanacak' : label === 'printed' ? (a4r ? ' · kargo fişi A4 sayfasına eklendi' : ' · kargo fişi yazdırıldı') : '') + '.');
    } else if (!info.packed) {
      setPacked(no, true);
      log('ok', `#${no} paketlendi` + (info.ty && label === 'none' ? ' · Trendyol (barkod Trendyol panelinden)' : label === 'printed' ? (a4r ? ' · kargo fişi A4 sayfasına eklendi' : ' · kargo fişi yazdırıldı') : label === 'already' ? ' · fişi önceden yazdırılmıştı' : ' · fişsiz') + '.');
    } else log('ok', a4r ? `#${no} kargo fişi A4 sayfasına eklendi.` : `#${no} kargo fişi yeniden yazdırıldı.`);
    packListCache = null;
    send('refresh'); send('kargo-updated');
    return { ok: true, label, packed: packedOf(no), ...(a4r ? { a4: a4r } : {}) };
  } catch (e) { log('error', `#${no} paketlenemedi: ${e.message}`); return { error: e.message }; }
  finally { packBusy = false; lastPackInfo = null; }
}
ipcMain.handle('pack-scan', async (_e, text) => { try { return await packScan(text); } catch (e) { log('error', 'Paketleme: ' + e.message); return { error: e.message }; } });
ipcMain.handle('pack-done', (_e, no, opts) => packDone(no, opts || {}));
ipcMain.handle('pack-undo', (_e, no) => {
  no = Number(no);
  if (!packedOf(no)) return { ok: true };
  setPacked(no, false); packListCache = null;
  log('ok', `#${no} “paketlendi” işareti kaldırıldı.`);
  send('refresh');
  return { ok: true };
});

// Paketleme listeleri: basilmis ama paketlenmemis (masada bekleyen baskilar), paketlenmis ama kargoya verilmemis (raf), bugun paketlenenler.
// "Paketlenecek" listesi yalnizca bu ozellik kurulduktan sonra basilanlari sayar; onceki baskilar listeyi doldurmasin.
let packListCache = null;
// Listedeki siparislerin guncel durumu yalnizca o siparisler icin sorulur (son 14 gunun tum siparisleri degil).
// Kargoya verilen ya da iptal edilen siparis bir daha sorulmaz.
const briefs = new Map();   // no -> { at, o | null (Shopify'da yok) }
let briefsBusy = null;
const briefFinal = (o) => !!o && (o.cancelled || o.fulfillment === 'FULFILLED');
async function ensureBriefs(nos, force) {
  const c = config.data;
  if (!c.shop || !c.clientId || !c.clientSecret) return;
  if (briefsBusy) { try { await briefsBusy; } catch { /* */ } }
  const now = Date.now();
  const need = nos.filter((n) => { const b = briefs.get(n); return !b || (!briefFinal(b.o) && now - b.at > (force ? 5000 : 120000)); });
  if (!need.length) return;
  briefsBusy = (async () => {
    const rows = await fetchOrderBriefs(c, need);
    const t = Date.now(), seen = new Set();
    for (const o of rows) { briefs.set(o.no, { at: t, o }); seen.add(o.no); }
    for (const n of need) if (!seen.has(n)) briefs.set(n, { at: t, o: null });
    if (briefs.size > 4000) for (const k of [...briefs.keys()].slice(0, 1500)) briefs.delete(k);
  })();
  try { await briefsBusy; } catch { /* cevrimdisi: eldeki bilgiyle devam */ } finally { briefsBusy = null; }
}
async function packList(force) {
  if (!force && packListCache && Date.now() - packListCache.at < 8000) return packListCache.data;
  // Gonderi dizini onceden hazir olsun: ilk okutmada beklenmesin (arka planda, hata onemsiz)
  { const gt = (config.data.kargo || {}).geliverToken; if (gt) gelIx.load(gt, 'any').catch(() => {}); }
  if (!state.data.packSince) { state.data.packSince = Date.now(); state.save(); }
  const since = state.data.packSince;
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime();
  const packed = state.data.packed || {}, by = state.data.packedBy || {};
  const root = downloadDir();
  const local = new Map();
  try {
    if (root && fs.existsSync(root)) {
      const idx = F.sheetIndex(root, state.data.printed);
      // Tekrar baskisi istenen siparisin klasoru eski olabilir: onlar icin butun klasorlere bakilir
      const tkNos = new Set(Object.keys(state.data.tekrar || {}).map(Number).filter((n) => tekrarAt(n)));
      const groups = F.listOrders(root, tkNos.size ? 400 : 14);
      for (let gi = 0; gi < groups.length; gi++) for (const f of groups[gi].files) {
        const no = f.info && f.info.order; if (!no || (gi >= 14 && !tkNos.has(no))) continue;
        const sh = idx.get(f.name) || [];
        const printed = f.status === 'arranged' && sh.length > 0 && sh.every((x) => x.printedAt);
        const cur = local.get(no) || { all: true, at: 0, files: [] };
        cur.all = cur.all && printed; if (printed) cur.at = Math.max(cur.at, ...sh.map((x) => x.printedAt));
        cur.files.push({ size: f.info.size || '', color: f.info.color || '', qty: f.info.qty || 1, frame: Paket.frameOf(f.info.color) });
        local.set(no, cur);
      }
    }
  } catch { /* */ }
  // Sorulacak siparisler: paketlenmeyi bekleyenler + paketlenip henuz kargoya verilmemis gorunenler
  const gone = { ...(state.data.packedGone || {}) };   // no -> kargoya verildigi / iptal edildigi anlasilan paketler (bir daha sorulmaz)
  const cand = new Set();
  for (const [no, l] of local) if (l.all && l.at && l.at >= since && (!packed[no] || tekrarAt(no))) cand.add(no);
  for (const k of Object.keys(packed)) if (!gone[k]) cand.add(Number(k));
  await ensureBriefs([...cand].filter((n) => !tyAny(n)), force);   // Trendyol siparisleri Shopify'a sorulmaz
  const big = new Map(((detailCache && detailCache.data.orders) || (statsCache && statsCache.data.orders) || []).map((o) => [o.no, o]));
  const orderOf = (no) => { const b = briefs.get(no); return (b && b.o) || big.get(no) || null; };
  let goneChanged = false;
  for (const k of Object.keys(packed)) if (!gone[k] && briefFinal(orderOf(Number(k)))) { gone[k] = Date.now(); goneChanged = true; }
  if (goneChanged) { state.data.packedGone = gone; state.save(); }
  const row = (no, extra) => {
    const t = tyAny(no);
    const o = orderOf(no) || (t ? { no, name: t.name || '', city: '', gateways: [], shipping: '', cancelled: !!t.del } : {});
    const items = (big.get(no) || {}).items || [];
    const cod = (o.gateways || []).concat(o.shipping || '').some((x) => isCodText(x));
    const l = local.get(no);
    return { no, name: o.name || '', city: o.city || '', cod, known: !!o.no, ty: !!t, cancelled: !!o.cancelled, note: !!o.note, sorunlu: !!sorunluOf(no),
      qty: items.reduce((a, x) => a + (Number(x.qty) || 1), 0) || (l ? l.files.reduce((a, f) => a + f.qty, 0) : 0),
      frames: l ? l.files.map((f) => ({ size: f.size, label: f.frame.label, cls: f.frame.cls, black: f.frame.black, qty: f.qty })) : [], ...extra };
  };
  const waiting = [], shelf = [], today = [];
  const tkRaw = state.data.tekrar || {};
  for (const [no, l] of local) {
    if (!l.all || !l.at || l.at < since) continue;
    // Tekrar baski: siparis gonderilmis / paketlenmis olsa da yeni baskisi paketlenmeyi bekler
    const tk = tekrarAt(no);
    if (tk) { if (l.at >= tk && !(orderOf(no) || {}).cancelled) waiting.push(row(no, { at: l.at, hold: holdOf(no) || '', tekrar: true })); continue; }
    if (packed[no]) continue;
    if (briefFinal(orderOf(no))) continue;
    if ((tyAny(no) || {}).del) continue;   // silinen Trendyol siparisi paketlenmez
    waiting.push(row(no, { at: l.at, hold: holdOf(no) || '' }));
  }
  for (const [k, at] of Object.entries(packed)) {
    const no = Number(k);
    // Tekrar baski paketi: Shopify'da siparis zaten "gonderildi" oldugu icin yeni "kargoya verildi" bilgisi gelmez; 3 gun rafta gorunur
    const tk = !!(tkRaw[k] && at >= tkRaw[k] && Date.now() - tkRaw[k] < Hazir.TEKRAR_MS);
    if (at >= t0) today.push(row(no, { at, by: by[k] || '', shipped: !tk && !!gone[k] && !(orderOf(no) || {}).cancelled, tekrar: tk }));
    // Shopify'da olmayan siparis (baska kanal) icin "kargoya verildi" bilgisi gelmez: 3 gun sonra raftan duser
    const unknown = (briefs.has(no) && !orderOf(no)) || !!tyAny(no);
    if (tk ? Date.now() - at < 3 * 864e5 && !(orderOf(no) || {}).cancelled : !gone[k] && !(unknown && Date.now() - at > 3 * 864e5)) shelf.push(row(no, { at, by: by[k] || '', old: at < t0, tekrar: tk }));
  }
  waiting.sort((a, b) => a.at - b.at || a.no - b.no); shelf.sort((a, b) => a.at - b.at || a.no - b.no); today.sort((a, b) => b.at - a.at || b.no - a.no);
  const data = { waiting, shelf, today, since, counts: { waiting: waiting.length, shelf: shelf.length, shelfOld: shelf.filter((x) => x.old).length, today: today.length,
    shelfCod: shelf.filter((x) => x.cod).length, shelfStd: shelf.filter((x) => !x.cod).length } };
  packListCache = { at: Date.now(), data };
  return data;
}
ipcMain.handle('pack-list', async (_e, force) => { try { return await packList(!!force); } catch (e) { return { error: e.message, waiting: [], shelf: [], today: [], counts: {} }; } });

// Renk kartlari: siyah disindaki cercevelerin rafina yapistirilir. Paketleme ekrani o renkte cerceve isteyince
// karttaki barkod okutulur; yanlis raftan cerceve alinirsa fis cikmaz.
ipcMain.handle('pack-cards', async () => {
  try {
    const seen = new Set(['BEYAZ', 'NATUREL']);
    try { for (const g of F.listOrders(downloadDir(), 30)) for (const f of g.files) { const key = Kod.colorKey(f.info && f.info.color); if (key && Kod.colorCode(key) && key !== 'SIYAH' && key !== 'CERCEVESIZ') seen.add(key); } } catch { /* */ }
    const cards = [...seen].map((key) => ({ key, label: Paket.frameOf(key).label || key, code: Kod.colorCode(key) })).filter((x) => x.code);
    const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:100mm 100mm;margin:0}*{box-sizing:border-box;margin:0}html,body{background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif}
section{width:100mm;height:100mm;padding:5mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;page-break-after:always;break-after:page}
section:last-child{page-break-after:auto;break-after:auto}
small{font-size:3.4mm;letter-spacing:.3mm}h1{font-size:15mm;line-height:1;letter-spacing:.5mm;border:1mm solid #000;padding:3mm 4mm;width:100%}
.b{display:flex;flex-direction:column;align-items:center;gap:1.2mm}.b span{font-size:3.6mm;letter-spacing:.8mm}p{font-size:3mm;line-height:1.35}
</style></head><body>${cards.map((x) => `<section><small>TUHALF · ÇERÇEVE RENGİ</small><h1>${esc(x.label.toLocaleUpperCase('tr'))}</h1>
<div class="b">${Kod.barsSvg(x.code, { moduleMm: 0.7, heightMm: 22 })}<span>${x.code}</span></div>
<p>Bu kartı ${esc(x.label)} çerçevelerin durduğu rafa yapıştırın.<br>Paketleme ekranı renk onayı isteyince barkodu okutun.</p></section>`).join('')}</body></html>`;
    openLabelWindow({ kind: 'cards', title: `Renk kartları · ${cards.length} adet`, items: [{ keys: [], title: cards.map((x) => x.label).join(', '), html, count: cards.length }], errors: [], note: 'Kargo firmasına hiçbir şey gönderilmez; kartlar etiket yazıcısından çıkar.' });
    return { ok: true, count: cards.length };
  } catch (e) { return { error: e.message }; }
});

// Ayarlari disa/ice aktar (ofisteki diger bilgisayarlar icin; gizli anahtarlar dahil)
ipcMain.handle('settings-export', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Ayarları dışa aktar', defaultPath: path.join(app.getPath('documents'), 'tuhalf-print-ayarlar.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return { canceled: true };
  // Teeinblue token'i dosyaya yazilmaz (butun Teeinblue hesabini acar): gereken bilgisayarda Tercihler'den ayrica girilir
  const { photoshopPath, downloadDir: _d, card, trendyol: _t, ...rest } = config.data;
  fs.writeFileSync(r.filePath, JSON.stringify({ tuhalfPrintAyarlari: 1, ...rest }, null, 2));
  log('ok', 'Ayarlar dışa aktarıldı: ' + r.filePath);
  return { ok: true, file: r.filePath };
});
ipcMain.handle('settings-import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Ayarları içe aktar', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return { canceled: true };
  let j;
  try { j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (e) { return { error: 'Dosya okunamadı: ' + e.message }; }
  if (!j || !j.tuhalfPrintAyarlari) return { error: 'Bu bir Tuhalf Print ayar dosyası değil.' };
  const allowed = ['shop', 'clientId', 'clientSecret', 'apiVersion', 'firstOrderNo', 'intervalMin', 'lookbackDays', 'dayEnd', 'print', 'kargo'];
  const patch = {};
  for (const key of allowed) if (j[key] !== undefined) patch[key] = j[key];
  if (patch.kargo) patch.kargo = K.mergeImportedKargo(config.data.kargo, patch.kargo);   // yazici ve etiket kagidi bu bilgisayarinkiyle kalir
  config.set(patch); kargoCache = null;
  log('ok', 'Ayarlar içe aktarıldı: ' + Object.keys(patch).join(', '));
  schedule(); pushStatus(); send('refresh');
  return { ok: true, config: safeConfig() };
});

// ---------- Sifirlama: programin olusturdugu klasor ve dosyalari kalici sil ----------
ipcMain.handle('reset-files', async () => {
  if (status.job || status.running) return { error: 'Şu an bir işlem sürüyor, bitince tekrar deneyin.' };
  const root = downloadDir();
  const days = root && fs.existsSync(root) ? F.listDayFolders(root) : [];
  let files = 0;
  const count = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) count(p); else files++; } };
  for (const d of days) try { count(d.path); } catch { /* */ }
  // Trendyol kayitlari silinmez; paketlenmemis siparislerin dosyasi Trendyol ekranindan yeniden indirilir
  const tyOpen = Object.values(tyAll()).filter((t) => t && !t.del && !packedDone(t.no)).length;
  const r = await ask({
    type: 'warning', title: 'Dosyaları resetle', noLink: true, defaultId: 0, cancelId: 0, danger: true,
    buttons: ['İptal', 'Kalıcı olarak sil'],
    message: days.length ? `${days.length} sipariş klasörü ve içindeki ${files} dosya kalıcı olarak silinecek.` : 'Silinecek sipariş klasörü yok. İndirme ve baskı geçmişi sıfırlanacak.',
    detail: `Klasör: ${root}\n${path.basename(root)} klasörünün kendisi silinmez; sadece içindeki sipariş klasörleri (gün-ay-yıl-SIPARISLER) silinir.\nİndirilen dosyalar, dizilmiş kaynaklar ve hazırlanmış PSD sayfaları silinir; indirme ve baskı geçmişi sıfırlanır. Bu işlem geri alınamaz.\n\nSonra Tercihler > Sıfırlama'dan "Yeniden indir" ile istediğin siparişten itibaren temiz başlayabilirsin. O zamana kadar sadece yeni gelen siparişler otomatik iner.`
      + (tyOpen ? `\n\nTrendyol: ${tyOpen} açık siparişin baskı dosyası da silinir (kayıtları kalır). Dosyalar kendiliğinden geri inmez; Trendyol ekranında “Yeniden indir”e basılır.` : ''),
  });
  if (r.response !== 1) return { canceled: true };
  const failed = [];
  for (const d of days) { try { fs.rmSync(d.path, { recursive: true, force: true }); } catch (e) { failed.push(d.name); } }
  try { fs.rmSync(path.join(app.getPath('userData'), 'thumbs'), { recursive: true, force: true }); } catch { /* */ }
  state.data.downloaded = []; state.data.arranged = {}; state.data.printed = {}; state.data.printedOff = {}; state.data.arrangedAt = Date.now(); state.data.forceLay = {};
  try { fs.rmSync(Shared.fileOf(root), { force: true }); } catch { /* */ }
  state.data.resetAt = Date.now(); state.data.ordersSeenAt = Date.now();
  state.save(); detailCache = null;
  if (failed.length) log('warn', `Bazı klasörler silinemedi (açık olabilir): ${failed.join(', ')}`);
  log('ok', `Sıfırlandı: ${days.length - failed.length} klasör, ${files} dosya silindi. İndirme ve baskı geçmişi temizlendi.`);
  if (tyOpen) log('warn', `${tyOpen} açık Trendyol siparişinin baskı dosyası da silindi: Trendyol ekranında “Yeniden indir”e basın.`);
  send('refresh');
  return { ok: true, folders: days.length - failed.length, files, failed };
});

ipcMain.handle('open-in-ps', async (_e, p) => {
  if (!p || !fs.existsSync(p)) return { error: 'Dosya bulunamadı.' };
  const m = /\.psd$/i.test(p) ? sheetMeta(p) : null;
  const iptal = m ? [...new Set((m.items || []).filter((i) => !i.card && isCancelled(i.order)).map((i) => '#' + i.order))] : [];
  if (m && !(state.data.printed || {})[p]) {
    await freshenSoon((m.items || []).map((i) => i.order));
    const eski = F.staleOrders(m, F.fileTimes(downloadDir()));
    if (eski.length) {
      const c = await ask({ type: 'warning', title: 'Tasarımı güncellenen sipariş var', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Yine de aç'],
        message: `${path.basename(p, '.psd')} sayfasında ${eski.map((n) => '#' + n).join(', ')} tasarımının eski hali var.`, detail: 'Basmadan önce sayfa kartındaki “Yeni tasarımla yeniden diz”e basın.' });
      if (c.response !== 1) return { canceled: true };
    }
  }
  if (iptal.length) {
    const c = await ask({ type: 'warning', title: 'İptal edilen sipariş var', noLink: true, defaultId: 0, cancelId: 0, buttons: ['Vazgeç', 'Yine de aç'],
      message: `${path.basename(p, '.psd')} sayfasında iptal edilen sipariş var: ${iptal.join(', ')}`, detail: 'Basmadan önce o tasarımı çıkarın ya da sayfa kartından “İptali çıkar, yeniden diz”e basın.' });
    if (c.response !== 1) return { canceled: true };
  }
  const minFill = Number(config.data.print.minFill) || 0;
  if (m && minFill && fillOfMeta(m) < minFill) {
    const c = await ask({ type: 'warning', title: 'Sayfa tam dolu değil', noLink: true, defaultId: 0, cancelId: 0, buttons: ['İptal', 'Yine de aç'],
      message: `${path.basename(p, '.psd')} %${fillOfMeta(m)} dolu. Photoshop'ta açıp basmak istiyor musunuz?`, detail: m.printerName ? `Bu sayfa ${m.printerName} yazıcısında basılmalı.` : '' });
    if (c.response !== 1) return { canceled: true };
  }
  const exe = PS.findPhotoshop(config.data.photoshopPath);
  if (!exe) { shell.openPath(p); return { error: 'Photoshop bulunamadı, dosya varsayılan programla açıldı.' }; }
  const { spawn } = require('child_process');
  if (process.platform === 'darwin') spawn('open', ['-a', exe, p], { detached: true, stdio: 'ignore' }).unref();
  else spawn(exe, [p], { detached: true, stdio: 'ignore' }).unref();
  log('info', `${path.basename(p)} Photoshop'ta açılıyor…`);
  return { ok: true };
});
ipcMain.handle('redownload', (_e, from, unshipped) => {
  const n = parseInt(from, 10);
  if (!(n > 0)) return { error: 'Geçerli bir sipariş numarası girin.' };
  return checkNow({ redownloadFrom: n, unshipped: !!unshipped });
});
ipcMain.handle('build', async (_e, force) => { try { return await buildSheets(force); } catch (e) { log('error', e.message); return { error: e.message }; } });
ipcMain.handle('print', async (_e, paths, opts) => { try { return await printSheets(paths, opts); } catch (e) { log('error', e.message); return { error: e.message }; } });
// Program disinda (Bridge / Photoshop) basilan siparisler: dosyalari siradan cikar, "Elle" adli basilmis sayfa olarak kaydedilir
function handPrint(list, why) {
  const nos = [...new Set((list || []).map(Number).filter((n) => n > 0))];
  if (!nos.length) return { error: 'Sipariş numarası yazın (ör. 3231, 3238).' };
  if (status.job || purging) return { error: 'Başka bir işlem sürüyor, birazdan tekrar deneyin.' };
  const root = downloadDir(), lk = Shared.lock(root, 'sayfa-hazirlama', stationName());
  if (!lk.ok) return { error: `Şu an “${lk.by}” bilgisayarı sayfa hazırlıyor.` };
  try {
    syncShared();
    const all = F.pendingItems(root, config.data.print.portraitLocked, state.data.arranged || {});
    // Not karti ayri basilir: tasarimi elle basilmis sipariste de kart sirada kalir
    const items = all.items.filter((i) => nos.includes(i.order) && !i.note), ok = new Set();
    if (items.length) {
      const outDir = path.join(all.newestFolder, '_Sayfalar'); fs.mkdirSync(outDir, { recursive: true });
      let no = F.nextSheetNo(outDir);
      const list2 = printerList(), prOf = (i) => (list2.find((x) => x.sizes && x.sizes.map(normSize).includes(normSize(i.size))) || list2[0]).id;
      for (const p of list2) {
        const its = items.filter((i) => prOf(i) === p.id);
        if (!its.length) continue;
        for (const x of packAll(its, { ...packCfg(), card: null, width: p.width, maxLength: p.maxLength }, { force: true }).sheets) {
          const s = toSheet(p, x); s.fill = sheetFill(s); s.title = `Sayfa-${F.pad(no++)}-Elle`; s.out = path.join(outDir, s.title + '.psd');
          recordPrinted(s, { manual: true });
          for (const i of s.items) ok.add(i.order);
        }
      }
    }
    // Hazir ama basilmamis bir sayfada duran siparis: o sayfa "Baski al" ekranindan isaretlenir
    const onSheet = {}, missing = [];
    const printed = state.data.printed || {}, sheets = F.listSheets(root);
    for (const n of nos) if (!ok.has(n)) {
      const on = sheets.filter((s) => ((s.meta && s.meta.items) || []).some((i) => !i.card && Number(i.order) === n));
      if (on.some((s) => printed[s.path])) ok.add(n); else if (on.length) onSheet[n] = on.map((s) => s.name); else missing.push(n);
    }
    if (ok.size) log('ok', `${why ? `Basıldı sayıldı (${why})` : 'Elle basıldı olarak işaretlendi'}: ${[...ok].sort((a, b) => a - b).map((n) => '#' + n).join(', ')}`);
    send('refresh');
    return { ok: [...ok], onSheet, missing };
  } catch (e) { return { error: e.message }; }
  finally { Shared.unlock(root, 'sayfa-hazirlama', stationName()); }
}
// Elle basilan siparis hazir (basilmamis) bir sayfada duruyorsa "Baski al"da kalmaz: kalirsa o sayfa basilinca tasarim bir
// kez daha basilir. Sayfada yalnizca elle basilan siparislerin tasarimi varsa sayfa "basildi" isaretlenir; baska tasarim
// (baska siparis ya da not karti) da varsa onay sorulur: sayfa bozulur, elle basilan "basildi" sayilir, kalanlar yeniden dizilir.
async function handPrintSheets(list) {
  const r = handPrint(list);
  if (r.error) return r;
  // Isaretlenen (sirada duran tasarimi "Elle" sayfasina alinan) ve hazir sayfada oldugu icin isaretlenemeyen siparisler:
  // ikisinin de basilmamis bir sayfada tasarimi olabilir (cok urunlu siparis, 2 adetlik dosyanin bir kopyasi)
  const on = [...new Set([...(r.ok || []), ...Object.keys(r.onSheet || {}).map(Number)])], root = downloadDir();
  if (!on.length) return r;
  const mine = (i) => !i.card && !i.note && on.includes(Number(i.order));
  const other = (i) => !i.card && !mine(i) && !isCancelled(Number(i.order));   // tesekkur karti ve iptal edilen siparis sayilmaz
  const sheets = F.listSheets(root).filter((s) => !(state.data.printed || {})[s.path] && ((s.meta && s.meta.items) || []).some(mine));
  if (!sheets.length) return r;   // yalnizca not karti bir sayfada: kart ayri basilir, sayfasina dokunulmaz
  const whole = sheets.filter((s) => !s.meta.items.some(other)), mixed = sheets.filter((s) => s.meta.items.some(other));
  const nosOf = (s) => [...new Set(s.meta.items.filter(mine).map((i) => Number(i.order)))].sort((a, b) => a - b).map((n) => '#' + n).join(', ');
  const rest = (s) => s.meta.items.filter(other).length;
  const out = { sheetsMarked: [], sheetsUndone: [], sheetsFailed: [] };
  const ordersOf = (list2) => [...new Set(list2.flatMap((s) => s.meta.items.filter(mine).map((i) => Number(i.order))))];
  let undo = [];
  if (mixed.length) {
    const c = await ask({ type: 'question', title: 'Elle basılan sipariş hazır sayfada', noLink: true, defaultId: 1, cancelId: 0, buttons: ['Vazgeç', mixed.length === 1 ? 'Sayfayı boz, işaretle' : 'Sayfaları boz, işaretle'],
      message: mixed.length === 1 ? `${nosOf(mixed[0])}, ${mixed[0].name} sayfasında başka tasarımlarla birlikte duruyor.` : `Elle basılan siparişler ${mixed.length} hazır sayfada başka tasarımlarla birlikte duruyor.`,
      detail: bySheet(mixed.map((s) => `${s.name}: ${nosOf(s)} basıldı işaretlenir, kalan ${rest(s)} tasarım yeniden dizilir`)).join('\n')
        + '\nSayfa bozulur; kalan tasarımlar “Tasarımları diz”e döner, “Sayfaları hazırla” ile yeniden dizilir.\n' + (mixed.length === 1 ? 'Bu sayfa' : 'Bu sayfalar') + " Photoshop'ta açıksa kapatın, eskisini basmayın." });
    if (c.response === 1) undo = mixed;
  }
  if (!whole.length && !undo.length) return r;   // vazgecildi
  let undone = [];
  try {
    if (whole.length) {
      syncShared();
      const printed = { ...(state.data.printed || {}) }, off = { ...(state.data.printedOff || {}) };
      for (const s of whole) { printed[s.path] = Date.now(); delete off[s.path]; log('ok', `${s.name} basıldı olarak işaretlendi (${nosOf(s)} elle basıldı).`); }
      state.data.printed = printed; state.data.printedOff = off; state.save(); syncShared();
      out.sheetsMarked = bySheet(whole.map((s) => s.name));
    }
    if (undo.length) {
      const rr = await relaySheets(undo);
      undone = undo.filter((s) => !rr.failed.includes(s.name));
      out.sheetsFailed = bySheet(rr.failed); out.sheetsUndone = bySheet(undone.map((s) => s.name));
    }
  } catch (e) { out.sheetError = e.message; }
  // Sayfasi degisen siparisler yeniden degerlendirilir: bozulan sayfadan siraya donen tasarim "Elle" sayfasi olarak
  // basildi sayilir; sayfasi basildi isaretlenen siparis de basilmis gorunur (ilk seferde isaretlenen yeniden yazilmaz)
  const again = [...new Set([...ordersOf(undone), ...ordersOf(whole).filter((n) => !(r.ok || []).includes(n))])];
  const r2 = again.length ? handPrint(again) : { ok: [], onSheet: {}, missing: [] };
  if (r2.error) return { ...r, ...out, sheetError: out.sheetError || r2.error };
  const onSheet = { ...r2.onSheet };
  for (const [n, v] of Object.entries(r.onSheet || {})) if (!again.includes(Number(n))) onSheet[n] = v;
  send('refresh');
  return { ok: [...new Set([...(r.ok || []), ...r2.ok])], onSheet, missing: [...new Set([...(r.missing || []), ...r2.missing])], ...out };
}
ipcMain.handle('hand-printed', async (_e, text) => {
  try { return await handPrintSheets((String(text || '').match(/\d+/g) || []).map(Number)); }
  catch (e) { return { error: e.message }; }
});
// Kargo fisi yazdirilmis siparisler icin karar: basilanlar "Elle" sayfasi olur, basilmayanlar bir daha sorulmaz
ipcMain.handle('labeled-resolve', (_e, o) => {
  const printed = ((o && o.printed) || []).map(Number).filter((n) => n > 0), keep = ((o && o.keep) || []).map(Number).filter((n) => n > 0);
  let r = { ok: [], onSheet: {}, missing: [] };
  if (printed.length) { r = handPrint(printed, 'kargo fişi yazdırılmış'); if (r.error) return r; }
  if (keep.length) { keepLaid(keep); log('info', `Kargo fişi yazdırılmış olsa da dizilecek: ${keep.map((n) => '#' + n).join(', ')}`); }
  send('refresh');
  return { ...r, kept: keep };
});
ipcMain.handle('mark-printed', (_e, p, on) => {
  syncShared();
  const printed = { ...(state.data.printed || {}) };
  const off = { ...(state.data.printedOff || {}) };
  if (on) { printed[p] = Date.now(); delete off[p]; } else { delete printed[p]; off[p] = Date.now(); }
  state.data.printed = printed; state.data.printedOff = off; state.save();
  syncShared();
  log('ok', `${path.basename(p)} ${on ? 'basıldı olarak işaretlendi' : 'basılmadı olarak işaretlendi'}.`);
  send('refresh');
  return true;
});
ipcMain.handle('pick-card', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Kart tasarımı', extensions: ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd'] }] });
  if (r.canceled) return null;
  const src = r.filePaths[0];
  const dir = path.join(app.getPath('userData'), 'kart');
  fs.mkdirSync(dir, { recursive: true });
  const dst = path.join(dir, 'tesekkur-karti' + path.extname(src).toLowerCase());
  for (const f of fs.readdirSync(dir)) if (f.startsWith('tesekkur-karti')) try { fs.unlinkSync(path.join(dir, f)); } catch { /* */ }
  fs.copyFileSync(src, dst);
  const out = { file: dst, name: path.basename(src) };
  const img = nativeImage.createFromPath(dst);
  if (!img.isEmpty()) {
    const { width, height } = img.getSize();
    const dpi = config.data.print.dpi || 300;
    out.wMm = Math.round((width / dpi) * 254) / 10; out.hMm = Math.round((height / dpi) * 254) / 10;
  }
  config.set({ card: { ...config.data.card, file: dst, ...(out.wMm ? { wMm: out.wMm, hMm: out.hMm } : {}) } });
  log('ok', `Teşekkür kartı yüklendi: ${out.name}` + (out.wMm ? ` (${out.wMm} x ${out.hMm} mm @ ${config.data.print.dpi} dpi)` : ''));
  send('refresh');
  return { config: safeConfig(), card: out };
});
ipcMain.handle('card-thumb', async () => { const c = config.data.card; return c && c.file && fs.existsSync(c.file) ? thumb(c.file) : null; });
ipcMain.handle('open-path', (_e, p) => shell.openPath(p));
// ---------- Sag tik menusu (kes / kopyala / yapistir / tumunu sec) ----------
// Menu programin kendi arayuzunde cizilir; komut, odaktaki kutuya Chromium'un kendi duzenleme komutuyla uygulanir (geri al calisir).
const EDIT_CMDS = { cut: 'cut', copy: 'copy', paste: 'paste', selectAll: 'selectAll' };
ipcMain.handle('edit-cmd', (e, cmd) => {
  const fn = Object.prototype.hasOwnProperty.call(EDIT_CMDS, cmd) ? EDIT_CMDS[cmd] : null;
  if (!fn || !e.sender || e.sender.isDestroyed()) return false;
  e.sender[fn]();
  return true;
});
ipcMain.handle('clip-write', (_e, text) => { clipboard.writeText(String(text == null ? '' : text).slice(0, 20000)); return true; });
ipcMain.handle('clip-has', () => { try { return clipboard.readText().length > 0; } catch { return true; } });
// Baska sitenin acildigi pencerelerde (Geliver girisi) programin arayuzu yok: Windows'un kendi menusu, Turkce
function nativeEditMenu(w) {
  w.webContents.on('context-menu', (_e, p) => {
    const f = p.editFlags || {}, items = [];
    if (p.isEditable) items.push({ label: 'Kes', role: 'cut', enabled: !!f.canCut }, { label: 'Kopyala', role: 'copy', enabled: !!f.canCopy }, { label: 'Yapıştır', role: 'paste', enabled: !!f.canPaste },
      { type: 'separator' }, { label: 'Tümünü seç', role: 'selectAll', enabled: !!f.canSelectAll });
    else if (String(p.selectionText || '').trim()) items.push({ label: 'Kopyala', role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: w });
  });
}
ipcMain.handle('show-item', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('save-config', (_e, patch) => {
  if (patch.clientSecret === MASK) delete patch.clientSecret;
  if (patch.kargo) { if (patch.kargo.geliverToken === MASK) delete patch.kargo.geliverToken; if (patch.kargo.codKey === MASK) delete patch.kargo.codKey; kargoCache = null; }
  if (patch.kargo) {
    if (patch.kargo.paper !== undefined && !['100', 'own', 'a4x6'].includes(patch.kargo.paper)) delete patch.kargo.paper;
    for (const key of ['a4dx', 'a4dy']) if (patch.kargo[key] !== undefined) patch.kargo[key] = EtiketSayfa.shift(patch.kargo[key]);
  }
  if (patch.trendyol && patch.trendyol.tibToken === MASK) delete patch.trendyol.tibToken;
  // Trendyol API bilgileri: degismeyen gizli kutu oldugu gibi kalir; Satici ID yalnizca rakam
  if (patch.trendyol) {
    for (const k of ['apiKey', 'apiSecret']) { if (patch.trendyol[k] === MASK) delete patch.trendyol[k]; else if (patch.trendyol[k] !== undefined) patch.trendyol[k] = String(patch.trendyol[k] || '').trim(); }
    if (patch.trendyol.sellerId !== undefined) patch.trendyol.sellerId = String(patch.trendyol.sellerId == null ? '' : patch.trendyol.sellerId).replace(/\D/g, '').slice(0, 12);
  }
  // Token yalnizca Teeinblue'nun adresine gonderilir: baska bir adres kaydedilmez
  if (patch.trendyol && patch.trendyol.tibUrl !== undefined) { try { const u = String(patch.trendyol.tibUrl || '').trim(); patch.trendyol.tibUrl = u && Tib.endpoint(u) !== Tib.DEFAULT_URL ? Tib.endpoint(u) : ''; } catch { delete patch.trendyol.tibUrl; } }
  config.set(patch);
  tyArm();
  app.setLoginItemSettings({ openAtLogin: !!config.data.openAtLogin, args: ['--hidden'] });
  schedule(); pushStatus(); send('refresh');
  return { config: safeConfig(), photoshop: PS.findPhotoshop(config.data.photoshopPath) };
});
ipcMain.handle('pick', async (_e, kind) => {
  const r = kind === 'folder'
    ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
    : await dialog.showOpenDialog(win, { properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Photoshop', extensions: ['exe'] }] : [] });
  return r.canceled ? null : r.filePaths[0];
});

// ---------------- Pencere / tepsi ----------------
function createWindow(show) {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, show: false,
    backgroundColor: '#1e1e1e', title: 'Tuhalf Print', icon: ICON,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'win32' ? { titleBarOverlay: { color: '#1e1e1e', symbolColor: '#d6d6d6', height: 34 } } : {}),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'renderer', 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}
function showWindow() { if (!win) createWindow(true); win.show(); win.focus(); }

function createTray() {
  let img = nativeImage.createFromPath(TRAY_ICON);
  if (process.platform === 'darwin') img = img.resize({ width: 18, height: 18 });
  tray = new Tray(img);
  tray.setToolTip('Tuhalf Print');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Tuhalf Print\'i aç', click: showWindow },
    { label: 'Şimdi kontrol et', click: () => checkNow() },
    { label: 'Güncellemeleri kontrol et', click: () => { showWindow(); updater.check(true); } },
    { type: 'separator' },
    { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

app.on('second-instance', showWindow);
app.on('activate', showWindow);
app.on('before-quit', () => { quitting = true; });
app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.tuhalf.print');
  config = new JsonStore(path.join(app.getPath('userData'), 'config.json'), defaults());
  state = new JsonStore(path.join(app.getPath('userData'), 'state.json'), { downloaded: [], printed: {} });
  a4 = new A4Sheet(path.join(app.getPath('userData'), 'a4-sayfa.json'));
  // Adres hatalarinin son basarili okunma zamanlari (otomatik baski: adresi denetlenmemis siparis basilmaz)
  { const t = state.data.addrAt || {}; addrAt.cod = Number(t.cod) || 0; addrAt.gel = Number(t.gel) || 0; }
  importLegacy();
  // Ayar gecisi: dosyada kayitli surume bakilir (varsayilanlarla birlesmis veriye degil)
  const savedSchema = Number(config._read().schema) || 1;
  if (savedSchema < 3) {
    const pr = config.data.print;
    config.set({ schema: 3, print: {
      ...pr, rollWidthMm: 609.6, maxLengthMm: 720.01, gapMm: Math.max(1, Number(pr.gapMm) || 0),
      ...(savedSchema < 2 ? { portraitLocked: [] } : {}),
    } });
    log('info', 'Baskı ayarları güncellendi: sayfa 609,6 x 720,01 mm, tasarımlar arası en az 1 mm.');
  }
  if (savedSchema < 4) {
    // Yeni siparisler daha cabuk insin: 30 dk -> 5 dk (elle baska bir deger secildiyse dokunma)
    const im = Number(config.data.intervalMin) || 30;
    config.set({ schema: 4, intervalMin: im >= 30 ? 5 : im });
    if (im >= 30) log('info', 'Sipariş kontrol sıklığı 5 dakikaya indirildi.');
  }
  if (savedSchema < 5) {
    // Kargo fislerindeki gun filtresi kalkti: liste "Gonderilmedi / Tumu". Filtrenin daralttigi gun sayisi toparlanir
    const k = { ...(config.data.kargo || {}) };
    const n = k.range !== undefined ? Number(k.range) || 14 : Number(k.days) || 14;
    delete k.range;
    k.days = Math.min(60, Math.max(14, n));
    config.data.kargo = k; config.set({ schema: 5 });
  }
  updater = createUpdater({
    log, send, notify,
    // Is surerken, kontrol yapilirken ya da fis penceresi acikken guncelleme kurulmaz
    isBusy: () => !!status.job || !!status.running || purging || autoRunning || askWait.size > 0 || BrowserWindow.getAllWindows().some((w) => w !== win && !w.isDestroyed() && w.isVisible()),
    autoOn: () => config.data.autoUpdate !== false,
    beforeInstall: () => { quitting = true; clearTimeout(timer); if (tray) tray.destroy(); },
  });
  app.setLoginItemSettings({ openAtLogin: !!config.data.openAtLogin, args: ['--hidden'] });
  createWindow(!process.argv.includes('--hidden'));
  createTray();
  schedule();
  setTimeout(checkNow, 4000);
  tyBoot();
  // Uykudan donunce hemen kontrol et; zamanlayici bir sekilde durmussa her dakika toparla
  powerMonitor.on('resume', () => { log('info', 'Bilgisayar uykudan döndü, siparişler kontrol ediliyor…'); setTimeout(checkNow, 15000); });
  setInterval(() => {
    if (runStuck()) checkNow();
    else if (!status.running && status.nextCheck && Date.now() > status.nextCheck + 2 * 60000) checkNow();
  }, 60000);
  updater.start();
});
