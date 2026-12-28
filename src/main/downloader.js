'use strict';
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { sizeAndColor, buildName, isNoteName } = require('./naming');
const { orderDayFolderName, sizeDirName, workDirs, listOrders, listDayFolders, listImages } = require('./folders');

const QUERY = `query($cursor: String, $search: String) {
  orders(first: 50, after: $cursor, query: $search, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt cancelledAt edited displayFinancialStatus displayFulfillmentStatus paymentGatewayNames shippingLine { title }
      lineItems(first: 50) { nodes { id title quantity currentQuantity variantTitle customAttributes { key value } } }
    }
  }
}`;

function shopHost(s) { return String(s || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''); }
function base(cfg) { return cfg._baseUrl || `https://${shopHost(cfg.shop)}`; }

async function getToken(cfg) {
  const res = await fetch(`${base(cfg)}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Shopify erisim anahtari alinamadi (${res.status}). Mağaza adresi / Client ID / Secret kontrol edin.`);
  const j = JSON.parse(text);
  if (!j.access_token) throw new Error('Shopify erişim anahtarı boş döndü.');
  return j.access_token;
}

async function gql(cfg, token, variables, query = QUERY) {
  for (let i = 1; i <= 5; i++) {
    const res = await fetch(`${base(cfg)}/admin/api/${cfg.apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429) { await sleep(2000 * i); continue; }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Shopify sipariş sorgusu başarısız (${res.status}).`);
    if (j.errors) {
      const t = JSON.stringify(j.errors);
      if (t.includes('THROTTLED')) { await sleep(2000 * i); continue; }
      const err = new Error('Shopify hatası: ' + t.slice(0, 300));
      err.gqlErrors = t;
      throw err;
    }
    return j.data;
  }
  throw new Error('Shopify istek limiti aşıldı.');
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Dosyayi indirir, adini doner. Once gecici adla iner, tam inince yerine konur (yarim dosya gorunmez).
// keep: baski dosyasi kendi adiyla iniyor. Ayni adli dosya bu arada olusmussa (ayni tasarimi baska bir indirme koymus)
//   ikinci kopya URETILMEZ: eldeki dosya kalir, yeni inen atilir. Ayni tasarimdan iki dosya, iki baski demektir.
// keep degilse (".yeni-" ile baslayan gecici adlar): ad doluysa sonuna -Kopya2, -Kopya3... eklenir; cagiran dosyayi
//   hemen asil adina tasir.
// alive: () => kontrol hala gecerli mi. Degilse (bkz. runDownload) dosya yerine konmaz, stale isaretli hata firlatilir.
const staleErr = () => Object.assign(new Error('kontrol yarıda bırakıldı'), { stale: true });
async function downloadFile(url, dir, baseName, { keep = false, retryMs = 3000, alive = null } = {}) {
  let ext = path.extname(new URL(url).pathname).toLowerCase();
  const tmp = path.join(dir, `.indiriliyor-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  let lastErr;
  for (let i = 1; i <= 3; i++) {
    if (alive && !alive()) throw staleErr();
    try {
      const start = new Date();
      const res = await fetch(url, { signal: AbortSignal.timeout(5 * 60000) });   // buyuk dosya: 5 dk
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!ext) {
        const ct = res.headers.get('content-type') || '';
        ext = /jpe?g/.test(ct) ? '.jpg' : /pdf/.test(ct) ? '.pdf' : '.png';
      }
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
      if (alive && !alive()) throw staleErr();   // indirme surerken kontrol eskidi: dosya yerine konmaz
      let target = path.join(dir, baseName + ext);
      if (keep && fs.existsSync(target)) { fs.rmSync(tmp, { force: true }); return path.basename(target); }
      for (let n = 2; fs.existsSync(target); n++) target = path.join(dir, `${baseName}-Kopya${n}${ext}`);
      // Dosya zamani = indirmenin basladigi an: tasarim sonradan Teeinblue'da duzeltilirse karsilastirilir
      try { fs.utimesSync(tmp, start, start); } catch { /* */ }
      fs.renameSync(tmp, target);
      return path.basename(target);
    } catch (e) {
      lastErr = e;
      try { fs.rmSync(tmp, { force: true }); } catch { /* */ }
      if (e && e.stale) throw e;
      await sleep(retryMs * i);
    }
  }
  throw lastErr;
}

// Siparis duzenlendiyse (Shopify > Siparisi duzenle) kaldirilan urunler currentQuantity=0 olarak listede kalir.
// Sadece guncel urunler basilir. Olcu/renk degisikligi icin eklenen yeni urunde Teeinblue linki olmaz;
// tasarim, ayni urunun kaldirilan satirindan alinir.
const qtyNow = (li) => (li.currentQuantity == null ? li.quantity : li.currentQuantity);
function printItems(lineItems, colorWords) {
  const nodes = lineItems || [];
  const linksOf = (li) => (li.customAttributes || []).filter((a) => /^_tib_design_link_\d+$/.test(a.key) && a.value)
    .sort((a, b) => parseInt(a.key.replace(/\D/g, ''), 10) - parseInt(b.key.replace(/\D/g, ''), 10));
  const isCustom = (li) => (li.customAttributes || []).some((a) => a.key === '_customization_id' && a.value);
  const pool = nodes.filter((li) => qtyNow(li) <= 0 && linksOf(li).length);
  const items = [], others = []; let missing = false;
  for (const li of nodes) {
    const q = qtyNow(li);
    if (q <= 0) continue;
    let links = linksOf(li), moved = false;
    if (!links.length && !isCustom(li)) {
      const i = pool.findIndex((r) => r.title === li.title);
      if (i >= 0) { links = linksOf(pool[i]); pool.splice(i, 1); moved = true; }
    }
    // Baskisi olmayan urun (or. bos cerceve): basilmaz ama pakete girer; paketleme ekrani "others" ile gosterir
    if (!links.length) { if (isCustom(li)) missing = true; else others.push({ title: li.title, variant: li.variantTitle || '', qty: q }); continue; }
    const sc = sizeAndColor(li.variantTitle, colorWords);
    for (const l of links) items.push({ url: l.value, size: sc.size, color: sc.color, qty: q, title: li.title, moved });
  }
  return { items, missing, others };
}

// Ayni adli dosya (uzanti haric) son gun klasorlerinde ya da _Dizildi altinda var mi
function existsAny(root, baseName) {
  let days = [];
  try { days = fs.readdirSync(root).filter((d) => /SIPARISLER$/i.test(d)).map((d) => path.join(root, d)); } catch { return false; }
  for (const d of days) {
    for (const dir of workDirs(d).flatMap((w) => [w, path.join(w, '_Dizildi')])) {
      try { if (fs.readdirSync(dir).some((f) => f.slice(0, f.length - path.extname(f).length) === baseName)) return true; } catch { /* */ }
    }
  }
  return false;
}

/**
 * Yeni siparislerin baski dosyalarini indirir.
 * @param cfg  ayarlar
 *   cfg.alive  () => bu kontrol hala gecerli mi (verilmezse hep gecerli). Her sipariste ve her indirme denemesinde sorulur.
 *     Kontrol eskidiyse (bilgisayar kontrolun ortasinda uyudu, kontrol takildi ya da yerine yenisi basladi) kalan
 *     siparisler islenmez, o an inen dosya yerine konmaz, sonuc aborted: true doner.
 *     Eldeki siparis listesi o an alinmis bir goruntudur: uyuyup uyanan kontrol, bu arada iptal edilmis ya da
 *     duzenlenmis siparisin tasarimini indirir; yenisiyle ust uste binen kontrol ayni tasarimi ikinci kez getirir.
 * @param done Set<string> daha once indirilen siparis id'leri (yerinde guncellenir)
 * @param log  (level, msg) => void
 */
async function runDownload(cfg, done, log) {
  if (!cfg.shop || !cfg.clientId || !cfg.clientSecret) throw new Error('Ayarlar eksik: mağaza adresini ve Shopify bilgilerini girin.');
  const token = await getToken(cfg);
  const since = new Date(Date.now() - cfg.lookbackDays * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
  const orders = [];
  let cursor = null, page;
  do {
    page = await gql(cfg, token, { cursor, search: `created_at:>='${since}'` });
    orders.push(...page.orders.nodes);
    cursor = page.orders.pageInfo.endCursor;
  } while (page.orders.pageInfo.hasNextPage);

  // Klasor: siparisin GELDIGI gun (indirildigi an degil). Ornek: 15.11 23:50'de gelen siparis 15-11-..-SIPARISLER
  const usedFolders = new Set();
  const result = { checked: orders.length, files: [], pending: [], errors: [], folder: null, folderName: '', force: [], links: null };

  // Yeniden indirme modu: bu numaradan itibaren daha once indirilmis siparisler de tekrar indirilir
  const redo = Number(cfg.redownloadFrom) > 0 ? Number(cfg.redownloadFrom) : 0;
  result.redo = redo;
  orders.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  result.payments = orders.map(payInfo);   // odeme durumu: havale bekleyen / iptal siparisler basilmaz
  const alive = () => !cfg.alive || cfg.alive();
  for (const o of orders) {
    if (!alive()) { result.aborted = true; break; }
    const orderNo = parseInt(String(o.name).replace(/\D/g, ''), 10);
    if (o.cancelledAt) continue;
    if (redo) { if (orderNo < redo) continue; if (cfg.redownloadOnly && orderNo !== Number(cfg.redownloadOnly)) continue;
      if (cfg.redownloadUnshipped && o.displayFulfillmentStatus === 'FULFILLED') { result.shipped = (result.shipped || 0) + 1; continue; }
      // Kargo fisi yazdirilmis / paketlenmis siparis: hazirlanmis, yeniden basilmasin diye inmez
      if (cfg.redownloadSkip && cfg.redownloadSkip.has(orderNo)) {
        if (cfg.redownloadPacked && cfg.redownloadPacked.has(orderNo)) result.packedSkip = (result.packedSkip || 0) + 1; else result.prepared = (result.prepared || 0) + 1;
        continue;
      } }
    else {
      if (done.has(o.id)) {
        // Indirildikten sonra Shopify'da duzenlendiyse (olcu/renk/urun degisikligi) dosyalari guncelle
        if (o.edited && cfg.downloadDir) await syncEdited(cfg, o, orderNo, result, log);
        continue;
      }
      if (cfg.ignoreBefore && Date.parse(o.createdAt) < cfg.ignoreBefore) continue;   // resetten onceki siparis
      if (cfg.firstOrderNo > 0 && orderNo < cfg.firstOrderNo) continue;
    }
    const ageMin = (Date.now() - Date.parse(o.createdAt)) / 60000;
    if (ageMin < cfg.renderWaitMin) {
      const kalan = cfg.renderWaitMin - ageMin;
      result.pending.push(`#${orderNo} (tasarım dosyası hazırlanıyor, ~${Math.max(1, Math.ceil(kalan))} dk sonra iner)`);
      result.retryInMs = Math.min(result.retryInMs || Infinity, kalan * 60000 + 30000);
      continue;
    }

    const { items, missing } = printItems(o.lineItems.nodes, cfg.colorWords);
    if (missing) {
      result.pending.push(`#${orderNo} (baskı linki henüz yok)`);
      result.retryInMs = Math.min(result.retryInMs || Infinity, 3 * 60000);
      if (ageMin >= cfg.missingWarnMin) log('warn', `#${orderNo} siparişinde baskı linki ${Math.round(ageMin)} dakikadır oluşmadı.`);
      continue;
    }
    if (!items.length) { done.add(o.id); continue; }   // baski urunu yok
    const folderName = orderDayFolderName(o.createdAt);
    const outDir = path.join(cfg.downloadDir, folderName);
    fs.mkdirSync(outDir, { recursive: true });
    try {
      let i = 0;
      for (const it of items) {
        i++;
        const baseName = buildName(orderNo, it, i, items.length);
        // Tasarimin dosyasi zaten yereldeyse (sirada ya da _Dizildi'de) yeniden inmez: ikinci kopya olusmaz.
        //  - yeni sipariste: cok urunlu siparisin bir tasarimi inmis, digeri Teeinblue'da henuz hazir olmadigi icin
        //    inememis ve siparis yeniden deneniyor; ya da program, inenleri kaydedemeden kapanmis
        //  - yeniden indirmede: daha once inmis siparis
        if (existsAny(cfg.downloadDir, baseName)) {
          // Tek siparis icin istendi: eldeki dosya guncel tasarimla degistirilir
          if (redo && cfg.redownloadOnly) { result.force.push({ order: orderNo, stem: baseName, url: it.url }); continue; }
          if (redo) result.skipped = (result.skipped || 0) + 1;
          continue; }
        const sub = sizeDirName(it.size);
        const dst = sub ? path.join(outDir, sub) : outDir;
        if (sub) fs.mkdirSync(dst, { recursive: true });
        const file = await downloadFile(it.url, dst, baseName, { keep: true, retryMs: cfg._retryMs, alive: cfg.alive });
        result.files.push(file);
        usedFolders.add(folderName); result.folder = outDir;
        log('ok', `İndirildi: ${file}`);
      }
      done.add(o.id);
    } catch (e) {
      if (e && e.stale) { result.aborted = true; break; }   // kontrol eskidi: siparis tamamlanmadi sayilir, yenisi tamamlar
      result.errors.push(`#${orderNo}: ${e.message}`);
      log('error', `#${orderNo} indirilemedi, sonra tekrar denenecek (${e.message})`);
    }
  }
  if (!redo) result.links = designLinks(orders, done, cfg.colorWords);
  result.folderName = [...usedFolders].join(', ');
  return result;
}

// ---------- Teeinblue'da sonradan duzeltilen tasarimlar ----------
// Teeinblue duzeltmede baski linkini degistirmez, ayni linkin arkasindaki resmi yeniler; Shopify'a da haber vermez.
// Bu yuzden henuz gonderilmemis son siparislerin linkleri tutulur ve dosyanin sunucudaki degisme zamanina bakilir.
function designLinks(orders, done, colorWords, days = 5) {
  const out = [];
  for (const o of orders) {
    if (o.cancelledAt || !done.has(o.id) || o.displayFulfillmentStatus === 'FULFILLED' || Date.now() - Date.parse(o.createdAt) > days * 864e5) continue;
    const no = parseInt(String(o.name).replace(/\D/g, ''), 10);
    const { items } = printItems(o.lineItems.nodes, colorWords);
    items.forEach((it, i) => out.push({ order: no, at: Date.parse(o.createdAt), stem: buildName(no, it, i + 1, items.length), url: it.url }));
  }
  return out;
}
const fresh = (url) => url + (url.includes('?') ? '&' : '?') + '_t=' + Date.now();   // ara bellekteki eski resim gelmesin
// Yereldeki dosyasi sunucudakinden eski olan tasarimlar
async function findStale(root, links, force) {
  const local = new Map();
  for (const g of listOrders(root, 30)) for (const f of g.files) {
    const stem = f.name.slice(0, f.name.length - path.extname(f.name).length);
    if (!local.has(stem) || f.status === 'pending') local.set(stem, { name: f.name, path: f.path, mtime: f.mtime, done: f.status === 'arranged' });
  }
  const list = links.map((l) => ({ ...l, local: local.get(l.stem) })).filter((l) => l.local), out = [];
  if (force) return list;
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < list.length) {
      const l = list[i++];
      try {
        const r = await fetch(fresh(l.url), { method: 'HEAD', signal: AbortSignal.timeout(8000) });
        const lm = Date.parse(r.headers.get('last-modified') || ''), date = Date.parse(r.headers.get('date') || '');
        if (!r.ok || !lm) continue;
        let skew = date ? Date.now() - date : 0;   // bilgisayarin saati yanlis olabilir
        if (Math.abs(skew) < 5000) skew = 0;
        if (lm + skew > l.local.mtime) out.push(l);
      } catch { /* ulasilamadi: sonraki kontrolde bakilir */ }
    }
  }));
  return out;
}
const md5 = async (f) => crypto.createHash('md5').update(await fs.promises.readFile(f)).digest('hex');
// Yeni dosyayi indirir, eskisini kaldirir. requeue: dosya _Dizildi'deyse baski icin yeniden siraya konur.
// true: degisti, false: icerik ayni. Yeni dosya tam inmeden eskisine dokunulmaz.
async function replaceDesign(l, { trash, requeue }) {
  const dir = path.dirname(l.local.path);
  const tmp = path.join(dir, await downloadFile(fresh(l.url), dir, '.yeni-' + l.stem));
  try {
    if ((await md5(tmp)) === (await md5(l.local.path))) {
      const t = fs.statSync(tmp).mtime; fs.utimesSync(l.local.path, t, t); fs.rmSync(tmp);
      return false;
    }
    await trash(l.local.path);
    fs.renameSync(tmp, path.join(l.local.done && requeue ? path.dirname(dir) : dir, l.stem + path.extname(tmp)));
    return true;
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* */ } throw e; }
}

// ---------- Numarayla indir / tekrar baski ----------
// Tek tasarimi her zaman yeniden indirir. Yerelde eski kopyasi varsa (old) once yenisi iner, sonra eskisi kaldirilir:
// indirme yarida kalirsa eldeki dosya kaybolmaz. Donus: yeni dosyanin adi.
async function fetchDesign({ url, dir, stem, old, trash }) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, await downloadFile(fresh(url), dir, '.yeni-' + stem));
  try {
    if (old && fs.existsSync(old)) await trash(old);
    const target = path.join(dir, stem + path.extname(tmp));
    if (fs.existsSync(target)) await trash(target);
    fs.renameSync(tmp, target);
    return path.basename(target);
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* */ } throw e; }
}
// Bu adlardaki dosyalar yerelde nerede? ad -> { pending, done }  (butun gun klasorleri; siradaki ve _Dizildi)
function localCopies(root, stems) {
  const out = new Map();
  for (const f of listDayFolders(root)) for (const d of workDirs(f.path)) {
    for (const [dir, key] of [[d, 'pending'], [path.join(d, '_Dizildi'), 'done']]) for (const x of listImages(dir)) {
      const st = x.name.slice(0, x.name.length - path.extname(x.name).length);
      if (!stems.has(st)) continue;
      const cur = out.get(st) || { pending: null, done: null };
      if (!cur[key] || x.mtime > cur[key].mtime) cur[key] = x;
      out.set(st, cur);
    }
  }
  return out;
}
/**
 * Yazilan siparis numarasinin tasarimlarini indirir ve dizilecekler arasina koyar ("numarayla indir" / tekrar baski).
 *   yerelde yok            -> siparisin geldigi gunun klasorune iner
 *   sirada bekliyor        -> dosyasi yenilenir (ikinci kopya olusmaz)
 *   dizilmis, sayfasi basilmamis -> dokunulmaz; sayfa adi doner (o sayfa basilinca is biter)
 *   dizilmis ve basilmis   -> yenisi iner, yeniden siraya girer (eski kopya kaldirilir)
 * @param o.items      printItems() sonucu
 * @param o.openSheets (dosyaAdi) => [bu dosyanin durdugu, henuz BASILMAMIS sayfalarin adi]
 * @param o.arranged   { dosyaAdi: dizilen kopya } yerinde guncellenir
 * @param o.only       Set(urun sirasi, 0'dan): yalnizca bu urunler (adlar yine butun listeye gore uretilir)
 * @returns { files: [inen dosya adi], kept: sirada olup yenilenen sayisi, onSheet: [sayfa adi] }
 */
async function fetchOrderDesigns(o) {
  const names = o.items.map((it, i) => buildName(o.no, it, i + 1, o.items.length));
  const copies = localCopies(o.root, new Set(names));
  const dayDir = path.join(o.root, orderDayFolderName(o.createdAt));
  const out = { files: [], kept: 0, onSheet: [] };
  for (let i = 0; i < o.items.length; i++) {
    if (o.only && !o.only.has(i)) continue;
    const it = o.items[i], stem = names[i], cp = copies.get(stem) || {};
    if (cp.pending) { out.files.push(await fetchDesign({ url: it.url, dir: path.dirname(cp.pending.path), stem, old: cp.pending.path, trash: o.trash })); out.kept++; continue; }
    if (cp.done) {
      const on = (o.openSheets && o.openSheets(cp.done.name)) || [];
      if (on.length) { for (const n of on) if (!out.onSheet.includes(n)) out.onSheet.push(n); continue; }
      out.files.push(await fetchDesign({ url: it.url, dir: path.dirname(path.dirname(cp.done.path)), stem, old: cp.done.path, trash: o.trash }));
      if (o.arranged) delete o.arranged[cp.done.name];
      continue;
    }
    const sub = sizeDirName(it.size);
    out.files.push(await fetchDesign({ url: it.url, dir: sub ? path.join(dayDir, sub) : dayDir, stem, trash: o.trash }));
  }
  return out;
}

// Duzenlenen siparis: beklenen dosya adlari yerelde yoksa eski dosyalar baski sirasindan cikarilir (_Duzenlendi) ve yenileri indirilir
async function syncEdited(cfg, o, orderNo, result, log) {
  const { items } = printItems(o.lineItems.nodes, cfg.colorWords);
  if (!items.length) return;
  const names = items.map((it, i) => buildName(orderNo, it, i + 1, items.length));
  if (Date.now() - Date.parse(o.createdAt) > 4 * 864e5) return;
  const outDir = path.join(cfg.downloadDir, orderDayFolderName(o.createdAt));
  // Siparisin klasoru/dosyalari yerelde yoksa (temizlenmis) dokunma
  const has = (d) => { try { return fs.readdirSync(d).some((f) => f.startsWith(orderNo + '-')); } catch { return false; } };
  const dirs = fs.existsSync(outDir) ? workDirs(outDir) : [];
  if (!dirs.some((d) => has(d) || has(path.join(d, '_Dizildi')))) return;
  if (names.every((n) => existsAny(cfg.downloadDir, n))) return;
  const want = new Set(names);
  // Siradaki (henuz dizilmemis) eski dosyalari kenara al
  let moved = 0, printedOld = false;
  for (const wd of dirs) {
    try {
      for (const f of fs.readdirSync(wd)) {
        const stem = f.slice(0, f.length - path.extname(f).length);
        if (!f.startsWith(orderNo + '-') || want.has(stem) || isNoteName(f)) continue;   // not karti urun degildir, yerinde kalir
        if (!fs.statSync(path.join(wd, f)).isFile()) continue;
        const dst = path.join(outDir, '_Duzenlendi'); fs.mkdirSync(dst, { recursive: true });
        fs.renameSync(path.join(wd, f), path.join(dst, f)); moved++;
      }
    } catch { /* */ }
    try { if (fs.readdirSync(path.join(wd, '_Dizildi')).some((f) => f.startsWith(orderNo + '-') && !isNoteName(f) && !want.has(f.slice(0, f.length - path.extname(f).length)))) printedOld = true; } catch { /* */ }
  }
  let i = 0;
  for (const it of items) {
    const bn = names[i++];
    if (existsAny(cfg.downloadDir, bn)) continue;
    try {
      const sub = sizeDirName(it.size), dst = sub ? path.join(outDir, sub) : outDir;
      fs.mkdirSync(dst, { recursive: true });
      const file = await downloadFile(it.url, dst, bn, { keep: true, retryMs: cfg._retryMs });
      result.files.push(file); result.folder = outDir;
      if (!(result.edited = result.edited || []).includes(orderNo)) result.edited.push(orderNo);
    } catch (e) { result.errors.push(`#${orderNo}: ${e.message}`); return; }
  }
  log('warn', `#${orderNo} Shopify'da düzenlenmiş; baskı dosyası güncellendi (${items.map((x) => [x.size, x.color].filter(Boolean).join(' ')).join(', ')}).${moved ? ' Eski dosya dizilecek tasarımlardan çıkarıldı.' : ''}${printedOld ? ' DİKKAT: eski ölçü sayfaya dizilmişti, basılmadıysa sayfayı kontrol edin.' : ''}`);
}

// ---------- Odeme durumu / baski bekletme ----------
const isCodText = (g) => /cash on delivery|\bcod\b|kap[ıi]da/i.test(g || '');
function payInfo(o) {
  return {
    no: parseInt(String(o.name).replace(/\D/g, ''), 10), cancelled: !!o.cancelledAt,
    financial: o.displayFinancialStatus || o.financial || '', gateways: o.paymentGatewayNames || o.gateways || [],
    shipping: (o.shippingLine && o.shippingLine.title) || o.shipping || '',
    shipped: (o.displayFulfillmentStatus || o.fulfillment) === 'FULFILLED',
  };
}
// Basilmamasi gereken siparis icin sebep, yoksa null.
// Odeme "bekleniyor" + kargo "Standart" (kapida odeme degil) = havale: para gelmeden kisiye ozel urun basilmaz.
function holdReason(p) {
  if (!p) return null;
  if (p.cancelled) return 'Sipariş iptal edildi';
  if (['REFUNDED', 'VOIDED'].includes(p.financial)) return 'Ödeme iade edildi';
  const cod = (p.gateways || []).some(isCodText) || isCodText(p.shipping);
  const unpaid = ['PENDING', 'PARTIALLY_PAID', 'EXPIRED'].includes(p.financial);
  const transfer = /standar/i.test(p.shipping) || (p.gateways || []).some((g) => /havale|eft|bank|banka|manual|manuel/i.test(g));
  if (unpaid && !cod && transfer) return 'Ödeme bekleniyor (havale)';
  return null;
}
// Belirli siparislerin guncel odeme durumunu getirir (bekletilenler yeniden kontrol edilir)
const STATUS_QUERY = `query($search: String) {
  orders(first: 100, query: $search) { nodes { name cancelledAt displayFulfillmentStatus displayFinancialStatus paymentGatewayNames shippingLine { title } } }
}`;
async function fetchPayStatuses(cfg, nos) {
  if (!nos.length || !cfg.shop || !cfg.clientId || !cfg.clientSecret) return [];
  const token = await getToken(cfg);
  const out = [];
  for (let i = 0; i < nos.length; i += 50) {
    const search = nos.slice(i, i + 50).map((n) => `name:#${n}`).join(' OR ');
    const d = await gql(cfg, token, { search }, STATUS_QUERY);
    out.push(...d.orders.nodes.map(payInfo));
  }
  return out;
}

// ---------- Siparisler sayfasi: detayli siparis bilgisi ----------
const DETAIL_FIELDS = (pii) => `
  id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus paymentGatewayNames
  totalPriceSet { shopMoney { amount currencyCode } }
  shippingLine { title }
  ${pii ? 'note shippingAddress { name city province } billingAddress { name } customer { displayName }' : ''}
  lineItems(first: 50) { nodes { title quantity currentQuantity variantTitle } }`;
const detailQuery = (pii) => `query($cursor: String, $search: String) {
  orders(first: 100, after: $cursor, query: $search, sortKey: CREATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes { ${DETAIL_FIELDS(pii)} }
  }
}`;

// Musterinin siparise biraktigi not + sepet ozellikleri (hediye paketi vb.). "_" ile baslayanlar sistem alanidir.
function orderNote(o) {
  // Teeinblue gibi uygulamalar siparise tasarim/onizleme linkleri ekler; bunlar musteri notu degildir.
  const isLink = (v) => /https?:\/\/|www\.|teeinblue|\.(png|jpe?g|webp|pdf)\b/i.test(v);
  const parts = [];
  const note = String(o.note || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !isLink(l) && !/^[-_=*•\s]+$/.test(l)).join('\n');
  if (note) parts.push(note);
  return parts.join('\n').slice(0, 1000);
}

// Shopify'dan son N gunun siparislerini ozet bilgileriyle getirir.
// Musteri adi/sehir "korunan musteri verisi" izni ister; izin yoksa bu alanlar olmadan tekrar dener.
async function fetchOrderDetails(cfg, days = 14) {
  if (!cfg.shop || !cfg.clientId || !cfg.clientSecret) throw new Error('Shopify bilgileri eksik.');
  cfg = { apiVersion: '2025-10', ...cfg };
  const token = await getToken(cfg);
  const since = new Date(Date.now() - days * 86400000).toISOString();
  async function all(pii) {
    const out = [];
    let cursor = null;
    for (let page = 0; page < 20; page++) {
      const d = await gql(cfg, token, { cursor, search: `created_at:>=${since}` }, detailQuery(pii));
      out.push(...d.orders.nodes);
      if (!d.orders.pageInfo.hasNextPage) break;
      cursor = d.orders.pageInfo.endCursor;
    }
    return out;
  }
  let nodes, pii = true;
  try { nodes = await all(true); }
  catch (e) {
    if (!/ACCESS_DENIED|access denied|not approved|protected customer|Customer object/i.test(e.gqlErrors || e.message)) throw e;
    pii = false; nodes = await all(false);
  }
  return {
    pii,
    orders: nodes.map((o) => {
      const no = parseInt(String(o.name).replace(/\D/g, ''), 10);
      const name = (o.shippingAddress && o.shippingAddress.name) || (o.billingAddress && o.billingAddress.name) || (o.customer && o.customer.displayName) || '';
      return {
        gid: o.id, no, name, city: (o.shippingAddress && (o.shippingAddress.city || o.shippingAddress.province)) || '',
        il: (o.shippingAddress && o.shippingAddress.province) || '', ilce: (o.shippingAddress && o.shippingAddress.city) || '',
        createdAt: o.createdAt, cancelled: !!o.cancelledAt,
        financial: o.displayFinancialStatus || '', fulfillment: o.displayFulfillmentStatus || '',
        gateways: o.paymentGatewayNames || [], shipping: (o.shippingLine && o.shippingLine.title) || '',
        total: o.totalPriceSet ? Number(o.totalPriceSet.shopMoney.amount) : null, currency: o.totalPriceSet ? o.totalPriceSet.shopMoney.currencyCode : '',
        items: (o.lineItems.nodes || []).filter((l) => qtyNow(l) > 0).map((l) => ({ title: l.title, variant: l.variantTitle || '', qty: qtyNow(l) })),
        note: orderNote(o),
      };
    }),
  };
}

// Siparislerin guncel teslimat adresi (adres hatasi duzeltmesi icin). gids: Shopify Order GID ya da sayisal id
const ADDR_QUERY = `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Order { id name phone shippingAddress { name address1 address2 city province provinceCode zip phone } } } }`;
async function fetchOrderAddresses(cfg, gids) {
  if (!gids.length || !cfg.shop || !cfg.clientId || !cfg.clientSecret) return {};
  cfg = { apiVersion: '2025-10', ...cfg };
  const token = await getToken(cfg);
  const ids = gids.map((g) => (String(g).startsWith('gid://') ? String(g) : `gid://shopify/Order/${String(g).replace(/\D/g, '')}`));
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const d = await gql(cfg, token, { ids: ids.slice(i, i + 50) }, ADDR_QUERY);
    for (const o of d.nodes || []) if (o && o.shippingAddress) out[o.id.replace(/\D/g, '')] = { ...o.shippingAddress, phone: o.shippingAddress.phone || o.phone || '' };
  }
  return out;
}

// Siparisler Shopify'da duruyor mu? Kimlikle sorulur: silinmis siparis icin Shopify "yok" (null) doner.
// Donus: { found: Map(sayisal kimlik -> { no, cancelled } | null), range: { oldest, newest } }; magaza ayarli degilse null.
//   found'da OLMAYAN kimlik = sorulamadi (yanit eksik / beklenmeyen). null = Shopify boyle bir siparis olmadigini soyledi.
//   range = Shopify'da okunabilen en eski / en yeni siparis numarasi (bkz. kargo.js goneShipments).
// Musteri bilgisi istemez (korunan musteri verisi izni olmayan hesapta da calisir).
const PRESENCE_QUERY = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Order { id name cancelledAt } }
  oldest: orders(first: 1, sortKey: CREATED_AT) { nodes { name } }
  newest: orders(first: 1, sortKey: CREATED_AT, reverse: true) { nodes { name } }
}`;
async function fetchOrderPresence(cfg, gids) {
  const ids = [...new Set((gids || []).map((g) => String(g == null ? '' : g).replace(/\D/g, '')).filter(Boolean))];
  if (!ids.length || !cfg.shop || !cfg.clientId || !cfg.clientSecret) return null;
  cfg = { apiVersion: '2025-10', ...cfg };
  const token = await getToken(cfg);
  const noOf = (name) => parseInt(String(name == null ? '' : name).replace(/\D/g, ''), 10) || null;
  const edge = (c) => (c && c.nodes && c.nodes[0] ? noOf(c.nodes[0].name) : null);
  const found = new Map();
  let range = null;
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const d = await gql(cfg, token, { ids: part.map((n) => `gid://shopify/Order/${n}`) }, PRESENCE_QUERY);
    const nodes = Array.isArray(d.nodes) ? d.nodes : [];
    if (nodes.length !== part.length) continue;   // yanit kimliklerle sirali eslesmiyor: bu parca "sorulamadi" sayilir
    part.forEach((n, ix) => {
      const o = nodes[ix];
      if (o === null) found.set(n, null);
      else if (o && o.id && String(o.id).replace(/\D/g, '') === n) found.set(n, { no: noOf(o.name), cancelled: !!o.cancelledAt });
    });
    const a = edge(d.oldest), b = edge(d.newest);
    if (a && b) range = { oldest: a, newest: b };
  }
  return { found, range };
}

// ---------- Paketleme: tek siparisin o anki hali (iptal, odeme, gonderim, urunler) ----------
// Paket kapanmadan hemen once Shopify'a sorulur: baski alindiktan sonra iptal edilen ya da degistirilen siparis burada yakalanir.
const PACK_FIELDS = (pii) => `
  id name createdAt cancelledAt edited tags displayFinancialStatus displayFulfillmentStatus paymentGatewayNames
  totalPriceSet { shopMoney { amount currencyCode } }
  totalOutstandingSet { shopMoney { amount } }
  shippingLine { title }
  ${pii ? 'note shippingAddress { name city province }' : ''}
  lineItems(first: 50) { nodes { id title quantity currentQuantity variantTitle customAttributes { key value } } }`;
const packQuery = (pii) => `query($search: String) { orders(first: 5, query: $search) { nodes { ${PACK_FIELDS(pii)} } } }`;
// Her okutmada yeniden anahtar istenmesin: erisim anahtari kisa sure bellekte tutulur
let tokenCache = null;
async function cachedToken(cfg) {
  const key = base(cfg) + '|' + cfg.clientId;
  if (tokenCache && tokenCache.key === key && Date.now() - tokenCache.at < 20 * 60000) return tokenCache.token;
  const token = await getToken(cfg);
  tokenCache = { key, token, at: Date.now() };
  return token;
}
async function fetchOrderForPack(cfg, no) {
  if (!cfg.shop || !cfg.clientId || !cfg.clientSecret) throw new Error('Shopify bilgileri eksik.');
  cfg = { apiVersion: '2025-10', ...cfg };
  const run = async (pii) => {
    for (let attempt = 0; ; attempt++) {
      const token = await cachedToken(cfg);
      try { return await gql(cfg, token, { search: `name:#${no}` }, packQuery(pii)); }
      catch (e) { if (attempt === 0 && /\((401|403)\)/.test(e.message)) { tokenCache = null; continue; } throw e; }
    }
  };
  let d, pii = true;
  try { d = await run(true); }
  catch (e) {
    if (!/ACCESS_DENIED|access denied|not approved|protected customer|Customer object/i.test(e.gqlErrors || e.message)) throw e;
    pii = false; d = await run(false);
  }
  const o = ((d.orders && d.orders.nodes) || []).find((x) => parseInt(String(x.name).replace(/\D/g, ''), 10) === Number(no));
  if (!o) return null;
  const a = o.shippingAddress || {};
  return {
    pii, gid: o.id, no: Number(no), name: a.name || '', city: a.city || a.province || '', il: a.province || '', ilce: a.city || '',
    createdAt: o.createdAt, cancelled: !!o.cancelledAt, cancelledAt: o.cancelledAt || null, edited: !!o.edited,
    financial: o.displayFinancialStatus || '', fulfillment: o.displayFulfillmentStatus || '',
    gateways: o.paymentGatewayNames || [], shipping: (o.shippingLine && o.shippingLine.title) || '',
    total: o.totalPriceSet ? Number(o.totalPriceSet.shopMoney.amount) : null, currency: o.totalPriceSet ? o.totalPriceSet.shopMoney.currencyCode : '',
    outstanding: o.totalOutstandingSet ? Number(o.totalOutstandingSet.shopMoney.amount) : null, tags: o.tags || [],
    note: orderNote(o), lineItems: (o.lineItems && o.lineItems.nodes) || [],
  };
}

// Paketleme listeleri: yalnizca listedeki siparislerin kisa bilgisi (musteri, iptal, odeme, gonderildi mi).
// Urunler istenmez (sorgu hafif kalsin); listede olmayan siparis Shopify'da yoktur.
const BRIEF_QUERY = (pii) => `query($search: String) {
  orders(first: 100, query: $search) { nodes { id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus paymentGatewayNames shippingLine { title }
    ${pii ? 'note shippingAddress { name city province }' : ''} } }
}`;
async function fetchOrderBriefs(cfg, nos) {
  if (!nos.length || !cfg.shop || !cfg.clientId || !cfg.clientSecret) return [];
  cfg = { apiVersion: '2025-10', ...cfg };
  const token = await cachedToken(cfg);
  const all = async (pii) => {
    const out = [];
    for (let i = 0; i < nos.length; i += 50) {
      const search = nos.slice(i, i + 50).map((n) => `name:#${n}`).join(' OR ');
      out.push(...(await gql(cfg, token, { search }, BRIEF_QUERY(pii))).orders.nodes);
    }
    return out;
  };
  let nodes;
  try { nodes = await all(true); }
  catch (e) {
    if (/\((401|403)\)/.test(e.message)) tokenCache = null;
    if (!/ACCESS_DENIED|access denied|not approved|protected customer|Customer object/i.test(e.gqlErrors || e.message)) throw e;
    nodes = await all(false);
  }
  const want = new Set(nos.map(Number));
  return nodes.map((o) => {
    const a = o.shippingAddress || {};
    return {
      gid: o.id, no: parseInt(String(o.name).replace(/\D/g, ''), 10), name: a.name || '', city: a.city || a.province || '', il: a.province || '', ilce: a.city || '',
      createdAt: o.createdAt, cancelled: !!o.cancelledAt, financial: o.displayFinancialStatus || '', fulfillment: o.displayFulfillmentStatus || '',
      gateways: o.paymentGatewayNames || [], shipping: (o.shippingLine && o.shippingLine.title) || '', note: orderNote(o),
    };
  }).filter((o) => want.has(o.no));
}

module.exports = { downloadFile, designLinks, findStale, replaceDesign, fetchDesign, fetchOrderDesigns, localCopies, printItems, orderNote, runDownload, shopHost, fetchOrderDetails, fetchPayStatuses, holdReason, payInfo, fetchOrderAddresses, fetchOrderPresence, fetchOrderForPack, fetchOrderBriefs, isCodText };
