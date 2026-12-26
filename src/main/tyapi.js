'use strict';
// Trendyol satici API'si: siparis okuma. "Trendyol" ekraninda siparis numarasi yazilinca alici adi ve urun satirlari
// (stok kodu, ebat, adet) buradan okunur; personel yalnizca musterinin istedigi isim / numarayi yazar.
// Siparisleri yalnizca OKUR: durumunu degistirmez, kargo ya da fatura bildirmez. Tek yazma istegi, kargo etiketi
// istenince Trendyol'a gonderilen "ortak etiket" talebidir (label()); personel fisi yazdir deyince yapilir.
//   Siparis:  GET  https://apigw.trendyol.com/integration/order/sellers/{saticiId}/v2/orders   (v2 yolu 15.10.2026'dan beri zorunlu)
//   Etiket:   POST / GET https://apigw.trendyol.com/integration/sellers/{saticiId}/common-label/{kargoTakipNo}
//             (Trendyol'un odedigi Trendyol Express ve Aras gonderileri; yalnizca ZPL bicimi verilir)
//   Kimlik:   Basic (API Key : API Secret Key) + User-Agent "{saticiId} - SelfIntegration" (User-Agent yoksa Trendyol 403 doner)
//   Belge:    https://developers.trendyol.com/v2.0/docs/get-order-packages-getshipmentpackages
//             https://developers.trendyol.com/v2.0/docs/authorization
//             https://developers.trendyol.com/v2.0/docs/delivery-integration (createCommonLabel / getCommonLabel)
//   Mesaj:    GET  https://apigw.trendyol.com/integration/qna/sellers/{saticiId}/questions/filter   (musteri sorulari; messages())
//             https://developers.trendyol.com/v2.0/docs/getting-customer-questions
// Electron'a bagli degildir (test edilebilir). API Key / Secret hicbir hata iletisine ya da gunluge yazilmaz; istek yalnizca
// apigw.trendyol.com adresine gider, yonlendirme izlenmez. Yanittaki adres, telefon, e-posta gibi bilgiler alinmaz.
const HOST = 'https://apigw.trendyol.com';
const DAY = 864e5;

class TrendyolError extends Error {
  constructor(message, code, status) { super(message); this.name = 'TrendyolError'; this.code = code || 'hata'; this.status = status || 0; }
}

// Paket durumlari (Trendyol belgesindeki adlar) -> ekranda gorunen
const STATUS_TR = {
  Created: 'Yeni', Picking: 'Hazırlanıyor', Invoiced: 'Faturalandı', Shipped: 'Kargoda', Delivered: 'Teslim edildi', AtCollectionPoint: 'Teslim noktasında',
  Cancelled: 'İptal edildi', UnSupplied: 'Tedarik edilemedi', Returned: 'İade', UnDelivered: 'Teslim edilemedi', UnPacked: 'Paket bölündü',
  Awaiting: 'Ödeme onayı bekleniyor', Verified: 'Ödeme onayı bekleniyor',
};
const DEAD = /^(Cancelled|UnSupplied|Returned|UnPacked)$/i;        // basilmayacak: iptal, tedarik edilemedi, iade, bolunup yerini yeni pakete birakmis
const SHIPPED = /^(Shipped|Delivered|AtCollectionPoint|UnDelivered)$/i;
const WAITING = /^(Awaiting|Verified)$/i;                           // odeme onayi bekleniyor: Trendyol "islem yapmayin" der

const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
// Mesaj metni: satir sonlari korunur (musteri isim ve numarayi alt alta yazar), bos satirlar ve fazla bosluklar atilir
const clipText = (s, n) => String(s == null ? '' : s).split(/\r?\n/).map((l) => l.replace(/[^\S\n]+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, n);

function credentials(cfg) {
  const sellerId = String((cfg && cfg.sellerId) == null ? '' : cfg.sellerId).trim();
  const apiKey = String((cfg && cfg.apiKey) || '').trim(), apiSecret = String((cfg && cfg.apiSecret) || '').trim();
  if (!sellerId && !apiKey && !apiSecret) throw new TrendyolError('Trendyol bağlantısı kurulmamış (Tercihler › Trendyol).', 'yok');
  if (!/^\d{1,12}$/.test(sellerId)) throw new TrendyolError('Satıcı ID yalnızca rakamdan oluşur. Trendyol satıcı paneli › Hesap Bilgilerim › Entegrasyon Bilgileri sayfasından kopyalayın.', 'ayar');
  if (!apiKey || !apiSecret) throw new TrendyolError('API Key ve API Secret Key birlikte girilmeli (Tercihler › Trendyol).', 'ayar');
  return { sellerId, apiKey, apiSecret };
}
const configured = (cfg) => { try { credentials(cfg); return true; } catch { return false; } };

// Hata yanitinin kisa ozeti (tanilama icin). API bilgileri gecerse gizlenir.
function brief(text, c) {
  let t = String(text || '').slice(0, 4000);
  try {
    const j = JSON.parse(t);
    const e = Array.isArray(j.errors) && j.errors[0] ? j.errors[0] : null;
    t = String((e && (e.message || e.key)) || j.message || j.exception || j.error || '');
  } catch { t = t.replace(/<[^>]*>/g, ' '); }
  t = t.replace(/\s+/g, ' ').trim().slice(0, 120);
  for (const secret of [c.apiKey, c.apiSecret, Buffer.from(c.apiKey + ':' + c.apiSecret, 'utf8').toString('base64')]) if (secret) t = t.split(secret).join('•••');
  return t;
}

// Bir siparisin paketlerinden ekranda gereken ozet: alici adi, durum ve basilacak urun satirlari.
// Bir siparis birden fazla pakete bolunebilir; bir urun iptal edilince Trendyol ayni siparis numarasiyla yeni paket acar.
// Olu paketler (iptal, bolunmus) canli paket varken sayilmaz; canli paketteki iptal satirlari urun listesine girmez.
function summarize(no, pkgs) {
  const stOf = (p) => String((p && (p.status || p.shipmentPackageStatus)) || '');
  const all = (pkgs || []).filter((p) => p && typeof p === 'object');
  const live = all.filter((p) => !DEAD.test(stOf(p)));
  const use = live.length ? live : all;
  const lines = [], seen = new Set();
  let dropped = 0;
  for (const p of use) for (const l of Array.isArray(p.lines) ? p.lines : []) {
    if (!l || typeof l !== 'object') continue;
    const id = l.lineId != null ? 'l' + l.lineId : l.id != null ? 'i' + l.id : '';
    if (id) { if (seen.has(id)) continue; seen.add(id); }
    if (DEAD.test(String(l.orderLineItemStatusName || '')) || DEAD.test(stOf(p))) { dropped++; continue; }
    lines.push({
      code: clip(l.stockCode || l.merchantSku || '', 80), barcode: clip(l.barcode || '', 80), name: clip(l.productName || '', 200),
      size: clip(l.productSize || '', 40), color: clip(l.productColor || '', 40), qty: Math.max(1, Math.min(99, Math.round(Number(l.quantity) || 1))),
    });
  }
  const statuses = [...new Set(use.map(stOf).filter(Boolean))];
  // Kargo: canli paketlerin takip numarasi ve firmasi (etiket icin). Takip numarasi 16+ rakam olabilir: metin olarak tasinir
  const packages = live.map((p) => ({ id: clip(p.shipmentPackageId != null ? p.shipmentPackageId : p.id, 24), tracking: clip(p.cargoTrackingNumber, 40).replace(/\D/g, ''), provider: clip(p.cargoProviderName, 60), status: stOf(p) }));
  const first = use[0] || {}, a = (first.shipmentAddress && typeof first.shipmentAddress === 'object' && first.shipmentAddress) || {};
  const name = clip(a.fullName || [a.firstName, a.lastName].filter(Boolean).join(' ') || [first.customerFirstName, first.customerLastName].filter(Boolean).join(' '), 80);
  return {
    no: Number(no), name, statuses, status: statuses.map((s) => STATUS_TR[s] || s).join(', '),
    cancelled: !lines.length && (dropped > 0 || (statuses.length > 0 && statuses.every((s) => DEAD.test(s)))),
    waiting: statuses.length > 0 && statuses.every((s) => WAITING.test(s)),
    shipped: statuses.some((s) => SHIPPED.test(s)),
    orderDate: Number(first.orderDate) || 0, lines, dropped, packages,
  };
}

// cfg: { sellerId, apiKey, apiSecret }   opts: { fetchImpl?, timeoutMs?, now?, sleep?, customers? }
//   customers: cagiranin tuttugu Map (siparis no -> musteri numarasi). order() doldurur, messages() kullanir: ayni siparis
//   icin Trendyol'a ikinci kez siparis sorulmaz. Musteri numarasi bu Map disinda hicbir yere verilmez.
function createApi(cfg, opts = {}) {
  const timeoutMs = opts.timeoutMs || 20000;
  const now = opts.now || Date.now;
  let legacy = false;   // v2 yolu bulunamazsa (404) eski yol denenir; yanit ayni bicimde okunur
  const cust = opts.customers instanceof Map ? opts.customers : null;
  const custOf = (pkgs) => String(((pkgs || []).find((p) => p && p.customerId != null && String(p.customerId).trim()) || {}).customerId || '').trim();
  const remember = (n, pkgs) => { const cid = custOf(pkgs); if (!cust || !cid) return; cust.delete(n); cust.set(n, { cid, at: now() }); while (cust.size > 40) cust.delete(cust.keys().next().value); };

  // Trendyol'a tek istek. path: "/integration/..." (satici numarasi cagiran tarafindan yazilir). Donus: JSON nesnesi ya da (govdesiz yanitta) {}
  async function call(method, path, body) {
    const c = credentials(cfg);
    const url = HOST + path(c.sellerId);
    const headers = { Authorization: 'Basic ' + Buffer.from(c.apiKey + ':' + c.apiSecret, 'utf8').toString('base64'), 'User-Agent': `${c.sellerId} - SelfIntegration`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await (opts.fetchImpl || fetch)(url, { method, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch (e) {
      throw new TrendyolError(/abort|timeout/i.test(String(e && (e.name + ' ' + e.message))) ? 'Trendyol zamanında yanıt vermedi; birazdan yeniden deneyin.' : 'Trendyol’a ulaşılamadı (internet bağlantısını kontrol edin).', 'ag');
    }
    // API bilgileri baska bir adrese gonderilmez
    if (res.status >= 300 && res.status < 400) throw new TrendyolError('Trendyol başka bir adrese yönlendirdi; istek gönderilmedi.', 'adres', res.status);
    let text = await res.text().then((x) => x.slice(0, 4e6), () => '');
    if (!res.ok) {
      const why = brief(text, c), ek = why ? ` (Trendyol: ${why})` : '';
      if (res.status === 401) throw new TrendyolError('Trendyol API bilgileri kabul edilmedi: Satıcı ID, API Key ya da API Secret Key hatalı' + ek + '.', 'yetki', 401);
      if (res.status === 403) throw new TrendyolError('Trendyol isteği reddetti (403). Satıcı ID’nin ve API bilgilerinin bu mağazaya ait olduğunu kontrol edin' + ek + '.', 'yetki', 403);
      if (res.status === 404) { const nf = new TrendyolError('Trendyol sipariş servisi bulunamadı (404). Satıcı ID’yi kontrol edin' + ek + '.', 'yol', 404); nf.why = why; throw nf; }
      if (res.status === 429) throw new TrendyolError('Trendyol çok fazla istek aldı; birazdan yeniden deneyin.', 'sinir', 429);
      const e = new TrendyolError(`Trendyol yanıt vermedi (HTTP ${res.status}${why ? ': ' + why : ''}).`, 'http', res.status); e.why = why; throw e;
    }
    if (!text.trim()) return {};
    // Kargo takip numarasi 16+ rakamli bir sayi olarak gelir; sayiya cevrilirse son rakamlari bozulabilir: metne cevrilir
    text = text.replace(/("(?:cargoTrackingNumber|customerId)"\s*:\s*)(-?\d{10,})/g, '$1"$2"');
    let j;
    try { j = JSON.parse(text); } catch { throw new TrendyolError('Trendyol anlaşılmayan bir yanıt verdi.', 'yanit', res.status); }
    if (!j || typeof j !== 'object') throw new TrendyolError('Trendyol anlaşılmayan bir yanıt verdi.', 'yanit', res.status);
    return j;
  }
  const get = (pathAndQuery) => call('GET', (id) => `/integration/order/sellers/${id}${pathAndQuery}`);
  async function orders(params) {
    const qs = new URLSearchParams(params).toString();
    if (!legacy) {
      try { return await get('/v2/orders?' + qs); }
      catch (e) { if (!(e instanceof TrendyolError) || e.code !== 'yol') throw e; }
      const r = await get('/orders?' + qs);
      legacy = true;
      return r;
    }
    return get('/orders?' + qs);
  }
  const content = (j, no) => (Array.isArray(j.content) ? j.content : []).filter((p) => p && String(p.orderNumber) === no);

  // Siparis numarasindan siparisi okur; bulunamazsa null. Tarih verilmeyen sorguda Trendyol yalnizca son bir haftaya
  // bakabilir (belge acik degil): bulunamazsa ikiser haftalik iki aralik daha sorulur (bir sorguda en fazla iki hafta).
  async function order(no) {
    const n = String(no == null ? '' : no).replace(/\D/g, '');
    if (!/^[1-9]\d{7,13}$/.test(n)) throw new TrendyolError('Trendyol sipariş numarası 8-14 rakamdır.', 'no');
    const first = content(await orders({ orderNumber: n, size: '50' }), n);
    if (first.length) { remember(n, first); return summarize(n, first); }
    const t = now(), W = 14 * DAY - 60000;
    for (const [from, to] of [[t - W, t], [t - 2 * W, t - W]]) {
      let j;
      try { j = await orders({ orderNumber: n, size: '50', startDate: String(Math.floor(from)), endDate: String(Math.floor(to)) }); }
      catch (e) { if (e instanceof TrendyolError && e.code === 'http' && e.status === 400) break; throw e; }   // aralik kabul edilmediyse: bulunamadi
      const found = content(j, n);
      if (found.length) { remember(n, found); return summarize(n, found); }
    }
    return null;
  }
  // Hazirlanmayi bekleyen siparisler (varsayilan: Yeni + Hazirlaniyor), son iki hafta. Donus: siparis ozetleri, en eskisi once.
  async function list(o = {}) {
    const statuses = o.statuses || ['Created', 'Picking'];
    const t = now(), from = t - (14 * DAY - 60000), byNo = new Map();
    let plain = false;   // Trendyol tarih / siralama parametrelerini kabul etmezse (400) yalnizca durumla sorulur (son bir hafta)
    for (const st of statuses) {
      for (let page = 0; page < (o.maxPages || 5); page++) {
        const base = { status: st, size: '200', page: String(page) };
        let j;
        try { j = await orders(plain ? base : { ...base, orderByField: 'PackageLastModifiedDate', orderByDirection: 'DESC', startDate: String(Math.floor(from)), endDate: String(Math.floor(t)) }); }
        catch (e) {
          if (plain || !(e instanceof TrendyolError && e.code === 'http' && e.status === 400)) throw e;
          plain = true;
          j = await orders(base);
        }
        const c = Array.isArray(j.content) ? j.content : [];
        for (const p of c) {
          const k = p && p.orderNumber != null ? String(p.orderNumber) : '';
          if (!/^[1-9]\d{7,13}$/.test(k)) continue;
          if (!byNo.has(k)) byNo.set(k, []);
          byNo.get(k).push(p);
        }
        if (!c.length || page + 1 >= (Number(j.totalPages) || 1)) break;
      }
    }
    return [...byNo].map(([no, pkgs]) => summarize(no, pkgs)).filter((x) => x.lines.length).sort((a, b) => (a.orderDate || 0) - (b.orderDate || 0) || a.no - b.no);
  }

  // Trendyol'un hazir kargo etiketi ("ortak etiket"). Donus: ZPL metinleri (koli basina bir etiket).
  // Once hazir etiket sorulur (daha once istenmis olabilir); yoksa etiket talebi gonderilir ve hazir olana kadar birkac kez sorulur.
  const labelPath = (tn) => (id) => `/integration/sellers/${id}/common-label/${tn}`;
  const zplOf = (j) => (Array.isArray(j && j.data) ? j.data : []).map((x) => (x && typeof x.label === 'string' ? x.label.trim() : '')).filter((z) => /\^XA/i.test(z) && /\^XZ/i.test(z));
  async function readLabel(tn) {
    try { return zplOf(await call('GET', labelPath(tn))); }
    catch (e) { if (e instanceof TrendyolError && (e.code === 'yol' || (e.code === 'http' && e.status === 400))) return []; throw e; }   // 400 / 404: etiket henuz yok
  }
  async function label(tracking) {
    const tn = String(tracking == null ? '' : tracking).trim();
    if (!/^\d{6,30}$/.test(tn)) throw new TrendyolError('Bu siparişin kargo takip numarası yok; Trendyol henüz kargo ataması yapmamış olabilir.', 'takip');
    let z = await readLabel(tn);
    if (z.length) return z;
    try { await call('POST', labelPath(tn), { format: 'ZPL' }); }
    catch (e) {
      if (!(e instanceof TrendyolError) || !(e.code === 'yol' || (e.code === 'http' && e.status === 400))) throw e;
      throw new TrendyolError('Trendyol bu gönderi için hazır etiket vermedi' + (e.why ? ` (Trendyol: ${e.why})` : '') + '. Hazır etiket yalnızca Trendyol’un ödediği Trendyol Express ve Aras gönderilerinde verilir; barkodu Trendyol panelinden yazdırın.', 'etiket', e.status);
    }
    const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    for (const ms of [600, 1200, 2500, 4000]) {
      await sleep(ms);
      z = await readLabel(tn);
      if (z.length) return z;
    }
    throw new TrendyolError('Trendyol etiket talebini aldı ama etiketi henüz hazırlamadı. Birkaç saniye sonra yeniden deneyin.', 'etiket');
  }

  // Musterinin Trendyol'da saticiya yazdiklari ("Müşteri Soruları" servisi). Sorular siparise degil urune baglidir; siparisin
  // musterisiyle (musteri numarasi) eslestirilir. Siparisten sonra yazilan mesajlarin bu serviste yer alip almadigi Trendyol
  // belgelerinde yazmaz: bulunursa onay penceresinde oneri olarak gosterilir, bulunmazsa bos doner.
  // Donus: [{ text, at, product }] eskiden yeniye, en fazla 5. Musteri numarasi disari verilmez.
  async function messages(no) {
    const n = String(no == null ? '' : no).replace(/\D/g, '');
    if (!/^[1-9]\d{7,13}$/.test(n)) throw new TrendyolError('Trendyol sipariş numarası 8-14 rakamdır.', 'no');
    const known = cust && cust.get(n);
    const cid = known && now() - known.at < 10 * 60000 ? known.cid : custOf(content(await orders({ orderNumber: n, size: '50' }), n));
    if (!/^\d{1,24}$/.test(cid)) return [];
    const t = now(), from = t - (14 * DAY - 60000), out = [], seen = new Set();   // servis bir sorguda en fazla iki haftaya bakar
    for (let page = 0; page < 4; page++) {
      const j = await call('GET', (id) => `/integration/qna/sellers/${id}/questions/filter?` + new URLSearchParams({ supplierId: id, startDate: String(Math.floor(from)), endDate: String(Math.floor(t)),
        page: String(page), size: '50', orderByField: 'CreatedDate', orderByDirection: 'DESC' }).toString());
      const c = Array.isArray(j.content) ? j.content : [];
      for (const q of c) {
        if (!q || typeof q !== 'object' || String(q.customerId == null ? '' : q.customerId).trim() !== cid) continue;
        const text = clipText(q.text, 600), key = q.id != null ? 'i' + q.id : 't' + text;
        if (!text || seen.has(key)) continue;
        seen.add(key);
        out.push({ text, at: Number(q.creationDate) || 0, product: clip(q.productName, 120) });
      }
      if (!c.length || page + 1 >= (Number(j.totalPages) || 1)) break;
    }
    return out.sort((a, b) => a.at - b.at).slice(-5);
  }

  // Baglanti denemesi: son siparislerden bir kayit ister
  async function test() {
    const j = await orders({ size: '1' });
    return { ok: true, total: Math.max(0, Math.round(Number(j.totalElements) || 0)) };
  }
  return { order, list, label, messages, test };
}

module.exports = { HOST, TrendyolError, STATUS_TR, credentials, configured, summarize, createApi };
