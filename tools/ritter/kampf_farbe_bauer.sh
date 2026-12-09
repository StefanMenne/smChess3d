#!/bin/bash
# Farben Bauer gegen Bauer an die LTX-Schlüsselbilder angleichen (tools/ritter/kampf_farbe.py), auf die CorridorKey-Bilder
# bauer_bauer/out -> bauer_bauer/farbe, Prüfblätter farbe/<ordner>.jpg. Vom Repo-Wurzelverzeichnis aus aufrufen.
# Reihenfolge wegen der Schnitte: bereit (3D k0_3d -> bereit -> stoss), dann Kampf mit Startbild aus den KORRIGIERTEN
# bereit-Bildern 48 (statt kombi/start.png aus den unkorrigierten), Ende = kombi/ende_* (ruhe + tot); heim von ruhe.png
# (= Sieger im Kampfende, statt des alten ende_94xxx, aus dem LTX es gemacht hat) bis mitte_3d (3D).
set -e
B=konzepte/ritter/kampf/sequenz/bauer; K=konzepte/ritter/kampf/corridorkey/bauer_bauer; F=tools/ritter/kampf_farbe.py
run(){ n=$1; shift; uv run -q $F "$@" --keyed $K/out/$n --out $K/farbe/$n --sheet $K/farbe/$n.jpg > $K/farbe/$n.json; }
mkdir -p $K/farbe
run sequenz__bauer_schwarz__bereit $B/rot/fest_angreifer/video_91101_frames.zip --images $B/rot_fest/{k0_3d,bereit,stoss}.png &
run sequenz__bauer_weiss__bereit $B/blau/fest_angreifer/video_91000_frames.zip --images $B/blau_fest/{k0_3d,bereit,stoss}.png &
run sequenz__bauer_schwarz__heim $B/rot/lang_zurueck/video_95200_frames.zip --images $B/rot_fest/{ruhe,mitte_3d}.png &
run sequenz__bauer_weiss__heim $B/blau/lang_zurueck/video_95100_frames.zip --images $B/blau_fest/{ruhe,mitte_3d}.png &
wait
uv run -q --with pillow python - $B/kombi/start.png $K/farbe/sequenz__bauer_{schwarz,weiss}__bereit/048.png $K/farbe/kombi_start.png <<'PY'
import sys
from PIL import Image
start, rot, blau, out = sys.argv[1:]
im = Image.open(start).convert('RGBA')
bg = Image.new('RGBA', im.size, im.getpixel((5, 5)))      # Grün von start.png, Blau über Rot wie kombi_bild.py
bg.alpha_composite(Image.open(rot).convert('RGBA')); bg.alpha_composite(Image.open(blau).convert('RGBA'))
bg.convert('RGB').save(out)
PY
run paare__wp-bp $B/kombi/blau_schlaegt_rot/video_96101_frames.zip --images $K/farbe/kombi_start.png $B/kombi/ende_blau_schlaegt_rot.png &
run paare__bp-wp $B/kombi/rot_schlaegt_blau/video_96200_frames.zip --images $K/farbe/kombi_start.png $B/kombi/ende_rot_schlaegt_blau.png &
wait
