# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=1.26", "pillow>=10", "scipy>=1.11", "av>=14"]
# ///
"""Farben eines LTX-Kampfvideos an seine Schlüsselbilder angleichen, angewandt auf die schon freigestellten Bilder.

    uv run tools/ritter/kampf_farbe.py VIDEO_frames.zip --images A.png [B.png ...] [--at 0,48,96]
           --keyed PNG-ORDNER --out PNG-ORDNER [--sheet CHECK.jpg]

Die Farbabbildung (Polynom je Schlüsselbild + abklingender Rest) bestimmt colormatch.py aus dem gb10-assets-Skill
(video/scripts) an den rohen Grünbildern des Videos wie `colormatch.py match`, aber nur an den Figurenpixeln (der grüne
Hintergrund würde sonst die Abbildung bestimmen; --fit-all wie colormatch). Angewandt wird sie dann auf das RGB
der freigestellten RGBA-PNGs (CorridorKey, gerades Alpha, 000.png … = Videobild 0 …); Alpha bleibt unverändert.
So muss nach der Farbkorrektur nicht neu freigestellt werden. Danach: tools/ritter/corridorkey_einbau.sh OUT spielordner.
Skriptpfad von colormatch.py: Umgebungsvariable COLORMATCH, sonst neueste Version im Plugin-Cache.
"""
import argparse, glob, importlib.util, json, os, sys

import numpy as np
from PIL import Image
from scipy import ndimage


def load_colormatch():
    path = os.environ.get('COLORMATCH') or sorted(
        glob.glob(os.path.expanduser('~/.claude/plugins/cache/gb10-assets/gb10-assets/*/skills/video/scripts/colormatch.py')),
        key=lambda p: [int(x) if x.isdigit() else x for x in p.split('/')[-5].split('.')])[-1]
    spec = importlib.util.spec_from_file_location('colormatch', path)
    cm = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cm)
    return cm


def green(x):
    """Grünhintergrund in einem [0, 1]-Bild (wie kombi_bild.py, etwas weiter, weil LTX das Grün dunkler zeichnet)."""
    r, g, b = x[..., 0], x[..., 1], x[..., 2]
    return (g > 0.45) & (g > r + 0.2) & (g > b + 0.2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('video')
    ap.add_argument('--images', nargs='+', required=True)
    ap.add_argument('--at', type=lambda s: [int(x) for x in s.split(',')])
    ap.add_argument('--keyed', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--residual-s', type=float, default=0.75)
    ap.add_argument('--sheet')
    ap.add_argument('--fit-all', action='store_true', help='auch den grünen Hintergrund anpassen (wie colormatch)')
    a = ap.parse_args()
    cm = load_colormatch()

    v = cm.Video(a.video, None)
    pos = cm.keyframe_positions(len(a.images), v.count, a.at)
    order = sorted(range(len(a.images)), key=lambda i: pos[i])
    pos, images = [pos[i] for i in order], [a.images[i] for i in order]
    frames = dict(v.frames(set(pos)))
    keys = []
    for p, img in zip(pos, images):     # wie colormatch.match, aber auf Wunsch nur an den Figurenpixeln angepasst
        tgt = cm.cover_crop(cm.load_image(img), v.width, v.height)
        s, t = cm.small(frames[p]), cm.small(tgt)
        if a.fit_all:
            coef, mask = cm.fit(s, t)
        else:   # Grün (in Quelle oder Ziel) zählt nicht: sonst bestimmt der Hintergrund die Abbildung
            fig = ndimage.binary_erosion(~(green(s) | green(t)))   # ohne Mischpixel am Rand
            coef, keep = cm.fit(s[fig][:, None], t[fig][:, None])
            mask = np.zeros(fig.shape, bool)
            mask[fig] = keep[:, 0]
        res = cm.residual_map(s, t, coef, mask, v.width, v.height) if a.residual_s > 0 else None
        after = np.clip(cm.features(s) @ coef, 0, 1)
        if res is not None:
            after = np.clip(after + cm.small_float(res, s.shape), 0, 1)
        keys.append({'frame': p, 'image': str(img), 'coef': coef, 'residual': res, 'target': tgt,
                     'agreeing': round(float(mask.mean()), 3),
                     'before': cm.color_error(s, t, mask), 'after': cm.color_error(after, t, mask)})
    span = a.residual_s * v.fps

    files = sorted(glob.glob(os.path.join(a.keyed, '[0-9][0-9][0-9].png')))
    os.makedirs(a.out, exist_ok=True)
    for f in files:
        i = int(os.path.basename(f)[:3])
        rgba = np.asarray(Image.open(f).convert('RGBA'))
        if rgba.shape[:2] != (v.height, v.width):
            sys.exit(f'{f}: Größe {rgba.shape[1]}x{rgba.shape[0]} statt {v.width}x{v.height}')
        rgb = cm.correct(i, rgba[..., :3], keys, span, False)
        Image.fromarray(np.dstack([rgb, rgba[..., 3]]), 'RGBA').save(os.path.join(a.out, os.path.basename(f)))
    if a.sheet:
        shots = {p: (frames[p], cm.correct(p, frames[p], keys, span, False)) for p in pos}
        cm.make_sheet(a.sheet, keys, shots)
    print(json.dumps({'video': a.video, 'out': a.out, 'bilder': len(files),
                      'keyframes': [{k: kf[k] for k in ('frame', 'image', 'agreeing')}
                                    | {'delta_e_before': kf['before'], 'delta_e_after': kf['after']} for kf in keys]},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
