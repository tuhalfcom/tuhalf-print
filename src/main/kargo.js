'use strict';
// Kargo fisleri: Geliver gonderileri + tuhalf DHL kapida odeme etiket sunucusu.
// Elektron'a bagimli degildir (test edilebilir); baski main.js'te yapilir.

const GELIVER_API = 'https://api.geliver.io/api/v1';
const LABEL_READY = ['OFFER_ACCEPTED', 'TRACKING_CODE_CREATED', 'LABEL_PRINTED'];
const NEEDS_OFFER = ['CREATED', 'GOT_OFFERS'];
const STATUS_TR = {
  CREATED: 'Oluşturuldu', GOT_OFFERS: 'Teklif alındı', OFFER_ACCEPTED: 'Teklif kabul edildi', TRACKING_CODE_CREATED: 'Kod alındı',
  LABEL_PRINTED: 'Etiket basıldı', SHIPPED: 'Yolda', DELIVERED: 'Teslim edildi', CANCELED: 'İptal', RETURNED: 'İade',
  RETURN_SHIPPED: 'İade yolda', FAILED: 'Hatalı',
};

async function getJson(url, headers, fetchFn = fetch) {
  const r = await fetchFn(url, { headers: { Accept: 'application/json', ...headers } });
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch { /* */ }
  if (r.status === 401 || r.status === 403) { const e = new Error('Yetkisiz: erişim anahtarı yanlış ya da iptal edilmiş.'); e.status = r.status; throw e; }
  if (!r.ok) throw new Error(`HTTP ${r.status}${j && (j.additionalMessage || j.hata) ? ': ' + (j.additionalMessage || j.hata) : ''}`);
  if (!j) throw new Error('Sunucudan beklenmeyen yanıt.');
  return j;
}

// ---------- Geliver ----------
const pos = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const PREFERRED = /hepsi\s*-?\s*jet/i;   // daima calistigimiz kargo
function mapOffer(o) {
  return { id: o.id, provider: o.providerCode || '', service: o.providerServiceCode || '', total: pos(o.totalAmount) || pos(o.totalAmountLocal) || pos(o.amount), accepted: !!o.isAccepted };
}
// Gonderinin HepsiJet teklifi (birden fazlaysa en ucuzu)
function preferredOffer(s) {
  const list = ((s.offers && s.offers.list) || []).concat(s.offers && s.offers.cheapest ? [s.offers.cheapest] : []).map(mapOffer)
    .filter((o) => o.id && o.total && PREFERRED.test(o.provider + ' ' + o.service));
  list.sort((a, b) => a.total - b.total);
  return list[0] || null;
}
function mapShipment(s) {
  const o = s.order || {};
  const a = s.recipientAddress || {};
  const no = parseInt(String(o.orderCode || '').replace(/\D/g, ''), 10) || null;
  const cheapest = s.offers && s.offers.cheapest;
  const hj = preferredOffer(s);
  return {
    id: s.id, owner: s.owner || s.organizationID || null, no, gid: o.orderNumber || null, store: o.sourceIdentifier || '', createdAt: s.createdAt, updatedAt: s.updatedAt || null,
    name: a.name || '', city: a.cityName || a.city || '', district: a.districtName || a.district || '', address: [a.address1, a.address2].filter(Boolean).join(' '),
    phone: a.phone || '', status: s.statusCode || '', statusText: STATUS_TR[s.statusCode] || s.statusCode || '',
    provider: s.providerCode || (cheapest && cheapest.providerCode) || '', service: s.providerServiceCode || (cheapest && cheapest.providerServiceCode) || '',
    price: pos(s.totalAmount) || (hj && hj.total) || (cheapest ? pos(cheapest.totalAmount) : null),
    desi: pos(s.desi),
    hepsijet: hj,
    labelUrl: s.responsiveLabelURL || null, pdfUrl: s.labelURL || null,
    tracking: s.trackingNumber || s.barcode || '', trackingUrl: s.trackingUrl || '',
    hasError: !!s.hasError, error: s.lastErrorMessage || '',
  };
}

// Geliver bakiyesi (TL). Yanit bicimi kesin bilinmedigi icin esnek okunur; olmazsa organizasyon bilgisine bakilir.
function pickBalance(d) {
  if (d == null) return null;
  if (typeof d === 'number' || (typeof d === 'string' && d.trim() !== '' && Number.isFinite(Number(d)))) return Number(d);
  if (typeof d !== 'object') return null;
  const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  for (const key of ['balance', 'availableBalance', 'totalBalance', 'currentBalance']) if (num(d[key]) != null) return num(d[key]);
  if (num(d.creditBalance) != null) return num(d.creditBalance) - (num(d.debitBalance) || 0);
  for (const [key, v] of Object.entries(d)) if (/balance|bakiye/i.test(key) && !/debit|debt|bonus|limit|borc/i.test(key) && num(v) != null) return num(v);
  for (const v of Object.values(d)) if (v && typeof v === 'object') { const n = pickBalance(v); if (n != null) return n; }
  return null;
}
// Geliver panelinin kullandigi yol: /organizations -> /organizations/{id}/balance; olmazsa /user/balance
async function geliverBalance(token, fetchFn = fetch, orgId = null) {
  const H = { Authorization: 'Bearer ' + token };
  const notes = [];
  let org = orgId ? { id: orgId } : null;
  if (!org) {
    try {
      const j = await getJson(`${GELIVER_API}/organizations`, H, fetchFn);
      org = Array.isArray(j.data) ? j.data[0] : j.data;
    } catch (e) { notes.push('organizations: ' + e.message); }
  }
  if (org && org.id) {
    try {
      const j = await getJson(`${GELIVER_API}/organizations/${encodeURIComponent(org.id)}/balance`, H, fetchFn);
      const n = pickBalance(j.data !== undefined ? j.data : j);
      if (n != null) return n;
      notes.push('org balance yanıtı: ' + JSON.stringify(j).slice(0, 100));
    } catch (e) { notes.push('org balance: ' + e.message); }
  }
  try {
    const j = await getJson(`${GELIVER_API}/user/balance`, H, fetchFn);
    const n = pickBalance(j.data !== undefined ? j.data : j);
    if (n != null) return n;
    notes.push('user balance yanıtı: ' + JSON.stringify(j).slice(0, 100));
  } catch (e) { notes.push('user balance: ' + e.message); }
  if (org) { const n = pickBalance({ creditBalance: org.creditBalance, debitBalance: org.debitBalance }); if (n != null) return n; }
  throw new Error('Bakiye okunamadı (' + notes.join(' · ') + ')');
}
async function geliverShipment(token, id, fetchFn = fetch) {
  const j = await getJson(`${GELIVER_API}/shipments/${encodeURIComponent(id)}`, { Authorization: 'Bearer ' + token }, fetchFn);
  return mapShipment(j.data || {});
}
// Teklifi kabul et = etiketi satin al (bakiyeden duser)
async function geliverBuy(token, offerID, fetchFn = fetch) {
  const r = await fetchFn(`${GELIVER_API}/transactions`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ offerID }), signal: AbortSignal.timeout(120000),
  });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { /* */ }
  if (r.status === 402) throw new Error('Geliver bakiyesi yetersiz. Bakiye ekleyip tekrar deneyin.');
  if (!r.ok || (j && j.result === false)) throw new Error((j && (j.additionalMessage || j.message)) || `Geliver HTTP ${r.status}`);
  return j && j.data && j.data.id ? mapShipment(j.data) : null;
}

// Son N gunun Geliver gonderileri (en yeniden eskiye). maxPages: en fazla kac sayfa (sayfa basi 100 gonderi)
async function geliverShipments(token, days = 14, fetchFn = fetch, maxPages = 10) {
  if (!token) throw new Error('Geliver erişim anahtarı girilmemiş (Tercihler > Kargo).');
  const since = Date.now() - days * 864e5;
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const j = await getJson(`${GELIVER_API}/shipments?page=${page}&limit=100`, { Authorization: 'Bearer ' + token }, fetchFn);
    const rows = j.data || [];
    let older = false;
    for (const s of rows) { if (Date.parse(s.createdAt) < since) { older = true; continue; } out.push(mapShipment(s)); }
    if (older || !rows.length || page >= (j.totalPages || 1)) break;
  }
  return out;
}

// Siparisin gonderisini bulmak (paketleme): Geliver'in liste ucu yalnizca sayfa ve limit alir, siparise gore arama
// yoktur. Bu yuzden son gunlerin gonderileri bir kez cekilip Shopify siparis kimligine gore dizinlenir; sonra yalnizca
// ilk sayfa (en yeni 100 gonderi) eklenir. Dizin gonderinin KIMLIGINI bulmak icindir; guncel durumu cagiran taraf
// tek gonderi sorgusuyla (geliverShipment) alir.
function shipmentIndex({ days = 21, fullEveryMs = 6 * 3600e3, freshMs = 20000 } = {}) {
  let ix = null, busy = null;
  const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');
  const put = (s) => {
    if (!ix || !s || !s.id) return;
    const g = digits(s.gid);
    if (g) { if (!ix.byGid.has(g)) ix.byGid.set(g, new Map()); ix.byGid.get(g).set(s.id, s); }
    else if (s.no) { if (!ix.byNo.has(s.no)) ix.byNo.set(s.no, new Map()); ix.byNo.get(s.no).set(s.id, s); }
  };
  // mode 'any': eldeki dizin (yoksa kurulur) · 'fresh': en yeni gonderiler eklenmis hali
  async function load(token, mode = 'any', fetchFn) {
    if (!token) return null;
    if (busy) { try { await busy; } catch { /* asagida yeniden denenir */ } }
    const now = Date.now();
    const full = !ix || now - ix.fullAt > fullEveryMs;
    if (!full && (mode === 'any' || now - ix.at < freshMs)) return ix;
    busy = (async () => {
      const list = await geliverShipments(token, days, fetchFn, full ? 10 : 1);
      if (full) ix = { byGid: new Map(), byNo: new Map(), fullAt: Date.now(), at: 0 };
      for (const s of list) put(s);
      ix.at = Date.now();
    })();
    try { await busy; } finally { busy = null; }
    return ix;
  }
  // Siparisin gonderileri (dizindeki haliyle). Bulunamazsa en yeni gonderiler eklenip bir kez daha bakilir.
  // Shopify kimligi olan gonderi yalnizca kimlikle eslesir (baska magazanin ayni numarali siparisi karismasin).
  async function forOrder(token, no, gid, fetchFn) {
    const g = digits(gid);
    const pick = () => {
      if (!ix) return [];
      const a = g ? ix.byGid.get(g) : null;
      if (a && a.size) return [...a.values()];
      const b = ix.byNo.get(Number(no));
      return b ? [...b.values()] : [];
    };
    await load(token, 'any', fetchFn);
    let list = pick();
    if (!list.length) { await load(token, 'fresh', fetchFn); list = pick(); }
    return list;
  }
  return { load, forOrder, put };
}

// Gonderiyi siniflandir: ready (etiket basilabilir) | offer (teklif bekliyor) | done (yolda/teslim/iptal)
function geliverKind(s) {
  if (LABEL_READY.includes(s.status) && (s.labelUrl || s.pdfUrl)) return 'ready';
  if (NEEDS_OFFER.includes(s.status)) return 'offer';
  if (s.status === 'FAILED') return 'offer';
  return 'done';
}

// Adres hatasi: Geliver hata bildirdi ya da il/ilce bos (etiket alinamaz)
function geliverAddressError(s) {
  if (s.hasError && s.error) return s.error;
  if (s.hasError) return 'Geliver gönderide hata bildirdi';
  if (['CREATED', 'GOT_OFFERS', 'FAILED'].includes(s.status) && (!s.city || !s.district)) return !s.city ? 'İl bilgisi eksik' : 'İlçe bilgisi eksik';
  return null;
}

// Shopify'dan SILINMIS siparislerin gonderileri -> gonderi kimlikleri (Set).
// Siparis Shopify'dan silinse de Geliver'deki gonderisi durur; gonderilecek bir sey kalmadigi icin listelerden cikarilir.
//   suspects: bakilan gonderiler · all: listedeki butun gonderiler (kaynak eslestirmesi icin)
//   found:    Map(sayisal siparis kimligi -> siparis | null). Haritada OLMAYAN kimlik = sorulamadi.
//   range:    { oldest, newest } Shopify'da okunabilen en eski / en yeni siparis numarasi
// Bir gonderi ancak su kosullarin HEPSIYLE "silinmis siparis" sayilir; emin olunamayan gonderi listede kalir:
//   1) Shopify o kimlik icin "boyle bir siparis yok" dedi (null). Sorulamayan / okunamayan kimlik sayilmaz.
//   2) Ayni kaynaktan (magaza) baska bir gonderinin siparisi Shopify'da bulundu: kaynak bizim magaza.
//      (Baska bir magazanin ya da pazaryerinin gonderisi bizim Shopify'da hic bulunmaz; o silinmis degildir.)
//   3) Siparis numarasi Shopify'da okunabilen aralikta: "cok eski oldugu icin okunamiyor" (60 gun siniri) olamaz.
//      Ust sinirda pay vardir: en son gelen siparis(ler) silinmis olabilir.
const GONE_NEWEST_SLACK = 50;
function goneShipments(suspects, all, found, range) {
  const out = new Set();
  if (!found || !range || !(range.oldest > 0) || !(range.newest >= range.oldest)) return out;
  const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');
  const ours = new Set();
  for (const s of all || []) { const g = digits(s.gid); if (g && found.get(g)) ours.add(s.store || ''); }
  for (const s of suspects || []) {
    const g = digits(s.gid), no = Number(s.no);
    if (!g || found.get(g) !== null) continue;                                         // 1
    if (!ours.has(s.store || '')) continue;                                              // 2
    if (!(no > range.oldest && no <= range.newest + GONE_NEWEST_SLACK)) continue;        // 3
    out.add(s.id);
  }
  return out;
}

// Kargo listesinden (out = { geliver, errors }) Shopify'dan silinmis siparislerin gonderilerini cikarir.
//   - Kargosu ALINMAMIS gonderi (teklif bekleyen) listeden, adres hatalarindan ve dolayisiyla sayimlardan cikar.
//   - Kargosu alinmis gonderi listede kalir (Geliver'de iptal edilmesi gerekebilir); yalnizca adres hatasi sayilmaz.
//   - Iptal edilmis siparisin adres hatasi da gosterilmez (duzeltilecek bir sey yok); satiri listede kalir.
// Aga ve Elektron'a bagli degildir; Shopify sorulari disaridan verilir:
//   verdicts:   Map(gonderi kimligi -> { at, no }) kararlar; cagrilar arasinda saklanir
//   pay:        { no: { at } } siparisin Shopify'da numarayla en son ne zaman bulundugu
//   presenceFn: async (gids) -> { found, range } | null   kimlikle sor (bkz. goneShipments)
//   byNameFn:   async (nos)  -> Set(bulunan numaralar) | null   numarayla ara
//   onNew:      (satir) yeni karar verildiginde bir kez
// Sorulamayan (istek basarisiz / ayar eksik) hicbir sey silinmis sayilmaz. Karar GONE_RECHECK'te bir yeniden dogrulanir;
// siparis Shopify'da yeniden gorulurse karar geri alinir.
// GONE_MIN_AGE: yeni olusmus gonderi icin karar verilmez (yeni siparis Shopify aramasina birkac saniye gec dusebilir).
const GONE_RECHECK = 30 * 60000, PAY_FRESH = 11 * 60000, GONE_MIN_AGE = 10 * 60000;
async function pruneGone({ out, pay = {}, verdicts, now = Date.now(), presenceFn, byNameFn, onNew }) {
  const dg = (v) => String(v == null ? '' : v).replace(/\D/g, '');
  // Karardan SONRA Shopify o numarayi dondurduyse siparis duruyor demektir
  for (const r of out.geliver) { const v = verdicts.get(r.id); if (v && r.no && pay[r.no] && pay[r.no].at > v.at) verdicts.delete(r.id); }
  const errIds = new Set(out.errors.filter((e) => e.geliver).map((e) => e.id));
  const known = (r) => { const v = verdicts.get(r.id); return !!v && now - v.at < GONE_RECHECK; };
  // Kimlikle sorulacaklar: adres hatasi olanlar + kargosu alinmamis olup numarayla aramada donmeyenler
  const askRows = out.geliver.filter((r) => r.gid && r.kind !== 'done' && !known(r)
    && (errIds.has(r.id) || (r.kind === 'offer' && r.no && !(pay[r.no] && now - pay[r.no].at < PAY_FRESH))));
  let presence = null;
  if (askRows.length) {
    // Tanik: ayni kaynaktan, sorulmayan en yeni iki gonderi (kaynagin bizim magaza oldugunu gosterir)
    const asked = new Set(askRows.map((r) => r.id)), wit = [];
    for (const st of new Set(askRows.map((r) => r.store || ''))) wit.push(...out.geliver.filter((r) => r.gid && (r.store || '') === st && !asked.has(r.id) && !verdicts.has(r.id)).slice(0, 2));
    try { presence = await presenceFn(askRows.concat(wit).map((r) => r.gid)); } catch { presence = null; }
  }
  if (presence && presence.found) {
    const ids = goneShipments(askRows, out.geliver, presence.found, presence.range);
    const cand = askRows.filter((r) => ids.has(r.id) && r.no && !(Date.parse(r.createdAt) > now - GONE_MIN_AGE));
    // Ikinci kanit: numarayla aramada da yok. (Kimligi tutmayan ama numarasi duran siparis silinmis sayilmaz.)
    let byName = null;
    if (cand.length) { try { byName = await byNameFn(cand.map((r) => r.no)); } catch { byName = null; } }
    for (const r of cand) {
      if (!byName || byName.has(r.no)) continue;
      const first = !verdicts.has(r.id);
      verdicts.set(r.id, { at: now, no: r.no });
      if (first && onNew) { try { onNew(r); } catch { /* */ } }
    }
    // Yeniden dogrulamada siparis bulunduysa karar geri alinir
    for (const r of askRows) if (verdicts.has(r.id) && presence.found.get(dg(r.gid))) verdicts.delete(r.id);
  }
  // Listeden dusen (eskiyen) gonderilerin karari tutulmaz
  if (verdicts.size) { const live = new Set(out.geliver.map((r) => r.id)); for (const id of [...verdicts.keys()]) if (!live.has(id)) verdicts.delete(id); }
  // Iptal: Shopify'in kimlikle verdigi yanit kesindir; bu turda sorulamadiysa son bilinen odeme bilgisine bakilir
  const cancelled = (e) => {
    const o = presence && presence.found ? presence.found.get(dg(e.gid)) : undefined;
    if (o !== undefined) return !!(o && o.cancelled);
    return !!(e.no && pay[e.no] && pay[e.no].cancelled);
  };
  out.errors = out.errors.filter((e) => !(e.geliver && (verdicts.has(e.id) || cancelled(e))));
  out.geliver = out.geliver.filter((r) => !(r.kind === 'offer' && verdicts.has(r.id)));
  return out;
}

// ---------- Kapida odeme (tuhalf etiket sunucusu) ----------
function codBase(url) { return String(url || '').trim().replace(/\/+$/, ''); }

async function codOrders(cfg, days = 14, fetchFn = fetch) {
  if (!cfg.codUrl || !cfg.codKey) throw new Error('Kapıda ödeme etiket sunucusu ayarlanmamış (Tercihler > Kargo).');
  const j = await getJson(`${codBase(cfg.codUrl)}/api/kapida?gun=${days}`, { Authorization: 'Bearer ' + cfg.codKey }, fetchFn);
  return { orders: j.siparisler || [], test: !!j.deneme };
}

// Secilen siparislerin etiketlerini hazirlar (DHL'e kaydeder). { html, etiketler: [no], hatalar: [[ad, mesaj]], deneme }
async function codLabels(cfg, ids, fetchFn = fetch) {
  if (!ids.length) return { html: '', etiketler: [], hatalar: [] };
  return getJson(`${codBase(cfg.codUrl)}/api/etiket?ids=${encodeURIComponent(ids.join(','))}`, { Authorization: 'Bearer ' + cfg.codKey }, fetchFn);
}

// Personel adresi Shopify'da duzelttigini onaylar: siparisteki "adres-kontrol" etiketi kaldirilir
async function codAddressOk(cfg, gid, fetchFn = fetch) {
  const r = await fetchFn(`${codBase(cfg.codUrl)}/api/adres-onay`, { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.codKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: gid }) });
  if (!r.ok) throw new Error(r.status === 404 ? 'Etiket sunucusu güncel değil' : `Sunucu yanıtı: HTTP ${r.status}`);
  return r.json();
}

// Etiket sunucusu uzerinden siparis adresleri (Tuhalf Print'in Shopify izni yetmezse)
async function codAddresses(cfg, gids, fetchFn = fetch) {
  if (!gids.length || !cfg.codUrl || !cfg.codKey) return {};
  const ids = gids.map((g) => (String(g).startsWith('gid://') ? g : `gid://shopify/Order/${String(g).replace(/\D/g, '')}`));
  const j = await getJson(`${codBase(cfg.codUrl)}/api/adres?ids=${encodeURIComponent(ids.join(','))}`, { Authorization: 'Bearer ' + cfg.codKey }, fetchFn);
  return j.adresler || {};
}

// ---------- Adres hatasi duzeltme: Shopify adresini Geliver gonderisine aktar ----------
const IL = ['Adana','Adıyaman','Afyonkarahisar','Ağrı','Amasya','Ankara','Antalya','Artvin','Aydın','Balıkesir','Bilecik','Bingöl','Bitlis','Bolu','Burdur','Bursa','Çanakkale','Çankırı','Çorum','Denizli','Diyarbakır','Edirne','Elazığ','Erzincan','Erzurum','Eskişehir','Gaziantep','Giresun','Gümüşhane','Hakkari','Hatay','Isparta','Mersin','İstanbul','İzmir','Kars','Kastamonu','Kayseri','Kırklareli','Kırşehir','Kocaeli','Konya','Kütahya','Malatya','Manisa','Kahramanmaraş','Mardin','Muğla','Muş','Nevşehir','Niğde','Ordu','Rize','Sakarya','Samsun','Siirt','Sinop','Sivas','Tekirdağ','Tokat','Trabzon','Tunceli','Şanlıurfa','Uşak','Van','Yozgat','Zonguldak','Aksaray','Bayburt','Karaman','Kırıkkale','Batman','Şırnak','Bartın','Ardahan','Iğdır','Yalova','Karabük','Kilis','Osmaniye','Düzce'];
const TRMAP = { 'ı': 'i', 'ğ': 'g', 'ü': 'u', 'ş': 's', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u' };
function norm(x) {
  let t = String(x == null ? '' : x).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  t = t.replace(/[ıüşöçğâîû]/g, (h) => TRMAP[h]);
  return t.replace(/[^a-z0-9]+/g, ' ').trim();
}
const IL_KOD = Object.fromEntries(IL.map((n, i) => [norm(n), String(i + 1).padStart(2, '0')]));
IL_KOD[norm('Icel')] = '33'; IL_KOD[norm('Afyon')] = '03'; IL_KOD[norm('Maras')] = '46'; IL_KOD[norm('Urfa')] = '63'; IL_KOD[norm('Antep')] = '27';

// Il adayi listesi: once musterinin yazdigi sehir/adres, sonra Shopify'da secilen il.
// (Musteri ili yanlis secip adrese dogrusunu yazabiliyor: or. Il=Afyon, Sehir=Istanbul)
function cityCandidates(a) {
  const out = [];
  const add = (k) => { if (k && !out.includes(k)) out.push(k); };
  add(IL_KOD[norm(a.city)]);
  const text = ` ${norm([a.city, a.address1, a.address2].join(' '))} `;
  for (const [n, k] of Object.entries(IL_KOD)) if (text.includes(` ${n} `)) add(k);
  const pc = String(a.provinceCode || '').toUpperCase();
  if (/^TR-\d{1,2}$/.test(pc)) add(pc.slice(3).padStart(2, '0'));
  add(IL_KOD[norm(a.province)]);
  return out;
}
function cityCodeOf(a) {
  const pc = String(a.provinceCode || '').toUpperCase();
  if (/^TR-\d{1,2}$/.test(pc)) return pc.slice(3).padStart(2, '0');
  for (const f of [a.province, a.city]) { const k = IL_KOD[norm(f)]; if (k) return k; }
  return cityCandidates(a)[0] || null;
}
function shopifyIlOf(a) {
  const pc = String(a.provinceCode || '').toUpperCase();
  const k = /^TR-\d{1,2}$/.test(pc) ? pc.slice(3).padStart(2, '0') : IL_KOD[norm(a.province)];
  return k ? IL[Number(k) - 1] : '';
}

const districtCache = new Map();
async function geliverDistricts(token, cityCode, fetchFn = fetch) {
  if (!districtCache.has(cityCode)) {
    const j = await getJson(`${GELIVER_API}/districts?cityCode=${encodeURIComponent(cityCode)}&countryCode=TR`, { Authorization: 'Bearer ' + token }, fetchFn);
    districtCache.set(cityCode, j.data || []);
  }
  return districtCache.get(cityCode);
}

// Shopify adresini Geliver adres bicimine cevirir. { address } ya da { error }
function findDistrict(ds, ilAdi, a) {
  for (const field of [a.city, a.address2, a.address1]) {
    const t = ` ${norm(field)} `;
    const hits = ds.filter((x) => norm(x.name) && norm(x.name) !== norm(ilAdi) && t.includes(` ${norm(x.name)} `));
    if (hits.length) return hits.sort((x, y) => y.name.length - x.name.length)[0];
  }
  return null;
}
// Geliver telefonu +905XXXXXXXXX biciminde ister (05.., 5.., 90.., bosluk/tire olabilir)
function geliverPhone(...list) {
  for (const p of list) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('0090')) d = d.slice(4); else if (d.startsWith('90') && d.length === 12) d = d.slice(2);
    if (d.startsWith('0')) d = d.slice(1);
    if (/^5\d{9}$/.test(d)) return '+90' + d;
  }
  return '';
}

async function toGeliverAddress(token, a, fetchFn = fetch, fallbackPhone = '') {
  if (!a) return { error: 'Shopify adresi okunamadı' };
  const cands = cityCandidates(a);
  if (!cands.length) return { error: 'Shopify adresinde il bulunamadı — Shopify\'da “İl” alanını seçin' };
  let cityCode = null, d = null;
  for (const c of cands) {
    const found = findDistrict(await geliverDistricts(token, c, fetchFn), IL[Number(c) - 1] || '', a);
    if (found) { cityCode = c; d = found; break; }
  }
  if (!d) {
    // Ilce yazilmamis: sehir alani il adinin kendisiyse Merkez ilcesi
    for (const c of cands) {
      if (IL_KOD[norm(a.city)] !== c) continue;
      const m = (await geliverDistricts(token, c, fetchFn)).find((x) => norm(x.name) === 'merkez');
      if (m) { cityCode = c; d = m; break; }
    }
  }
  const iller = cands.map((c) => IL[Number(c) - 1]).join(' / ');
  if (!d) return { error: `Adreste ilçe bulunamadı (${iller}). Shopify'da adres satırına ya da “Şehir” alanına ilçeyi yazın, sonra Yenile.` };
  if (!geliverPhone(a.phone, fallbackPhone)) return { error: `Telefon numarası geçersiz (“${a.phone || 'boş'}”). Shopify'da teslimat adresindeki telefonu 05XX XXX XX XX biçiminde düzeltin, sonra Yenile.` };
  const ilAdi = IL[Number(cityCode) - 1];
  const sIl = shopifyIlOf(a);
  const name = a.name || [a.firstName, a.lastName].filter(Boolean).join(' ');
  return {
    address: {
      name, phone: geliverPhone(a.phone, fallbackPhone), address1: a.address1 || '', address2: a.address2 || '',
      zip: /^\d{5}$/.test(String(a.zip || '').trim()) ? String(a.zip).trim() : '',
      countryCode: 'TR', cityCode, cityName: ilAdi, districtID: d.districtID, districtName: d.name, isRecipientAddress: true,
    },
    note: sIl && norm(sIl) !== norm(ilAdi) ? `Shopify'da il “${sIl}” seçili, ama adreste ${ilAdi} / ${d.name} yazıyor — ${ilAdi} kullanıldı.` : '',
  };
}

// Geliver'deki adres Shopify'dakinden farkli mi (duzeltilmis mi)
function addressChanged(s, a) {
  if (!a) return false;
  return norm(s.address) !== norm([a.address1, a.address2].filter(Boolean).join(' ')) || norm(s.city) !== norm(IL[Number(cityCodeOf(a) || 0) - 1] || a.province || '') || !s.district || /BULUNAMADI/i.test(s.district);
}

function geliverErr(j, status) {
  if (!j) return `Geliver HTTP ${status}`;
  const parts = [j.message, j.additionalMessage, j.code && `kod ${j.code}`].filter((x, i, a) => x && a.indexOf(x) === i);
  return parts.join(' — ') || `Geliver HTTP ${status}`;
}
async function sendJson(method, url, token, body, fetchFn) {
  const r = await fetchFn(url, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { /* */ }
  if (!r.ok || (j && j.result === false)) { const e = new Error(geliverErr(j, r.status)); e.status = r.status; throw e; }
  return j;
}
// Geliver gonderisinin alici adresini degistir. Once adres dogrudan yazilir; Geliver kabul etmezse
// yeni bir alici adresi olusturulup gonderiye o adres baglanir.
async function updateGeliverAddress(token, shipmentId, address, fetchFn = fetch) {
  const url = `${GELIVER_API}/shipments/${encodeURIComponent(shipmentId)}`;
  const errs = [];
  try {
    const j = await sendJson('PATCH', url, token, { recipientAddress: address }, fetchFn);
    return j && j.data ? mapShipment(j.data) : null;
  } catch (e) { errs.push('adres yazma: ' + e.message); }
  let addrId = null;
  try {
    const body = { ...address, isRecipientAddress: true, shortName: (address.name || 'Alıcı').slice(0, 40) };
    const j = await sendJson('POST', `${GELIVER_API}/addresses`, token, body, fetchFn);
    addrId = j && j.data && j.data.id;
    if (!addrId) throw new Error('adres kimliği dönmedi');
  } catch (e) { errs.push('yeni adres: ' + e.message); }
  if (addrId) {
    try {
      const j = await sendJson('PATCH', url, token, { recipientAddressID: addrId }, fetchFn);
      return j && j.data ? mapShipment(j.data) : null;
    } catch (e) { errs.push('adres bağlama: ' + e.message); }
  }
  throw new Error('Geliver adresi güncellemedi (' + errs.join(' · ') + '). Adresi Geliver panelinde gönderinin içinden düzeltebilirsiniz.');
}

// Ayar dosyasi baska bir bilgisayardan gelir: etiket yazicisi ve etiket kagidi (olcu, A4 sayfada siradaki goz, kaydirma)
// bilgisayara ozeldir; bu bilgisayardaki degerler kalir. Yazici bu bilgisayarda hic secilmediyse dosyadaki alinir.
const LOCAL_LABEL_KEYS = ['paper', 'a4pos', 'a4dx', 'a4dy'];
function mergeImportedKargo(cur, incoming) {
  cur = cur || {}; incoming = incoming || {};
  const out = { ...cur, ...incoming, printer: cur.printer || incoming.printer || '' };
  for (const key of LOCAL_LABEL_KEYS) { if (cur[key] !== undefined) out[key] = cur[key]; else delete out[key]; }
  return out;
}

module.exports = { mergeImportedKargo, shipmentIndex, geliverPhone, geliverBalance, geliverShipment, geliverBuy, preferredOffer, geliverShipments, geliverKind, geliverAddressError, goneShipments, pruneGone, GONE_RECHECK, mapShipment, codOrders, codLabels, codAddressOk, STATUS_TR, toGeliverAddress, updateGeliverAddress, addressChanged, cityCodeOf, cityCandidates, norm, codAddresses };
