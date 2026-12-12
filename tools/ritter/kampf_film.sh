#!/bin/bash
# Film aus kampf_film.mjs zusammensetzen: MP4 (H.264, mit den Tönen der Kampfszene wie im Spiel) und animiertes WebP
# für die README (GitHub spielt es im Text ab; ein GIF wäre bei gleicher Qualität doppelt so groß)
#   tools/ritter/kampf_film.sh <ordner-von-kampf_film.mjs> <ziel-ohne-endung> [webp-breite=640] [webp-fps=15]
# -> <ziel>.mp4, <ziel>.webp
set -e
DIR=$1; OUT=$2; GW=${3:-640}; GF=${4:-15}
[ -f "$DIR/info.json" ] && [ -n "$OUT" ] || { echo "Aufruf: $0 film-ordner ziel [webp-breite] [webp-fps]"; exit 1; }
# Töne aus info.json (Datei, Einsatz in s): je einer verzögert, dann zusammengemischt (wie im Spiel gleichzeitig)
FPS=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['fps'])" "$DIR/info.json")
mapfile -t ARGS < <(python3 - "$DIR/info.json" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
s = m['sounds']
for x in s:
    print('-i'); print(x['file'])
f = ''.join(f"[{i + 1}:a]adelay={round(x['at'] * 1000)}:all=1[s{i}];" for i, x in enumerate(s))
f += ''.join(f'[s{i}]' for i in range(len(s))) + f'amix=inputs={len(s)}:normalize=0:duration=longest,apad[a]'
print('-filter_complex'); print(f)
PY
)
ffmpeg -loglevel error -y -framerate "$FPS" -i "$DIR/bilder/%05d.jpg" "${ARGS[@]}" -map 0:v -map "[a]" -shortest \
  -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -crf 20 -preset slow -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 128k "$OUT.mp4"
ffmpeg -loglevel error -y -framerate "$FPS" -i "$DIR/bilder/%05d.jpg" -vf "fps=$GF,scale=$GW:-1:flags=lanczos" \
  -c:v libwebp -quality 70 -compression_level 6 -loop 0 -an "$OUT.webp"
du -h "$OUT.mp4" "$OUT.webp"
