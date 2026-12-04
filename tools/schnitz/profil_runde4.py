# Rig-Profile der Schnitzfiguren (4.12.2026: Dame, Läufer, Bauer aus Runde 4, König und Springer) aus absoluten Maßen
# in Anteile der Bounding Box umrechnen (Format von tools/rig_figur.py).
#   python3 tools/schnitz/profil_runde4.py FIGUR MODELL.glb   -> tools/schnitz/profil_FIGUR.json
# FIGUR: dame_, laeufer_, bauer_, koenig_, springer_ je weiss/schwarz.
# MODELL.glb: das ungeriggte Modell, ausgerichtet (vorn = -y in Blender), Füße bei z = 0, Bounding Box in x/y mittig.
# Drehung um die Hochachse beim Ausrichten (+ = zur linken Seite der Figur): Dame weiß und Läufer schwarz +30°,
# Bauer schwarz +37°, Läufer weiß und Dame schwarz +40°, Bauer weiß +44° (Stefans Korrekturen der Blickrichtung), König/Springer und Türme 0°.
# Maße in Blender-Achsen und Metern des Modells (vorn = -y, Figur links = +x, oben = +z), vermessen an Höhenschnitten
# (Cluster je z-Band) und Punktwolken von vorn/von der Seite. Stab und Speer stehen auf dem Boden (base_bone Hips,
# Gewicht nach oben zur rechten Hand), der Schild des Bauern folgt dem linken Unterarm (Halbraum vor der Figur).
import json
import os
import struct
import sys

FIG, SRC = sys.argv[1], sys.argv[2]

# je Figur: cx = Körpermitte x; z/yc = Höhen und y der Rumpfachse (Hips-Anfang, Spine, Chest, Neck, Head, Kopfende);
# sh = Schulterhöhe; hand_l/hand_r = Handgelenke (x nach außen positiv); leg = Hüftgelenk-Abstand x, y der Beine,
# Knie-/Knöchelhöhe; toe_y = Zehenspitze; dazu leg_top/belly (Anteile der Höhe), robe, props
F = {
    "laeufer_weiss": dict(cx=0.003, z=(0.30, 0.40, 0.485, 0.57, 0.635, 0.86), yc=(0.014, 0.009, 0.014, 0.009, -0.001, -0.016),
                          sh=0.58, hand_l=(0.067, -0.08, 0.47), hand_r=(0.052, -0.101, 0.48), up_r=True,
                          leg=(0.045, 0.009, 0.17, 0.045), toe_y=-0.08, stride="--stride 0.9 --frames 24"),
    "laeufer_schwarz": dict(cx=0.0, z=(0.30, 0.40, 0.49, 0.58, 0.645, 0.87), yc=(0.005, 0.005, 0.02, 0.02, 0.01, 0.005),
                            sh=0.59, hand_l=(0.04, -0.09, 0.47), hand_r=(0.07, -0.08, 0.48), up_r=True,
                            leg=(0.045, 0.0, 0.17, 0.045), toe_y=-0.09, stride="--stride 0.9 --frames 24"),
    "dame_weiss": dict(cx=0.0, z=(0.30, 0.40, 0.49, 0.58, 0.64, 0.86), yc=(-0.008, -0.016, -0.005, 0.01, -0.02, -0.03),
                       sh=0.60, hand_l=(0.03, -0.12, 0.44), hand_r=(0.03, -0.12, 0.44), up_r=False,
                       leg=(0.05, -0.01, 0.17, 0.045), toe_y=-0.13, stride="--stride 0.6 --frames 24"),
    "dame_schwarz": dict(cx=0.0, z=(0.30, 0.40, 0.49, 0.58, 0.64, 0.86), yc=(-0.008, -0.02, -0.01, 0.0, -0.02, -0.04),
                         sh=0.60, hand_l=(0.05, -0.113, 0.45), hand_r=(0.009, -0.123, 0.45), up_r=False,
                         leg=(0.05, -0.01, 0.17, 0.045), toe_y=-0.13, stride="--stride 0.6 --frames 24"),
    "bauer_weiss": dict(cx=-0.035, z=(0.36, 0.45, 0.53, 0.62, 0.665, 0.88), yc=(0.045, 0.04, 0.035, 0.025, 0.0, -0.01),
                        sh=0.62, hand_l=(0.171, -0.018, 0.42), hand_r=(0.118, -0.079, 0.46), up_r=False,
                        leg=(0.055, 0.045, 0.19, 0.05), toe_y=-0.04, stride=""),
    "bauer_schwarz": dict(cx=-0.0285, z=(0.36, 0.45, 0.53, 0.62, 0.665, 0.88), yc=(0.045, 0.04, 0.035, 0.03, 0.0, -0.01),
                          sh=0.62, hand_l=(0.1605, -0.034, 0.42), hand_r=(0.1275, -0.065, 0.46), up_r=False,
                          leg=(0.06, 0.043, 0.19, 0.05), toe_y=-0.03, stride=""),
    "koenig_weiss": dict(cx=0.0, z=(0.33, 0.43, 0.52, 0.64, 0.69, 0.88), yc=(-0.02, -0.02, -0.01, -0.01, -0.02, -0.05),
                         sh=0.64, hand_l=(0.135, -0.02, 0.35), hand_r=(0.12, -0.09, 0.45), up_r=True,
                         leg=(0.055, -0.02, 0.17, 0.05), toe_y=-0.115, stride=""),
    "koenig_schwarz": dict(cx=0.0, z=(0.33, 0.43, 0.52, 0.64, 0.69, 0.88), yc=(-0.02, -0.02, -0.01, -0.01, -0.02, -0.05),
                           sh=0.64, hand_l=(0.135, -0.02, 0.35), hand_r=(0.12, -0.09, 0.45), up_r=True,
                           leg=(0.057, -0.015, 0.17, 0.05), toe_y=-0.105, stride=""),
    "springer_weiss": dict(cx=-0.015, z=(0.37, 0.45, 0.54, 0.63, 0.68, 0.86), yc=(0.04, 0.04, 0.045, 0.05, 0.045, -0.03),
                           sh=0.63, hand_l=(0.13, -0.01, 0.42), hand_r=(0.145, -0.08, 0.50), up_r=False,
                           leg=(0.064, 0.06, 0.19, 0.05), toe_y=-0.06, stride=""),
    "springer_schwarz": dict(cx=-0.019, z=(0.37, 0.45, 0.54, 0.63, 0.68, 0.86), yc=(0.04, 0.04, 0.045, 0.05, 0.045, -0.03),
                             sh=0.63, hand_l=(0.13, -0.01, 0.42), hand_r=(0.141, -0.07, 0.50), up_r=False,
                             leg=(0.062, 0.065, 0.19, 0.05), toe_y=-0.05, stride=""),
}
D = F[FIG]

d = open(SRC, "rb").read()
n = struct.unpack("<I", d[12:16])[0]
j = json.loads(d[20:20 + n])
acc = j["accessors"][j["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
mn = (acc["min"][0], -acc["max"][2], acc["min"][1])
mx = (acc["max"][0], -acc["min"][2], acc["max"][1])
H = mx[2] - mn[2]
cy, hy = (mn[1] + mx[1]) / 2, (mx[1] - mn[1]) / 2
hx = (mx[0] - mn[0]) / 2
CX = D["cx"]
# Knochen relativ zur Körpermitte CX (rig_figur: P = CX + f*half), x je Seite nach außen positiv
f = lambda p: [round(p[0] / hx, 4), round((p[1] - cy) / hy, 4), round(p[2] / H, 4)]
# Requisiten: absolute x/y in Modelleinheiten, z als Anteil der Höhe
g = lambda p: [round(p[0], 4), round(p[1], 4), round(p[2] / H, 4)]

Z, YC = D["z"], D["yc"]
names = ("Hips", "Spine", "Chest", "Neck", "Head")
center = {nm: [f((0, YC[i], Z[i])), f((0, YC[i + 1], Z[i + 1]))] for i, nm in enumerate(names)}
ys, zs = YC[2] + 0.002, D["sh"]
lx, ly, knee, ankle = D["leg"]


def side(hand, up):
    elbow = (0.105, ys - 0.01, hand[2] + 0.06)
    tip = (hand[0] - (0.04 if not up else 0.005), hand[1] - 0.01, hand[2] + (0.03 if up else -0.01))
    return {"Shoulder": [f((0.02, ys, zs)), f((0.09, ys, zs - 0.005))],
            "Arm": [f((0.09, ys, zs - 0.005)), f(elbow)],
            "ForeArm": [f(elbow), f(hand)],
            "Hand": [f(hand), f(tip)],
            "UpLeg": [f((lx, ly, Z[0])), f((lx, ly - 0.02, knee))],
            "Leg": [f((lx, ly - 0.02, knee)), f((lx, ly - 0.01, ankle))],
            "Foot": [f((lx, ly - 0.01, ankle)), f((lx, D["toe_y"] + 0.04, 0.015))],
            "Toe": [f((lx, D["toe_y"] + 0.04, 0.015)), f((lx, D["toe_y"], 0.005))]}


prof = {"center_x": CX, "bones_center": center, "bones_side": side(D["hand_l"], False),
        "bones_side_R": side(D["hand_r"], D["up_r"])}
if FIG.startswith("laeufer"):
    stab, kr = {"laeufer_weiss": (((-0.052, -0.089, 0.02), (-0.058, -0.109, 0.70)), (-0.072, -0.116, 0.035)),
                "laeufer_schwarz": (((-0.048, -0.088, 0.02), (-0.086, -0.066, 0.70)), (-0.10, -0.063, 0.035))}[FIG]
    prof.update({"leg_top": 0.45, "belly": 0.38, "robe": {"zmin": 0.0, "zmax": 0.5, "r0": 0.04, "r1": 0.06},
                 "prop_cut_max": 0.0,
                 "props": [{"a": g(stab[0]), "b": g(stab[1]), "radius": 0.014, "t_min": 0.0, "bone": "Hand.R",
                            "base_bone": "Hips"},
                           {"a": g((kr[0], kr[1], 0.67)), "b": g((kr[0], kr[1], 0.82)), "radius": kr[2], "t_min": 0.0,
                            "bone": "Hand.R"}]})
elif FIG.startswith("dame"):
    prof.update({"leg_top": 0.45, "belly": 0.38, "robe": {"zmin": 0.0, "zmax": 0.5, "r0": 0.04, "r1": 0.06}})
elif FIG.startswith("koenig"):   # Schwert frei in der rechten Hand (Spitze oben), Umhang hinter den Beinen am Becken
    schwert = {"koenig_weiss": ((-0.116, -0.10, 0.37), (-0.115, -0.148, 0.87)),
               "koenig_schwarz": ((-0.120, -0.10, 0.37), (-0.118, -0.137, 0.87))}[FIG]
    prof.update({"leg_top": 0.36, "belly": 0.30, "to_hips": [{"zmax": round(0.30 / H, 4), "zmin": round(0.06 / H, 4),
                                                              "ymin": 0.035}],
                 "props": [{"a": g(schwert[0]), "b": g(schwert[1]), "radius": 0.022, "t_min": 0.0, "bone": "Hand.R"}]})
elif FIG.startswith("springer"):   # Speer rechts auf dem Boden, Schild links seitlich (Halbraum +x)
    speer = {"springer_weiss": ((-0.134, -0.050, 0.0), (-0.170, -0.137, 0.83)),
             "springer_schwarz": ((-0.136, -0.058, 0.0), (-0.176, -0.139, 0.83))}[FIG]
    prof.update({"leg_top": 0.40, "belly": 0.34,
                 "props": [{"a": g(speer[0]), "b": g(speer[1]), "radius": 0.014, "t_min": 0.0, "bone": "Hand.R",
                            "base_bone": "Hips"},
                           {"normal": [1.0, 0.0], "d": 0.105, "z": [round(0.23 / H, 4), round(0.56 / H, 4)],
                            "bone": "ForeArm.L"}]})
else:   # Bauer: Speer rechts auf dem Boden, Schild links (Halbraum vor der Figur, ab x 0,02, Höhenband des Schilds)
    speer, schild = {"bauer_weiss": (((-0.188, -0.044, 0.0), (-0.124, -0.117, 0.89)), ((0.407, -0.914), 0.075)),
                     "bauer_schwarz": (((-0.183, -0.038, 0.0), (-0.139, -0.095, 0.85)), ((0.375, -0.927), 0.074))}[FIG]
    prof.update({"leg_top": 0.37, "belly": 0.31,
                 "props": [{"a": g(speer[0]), "b": g(speer[1]), "radius": 0.016, "t_min": 0.0, "bone": "Hand.R",
                            "base_bone": "Hips"},
                           {"normal": list(schild[0]), "d": schild[1], "z": [round(0.17 / H, 4), round(0.56 / H, 4)],
                            "x_min": 0.02, "bone": "ForeArm.L"}]})
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), f"profil_{FIG}.json")
json.dump(prof, open(out, "w"), indent=1)
print(out, "H", round(H, 3), "anim:", D["stride"] or "Standard")
