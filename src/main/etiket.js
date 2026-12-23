'use strict';
// Geliver "Dinamik Etiket": Geliver etiketi 100x100 mm bir web sayfasi olarak verir (responsiveLabelURL).
// Gizli pencerede acilip PDF'e cevrilir; onizleme ve baski diger fislerle ayni yoldan gider.
const { BrowserWindow } = require('electron');

const cache = new Map();   // adres -> base64 PDF (ayni fis tekrar acilinca beklenmesin)
let active = 0; const queue = [];
const slot = () => (active < 3 ? (active++, Promise.resolve()) : new Promise((r) => queue.push(r)));
const free = () => { const n = queue.shift(); if (n) n(); else active--; };
const isGeliver = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'geliver.io' || x.hostname.endsWith('.geliver.io')); } catch { return false; } };

async function labelPdf(url, { allow = isGeliver, timeoutMs = 15000 } = {}) {
  if (!allow(url)) throw new Error('Geliver dinamik etiket vermedi');
  if (cache.has(url)) return cache.get(url);
  await slot();
  const w = new BrowserWindow({ show: false, width: 420, height: 420, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'geliver-etiket', backgroundThrottling: false } });
  let tm;
  try {
    const wc = w.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const work = (async () => {
      let status = 0;
      wc.on('did-navigate', (_e, _u, code) => { status = code; });
      await wc.loadURL(url);
      if (status >= 400) throw new Error('etiket alınamadı (HTTP ' + status + ')');
      const ok = await wc.executeJavaScript(`Promise.all([...document.images].map((i) => i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; })))
        .then(() => document.fonts.ready).then(() => new Promise((r) => setTimeout(r, 120))).then(() => document.body.innerText.trim().length > 20)`);
      if (!ok) throw new Error('etiket boş geldi');
      const pdf = await wc.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: { width: 100 / 25.4, height: 100 / 25.4 }, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
      return Buffer.from(pdf).toString('base64');
    })();
    const out = await Promise.race([work, new Promise((_r, rej) => { tm = setTimeout(() => rej(new Error('etiket zamanında yüklenmedi')), timeoutMs); })]);
    work.catch(() => {});
    cache.set(url, out); if (cache.size > 80) cache.delete(cache.keys().next().value);
    return out;
  } finally { clearTimeout(tm); if (!w.isDestroyed()) w.destroy(); free(); }
}
module.exports = { labelPdf, isGeliver };
