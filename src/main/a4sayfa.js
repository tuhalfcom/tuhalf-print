'use strict';
// A4 etiket kagidi (6'li): "bekleyen sayfa". Termal etiket yazicisi yokken kargo fisi hemen yazdirilmaz; sirayla bu sayfanin
// gozlerine eklenir (1, 2, ... 6). Sayfa dolunca (6 fis) yazdirilir; yarim sayfa istenirse beklemeden yazdirilir.
// Bekleyen fisler bilgisayara ozeldir (yazici bu bilgisayara bagli) ve dosyada durur: program kapanip acilinca kaybolmaz.
// Burada yalnizca sayfanin kaydi tutulur; yazdirma ana surectedir (main.js: a4Submit).
const fs = require('fs');
const path = require('path');

const CAP = 6;         // bir sayfadaki goz
const KEEP_LAST = 18;  // "son yazdirilani yeniden yazdir" icin saklanan fis (en fazla uc sayfa)
// Son yazdirilan sayfa yalnizca kisa sure saklanir (kagit sikisirsa yeniden yazdirmak icin): fis resimlerinde alici adi ve
// adresi vardir, gereginden uzun durmasin. Bekleyen (yazdirilmamis) fisler sure dolsa da silinmez.
const LAST_TTL = 12 * 3600 * 1000;
const PNG = 'data:image/png;base64,';

// Fis: { src: PNG resmi (data adresi), title: goz altinda gorunen ad, keys: yazdirildi isaretinin anahtarlari }
const validSrc = (s) => typeof s === 'string' && s.startsWith(PNG) && s.length > PNG.length;
const cleanKeys = (k) => [...new Set((Array.isArray(k) ? k : []).filter((x) => typeof x === 'string' && x))];
const validItem = (i) => i && typeof i === 'object' && Number.isInteger(i.id) && validSrc(i.src);

class Sheet {
  constructor(file) {
    this.file = file;
    this.data = { items: [], last: [], lastAt: 0, seq: 0 };
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (j && Array.isArray(j.items)) {
        const items = j.items.filter(validItem), last = (Array.isArray(j.last) ? j.last : []).filter(validItem);
        this.data = { items, last, lastAt: Number(j.lastAt) || 0, seq: Math.max(Number(j.seq) || 0, ...items.map((i) => i.id), ...last.map((i) => i.id), 0) };
      }
    } catch { /* dosya yok ya da bozuk: bos sayfayla baslanir */ }
    this.expire();
  }
  // Suresi dolan "son yazdirilan" sayfa silinir (dosyadan da)
  expire(now = Date.now()) {
    if (!this.data.last.length || now - this.data.lastAt <= LAST_TTL) return false;
    this.data.last = []; this.data.lastAt = 0;
    try { this.save(); } catch { /* */ }
    return true;
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
    fs.renameSync(tmp, this.file);
  }
  count() { return this.data.items.length; }
  // Fisleri sayfaya ekler. Ayni siparisin fisi (ortak anahtar) sayfada zaten varsa yenisi onun yerine, ayni goze gecer: ayni fis iki goz tutmaz.
  // Donus: { added, replaced, index: [her fisin sayfadaki sirasi, 0'dan], skipped: resim olmayanlar }
  add(entries, now = Date.now()) {
    const out = { added: 0, replaced: 0, index: [], skipped: 0 };
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!e || !validSrc(e.src)) { out.skipped++; continue; }
      const keys = cleanKeys(e.keys), title = String(e.title || '').slice(0, 120);
      const at = keys.length ? this.data.items.findIndex((i) => i.keys.some((k) => keys.includes(k))) : -1;
      if (at >= 0) {
        const cur = this.data.items[at];
        this.data.items[at] = { ...cur, src: e.src, title: title || cur.title, keys: cleanKeys([...cur.keys, ...keys]), at: now };
        out.replaced++; out.index.push(at);
      } else {
        this.data.items.push({ id: ++this.data.seq, src: e.src, title, keys, at: now });
        out.added++; out.index.push(this.data.items.length - 1);
      }
    }
    if (out.added || out.replaced) this.save();
    return out;
  }
  // Yazdirilacak fisler: all = sayfadaki her sey (yarim sayfa dahil); degilse yalnizca dolan sayfalar (6'nin katlari)
  batch(all) { const n = all ? this.data.items.length : Math.floor(this.data.items.length / CAP) * CAP; return this.data.items.slice(0, n); }
  // Yazdirilan fisler sayfadan cikar; "son yazdirilan" olarak saklanir (kagit sikisirsa yeniden yazdirilabilsin)
  done(ids, now = Date.now()) {
    const set = new Set(ids), gone = this.data.items.filter((i) => set.has(i.id));
    if (!gone.length) return 0;
    this.data.items = this.data.items.filter((i) => !set.has(i.id));
    this.data.last = gone.slice(-KEEP_LAST); this.data.lastAt = now;
    this.save();
    return gone.length;
  }
  // Bir fisi sayfadan cikarir; cikarilan fis doner (yazdirildi isareti geri alinsin diye) ya da null
  remove(id) {
    const at = this.data.items.findIndex((i) => i.id === Number(id));
    if (at < 0) return null;
    const [it] = this.data.items.splice(at, 1);
    this.save();
    return it;
  }
  last(now = Date.now()) { this.expire(now); return this.data.last.slice(); }
  // Ekranlar icin ozet; withSrc: onizleme resimleriyle (fis penceresi)
  info(withSrc, now = Date.now()) {
    this.expire(now);
    const pick = (i) => (withSrc ? { id: i.id, title: i.title, keys: i.keys, at: i.at, src: i.src } : { id: i.id, title: i.title, keys: i.keys, at: i.at });
    return { cap: CAP, count: this.data.items.length, items: this.data.items.map(pick), last: { count: this.data.last.length, at: this.data.lastAt } };
  }
}

module.exports = { Sheet, CAP, KEEP_LAST, LAST_TTL };
