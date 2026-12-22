'use strict';
// Sahte Photoshop: src/jsx betiklerini Photoshop olmadan calistirip sonucu denetlemek icin.
// Belgeler piksel yerine "isaret" dikdortgenleri tasir (tasarimin tamami, baski alti kodu seridi...).
// Boylece yapistirma, tasima, dondurme ve duzlestirme adimlarindan sonra seridin nereye geldigi olculur.
const fs = require('fs');
const vm = require('vm');

function UnitValue(value, unit) { if (!(this instanceof UnitValue)) return new UnitValue(value, unit); this.value = Number(value); this.unit = unit; }
UnitValue.prototype.as = function () { return this.value; };

function makeEnv(sources) {
  let clipboard = null;
  const opened = [];
  const env = { log: [], sheets: [], closed: 0 };

  class Layer {
    constructor(doc, marks) { this.doc = doc; this.marks = marks; this.name = ''; }
    get bounds() {
      const x0 = Math.min(...this.marks.map((m) => m.x)), y0 = Math.min(...this.marks.map((m) => m.y));
      const x1 = Math.max(...this.marks.map((m) => m.x + m.w)), y1 = Math.max(...this.marks.map((m) => m.y + m.h));
      return [UnitValue(x0, 'px'), UnitValue(y0, 'px'), UnitValue(x1, 'px'), UnitValue(y1, 'px')];
    }
    translate(dx, dy) { for (const m of this.marks) { m.x += dx.as('px'); m.y += dy.as('px'); } }
    remove() { this.doc.layers = this.doc.layers.filter((l) => l !== this); }
  }
  class Doc {
    constructor(w, h, marks, title) {
      this.w = w; this.h = h; this.title = title || ''; this.mode = 'RGB'; this.bitsPerChannel = 8; this.saved = true;
      this.layers = [new Layer(this, marks)];
      this.selection = { selectAll: () => {}, copy: () => { if (this.layers.length !== 1) throw new Error('kopyalamadan once duzlestirilmedi'); clipboard = { w: this.w, h: this.h, marks: this.layers[0].marks.map((m) => ({ ...m })) }; } };
      opened.push(this);
    }
    get width() { return UnitValue(this.w, 'px'); }
    get height() { return UnitValue(this.h, 'px'); }
    changeMode() {}
    flatten() { this.layers = [new Layer(this, this.layers.flatMap((l) => l.marks))]; }
    resizeImage(w, h) {
      const fx = w.as('px') / this.w, fy = h.as('px') / this.h;
      for (const l of this.layers) for (const m of l.marks) { m.x *= fx; m.w *= fx; m.y *= fy; m.h *= fy; }
      this.w = w.as('px'); this.h = h.as('px');
    }
    resizeCanvas(w, h) {
      const dx = (w.as('px') - this.w) / 2, dy = (h.as('px') - this.h) / 2;
      this.w = w.as('px'); this.h = h.as('px');
      for (const l of this.layers) for (const m of l.marks) {   // tuval disinda kalan kisim kirpilir
        const x0 = Math.max(0, m.x + dx), y0 = Math.max(0, m.y + dy), x1 = Math.min(this.w, m.x + dx + m.w), y1 = Math.min(this.h, m.y + dy + m.h);
        m.x = x0; m.y = y0; m.w = x1 - x0; m.h = y1 - y0;
      }
    }
    rotateCanvas(deg) {
      if (deg !== 90) throw new Error('sadece 90');
      const W = this.w, H = this.h;   // saat yonunde 90 derece: (x, y) -> (H - y - h, x)
      for (const l of this.layers) for (const m of l.marks) { const x = H - (m.y + m.h), y = m.x, w = m.h, h = m.w; m.x = x; m.y = y; m.w = w; m.h = h; }
      this.w = H; this.h = W;
    }
    paste() {
      if (!clipboard) throw new Error('pano bos');
      // Photoshop yapistirilani gorunumun ortasina koyar: betik konuma guvenmemeli
      const ox = Math.round((this.w - clipboard.w) / 2) + 7, oy = Math.round((this.h - clipboard.h) / 2) - 5;
      const lay = new Layer(this, clipboard.marks.map((m) => ({ ...m, x: m.x + ox, y: m.y + oy })));
      this.layers.push(lay);
      return lay;
    }
    close() { this.closedFlag = true; env.closed++; }
    saveAs(file) { env.sheets.push({ title: this.title, out: file.path, w: this.w, h: this.h, layers: this.layers.slice(1).map((l) => ({ name: l.name, marks: l.marks.map((m) => ({ ...m })) })) }); }
  }
  function File(p) {
    if (!(this instanceof File)) return new File(p);
    this.path = String(p); this.fsName = this.path; this.name = this.path.split(/[\\/]/).pop(); this.encoding = '';
  }
  File.prototype.open = function (m) { this.m = m; return true; };
  File.prototype.read = function () { return fs.readFileSync(this.path, 'utf8'); };
  File.prototype.write = function (s) { fs.writeFileSync(this.path, s); };
  File.prototype.close = function () {};

  const app = {
    preferences: { rulerUnits: 'INCHES' }, displayDialogs: 'ALL', backgroundColor: null, activeDocument: null,
    documents: { add: (w, h, dpi, title) => { const d = new Doc(w.as('px'), h.as('px'), [], title); d.layers = [new Layer(d, [])]; d.layers[0].isBg = true; app.activeDocument = d; return d; } },
  };
  function open(file) {
    const src = sources[file.path];
    let d;
    if (src && src.fail) throw new Error(src.fail);
    if (src) d = new Doc(src.w, src.h, [{ name: src.name || 'tasarim', x: 0, y: 0, w: src.w, h: src.h }]);
    else if (/\.png$/i.test(file.path) && fs.existsSync(file.path)) {
      const b = fs.readFileSync(file.path);   // gercek PNG: olcu IHDR'dan
      const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
      d = new Doc(w, h, [{ name: 'serit', x: 0, y: 0, w, h }]);
    } else throw new Error('Dosya bulunamadı: ' + file.path);
    app.activeDocument = d;
    return d;
  }
  const E = (names) => Object.fromEntries(names.map((n) => [n, n]));
  Object.assign(env, {
    globals: {
      app, open, File, UnitValue,
      Units: E(['PIXELS']), DialogModes: E(['NO', 'ALL']), DocumentMode: E(['RGB']), ChangeMode: E(['RGB']), BitsPerChannelType: { EIGHT: 8 },
      ResampleMethod: E(['PRESERVEDETAILS', 'BICUBIC']), AnchorPosition: E(['MIDDLECENTER']), SaveOptions: E(['DONOTSAVECHANGES']),
      NewDocumentMode: E(['RGB']), DocumentFill: E(['WHITE']), Extension: E(['LOWERCASE']),
      SolidColor: function () { this.rgb = {}; }, PhotoshopSaveOptions: function () {},
    },
    opened,
  });
  return env;
}

// Betigi calistirir. sources: { 'dosya yolu': { w, h } }  (tasarim kaynaklari, piksel)
function runJsx(jsxFile, jobPath, sources) {
  const env = makeEnv(sources || {});
  const ctx = vm.createContext({ ...env.globals, __JOB: jobPath });
  vm.runInContext(fs.readFileSync(jsxFile, 'utf8'), ctx, { filename: jsxFile });
  return env;
}

module.exports = { runJsx };
