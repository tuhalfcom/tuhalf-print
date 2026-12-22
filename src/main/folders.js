'use strict';
const fs = require('fs');
const path = require('path');
const { parseName } = require('./naming');

const DAY_RE = /^(\d\d)-(\d\d)-(\d\d)-SIPARISLER$/;
const IMG_RE = /\.(png|jpe?g|tiff?|psd)$/i;

function pad(n) { return String(n).padStart(2, '0'); }

// Mesai bitisinden sonra -> ertesi gunun klasoru
function dayFolderName(now, dayEnd) {
  const [hh, mm] = String(dayEnd || '18:00').split(':').map(Number);
  const cut = new Date(now); cut.setHours(hh, mm || 0, 0, 0);
  const d = new Date(now);
  if (now >= cut) d.setDate(d.getDate() + 1);
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)}-SIPARISLER`;
}

// Siparisin geldigi gun (yerel saat) -> o gunun klasoru. 15.11'de gelen siparis 15-11-..-SIPARISLER'e gider.
function orderDayFolderName(date) {
  const d = new Date(date);
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)}-SIPARISLER`;
}

function dayKey(name) { const m = name.match(DAY_RE); return m ? `${m[3]}${m[2]}${m[1]}` : ''; }

function listDayFolders(root) {
  if (!root || !fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && DAY_RE.test(d.name))
    .map((d) => ({ name: d.name, path: path.join(root, d.name), key: dayKey(d.name) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// Klasor listesi onbellegi: klasorun degisim zamani ayniysa ve kisa sure gectiyse tekrar taranmaz
const IMG_CACHE = new Map();
function listImages(dir) {
  let dst;
  try { dst = fs.statSync(dir); } catch { return []; }
  const c = IMG_CACHE.get(dir);
  if (c && c.m === dst.mtimeMs && Date.now() - c.t < 15000) return c.list.map((x) => ({ ...x }));
  const list = fs.readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && IMG_RE.test(f.name) && !f.name.startsWith('.'))
    .map((f) => {
      const p = path.join(dir, f.name);
      let st; try { st = fs.statSync(p); } catch { return null; }
      return { name: f.name, path: p, mtime: st.mtimeMs, bytes: st.size, info: parseName(f.name) };
    }).filter(Boolean);
  IMG_CACHE.set(dir, { m: dst.mtimeMs, t: Date.now(), list });
  if (IMG_CACHE.size > 600) IMG_CACHE.delete(IMG_CACHE.keys().next().value);
  return list.map((x) => ({ ...x }));
}
const META_CACHE = new Map();
function readMeta(p) {
  try {
    const m = fs.statSync(p).mtimeMs;
    const c = META_CACHE.get(p);
    if (c && c.m === m) return c.v;
    const v = JSON.parse(fs.readFileSync(p, 'utf8'));
    META_CACHE.set(p, { m, v });
    return v;
  } catch { return null; }
}

// Gun klasoru icinde ebada gore alt klasorler (30x42, 50x70, 70x100...). "_" ile baslayanlar sistem klasoru.
const SIZE_DIR_RE = /^\d+(?:[.,]\d+)?x\d+(?:[.,]\d+)?$/i;
function sizeDirName(size) { const s = String(size || '').trim().replace(/×/g, 'x'); return SIZE_DIR_RE.test(s) ? s : ''; }
function workDirs(dayPath) {
  const out = [dayPath];
  try { for (const d of fs.readdirSync(dayPath, { withFileTypes: true })) if (d.isDirectory() && SIZE_DIR_RE.test(d.name)) out.push(path.join(dayPath, d.name)); } catch { /* */ }
  return out;
}

// Siparisler paneli: son N gun klasoru, dizilecek + dizildi (ebat alt klasorleri dahil)
function listOrders(root, days = 7) {
  const folders = listDayFolders(root).slice(-days).reverse();
  return folders.map((f) => {
    const dirs = workDirs(f.path);
    const pending = dirs.flatMap((d) => listImages(d)).map((x) => ({ ...x, status: 'pending' }));
    const done = dirs.flatMap((d) => listImages(path.join(d, '_Dizildi'))).map((x) => ({ ...x, status: 'arranged' }));
    const files = pending.concat(done).sort((a, b) => ((b.info?.order || 0) - (a.info?.order || 0)) || a.name.localeCompare(b.name));
    return { name: f.name, path: f.path, files };
  });
}

// Baskiya girecek ogeler (eskiden yeniye, adet kadar kopya).
// arranged: { dosyaAdi: dizilmis kopya sayisi } -> cok adetli dosyanin dizilen kopyalari tekrar gelmez
function pendingItems(root, lockList, arranged) {
  const lock = new Set((lockList || []).map((s) => String(s).toLowerCase()));
  const items = [], bad = [];
  let newest = null;
  for (const f of listDayFolders(root)) {
    for (const img of workDirs(f.path).flatMap((d) => listImages(d))) {
      if (!img.info) { bad.push(img.name); continue; }
      newest = f.path;
      const i = img.info;
      const doneCopies = (arranged && arranged[img.name]) || 0;
      for (let c = doneCopies + 1; c <= i.qty; c++) {
        items.push({
          id: `${img.name}#${c}`,
          name: img.name.replace(/\.[^.]+$/, '') + (i.qty > 1 ? ` (${c}/${i.qty})` : ''),
          file: img.path, fileName: img.name, folder: f.path,
          order: i.order, urun: i.urun, copy: c, size: i.size, color: i.color,
          w: i.wCm * 10, h: i.hCm * 10,
          lockPortrait: lock.has(i.size.toLowerCase()),
        });
      }
    }
  }
  items.sort((a, b) => (a.order - b.order) || (a.urun - b.urun) || (a.copy - b.copy));
  return { items, bad, newestFolder: newest };
}

// Siparisin parcalari (baski alti kodundaki "1/2" icin): siparis no -> { total, index: "urun-kopya" -> sira }
// Ayni urun sirasinda birden fazla dosya varsa (siparis duzenlenmis, eski dosya _Dizildi'de kalmis) en yenisi sayilir.
function orderPieces(root, days = 30) {
  const byOrder = new Map();
  for (const g of listOrders(root, days)) for (const f of g.files) {
    if (!f.info) continue;
    const m = byOrder.get(f.info.order) || new Map();
    const cur = m.get(f.info.urun);
    if (!cur || f.mtime > cur.mtime) m.set(f.info.urun, { urun: f.info.urun, qty: f.info.qty || 1, mtime: f.mtime });
    byOrder.set(f.info.order, m);
  }
  const out = new Map();
  for (const [no, m] of byOrder) {
    let k = 0;
    const index = new Map();
    for (const f of [...m.values()].sort((a, b) => a.urun - b.urun)) for (let c = 1; c <= f.qty; c++) index.set(`${f.urun}-${c}`, ++k);
    out.set(no, { total: k, index });
  }
  return out;
}

function listSheets(root) {
  const out = [];
  for (const f of listDayFolders(root).reverse()) {
    const dir = path.join(f.path, '_Sayfalar');
    if (!fs.existsSync(dir)) continue;
    for (const n of fs.readdirSync(dir).filter((x) => /^Sayfa-\d+(-[\w.]+)?\.psd$/i.test(x)).sort().reverse()) {
      const p = path.join(dir, n);
      const meta = readMeta(p.replace(/\.psd$/i, '.json'));
      out.push({ name: n.replace(/\.psd$/i, ''), path: p, folder: f.name, meta, mtime: fs.statSync(p).mtimeMs });
    }
  }
  return out;
}

// dosyaAdi -> [{ sheet, path, printedAt }]  (hangi sayfada, basildi mi)
function sheetIndex(root, printed) {
  const idx = new Map();
  for (const s of listSheets(root)) {
    if (!s.meta || !Array.isArray(s.meta.items)) continue;
    for (const it of s.meta.items) {
      if (!it.fileName || it.card) continue;
      if (!idx.has(it.fileName)) idx.set(it.fileName, []);
      const arr = idx.get(it.fileName);
      if (!arr.some((x) => x.path === s.path)) arr.push({ sheet: s.name, folder: s.folder, path: s.path, printedAt: (printed || {})[s.path] || null });
    }
  }
  return idx;
}

function nextSheetNo(outDir) {
  if (!fs.existsSync(outDir)) return 1;
  const nums = fs.readdirSync(outDir).map((n) => (n.match(/^Sayfa-(\d+)(?:-[\w.]+)?\.(psd|json)$/i) || [])[1]).filter(Boolean).map(Number);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

function moveToArranged(file) {
  if (!fs.existsSync(file)) return;
  const dir = path.join(path.dirname(file), '_Dizildi');
  fs.mkdirSync(dir, { recursive: true });
  let target = path.join(dir, path.basename(file));
  if (fs.existsSync(target)) target = target.replace(/(\.[^.]+)$/, `-${Date.now()}$1`);
  fs.renameSync(file, target);
}

module.exports = { orderPieces, sizeDirName, workDirs, dayFolderName, orderDayFolderName, listDayFolders, listImages, listOrders, pendingItems, listSheets, sheetIndex, nextSheetNo, moveToArranged, pad };
