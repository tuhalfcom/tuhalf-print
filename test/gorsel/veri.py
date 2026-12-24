#!/usr/bin/env python3
"""Gorsel deneme icin sahte veri: BASKI klasoru, ayar ve durum dosyalari, ornek tasarimlar.
Kullanim:  python3 test/gorsel/veri.py [klasor] [strip]      (Pillow gerekir; "strip" = baski alti kodu acik)
Gercek hicbir bilgi icermez; ana.js bu klasoru kullanir."""
import json, os, shutil, sys, tempfile
from datetime import datetime, timedelta
from PIL import Image, ImageDraw, ImageFont

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), 'tuhalf-gorsel', 'veri')
STRIP = len(sys.argv) > 2 and sys.argv[2] == 'strip'
shutil.rmtree(ROOT, ignore_errors=True)
UD = os.path.join(ROOT, 'ud'); BASKI = os.path.join(ROOT, 'BASKI')
os.makedirs(UD); os.makedirs(BASKI)

now = datetime.now()
day = now.strftime('%d-%m-%y') + '-SIPARISLER'
dayp = os.path.join(BASKI, day)
ms = lambda d: int(d.timestamp() * 1000)

# Kalin bir yazi tipi: bulunan ilki kullanilir
FONTS = ['/usr/share/fonts/opentype/inter/Inter-Black.otf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf']
FB = FM = next((f for f in FONTS if os.path.exists(f)), None)
if not FB: sys.exit('Kalin bir yazi tipi bulunamadi; FONTS listesine ekleyin.')

def poster(path, name, number, bg, fg, accent, ratio=(5, 7)):
    w = 500; h = int(w * ratio[1] / ratio[0])
    im = Image.new('RGB', (w, h), bg); d = ImageDraw.Draw(im)
    for i in range(-h, w, 46): d.line([(i, 0), (i + h, h)], fill=accent, width=10)
    d.rectangle([28, 28, w - 28, h - 28], outline=fg, width=3)
    f1 = ImageFont.truetype(FB, 250); f2 = ImageFont.truetype(FB, 54); f3 = ImageFont.truetype(FM, 20)
    tw = d.textlength(number, font=f1); d.text(((w - tw) / 2, h * 0.24), number, font=f1, fill=fg)
    tw = d.textlength(name, font=f2); d.text(((w - tw) / 2, h * 0.14), name, font=f2, fill=fg)
    t = 'ÖRNEK TASARIM'; tw = d.textlength(t, font=f3); d.text(((w - tw) / 2, h - 74), t, font=f3, fill=fg)
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path)

# (dosya adi, ebat klasoru, isim, numara, zemin, yazi, cizgi)
FILES = [
    ('3301-30x42-Siyah.png', '30x42', 'EMRE', '10', '#12233f', '#f3d34a', '#172b4d'),
    ('3302-50x70-Naturel.png', '50x70', 'DEFNE', '7', '#7a1626', '#ffffff', '#8c1c2e'),
    ('3303-50x70-Siyah-Urun-1.png', '50x70', 'KEREM', '9', '#101010', '#ffffff', '#1c1c1c'),
    ('3303-30x42-Beyaz-Urun-2.png', '30x42', 'ELİF', '23', '#e9e4d8', '#1a1a1a', '#ded8ca'),
    ('3304-30x42-Siyah.png', '30x42', 'ARDA', '8', '#0f3d2e', '#ffffff', '#134a38'),
    ('3305-50x70-Siyah.png', '50x70', 'MERT', '11', '#23233a', '#ffd23f', '#2b2b47'),
    ('3306-30x42-Siyah.png', '30x42', 'CAN', '5', '#3a1d0f', '#ffe9c7', '#46240f'),
    ('3307-50x70-Siyah.png', '50x70', 'ZEYNEP', '17', '#14324a', '#ffffff', '#193d5a'),
    ('3308-30x42-Siyah.png', '30x42', 'BARIŞ', '4', '#2d2d2d', '#f2f2f2', '#383838'),
    ('3309-30x42-Cercevesiz.png', '30x42', 'DENİZ', '1', '#103b52', '#ffffff', '#154a66'),
    ('3311-50x70-Beyaz.png', '50x70', 'ECE', '14', '#f1ede4', '#1b2a4a', '#e6e1d5'),
    ('3312-30x42-Siyah-2Adet.png', '30x42', 'ALİ', '6', '#1d1d2b', '#ffffff', '#262638'),
    ('3313-50x70-Ceviz.png', '50x70', 'SELİN', '3', '#402a1a', '#ffe7c2', '#4c3220'),
    ('3290-30x42-Siyah.png', '30x42', 'OKAN', '2', '#202020', '#ffffff', '#2a2a2a'),
    ('3291-50x70-Naturel.png', '50x70', 'İREM', '21', '#254031', '#ffffff', '#2d4d3b'),
    ('3295-30x42-Siyah.png', '30x42', 'UMUT', '19', '#1a2740', '#ffffff', '#20304f'),
    ('3296-50x70-Siyah.png', '50x70', 'NAZ', '13', '#331a33', '#ffffff', '#3f2040'),
]
items = []
for fn, size, name, num, bg, fg, ac in FILES:
    r = (30, 42) if size == '30x42' else (5, 7)
    fp = os.path.join(dayp, size, '_Dizildi', fn)
    poster(fp, name, num, bg, fg, ac, r)
    t4 = (now - timedelta(hours=4)).timestamp(); os.utime(fp, (t4, t4))   # dosya, sayfa hazirlanmadan once inmistir
    items.append({'fileName': fn, 'name': fn[:-4]})
# 3320: indirildi ama henuz dizilmedi (baski sirasinda bekliyor)
poster(os.path.join(dayp, '30x42', '3320-30x42-Siyah.png'), 'KAAN', '22', '#1f2d24', '#ffffff', '#26382c', (30, 42))
poster(os.path.join(dayp, '50x70', '3321-50x70-Naturel.png'), 'ASLI', '15', '#3d2330', '#ffffff', '#4a2a3a', (5, 7))

sheets = os.path.join(dayp, '_Sayfalar'); os.makedirs(sheets)
printed = {}
half = len(items) // 2
for n, part in enumerate([items[:half], items[half:]], 1):
    psd = os.path.join(sheets, f'Sayfa-{n}.psd'); open(psd, 'wb').write(b'8BPS')
    json.dump({'items': part, 'created': ms(now - timedelta(hours=3)), 'createdAt': ms(now - timedelta(hours=3))}, open(psd[:-4] + '.json', 'w'))
    printed[psd] = ms(now - timedelta(hours=2, minutes=10 * n))

y = now - timedelta(days=1)
packed = {'3306': ms(y.replace(hour=16, minute=40)), '3290': ms(y.replace(hour=17, minute=25)), '3291': ms(y.replace(hour=17, minute=48)),
          '3295': ms(now - timedelta(minutes=95)), '3296': ms(now - timedelta(minutes=41))}
state = {
    'downloaded': [], 'printed': printed, 'packed': packed, 'packedBy': {k: 'Paket-1' for k in packed},
    'labelsPrinted': {'geliver:S3306': packed['3306'], 'geliver:S3290': packed['3290'], 'cod:3291': packed['3291'], 'geliver:S3295': packed['3295'], 'geliver:S3296': packed['3296']},
    'packSince': ms(now - timedelta(days=3)), 'sorunlu': {},
}
json.dump(state, open(os.path.join(UD, 'state.json'), 'w'))
config = {
    'shop': 'tuhalf-deneme.myshopify.com', 'clientId': 'deneme', 'clientSecret': 'deneme', 'apiVersion': '2026-10',
    'downloadDir': BASKI, 'openAtLogin': False, 'schema': 4, 'station': 'Paket-1', 'roles': {'download': False}, 'sound': False,
    'kargo': {'geliverToken': 'deneme', 'codUrl': 'https://etiket.deneme.invalid', 'codKey': 'deneme', 'printer': 'ZJ-9210', 'days': 14},
    'print': {'rollWidthMm': 609.6, 'maxLengthMm': 720.01, 'marginMm': 3, 'gapMm': 1, 'dpi': 300, 'portraitLocked': [], 'minFill': 75,
              'strip': {'enabled': STRIP, 'bottomMm': 1, 'leftMm': 8, 'heightMm': 3.2}},
}
json.dump(config, open(os.path.join(UD, 'config.json'), 'w'))

# Geliver etiketi yerine gececek ornek PDF (100x150 mm)
lab = Image.new('RGB', (1181, 1772), '#ffffff'); d = ImageDraw.Draw(lab)
d.rectangle([40, 40, 1141, 900], outline='#000', width=6)
d.text((80, 80), 'ÖRNEK KARGO FİŞİ', font=ImageFont.truetype(FB, 70), fill='#000')
d.text((80, 200), 'ALICI: Örnek Müşteri', font=ImageFont.truetype(FM, 48), fill='#000')
x = 80
for i in range(120):
    wdt = 4 + (i * 7 % 3) * 4
    if i % 2 == 0: d.rectangle([x, 520, x + wdt, 820], fill='#000')
    x += wdt
lab.save(os.path.join(ROOT, 'etiket.pdf'), resolution=300)
Image.open(os.path.join(dayp, '50x70', '_Dizildi', '3307-50x70-Siyah.png')).save(os.path.join(ROOT, 'onizleme.png'))
print('ok', dayp)
