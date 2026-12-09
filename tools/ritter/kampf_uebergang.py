# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=1.26", "pillow>=10"]
# ///
"""Weichen Übergang 3D -> Video vor ein bereit-Video setzen: N Bilder (Standard 8 = 1/3 s), die vom exakten
3D-Studiobild auf Videobild 0 überblenden (die Figur steht dabei still). LTX zeichnet schon sein erstes Bild weicher
und mit anderen Details als die Vorlage; so springt es beim Schnitt nicht, sondern wird allmählich weicher.

    uv run tools/ritter/kampf_uebergang.py <spielordner> <studio_rgba.png> [N]

spielordner: .../kampf/sequenz/<figur>_<farbe>/bereit (WebPs 000…, meta.json, ton.m4a).
studio_rgba.png: die Figur aus battleStudio mit genauem Alpha (zweimal gerendert, vor Schwarz und vor Weiß:
alpha = 1 - (weiß - schwarz) / 255, Farbe = schwarz / alpha), 1024², wie das erste Videobild gelegt.
Die bisherigen Bilder rücken um N nach hinten (nicht neu kodiert), meta.frames + N, meta.uebergang, der Ton wird um
N Bilder verzögert. Ein Ordner, der schon meta.uebergang hat, bleibt unverändert.
"""
import json, os, subprocess, sys, tempfile

import numpy as np
from PIL import Image


def uebergang_bilder(src, v0, n):
    """n Bilder (RGBA float 0..1, gerades Alpha) vom Studiobild src weich auf das Videobild v0."""
    pm = lambda x: np.dstack([x[..., :3] * x[..., 3:], x[..., 3:]])   # noqa: E731
    out = []
    for k in range(n):
        t = k / n
        w = 1 - t * t * (3 - 2 * t)   # 1 bei Bild 0 (= 3D), weich gegen 0 zum Videobild 0 hin
        o = w * pm(src) + (1 - w) * pm(v0)
        a = o[..., 3:]
        rgb = np.where(a > 1e-4, o[..., :3] / np.maximum(a, 1e-4), 0)
        out.append(np.dstack([rgb, a]))
    return out


def main():
    out, studio = sys.argv[1], sys.argv[2]
    n = int(sys.argv[3]) if len(sys.argv) > 3 else 8
    meta_p = os.path.join(out, 'meta.json')
    meta = json.load(open(meta_p))
    if 'uebergang' in meta:
        print(f'{out}: hat schon einen Übergang')
        return
    frames, size, fps = meta['frames'], meta['size'], meta['fps']
    src = np.asarray(Image.open(studio).convert('RGBA').resize((size, size), Image.LANCZOS)).astype(float) / 255
    v0 = np.asarray(Image.open(os.path.join(out, '000.webp')).convert('RGBA')).astype(float) / 255
    for i in range(frames - 1, -1, -1):   # bisherige Bilder nach hinten
        os.rename(os.path.join(out, f'{i:03d}.webp'), os.path.join(out, f'{i + n:03d}.webp'))
    with tempfile.TemporaryDirectory() as tmp:
        for k, f in enumerate(uebergang_bilder(src, v0, n)):
            Image.fromarray((f * 255 + 0.5).clip(0, 255).astype(np.uint8), 'RGBA').save(os.path.join(tmp, f'{k:03d}.png'))
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-start_number', '0', '-i', os.path.join(tmp, '%03d.png'),
                        '-frames:v', str(n), '-vf', 'format=rgba', '-c:v', 'libwebp', '-quality', '82',
                        '-pix_fmt', 'yuva420p', '-start_number', '0', '-f', 'image2', os.path.join(out, '%03d.webp')],
                       check=True)
    if meta.get('sound'):
        snd = os.path.join(out, meta['sound'])
        tmp_snd = snd + '.tmp.m4a'
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', snd, '-af', f'adelay={round(n / fps * 1000)}:all=1',
                        '-c:a', 'aac', '-b:a', '160k', tmp_snd], check=True)
        os.replace(tmp_snd, snd)
    meta['frames'] = frames + n
    meta['uebergang'] = f'{n} Bilder vom 3D-Studiobild auf Videobild 0 überblendet, Ton um {n} Bilder verzögert'
    open(meta_p, 'w').write(json.dumps(meta, ensure_ascii=False) + '\n')
    print(f'{out}: {frames} -> {frames + n} Bilder')


if __name__ == '__main__':
    main()
