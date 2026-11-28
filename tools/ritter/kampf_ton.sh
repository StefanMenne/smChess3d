#!/bin/bash
# Ton eines Kampfvideos für das Spiel ablegen (aus der Original-MP4 von generate_video bzw. control_video):
#   tools/ritter/kampf_ton.sh video_<seed>.mp4 public/assets/sets/ritter/kampf/<angriff|tod>/<figur>
# Lautheit angleichen (die Videos sind sehr unterschiedlich laut), auf die Länge der Bildfolge kürzen (meta.json
# frames/fps; Sterbevideos sind gekürzt), am Ende 0,5 s ausblenden, als AAC ton.m4a (läuft in allen Browsern), und
# "sound": "ton.m4a" in meta.json eintragen. Das Spiel spielt ihn ab dem ersten Bild der Bildfolge ab.
set -e
MP4=$1; OUT=$2
[ -f "$MP4" ] && [ -f "$OUT/meta.json" ] || { echo "Aufruf: $0 video.mp4 ordner-mit-meta.json"; exit 1; }
DUR=$(python3 -c "import json,sys; m=json.load(open(sys.argv[1])); print(m['frames'] / m.get('fps', 24))" "$OUT/meta.json")
FADE=$(python3 -c "print(max(0, $DUR - 0.5))")
ffmpeg -loglevel error -y -i "$MP4" -vn -t "$DUR" \
  -af "loudnorm=I=-20:TP=-2:LRA=11,afade=t=out:st=$FADE:d=0.5" -ar 48000 -ac 2 -c:a aac -b:a 96k "$OUT/ton.m4a"
python3 - "$OUT/meta.json" <<'EOF'
import json, sys
p = sys.argv[1]
m = json.load(open(p))
m['sound'] = 'ton.m4a'
open(p, 'w').write(json.dumps(m) + '\n')
EOF
echo "$OUT/ton.m4a $(du -h "$OUT/ton.m4a" | cut -f1), $DUR s"
