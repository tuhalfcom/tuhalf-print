'use strict';
// Ekran yenileme yardimcilari (renderer.js kullanir).
//
// tekSira(run, ara): ayni anda en fazla bir calisma. Calisirken yeni istek gelirse, bitince BIR kez daha calisir
//   (ust uste gelen istekler tek seferde toplanir). Donen islev, suren calisma bitince cozulen sozu verir.
//   Yerel listeler ile ag isteyen listeler AYRI siralarda yenilenir: yavas bir ag istegi yerel listeyi bekletmez.
//
// sonIstek(): ust uste yapilan isteklerde yalnizca EN SON istegin cevabi gecerlidir. Once sorulup gec cevaplanan
//   (eski durumu tasiyan) cevap ekrana yazilmaz; boylece basilmis sayfa gec gelen eski bir cevapla "Basilacaklar"a
//   geri donmez.  const al = sonIstek();  const r = await al(() => api.sheets());  if (!r.guncel) return;  kullan(r.veri);
(function (root) {
  function tekSira(run, ara = 250, zaman = setTimeout) {
    let suren = null, yine = false;
    const calis = () => {
      if (suren) { yine = true; return suren; }
      suren = Promise.resolve().then(run).catch(() => {}).then(() => { suren = null; if (yine) { yine = false; zaman(calis, ara); } });
      return suren;
    };
    return calis;
  }
  function sonIstek() {
    let sira = 0;
    return async (iste) => { const benim = ++sira; const veri = await iste(); return { guncel: benim === sira, veri }; };
  }
  const api = { tekSira, sonIstek };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Yenile = api;
})(typeof window !== 'undefined' ? window : globalThis);
