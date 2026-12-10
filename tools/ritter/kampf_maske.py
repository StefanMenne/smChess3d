#!/usr/bin/env python3
"""Fremdes in den ersten Bildern eines Kampfvideos wegwischen: In den Bildern von..bis wird alles außerhalb des
Rechtecks um die Figur aus Bild 0 (plus Rand) durchsichtig. Für Dinge, die LTX von außen hereinfliegen lässt, solange
die Figur noch stillsteht (roter Turm: Stein fliegt in Bild 2–7 von links unten herein).

    python3 tools/ritter/kampf_maske.py <kampf-ordner> 1 7 8 7   (damals kampf/angriff/turm_schwarz, gelöscht am 10.12.)

Optionales 5. Argument halten: ab diesem Bild bis bis wird das vorige (gewischte) Bild wiederholt – für Bilder, in
denen das Fremde schon in das Rechteck ragt (roter Turm: Bild 7, der Stein wäre sonst gerade abgeschnitten).

NACH kampf_frames.sh laufen lassen (das schreibt die Bilder neu). Speichert WebP wie kampf_frames.sh (Qualität 82).
"""
import sys
from PIL import Image

out, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
margin = int(sys.argv[4]) if len(sys.argv) > 4 else 8
hold = int(sys.argv[5]) if len(sys.argv) > 5 else last + 1

a0 = Image.open(f'{out}/000.webp').getchannel('A').point(lambda v: 255 if v > 128 else 0)
x0, y0, x1, y1 = a0.getbbox()
box = (max(0, x0 - margin), max(0, y0 - margin), min(a0.width, x1 + margin), min(a0.height, y1 + margin))

for i in range(first, last + 1):
    path = f'{out}/{i:03d}.webp'
    if i >= hold:
        Image.open(f'{out}/{i - 1:03d}.webp').save(path, 'WEBP', lossless=False, quality=82, alpha_quality=100, method=6)
        print(path, '= Bild', i - 1)
        continue
    im = Image.open(path).convert('RGBA')
    clear = Image.new('RGBA', im.size, (0, 0, 0, 0))
    clear.paste(im.crop(box), box[:2])
    clear.save(path, 'WEBP', quality=82, alpha_quality=100, method=6)
    print(path, 'außerhalb', box, 'gelöscht')
