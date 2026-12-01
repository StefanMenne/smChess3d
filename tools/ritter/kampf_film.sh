#!/bin/bash
# Film aus kampf_film.mjs zusammensetzen: MP4 (H.264, mit dem Kampfton ab Beginn des Kampfvideos) und animiertes WebP
# für die README (GitHub spielt es im Text ab; ein GIF wäre bei gleicher Qualität doppelt so groß)
#   tools/ritter/kampf_film.sh <ordner-von-kampf_film.mjs> <ziel-ohne-endung> [webp-breite=640] [webp-fps=15]
# -> <ziel>.mp4, <ziel>.webp
set -e
DIR=$1; OUT=$2; GW=${3:-640}; GF=${4:-15}
[ -f "$DIR/info.json" ] && [ -n "$OUT" ] || { echo "Aufruf: $0 film-ordner ziel [webp-breite] [webp-fps]"; exit 1; }
read FPS START SOUND < <(python3 -c "import json,sys; m=json.load(open(sys.argv[1])); print(m['fps'], m['videoStart'], m['sound'])" "$DIR/info.json")
DELAY=$(python3 -c "print(int(round($START * 1000)))")
ffmpeg -loglevel error -y -framerate "$FPS" -i "$DIR/bilder/%05d.jpg" -i "$SOUND" \
  -filter_complex "[1:a]adelay=${DELAY}:all=1,apad[a]" -map 0:v -map "[a]" -shortest \
  -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -crf 20 -preset slow -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 128k "$OUT.mp4"
ffmpeg -loglevel error -y -framerate "$FPS" -i "$DIR/bilder/%05d.jpg" -vf "fps=$GF,scale=$GW:-1:flags=lanczos" \
  -c:v libwebp -quality 70 -compression_level 6 -loop 0 -an "$OUT.webp"
du -h "$OUT.mp4" "$OUT.webp"
