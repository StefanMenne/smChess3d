#!/bin/bash
# Einzelbilder eines LTX-Videos (generate_video frames=True, Grün-Hintergrund) freistellen und als WebP mit Alpha
# für das Spiel ablegen:
#   tools/ritter/kampf_frames.sh video_<seed>_frames.zip public/assets/sets/ritter/kampf/<ordner> [groesse=1024] [treffer] [bilder] [ab]
# treffer: bei Angriffsvideos das Bild, in dem die Waffe das Opfer trifft (dort startet das Sterbevideo), sonst -
# bilder:  Sterbevideo: so viele Bilder ab der Reaktion nehmen (kürzen, sobald das Opfer still liegt), sonst -
# ab:      Sterbevideo: Bild, in dem das Opfer zu reagieren beginnt (meta.react). Die Bilder davor bleiben drin: das
#          erste Bild ist genau die Figur aus dem Studio, das Spiel startet das Video so früh, dass react auf den
#          Treffer fällt (Abschneiden ergäbe einen Sprung, weil LTX die Figur schon in den ersten Bildern verändert)
# Bricht ab, wenn meta.json im Zielordner einen Eintrag "retusche" hat (FORCE=1 erzwingt es)
# FRAC=… UP=…: eigener Videobereich des Videos (wie bei kampf_studio.mjs angegeben, steht in region.json) -> meta.json
# KEY=0x00ff00 für Bilder aus dem Studio (kampf_rig.mjs), sonst das LTX-Grün
# Danach tools/ritter/kampf_ton.sh für den Ton (schreibt meta.json neu, das hier überschreibt den Eintrag sound)
# Chromakey auf das Grün, das LTX aus dem Reingrün der Vorlagen macht (gemessen um 07EB03), Grünstich an den Rändern entfernen (despill), dann meta.json.
set -e
ZIP=$1; OUT=$2; SIZE=${3:-1024}; HIT=${4:-}; [ "$HIT" = - ] && HIT=; COUNT=${5:-}; [ "$COUNT" = - ] && COUNT=; FROM=${6:-0}
[ -f "$ZIP" ] && [ -n "$OUT" ] || { echo "Aufruf: $0 frames.zip zielordner [groesse]"; exit 1; }
# Von Hand nachbearbeitete Bildfolgen (meta.json "retusche") nicht aus Versehen überschreiben
if [ -f "$OUT/meta.json" ] && grep -q '"retusche"' "$OUT/meta.json" && [ "${FORCE:-}" != 1 ]; then
  echo "$OUT ist retuschiert und würde überschrieben:"
  python3 -c "import json,sys; print(' ', json.load(open(sys.argv[1]))['retusche'])" "$OUT/meta.json"
  echo "Mit FORCE=1 trotzdem neu erzeugen und die Retusche danach wiederholen."; exit 1
fi
TMP=$(mktemp -d)
unzip -q "$ZIP" -d "$TMP"
mapfile -t PNGS < <(find "$TMP" -name '*.png' | sort | head -n "$(( ${COUNT:-100000} + FROM ))")
[ ${#PNGS[@]} -gt 0 ] || { echo "keine PNGs in $ZIP"; exit 1; }
mkdir -p "$OUT"
rm -f "$OUT"/*.webp
i=0
for f in "${PNGS[@]}"; do ln -s "$f" "$TMP/in_$(printf %04d $i).png"; i=$((i+1)); done
# Grünsaum (despill) nur an den Rändern entfernen: voll deckende Pixel behalten ihre Originalfarbe (despill auf das ganze
# Bild nimmt auch Petrol, Hellblau usw. das Grün -> Umhang blauer, Eis lila, Sprung zur 3D-Figur); ein Randband von ~4 px
# (Maske erodiert, weich) bekommt die Korrektur auch. DESPILL=alle: altes Verhalten
if [ "${DESPILL:-rand}" = alle ]; then
  VF="format=rgba,chromakey=${KEY:-0x07eb03}:0.13:0.06,despill=type=green:mix=0.6:expand=0.2,scale=${SIZE}:${SIZE}"
else
  VF="format=gbrap,split=2[o][x];[x]chromakey=${KEY:-0x07eb03}:0.13:0.06,despill=type=green:mix=0.6:expand=0.2,split=3[k][ka][km];\
[km]alphaextract,lut=c0='if(gte(val,250),255,0)',erosion,erosion,erosion,erosion,gblur=sigma=1.5,format=gbrap[m];[ka]alphaextract[a];\
[k][o][m]maskedmerge,format=gbrap[c];[c][a]alphamerge,format=rgba,scale=${SIZE}:${SIZE}"
fi
ffmpeg -loglevel error -i "$TMP/in_%04d.png" -filter_complex "$VF" \
  -c:v libwebp -quality 82 -start_number 0 -f image2 "$OUT/%03d.webp"
N=$(ls "$OUT"/*.webp | wc -l)
echo "{ \"frames\": $N, \"fps\": 24, \"size\": $SIZE${HIT:+, \"hit\": $HIT}, \"react\": $FROM${FRAC:+, \"frac\": $FRAC, \"up\": ${UP:-0}} }" > "$OUT/meta.json"
rm -rf "$TMP"
du -sh "$OUT"; cat "$OUT/meta.json"
