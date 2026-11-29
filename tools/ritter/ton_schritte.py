#!/usr/bin/env python3
"""Geräusche fürs Laufen aus generate_sound-Aufnahmen (MOSS-SoundEffect) schneiden.

  Schritte:  python3 tools/ritter/ton_schritte.py schritte <ausgabeordner> <praefix> aufnahme.wav [...]
             Einzelne Schritte an ihren Einsätzen (Sprung aus der Stille) herausschneiden, je höchstens 0,45 s, nur mindestens
             halb so laut wie der lauteste Schritt der Aufnahme,
             Ende ausgeblendet, alle auf gleiche Spitze; -> <praefix>_<n>.m4a
  Schleife:  python3 tools/ritter/ton_schritte.py schleife <ausgabe.m4a> aufnahme.wav [start=1.0] [laenge=4.0]
             Abschnitt nahtlos schleifbar machen (Ende 0,4 s in den Anfang überblendet)

Prompts: Schritte „slow heavy footsteps of an armored knight walking on a stone floor, ... clearly separated single
steps with silence between them, about one step per second“ (8 s; einzelne 1-s-Schritte gerieten meist unsauber),
Rollen „heavy wooden siege tower on wooden wheels rolling slowly over a stone floor, continuous ...“ (8 s).
Braucht ffmpeg (AAC, läuft in allen Browsern).
"""
import math
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path


def read(path):
    w = wave.open(str(path))
    n, sr = w.getnframes(), w.getframerate()
    assert w.getsampwidth() == 2 and w.getnchannels() == 1, 'erwartet 16 bit mono'
    return list(struct.unpack('<%dh' % n, w.readframes(n))), sr


def write_m4a(samples, sr, out):
    with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
        w = wave.open(tmp.name, 'wb')
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(struct.pack('<%dh' % len(samples), *[max(-32768, min(32767, int(v))) for v in samples]))
        w.close()
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', tmp.name, '-c:a', 'aac', '-b:a', '96k', str(out)],
                       check=True)


def onsets(x, sr, win_s=0.01):
    win = int(sr * win_s)
    env = [math.sqrt(sum(v * v for v in x[i:i + win]) / win) for i in range(0, len(x) - win, win)]
    peak = max(env)
    db = [20 * math.log10(e / peak + 1e-9) for e in env]
    found, quiet = [], 3
    for i, v in enumerate(db):
        if v < -30:
            quiet += 1
        elif v > -20 and quiet >= 3:
            found.append(i * win)
            quiet = 0
        elif v >= -30:
            quiet = 0
    return found


def steps(out_dir, prefix, files):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    k = 0
    for f in files:
        x, sr = read(f)
        ons = onsets(x, sr)
        top = max(abs(v) for v in x)
        for j, a in enumerate(ons):
            a = max(0, a - int(0.01 * sr))
            b = min(len(x), a + int(0.45 * sr), ons[j + 1] - int(0.02 * sr) if j + 1 < len(ons) else len(x))
            seg = x[a:b]
            if max(abs(v) for v in seg) < 0.5 * top:   # leises Nachgeräusch (Schleifen, Klirren), kein Schritt
                continue
            fade = min(len(seg) // 3, int(0.12 * sr))
            for i in range(fade):
                seg[len(seg) - fade + i] *= 1 - (i + 1) / fade
            peak = max(abs(v) for v in seg) or 1
            seg = [v * 0.89 * 32767 / peak for v in seg]   # -1 dBFS
            k += 1
            out = out_dir / f'{prefix}_{k}.m4a'
            write_m4a(seg, sr, out)
            print(out, f'{len(seg) / sr:.2f} s aus {Path(f).name} bei {a / sr:.2f} s')


def loop(out, f, start=1.0, length=4.0, cross=0.4):
    x, sr = read(f)
    a, n, c = int(start * sr), int(length * sr), int(cross * sr)
    body = x[a:a + n]
    tail = x[a + n:a + n + c]   # was nach dem Abschnitt kommt, blendet in dessen Anfang über
    for i in range(c):
        t = i / c
        body[i] = body[i] * math.sqrt(t) + tail[i] * math.sqrt(1 - t)
    peak = max(abs(v) for v in body) or 1
    write_m4a([v * 0.89 * 32767 / peak for v in body], sr, out)
    print(out, f'{length:.2f} s Schleife aus {Path(f).name} ab {start:.2f} s')


if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'schritte':
        steps(sys.argv[2], sys.argv[3], sys.argv[4:])
    elif mode == 'schleife':
        loop(sys.argv[2], sys.argv[3], *map(float, sys.argv[4:6]))
    else:
        sys.exit(__doc__)
