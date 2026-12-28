'use strict';
// Teeinblue'ya dogrudan baglanti (MCP, "Streamable HTTP"). Shopify disindan gelen siparislerin (Trendyol) baski dosyasini
// Teeinblue'nun "deneme baskisi" (Design Testing) ile uretir: sitedeki siparisle ayni sablon, ayni cozunurluk; Teeinblue
// planindaki siparis sayisina islenmez, gunluk bir siniri vardir (00:00 UTC'de sifirlanir).
//   Uc nokta: https://mcp.teeinblue.com/mcp   Kimlik: Teeinblue paneli > AI Connection (MCP) > "mcp:access" yetkili token
//   Belge:    https://support.teeinblue.com/en/article/ai-assistant-mcp-19od9li/
// Elektron'a bagli degildir (test edilebilir). Token hicbir hata iletisine ya da gunluge yazilmaz.
const { sizeAndColor } = require('./naming');

const DEFAULT_URL = 'https://mcp.teeinblue.com/mcp';
const PROTOCOL = '2025-06-18';

class TeeinblueError extends Error {
  constructor(message, code) { super(message); this.name = 'TeeinblueError'; this.code = code || 'hata'; }
}

// Baglanti adresi: bos ise varsayilan. Token yalnizca Teeinblue'nun kendi adresine (https, *.teeinblue.com) gonderilir.
function endpoint(u) {
  const s = String(u == null ? '' : u).trim();
  if (!s) return DEFAULT_URL;
  let p = null;
  try { p = new URL(s); } catch { /* asagida */ }
  if (!p || p.protocol !== 'https:' || p.username || p.password || !/(^|\.)teeinblue\.com$/i.test(p.hostname)) throw new TeeinblueError('Teeinblue bağlantı adresi https://mcp.teeinblue.com/mcp biçiminde olmalı (token başka bir adrese gönderilmez).', 'adres');
  // Sik yapilan hata: kutuya Teeinblue panelinin (portal.teeinblue.com) adresi yapistirilir; orasi baglanti adresi degildir
  if (/^portal\./i.test(p.hostname)) throw new TeeinblueError('Bağlantı adresi kutusuna Teeinblue panelinin adresi yazılmış. Kutuyu boş bırakın: program https://mcp.teeinblue.com/mcp adresini kullanır.', 'adres');
  return p.toString();
}

// Bir SSE olayindaki ("data: ..." satirlari) JSON-RPC iletisi
function eventJson(block) {
  const data = String(block).split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
  if (!data) return null;
  try { return JSON.parse(data); } catch { return null; }
}
const answers = (msg, id) => (Array.isArray(msg) ? msg : [msg]).find((m) => m && m.id === id && ('result' in m || 'error' in m)) || null;

// Hata yanitinin kisa ozeti (tanilama icin): JSON ise iletisi, degilse metnin basi. Token gecerse gizlenir.
function brief(text, token) {
  let t = String(text || '').slice(0, 4000);
  try { const j = JSON.parse(t); t = String(j.message || (j.error && (j.error.message || j.error)) || ''); } catch { t = t.replace(/<[^>]*>/g, ' '); }
  t = t.replace(/\s+/g, ' ').trim().slice(0, 120);
  return token ? t.split(token).join('•••') : t;
}

// Yaniti Teeinblue degil, onundeki guvenlik duvari (Cloudflare) mi verdi? Duvar istegi keserse (engel ya da dogrulama
// sayfasi) yanit bir HTML sayfasidir ve istek Teeinblue'ya hic ulasmamistir: token'la ilgisi yoktur, "token gecersiz"
// demek yaniltir. Donus: kullaniciya gosterilecek aciklama, duvar yaniti degilse ''.
function firewall(res, text, host) {
  const h = (n) => String(res.headers.get(n) || '');
  const t = String(text || '');
  const page = /Attention Required!|Just a moment\.\.\.|Sorry, you have been blocked|cf-error-details|challenge-platform|used Cloudflare to restrict access/i.test(t);
  if (!h('cf-mitigated') && !(page && /text\/html/i.test(h('content-type')))) return '';
  if (!h('cf-mitigated') && !h('cf-ray') && !/cloudflare/i.test(h('server') + ' ' + t)) return '';
  const ray = (h('cf-ray') || (t.replace(/<[^>]*>/g, ' ').match(/Ray ID:\s*([0-9a-f]{12,24})/i) || [])[1] || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 40);
  return `Teeinblue’nun güvenlik duvarı (Cloudflare) programın isteğini engelledi; istek Teeinblue’ya ulaşmadı. Token’la ilgili değil (adres: ${host}${ray ? ', Ray ID: ' + ray : ''}). Sürerse bu yazıyı Teeinblue desteğine iletin.`;
}

// Yanit govdesinden (JSON ya da olay akisi) bizim istegimizin yanitini bulur. Akista yanit gelir gelmez okuma birakilir.
async function readAnswer(res, id) {
  const type = String(res.headers.get('content-type') || '').toLowerCase();
  if (!type.includes('text/event-stream')) {
    const text = await res.text();
    let j; try { j = JSON.parse(text); } catch { throw new TeeinblueError(`Teeinblue anlaşılmayan bir yanıt verdi (${type.split(';')[0] || 'tür yok'}: ${text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}).`, 'yanit'); }
    const a = answers(j, id);
    if (!a) throw new TeeinblueError('Teeinblue yanıtında beklenen sonuç yok.', 'yanit');
    return a;
  }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    if (done) buf += '\n\n';
    for (;;) {
      const m = buf.match(/\r?\n\r?\n/);
      if (!m) break;
      const block = buf.slice(0, m.index); buf = buf.slice(m.index + m[0].length);
      const msg = eventJson(block), a = msg && answers(msg, id);
      if (a) { try { await reader.cancel(); } catch { /* */ } return a; }
    }
    if (done) break;
  }
  throw new TeeinblueError('Teeinblue yanıtı yarıda kesildi.', 'yanit');
}

// cfg: { token, url? }   opts: { fetchImpl?, version?, timeoutMs? }
function createClient(cfg, opts = {}) {
  const token = String((cfg && cfg.token) || '').trim();
  const timeoutMs = opts.timeoutMs || 45000;
  let seq = 0, session = null, starting = null;

  // Yonlendirme kendiliginden izlenmez: token ve siparis bilgisi yalnizca teeinblue.com adreslerine gider.
  // 307 / 308 teeinblue.com icindeyse izlenir (en fazla 2 kez); digerlerinde istek gonderilmez, ne yapilacagi soylenir.
  async function send(url, init, hop = 0) {
    let res;
    try { res = await (opts.fetchImpl || fetch)(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) }); }
    catch (e) {
      // Electron'un ag altyapisi elle yonlendirmede yaniti vermez, istegi iptal eder ("Redirect was cancelled"): yonlendirme izlenmemistir
      if (/redirect/i.test(String(e && e.message))) throw new TeeinblueError('Teeinblue başka bir adrese yönlendirdi; istek gönderilmedi. Tercihler › Trendyol’daki bağlantı adresini Teeinblue panelindekiyle karşılaştırın.', 'adres');
      throw e;
    }
    const loc = res.status >= 300 && res.status < 400 && res.status !== 304 ? res.headers.get('location') : null;
    if (!loc) return res;
    let next = null;
    try { next = endpoint(new URL(loc, url).toString()); } catch { /* teeinblue.com disinda bir adres */ }
    if (!next) throw new TeeinblueError('Teeinblue başka bir adrese yönlendirdi; istek gönderilmedi. Tercihler › Trendyol’daki bağlantı adresini Teeinblue panelindekiyle karşılaştırın.', 'adres');
    if ((res.status !== 307 && res.status !== 308) || hop >= 2) throw new TeeinblueError(`Teeinblue bağlantı adresi değişmiş. Tercihler › Trendyol’daki bağlantı adresine şunu yazın: ${next}`, 'adres');
    return send(next, init, hop + 1);
  }
  async function post(body, { expectAnswer = true } = {}) {
    if (!token) throw new TeeinblueError('Teeinblue token’ı girilmemiş (Tercihler › Trendyol).', 'token-yok');
    const url = endpoint(cfg && cfg.url);
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token };
    // userAgent: null ise baslik yazilmaz (Electron'un ag altyapisi kendi tarayici kimligini yollar)
    const ua = opts.userAgent === undefined ? 'tuhalf-print/' + String(opts.version || '0') : opts.userAgent;
    if (ua) headers['User-Agent'] = ua;
    if (session) { headers['MCP-Protocol-Version'] = session.proto; if (session.id) headers['Mcp-Session-Id'] = session.id; }
    let res;
    try { res = await send(url, { method: 'POST', headers, body: JSON.stringify(body) }); }
    catch (e) {
      if (e instanceof TeeinblueError) throw e;
      // Ag altyapisinin kisa hata kodu (or. net::ERR_NAME_NOT_RESOLVED) tanilama icin eklenir; icinde adres ya da baslik yoktur
      const net = (String((e && e.message) || '').match(/net::ERR_[A-Z0-9_]+/) || [])[0];
      throw new TeeinblueError(/abort|timeout/i.test(String(e && (e.name + ' ' + e.message))) ? 'Teeinblue zamanında yanıt vermedi.' : `Teeinblue’ya ulaşılamadı (internet bağlantısını kontrol edin${net ? '; ' + net : ''}).`, 'ag');
    }
    if (!res.ok) {
      const text = await res.text().then((x) => x.slice(0, 8000), () => '');
      // Once: yaniti Teeinblue mu verdi, onundeki guvenlik duvari mi? (duvar keserse token'a hic bakilmamistir)
      const wall = firewall(res, text, new URL(url).host);
      if (wall) throw new TeeinblueError(wall, 'engel');
      const why = brief(text, token);
      if (res.status === 401 || res.status === 403) throw new TeeinblueError('Teeinblue token’ı geçersiz ya da “mcp:access” yetkisi yok' + (why ? ` (Teeinblue: ${why})` : '') + '.', 'yetki');
      // Oturumu taniyamayan sunucu 404 (ya da 400) doner: oturum yeniden acilir
      if ((res.status === 404 || res.status === 400) && session && session.id && body.method !== 'initialize') {
        const err = new TeeinblueError('Teeinblue oturumu kapanmış.', 'oturum');
        err.detail = `HTTP ${res.status}${why ? ': ' + why : ''}`;
        throw err;
      }
      if (res.status === 429) throw new TeeinblueError('Teeinblue çok fazla istek aldı; birazdan yeniden deneyin.', 'sinir');
      throw new TeeinblueError(`Teeinblue yanıt vermedi (HTTP ${res.status}${why ? ': ' + why : ''}).`, 'http');
    }
    if (!expectAnswer) return { res };
    return { res, answer: await readAnswer(res, body.id) };
  }
  async function start() {
    session = null;
    const { res, answer } = await post({ jsonrpc: '2.0', id: ++seq, method: 'initialize',
      params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'tuhalf-print', version: String(opts.version || '') } } });
    if (answer.error) throw new TeeinblueError('Teeinblue bağlantıyı kabul etmedi: ' + String(answer.error.message || '').slice(0, 160), 'rpc');
    session = { id: res.headers.get('mcp-session-id') || '', proto: (answer.result && answer.result.protocolVersion) || PROTOCOL };
    try { await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { expectAnswer: false }); } catch { /* bildirim: yanitsiz kalabilir */ }
  }
  const ready = () => { if (session) return Promise.resolve(); if (!starting) starting = start().finally(() => { starting = null; }); return starting; };

  // Bir araci cagirir; sonucu JS nesnesi olarak dondurur. Arac "hata" dediyse TeeinblueError (code: 'arac') firlatir.
  async function call(name, args) {
    for (let attempt = 1; ; attempt++) {
      await ready();
      let answer;
      try { ({ answer } = await post({ jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args || {} } })); }
      catch (e) {
        if (e.code !== 'oturum') throw e;
        if (attempt === 1) { session = null; continue; }
        // yeni oturumda da reddedildi: sorun oturum degil, istegin kendisi
        throw new TeeinblueError(`Teeinblue isteği kabul etmedi (${e.detail || 'HTTP 4xx'}).`, 'http');
      }
      if (answer.error) throw new TeeinblueError('Teeinblue: ' + String(answer.error.message || 'bilinmeyen hata').slice(0, 300), 'rpc');
      const r = answer.result || {};
      const text = (r.content || []).filter((c) => c && c.type === 'text').map((c) => c.text).join('\n');
      if (r.isError) throw new TeeinblueError('Teeinblue: ' + (text || 'işlem yapılamadı').slice(0, 300), 'arac');
      if (r.structuredContent && typeof r.structuredContent === 'object') return r.structuredContent;
      try { return JSON.parse(text); } catch { return { text }; }
    }
  }
  return { call, reset: () => { session = null; }, hasToken: !!token };
}

// ---------- Trendyol ekraninin kullandigi sorgular (arac yanitlari sade nesnelere cevrilir) ----------
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// Teeinblue'ya bagli magaza (Shopify). Urunlerin magazadaki urun numarasi bu magaza uzerinden okunur:
// Trendyol'daki stok kodu o numarayi tasir. shopHost: programdaki Shopify magaza adresi (birden fazla magaza varsa o secilir).
async function storeInstance(client, shopHost) {
  const r = await client.call('list-instances-tool', { per_page: 100 });
  const list = (r.data || []).filter((x) => x && !x.deleted_at);
  const host = String(shopHost || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const shops = list.filter((x) => x.platform && String(x.platform.name || '').toLowerCase() === 'shopify');
  const hit = (host && list.find((x) => String(x.platform_domain || '').toLowerCase() === host)) || (shops.length === 1 ? shops[0] : null) || (list.length === 1 ? list[0] : null);
  return hit ? num(hit.id) : 0;
}

// Urun (Teeinblue'daki adiyla "campaign") listesi: hepsi bir kez okunur, arama programda yapilir.
// instanceId verilirse her urunun magazadaki (Shopify) urun numarasi da gelir: pid.
async function campaigns(client, instanceId) {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const args = { per_page: 100, page, fields: [], sort: 'name', sort_type: 'asc' };
    if (num(instanceId)) args.instance_id = num(instanceId);
    const r = await client.call('list-campaigns-tool', args);
    for (const c of r.data || []) out.push({ id: num(c.id), name: String(c.name || ''), pid: String((c.instance && c.instance.platform_linked_id) || '') });
    if (!(num(r.last_page) > page)) break;
  }
  return out;
}

// Bir urunun ebat / cerceve secenekleri ve tasarimi
async function campaign(client, id, colorWords) {
  const r = await client.call('get-campaign-tool', { campaign_id: num(id), include: ['products', 'variants', 'artworks'] });
  const variants = [];
  for (const p of r.campaign_products || []) for (const v of p.campaign_variants || []) {
    const sc = sizeAndColor(`${v.color || ''} / ${v.size || ''}`, colorWords);
    variants.push({ id: num(v.variant_id), colorLabel: String(v.color || ''), sizeLabel: String(v.size || ''), size: sc.size, color: sc.color, hex: String(v.color_hex || '') });
  }
  const artworks = [...new Set((r.campaign_artworks || []).map((a) => num(a.artwork_id)).filter(Boolean))];
  return { id: num(r.id) || num(id), name: String(r.name || ''), archived: !!(r.status && num(r.status.value) !== 0), variants, artworks };
}

// Bir kategorinin butun secenekleri (form onizlemesi kalabalik kategorilerde yalnizca ornek verir)
async function categoryOptions(client, categoryId) {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const r = await client.call('list-cliparts-tool', { category_id: num(categoryId), per_page: 100, page });
    const data = r.data || [];
    for (const x of data) out.push({ name: String(x.name || ''), value: String(x.url || x.color || ''), pos: num(x.position) });
    if (data.length < 100 || out.length >= num(r.total)) break;
  }
  return out.filter((o) => o.value).sort((a, b) => a.pos - b.pos).map(({ name, value }) => ({ name, value }));
}

// Bu ekrandan doldurulabilen alan turleri; digerleri (harita konumu, fotograf...) sitedeki ozel araci ister
const FIELD = { text: 'text', toggle: 'toggle', 'clipart-category': 'select', color: 'select' };
const UNSUPPORTED = { maps: 'harita konumu', 'star-maps': 'yıldız haritası konumu', photo: 'fotoğraf', 'song-search': 'şarkı seçimi', 'qr-code': 'QR kod' };

// Eski tip (Artwork 1.0, schema_version 1) tasarimlar: Teeinblue'nun form onizlemesi bunlarda alan dondurmuyor
// ("template.positions lists ... which is not a layer" uyarisiyla bos geliyor), oysa sitede isim / numara alanlari var.
// Alanlar tasarimin kendisinden okunur; sira positions'tan gelir. Eski tipte:
//  - musterinin yazdigi yazi: type "text" ve editable === true (form_type "text", "static" ya da "linked"). Bu ekranda
//    alan olur. "text" ve "static" icin gonderilen degerin basildigi gercek tasarimlarla denendi; "linked" denenmedi
//    (magazadaki tek ornegi fotografli bir tasarim, o zaten bu ekrandan hazirlanamiyor).
//  - formda kendi araci olan katman: form_type "photo" (fotograf yukleme), "clipart" (resim secimi), "maps" (harita);
//    uzun yazi (paragraph), sarki secimi (qr_song), kosula bagli yazi (dependency). Bunlar bu ekrandan doldurulamaz:
//    sablon "hazirlanamiyor" diye isaretlenir (fotografsiz / secimsiz tasarim basilmasin).
//  - form_type "static" ya da bos olan, duzenlenemeyen katman: sabit resim / yazi, musteriye sorulmaz.
// Varsayilan yazi ("isminiz", "10") ornektir: alana yazilmaz. Bos birakilan alanda bu ornek basilacagi icin eski tipte
// her yazi alani zorunludur.
const LEGACY_TEXT = new Set(['', 'text', 'static', 'linked']);
const LEGACY_FORM = { photo: 'fotoğraf', clipart: 'resim seçimi', maps: 'harita konumu' };   // form_type -> bu ekranda neyin eksik kalacagi
const LEGACY_TYPE = { paragraph: 'uzun yazı', qr_song: 'şarkı seçimi' };                          // katman turu -> ayni
function legacyFields(tpl) {
  const layers = new Map(((tpl && tpl.layers) || []).filter((l) => l && l.id != null).map((l) => [String(l.id), l]));
  const order = [...new Set([...((tpl && tpl.positions) || []).map(String), ...layers.keys()])].filter((id) => layers.has(id));
  const fields = [], blocked = [];
  for (const id of order) {
    const l = layers.get(id);
    if (l.visible === false) continue;
    const ft = l.form_type == null ? '' : String(l.form_type);
    const text = l.type === 'text' && LEGACY_TEXT.has(ft);
    if (l.editable !== true && (text || ft === '' || ft === 'static')) continue;   // musteriye sorulmayan katman
    const label = String(l.form_label || l.name || '').trim();
    if (text && !l.dependency) fields.push({ id, type: 'text', label: label || 'Yazı', required: true, def: '', options: [], partial: false, visible: true, cond: false });
    else blocked.push(`${label || 'katman'} (${text ? 'koşullu alan' : LEGACY_TYPE[l.type] || (ft ? LEGACY_FORM[ft] || ft : String(l.type || 'bilinmeyen tür'))})`);
  }
  return { fields, blocked };
}

// Kisisellestirme formu: sitedeki formun aynisi (sablon secimi + alanlar). Musterinin gormedigi alanlar gelmez.
async function form(client, artworkId) {
  const r = await client.call('get-form-preview-tool', { artwork_id: num(artworkId) });
  const sel = r.template_selector || {};
  const cats = new Map();
  const templates = [];
  for (const t of (r.templates || []).filter((x) => x.template_visible !== false)) {
    const fields = [], blocked = [], drivers = new Set();
    for (const f of t.fields || []) {
      for (const d of (f.condition && f.condition.dependencies) || []) if (d && d.element) drivers.add(String(d.element));
      if (f.hidden) continue;
      const type = FIELD[f.type];
      if (!type) { blocked.push(`${String(f.label || f.name || f.type)} (${UNSUPPORTED[f.type] || f.type})`); continue; }
      const o = f.options || null;
      let options = o ? (o.items || []).map((x) => ({ name: String(x.name || ''), value: String(x.value == null ? '' : x.value) })) : [];
      if (o && o.category_id && num(o.count) > options.length) {
        if (!cats.has(o.category_id)) cats.set(o.category_id, categoryOptions(client, o.category_id).catch(() => null));
        const all = await cats.get(o.category_id);
        if (all && all.length >= options.length) options = all;
      }
      fields.push({
        id: String(f.layer_id || f.key), type, label: String(f.label || f.name || ''), required: !!f.required,
        def: type === 'toggle' ? !!f.default_value : f.default_value == null ? '' : String(f.default_value),
        options, partial: !!(o && num(o.count) > options.length), visible: f.visible_now !== false, cond: !!f.condition,
      });
    }
    templates.push({ id: String(t.template_id), name: String(t.template_name || ''), fields, blocked, drivers: [...drivers] });
  }
  // Onizleme hic alan vermeyen sablonda tasarimin kendisine bakilir; eski tip tasarimsa alanlar oradan okunur (yeni
  // tipte alansiz sablon gercekten alansizdir). Tasarim okunamazsa hata yukari cikar: alansiz form sessizce kabul
  // edilirse tasarim isimsiz hazirlanir.
  if (templates.some((t) => !t.fields.length && !t.blocked.length)) {
    const art = await client.call('get-artwork-tool', { artwork_id: num(artworkId) });
    if (num(art && art.schema_version) < 2) for (const t of templates) {
      if (t.fields.length || t.blocked.length) continue;
      const src = ((art && art.templates) || []).find((x) => x && String(x.id) === t.id);
      if (src) Object.assign(t, legacyFields(src));
    }
  }
  return { artworkId: num(artworkId), selector: { label: String(sel.label || 'Seçim'), shown: sel.shown !== false && templates.length > 1 }, templates };
}
// Secilen degerlere gore hangi alanlar gorunuyor? (kosullu alanlar: Teeinblue'nun kendi degerlendirmesi)
async function visibility(client, artworkId, templateId, values) {
  const r = await client.call('get-form-preview-tool', { artwork_id: num(artworkId), template_id: String(templateId), customization_data: values || {} });
  const t = (r.templates || []).find((x) => String(x.template_id) === String(templateId)) || (r.templates || [])[0];
  const out = {};
  for (const f of (t && t.fields) || []) if (!f.hidden) out[String(f.layer_id || f.key)] = f.visible_now !== false;
  return out;
}

// Baski dosyasini baslatir (hemen doner); sonuc design() ile sorulur. Her cagri gunluk sinirdan 1 kullanir.
async function startDesign(client, { campaignId, variantId, artworkId, templateId, values }) {
  const args = { campaign_id: num(campaignId), customization_data: values || {} };
  if (variantId) args.variant_id = num(variantId);
  if (artworkId && templateId) args.templates = { [String(artworkId)]: String(templateId) };
  const r = await client.call('generate-test-design-tool', args);
  if (!r.test_design_id) throw new TeeinblueError('Teeinblue baskı işini başlatmadı.', 'yanit');
  return { id: String(r.test_design_id) };
}
// { status: 'bekliyor' | 'hazir' | 'hata', error, designs: [{ url, w, h }] }
async function design(client, id) {
  const r = await client.call('get-test-design-tool', { test_design_id: String(id) });
  const all = (r.designs || []).map((d) => ({ url: String(d.url || ''), w: num(d.width), h: num(d.height), error: d.error_message ? String(d.error_message) : '' }));
  const st = String(r.status || '');
  const ok = all.filter((d) => d.url && !d.error);
  if (st === 'done' && ok.length) return { status: 'hazir', designs: ok, error: '' };
  if (st === 'failed' || st === 'done') return { status: 'hata', designs: all, error: (all.find((d) => d.error) || {}).error || 'Teeinblue baskı dosyasını üretemedi.' };
  return { status: 'bekliyor', designs: all, error: '' };
}
// Teeinblue'nun hata iletisine personelin anlayacagi ek
function hint(e) {
  const m = String((e && e.message) || e || '');
  if (/limit|quota|exceed/i.test(m)) return m + ' — Teeinblue’nun günlük deneme baskısı sınırı dolmuş olabilir; sınır gece 03:00’te sıfırlanır.';
  return m;
}

module.exports = { DEFAULT_URL, TeeinblueError, endpoint, createClient, storeInstance, campaigns, campaign, categoryOptions, form, legacyFields, visibility, startDesign, design, hint, eventJson };
