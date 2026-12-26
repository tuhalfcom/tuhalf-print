'use strict';
// Paketleme mantigi: siparisin guncel parcalari, cerceve rengi ve "paketlenebilir mi" karari.
// Elektron'a bagimli degildir (test edilebilir). Dosya ve ag islemleri main.js'te yapilir.
const { printItems, holdReason } = require('./downloader');
const { buildName } = require('./naming');
const Kod = require('./kod');

// ---------- Cerceve rengi ----------
const FRAME = {
  SIYAH: { label: 'Siyah', cls: 'f-black' }, BEYAZ: { label: 'Beyaz', cls: 'f-white' }, NATUREL: { label: 'Naturel', cls: 'f-wood' },
  CEVIZ: { label: 'Ceviz', cls: 'f-walnut' }, CERCEVESIZ: { label: 'Çerçevesiz', cls: 'f-none' },
  ALTIN: { label: 'Altın', cls: 'f-other' }, GUMUS: { label: 'Gümüş', cls: 'f-other' }, AHSAP: { label: 'Ahşap', cls: 'f-wood' }, MESE: { label: 'Meşe', cls: 'f-wood' },
};
// Siparislerin cogu siyah oldugu icin siyah "olagan" sayilir; diger her renk (ve cercevesiz) ayrica onay ister.
function frameOf(color) {
  const key = Kod.colorKey(color);
  if (!key || key === 'RENKYOK') return { key: '', label: '', cls: 'f-other', black: true, none: false };
  const f = FRAME[key] || { label: String(color), cls: 'f-other' };
  return { key, label: f.label, cls: f.cls, black: key === 'SIYAH', none: key === 'CERCEVESIZ' };
}

// ---------- Parcalar ----------
function number(pieces) { pieces.forEach((p, i) => { p.k = i + 1; p.n = pieces.length; }); return pieces; }
const piece = (urun, copy, o) => ({ key: `${urun}-${copy}`, urun, copy, size: o.size || '', color: o.color || '', title: o.title || '', name: o.name || '', qty: o.qty || 1, vh: Kod.variantHash(o.size, o.color), frame: frameOf(o.color) });

// Shopify'daki guncel siparisten: basilacak her tasarim (adet kadar) bir parca.
// Dosya adlari indirmeyle ayni kuralla uretilir; boylece parca, indirilen dosyayla eslesir.
function piecesFromOrder(no, lineItems, colorWords) {
  const { items, missing, others } = printItems(lineItems || [], colorWords);
  const pieces = [];
  items.forEach((it, i) => {
    const urun = items.length > 1 ? i + 1 : 0;
    const name = buildName(no, it, i + 1, items.length);
    for (let c = 1; c <= (it.qty || 1); c++) pieces.push(piece(urun, c, { ...it, name }));
  });
  return { pieces: number(pieces), missing: !!missing, others: others || [] };
}
// Trendyol siparisi: programa yazilan kayittan (trendyol.js pieceItems). Dosya adlari ayni kuralla uretilir.
function piecesFromItems(no, items) {
  const pieces = [];
  (items || []).forEach((it, i) => {
    const urun = items.length > 1 ? i + 1 : 0;
    const name = buildName(no, it, i + 1, items.length);
    for (let c = 1; c <= (it.qty || 1); c++) pieces.push(piece(urun, c, { ...it, name }));
  });
  return number(pieces);
}
// Shopify'a ulasilamazsa (ya da siparis Shopify'da yoksa) indirilen dosyalardan
function piecesFromFiles(files) {
  const byUrun = new Map();
  for (const f of files || []) { const cur = byUrun.get(f.urun); if (!cur || (f.mtime || 0) > (cur.mtime || 0)) byUrun.set(f.urun, f); }
  const pieces = [];
  for (const f of [...byUrun.values()].sort((a, b) => a.urun - b.urun)) {
    for (let c = 1; c <= (f.qty || 1); c++) pieces.push(piece(f.urun, c, { size: f.size, color: f.color, qty: f.qty, name: String(f.name || '').replace(/\.[^.]+$/, '') }));
  }
  return number(pieces);
}

// Okutulan baski, siparisin guncel parcalarindan hangisi?
//   { piece, exact }  ayni urun, ayni olcu ve renk
//   { piece, stale }  ayni urun ama olcu/renk degismis (eldeki baski eski)
//   { piece, moved }  urun sirasi degismis ama ayni olcu ve renkte bir parca var (siparise urun eklenmis/cikarilmis)
//   { gone }          siparisin guncel halinde boyle bir parca yok
function resolveScan(pieces, scan) {
  if (!scan || !scan.scanned) return null;
  const exact = (pieces || []).find((p) => p.urun === scan.urun && p.copy === scan.copy);
  if (exact) return exact.vh === scan.vh ? { piece: exact, exact: true } : { piece: exact, stale: true };
  const same = (pieces || []).filter((p) => p.vh === scan.vh);
  return same.length ? { piece: same[0], moved: true } : { gone: true };
}

const saat = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
function gunSaat(t) {
  const d = new Date(t), b = new Date();
  const gun = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const fark = Math.round((gun(b) - gun(d)) / 864e5);
  return (fark === 0 ? 'bugün' : fark === 1 ? 'dün' : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`) + ' ' + saat(t);
}

/**
 * Paket kapatilabilir mi?
 * ctx: { no, order (Shopify'dan, yoksa null), shopError, pieces, missing, localCount, scan (parseCode sonucu),
 *        sorunlu: {not, by}|null, packed: {at, by}|null, cargo: {type, kind, labelAt, addrError, canBuy, paid, hasOffer}|null,
 *        tekrar: istek ani | 0 (tekrar baski: isi bitmis siparis bilerek yeniden basildi),
 *        ty: Trendyol siparisi { deleted, stale } | null (Shopify'da aranmaz; kargo barkodu Trendyol panelinden cikar) }
 * Donus: { state: 'stop' | 'warn' | 'ok', stops: [{code, title, text}], warns: [{code, text}], scan, resend }
 *   stop: paketlenmez (iptal, sorunlu, zaten paketlendi...).  warn: personel bilerek onaylarsa paketlenir.
 *   resend: tekrar baski yeniden KARGOYA verilecek (ilk gonderi gitmis): eski fis kullanilmaz, bu ekrandan fis cikmaz.
 */
function verdict(ctx) {
  const stops = [], warns = [];
  const o = ctx.order;
  const stop = (code, title, text) => stops.push({ code, title, text });
  const ty = ctx.ty || null;
  if (ty && ty.deleted) {
    stop('iptal', 'Trendyol siparişi silinmiş', 'Bu sipariş Trendyol ekranından silinmiş (iptal ya da yanlış kayıt). Paketlemeyin; baskıyı ayırın.');
    return { state: 'stop', stops, warns, scan: null };
  }
  if (!o && !ctx.localCount && !ty) {
    stop('yok', 'Sipariş bulunamadı', ctx.shopError
      ? `Shopify'a ulaşılamadı (${ctx.shopError}) ve #${ctx.no} için indirilmiş dosya yok. İnterneti kontrol edip tekrar deneyin.`
      : `#${ctx.no} numaralı sipariş Shopify'da da indirilen dosyalarda da yok. Numarayı kontrol edip yeniden yazın.`);
    return { state: 'stop', stops, warns, scan: null };
  }
  if (ty) {
    if (ty.stale) stop('degisti', 'Tasarım düzeltiliyor', 'Bu siparişin bilgileri Trendyol ekranında değiştirildi; yeni baskı dosyası hazırlanıyor. Elinizdeki baskı eski olabilir: yenisini bekleyin.');
    else if (ty.oldPrint) stop('degisti', 'Düzeltilen tasarım basılmadı', `Bu siparişin tasarımı ${gunSaat(ty.fixedAt)} düzeltildi; düzeltilmiş hali henüz basılmadı. Elinizde düzeltmeden önceki baskı varsa ayırın, yenisini bekleyin. Yenisi basıldıysa “Baskı al” ekranında sayfasını basıldı olarak işaretleyin.`);
  } else if (o) {
    const hold = holdReason(o);
    if (o.cancelled) stop('iptal', 'İptal edildi', 'Bu sipariş iptal edilmiş. Paketlemeyin; baskıyı ayırın, fişi basıldıysa yırtın.');
    else if (/REFUNDED|VOIDED/.test(o.financial || '')) stop('iade', 'Ödeme iade edildi', 'Paketlemeyin; baskıyı ayırın.');
    else if (hold) stop('havale', 'Ödeme bekleniyor', 'Havale henüz gelmemiş. Ödeme gelmeden gönderilmez.');
  } else if (ctx.shopError) warns.push({ code: 'shopify-yok', text: `Shopify'a ulaşılamadı (${ctx.shopError}). İptal ve değişiklik kontrolü yapılamadı; kargo fişi de bu haliyle yazdırılamaz. İnternet gelince yeniden okutun.` });
  else warns.push({ code: 'shopify-yok', text: 'Bu sipariş Shopify\'da yok (başka kanaldan gelmiş olabilir). İptal kontrolü yapılamadı; kargo fişi bu ekrandan yazdırılamaz.' });
  if (ctx.sorunlu) stop('sorunlu', 'Sorunlu sipariş', `${ctx.sorunlu.not || 'Müşteri değişiklik istedi'}${ctx.sorunlu.by ? ' (' + ctx.sorunlu.by + ')' : ''}. Sorun çözülmeden paketlemeyin.`);
  const c = ctx.cargo || {};
  // "Gonderildi": kargo firmasi paketi teslim alinca olusur. Geliver'de etiket alinmis ama paket hala ofisteyse
  // (kind: ready) Shopify'daki durum ne derse desin paket gitmemistir.
  const shipped = !!c.shipped || !!(o && o.fulfillment === 'FULFILLED' && !(c.type === 'geliver' && c.kind === 'ready'));
  // Tekrar baski (kirik / kayip): onceki paket ya da gonderi bu baskiyi durdurmaz; personel bilerek onaylar
  const tk = !!ctx.tekrar;
  if (ctx.packed && !tk) stop('paketlendi', 'Zaten paketlendi', `${gunSaat(ctx.packed.at)}${ctx.packed.by ? ' · ' + ctx.packed.by : ''}. İkinci kez paketlemeyin; elinizdeki baskı fazladan basılmış olabilir.`);
  else if (shipped && !tk) stop('gonderildi', 'Zaten kargoya verilmiş', 'Bu sipariş “Gönderildi” görünüyor. Elinizdeki baskı ikinci kez basılmış olabilir; paketlemeyin.');
  const resend = tk && shipped;
  if (tk) warns.push({ code: 'tekrar', text: resend
    ? 'Tekrar baskı: bu sipariş daha önce kargoya verildi, yeniden gönderilecek. İlk gönderinin fişi kullanılmaz; yeni gönderinin kargo fişini ayrıca hazırlayın.'
    : 'Tekrar baskı: bu sipariş daha önce paketlenmişti. Paketteki eski baskıyı çıkarıp bunu koyun.' });
  // okutulan baski siparisin guncel haliyle uyusuyor mu (Shopify'a ulasilamadiysa: indirilen en yeni dosyalarla)
  const rs = resolveScan(ctx.pieces, ctx.scan);
  if (rs && rs.gone && !o && !ty) warns.push({ code: 'degisti-uyari', text: 'Okutulan baskı indirilen dosyalarla eşleşmedi. Ürünü ekrandaki listeyle karşılaştırın.' });
  else if (rs && rs.gone) stop('degisti', 'Bu baskı siparişte yok', 'Sipariş basıldıktan sonra değiştirilmiş; bu ürün kaldırılmış ya da ölçüsü, rengi değişmiş. Baskıyı ayırın.');
  else if (rs && rs.stale) stop('degisti', 'Sipariş değişmiş', `Elinizdeki baskı eski ölçü ya da renk için basılmış. Güncel sipariş: ${rs.piece.size}${rs.piece.frame.label ? ' ' + rs.piece.frame.label : ''}. Yeni baskıyı bekleyin.`);
  else if (rs && rs.moved) warns.push({ code: 'degisti-uyari', text: 'Sipariş basıldıktan sonra değiştirilmiş. Ürünleri ekrandaki listeyle tek tek karşılaştırın.' });
  if (ctx.missing) warns.push({ code: 'tasarim-yok', text: 'Bu siparişte tasarımı henüz hazırlanmamış bir ürün var; eksik olabilir.' });
  // kargo (yeniden gonderilecek tekrar baskida eldeki kargo kaydi ilk gonderiye aittir: bakilmaz)
  if (!stops.length && !resend) {
    // Trendyol siparisinde kargo kaydi aranmaz (barkod Trendyol panelinden): siparis bilgisi olmadigi icin asagidaki dallara girmez
    if (c.addrError && !c.labelAt) stop('adres', 'Adres hatası', `${c.addrError}. Kargo fişi alınamıyor; önce “Adres hataları” ekranından düzeltin.`);
    else if (!c.type && !o) { /* siparis bilgisi yok: yukaridaki uyari bunu da soyler */ }
    else if (!c.type) warns.push({ code: 'kargo-yok', text: c.error ? `Kargo bilgisi alınamadı (${c.error}). Yeniden okutun; bu haliyle fiş yazdırılamaz.` : 'Kargo kaydı bulunamadı; fiş bu ekrandan yazdırılamaz.' });
    else if (c.type === 'geliver' && c.kind === 'offer' && !c.labelAt) {
      if (!c.paid) warns.push({ code: 'odenmedi', text: 'Shopify\'da ödeme “Ödendi” görünmüyor; kargo satın alınamaz.' });
      else if (!c.hasOffer) warns.push({ code: 'teklif-yok', text: 'Geliver\'de HepsiJet teklifi yok; kargoyu Geliver panelinden alın.' });
    }
  }
  return { state: stops.length ? 'stop' : warns.length ? 'warn' : 'ok', stops, warns, scan: rs && rs.piece ? { key: rs.piece.key, exact: !!rs.exact } : null, resend };
}

// Enter'a basilinca ne olacak
//   print: fis yazdirilir + paketlendi   mark: fis onceden basilmis, sadece paketlendi
//   buy: once HepsiJet etiketi alinir (ucretli, onay sorulur)   nolabel: fissiz paketlendi   none: paketlenmez
function actionOf(v, cargo, ty) {
  if (v.state === 'stop') return { kind: 'none', label: '' };
  if (ty) {
    // Trendyol: API bilgileri girilmisse (cargo.type 'trendyol') Trendyol'un hazir etiketi buradan yazdirilir
    const tc = cargo || {};
    if (tc.type === 'trendyol' && !v.resend) return tc.labelAt ? { kind: 'mark', label: 'Paketlendi', sub: `Trendyol · fiş ${gunSaat(tc.labelAt)} yazdırılmış` } : { kind: 'print', label: 'Fişi yazdır ve paketle', sub: 'Trendyol · hazır kargo etiketi' };
    return { kind: 'nolabel', label: 'Paketlendi işaretle', sub: 'Trendyol siparişi · kargo barkodunu Trendyol panelinden yazdırın' };
  }
  if (v.resend) return { kind: 'nolabel', label: 'Paketlendi işaretle', sub: 'Tekrar baskı · kargo fişi bu ekrandan çıkmaz' };
  const c = cargo || {};
  if (!c.type) return { kind: 'nolabel', label: 'Fişsiz paketlendi işaretle' };
  if (c.labelAt) return { kind: 'mark', label: 'Paketlendi', sub: `Fiş ${gunSaat(c.labelAt)} yazdırılmış` };
  if (c.type === 'cod') return { kind: 'print', label: 'Fişi yazdır ve paketle', sub: c.registered ? 'Kapıda ödeme · DHL' : 'Kapıda ödeme · DHL\'e kaydedilir' };
  if (c.kind === 'ready') return { kind: 'print', label: 'Fişi yazdır ve paketle', sub: c.provider ? `Standart kargo · ${c.provider}` : 'Standart kargo' };
  if (c.kind === 'offer' && c.paid && c.hasOffer) return { kind: 'buy', label: 'Kargoyu al, fişi yazdır ve paketle', sub: 'HepsiJet · Geliver bakiyesinden düşer', price: c.price || null };
  return { kind: 'nolabel', label: 'Fişsiz paketlendi işaretle' };
}

module.exports = { frameOf, piecesFromOrder, piecesFromItems, piecesFromFiles, resolveScan, verdict, actionOf, gunSaat, saat };
