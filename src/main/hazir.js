'use strict';
// Hazirlanmis siparisler: kargo fisi yazdirilmis (ya da paketlenmis) ama tasarimi hala dizilecekler arasinda duranlar.
//
// Tasarim basilinca fisi pesine yazdirilir. Fisi yazdirilmis bir siparisin tasarimi hala sirada bekliyorsa buyuk
// olasilikla program disinda (Photoshop / Bridge) ya da dosyalar yeniden indirilmeden once basilmistir. Program bunu
// kendiliginden siradan CIKARMAZ (basilmamis bir tasarim kaybolmasin); personele sorar.
const SHIPPED = ['SHIPPED', 'DELIVERED', 'RETURNED', 'RETURN_SHIPPED'];
const time = (t) => { const x = typeof t === 'number' ? t : Date.parse(t); return x > 0 ? x : 0; };

/**
 * Kargo listesinden kanit haritasi cikarir.
 * @param prev   onceki harita { no: { at, seen, t } }
 * @param out    kargo listesi { cod: [...], geliver: [...] }
 * @param codOk  kapida odeme listesi okunabildi mi (okunamadiysa eski kanit korunur)
 * @param gelOk  Geliver listesi okunabildi mi
 * @returns { no: { at, seen, t } }  at: fisin yazdirildigi an (bilinmiyorsa 0), seen: kanitin ilk goruldugu an, t: 'cod' | 'gel'
 */
function collect(prev, out, codOk, gelOk, now = Date.now()) {
  prev = prev || {};
  const next = {};
  for (const [no, v] of Object.entries(prev)) if (v && ((v.t === 'cod' && !codOk) || (v.t === 'gel' && !gelOk))) next[no] = v;
  const put = (no, at, t) => {
    no = Number(no); if (!no) return;
    const p = prev[no], cur = next[no];
    next[no] = { at: Math.max(time(at), (cur && cur.at) || 0), seen: (p && p.seen) || now, t };
  };
  if (codOk) for (const r of (out && out.cod) || []) if (r.etiketli || r.printedAt || r.gonderim === 'FULFILLED') put(r.no, r.printedAt, 'cod');
  if (gelOk) for (const r of (out && out.geliver) || []) {
    // Geliver'in kendi durumu "etiket basildi" ise (panelden yazdirilmis) guncellenme zamani yaklasik yazdirma zamanidir
    if (r.printedAt) put(r.no, r.printedAt, 'gel');
    else if (r.status === 'LABEL_PRINTED') put(r.no, r.updatedAt, 'gel');
    else if (SHIPPED.includes(r.status)) put(r.no, 0, 'gel');
  }
  return next;
}

/**
 * Siparisin kargo fisi yazdirilmis / paketlenmis mi?
 * @param d  durum: { labeled, packed, forceLay, refreshed }
 * @returns null | { at, known }   known: zaman gercekten biliniyor (programdan yazdirildi / paketlendi)
 */
function info(d, no) {
  no = Number(no);
  if (!no || !d) return null;
  if ((d.forceLay || {})[no]) return null;                       // "basilmadi, dizilsin" denmis
  if (tekrar(d, no)) return null;                                // tekrar baski: bilerek yeniden basiliyor
  const l = (d.labeled || {})[no];
  const known = Math.max((l && l.at) || 0, time((d.packed || {})[no]));
  const at = known || (l && l.seen) || 0;
  if (!at) return null;
  if (time((d.refreshed || {})[no]) >= at) return null;          // tasarim fisten sonra duzeltildi: yeniden basilmali
  return { at, known: !!known };
}

/**
 * Paketlenmis siparis: paketi kapanmis, yani tasarimi basilmis demektir. Shopify'da "Gonderildi" olan siparis gibi
 * isi bitmistir: tasarimi dizilmez, yeniden indirilmez; sorulmaz da (paketleyen kisi zaten soylemistir).
 * Paketlendikten SONRA tasarimi duzeltilen ya da bilerek yeniden indirilen ("yeniden bas") siparis bunun disindadir.
 * "Geri al" ile paketlendi isareti kalkinca tasarim kendiliginden siraya doner.
 * @returns paketlenme ani | 0
 */
function packed(d, no) {
  no = Number(no);
  const at = time(((d && d.packed) || {})[no]);
  if (!at) return 0;
  if (tekrar(d, no)) return 0;
  return Math.max(time((d.refreshed || {})[no]), time((d.forceLay || {})[no])) >= at ? 0 : at;
}

/**
 * Tekrar baski: isi bitmis (gonderilmis ya da paketlenmis) bir siparisin tasarimi bilerek yeniden istenmis
 * (urun kirik gitti, kargo kayboldu). Istek, siparis YENIDEN paketlenene kadar gecerlidir (en fazla TEKRAR_MS):
 * o surede tasarim dizilir, "gonderildi / paketlendi / fisi yazdirildi" engeline takilmaz.
 * @param d  durum: { tekrar: { no: istek ani }, packed }
 * @returns istek ani | 0
 */
const TEKRAR_MS = 14 * 864e5;
function tekrar(d, no, now = Date.now()) {
  no = Number(no);
  const t = time(((d && d.tekrar) || {})[no]);
  if (!t || now - t > TEKRAR_MS) return 0;
  return time((d.packed || {})[no]) > t ? 0 : t;
}

/**
 * Fisi yazdirilmis bir siparisin sirada duran tasarimi "daha once basilmis" sayilir mi?
 * @param li        info() sonucu
 * @param fileTime  tasarim dosyasinin indirildigi an
 * @returns null | { at, sure }
 *   sure = dosya fisten SONRA inmis (yeniden indirilmis): neredeyse kesin daha once basilmis
 *   null = kanit yok, ya da olagan akis: dosya once inmis, fis az once (ayni vardiyada) yazdirilmis
 */
const FRESH_MS = 3 * 3600e3;
function judge(li, fileTime, now = Date.now()) {
  if (!li) return null;
  const ft = time(fileTime);
  if (li.known && ft > li.at) return { at: li.at, sure: true };
  if (li.known && now - li.at < FRESH_MS) return null;
  return { at: li.at, sure: false };
}

module.exports = { collect, info, packed, tekrar, judge, SHIPPED, FRESH_MS, TEKRAR_MS };
