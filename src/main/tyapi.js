'use strict';
// Trendyol satici API'si: siparis okuma. "Trendyol" ekraninda siparis numarasi yazilinca alici adi ve urun satirlari
// (stok kodu, ebat, adet) buradan okunur; personel yalnizca musterinin istedigi isim / numarayi yazar.
// Yalnizca OKUR: siparisin durumunu degistirmez, kargo ya da fatura bildirmez.
//   Uc nokta: GET https://apigw.trendyol.com/integration/order/sellers/{saticiId}/v2/orders   (v2 yolu 15.10.2026'dan beri zorunlu)
//   Kimlik:   Basic (API Key : API Secret Key) + User-Agent "{saticiId} - SelfIntegration" (User-Agent yoksa Trendyol 403 doner)
//   Belge:    https://developers.trendyol.com/v2.0/docs/get-order-packages-getshipmentpackages
//             https://developers.trendyol.com/v2.0/docs/authorization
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
  const first = use[0] || {}, a = (first.shipmentAddress && typeof first.shipmentAddress === 'object' && first.shipmentAddress) || {};
  const name = clip(a.fullName || [a.firstName, a.lastName].filter(Boolean).join(' ') || [first.customerFirstName, first.customerLastName].filter(Boolean).join(' '), 80);
  return {
    no: Number(no), name, statuses, status: statuses.map((s) => STATUS_TR[s] || s).join(', '),
    cancelled: !lines.length && (dropped > 0 || (statuses.length > 0 && statuses.every((s) => DEAD.test(s)))),
    waiting: statuses.length > 0 && statuses.every((s) => WAITING.test(s)),
    shipped: statuses.some((s) => SHIPPED.test(s)),
    orderDate: Number(first.orderDate) || 0, lines, dropped,
  };
}

// cfg: { sellerId, apiKey, apiSecret }   opts: { fetchImpl?, timeoutMs?, now? }
function createApi(cfg, opts = {}) {
  const timeoutMs = opts.timeoutMs || 20000;
  const now = opts.now || Date.now;
  let legacy = false;   // v2 yolu bulunamazsa (404) eski yol denenir; yanit ayni bicimde okunur

  async function get(pathAndQuery) {
    const c = credentials(cfg);
    const url = `${HOST}/integration/order/sellers/${c.sellerId}${pathAndQuery}`;
    let res;
    try {
      res = await (opts.fetchImpl || fetch)(url, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
        headers: { Authorization: 'Basic ' + Buffer.from(c.apiKey + ':' + c.apiSecret, 'utf8').toString('base64'), 'User-Agent': `${c.sellerId} - SelfIntegration`, Accept: 'application/json' },
      });
    } catch (e) {
      throw new TrendyolError(/abort|timeout/i.test(String(e && (e.name + ' ' + e.message))) ? 'Trendyol zamanında yanıt vermedi; birazdan yeniden deneyin.' : 'Trendyol’a ulaşılamadı (internet bağlantısını kontrol edin).', 'ag');
    }
    // API bilgileri baska bir adrese gonderilmez
    if (res.status >= 300 && res.status < 400) throw new TrendyolError('Trendyol başka bir adrese yönlendirdi; istek gönderilmedi.', 'adres', res.status);
    const text = await res.text().then((x) => x.slice(0, 4e6), () => '');
    if (!res.ok) {
      const why = brief(text, c), ek = why ? ` (Trendyol: ${why})` : '';
      if (res.status === 401) throw new TrendyolError('Trendyol API bilgileri kabul edilmedi: Satıcı ID, API Key ya da API Secret Key hatalı' + ek + '.', 'yetki', 401);
      if (res.status === 403) throw new TrendyolError('Trendyol isteği reddetti (403). Satıcı ID’nin ve API bilgilerinin bu mağazaya ait olduğunu kontrol edin' + ek + '.', 'yetki', 403);
      if (res.status === 404) throw new TrendyolError('Trendyol sipariş servisi bulunamadı (404). Satıcı ID’yi kontrol edin' + ek + '.', 'yol', 404);
      if (res.status === 429) throw new TrendyolError('Trendyol çok fazla istek aldı; birazdan yeniden deneyin.', 'sinir', 429);
      throw new TrendyolError(`Trendyol yanıt vermedi (HTTP ${res.status}${why ? ': ' + why : ''}).`, 'http', res.status);
    }
    let j;
    try { j = JSON.parse(text); } catch { throw new TrendyolError('Trendyol anlaşılmayan bir yanıt verdi.', 'yanit', res.status); }
    if (!j || typeof j !== 'object') throw new TrendyolError('Trendyol anlaşılmayan bir yanıt verdi.', 'yanit', res.status);
    return j;
  }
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
    if (first.length) return summarize(n, first);
    const t = now(), W = 14 * DAY - 60000;
    for (const [from, to] of [[t - W, t], [t - 2 * W, t - W]]) {
      let j;
      try { j = await orders({ orderNumber: n, size: '50', startDate: String(Math.floor(from)), endDate: String(Math.floor(to)) }); }
      catch (e) { if (e instanceof TrendyolError && e.code === 'http' && e.status === 400) break; throw e; }   // aralik kabul edilmediyse: bulunamadi
      const list = content(j, n);
      if (list.length) return summarize(n, list);
    }
    return null;
  }
  // Baglanti denemesi: son siparislerden bir kayit ister
  async function test() {
    const j = await orders({ size: '1' });
    return { ok: true, total: Math.max(0, Math.round(Number(j.totalElements) || 0)) };
  }
  return { order, test };
}

module.exports = { HOST, TrendyolError, STATUS_TR, credentials, configured, summarize, createApi };
