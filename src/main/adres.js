'use strict';
// Adresi hatali siparisin tasarimi basilmaz.
// "Adres hatalari" ekranindaki siparisler (kapida odeme: etiket sunucusunun adres denetimi; Geliver: gonderideki hata)
// siparis numarasina gore saklanir; boyle bir siparisin tasarimi adres duzelene kadar dizilmez, sayfasi basilmaz.
// Saf (Electron'suz) yardimcilar: test edilebilir.

const KEEP_MS = 60 * 864e5;     // bu kadar suredir gorulmeyen kayit sessizce duser
const SEEN_STEP = 6 * 3600e3;   // "son gorulme" bu araliktan sik yazilmaz (durum dosyasi her okumada degismesin)
const SHIPPED = ['SHIPPED', 'DELIVERED', 'RETURNED', 'RETURN_SHIPPED'];
const num = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };

// Hata metninin kisa hali (rozet, etkinlik satiri): ilk cumle; "— Shopify'da ... duzeltin" yonergesi ve "(adres-kontrol)" eki olmadan
function brief(e) {
  let t = String(e == null ? '' : e).replace(/\s+/g, ' ').trim();
  t = t.split(/\s[—–]\s/)[0];
  t = t.split(/(?<=[.!?])\s/)[0];
  t = t.replace(/\s*\([^)]*\)\s*$/, '').replace(/[\s.:;,!]+$/, '');
  return t.length > 60 ? t.slice(0, 57).trimEnd() + '…' : t;
}
// Bekletme nedeni: "Adres hatası: ilçe bulunamadı"
function reason(a) { const b = a ? brief(a.e) : ''; return 'Adres hatası' + (b ? ': ' + b : ''); }
const isReason = (h) => /^Adres hatası/.test(String(h || ''));

/**
 * Kargo listesinden adres hatalarini toplar.
 *   prev:  { [siparisNo]: { e: hata metni, s: 'cod' | 'geliver', at: ilk gorulme, seen: son gorulme } }
 *   out:   kargo listesi { cod: [...], geliver: [...], errors: [...] } (main.js loadKargo)
 *   codOk / gelOk: o kaynak bu sefer okunabildi mi
 * Donus: { next, added: [{ no, e, s }], cleared: [{ no, s }] }
 *
 * Bir kayit ancak duzeldigi KESINSE kalkar: kaynak okundu, siparis listede duruyor ve hatasi yok. Emin olunamayan
 * durumda (kaynak okunamadi, sunucu adresi denetleyemedi, siparis listede yok) eski karar gecerli kalir; aksi halde
 * gecici bir baglanti sorunu adresi hatali siparisi baskiya sokardi.
 */
function collect(prev, out, codOk, gelOk, now = Date.now()) {
  prev = prev && typeof prev === 'object' ? prev : {};
  out = out || {};
  // Kargo fisi alinabilen (ya da yola cikmis) bir gonderisi olan siparis: baska bir gonderisi hatali kalsa da adresi sorun degildir
  const gelSeen = new Set(), gelGood = new Set();
  for (const r of out.geliver || []) {
    const no = num(r && r.no); if (!no) continue;
    gelSeen.add(no);
    if (r.kind === 'ready' || SHIPPED.includes(r.status)) gelGood.add(no);
  }
  const codRow = new Map();
  for (const r of out.cod || []) { const no = num(r && r.no); if (no) codRow.set(no, r); }
  const cur = new Map();
  for (const e of out.errors || []) {
    const no = num(e && e.no); if (!no) continue;
    const s = e.source === 'cod' ? 'cod' : 'geliver';
    if (s === 'geliver' && gelGood.has(no)) continue;
    if (!cur.has(no)) cur.set(no, { e: String(e.error || '').replace(/\s+/g, ' ').trim().slice(0, 300), s });
  }
  const next = {}, added = [], cleared = [];
  for (const [no, v] of cur) {
    const p = prev[no];
    next[no] = { e: v.e, s: v.s, at: (p && p.at) || now, seen: p && p.seen && now - p.seen < SEEN_STEP ? p.seen : now };
    if (!p) added.push({ no, e: v.e, s: v.s });
  }
  for (const k of Object.keys(prev)) {
    const no = num(k), p = prev[k];
    if (!no || !p || typeof p !== 'object' || next[no]) continue;
    const c = codRow.get(no);
    // kontrol: sunucu bu sefer adresi denetleyemedi (islem siniri / DHL'e ulasilamadi) -> hatasiz sayilmaz
    const codClear = !!codOk && !!c && (!!c.etiketli || (!c.sorun && !c.kontrol));
    const gelClear = !!gelOk && gelSeen.has(no);
    if (codClear || gelClear) { cleared.push({ no, s: p.s }); continue; }
    if (now - (p.seen || p.at || 0) > KEEP_MS) continue;
    next[no] = p;
  }
  return { next, added, cleared };
}

// Otomatik baski (basinda kimse yokken) icin: siparisin adresi en az bir kez denetlendi mi?
// Kaynagi (kapida odeme listesi / Geliver listesi) siparis geldikten SONRA basariyla okunduysa denetlenmistir; listede
// hatasi varsa zaten bekletilir. createdAt: siparisin gelis ani · at: o kaynagin son basarili okunma ani (0 = hic okunmadi).
const CHECK_SLACK = 2 * 60000;   // siparis kargo listesine birkac saniyede duser; pay birakilir
function checkedSince(createdAt, at) {
  const c = typeof createdAt === 'number' ? createdAt : Date.parse(createdAt);
  return c > 0 && Number(at) > 0 && Number(at) - c >= CHECK_SLACK;
}

module.exports = { collect, brief, reason, isReason, checkedSince, KEEP_MS, SEEN_STEP, CHECK_SLACK };
