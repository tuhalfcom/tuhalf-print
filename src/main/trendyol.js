'use strict';
// Trendyol siparisleri. Trendyol, Teeinblue ile konusmaz: kisisellestirme (isim, numara...) siparisten sonra mesajla gelir.
// Personel bu bilgiyi programa yazar; baski dosyasini Teeinblue uretir (teeinblue.js) ve dosya diger siparislerle ayni
// yoldan dizilir, basilir, paketlenir. Kargo barkodu Trendyol panelinden yazdirilir.
// Bu dosya isin Elektron'a bagli olmayan kismidir (test edilebilir): kayit, dosya adlari, hangi dosya inecek / kalkacak.
const crypto = require('crypto');
const { buildName } = require('./naming');

// Shopify siparis numarasi en cok 7 rakamdir (kod.js); Trendyol numaralari daha uzundur, ikisi karismaz.
// Baski alti kodu en cok 14 rakamlik siparis numarasi tasir.
const NO_MIN = 8, NO_MAX = 14;
const SIZE_OK = /^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/;
const KEEP_DAYS = 120, GONE_DAYS = 30, DAY = 864e5;

// Yazilan / yapistirilan Trendyol siparis numarasi -> sayi (gecersizse null)
function parseNo(text) {
  const s = String(text == null ? '' : text).replace(/\s+/g, '').replace(/^#/, '');
  if (!/^[1-9]\d*$/.test(s) || s.length < NO_MIN || s.length > NO_MAX) return null;
  return Number(s);
}

// Tasarimi belirleyen her sey: urun, varyant, sablon, yazilan degerler. Ayni ozet = ayni baski dosyasi.
function sigOf(it) {
  const v = it.values || {};
  return crypto.createHash('md5').update(JSON.stringify([Number(it.cid) || 0, Number(it.vid) || 0, Number(it.aid) || 0, String(it.tid || ''),
    Object.keys(v).sort().map((k) => [k, v[k]])])).digest('hex').slice(0, 16);
}

// Urunlerin baski dosyasi adlari (uzantisiz); Shopify siparisleriyle ayni kural: 1073...-50x70-Siyah[-Urun-1][-2Adet]
const stemsOf = (rec) => (rec.items || []).map((it, i) => buildName(rec.no, it, i + 1, rec.items.length));

const DESIGN_KEYS = ['did', 'dsig', 'dstat', 'derr', 'durl', 'dw', 'dh', 'dat', 'dtry'];
const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Pencereden gelen (ve main.js'in Teeinblue'ya dogrulattigi) bilgiden kayit olusturur.
 * Ayni urunun (id) tasarimi degismediyse Teeinblue isi ve yereldeki dosya bilgisi eski kayittan tasinir.
 * @returns { rec } ya da { error }
 */
function build(input, old, { now = Date.now(), station = '', newId } = {}) {
  const no = parseNo(input && input.no);
  if (!no) return { error: `Trendyol sipariş numarası ${NO_MIN}-${NO_MAX} rakamdır. Numarayı Trendyol panelindeki siparişten kopyalayın.` };
  const list = (input.items || []).filter(Boolean);
  if (!list.length) return { error: 'En az bir ürün ekleyin.' };
  if (list.length > 12) return { error: 'Bir siparişe en fazla 12 ürün eklenebilir.' };
  const prev = new Map(((old && !old.del && old.items) || []).map((it) => [it.id, it]));
  const seen = new Set(), items = [];
  for (const x of list) {
    if (!SIZE_OK.test(String(x.size || ''))) return { error: `“${clip(x.cname, 60)}” ürününün ebadı okunamadı (${clip(x.sizeLabel, 30) || 'ebat yok'}).` };
    if (!x.color) return { error: `“${clip(x.cname, 60)}” ürününün çerçeve rengi okunamadı.` };
    const qty = Math.trunc(Number(x.qty) || 1);
    if (qty < 1 || qty > 20) return { error: 'Adet 1 ile 20 arasında olmalı.' };
    const values = {};
    for (const [k, v] of Object.entries(x.values || {})) values[String(k)] = typeof v === 'boolean' ? v : String(v == null ? '' : v);
    const id = x.id && prev.has(x.id) && !seen.has(x.id) ? x.id : (newId ? newId() : crypto.randomBytes(5).toString('hex'));
    seen.add(id);
    const it = {
      id, cid: Number(x.cid), cname: clip(x.cname, 200), vid: Number(x.vid), size: String(x.size), color: String(x.color),
      sizeLabel: clip(x.sizeLabel, 40), colorLabel: clip(x.colorLabel, 40), aid: Number(x.aid), tid: String(x.tid || ''), tname: clip(x.tname, 120),
      values, lines: (x.lines || []).slice(0, 40).map((l) => [clip(l[0], 80), clip(l[1], 200)]), qty,
    };
    it.sig = sigOf(it);
    const p = prev.get(id);
    if (p) {
      if (p.fstem) { it.fstem = p.fstem; it.fsig = p.fsig || ''; }
      if (p.dsig === it.sig) for (const k of DESIGN_KEYS) if (p[k] !== undefined) it[k] = p[k];
    }
    items.push(it);
  }
  const rec = { no, name: clip(input.name, 80), msg: String(input.msg == null ? '' : input.msg).trim().slice(0, 1000),
    createdAt: (old && !old.del && old.createdAt) || now, at: now, by: station, items };
  return { rec };
}

// Urunun guncel tasarimi icin Teeinblue isi var mi / ne durumda?
//   'yok' (baslatilacak) | 'bekliyor' | 'hazir' | 'hata'
const designState = (it) => (it.dsig !== it.sig || !it.dstat ? 'yok' : it.dstat);
// Urunun guncel tasarimi bu adla yerine konmus mu?
const delivered = (it, stem) => it.fstem === stem && it.fsig === it.sig;
// Yereldeki dosyasi eski tasarima ait urun var mi? (duzeltme surerken eski hali dizilmesin, basilmasin)
const stale = (rec) => !!rec && !rec.del && (rec.items || []).some((it) => it.fstem && it.fsig !== it.sig);
// Musterinin mesaji var ama hicbir urunun hicbir alanina deger girilmemis: tasarim musterinin yazdiklari olmadan
// hazirlanmis demektir (alanlar okunamadan onaylanmis kayit), basilmamali. Kaydederken personele sorulur; onayladiysa
// kayit okEmpty ile isaretlenir ve sayilmaz (kisisellestirilmeyen urun). Onay her kayitta yeniden alinir.
const filled = (it) => Object.values((it && it.values) || {}).some((v) => (typeof v === 'boolean' ? v : String(v == null ? '' : v).trim() !== ''));
const unfilled = (rec) => !!rec && !rec.del && !rec.okEmpty && String(rec.msg || '').trim() !== '' && (rec.items || []).length > 0 && !(rec.items || []).some(filled);
// Baski dosyasi henuz uretilmemis (bekleyen ya da hatali) urun var mi?
const unfinished = (rec) => !!rec && !rec.del && (rec.items || []).some((it) => designState(it) !== 'hazir');

/**
 * Kayit ile yereldeki dosyalari karsilastirir; yapilacak isleri dondurur (dosyaya dokunmaz).
 * @param rec    kayit (silinmis kayit icin butun dosyalar kalkar)
 * @param local  bu siparisin yereldeki tasarim dosyalari: [{ stem, name, path, status: 'pending' | 'arranged' }]
 * @returns [{ op: 'download' | 'replace', i, id, sig, stem, url } | { op: 'remove', stem, name, path, status }]
 *   download: tasarimin dosyasi henuz yerine konmamis, insin.   replace: ayni adla eski tasarim duruyor, yenisiyle degissin.
 *   remove:   kayitta karsiligi kalmamis dosya (urun kaldirildi, ebat / renk / adet degisti, kayit silindi).
 * Dosyasi bir kez yerine konmus tasarim (fstem / fsig) sonradan klasorden silinirse kendiliginden yeniden INMEZ:
 * eski gun klasorleri temizlenince ya da dosyalar sifirlaninca basilmis siparisler yeniden siraya girmesin.
 */
function filePlan(rec, local) {
  const out = [];
  const gone = !rec || rec.del;
  const stems = gone ? [] : stemsOf(rec);
  const have = new Set((local || []).map((f) => f.stem));
  if (!gone) rec.items.forEach((it, i) => {
    if (designState(it) !== 'hazir' || !it.durl) return;
    const stem = stems[i];
    if (delivered(it, stem)) return;
    out.push({ op: have.has(stem) ? 'replace' : 'download', i, id: it.id, sig: it.sig, stem, url: it.durl });
  });
  const want = new Set(stems);
  for (const f of local || []) if (!want.has(f.stem)) out.push({ op: 'remove', stem: f.stem, name: f.name, path: f.path, status: f.status });
  return out;
}

// Paketleme: siparisin parcalari icin urun listesi (paket.js piecesFromItems)
const pieceItems = (rec) => (rec.items || []).map((it) => ({ size: it.size, color: it.color, qty: it.qty, title: it.cname }));

// ---------- Ortak durum (cok bilgisayar): siparis no -> kayit; en son degistirenin hali gecerli ----------
// Silinen kayit "silindi" olarak 30 gun tutulur (diger bilgisayar eski halini geri getirmesin).
function mergeShared(shared, mine, now = Date.now()) {
  const out = {};
  for (const src of [shared || {}, mine || {}]) for (const [k, r] of Object.entries(src)) {
    if (!r || typeof r !== 'object' || !(Number(r.at) > 0)) continue;
    const cur = out[k];
    if (!cur || cur.at < r.at) out[k] = r;
  }
  for (const [k, r] of Object.entries(out)) if (now - r.at > (r.del ? GONE_DAYS : KEEP_DAYS) * DAY) delete out[k];
  return out;
}

// ---------- Urun arama: yazilan / yapistirilan urun adina en yakin Teeinblue urunleri ----------
const TR = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'İ': 'i', 'I': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'Ç': 'c', 'Ğ': 'g', 'Ö': 'o', 'Ş': 's', 'Ü': 'u' };
const fold = (s) => String(s || '').replace(/[çğıİIöşüÇĞÖŞÜ]/g, (c) => TR[c]).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Shopify stok kodu: kgs_<Teeinblue urun no>_<varyant no>  (Trendyol'daki stok kodu ayniysa urun ve ebat dogrudan bulunur)
function parseSku(text) {
  const m = String(text || '').match(/kgs[_-](\d{4,12})[_-](\d{4,12})/i);
  return m ? { cid: Number(m[1]), vid: Number(m[2]) } : null;
}
// Trendyol'daki stok kodu ve barkod (urunler Trendyol'a bu duzende yuklendi):
//   stok kodu  TH-<urun no>-<SYH|BYZ|NTR>-<ebat>      or. TH-8124218507325-SYH-50x70
//   barkod     THTB<urun no><SYH|BYZ|NTR><ebat>       or. THTB8124218507325SYH5070
//   siparis satiri  "<urun adi> TH-<urun no>, 15 x 21"   (Trendyol siparis ekranindaki urun satiri: model kodu + ebat)
// urun no: urunun Shopify'daki urun numarasi (ilk yuklenen urunde Teeinblue urun numarasi). Donus: { pid, color, size };
// cerceve bulunamazsa color '' , ebat bulunamazsa size '' (urun yine bulunur); metinde kod yoksa null.
const TY_FRAMES = { SYH: 'Siyah', BYZ: 'Beyaz', NTR: 'Naturel' };
const TY_FRAME_WORDS = { siyah: 'Siyah', beyaz: 'Beyaz', naturel: 'Naturel' };
// Siparis satirindaki cerceve rengi. Urun adindaki renkler takim rengidir ("Siyah Beyaz Forma..."), cerceve degil:
// yalnizca "Renk: Siyah" / "Siyah Cerceve" gibi acik bir ifade ya da model kodundan SONRA gecen tek renk sayilir.
function frameOfLine(all, rest) {
  const f = fold(all);
  const m = f.match(/(?:renk|renk secenegi|cerceve rengi|cerceve)\s+(siyah|beyaz|naturel)(?![a-z0-9])/) || f.match(/(?:^|\s)(siyah|beyaz|naturel)\s+cerceve(?![a-z0-9])/);
  if (m) return TY_FRAME_WORDS[m[1]];
  const after = [...new Set(fold(rest).split(' ').filter((w) => TY_FRAME_WORDS[w]))];
  return after.length === 1 ? TY_FRAME_WORDS[after[0]] : '';
}
const sizeOfDigits = (d) => { const k = d.length === 6 ? 3 : 2; return `${Number(d.slice(0, k))}x${Number(d.slice(k))}`; };   // 5070, 70100, 100140
function parseTyCode(text) {
  const s = String(text || '');
  let m = s.match(/(?:^|[^A-Za-z0-9])TH-(\d{4,15})-([A-Za-z]{2,4})-(\d{2,3})\s*x\s*(\d{2,3})(?![A-Za-z0-9])/i);
  if (m) return { pid: m[1], color: TY_FRAMES[m[2].toUpperCase()] || '', size: `${Number(m[3])}x${Number(m[4])}` };
  m = s.match(/(?:^|[^A-Za-z0-9])THTB(\d{4,15})([A-Za-z]{2,4})(\d{4,6})(?![A-Za-z0-9])/i);
  if (m) return { pid: m[1], color: TY_FRAMES[m[2].toUpperCase()] || '', size: sizeOfDigits(m[3]) };
  // Siparis satiri: model kodu (TH-<urun no>) ve ardindan ebat ("15 x 21"); cerceve satirda yoksa elle secilir
  m = s.match(/(?:^|[^A-Za-z0-9])TH-(\d{4,15})(?![A-Za-z0-9-])/i);
  if (m) {
    const rest = s.slice(m.index + m[0].length), SZ = /(\d{2,3})\s*[xX×*]\s*(\d{2,3})(?!\d)/;
    const z = rest.match(SZ) || s.slice(0, m.index).match(SZ);
    return { pid: m[1], color: frameOfLine(s, rest), size: z ? `${Number(z[1])}x${Number(z[2])}` : '' };
  }
  return null;
}
// Koddaki urun: once magazadaki (Shopify) urun numarasi, yoksa Teeinblue urun numarasi
const campaignOfCode = (list, code) => (code && ((list || []).find((c) => c.pid && c.pid === code.pid) || (list || []).find((c) => String(c.id) === code.pid))) || null;
// Koddaki ebat ve cerceve: urunun o secenegi (tek eslesme varsa)
function variantOfCode(variants, code) {
  if (!code || !code.size || !code.color) return null;
  const hit = (variants || []).filter((v) => v.size === code.size && fold(v.color) === fold(code.color));
  return hit.length === 1 ? hit[0] : null;
}
function search(list, query, limit = 8) {
  const q = fold(query).split(' ').filter(Boolean);
  if (!q.length) return [];
  const rows = [];
  for (const c of list || []) {
    const name = fold(c.name), words = name.split(' ');
    let hit = 0, exact = 0;
    for (const t of q) {
      if (words.includes(t)) { hit++; exact++; }
      else if (t.length >= 2 && words.some((w) => w.startsWith(t))) hit++;
    }
    if (!hit) continue;
    // Butun kelimeleri tutan urunler once; sonra tam kelime sayisi, sonra adi kisa olan (fazladan kelimesi az)
    rows.push({ c, all: hit === q.length ? 1 : 0, hit, exact, extra: Math.max(0, words.length - q.length) });
  }
  rows.sort((a, b) => b.all - a.all || b.hit - a.hit || b.exact - a.exact || a.extra - b.extra || a.c.name.localeCompare(b.c.name, 'tr'));
  return rows.slice(0, limit).map((r) => r.c);
}

module.exports = { NO_MIN, NO_MAX, parseNo, sigOf, stemsOf, build, designState, delivered, stale, unfilled, unfinished, filePlan, pieceItems, mergeShared, fold, parseSku, parseTyCode, campaignOfCode, variantOfCode, search, DESIGN_KEYS };
