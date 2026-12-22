'use strict';
// Sayfayi Photoshop olmadan dogrudan Windows yazicisina basar (yazdir.ps1).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PS1 = path.join(__dirname, 'yazdir.ps1');
const IMG_OK = /\.(png|jpe?g|tiff?)$/i;   // PSD kaynak dogrudan basilamaz

function errText(r, device) {
  if (r.error === 'yazici-yok') return `“${device}” yazıcısı bu bilgisayarda bulunamadı.`;
  if (r.error === 'kagit-olcusu') return `Yazıcı sürücüsü sayfa ölçüsünü kabul etmedi (istenen ${r.istenen}, sürücünün verdiği ${r.paperW} x ${r.paperH} mm). Hiçbir şey basılmadı.`;
  if (r.error === 'yazici-yanit-vermedi') return `Yazıcı yanıt vermedi (${r.queue || 'bilinmeyen durum'}). İş kuyruktan silindi; yarım kalmış baskı var mı bakın.`;
  return r.error || 'Bilinmeyen yazdırma hatası';
}

// job: { printer, title, widthMm, lengthMm, dpi, items, check, timeoutMin }
async function run(job) {
  if (process.platform !== 'win32') return { ok: false, error: 'Doğrudan baskı yalnızca Windows’ta çalışır.' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuhalf-yazdir-'));
  try {
    const script = path.join(dir, 'yazdir.ps1'), jp = path.join(dir, 'is.json'), out = path.join(dir, 'sonuc.json');
    fs.writeFileSync(script, fs.readFileSync(PS1));   // paket (asar) icinden calistirilamaz
    fs.writeFileSync(jp, JSON.stringify({ timeoutMin: 20, ...job }), 'utf8');
    const err = await new Promise((resolve) => {
      let e = '';
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Job', jp, '-Out', out], { windowsHide: true });
      const kill = setTimeout(() => p.kill(), ((job.timeoutMin || 20) + 10) * 60000);
      p.stderr.on('data', (d) => { e += d; });
      p.on('error', (x) => { clearTimeout(kill); resolve(x.message); });
      p.on('close', () => { clearTimeout(kill); resolve(e); });
    });
    let r;
    try { r = JSON.parse(fs.readFileSync(out, 'utf8').replace(/^\uFEFF/, '')); } catch { return { ok: false, sent: true, error: 'Yazdırma aracı çalışmadı: ' + String(err).trim().slice(0, 200) }; }
    // sent: is yaziciya gitmis olabilir (yarim baski ihtimali)
    return r.ok ? r : { ...r, ok: false, sent: r.step === 'kuyruk', error: errText({ ...r, istenen: `${Math.round(job.widthMm)} x ${Math.round(job.lengthMm)} mm` }, job.printer) };
  } finally { fs.rm(dir, { recursive: true, force: true }, () => {}); }
}

// ---------- Pazartesi otomatik baski: zaman ve secim kurallari (saf, test edilebilir) ----------
// Pazartesi, ayarlanan saatten itibaren 2 saat icinde ve o gun daha calismadiysa
function due(now, time, lastRunAt) {
  const m = /^(\d{1,2}):(\d\d)$/.exec(String(time || ''));
  if (!m || now.getDay() !== 1) return false;
  const t = new Date(now); t.setHours(+m[1], +m[2], 0, 0);
  if (now < t || now - t > 2 * 3600e3) return false;
  return !lastRunAt || new Date(lastRunAt).toDateString() !== now.toDateString();
}
// Hafta sonu araligi: cumartesi 12:00 - pazartesi 00:00
function weekend(now) {
  const end = new Date(now); end.setHours(0, 0, 0, 0);
  const start = new Date(end); start.setDate(start.getDate() - 2); start.setHours(12);
  return { from: start.getTime(), to: end.getTime() };
}
// Bilgisayar cumartesi 00:00'dan pazartesi baskisina kadar kendiliginden uyumasin
function keepAwake(now) { const d = now.getDay(); return d === 6 || d === 0 || (d === 1 && now.getHours() < 9); }
// orders: Shopify'daki guncel siparisler. Yalnizca sorunsuz, notsuz, gonderilmemis siparisler basilir.
function eligible(orders, { from = 0, to = Infinity, hold }) {
  const ok = new Set(), out = { iptal: 0, not: 0, tutulan: 0 };
  for (const o of orders) {
    const at = Date.parse(o.createdAt);
    if (!(at >= from && at < to) || o.fulfillment === 'FULFILLED') continue;
    if (o.cancelled) out.iptal++;
    else if (hold(o)) out.tutulan++;
    else if (o.note) out.not++;
    else ok.add(o.no);
  }
  return { ok, out };
}

module.exports = { run, due, weekend, keepAwake, eligible, IMG_OK };
