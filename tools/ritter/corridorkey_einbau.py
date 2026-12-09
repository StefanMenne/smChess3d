# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=1.26", "pillow>=10"]
# ///
"""Mit CorridorKey 2.0 freigestellte Kampfbilder (RGBA-PNG 000.png … = Videobild 0 …, ALLE Bilder des genutzten
Videostücks) ins Spiel übernehmen, statt des Chromakeys von kampf_frames.sh:

    uv run tools/ritter/corridorkey_einbau.py <png-ordner> <spielordner>

Was der Spielordner laut meta.json schon hat, wird aus den freigestellten Bildern genauso neu gebaut:
  - meta.uebergang (bereit-Videos, kampf_uebergang.py): N Bilder vom 3D-Studiobild auf Videobild 0 davor; das
    Studiobild liegt in konzepte/ritter/kampf/uebergang/<figur>_<farbe>.png
  - meta.gekuerzt (kampf_kuerzen.py): bereit-anfang / kampf-anfang k = Videobilder 1…k gestrichen, kampf-ende k = die
    k Bilder vor dem letzten
Ton und übrige meta.json bleiben (der Ton ist schon passend), meta.freistellung = 'CorridorKey 2.0'.
Leiche: 1 Bild (CorridorKey bekommt das Standbild als kurze Folge, genommen wird 000.png).
Freistellen auf dem Asus (ssh gx10): cd ~/data/CorridorKey2.0 && .venv/bin/python scripts/key_png_sequences.py <in> <out>
"""
import json, os, re, shutil, subprocess, sys, tempfile

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kampf_uebergang import uebergang_bilder   # noqa: E402

STUDIO = 'konzepte/ritter/kampf/uebergang'


def videobilder(meta):
    """Nummern der Videobilder, die im Spiel stehen (nach dem Streichen), und die Bildzahl des Videostücks."""
    u = int(meta['uebergang'].split()[0]) if 'uebergang' in meta else 0
    g = meta.get('gekuerzt', {})
    n = meta['frames'] - u + sum(g.values())
    weg = set()
    for art in ('bereit-anfang', 'kampf-anfang'):
        weg |= set(range(1, 1 + g.get(art, 0)))
    k = g.get('kampf-ende', 0)
    weg |= set(range(n - 1 - k, n - 1))
    return [i for i in range(n) if i not in weg], n, u


def main():
    src_dir, out = sys.argv[1], sys.argv[2].rstrip('/')
    meta_p = os.path.join(out, 'meta.json')
    meta = json.load(open(meta_p))
    size = meta['size']
    keep, n, u = videobilder(meta)
    pngs = sorted(f for f in os.listdir(src_dir) if re.fullmatch(r'\d{3}\.png', f))
    if len(pngs) < n:
        sys.exit(f'{src_dir}: {len(pngs)} Bilder, gebraucht {n} (ganzes Videostück)')
    load = lambda i: np.asarray(Image.open(os.path.join(src_dir, f'{i:03d}.png')).convert('RGBA')  # noqa: E731
                                .resize((size, size), Image.LANCZOS)).astype(float) / 255
    with tempfile.TemporaryDirectory() as tmp:
        k = 0
        if u:
            m = re.search(r'sequenz/([a-z]+_(?:weiss|schwarz))/bereit$', out)
            studio = os.path.join(STUDIO, f'{m.group(1)}.png')
            src = np.asarray(Image.open(studio).convert('RGBA').resize((size, size), Image.LANCZOS)).astype(float) / 255
            for f in uebergang_bilder(src, load(keep[0]), u):
                Image.fromarray((f * 255 + 0.5).clip(0, 255).astype(np.uint8), 'RGBA').save(f'{tmp}/{k:03d}.png')
                k += 1
        for i in keep:   # Größe passt ffmpeg unten an
            shutil.copyfile(os.path.join(src_dir, f'{i:03d}.png'), f'{tmp}/{k:03d}.png')
            k += 1
        if k != meta['frames']:
            sys.exit(f'{out}: {k} Bilder gebaut, meta.frames {meta["frames"]}')
        for f in os.listdir(out):
            if f.endswith('.webp'):
                os.remove(os.path.join(out, f))
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-start_number', '0', '-i', f'{tmp}/%03d.png', '-frames:v', str(k),
                        '-vf', f'format=rgba,scale={size}:{size}', '-c:v', 'libwebp', '-quality', '82',
                        '-pix_fmt', 'yuva420p', '-start_number', '0', '-f', 'image2', f'{out}/%03d.webp'], check=True)
    meta['freistellung'] = 'CorridorKey 2.0'
    open(meta_p, 'w').write(json.dumps(meta, ensure_ascii=False) + '\n')
    print(f'{out}: {k} Bilder (Videobilder {len(keep)} von {n}, Übergang {u})')


if __name__ == '__main__':
    main()
