# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=1.26", "pillow>=10"]
# ///
"""Ruhige Bilder in den Kampfvideos defensiv streichen (kürzerer Ablauf, ohne die Bewegung anzufassen):
  - bereit-Videos: ruhige Bilder nach Videobild 0 (hinter den Übergangsbildern von kampf_uebergang.py)
  - Kampfvideos je Paar: ruhige Bilder nach Bild 0 und vor dem letzten Bild
Das erste bzw. letzte Bild bleibt immer (es schließt an das vorige bzw. nächste Segment an).

    uv run tools/ritter/kampf_kuerzen.py [--anwenden] [--bericht DATEI.json] [Ordner ...]

Ohne Ordner: alle .../kampf/sequenz/*/bereit und .../kampf/paare/*-*. Ohne --anwenden nur der Bericht.

Ruhig: mittlere Änderung gegenüber dem Bezugsbild (Bild 0 bzw. letztes Bild; vormultipliziertes RGBA, 256², nur wo
eine der beiden Figuren ist) höchstens SCHWELLE (LTX flackert auch im Stand um 1,2-1,6). Bewegung beginnt beim ersten
Bild darüber; davor bleiben ABSTAND Bilder stehen (langsames Anlaufen), höchstens HOECHSTENS Bilder je Stelle.
Ton: liegt im gestrichenen Stück ein lautes Geräusch (über LAUT x Spitzenpegel), wird entsprechend weniger gestrichen;
der Rest wird aus dem Ton herausgeschnitten. meta.json: frames, gekuerzt.
"""
import argparse, glob, json, os, subprocess, sys

import numpy as np
from PIL import Image

SCHWELLE = 2.0
ABSTAND = 3
HOECHSTENS = 12
LAUT = 0.25
ROOT = 'public/assets/sets/ritter/kampf'


def bild(d, i):
    return np.asarray(Image.open(f'{d}/{i:03d}.webp').convert('RGBA').resize((256, 256), Image.BOX)).astype(float)


def aenderung(d, ref, idxs):
    r = bild(d, ref)
    pm = lambda f: f[..., :3] * f[..., 3:] / 255   # noqa: E731
    out = []
    for i in idxs:
        f = bild(d, i)
        m = (r[..., 3] > 20) | (f[..., 3] > 20)
        out.append(float(np.abs(pm(f) - pm(r))[m].mean()))
    return out


def ruhig(kurve):
    """Anzahl ruhiger Bilder vor dem Bewegungsbeginn."""
    return next((k for k, v in enumerate(kurve) if v > SCHWELLE), len(kurve))


def ton_lesen(p):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', p, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def ton_begrenzen(meta, d, a, k, fps, vorn):
    """Streichen der Bilder [a, a+k) (vorn: von a an; sonst bis a+k) nur so weit, wie dort kein lautes Geräusch ist."""
    if not meta.get('sound') or k <= 0:
        return k
    x = np.abs(ton_lesen(f"{d}/{meta['sound']}"))
    if not len(x) or x.max() == 0:
        return k
    laut = np.nonzero(x > LAUT * x.max())[0] / 48000 * fps   # Zeitpunkte lauter Stellen in Bildern
    drin = laut[(laut >= a) & (laut < a + k)]
    if not len(drin):
        return k
    if vorn:   # Stück beginnt bei a: nur bis kurz vor das erste Geräusch streichen
        return max(0, int(drin.min() - a) - 2)
    return max(0, int(a + k - drin.max()) - 2)   # Stück endet bei a+k: erst nach dem letzten Geräusch beginnen


def ton_schneiden(meta, d, a, k, fps):
    if not meta.get('sound') or k <= 0:
        return
    p = f"{d}/{meta['sound']}"
    t0, t1 = a / fps, (a + k) / fps
    tmp = p + '.tmp.m4a'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', p, '-filter_complex',
                    f'[0:a]atrim=0:{t0},asetpts=PTS-STARTPTS[a];[0:a]atrim=start={t1},asetpts=PTS-STARTPTS[b];'
                    '[a][b]concat=n=2:v=0:a=1[o]', '-map', '[o]', '-c:a', 'aac', '-b:a', '160k', tmp], check=True)
    os.replace(tmp, p)


def bilder_streichen(d, n, a, k):
    """Bilder a … a+k-1 entfernen, die folgenden rücken nach."""
    for i in range(a, a + k):
        os.remove(f'{d}/{i:03d}.webp')
    for i in range(a + k, n):
        os.rename(f'{d}/{i:03d}.webp', f'{d}/{i - k:03d}.webp')


def plan(d):
    meta = json.load(open(f'{d}/meta.json'))
    if 'gekuerzt' in meta:
        return meta, []
    n, fps = meta['frames'], meta.get('fps', 24)
    stellen = []   # (Art, erstes gestrichenes Bild, Anzahl, ruhige Bilder)
    if d.endswith('/bereit'):
        v0 = int(meta.get('uebergang', '0').split()[0]) if 'uebergang' in meta else 0
        s = ruhig(aenderung(d, v0, range(v0 + 1, min(n, v0 + 1 + HOECHSTENS + ABSTAND + 6))))
        stellen.append(('bereit-anfang', v0 + 1, min(HOECHSTENS, max(0, s - ABSTAND)), s))
    else:
        s = ruhig(aenderung(d, 0, range(1, HOECHSTENS + ABSTAND + 7)))
        stellen.append(('kampf-anfang', 1, min(HOECHSTENS, max(0, s - ABSTAND)), s))
        s = ruhig(aenderung(d, n - 1, range(n - 2, n - HOECHSTENS - ABSTAND - 8, -1)))
        k = min(HOECHSTENS, max(0, s - ABSTAND))
        stellen.append(('kampf-ende', n - 1 - k, k, s))
    out = []
    for art, a, k, s in stellen:
        k2 = ton_begrenzen(meta, d, a, k, fps, vorn=art != 'kampf-ende')
        if art == 'kampf-ende':
            a += k - k2
        out.append({'art': art, 'ab': a, 'anzahl': k2, 'ruhig': s, 'ohne_ton_grenze': k})
    return meta, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ordner', nargs='*')
    ap.add_argument('--anwenden', action='store_true')
    ap.add_argument('--bericht')
    a = ap.parse_args()
    dirs = a.ordner or sorted(glob.glob(f'{ROOT}/sequenz/*/bereit')) + sorted(
        d for d in glob.glob(f'{ROOT}/paare/*-*') if os.path.isdir(d))
    bericht = {}
    for d in dirs:
        meta, stellen = plan(d)
        bericht[d] = stellen
        if not stellen:
            print(f'{d}: schon gekürzt')
            continue
        print(f"{d}: " + ', '.join(f"{s['art']} {s['anzahl']} (ruhig {s['ruhig']}"
                                     + (f", Ton {s['ohne_ton_grenze']}->{s['anzahl']}" if s['anzahl'] != s['ohne_ton_grenze'] else '')
                                     + ')' for s in stellen))
        if not a.anwenden:
            continue
        n, fps = meta['frames'], meta.get('fps', 24)
        for s in sorted(stellen, key=lambda s: -s['ab']):   # hinten zuerst, die vorderen Nummern bleiben gültig
            if s['anzahl']:
                bilder_streichen(d, n, s['ab'], s['anzahl'])
                ton_schneiden(meta, d, s['ab'], s['anzahl'], fps)
                n -= s['anzahl']
        meta['frames'] = n
        meta['gekuerzt'] = {s['art']: s['anzahl'] for s in stellen}
        open(f'{d}/meta.json', 'w').write(json.dumps(meta, ensure_ascii=False) + '\n')
    if a.bericht:
        json.dump(bericht, open(a.bericht, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
