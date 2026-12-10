# Tierfiguren neu erzeugen (Stand 2026-11-23)

Die Tierfiguren stammen aus dem Repo StefanMenne/smChess3d (`public/assets/sets/tiere/`). Ihre ursprünglichen
Skripte sind verloren; diese hier sind aus einer alten Claude-Code-Sitzung rekonstruiert bzw. neu geschrieben.
Die alte Anleitung: `README_2026-10-28.md` (Pfade darin sind veraltet). Prompts: `prompts.md`.

Ablauf je Figur und Farbe (Zwischenstände in `konzepte/tierschach/<figur>_<farbe>_neu/`, nicht im Repo):

1. Bild: GB10 `generate_image` (Qwen-Image-2512; FLUX.2 [klein] gibt es nicht mehr) mit dem Stil-Prompt aus
   `prompts.md`. Schwarz: das gewählte weiße Bild per `edit_image` umfärben (gleiche Pose), BASE-Prompt aus farben.sh.
   Mehrere Varianten, der User wählt.
2. Mesh: GB10 `image_to_3d`, seed 42, max_faces 10000, texture_size 2048.
3. `blender -b --factory-startup --python prep.py -- raw.glb prep.glb --yaw <grad>` (Winkel mit views.py --yaw suchen).
   prep.py verschmilzt jetzt zuerst die glTF-Nähte (sonst löscht die Inselsuche Kopf/Körper).
4. Augen (GB10, eigener Code `eyes_chain.py`): automatisch, mit `--find-opts=--eyes …` oder
   `--eyes-json` (von Hand: eyepick.py-Raster ablesen, eyes_json.py auf die glb_post-Fassung).
5. Rig (GB10): Pony/Schaf/Giraffe `rig_quadruped`, Hase/Elefant `rig_biped`, Schnecke `rig_snail.py`
   (neu geschrieben: Kriechwelle per Verschiebung, Haus starr). Parameter siehe README-Tabelle.
6. Prüfen: `frames.py` (Walk/Idle-Einzelbilder, Blender), dann im Spiel.

Gemacht: alle Figuren in Weiß und Schwarz (24.11.). Die Originale (`*_original.glb`) wurden am 25.11. gelöscht (in der git-History noch vorhanden).

Springer weiß v2 (24.11.): per `edit_image` aus der schwarzen Vorlage (froehlich_B/image_71) umgefärbt — schneeweißes
Fell, Mähne flieder mit rosa Strähnen, fliederfarbene Hufe (Seed 201). Prompt: BASE aus farben.sh + "snow white coat,
pastel lavender and soft lilac mane and tail with light pink strands, pale pink muzzle, rosy pink cheeks, pink inner
ears, pale lilac-grey hooves with white socks, warm brown eyes". yaw 32, Augen von Hand `0.330,0.716;0.850,0.713`
--r 0.042 (tex_eyes automatisch setzte sie zu weit außen/ungleich), Rig wie README. Gesättigte Farben übersteht
Pixal3D gut, nur sehr helles Creme kippt ins Pfirsich.

Turm weiß v2 (24.11.): per `edit_image` aus image_23 (gleiche Pose), Prompt: „Make the eyes much bigger: huge round
shiny cute eyes … snow white body, pastel mint turquoise shell with a white spiral line, very light pale grey almost
white stone castle tower, light turquoise tips on the eye stalks, rosy pink cheeks“ (Seed 502). yaw 38. Augen: tex_eyes
automatisch, Radius ×1.25 (`augen/turm_weiss_gross.json`), `--cover-opts=--only-dark 0.85` (sonst schmiert die
Übermalung Mint vom Haus ums Auge), danach `eye_iris.py` (braune Iris + kleinere Pupille; neu, weil das Augenweiß auf
weißem Körper sonst verschwindet und die Augen wie Knöpfe wirken). Rig: `rig_snail.py --landmarks
turm_weiss_v2_landmarks.json --walk 0.8 --height 0.78` (Kopf mittiger als bei der alten Schnecke: head_x 0.465).

Turm schwarz (24.11.): per `edit_image` aus der weißen v2-Vorlage (turm_weiss_v2/B_mint/image_502, gleiche Pose, Seed
602), 4 Varianten, gewählt B: BASE + "milk chocolate brown body, rosy pink cheeks, raspberry pink and berry red snail
shell with a light pink spiral line, dark brown stone castle tower, sunny golden yellow tips on the eye stalks".
yaw 38. tex_eyes greift wieder die Fühlerkugeln -> Augen von Hand `0.332,0.539;0.687,0.533`, r in der JSON auf 0.052
(wie Weiß), dann `eye_iris.py` (Standardwerte). Rig lokal: `rig_snail.py --landmarks turm_weiss_v2_landmarks.json
--walk 0.8 --height 0.78`.

Läufer weiß (24.11.): neu per `generate_image` (keine alte Vorlage mehr), STYLE aus prompts.md + "A cute fluffy little
sheep chess bishop wearing a tall bishop's mitre, snow white curly wool, pale pink face and pink inner ears, rosy pink
cheeks, huge round shiny cute brown eyes, all four legs clearly visible with light mint hooves. The mitre is pastel mint
turquoise with a white band and soft gold trim and a small gold cross on the front, small gold cross pendant on the
chest." (Seed 702; 4 Mitra-Farben, gewählt Mint). yaw 28. Augen: tex_eyes automatisch richtig, Radius ×1.25
(`augen/laeufer_weiss_gross.json`), `--cover-opts=--only-dark 0.85`, dann `eye_iris.py`. Rig wie README.

Läufer schwarz (24.11.): per `edit_image` aus dem weißen Läufer (image_702) umgefärbt, gewählt Schoko/Himbeere
(image_801, Mitra himbeer wie das Schneckenhaus), dann mit dem schwarzen Springer als zweitem Eingabebild auf dessen
Braun gezogen ("Recolor the curly wool of the sheep in image 1 to exactly the same warm reddish caramel brown as the coat
of the pony in image 2 …", Seed 811). **Hauptfarbe aller schwarzen Tiere = Braun des schwarzen Springers** (Render-Median
H19 S0.53 V0.44). Pixal3D machte die Wolle trotzdem ockergelb (H32 S0.80) -> `farbton.py prep_schwarz.glb
prep_schwarz_braun.glb --smin 0.58 --vmax 0.72 --to-h 19 --sfac 0.66 --vfac 1.1` (Wolle liegt bei S>=0.6/V<=0.7, Gold
und Gesicht bei S 0.2–0.5, so bleibt das Kreuz golden). yaw 28; Augen tex_eyes automatisch, r 0.0397 wie Weiß
(`augen/laeufer_schwarz_gross.json`), `--only-dark 0.85`, `eye_iris.py`. Rig wie README.

König weiß (24.11.): neu per `generate_image`, STYLE + "A cute little baby elephant chess king standing upright on its
two hind legs like a person, short chubby legs and small arms, snow white skin, big round ears with pink inner ears,
rosy pink cheeks, huge round shiny cute brown eyes, short curled trunk, wearing a shiny gold royal crown with small
jewels and a short royal cape in pastel sky blue velvet with gold trim and little gold stars, a small pink bow tie,
both feet clearly visible." (Seed 904). Qwen malt die Haut hellgrau -> per `edit_image` "Only change the elephant's grey
skin to pure snow white, like a white porcelain toy" (Seed 914). Pixal3D macht den eingerollten Rüssel lang und gerade
(wie beim alten König). yaw 20 (Bild frontaler als sonst). Augen von Hand `0.370,0.615;0.630,0.603` --r 0.045
(tex_eyes ungleich groß), `--only-dark 0.85`, `eye_iris.py`. Rig wie README; der Umhangsaum wird im Walk etwas vom
Bein mitgezogen (wie beim alten König).

König schwarz (24.11.): per `edit_image` aus dem weißen König (image_914) mit dem schwarzen Springer als zweitem Bild
("the elephant's skin exactly the same warm reddish caramel brown as the pony's coat in image 2 … the cape rich royal
purple velvet; a golden yellow bow tie", Seed 922; 4 Umhangfarben, gewählt Purpur). yaw 20. Haut nach Pixal3D zu hell
(Render V0.55) -> `farbton.py --h 5,35 --smin 0.65 --vmax 0.65 --to-h 20 --sfac 1.12 --vfac 0.8` (Render H16 S0.49
V0.46). tex_eyes findet auf der braunen Haut nur die Brauen -> Augen von Hand `0.366,0.622;0.641,0.611` --r 0.045
(eyes_json auf die *_post.glb), Cover ohne only-dark, `eye_iris.py`. Rig wie README.

Dame weiß (24.11.): neu per `generate_image`, STYLE + "A cute little baby giraffe chess queen standing on all four legs,
snow white coat with soft pastel pink patches, short cute neck, big head, small rounded ossicones with pink tips, pink
inner ears, rosy pink cheeks, huge round shiny cute brown eyes with long lashes, pastel pink mane and tail tuft, pale pink
hooves, wearing a small shiny gold queen's crown with pink jewels, all four legs clearly visible." (Seed 1001), dann die
himmelblaue Schleife aus Variante D (Seed 1004, "a little sky blue ribbon bow at the neck") per `edit_image` mit zwei
Bildern übernommen (Seed 1011). Pixal3D machte das Fell cremegelb -> `farbton.py --h 25,70 --smin 0.03 --smax 0.27
--vmin 0.8 --vmax 1.0 --to-h 40 --sfac 0.2 --vfac 1.03` (Gold der Krone liegt bei S 0.3–0.5 und bleibt). yaw 32. Augen:
tex_eyes automatisch richtig, r 0.0345 (`augen/dame_weiss_gross.json`), `--only-dark 0.85`, `eye_iris.py`. Rig:
`rig_quadruped --landmarks giraffe --walk 0.6 --stride 25 --knee 40 --height 1.1` (kurzer Hals, daher nicht 1.38).

Dame schwarz (24.11.): per `edit_image` aus der weißen Dame (image_1011) mit dem schwarzen Springer als zweitem Bild
("coat exactly the same warm reddish caramel brown as the pony's coat in image 2, with soft pink patches, soft pink mane
and tail tuft, light cream muzzle … the ribbon bow deep teal turquoise", Seed 1023). Achtung: das Pony-Bild färbt bei
manchen Seeds auch die Form ab (Pony-Mähne/-Schwanz). Pixal3D: Fell ocker, Schleife dunkelblau, Krone blass. Zwei
`farbton.py`-Durchgänge: Fell `--h 15,45 --smin 0.6 --vmax 0.75 --to-h 19 --sfac 0.8 --vfac 0.77` (Render H15 S0.44
V0.46), Schleife `--h 195,225 --smin 0.9 --vmin 0.42 --vmax 1.0 --to-h 182 --sfac 0.85 --vfac 1.1` (farbton.py kann
jetzt jeden Zielfarbton). yaw 32. Augen von Hand `0.340,0.698;0.703,0.680` --r 0.041, **`--skip-cover`**: tex_eyecover
holte Petrol aus der benachbarten Schleifen-Insel der UV-Karte; ohne Übermalen bleiben die schwarzen Wimpern. `eye_iris.py`,
Rig wie Dame weiß (Höhe 1.1).

Bauer weiß (24.11.): neu per `generate_image`, STYLE + "A cute little bunny chess pawn standing upright on its hind legs,
snow white fluffy fur, long upright ears with pink inner ears, rosy pink cheeks, pink nose, huge round shiny cute brown
eyes, holding a small orange carrot with green leaves in both front paws, round white fluffy tail, both feet clearly
visible." (Seed 1101; 4 Varianten mit/ohne Accessoire, gewählt ohne). Fell bleibt nach Pixal3D weiß, kein farbton nötig.
yaw 29 (ein Schnurrhaar fällt als Bruchstück weg). Augen: tex_eyes automatisch richtig, r 0.042
(`augen/bauer_weiss_gross.json`), `--only-dark 0.85`, `eye_iris.py`. Rig wie README (`rig_biped rabbit --mode hop`).

Bauer schwarz (24.11.): per `edit_image` aus dem weißen Hasen (image_1101), **ohne** Springer-Bild (mit Pony-Bild wurden
alle 4 Varianten zu Ponys), Braun als RGB im Text: "the fur warm reddish caramel brown (RGB 150, 95, 60), light cream
belly and cream muzzle, pink inner ears, rosy pink cheeks, cream fluffy tail" (Seed 1131). yaw 29. Fell nach Pixal3D
orange (Render H26 S0.73 V0.56) -> `farbton.py --h 12,40 --smin 0.6 --vmax 0.72 --to-h 19 --sfac 0.73 --vfac 0.79`
(Render H18 S0.54 V0.44; die Möhre ist heller als 0.72 und bleibt). Augen: tex_eyes-Positionen, r 0.042 wie Weiß,
`--skip-cover` (Übermalen zog Creme von der Schnauze unters Auge), `eye_iris.py`. Rig wie README.

Stand 24.11.: alle 12 Tierfiguren neu. Hauptfarbe Schwarz = Springer-Braun (Render-Median H15–19 S0.44–0.54 V0.44–0.46).

Türme neu (6.12.): neue Bildvorlagen (Weiß schneeweiß/Minze, Schwarz karamell/pink mit weißen Punkten), Arbeitsstand in
`konzepte/tiere_neu/` (prompts.md dort). image_to_3d seed 42, max_faces 20000, texture_size 4096, Texturen danach auf
2048² JPEG (`konzepte/tiere_neu/3d/tex2k.py`). Schwarz: `farbton.py` zweimal (`--h 340,360` und `--h 0,12`, `--smin 0.35
--vmin 0.5 --to-h 330 --sfac 1.15 --vfac 0.92`), Haus kam korallenrot statt pink. `prep.py --yaw 30 --faces 20000`.
Keine Augen-Kette: die gemalten Augen der neuen Vorlagen sind gut. Rig: `rig_snail.py --landmarks <v2 mit head_x 0.5>
--walk 0.8 --height 0.78`.

Türme HD (6.12.): feineres Gesicht und Texture-refine, Arbeitsstand `konzepte/tiere_neu/3d/turm_hd/`. image_to_3d wie oben,
aber max_faces 200000; dann `prep.py --yaw 30 --faces 20000 --dense 0,1,0,0.25,0.35,0.95 --dense-faces 15000` (Kopf
vorn bleibt bei ~15k statt ~3k Dreiecken, Rest ~20k). blender-Tool `uv_rescale --region 0,1,0.35,0.95,0.75,1 --share
0.35` (Gesicht von 6 % auf ~21 % der Textur). Danach texture-refine (Skill gb10-assets) mit Körper- und Kopfdurchgang,
Nahaufnahmen von Gesicht und Fühleraugen bei d0.7–0.85; Protokoll in `tr_*/log.txt`. Prompt immer mit „No black
outlines, no comic lines, no eyelashes, no eyebrows“ und „Even flat lighting“, sonst Comic-Umrisse. Vom Generator
eingebrannte Muster (Risse, verschmierte Punkte) hält Qwen bis d0.92 fest: Pixel mit falschem Farbton im Render vorher
aus der Umgebung füllen, dann d0.85–0.9 und `project --cons 1`. Kleine Flecken (rosa Hausmuster am Kopf, Halsnaht) ganz
ohne edit_image lokal füllen/glätten und mit `--cons 1` projizieren. Textur 4096² JPEG (tex2k.py ... 4096), Rig wie oben
mit `turm_spiel/landmarks.json`. Ergebnis `turm_{weiss,karamell}_refined[_rig].glb`, die geriggten seit 6.12. als turm_weiss/turm_schwarz im Spiel.

Springer HD (6.12.): neue Ponys (weiss/springer/image_2303, karamell_rosa/springer/image_4301) refined, Arbeitsstand
`konzepte/tiere_neu/3d/springer_hd/`. `prep.py --yaw 44 --faces 30000` (Netz bleibt 20k), Karamell vorher `farbton.py
--h 12,40 --smin 0.45 --vmax 1 --to-h 26 --sfac 0.8 --vfac 0.97` (Pixal3D lieferte H19 S0.81, Bild H26 S0.63).
`uv_rescale --faces face_faces.json --share 0.35` (Gesicht vorn 5–7 % -> ~19 % der Textur). texture-refine: 7
Körperansichten 1024² d0.8, Kopf 35/0 d1.0 `--cons 0.8`, 330/0 und 100/0 d0.8–0.85, Mähne hinten 260/5 und 170/20 d0.9,
Gesichts-Nahaufnahme zoom 1.8 d0.7, Halsnaht lokal geglättet. Bei 330° malt Qwen oft ein zweites Ohr auf die Mähne:
Mähnenpixel aus dem Render zurückkopieren. Wimpern gehören hier zum Design (nicht „no eyelashes“). Ergebnis
`springer_{weiss,karamell_rosa}_refined.glb` (4096² JPEG, ungeriggt, Blick -Y), noch nicht im Spiel.
Springer im Spiel (6.12.): `glb_post --emission 0 --tex 4096` (ohne `--tex` verkleinert es auf 1024!) →
`rig_quadruped --landmarks pony --walk 0.6 --stride 25 --knee 40 --height 0.95` → `public/assets/sets/tiere/springer_{weiss,schwarz}.glb`
(Karamell = schwarz).

Läufer HD (6.12.): Schafe (weiss/laeufer/image_2402, karamell_rosa/laeufer/image_4401), Arbeitsstand
`konzepte/tiere_neu/3d/laeufer_hd/`. `prep.py --yaw 28 --faces 30000`; Karamell `farbton.py --h 35,70 --smin 0.35 --to-h 28
--sfac 1.0 --vfac 0.95`. Gesicht `uv_rescale --share 0.2` (2,8 % → 11,7 % der Textur). texture-refine: 7 Körperansichten
1024² `--frame figure` d0.8 (Rücken mit „No face“), Kopf inkl. Mitra 30/0 d1.0, 330/0 d0.85, 100/0 und 260/5 d0.8, 175/15 d0.85,
Nahaufnahme zoom 1.8 d0.7 `--cons 0.8`. Weiß: Mintstich der Körperwolle danach in der Textur neutralisiert (S<0.16, G≥R).
Kandidaten mit Knopf auf dem Hinterteil, Löchern in der Mitra oder Magenta-Mitra verworfen. Rig wie bisher
`rig_quadruped --landmarks sheep --walk 0.5 --stride 25 --knee 40 --height 1.0`, im Spiel seit 6.12.

Bauer HD (6.12.): Hasen (weiss/bauer/image_2103, karamell_rosa/bauer/image_4106), Arbeitsstand
`konzepte/tiere_neu/3d/bauer_hd/`. `prep.py --yaw 35 --faces 30000`; Karamell `farbton.py --h 33,62 --smin 0.35 --to-h 28
--sfac 1.0 --vfac 0.95`. Kopf `region --z -0.075 --radius 0.6`, Gesicht `uv_rescale --share 0.25` (6 % → 15 %).
texture-refine: Körper 832x1216 `--frame figure` d0.8 bei 40/10, 320/10, 100/10, 260/10, 175/10, 215/10 (Rücken mit
„No face“, Schal „only where image 1 shows it“); Kopf 30/0 d1.0, 330/0 d0.85, 100/0 und 260/5 d0.8, 175/10 d0.85;
Nahaufnahme zoom 1.8 `--center 420,700` d0.7 `--cons 0.8`. Weiß: gemalte Schalenden auf dem Bauch durch Rückkopieren
des Renders entfernt; bläuliche Weißtöne danach in der Textur warm-neutral gemacht (Mint-Schal ausgenommen).
Rig wie README `rig_biped --landmarks rabbit --mode hop --walk 0.6 --height 0.62`, im Spiel seit 6.12.

Dame HD (6.12.): Giraffen (weiss/dame/image_2501, karamell_rosa/dame/image_4501), Arbeitsstand
`konzepte/tiere_neu/3d/dame_hd/`. `prep.py --yaw 30 --faces 30000`. Karamell an die anderen Karamellfiguren angeglichen:
`farbton.py --h 22,34 --smin 0.45 --vmax 0.85 --to-h 27 --vfac 1.18`, beige Flecken rosa `--h 30,40 --smin 0.18 --smax 0.42
--vmin 0.75 --vmax 1 --to-h 352 --sfac 0.95`. Kopf `region --z 0.03 --radius 0.4` (hat schon ~2150² Texel, kein uv_rescale).
texture-refine: Körper 1024² `--frame figure` d0.8 bei 40/10, 320/10, 100/10, 260/10, 175/10, 215/10, 20/55; Kopf 30/0
(d1.0 verschob Augen und Krone bei Weiß, daher d0.85), 330/0 d0.85, 100/0 und 260/5 d0.8, 175/15 d0.85; Nahaufnahme
zoom 1.8 d0.7 `--cons 0.8`. Karamell nach dem Körper: beige Fleckränder in der Textur durch Karamell ersetzt, am Kopf
beige → Fleckrosa, gesprenkelte Kopfflecken per Median geglättet. Rig wie README
`rig_quadruped --landmarks giraffe --walk 0.6 --stride 25 --knee 40 --height 1.38`, im Spiel seit 6.12.

König HD (6.12.): Elefanten (weiss/koenig/image_2603, karamell_rosa/koenig/image_4601), Arbeitsstand
`konzepte/tiere_neu/3d/koenig_hd/`. `prep.py --yaw 28 --faces 30000`. Farben: Weiß Krone `farbton.py --h 30,58 --smin 0.2
--smax 0.6 --vmin 0.6 --to-h 44 --sfac 1.6 --vfac 0.95`; Karamell Umhang `--h 340,360` und `--h 0,8` je `--smin 0.7 --to-h 332
--sfac 0.9`, Krone `--h 36,58 --smin 0.2 --smax 0.6 --vmin 0.7 --to-h 44 --sfac 1.6 --vfac 0.95`, Haut an die anderen
Karamellfiguren angeglichen `--h 14,27 --smin 0.5 --vmax 0.8 --to-h 27 --sfac 0.9 --vfac 1.17`. Kopf `region --z -0.06
--radius 0.6` (~2100² Texel, kein uv_rescale). texture-refine: Körper 832x1216 `--frame figure` d0.8 bei 40/10, 320/10,
100/10, 260/10, 175/10, 215/10, 20/55 (1024²); Kopf 1024² 30/0 (Weiß d0.85, Karamell d0.95), 330/0 d0.85, 100/0 und 260/5
d0.8, 175/15 d0.85 Rückenprompt, Projektion `--cons 0.8`; Nahaufnahme zoom 1.8 (Weiß d0.7, Karamell d0.75, glättet die
Flecken auf der Karamellhaut). Rig wie README `rig_biped --landmarks elephant --mode walk --walk 0.6 --height 1.03`,
im Spiel seit 6.12.
