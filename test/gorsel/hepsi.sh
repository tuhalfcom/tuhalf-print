#!/usr/bin/env bash
# Butun gorsel senaryolari sirayla calistirir; beklenmeyen sonuc ("HATA ..."), yakalanmamis hata ya da konsol hatasi
# varsa 1 ile cikar. Kullanim (proje kokunden):  bash test/gorsel/hepsi.sh
# Not: senaryolar sahte Shopify / Geliver / etiket sunucusu / Teeinblue ile calisir; gercek siparis, kargo, baski isi ya da para hareketi olmaz.
set -u
cd "$(dirname "$0")/../.."
kotu=0
kos() {  # kos <ad> [ORTAM=deger ...]
  local ad="$1"; shift
  python3 test/gorsel/veri.py >/dev/null || { echo "veri hazirlanamadi"; exit 2; }
  local cikti
  cikti=$(env "$@" timeout 260 xvfb-run -a ./node_modules/.bin/electron --no-sandbox test/gorsel/ana.js 2>&1)
  local hata
  hata=$(printf '%s\n' "$cikti" | grep -E "^(HATA|UNHANDLED)")
  local kh
  kh=$(printf '%s\n' "$cikti" | grep -E "^konsol hatalari:" | tail -1)
  if [ -z "$kh" ]; then hata="${hata}"$'\n'"senaryo bitmedi (zaman asimi ya da cokme)";
  elif [ "$kh" != "konsol hatalari: yok" ]; then hata="${hata}"$'\n'"$(printf '%s\n' "$cikti" | grep -A8 -E "^konsol hatalari:" | grep -E "^(konsol hatalari:|  )")"; fi
  if [ -n "$(printf '%s' "$hata" | tr -d '[:space:]')" ]; then kotu=1; echo "✗ $ad"; printf '%s\n' "$hata" | sed 's/^/    /' | cut -c1-300; else echo "✓ $ad"; fi
}
kos "varsayilan"            H_X=1
kos "yazdirma hatasi"       H_SCEN=fail H_PRINTFAIL=1
kos "hazir / kargo arama"   H_SCEN=hazir
kos "not karti"             H_SCEN=not
kos "tekrar baski"          H_SCEN=tekrar
kos "cok sayfa"             H_SCEN=cok
kos "satin al"              H_SCEN=satinal
kos "satin al (bakiye yok)" H_SCEN=satinal H_NOBAL=1
kos "toplu alim"            H_SCEN=toplu
kos "toplu alim (bakiye yok)" H_SCEN=toplu H_NOBAL=1
kos "silinen siparis"       H_SCEN=silinen
kos "silinen (Shopify'a sorulamiyor)" H_SCEN=silinen H_IDFAIL=1
kos "silinen (okunabilen araligin disinda)" H_SCEN=silinen H_OLDEST=3290
kos "trendyol"              H_SCEN=trendyol
kos "trendyol (token yok)"  H_SCEN=trendyol H_NOTOKEN=1
kos "sag tik menusu"        H_SCEN=sagtik
kos "A4 etiket kagidi"      H_SCEN=a4
kos "adresi hatali siparis"  H_SCEN=adres
kos "hepsini yeniden diz"    H_SCEN=sifirla
kos "elle basilan / yeniden diz" H_SCEN=elle
kos "tek tasarim indir"      H_SCEN=parca
kos "trendyol eski tip tasarim" H_SCEN=tyeski
kos "ikinci kopya olusmaz"   H_SCEN=kismi
kos "liste agi beklemez"     H_SCEN=liste
exit $kotu
