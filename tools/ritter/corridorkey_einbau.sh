#!/bin/bash
# Mit CorridorKey 2.0 freigestellte Kampfbilder (RGBA-PNG, 000.png …) als WebP mit Alpha ins Spiel übernehmen, statt
# des Chromakeys von kampf_frames.sh. Ton und meta.json des Zielordners bleiben, meta.json bekommt "freistellung".
#   tools/ritter/corridorkey_einbau.sh <png-ordner> <spielordner>
# Bildzahl: so viele Bilder wie bisher im Spielordner (meta.frames), z. B. 1 bei einer Leiche (CorridorKey bekommt das
# Standbild als kurze Folge, genommen wird 000.png). Freistellen auf dem Asus (ssh gx10):
#   cd ~/data/CorridorKey2.0 && .venv/bin/python scripts/key_png_sequences.py <in> <out>
# (je Unterordner eine Bildfolge, Grünbilder wie in video_*_frames.zip, gleich nummeriert wie die WebPs)
set -e
IN=$1; OUT=$2
[ -d "$IN" ] && [ -f "$OUT/meta.json" ] || { echo "Aufruf: $0 png-ordner spielordner (mit meta.json)"; exit 1; }
N=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['frames'])" "$OUT/meta.json")
SIZE=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['size'])" "$OUT/meta.json")
[ "$(ls "$IN"/*.png | wc -l)" -ge "$N" ] || { echo "$IN: weniger als $N Bilder"; exit 1; }
rm -f "$OUT"/*.webp
ffmpeg -loglevel error -start_number 0 -i "$IN/%03d.png" -frames:v "$N" -vf "format=rgba,scale=$SIZE:$SIZE" \
  -c:v libwebp -quality 82 -pix_fmt yuva420p -start_number 0 -f image2 "$OUT/%03d.webp"
python3 - "$OUT/meta.json" <<'EOF'
import json, sys
m = json.load(open(sys.argv[1])); m['freistellung'] = 'CorridorKey 2.0'
open(sys.argv[1], 'w').write(json.dumps(m) + '\n')
EOF
echo "$OUT: $(ls "$OUT"/*.webp | wc -l) Bilder, $(du -sh "$OUT" | cut -f1)"
