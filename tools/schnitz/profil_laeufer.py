# Rig-Profile der neuen Schnitz-Läufer (3.12.2026) aus absoluten Maßen in Anteile der Bounding Box umrechnen.
#   python3 tools/schnitz/profil_laeufer.py weiss MODELL.glb    -> tools/schnitz/profil_laeufer_weiss.json
#   python3 tools/schnitz/profil_laeufer.py schwarz MODELL.glb  -> tools/schnitz/profil_laeufer_schwarz.json
# MODELL.glb: das ungeriggte Modell mit den Füßen bei 0 (Bounding Box wie in rig_figur.py).
# Maße in Blender-Achsen (vorn = -y, Figur links = +x), z als Anteil der Höhe; vermessen an Höhenschnitten des Meshes.
# Der Stab (rechte Hand, -x) steht auf dem Boden: Gewichte vom Becken unten zur Hand oben; die Krümme folgt der Hand.
import json
import os
import struct
import sys

VAR, SRC = sys.argv[1], sys.argv[2]
if VAR == "weiss":
    YC = (0.03, 0.03, 0.027, 0.022, 0.01, 0.0)          # Rumpfachse y bei Hips, Spine, Chest, Neck, Head, Kopfende
    HAND_L, HAND_R = (0.05, -0.092, 0.53), (0.07, -0.104, 0.55)
    STAB = ((-0.047, -0.080, 0.02), (-0.090, -0.096, 0.80))
    KRUEMME = (-0.120, -0.093)
    TOE_Y = -0.085
else:
    YC = (0.017, 0.02, 0.025, 0.03, 0.035, 0.015)
    HAND_L, HAND_R = (0.05, -0.089, 0.50), (0.068, -0.088, 0.50)
    STAB = ((-0.043, -0.118, 0.02), (-0.092, -0.035, 0.80))
    KRUEMME = (-0.115, -0.033)
    TOE_Y = -0.10
Z = (0.34, 0.45, 0.55, 0.65, 0.72, 0.97)

d = open(SRC, "rb").read()
n = struct.unpack("<I", d[12:16])[0]
j = json.loads(d[20:20 + n])
acc = j["accessors"][j["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
mn = (acc["min"][0], -acc["max"][2])
mx = (acc["max"][0], -acc["min"][2])
cy, hy = (mn[1] + mx[1]) / 2, (mx[1] - mn[1]) / 2
hx = (mx[0] - mn[0]) / 2
f = lambda p: [round(p[0] / hx, 4), round((p[1] - cy) / hy, 4), p[2]]

names = ("Hips", "Spine", "Chest", "Neck", "Head")
center = {nm: [f((0, YC[i], Z[i])), f((0, YC[i + 1], Z[i + 1]))] for i, nm in enumerate(names)}
ys, zs = YC[2] + 0.002, 0.655


def side(hand, up):
    elbow = (0.115, ys - 0.01, hand[2] - 0.02)
    tip = (hand[0] - (0.05 if not up else 0.005), hand[1] - 0.004, hand[2] + (0.03 if up else -0.01))
    return {"Shoulder": [f((0.02, ys, zs)), f((0.10, ys, zs - 0.005))],
            "Arm": [f((0.10, ys, zs - 0.005)), f(elbow)],
            "ForeArm": [f(elbow), f(hand)],
            "Hand": [f(hand), f(tip)],
            "UpLeg": [f((0.05, YC[0], Z[0])), f((0.05, YC[0] - 0.02, 0.19))],
            "Leg": [f((0.05, YC[0] - 0.02, 0.19)), f((0.05, YC[0] - 0.01, 0.05))],
            "Foot": [f((0.05, YC[0] - 0.01, 0.05)), f((0.05, TOE_Y + 0.04, 0.015))],
            "Toe": [f((0.05, TOE_Y + 0.04, 0.015)), f((0.05, TOE_Y, 0.005))]}


prof = {
    "center_x": 0.0,
    "bones_center": center,
    "bones_side": side(HAND_L, False),
    "bones_side_R": side(HAND_R, True),
    "leg_top": 0.45, "belly": 0.38,
    "robe": {"zmin": 0.0, "zmax": 0.5, "r0": 0.04, "r1": 0.06},
    "prop_cut_max": 0.0,
    "props": [
        {"a": list(STAB[0]), "b": list(STAB[1]), "radius": 0.013, "t_min": 0.0, "bone": "Hand.R", "base_bone": "Hips"},
        {"a": [*KRUEMME, 0.76], "b": [*KRUEMME, 0.92], "radius": 0.04, "t_min": 0.0, "bone": "Hand.R"},
    ],
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), f"profil_laeufer_{VAR}.json")
json.dump(prof, open(out, "w"), indent=1)
print(out)
