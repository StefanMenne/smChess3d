#!/usr/bin/env python3
"""Studio-Bilder für Kombi-Kampfvideos veredeln (Maßnahme A): jede Figur eng ausschneiden, mit edit_image und dem
Konzeptbild als zweiter Vorlage nachzeichnen lassen (Qwen zeichnet bildfüllend, daher der enge Ausschnitt), das
Ergebnis per Umriss-Abgleich (Skalierung, Verschiebung) genau auf die Studio-Figur legen und zusammensetzen.

  ausschnitt  <solo.png> <ausschnitt.png>          Figur allein vor Grün -> enger Ausschnitt (Seiten /16, längste 1024)
                                                    und <ausschnitt>.json mit der Lage im Vollbild
  einsetzen   <solo.png> <ausschnitt.json> <veredelt.png> <ebene.png>
                                                    -> RGBA-Ebene der Figur in Vollbildgröße, druckt die Überlappung
  zusammen    <aus.png> <ebene.png> [...]           Ebenen über Reingrün (0,255,0) legen, spätere oben

Ablauf: kampf_studio.mjs (start/angreifer/opfer/ende mit engem Videobereich) -> ausschnitt -> edit_image (Prompt:
Details wie Bild 2, Farben/Helligkeit/Rahmen wie Bild 1, Grün ohne Schatten) -> einsetzen -> zusammen.
"""
import json
import sys
from PIL import Image

GREEN = (0, 255, 0)


def figure_mask(im, step=1):
    px = im.load()
    w, h = im.size
    return {(x, y) for y in range(0, h, step) for x in range(0, w, step)
            if not (px[x, y][1] > 150 and px[x, y][1] > px[x, y][0] + 60 and px[x, y][1] > px[x, y][2] + 60)}


def ausschnitt(solo, out):
    im = Image.open(solo).convert('RGB')
    m = Image.new('L', im.size)
    m.putdata([0 if (g > 150 and g > r + 60 and g > b + 60) else 255 for r, g, b in im.getdata()])
    x0, y0, x1, y1 = m.getbbox()
    mx, my = int((x1 - x0) * 0.08), int((y1 - y0) * 0.06)
    box = [max(0, x0 - mx), max(0, y0 - my), min(im.width, x1 + mx), min(im.height, y1 + my)]
    c = im.crop(box)
    s = 1024 / max(c.size)
    size = [round(c.width * s / 16) * 16, round(c.height * s / 16) * 16]
    c.resize(size, Image.LANCZOS).save(out)
    json.dump({'box': box, 'size': size}, open(out.rsplit('.', 1)[0] + '.json', 'w'))
    print(out, box, size)


def einsetzen(solo, meta, ed, out):
    box = json.load(open(meta))['box']
    full = Image.open(solo).convert('RGB')
    bw, bh = box[2] - box[0], box[3] - box[1]
    ref = figure_mask(full.crop(box), 2)
    edited = Image.open(ed).convert('RGB')
    best = None
    for sc in [0.92 + 0.01 * i for i in range(17)]:
        ew, eh = round(bw * sc), round(bh * sc)
        mk = figure_mask(edited.resize((ew, eh), Image.LANCZOS), 2)
        for dx in range(-48, 49, 4):
            for dy in range(-48, 49, 4):
                ox, oy = (bw - ew) // 2 + dx, (bh - eh) // 2 + dy
                sh = {((x + ox) // 2 * 2, (y + oy) // 2 * 2) for x, y in mk}
                iou = len(ref & sh) / len(ref | sh)
                if best is None or iou > best[0]:
                    best = (iou, sc, ox, oy)
    iou, sc, ox, oy = best
    ew, eh = round(bw * sc), round(bh * sc)
    e2 = edited.resize((ew, eh), Image.LANCZOS)
    alpha = Image.new('L', e2.size)
    alpha.putdata([255 if g - max(r, b) < 40 else 0 if g - max(r, b) > 100 else int(255 * (100 - g + max(r, b)) / 60)
                   for r, g, b in e2.getdata()])
    layer = Image.new('RGBA', full.size, (0, 0, 0, 0))
    e2a = e2.convert('RGBA')
    e2a.putalpha(alpha)
    layer.paste(e2a, (box[0] + ox, box[1] + oy), e2a)
    layer.save(out)
    print(ed, 'Überlappung', round(iou, 3), 'Skalierung', round(sc, 2), 'Versatz', ox, oy)


def zusammen(out, layers):
    base = Image.new('RGBA', Image.open(layers[0]).size, GREEN + (255,))
    for f in layers:
        base.alpha_composite(Image.open(f).convert('RGBA'))
    base.convert('RGB').save(out)
    print(out)


if __name__ == '__main__':
    cmd, args = sys.argv[1], sys.argv[2:]
    {'ausschnitt': lambda: ausschnitt(*args), 'einsetzen': lambda: einsetzen(*args),
     'zusammen': lambda: zusammen(args[0], args[1:])}[cmd]()
