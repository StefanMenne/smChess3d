import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Chess } from 'chess.js';
import { loadModel, ModelFigure } from './models.js';

// ---------------------------------------------------------------------------
// Konstanten
// ---------------------------------------------------------------------------

const FILES = 'abcdefgh';
const PIECE_FILE = { p: 'bauer', n: 'springer', b: 'laeufer', r: 'turm', q: 'dame', k: 'koenig' };
const COLOR_FILE = { w: 'weiss', b: 'schwarz' };
// Die Modelle schauen in +Z. Weiß steht bei +Z und soll nach -Z (zu Schwarz) schauen.
const BASE_YAW = { w: Math.PI, b: 0 };
const MIN_THINK_MS = 450;
// Umrissdicke in Welteinheiten (1 = eine Feldbreite). Durch die Perspektive
// wird die Linie bei weiter entfernten Figuren automatisch dünner.
const OUTLINE_WIDTH = 0.022;
const SETTINGS_KEY = 'schach3d.settings';
const SET_KEY = 'schach3d.auswahl';
const LIGHT_KEY = 'schach3d.licht2';   // neuer Schlüssel: alte gespeicherte Werte überdecken die neuen Standards nicht
// Laufende Partie über den Neuladen beim Wechsel von Brett oder Figuren retten
const GAME_KEY = 'schach3d.partie';

// Brett und Figurensatz sind getrennt wählbar (beide nutzen 1 Feldbreite = 1 Einheit, Weiß vorn bei +Z).
// Auswahl im Panel, im Browser gespeichert; ?brett=… / ?figurensatz=… überschreiben sie (für Tests)
const BOARD_SETS = { schnitz: 'Schnitzbrett', tiere: 'Spielzeugbrett' };
const PIECE_SETS = { schnitz: 'Schnitzfiguren', staunton: 'Staunton', tiere: 'Tierfiguren', ritter: 'Ritter' };
const choice = { brett: 'schnitz', figuren: 'schnitz' };   // Standard beim ersten Start: Schnitzbrett und -figuren
try { Object.assign(choice, JSON.parse(localStorage.getItem(SET_KEY))); } catch { /* egal */ }
{
  const q = new URLSearchParams(location.search);
  if (q.get('brett')) choice.brett = q.get('brett');
  if (q.get('figurensatz')) choice.figuren = q.get('figurensatz');
}
if (!BOARD_SETS[choice.brett]) choice.brett = 'schnitz';
if (!PIECE_SETS[choice.figuren]) choice.figuren = 'schnitz';

// Helligkeit des Brettbilds: Faktor auf die Bildfarben (das Brett ist beleuchtet wie die Figuren)
const BOARD_LIGHT = 1.0;
// Brett-Textur (2048 px): Kantenlänge der Fläche in Feldbreiten und Mitte des 8x8-Feldes relativ zur Bildmitte, je
// Achse (x nach rechts, y nach unten im Bild = zur weißen Seite). Gemessen an den Feldgrenzen im Bild: 200,9 bzw.
// 200,1 px je Feld, Mitte bei (1016,8 | 1017,3) px; Abweichung der einzelnen Linien vom Raster höchstens ±4 px
const BOARD_PLANE = { x: 2048 / 200.9, y: 2048 / 200.1 };
const FIELD_OFFSET = { x: -0.0358, y: -0.0335 };
const BOARD_THICKNESS = 0.35;
// Höhe je Figurenart in Feldbreiten (wie bei echten Schachfiguren nach Rang gestaffelt)
// (Springer: aufrechter Pferdekrieger zwischen Bauer und Läufer; Turm: Rundturm auf Wagen, Deichsel bis zum Feldrand)
const PIECE_HEIGHT = { bauer: 1.35, laeufer: 1.7, dame: 1.8, koenig: 1.9, springer: 1.6, turm: 1.2 };
// Figurensätze: geriggte GLB-Modelle unter assets/sets/<satz>/<art>_<weiss|schwarz>.glb, Clips Idle und
// WalkInPlace bzw. Walk (auf der Stelle). Was sich je Satz unterscheidet, steht hier:
//   height:    Figurenhöhe je Art in Feldbreiten; sonst scale: Originalgröße × scale
//   top:       Höhe der größten Figur (Startansicht hält sie im Bild); sonst aus height bzw. 1,1
//   matt:      Metallanteile der Textur abschalten (image_to_3d legt oft welche hinein, Holz wirkt sonst bronzen)
//   walkSpeed: feste Laufgeschwindigkeit in Feldbreiten/s; sonst aus der Schrittlänge des Modells (stride)
//   materials: Material je Farbe wählbar (PIECE_MATERIALS, Einstellungen im Panel)
//   rigid:     starre Figuren ohne Animationen: gleiten mit Wippen (models.js rigidMotion)
//   jump:      je Art Sprung im Bogen dieser Höhe (Feldbreiten) statt Gehen, für starre Figuren
//   hop:       je Art Hüpfen statt Gehen (perSquare: Sprünge je Feld, time: s je Sprung, air: Abstoßen bis Landung
//              als Anteile des Clips; vorwärts nur in der Flugphase)
//   fixedView: während eines Zugs fährt die Kamera in die Startansicht und ist bis zum Ende des Zugs gesperrt
//              (nötig für die Kampfszenen); dazwischen frei drehbar
//   battles:   Kampfvideos beim Schlagen, je Paar ein Video (siehe Abschnitt Kampfszenen)
//   sequences: Kampf aus Segmenten je Figur (Farbe+Art -> Ordner), hat Vorrang, wenn beide Kämpfer welche haben
//   attacks, deaths: getrennte Angriffs- und Sterbevideos je Figur (Farbe+Art), werden zusammengesetzt; ein Paar in
//              battles hat Vorrang
//   offset:    je Modell (Datei ohne .glb) Versatz auf dem Feld als Anteil der Figurenhöhe: back = nach hinten (gegen
//              die Blickrichtung), down = ins Brett (Sohlen auf das Brett, wenn eine Stange tiefer reicht),
//              side = Fußpunkt zur linken Hand der Figur (Modell +X; negativ schiebt die Figur nach links),
//              yaw = Drehung in Grad um die Senkrechte durch den Fußpunkt (positiv = nach links)
//   sounds:    Geräusche beim Laufen (Ordner dir): step je Art (oder default) eine Liste von Schrittgeräuschen, eines
//              je Aufsetzen eines Fußes (models.js footfalls), zufällig gewählt; roll je Art eine Schleife, solange die
//              Figur fährt (Turm auf Rädern); rate je Art Tonhöhe/Tempo (König tiefer); gain Lautstärke
//   playerBlue: der Spieler hat immer die Modelle der weißen Seite (Ritter: Blau) vor sich; spielt er Schwarz, bekommen
//              die schwarzen Figuren die blauen Modelle und Weiß die roten (Brett um 180° gedreht, regelkonform: die
//              blaue Dame steht dann auf einem dunklen Feld). Kampfkamera und Videos sind so für beide Farben gleich
//   heights:   Höhe je Modell (Datei ohne .glb -> Feldbreiten), wenn sich die Farben unterscheiden (Ritter-König)
//   fallback:  Satz im Aufbau: Modelle, die in heights fehlen, kommen als Platzhalter aus diesem Satz (mit dessen
//              Einstellungen)
// Ordner eines Kampfvideos im Ritter-Satz: kampf/<angriff|tod>/<art>_<weiss|schwarz>
const battleDir = (kind, code) => `assets/sets/ritter/kampf/${kind}/${
  { p: 'bauer', n: 'springer', b: 'laeufer', r: 'turm', q: 'dame', k: 'koenig' }[code[1]]}_${code[0] === 'w' ? 'weiss' : 'schwarz'}`;
const soundList = (name, n) => Array.from({ length: n }, (_, i) => `${name}_${i + 1}.mp3`);   // Varianten eines Geräuschs
const PIECE_SET_LOOK = {
  // Schnitzfiguren: Weiß Esche, Schwarz Nussbaum; Bewegungen aus tools/anim_figur.py, Turm aus tools/rig_turm.py
  // Geräusche: ein Holzklacken je Schritt für alle gehenden Figuren (König tiefer, Bauer heller), der Turm rollt auf
  // Holzrädern (generate_sound, zerlegt bzw. geschleift mit sounds.py aus dem gb10-assets-Skill sounds)
  schnitz: { height: PIECE_HEIGHT, matt: true,
    sounds: { dir: 'assets/sets/schnitz/ton', gain: 0.4,
      step: { default: Array.from({ length: 13 }, (_, i) => `klack_${i + 1}.mp3`) },
      roll: { r: 'rollen.mp3' }, rate: { p: 1.1, k: 0.88 } },
    // Bauern: der Schild ragt zur linken Hand heraus und verschiebt die Umrissmitte, die Füße stünden 0,07–0,09
    // Feldbreiten neben der Feldmitte (gemessen mit pieceBounds, Mitte der Sohlen); die weiße Dame 10° nach links
    offset: { bauer_weiss: { side: -0.064 }, bauer_schwarz: { side: -0.056 }, dame_weiss: { yaw: 10 } } },
  // Tierfiguren: Originalgröße × 1,05, Materialien unverändert, der Hasen-Bauer hüpft
  // Gedrechselte Staunton-Figuren (tools/staunton): Weiß Buchsbaum, Schwarz Ebenholz; Höhen aus den Modellen
  staunton: { scale: 1, top: 1.85, walkSpeed: 1.6, rigid: true, jump: { springer: 0.9 }, materials: true },
  // Geräusche: Hase (Bauer) bei jeder Landung, Hufe für Pony (Springer), Schaf (Läufer, heller) und Giraffe (Dame,
  // tiefer), dumpfe Tritte für den Elefanten (König), die Schnecke (Turm) gleitet (Schleife)
  tiere: { scale: 1.05, walkSpeed: 2.2, hop: { bauer: { perSquare: 2, time: 0.42, air: [0.3, 0.82] } },
    sounds: { dir: 'assets/sets/tiere/ton', gain: 0.4,
      step: { p: soundList('hase', 12), k: soundList('elefant', 16), default: soundList('huf', 14) },
      roll: { r: 'schnecke.mp3' }, rate: { b: 1.15, q: 0.85 } } },
  // Ritter (tools/ritter): bisher Bauern (Speer und Schild; Höhe bis zur Speerspitze), Läufer (Kampfbischöfe mit
  // Hammer und Buch), Damen (Zepter, Reichsapfel) und Könige (Fahne, Schwert; Höhe bis zur Fahnenspitze, beim
  // schwarzen König weht die Fahne hoch über der Krone, die Krone sitzt bei beiden auf gleicher Höhe) und Türme
  // (Belagerungstürme auf Rädern, Bewegungen aus tools/rig_turm.py; Höhe bis zu den Wimpeln) und Springer
  // (Ritter mit Pferdekopf-Helmzier, Lanze, Schild; gehen wie die anderen um die Ecke);
  // Weiß blau, Schwarz geschwärzter Stahl und Rot
  // Höhen am 27.11. zweimal auf 90 % verkleinert (Platz auf dem Feld für die Kampfszenen)
  ritter: { heights: { bauer_weiss: 1.175, bauer_schwarz: 1.175, laeufer_weiss: 1.377, laeufer_schwarz: 1.377,
    dame_weiss: 1.458, dame_schwarz: 1.458, koenig_weiss: 1.66, koenig_schwarz: 2.025, turm_weiss: 1.134,
    turm_schwarz: 1.134, springer_weiss: 1.296, springer_schwarz: 1.296 },
    // Weißer König: Umhang und Fahne verschieben die Umrissmitte, die Füße stünden 0,08 Feldbreiten vor der Feldmitte;
    // schwarzer König: nur die Schwertspitze berührte das Brett, die Sohlen schwebten (gemessen mit pieceBounds)
    offset: { koenig_weiss: { back: 0.043, down: 0.003 }, koenig_schwarz: { down: 0.008 } },
    top: 2.12, fixedView: true, playerBlue: true,
    // Geräusche beim Laufen (tools/ritter/ton_schritte.py aus generate_sound): Rüstungsschritte, König tiefer, Bauer
    // und Dame heller; der Turm rollt
    sounds: { dir: 'assets/sets/ritter/ton', gain: 0.35,
      step: { default: Array.from({ length: 11 }, (_, i) => `schritt_${i + 1}.m4a`) },
      roll: { r: 'rollen.m4a' }, rate: { p: 1.08, q: 1.05, k: 0.9 } },
    // Kampfszenen wie in Battle Chess: Angriffs- und Sterbevideos (Farbe+Art -> Ordner mit Einzelbildern)
    // Schlagen mit Kampfvideo nur, wenn es Angriff des Schlagenden und Tod des Geschlagenen gibt
    attacks: Object.fromEntries(['p', 'n', 'b', 'r', 'q', 'k'].flatMap((t) => ['w' + t, 'b' + t])
      .map((c) => [c, battleDir('angriff', c)])),
    deaths: Object.fromEntries(['p', 'n', 'b', 'r', 'q'].flatMap((t) => ['w' + t, 'b' + t])
      .map((c) => [c, battleDir('tod', c)])),
    // Kombi-Videos (Angreifer und Opfer in einem Video, echter Kontakt; das Opfer liegt am Ende tot in seiner Ecke und
    // verschwindet mit dem Ausblenden, meta.fadeOut)
    battles: { 'wq-br': 'assets/sets/ritter/kampf/kombi/dame_weiss-turm_schwarz' },
    // Kampf in Sequenzen (Vorrang vor battles, attacks/deaths), wenn beide Kämpfer welche haben: je Figur (Aussehen +
    // Art) ein Ordner mit den Segmenten bereit, angreifen, verteidigen, zurueck, tod (siehe sequenceBattle)
    sequences: { wp: 'assets/sets/ritter/kampf/sequenz/bauer_weiss',
      bp: 'assets/sets/ritter/kampf/sequenz/bauer_schwarz',
      wn: 'assets/sets/ritter/kampf/sequenz/springer_weiss',
      bn: 'assets/sets/ritter/kampf/sequenz/springer_schwarz',
      wb: 'assets/sets/ritter/kampf/sequenz/laeufer_weiss',
      bb: 'assets/sets/ritter/kampf/sequenz/laeufer_schwarz',
      wq: 'assets/sets/ritter/kampf/sequenz/dame_weiss',
      bq: 'assets/sets/ritter/kampf/sequenz/dame_schwarz',
      wr: 'assets/sets/ritter/kampf/sequenz/turm_weiss',
      br: 'assets/sets/ritter/kampf/sequenz/turm_schwarz',
      // König: nur Angriff (bereit, angreifen, zurueck), er wird nie geschlagen
      wk: 'assets/sets/ritter/kampf/sequenz/koenig_weiss',
      bk: 'assets/sets/ritter/kampf/sequenz/koenig_schwarz' },
    // Kampf je Paar (Vorrang vor allem anderen, siehe pairBattle): Ordner <dir>/<Angreifer>-<Opfer> (Aussehen + Art,
    // z. B. wp-bn) mit dem Kampfvideo und leiche/ (Standbild des Verlierers); bereit und heim (Sieger geht vom
    // Ruhepunkt in die Mitte) kommen aus den sequences-Ordnern. have: die eingebauten Paare
    pairs: { dir: 'assets/sets/ritter/kampf/paare', have: new Set(['bb-wb', 'bb-wn', 'bb-wp', 'bb-wq', 'bb-wr', 'bk-wb', 'bk-wn', 'bk-wp', 'bk-wq', 'bk-wr', 'bn-wb', 'bn-wn', 'bn-wp', 'bn-wq', 'bn-wr', 'bp-wb', 'bp-wn', 'bp-wp', 'bp-wq', 'bp-wr', 'bq-wb', 'bq-wn', 'bq-wp', 'bq-wq', 'bq-wr', 'br-wb', 'br-wn', 'br-wp', 'br-wq', 'br-wr', 'wb-bb', 'wb-bn', 'wb-bp', 'wb-bq', 'wb-br', 'wk-bb', 'wk-bn', 'wk-bp', 'wk-bq', 'wk-br', 'wn-bb', 'wn-bn', 'wn-bp', 'wn-bq', 'wn-br', 'wp-bb', 'wp-bn', 'wp-bp', 'wp-bq', 'wp-br', 'wq-bb', 'wq-bn', 'wq-bp', 'wq-bq', 'wq-br', 'wr-bb', 'wr-bn', 'wr-bp', 'wr-bq', 'wr-br']) } },
};

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const container = $('scene');
const statusEl = $('status');
const movesEl = $('moves');
const colorSel = $('color');
const levelSel = $('level');
const undoBtn = $('undo');
const toonBox = $('toon');
const renderInfoBox = $('renderInfo');
const soundBox = $('sound');
const statsEl = $('stats');

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

const settings = { toon: false, renderInfo: false, ao: false, sound: true, material: { w: 'holz', b: 'palisander' } };   // Staunton: Schwarz standardmäßig Palisander
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY))); } catch { /* egal */ }

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* egal */ }
}

// ---------------------------------------------------------------------------
// Szene und Licht
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, stencil: true });   // Stencil: Kampfvideo hinter den vorderen Reihen
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // PCFSoftShadowMap gibt es in three.js 0.186 nicht mehr
// Neutral (Khronos PBR Neutral): fängt Spitzlichter ab (helles Holz brennt nicht weiß aus), erhält aber
// Farbton und Sättigung (AgX machte alles grau-blass). Das Brettbild ist ein fertiges Bild und wird davon
// ausgenommen (toneMapped = false)
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a2a20);
// Umgebung: ein selbst gerendertes Arbeitszimmer (tools/umgebung/raum.py, Cycles, HDR) beleuchtet alles von allen
// Seiten und gibt Metall, Lack und Glas etwas zu spiegeln; dazu eine Sonne für die Schatten. Bis das HDR geladen
// ist (und mit ?umgebung=studio) gilt der synthetische RoomEnvironment-Raum.
const ENV_HDR = 'assets/umgebung/raum.hdr';
const ENV_HDR_INTENSITY = 3.5;        // Helligkeit des HDR relativ zum Regler „Umgebung“ (an Holz, Silber und Gold, Weiß und Schwarz abgestimmt)
const ENV_ROTATION = -Math.PI / 2;    // Bildmitte des Rundum-Bilds (Blender -Y, weiße Seite) nach +Z
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 1.0;
pmrem.dispose();
const sun = new THREE.DirectionalLight(0xffffff, 1.0);
sun.position.set(-4, 10, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
sun.shadow.bias = -0.0005;
scene.add(sun);
// Frontlicht aus Richtung der Kamera (wird bei jeder Kamerabewegung nachgeführt): hellt die Vorderseiten auf
const front = new THREE.DirectionalLight(0xfff4e8, 1.9);
const FRONT_OFFSET = new THREE.Vector3(1.5, 2, 0);   // im Kamerasystem: etwas rechts und oberhalb der Kamera
scene.add(front);
scene.add(front.target);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
// Umgebungsverdeckung (GTAO): Kehlen, Ringe, Falten und der Fuß am Brett werden dunkler, wie bei echtem Licht.
// Die Tonwertabbildung macht danach der OutputPass.
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 512, 512);
// Standardmäßig aus: an Silhouetten (Figur vor Figur) erzeugt die Bildschirm-Verdeckung dunkle Säume, und mit der
// HDR-Umgebung bringt sie wenig. Wenn eingeschaltet: volle Auflösung, kleiner Radius, schwach gemischt (mildert die
// Säume; verglichen in konzepte/ao/)
const ao = { res: 1, radius: 0.18, thickness: 0.5, blend: 0.8 };   // res: Anteil der Bildauflösung
gtao.updateGtaoMaterial({ radius: ao.radius, distanceExponent: 1.5, thickness: ao.thickness, scale: 1.0, samples: 8 });
gtao.blendIntensity = ao.blend;
composer.addPass(gtao);
composer.addPass(new OutputPass());
const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
// Drehen nur mit der rechten Maustaste (Mausrad: Abstand): mit der linken verstellte ein leicht verrutschter Klick
// auf ein Feld die Kamera, und der Zug wartete dann auf die Rückfahrt in die Startansicht
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.enableDamping = true;
controls.minDistance = 3;
controls.maxDistance = 22;
controls.maxPolarAngle = 1.3;
controls.target.set(0, 0, 0);

function squareToPos(sq) {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]) - 1;
  return new THREE.Vector3(f - 3.5, 0, 3.5 - r);
}

function posToSquare(x, z) {
  const f = Math.floor(x + 4);
  const r = Math.floor(4 - z);
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return FILES[f] + (r + 1);
}

// ---------------------------------------------------------------------------
// Bretter
// ---------------------------------------------------------------------------

const labels = [];   // Koordinaten am Rand (Spielzeugbrett), werden zum Betrachter gedreht
// Das Brettbild ist die Farbe eines beleuchteten Materials: es bekommt dasselbe Licht, dieselben Schatten und dieselbe
// Umgebungsverdeckung wie die Figuren (vorher unbeleuchtet, das passte nie zusammen)
// Wenig Glanz (specularIntensity): von oben gesehen spiegelt das Brett sonst die helle Decke mit der Pendelleuchte des
// Umgebungsraums als milchigen Schleier
const BOARD_SPECULAR = 0.25;
const boardMaterial = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setScalar(BOARD_LIGHT), roughness: 0.5,
  specularIntensity: BOARD_SPECULAR });

// Schnitzbrett: fertiges Bild (mit Rand und Koordinaten) auf einer beleuchteten Platte
function buildBoard(texture) {
  boardMaterial.map = texture;
  const centre = new THREE.Vector3(-FIELD_OFFSET.x, 0, -FIELD_OFFSET.y);   // Feldmitte im Ursprung
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const top = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_PLANE.x, BOARD_PLANE.y), boardMaterial);
  top.rotation.x = -Math.PI / 2;   // Bild oben = Reihe 8 = hinten (-Z)
  top.position.copy(centre);
  top.receiveShadow = true;
  scene.add(top);
  const side = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_PLANE.x, BOARD_THICKNESS, BOARD_PLANE.y),
    new THREE.MeshPhysicalMaterial({ color: 0x4a2c1c, roughness: 0.7, specularIntensity: BOARD_SPECULAR }),
  );
  side.position.copy(centre).add(new THREE.Vector3(0, -BOARD_THICKNESS / 2 - 0.002, 0));
  scene.add(side);
  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshPhysicalMaterial({ color: 0x4a3022, roughness: 0.9, envMapIntensity: 0.3, specularIntensity: 0.1 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = -BOARD_THICKNESS - 0.01;
  scene.add(table);
}

// Spielzeugbrett: Felder als flache Kästen (beleuchtet, mit Schatten), feine Fugen über der dunklen
// Grundplatte, Rahmen, Koordinaten am Rand
const toyBoardMats = [];
function buildToyBoard() {
  const mat = (color, roughness) => {
    const m = new THREE.MeshPhysicalMaterial({ color, roughness, specularIntensity: BOARD_SPECULAR });
    m.userData.baseColor = m.color.clone();
    toyBoardMats.push(m);
    return m;
  };
  const light = mat(0xe8d4ae, 0.55);
  const dark = mat(0x8f6340, 0.55);
  const geo = new THREE.BoxGeometry(0.985, 0.12, 0.985);
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) {
      const m = new THREE.Mesh(geo, (f + r) % 2 === 0 ? dark : light);
      m.position.set(f - 3.5, -0.06, 3.5 - r);
      m.receiveShadow = true;
      scene.add(m);
    }
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(8, 0.1, 8), mat(0x3a2618, 0.8));
  base.position.y = -0.07;
  scene.add(base);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(9.3, 0.3, 9.3), mat(0x4a2f1e, 0.45));
  frame.position.y = -0.17;
  frame.receiveShadow = true;
  scene.add(frame);
  const table = new THREE.Mesh(new THREE.CircleGeometry(30, 64), mat(0x7d808a, 0.9));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.33;
  table.receiveShadow = true;
  scene.add(table);
  scene.background = new THREE.Color(0xa9abb2);
  const label = (text) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#e8d4ae';
    g.font = 'bold 40px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 32, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  for (let i = 0; i < 8; i++) {
    for (const side of [-1, 1]) {
      const l = label(FILES[i]);
      l.position.set(i - 3.5, -0.015, side * 4.32);
      const n = label(String(i + 1));
      n.position.set(side * 4.32, -0.015, 3.5 - i);
      scene.add(l, n);
      labels.push(l, n);
    }
  }
}

const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

// Markierungen (Auswahl, mögliche Züge, letzter Zug, Schach); über der Schattenfläche des Schnitzbretts
const marks = new THREE.Group();
scene.add(marks);
const markGeo = new THREE.PlaneGeometry(1, 1);
const dotGeo = new THREE.CircleGeometry(0.15, 32);
const ringGeo = new THREE.RingGeometry(0.38, 0.47, 40);
const markMats = {
  selected: new THREE.MeshBasicMaterial({ color: 0x6ad15a, transparent: true, opacity: 0.55, depthWrite: false }),
  last: new THREE.MeshBasicMaterial({ color: 0xf2d24b, transparent: true, opacity: 0.4, depthWrite: false }),
  check: new THREE.MeshBasicMaterial({ color: 0xe0352b, transparent: true, opacity: 0.6, depthWrite: false }),
  move: new THREE.MeshBasicMaterial({ color: 0x1d5e14, transparent: true, opacity: 0.6, depthWrite: false }),
};

function addMark(sq, kind, y) {
  const geo = kind === 'dot' ? dotGeo : kind === 'ring' ? ringGeo : markGeo;
  const mat = kind === 'dot' || kind === 'ring' ? markMats.move : markMats[kind];
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.copy(squareToPos(sq)).setY(y);
  m.renderOrder = 1;
  marks.add(m);
}

// ---------------------------------------------------------------------------
// Animations-Helfer
// ---------------------------------------------------------------------------

const tweens = new Set();
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function tween(duration, fn, easing = ease) {
  return new Promise((resolve) => {
    if (duration <= 0) { fn(1); resolve(); return; }
    tweens.add({ t: 0, duration, fn, easing, resolve });
  });
}

function updateTweens(dt) {
  for (const tw of tweens) {
    tw.t = Math.min(1, tw.t + dt / tw.duration);
    tw.fn(tw.easing(tw.t));
    if (tw.t >= 1) { tweens.delete(tw); tw.resolve(); }
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// wie tween, aber nach der echten Uhr (Kampfvideos laufen in Echtzeit, die Spieluhr bremst bei wenigen Bildern/s)
function realTime(duration, fn) {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / 1000 / duration);
      fn(t);
      if (t >= 1) resolve(); else requestAnimationFrame(step);
    };
    step();
  });
}

function angleLerp(a, b, t) {
  const d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return a + d * t;
}

// ---------------------------------------------------------------------------
// Helligkeit: Regler für Umgebung, Sonne, Front, Figuren und Brett (im Browser gespeichert)
// ---------------------------------------------------------------------------

// Getrennte Lichtgruppen, damit das Verhältnis (Kontrast zwischen beleuchteten und abgewandten Seiten)
// einstellbar ist: Umgebung (weich, von überall), Sonne (gerichtet, wirft Schatten), Front (aus
// Kamerarichtung, macht die Vorderseiten sichtbar, aber flach)
const GROUPS = {
  ambient: [[scene, scene.environmentIntensity, 'environmentIntensity']],
  sun: [[sun, sun.intensity]],
  front: [[front, front.intensity]],
};
// Weniger Umgebungslicht, mehr Sonne: plastisch für beide Farben (Weiß brennt nicht aus, Schwarz bekommt Glanzlichter);
// mit beleuchtetem Brett und Umgebungsverdeckung an Nahaufnahmen von Weiß und Schwarz aller Sätze abgestimmt
const light = { ambient: 0.45, sun: 1.5, front: 0, board: 1, white: 1, black: 1 };
try { Object.assign(light, JSON.parse(localStorage.getItem(LIGHT_KEY))); } catch { /* egal */ }
const SLIDERS = [['lightAmbient', 'ambient'], ['lightSun', 'sun'], ['lightFront', 'front'], ['lightBoard', 'board'], ['lightWhite', 'white'], ['lightBlack', 'black']];

// ---------------------------------------------------------------------------
// Figuren
// ---------------------------------------------------------------------------

const templates = {};   // Farbe + Art -> Modell aus loadModel
const toonMaterials = new Map(); // Original-Material -> Toon-Material

// Drei harte Helligkeitsstufen für den Cel-Shading-Look
const toonGradient = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
toonGradient.minFilter = toonGradient.magFilter = THREE.NearestFilter;
toonGradient.needsUpdate = true;

function toonMaterial(original) {
  let m = toonMaterials.get(original);
  if (!m) {
    m = new THREE.MeshToonMaterial({ map: original.map, color: original.color, gradientMap: toonGradient, side: original.side });
    toonMaterials.set(original, m);
  }
  return m;
}

// Umriss als "Inverted Hull": schwarze Rückseiten, im Kameraraum entlang der
// (gehäuteten) Normalen nach außen geschoben
const outlineMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
outlineMat.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
    #include <project_vertex>
    #ifdef USE_SKINNING
      vec3 outlineNormal = objectNormal;
    #else
      vec3 outlineNormal = normal;
    #endif
    mvPosition.xyz += normalize(normalMatrix * outlineNormal) * ${OUTLINE_WIDTH.toFixed(4)};
    gl_Position = projectionMatrix * mvPosition;
  `);
};

function addOutlines(model) {
  const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    const hull = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(mesh.geometry, outlineMat) : new THREE.Mesh(mesh.geometry, outlineMat);
    if (mesh.isSkinnedMesh) {
      hull.bindMode = mesh.bindMode;
      hull.bind(mesh.skeleton, mesh.bindMatrix);
    }
    hull.userData.outline = true;
    hull.frustumCulled = false;
    mesh.add(hull);
  }
}

/** Ruft fn für jedes Figuren-Mesh (ohne Umriss) auf. */
function eachMesh(piece, fn) {
  piece.fig.root.traverse((o) => { if (o.isMesh && !o.userData.outline) fn(o); });
}

// Wählbare Materialien je Farbe (für Sätze mit materials: true). "holz" ist das gebackene Holz des Modells;
// die anderen Hölzer färben dessen Maserung um (Faktor auf die Texturfarbe), der Rest ersetzt das Material.
const PIECE_MATERIALS = {
  w: { holz: 'Buchsbaum', ahorn: 'Ahorn', elfenbein: 'Elfenbein', porzellan: 'Porzellan', silber: 'Silber', glas: 'Kristallglas' },
  b: { holz: 'Ebenholz', nussbaum: 'Nussbaum', palisander: 'Palisander', lack: 'Klavierlack', gold: 'Gold', rauchglas: 'Rauchglas' },
};
const materialCache = new Map();   // Basismaterial + Art -> Material

function makeMaterial(base, kind) {
  const tinted = (r, g, b, roughness) => {
    const m = base.clone();
    m.color.setRGB(r, g, b);
    if (roughness !== undefined) m.roughness = roughness;
    return m;
  };
  switch (kind) {
    // Hölzer aus der Maserung des Modells: Ahorn aus Buchsbaum aufgehellt, Nussbaum und Palisander aus Ebenholz
    case 'ahorn': return tinted(1.75, 1.7, 1.5, 0.4);
    case 'nussbaum': return tinted(5.5, 5.0, 4.6, 0.4);
    case 'palisander': return tinted(6.5, 4.0, 3.4, 0.32);
    case 'elfenbein': return new THREE.MeshPhysicalMaterial({ color: 0xb3a78f, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.2 });
    case 'porzellan': return new THREE.MeshPhysicalMaterial({ color: 0xb4b0a8, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
    case 'silber': return new THREE.MeshStandardMaterial({ color: 0xc9c9ce, metalness: 1, roughness: 0.22 });
    case 'gold': return new THREE.MeshStandardMaterial({ color: 0xdcae55, metalness: 1, roughness: 0.25 });
    case 'lack': return new THREE.MeshPhysicalMaterial({ color: 0x080808, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 });
    case 'glas': return new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 1,
      thickness: 0.35, ior: 1.5, specularIntensity: 1 });
    case 'rauchglas': return new THREE.MeshPhysicalMaterial({ color: 0xb8b4b0, metalness: 0, roughness: 0.06, transmission: 1,
      thickness: 0.4, ior: 1.5, attenuationColor: new THREE.Color(0x6a5e56), attenuationDistance: 0.9 });
    default: return base;
  }
}

/** Setzt das gewählte Material der Farbe (nur Sätze mit materials: true). */
function applyPieceMaterial(piece) {
  if (!PIECE_SET_LOOK[choice.figuren].materials) return;
  const kind = settings.material?.[piece.color] ?? 'holz';
  eachMesh(piece, (o) => {
    o.userData.base ??= o.userData.original ?? o.material;
    const key = `${o.userData.base.uuid}/${kind}`;
    let m = materialCache.get(key);
    if (!m) {
      m = makeMaterial(o.userData.base, kind);
      if (m !== o.userData.base) m.userData = { baseColor: m.color.clone() };
      materialCache.set(key, m);
    }
    o.userData.original = m;
  });
  applyPieceStyle(piece);
  applyPieceLight(piece);
}

function applyPieceStyle(piece) {
  piece.fig.root.traverse((o) => { if (o.userData.outline) o.visible = settings.toon; });
  eachMesh(piece, (o) => {
    o.userData.original ??= o.material;
    o.material = settings.toon ? toonMaterial(o.userData.original) : o.userData.original;
  });
}

/** Helligkeitsregler je Seite: multipliziert die Materialfarbe (Textur bleibt, Licht/Schatten-Verhältnis auch). */
function applyPieceLight(piece) {
  const f = light[piece.look === 'w' ? 'white' : 'black'];   // Regler gelten für das Aussehen (Ritter: Blau/Rot)
  eachMesh(piece, (o) => {
    const m = o.userData.original ?? o.material;
    // Ausgangsfarbe am Material merken: Figuren desselben Modells teilen sich ihr Material
    m.userData.baseColor ||= m.color.clone();
    m.color.copy(m.userData.baseColor).multiplyScalar(f);
    toonMaterials.get(m)?.color.copy(m.color);
  });
}

let pieces = new Map(); // Feld -> Figur
const livePieces = new Set(); // alle Figuren in der Szene, auch gerade geschlagene

/** Lädt die zwölf Figuren des gewählten Satzes und merkt sich je Modell Art, Gangart und Höhe. */
async function loadModels() {
  const jobs = [];
  for (const color of ['w', 'b']) {
    for (const type of Object.keys(PIECE_FILE)) {
      const name = PIECE_FILE[type];
      const file = `${name}_${COLOR_FILE[color]}`;
      let set = choice.figuren;
      let look = PIECE_SET_LOOK[set];
      const ownHeight = look.heights?.[file];
      if (look.fallback && ownHeight === undefined) look = PIECE_SET_LOOK[set = look.fallback];
      jobs.push(loadModel(`assets/sets/${set}/${file}.glb`).then((m) => {
        if (look.matt) {
          m.scene.traverse((o) => {
            if (!o.isMesh) return;
            o.material.color.set(0xffffff);
            o.material.metalness = 0;   // Faktor 0 schaltet auch die Metall-Karte ab
          });
        }
        if (look.walkSpeed) m.walkSpeed = look.walkSpeed;
        if (look.hop?.[name]) m.hop = look.hop[name];
        if (look.rigid) m.rigid = true;
        if (look.jump?.[name]) m.jump = look.jump[name];
        m.sounds = walkSounds(look.sounds, type);
        m.pieceHeight = ownHeight ?? (look.height ? look.height[name] : m.height * look.scale);
        // Modell: vorn = +Z; der Fußpunkt wird vom Ursprung abgezogen, ein größerer Fußpunkt verschiebt die Figur zurück
        const off = look.offset?.[file];
        if (off) {
          m.foot = m.foot.clone().add(new THREE.Vector3((off.side ?? 0) * m.height, (off.down ?? 0) * m.height,
            (off.back ?? 0) * m.height));
          if (off.yaw) m.yaw = THREE.MathUtils.degToRad(off.yaw);
        }
        templates[color + type] = m;
      }));
    }
  }
  await Promise.all(jobs);
}


function createPiece(color, type, square) {
  const look = modelColor(color);
  const model = templates[look + type];
  // Material des Modells bleibt unverändert (pure); Weiß schaut nach hinten (-Z, zu Schwarz), Schwarz nach vorn
  const fig = new ModelFigure(model, model.pieceHeight, 0xffffff, BASE_YAW[color], 0, true);
  addOutlines(fig.root);

  fig.root.position.copy(squareToPos(square));
  scene.add(fig.root);

  const piece = { color, type, square, look, fig, group: fig.root };
  applyPieceStyle(piece);
  applyPieceMaterial(piece);
  applyPieceLight(piece);
  livePieces.add(piece);
  return piece;
}

// Farbe des Modells (Aussehen) einer Seite: mit playerBlue bekommt die Seite des Spielers immer die weißen Modelle
function modelColor(color) {
  const swap = PIECE_SET_LOOK[choice.figuren].playerBlue && playerColor === 'b';
  return swap ? (color === 'w' ? 'b' : 'w') : color;
}

function removePiece(piece) {
  if (audio) stopRoll(piece);
  scene.remove(piece.group);
  livePieces.delete(piece);
  piece.fig.mixer.stopAllAction();
  // ein unterbrochener Weg (neues Spiel mitten im Zug) gilt als beendet
  piece.fig.walk?.done();
  piece.fig.walk = null;
}

function syncPieces() {
  for (const p of [...livePieces]) removePiece(p);
  pieces = new Map();
  for (const row of game.board()) {
    for (const sq of row) {
      if (sq) pieces.set(sq.square, createPiece(sq.color, sq.type, sq.square));
    }
  }
}

// Der Springer läuft zwischen den Figuren: zur Feldecke, an der Feldkante entlang, von der Ecke ins Ziel.
// Springende Springer (starre Sätze) nehmen den direkten Weg im Bogen.
function movePath(type, from, to, model) {
  if (type !== 'n' || model?.jump) return [to];
  const sx = Math.sign(to.x - from.x) * 0.5;
  const sz = Math.sign(to.z - from.z) * 0.5;
  return [new THREE.Vector3(from.x + sx, 0, from.z + sz), new THREE.Vector3(to.x - sx, 0, to.z - sz), to];
}

function walkPiece(piece, toSquare) {
  const from = piece.group.position.clone();
  const to = squareToPos(toSquare);
  if (from.distanceTo(to) < 1e-6) return Promise.resolve();
  return piece.fig.walkPath(movePath(piece.type, from, to, piece.fig.model));
}

async function capturePiece(piece) {
  // Eigene Materialien, damit das Ausblenden nicht alle gleichen Figuren betrifft
  const mats = [];
  piece.group.traverse((o) => { if (o.userData.outline) o.visible = false; });
  eachMesh(piece, (o) => {
    const mat = o.material.clone();
    mat.onBeforeCompile = o.material.onBeforeCompile; // clone() übernimmt das nicht
    mat.userData = {};
    mat.transparent = true;
    o.material = mat;
    o.userData.original = mat;
    mats.push(mat);
  });
  const tilt = (Math.random() < 0.5 ? -1 : 1) * 1.3;
  const y0 = piece.group.position.y;
  await tween(0.7, (t) => {
    piece.group.rotation.z = tilt * t;
    piece.group.position.y = y0 - 0.5 * t * t;
    for (const m of mats) m.opacity = 1 - t;
  });
  removePiece(piece);
}

async function promotePiece(pawn, type) {
  const replacement = createPiece(pawn.color, type, pawn.square);
  replacement.group.scale.setScalar(0.001);
  await Promise.all([
    tween(0.35, (t) => pawn.group.scale.setScalar(Math.max(0.001, 1 - t))),
    tween(0.45, (t) => replacement.group.scale.setScalar(Math.max(0.001, t))),
  ]);
  removePiece(pawn);
  return replacement;
}

// Spielt einen (bereits in chess.js ausgeführten) Zug als Animation ab
async function animateMove(move) {
  const token = gameToken;
  const stale = () => token !== gameToken;
  const mover = pieces.get(move.from);
  pieces.delete(move.from);

  let victim = null;
  if (move.flags.includes('e')) {
    const victimSq = move.to[0] + move.from[1];
    victim = pieces.get(victimSq);
    pieces.delete(victimSq);
  } else if (move.captured) {
    victim = pieces.get(move.to);
    pieces.delete(move.to);
  }

  const battle = victim && !move.flags.includes('e') && battleFor(mover, victim);
  if (battle) {
    try {
      await playBattle(battle, mover, victim, move, stale);
    } finally {
      releaseBattles(battleDirs(mover, victim));
    }
    if (stale()) return;
    mover.square = move.to;
    pieces.set(move.to, mover);
    if (move.promotion) {
      const promoted = await promotePiece(mover, move.promotion);
      if (stale()) removePiece(promoted); else pieces.set(move.to, promoted);
    }
    return;
  }

  const jobs = [];
  const fromPos = squareToPos(move.from);
  const toPos = squareToPos(move.to);
  const travel = mover.fig.travelTime(movePath(move.piece, fromPos, toPos, mover.fig.model));
  jobs.push(walkPiece(mover, move.to));

  if (victim) {
    // Die geschlagene Figur fällt um, kurz bevor der Angreifer ankommt
    jobs.push(wait(travel * 0.6 * 1000).then(() => capturePiece(victim)));
  }

  if (move.flags.includes('k') || move.flags.includes('q')) {
    const rank = move.from[1];
    const [rookFrom, rookTo] = move.flags.includes('k') ? ['h' + rank, 'f' + rank] : ['a' + rank, 'd' + rank];
    const rook = pieces.get(rookFrom);
    pieces.delete(rookFrom);
    jobs.push(wait(250).then(() => walkPiece(rook, rookTo)).then(() => {
      if (stale()) return;
      rook.square = rookTo;
      pieces.set(rookTo, rook);
    }));
  }

  await Promise.all(jobs);
  if (stale()) return;
  mover.square = move.to;
  pieces.set(move.to, mover);

  if (move.promotion) {
    const promoted = await promotePiece(mover, move.promotion);
    if (stale()) removePiece(promoted); else pieces.set(move.to, promoted);
  }
}

// ---------------------------------------------------------------------------
// Kampfszenen (Battle Chess): Beim Schlagen gehen beide Figuren in gegenüberliegende Ecken des Zielfelds, die Kamera
// fährt in die Kampfansicht, die beiden Figuren werden durch ein vorgerendertes Video mit Alpha ersetzt, danach
// steht der Sieger in der Feldmitte und die Kamera fährt zurück.
// Die Kampfkamera hat zu jedem Feld denselben Versatz (gleiche Richtung, gleicher Abstand, gleicher Öffnungswinkel,
// keine Bildverschiebung): jedes Feld mit seinen Figuren erscheint pixelgleich in der Bildmitte, ein Video passt auf
// alle Felder. Das Video deckt ein Quadrat der Kantenlänge frac (Anteil der Bildhöhe) ab, um up über der Bildmitte;
// Start- und Endbild rendert chessApp.battleStudio aus genau diesem Ausschnitt der Kampfkamera vor Grün.
// ---------------------------------------------------------------------------

// Änderungen an dist, frac, up oder corner verlangen neue Videos (tools/ritter/kampf_studio.mjs, kampf_frames.sh)
const BATTLE = {
  dist: 4.4,       // Abstand Kamera - Feldmitte in Feldbreiten
  frac: 0.85,      // Kantenlänge des quadratischen Videos als Anteil der Bildhöhe
  up: 0.12,        // Mitte des Videos über der Bildmitte (Anteil der Bildhöhe): die Figuren stehen über der Feldmitte
  corner: 0.35,    // Abstand der Kämpfer von der Feldmitte je Achse: Weiß vorn links, Schwarz hinten rechts
  shrink: 0.9,     // alle Figuren während der Kampfkamera auf diese Größe (Platz auf dem Feld), sanft mit der Kamerafahrt
  zoom: 1.1,       // s Kamerafahrt hin bzw. zurück
  fps: 24,
  fade: 12,        // Bilder, über die das Opfer am Ende seines Sterbevideos ausgeblendet wird
  pose: 0.4,   // s Überblenden beider Kämpfer in die Studio-Pose (Idle bei Zeit 0) vor dem Schnitt zum Video
  dissolve: 0.8,   // s Ausblenden des Verteidigers am Ende eines Kampfs in Sequenzen (der Angreifer steht still)
  xfade: 0.3,      // s Ausblenden des Videos über dem 3D-Sieger am Ende (kleine Unterschiede fallen nicht auf)
  // Am Anfang wird hart auf das erste Bild geschnitten: es ist genau die Studio-Figur. Ein Video mit nachbearbeitetem
  // Startbild (Kombi-Videos, veredelt) bringt meta.xfadeIn mit: dann blendet sein erstes Bild STEHEND über die
  // 3D-Kämpfer, erst danach läuft es (liefe es schon, sähe man die ersten, bereits veränderten Bilder durchscheinen)
};
// Videobereich (frac, up) gilt für alle Videos, außer ein Video bringt eigene Werte in meta.json mit (engerer
// Ausschnitt = mehr Pixel je Kämpfer, z. B. für Kombi-Videos); das Studio rendert dann mit denselben Werten
const battleRegion = (meta) => ({ frac: meta?.frac ?? BATTLE.frac, up: meta?.up ?? BATTLE.up });
const battleFrames = new Map();   // Ordner -> Promise<{ frames: Image[], meta }>
let battleShift = null;           // Bildverschiebung während der Kampfkamera (statt homeFit.shift)
let battleScale = 1;              // Größe aller Figuren (BATTLE.shrink in der Kampfkamera)
// Größe aller Figuren setzen; die Schatten blenden mit (Größe 1: volle Schatten, BATTLE.shrink: keine). Die Videos haben
// keine Schatten: so verschwinden sie während der Kamerafahrt zum Kampf weich statt schlagartig beim Schnitt und
// kommen bei der Rückfahrt ebenso weich wieder (alle Schatten, nicht nur die der Kämpfer: es gibt nur ein Schattenlicht)
function setBattleScale(s) {
  battleScale = s;
  for (const p of livePieces) p.group.scale.setScalar(s);
  sun.shadow.intensity = THREE.MathUtils.clamp((s - BATTLE.shrink) / (1 - BATTLE.shrink), 0, 1);
}
// Das Video wird in eine (nicht angezeigte) 2D-Leinwand zusammengesetzt und als Fläche ins WebGL-Bild gezeichnet:
// erst das ganze Bild wie sonst (Schatten, AO, Toon unverändert), dann die Umrisse der Figuren VOR der Kampfreihe in
// die Stencil-Maske, dann das Video nur außerhalb davon. So stehen die vorderen Reihen vor den Kämpfern, alles andere
// dahinter (Figuren derselben Reihe: Überschneidung akzeptiert)
const battleCanvas = document.createElement('canvas');
const battleTexture = new THREE.CanvasTexture(battleCanvas);
battleTexture.colorSpace = THREE.SRGBColorSpace;
// ohne Mipmaps: sonst zeichnet das Verkleinern (1024 -> Videobereich) die Kämpfer weicher als die 3D-Figuren davor
battleTexture.generateMipmaps = false;
battleTexture.minFilter = THREE.LinearFilter;
const battleQuad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
  map: battleTexture, transparent: true, toneMapped: false, depthTest: false, depthWrite: false,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc }));
const battleScene = new THREE.Scene();
battleScene.add(battleQuad);
const battleCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);   // Bildschirmpixel (CSS), y nach oben
const FRONT_LAYER = 1;   // Figuren vor der Kampfreihe
const frontMask = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
let battleShown = null;   // { meta, rect } während das Video läuft

// Kampfszene als Bildfolge: { meta: { size, fps }, count, draw(g, i) }. Entweder ein Video je Paar (battles) oder ein
// Angriffsvideo und ein Sterbevideo (attacks, deaths), zusammengesetzt: das Sterbevideo startet so, dass sein
// Reaktionsbild (meta.react) auf das Trefferbild des Angriffs (meta.hit) fällt; davor steht das Opfer als erstes
// Bild da (genau die Figur aus dem Studio). Zum Schluss wird es ausgeblendet (BATTLE.fade Bilder). Weiß steht vorn
// links und wird immer über Schwarz gezeichnet.
// Ordner der Bildfolgen eines Kampfs (ein Kombi-Video oder Angriff + Tod)
function battleDirs(mover, victim) {
  const look = PIECE_SET_LOOK[choice.figuren];
  const a = `${mover.look}${mover.type}`;
  const v = `${victim.look}${victim.type}`;
  if (look.pairs?.have.has(`${a}-${v}`)) return pairDirs(look.sequences[a], look.sequences[v], `${look.pairs.dir}/${a}-${v}`);
  if (look.sequences?.[a] && look.sequences?.[v]) return sequenceDirs(look.sequences[a], look.sequences[v]);
  const pair = look.battles?.[`${a}-${v}`];
  return (pair ? [pair] : [look.attacks?.[a], look.deaths?.[v]]).filter(Boolean);
}

function battleFor(mover, victim) {
  const look = PIECE_SET_LOOK[choice.figuren];
  // Videos nach Aussehen (w = Blau, b = Rot), nicht nach Schachfarbe
  const a = `${mover.look}${mover.type}`;
  const v = `${victim.look}${victim.type}`;
  if (look.pairs?.have.has(`${a}-${v}`)) {
    return pairBattle(look.sequences[a], look.sequences[v], `${look.pairs.dir}/${a}-${v}`, mover);
  }
  if (look.sequences?.[a] && look.sequences?.[v]) return sequenceBattle(look.sequences[a], look.sequences[v], mover);
  const pair = look.battles?.[`${a}-${v}`];
  if (pair) {
    return loadBattle(pair).then(({ frames, meta, sound }) => ({ meta, count: frames.length,
      sounds: [{ buffer: sound, at: 0 }],
      draw: (g, i) => g.drawImage(frames[i], 0, 0, g.canvas.width, g.canvas.height) }));
  }
  const ad = look.attacks?.[a];
  const vd = look.deaths?.[v];
  if (!ad || !vd) return null;
  return Promise.all([loadBattle(ad), loadBattle(vd)]).then(([atk, die]) => {
    // Bild, bei dem das Sterbevideo beginnt; reagiert das Opfer später als der Angriff trifft, wartet der Angreifer
    // so lange auf seinem ersten Bild (sonst begänne das Sterbevideo mitten drin, mit einem Sprung)
    const wait = Math.max(0, (die.meta.react ?? 0) - atk.meta.hit);
    const start = atk.meta.hit - (die.meta.react ?? 0) + wait;
    const n = die.frames.length;
    const drawVictim = (g, i) => {
      const j = Math.max(0, i - start);
      if (j >= n) return;
      g.globalAlpha = Math.min(1, (n - j) / BATTLE.fade);
      g.drawImage(die.frames[j], 0, 0, g.canvas.width, g.canvas.height);
      g.globalAlpha = 1;
    };
    const drawAttacker = (g, i) => g.drawImage(atk.frames[Math.min(Math.max(0, i - wait), atk.frames.length - 1)], 0, 0,
      g.canvas.width, g.canvas.height);
    const order = mover.look === 'w' ? [drawVictim, drawAttacker] : [drawAttacker, drawVictim];
    return { meta: atk.meta, count: Math.max(atk.frames.length + wait, start + n),
      sounds: [{ buffer: atk.sound, at: wait }, { buffer: die.sound, at: start }],
      draw: (g, i) => order.forEach((d) => d(g, i)) };
  });
}

// Kampf in Sequenzen: Angreifer und Verteidiger sind getrennte Bildfolgen und laufen parallel, Segment für Segment
// gleichzeitig (das kürzere hält sein letztes Bild, bis das längere fertig ist):
//   1. Gehen in die Ecken (3D, wie immer; Blau vorn links, Rot hinten rechts)
//   2. bereit       / bereit:      vom Studio-Bild (= 3D-Figur in ihrer Ecke) in die Kampfhaltung (HQ-Bild); je Figur
//                                  ein Video, für Angriff und Verteidigung dasselbe
//   3. angreifen    / verteidigen: Stoß bzw. getroffen, der Treffer fällt bei beiden auf das Segmentende
//   4. zurueck      / tod:         der Angreifer geht in die Feldmitte und endet als Studio-Bild (Blick in die
//                                  Grundrichtung, = 3D danach, meta.winner 'vorn'), der Verteidiger stirbt
//   5. Auflösen: das letzte Bild des Verteidigers blendet aus (BATTLE.dissolve s), der Angreifer steht still
// Ab Segment 2 entfällt das erste Bild (= letztes Bild des vorigen Segments)
const ATTACK_SEQ = ['bereit', 'angreifen', 'zurueck'];
const DEFEND_SEQ = ['bereit', 'verteidigen', 'tod'];
const sequenceDirs = (a, v) => [...ATTACK_SEQ.map((s) => `${a}/${s}`), ...DEFEND_SEQ.map((s) => `${v}/${s}`)];
async function sequenceBattle(a, v, mover) {
  const segs = await Promise.all(sequenceDirs(a, v).map(loadBattle));
  const tracks = [[], []];   // Bilder Angreifer, Verteidiger
  const sounds = [];
  let n = 0;
  for (let i = 0; i < ATTACK_SEQ.length; i++) {
    const pair = [segs[i], segs[ATTACK_SEQ.length + i]];
    const skip = i ? 1 : 0;
    const len = Math.max(...pair.map((s) => s.frames.length)) - skip;
    pair.forEach((seg, r) => {
      // bereit (erstes Segment): das kürzere beginnt später (steht auf seinem ersten Bild), beide enden zusammen
      const late = i ? 0 : len - seg.frames.length;
      for (let k = 0; k < len; k++) tracks[r].push(seg.frames[Math.max(0, Math.min(k - late + skip, seg.frames.length - 1))]);
      if (seg.sound) sounds.push({ buffer: seg.sound, at: n - skip + late });
    });
    n += len;
  }
  const meta = { ...segs[0].meta, winner: 'vorn' };
  const fade = Math.round(BATTLE.dissolve * (meta.fps ?? BATTLE.fps));
  const drawAttacker = (g, i) => g.drawImage(tracks[0][Math.min(i, n - 1)], 0, 0, g.canvas.width, g.canvas.height);
  const drawVictim = (g, i) => {
    if (i >= n + fade) return;
    g.globalAlpha = i < n ? 1 : 1 - (i - n + 1) / fade;
    g.drawImage(tracks[1][Math.min(i, n - 1)], 0, 0, g.canvas.width, g.canvas.height);
    g.globalAlpha = 1;
  };
  const order = mover.look === 'w' ? [drawVictim, drawAttacker] : [drawAttacker, drawVictim];
  return { meta, count: n + fade, sounds, draw: (g, i) => order.forEach((d) => d(g, i)) };
}

// Kampf je Paar (Kombi-Konzept, konzepte/ritter/kampf/sequenz/VERFAHREN.md):
//   1. Gehen in die Ecken (3D)
//   2. bereit / bereit: je Figur ein Video vom Studio-Bild in die Kampfhaltung, parallel
//   3. Kampf: EIN Video mit beiden Figuren; endet mit dem Sieger in Ruhe am Ruhepunkt (30 % zur Mitte) und dem
//      Verlierer tot (liegend, Steinhaufen nach dem König, Eisscherben nach der Dame, Trümmer beim Turm)
//   4. heim / Leiche: der Sieger geht vom Ruhepunkt in die Mitte und endet als Studio-Bild (meta.winner 'vorn'); die
//      Leiche (Standbild = Ende des Kampfs ohne Sieger) blendet gleichzeitig aus und sinkt dabei leicht ab
// Ab Segment 3 entfällt das erste Bild (= letztes Bild des vorigen)
const PAIR_SINK = 0.03;   // Absinken der Leiche beim Auflösen (Anteil der Videohöhe)
const pairDirs = (a, v, p) => [`${a}/bereit`, `${v}/bereit`, p, `${a}/heim`, `${p}/leiche`];
async function pairBattle(a, v, p, mover) {
  const [ba, bv, fight, home, corpse] = await Promise.all(pairDirs(a, v, p).map(loadBattle));
  const n1 = Math.max(ba.frames.length, bv.frames.length);
  const n2 = fight.frames.length - 1;
  const n3 = home.frames.length - 1;
  const img = (seg, i) => seg.frames[Math.max(0, Math.min(i, seg.frames.length - 1))];
  // bereit-Videos sind je Figur verschieden stark gekürzt (ruhige Anfangsbilder, kampf_kuerzen.py), müssen aber
  // gemeinsam enden (ihr letztes Bild ist das Startbild des Kampfvideos): das kürzere beginnt später und steht bis
  // dahin auf seinem ersten Bild (= 3D-Studiobild)
  const [da, dv] = [n1 - ba.frames.length, n1 - bv.frames.length];
  const full = (g, im, dy = 0) => g.drawImage(im, 0, dy, g.canvas.width, g.canvas.height);
  const blueFirst = mover.look === 'w';   // Blau liegt immer oben: zuerst Rot zeichnen
  const draw = (g, i) => {
    if (i < n1) {
      const [atk, vic] = [img(ba, i - da), img(bv, i - dv)];
      (blueFirst ? [vic, atk] : [atk, vic]).forEach((im) => full(g, im));
    } else if (i < n1 + n2) {
      full(g, img(fight, i - n1 + 1));
    } else {
      const k = Math.min(i - n1 - n2 + 1, n3);
      const t = k / n3;
      const drawCorpse = () => {
        g.globalAlpha = 1 - t;
        full(g, corpse.frames[0], PAIR_SINK * t * g.canvas.height);
        g.globalAlpha = 1;
      };
      const drawWinner = () => full(g, img(home, k));
      (blueFirst ? [drawCorpse, drawWinner] : [drawWinner, drawCorpse]).forEach((d) => d());
    }
  };
  const sounds = [{ buffer: ba.sound, at: da }, { buffer: bv.sound, at: dv },
    { buffer: fight.sound, at: n1 - 1 }, { buffer: home.sound, at: n1 + n2 - 1 }].filter((s) => s.buffer);
  const segment = (i) => (i < n1 ? 'bereit' : i < n1 + n2 ? 'kampf' : 'heim');   // Test/Film: Teil zu Bild i
  return { meta: { ...ba.meta, winner: 'vorn' }, count: n1 + n2 + n3, sounds, draw, segment };
}

function loadBattle(dir) {
  if (!battleFrames.has(dir)) {
    battleFrames.set(dir, (async () => {
      const meta = await (await fetch(`${dir}/meta.json`)).json();
      const frames = await Promise.all(Array.from({ length: meta.frames }, (_, i) => {
        const img = new Image();
        img.src = `${dir}/${String(i).padStart(3, '0')}.webp`;
        return img.decode().then(() => img);
      }));
      // Ton (tools/ritter/kampf_ton.sh): fehlt er oder lässt er sich nicht dekodieren, bleibt der Kampf stumm
      const sound = meta.sound && audio
        ? await fetch(`${dir}/${meta.sound}`).then((r) => r.arrayBuffer()).then((b) => audio.decodeAudioData(b))
          .catch(() => null)
        : null;
      return { frames, meta, sound };
    })());
  }
  return battleFrames.get(dir);
}

// Dekodierte Bilder nach dem Kampf freigeben (je Kampf rund 0,8 GB; sonst sammeln sie sich über die Partie an).
// Ein späterer Kampf lädt neu (die Dateien kommen dann aus dem HTTP-Cache).
function releaseBattles(dirs) {
  for (const dir of dirs) {
    const load = battleFrames.get(dir);
    if (!load) continue;
    battleFrames.delete(dir);
    load.then(({ frames }) => { for (const img of frames) img.src = ''; }, () => {});
  }
}

// Ton der Kampfszenen (Web Audio). Der Browser erlaubt Ton erst nach einer Nutzeraktion: beim ersten Klick bzw.
// Tastendruck fortsetzen.
const audio = window.AudioContext ? new AudioContext() : null;
const audioUnlock = () => { if (audio?.state === 'suspended') audio.resume(); };
window.addEventListener('pointerdown', audioUnlock);
window.addEventListener('keydown', audioUnlock);
let battleVoices = [];   // laufende Töne der Kampfszene (zum Abbrechen)

// Töne zur Bildfolge starten: sounds = [{ buffer, at }] mit at = Bild, ab dem der Ton läuft
// Geräusche beim Laufen: je Modell { step: [Puffer-Promises], roll, rate, gain } aus PIECE_SET_LOOK[satz].sounds
const soundBuffers = new Map();   // URL -> Promise<AudioBuffer | null>
function soundBuffer(url) {
  if (!audio) return Promise.resolve(null);
  if (!soundBuffers.has(url)) {
    soundBuffers.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => audio.decodeAudioData(b))
      .catch(() => null));
  }
  return soundBuffers.get(url);
}
function walkSounds(cfg, type) {
  if (!cfg) return null;
  const steps = cfg.step?.[type] ?? cfg.step?.default ?? [];
  const roll = cfg.roll?.[type];
  return { step: steps.map((f) => soundBuffer(`${cfg.dir}/${f}`)), roll: roll && soundBuffer(`${cfg.dir}/${roll}`),
    rate: cfg.rate?.[type] ?? 1, gain: cfg.gain ?? 0.5 };
}
let lastStepSound = -1;   // zuletzt gespielte Variante (nicht zweimal dieselbe hintereinander)
// Ereignisse einer Figur ('start', 'step', 'end') in Geräusche umsetzen
const walkEvents = { start: 0, step: 0, end: 0 };   // Test: gezählte Ereignisse
async function pieceSound(piece, event) {
  walkEvents[event]++;
  const snd = piece.fig.model.sounds;
  if (!snd || !audio) return;
  if (event === 'end') { stopRoll(piece); return; }
  if (!settings.sound || audio.state !== 'running') return;
  if (event === 'step' && snd.step.length) {
    let i = Math.floor(Math.random() * snd.step.length);
    if (i === lastStepSound && snd.step.length > 1) i = (i + 1) % snd.step.length;
    lastStepSound = i;
    const buffer = await snd.step[i];
    if (!buffer) return;
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = snd.rate * (0.94 + Math.random() * 0.12);   // jeder Schritt etwas anders
    const g = audio.createGain();
    g.gain.value = snd.gain * (0.8 + Math.random() * 0.2);
    src.connect(g).connect(audio.destination);
    src.start();
  }
  if (event === 'start' && snd.roll) {
    const buffer = await snd.roll;
    if (!buffer || !piece.fig.walk || piece.roll) return;
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    // MP3/AAC bringen am Anfang und Ende Stille mit (Encoder-Vorlauf): nur den hörbaren Teil schleifen, sonst Lücke
    [src.loopStart, src.loopEnd] = audibleRange(buffer);
    src.playbackRate.value = snd.rate;
    const g = audio.createGain();
    g.gain.setValueAtTime(0, audio.currentTime);
    g.gain.linearRampToValueAtTime(snd.gain, audio.currentTime + 0.15);
    src.connect(g).connect(audio.destination);
    src.start(0, src.loopStart + Math.random() * (src.loopEnd - src.loopStart));
    piece.roll = { src, g };
  }
}
function audibleRange(buffer) {
  const d = buffer.getChannelData(0);
  let a = 0;
  let b = d.length - 1;
  while (a < b && Math.abs(d[a]) < 1e-3) a++;
  while (b > a && Math.abs(d[b]) < 1e-3) b--;
  return [a / buffer.sampleRate, (b + 1) / buffer.sampleRate];
}
function stopRoll(piece) {
  const r = piece.roll;
  if (!r) return;
  piece.roll = null;
  const t = audio.currentTime;
  r.g.gain.cancelScheduledValues(t);
  r.g.gain.setValueAtTime(r.g.gain.value, t);
  r.g.gain.linearRampToValueAtTime(0, t + 0.2);
  r.src.stop(t + 0.25);
}

function playSounds(sounds, fps) {
  stopSounds();
  if (!audio || !settings.sound) return;
  const t0 = audio.currentTime + 0.02;
  for (const { buffer, at } of sounds) {
    if (!buffer) continue;
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(audio.destination);
    src.start(t0 + at / fps);
    battleVoices.push(src);
  }
}
function stopSounds() {
  for (const src of battleVoices) { try { src.stop(); } catch { /* schon zu Ende */ } }
  battleVoices = [];
}

// Seite, von der aus der Spieler schaut: +1 von Weiß (+Z), -1 von Schwarz bzw. nach „Brett drehen“
const viewSide = () => ((playerColor === 'w') !== flipped ? 1 : -1);

// Kampfkamera zum Feld: Position und Blickziel (Blick von der Seite des Spielers, gleiche Neigung wie die Startansicht)
function battleView(sq, side = viewSide()) {
  const c = squareToPos(sq);
  return { pos: c.clone().add(new THREE.Vector3(0, Math.sin(HOME_ELEVATION), Math.cos(HOME_ELEVATION) * side)
    .multiplyScalar(BATTLE.dist)), target: c };
}

// Weiche Kamerafahrt zwischen zwei Ansichten (Position, Blickziel, Bildverschiebung, Größe aller Figuren)
function cameraMove(to, duration) {
  const p0 = camera.position.clone();
  const t0 = controls.target.clone();
  const s0 = battleShift ?? homeFit.shift;
  const g0 = battleScale;
  return tween(duration, (t) => {
    camera.position.lerpVectors(p0, to.pos, t);
    controls.target.lerpVectors(t0, to.target, t);
    battleShift = s0 + (to.shift - s0) * t;
    setBattleScale(g0 + (to.scale - g0) * t);
    applyLensShift(renderer.domElement.clientWidth, renderer.domElement.clientHeight);
  });
}

function homeView() {
  const side = viewSide();
  const d = homeFit.dist;
  return { pos: new THREE.Vector3(0, Math.sin(HOME_ELEVATION) * d, Math.cos(HOME_ELEVATION) * d * side),
    target: new THREE.Vector3(0, 0, 0), shift: homeFit.shift, scale: 1 };
}

const yawTowards = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
// Ecken der Kämpfer nach Aussehen: Blau (w) vorn links, Rot (b) hinten rechts, von der Kampfkamera aus gesehen
const battleCorners = (centre, side = viewSide()) => ({
  w: centre.clone().add(new THREE.Vector3(-BATTLE.corner * side, 0, BATTLE.corner * side)),
  b: centre.clone().add(new THREE.Vector3(BATTLE.corner * side, 0, -BATTLE.corner * side)),
});

// Video zeigen: Leinwand in Videogröße, vordere Reihen (näher an der Kampfkamera, also an der Seite des Spielers) markieren
function showBattle(meta, sq) {
  battleCanvas.width = meta.size;
  battleCanvas.height = meta.size;
  const z = squareToPos(sq).z;
  const side = viewSide();
  for (const p of livePieces) {
    if ((p.group.position.z - z) * side > 0.5) p.group.traverse((o) => o.layers.enable(FRONT_LAYER));
  }
  battleShown = { meta };
  layoutBattle();
}
function hideBattle() {
  battleShown = null;
  for (const p of livePieces) p.group.traverse((o) => o.layers.disable(FRONT_LAYER));
}
// Lage des Videos: Quadrat mit Kantenlänge frac der Bildhöhe, um up über der Bildmitte (auch nach Größenänderung)
function battleRect(meta, w, h) {
  const { frac, up } = battleRegion(meta);
  const size = h * frac;
  return { left: (w - size) / 2, top: (h - size) / 2 - up * h, width: size, height: size };
}
function layoutBattle() {
  const w = renderer.domElement.clientWidth;
  const h = renderer.domElement.clientHeight;
  const { left, top, width: size } = battleRect(battleShown.meta, w, h);
  Object.assign(battleCam, { left: 0, right: w, top: h, bottom: 0 });
  battleCam.updateProjectionMatrix();
  battleQuad.scale.set(size, size, 1);
  battleQuad.position.set(left + size / 2, h - top - size / 2, 0);
  battleShown.rect = { left, top, width: size, height: size };
}
// nach dem normalen Bild: Stencil der vorderen Reihen, dann das Video außerhalb davon
function renderBattleVideo() {
  const autoClear = renderer.autoClear;
  const shadows = renderer.shadowMap.autoUpdate;
  const background = scene.background;
  const layers = camera.layers.mask;
  renderer.autoClear = false;
  renderer.shadowMap.autoUpdate = false;   // Schatten stehen schon (ganzes Bild)
  renderer.setRenderTarget(null);
  renderer.clearStencil();
  camera.layers.set(FRONT_LAYER);
  scene.overrideMaterial = frontMask;
  scene.background = null;
  renderer.render(scene, camera);
  scene.overrideMaterial = null;
  scene.background = background;
  camera.layers.mask = layers;
  renderer.render(battleScene, battleCam);
  renderer.autoClear = autoClear;
  renderer.shadowMap.autoUpdate = shadows;
}

function drawFrame(battle, i) {
  const g = battleCanvas.getContext('2d');
  g.clearRect(0, 0, battleCanvas.width, battleCanvas.height);
  battle.draw(g, i);
  battleTexture.needsUpdate = true;
  battleFrame = i;
}

// Spielt die Bilder in Echtzeit ab (übersprungene Bilder bei Rucklern statt Zeitlupe); hält am ersten und letzten Bild
// für den Test (Haltepunkte 'video', 'videoEnde')
let currentBattle = null;   // laufende Bildfolge (Test: battleDrawFrame)
// before(): nach dem Haltepunkt 'video', bevor das Video läuft (Einblenden des stehenden ersten Bilds)
async function playFrames(battle, fps, stale, before) {
  currentBattle = battle;
  drawFrame(battle, 0);
  await checkpoint('video');
  await before?.();
  if (stale()) return;
  playSounds(battle.sounds ?? [], fps);
  await new Promise((done) => {
    const start = performance.now();
    const step = () => {
      const i = Math.floor((performance.now() - start) / 1000 * fps);
      if (stale() || i >= battle.count) { done(); return; }
      drawFrame(battle, i);
      requestAnimationFrame(step);
    };
    step();
  });
  if (stale()) { stopSounds(); return; }
  drawFrame(battle, battle.count - 1);
  await checkpoint('videoEnde');
}
let battleFrame = -1;   // zuletzt gezeigtes Bild (Test)
// Test: mit battleStepping hält der Ablauf an jedem Haltepunkt, bis battleContinue() kommt
let battleStepping = false;
let battleGate = null;
async function checkpoint(name) {
  battlePhase = name;
  if (!battleStepping) return;
  await new Promise((r) => { battleGate = r; });
  battleGate = null;
}

async function playBattle(battleP, mover, victim, move, stale) {
  const centre = squareToPos(move.to);
  const corner = battleCorners(centre);
  const mine = corner[mover.look];
  const theirs = corner[victim.look];
  const path = movePath(move.piece, mover.group.position.clone(), centre, mover.fig.model);
  path[path.length - 1] = mine;
  battlePhase = 'anlauf';
  battleLoading = true;
  battleP.then(() => { battleLoading = false; }, () => { battleLoading = false; });
  battleWinner = mover;
  battleVictim = victim;
  const view = { ...battleView(move.to), shift: 0, scale: BATTLE.shrink };
  // Blickrichtung am Ende des Anlaufs: einander zugewandt (wie im Startbild des Videos). Schon vorher setzen, sonst
  // drehen sich die Figuren in der Ecke erst in ihre Grundrichtung und danach schräg zum Gegner
  mover.fig.homeFacing = yawTowards(mine, theirs);
  victim.fig.homeFacing = yawTowards(theirs, mine);
  // am Wegende gleich in die Studio-Pose (Idle bei Zeit 0, angehalten) überblenden, während der Drehung zum Gegner,
  // statt erst danach (spart die Wartezeit vor dem Schnitt)
  mover.fig.endPose = BATTLE.pose;
  victim.fig.endPose = BATTLE.pose;
  // Beide laufen gleichzeitig los (jede dreht sich erst auf der Stelle, läuft, dreht sich in der Ecke zum Gegner);
  // das Video beginnt erst, wenn beide fertig gedreht stehen (sonst Sprung zum Startbild)
  const [battle] = await Promise.all([
    battleP,
    mover.fig.walkPath(path).then(() => mover.fig.settle()),
    victim.fig.walkPath([theirs]).then(() => victim.fig.settle()),
    cameraMove(view, Math.max(BATTLE.zoom, mover.fig.travelTime(path))),
  ]);
  if (stale()) return;
  // beide weich in der Studio-Pose (Idle bei Zeit 0, wie die Vorlagen der Videos), sonst springen Umhang und Körper
  // beim Schnitt zum ersten Videobild. Die Überblendung beginnt schon am Wegende (endPose, während der Drehung); wer
  // keinen Weg hatte, beginnt jetzt. Gewartet wird nur noch, bis sie bei beiden fertig ist
  for (const f of [mover.fig, victim.fig]) {
    f.endPose = null;
    if (f.anim !== 'IdlePose') f.studioPose(BATTLE.pose);
  }
  battlePose = true;
  await Promise.all([mover.fig.poseReady(BATTLE.pose + 0.05), victim.fig.poseReady(BATTLE.pose + 0.05)]);
  battlePose = false;
  if (stale()) return;
  await checkpoint('bereit');
  if (stale()) return;
  // Video zeigen: harter Schnitt (erstes Bild = Studio-Figur) oder, mit meta.xfadeIn, erstes Bild stehend einblenden;
  // die 3D-Kämpfer bleiben bis zum Ende der Überblendung stehen
  showBattle(battle.meta, move.to);
  const fadeIn = battle.meta.xfadeIn ?? 0;
  battleQuad.material.opacity = fadeIn ? 0 : 1;
  let replaced = false;
  const stays = battle.meta.winner === 'ecke';
  const replace = () => {
    if (replaced) return;
    replaced = true;
    mover.group.visible = false;
    victim.group.visible = false;
    removePiece(victim);
    // meta.winner 'ecke': der Sieger bleibt im Video in seiner Ecke stehen (geht erst danach in die Mitte)
    mover.group.position.copy(stays ? mine : centre);
  };
  if (!fadeIn) replace();
  await playFrames(battle, battle.meta.fps ?? BATTLE.fps, stale, async () => {
    if (fadeIn) await realTime(fadeIn, (t) => { battleQuad.material.opacity = t; });
    replace();
  });
  battleQuad.material.opacity = 1;
  replace();   // abgebrochen
  if (stale()) return;
  // Der Sieger steht wie im letzten Bild in der Mitte (bzw. in seiner Ecke) und schaut zur Ecke des Opfers; das Video
  // blendet über ihm aus. Mit der Rückfahrt der Kamera dreht er sich in seine Grundrichtung
  // meta.winner 'vorn': das Video endet mit dem Sieger in der Mitte, Blick in seine Grundrichtung (= 3D danach)
  if (battle.meta.winner === 'vorn') mover.fig.homeFacing = BASE_YAW[mover.color];
  mover.fig.root.rotation.y = mover.fig.homeFacing;
  mover.group.visible = true;
  // Kombi-Video mit liegendem Opfer im letzten Bild: länger ausblenden (meta.fadeOut s), damit es sanft verschwindet
  await realTime(battle.meta.fadeOut ?? BATTLE.xfade, (t) => { battleQuad.material.opacity = 1 - t; });
  hideBattle();
  battleQuad.material.opacity = 1;
  mover.fig.play('idle', { fade: BATTLE.pose });   // aus der Studio-Pose (= letztes Videobild) weiter in Ruhe
  await checkpoint('sieger');
  if (stays && !stale()) {
    battlePhase = 'mitte';
    await mover.fig.walkPath([centre]);
    if (stale()) return;
  }
  mover.fig.homeFacing = BASE_YAW[mover.color];
  battlePhase = 'zurueck';
  await cameraMove(homeView(), BATTLE.zoom);
  battleShift = null;
  battlePhase = null;
}
let battleWinner = null;   // Test: Figur des Angreifers im laufenden bzw. letzten Kampf
let battleVictim = null;   // Test: Figur des Opfers
let battleLoading = false;   // Test/Film: Kampfbilder werden noch geladen
let battlePose = false;   // Test/Film: Überblendung in die Studio-Pose läuft
let battlePhase = null;   // Test: 'anlauf', 'bereit', 'video', 'videoEnde', 'sieger', 'mitte', 'zurueck'

// Studio für die Videovorlagen: Szene ohne Brett vor einfarbigem Hintergrund, Kampfkamera (quadratischer Ausschnitt wie
// das Video im Spiel). Liefert Kamera, Feldmitte, Ecken und show(code, pos, yaw) zum Aufstellen einer Figur.
function studioSetup(size, background, region = battleRegion()) {
  renderer.setAnimationLoop(null);
  for (const p of livePieces) p.group.visible = false;
  scene.traverse((o) => { if (o.isMesh && !o.userData.studio) o.visible = false; });
  scene.background = new THREE.Color(background);
  scene.fog = null;
  const sq = 'e4';
  const centre = squareToPos(sq);
  const corner = battleCorners(centre, 1);   // Studio immer von Weiß aus (so sind die Videos gerendert)
  const show = (code, pos, yaw) => {
    const p = createPiece(code[0], code[1], sq);
    p.group.position.copy(pos);
    p.group.scale.setScalar(BATTLE.shrink);
    p.fig.root.rotation.y = yaw;
    p.group.traverse((o) => { o.userData.studio = true; o.visible = o.userData.outline ? false : o.visible; });
    p.group.visible = true;
    const a = p.fig.actions[p.fig.anim];
    a.time = 0;
    p.fig.mixer.update(0);
    return p;
  };
  const view = battleView(sq, 1);
  // Ausschnitt eines (gedachten) Vollbilds der Höhe full: Kantenlänge size, Mitte um up über der Bildmitte
  const cam = new THREE.PerspectiveCamera(camera.fov, 1, camera.near, camera.far);
  const full = size / region.frac;
  cam.setViewOffset(full, full, (full - size) / 2, (full - size) / 2 - region.up * full, size, size);
  cam.position.copy(view.pos);
  cam.lookAt(view.target);
  cam.updateMatrixWorld();
  front.position.copy(FRONT_OFFSET).applyQuaternion(cam.quaternion).add(cam.position);
  front.target.position.copy(view.target);
  front.target.updateMatrixWorld();
  renderer.setPixelRatio(1);
  renderer.setSize(size, size);
  return { cam, centre, corner, show };
}

// Studio-Standbilder: phase 'start': beide in ihren Ecken einander zugewandt; 'angreifer' bzw. 'opfer': nur diese
// Figur in ihrer Ecke (Vorlagen für getrennte Angriffs- und Sterbevideos); 'end': der Angreifer allein in der Mitte,
// Blick zur Ecke des Opfers. Liefert ein PNG als data-URL. Danach Seite neu laden.
// frac, up: eigener Videobereich (wie später in meta.json), sonst der gemeinsame aus BATTLE
function battleStudio({ attacker = 'wp', victim = 'bp', phase = 'start', size = 1024, background = 0x00ff00, frac, up,
    facing } = {}) {
  const { cam, centre, corner, show } = studioSetup(size, background, battleRegion({ frac, up }));
  const a = corner[attacker[0]];
  const v = corner[victim[0]];
  if (phase === 'start' || phase === 'angreifer') show(attacker, a, yawTowards(a, v));
  if (phase === 'start' || phase === 'opfer') show(victim, v, yawTowards(v, a));
  // facing 'home': Sieger in der Mitte mit Blick in seine Grundrichtung (Endbild = 3D-Figur nach dem Kampf)
  if (phase === 'end') show(attacker, centre, facing === 'home' ? BASE_YAW[attacker[0]] : yawTowards(a, v));
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/png');
}

// Studio-Bildfolge aus den Clips des Rigs (statt eines KI-Videos, oder als Steuervideo für control_video):
//   role 'angreifer': Figur attacker in ihrer Ecke, 'opfer': Figur victim in ihrer Ecke, Blick zum Gegner.
//   plan: Abschnitte { anim, dur (s, sonst Cliplänge), to: 'mitte' (während des Abschnitts dorthin rollen/gehen),
//         part (Anteil des Wegs, Standard 1) }.
//   depth: Tiefenbild statt Farbe (nah hell, fern dunkel, Hintergrund schwarz).
// battleStudioRig richtet ein und liefert die Bildzahl, battleStudioRigFrame(i) das PNG von Bild i.
let studioRig = null;
function battleStudioRig({ attacker = 'wr', victim = 'bp', role = 'angreifer', plan = [], fps = 24, frames = 121,
  size = 1024, background = 0x00ff00, depth = false } = {}) {
  const { cam, centre, corner, show } = studioSetup(size, depth ? 0x000000 : background);
  const a = corner[attacker[0]];
  const v = corner[victim[0]];
  const [code, pos, yaw] = role === 'angreifer' ? [attacker, a, yawTowards(a, v)] : [victim, v, yawTowards(v, a)];
  const p = show(code, pos, yaw);
  const clips = p.fig.model.clips;
  let t0 = 0;
  const segs = plan.map((s) => {
    const dur = s.dur ?? clips[s.anim].duration;
    const seg = { ...s, t0, dur };
    t0 += dur;
    return seg;
  });
  if (depth) {
    // Tiefe nur im Bereich der Figur spreizen (sonst ist alles fast gleich grau)
    const d = cam.position.distanceTo(centre);
    cam.near = d - 1.5;
    cam.far = d + 1.5;
    cam.updateProjectionMatrix();
    scene.overrideMaterial = new THREE.MeshDepthMaterial();
  }
  studioRig = { cam, p, segs, fps, from: pos.clone(), centre };
  return frames;
}

function battleStudioRigFrame(i) {
  const { cam, p, segs, fps, from, centre } = studioRig;
  const t = i / fps;
  const seg = segs.findLast((s) => t >= s.t0) ?? segs[0];
  const local = Math.min(t - seg.t0, seg.dur);
  // Position: Abschnitte mit to rollen/gehen gleichmäßig zur Mitte, danach bleibt die Figur dort
  // Abschnitt mit to geht vom Ende des vorigen Wegs bis part (Anteil des Wegs Ecke -> Mitte, Standard 1); ein Abschnitt
  // mit start (Anteil) beginnt dort statt in der Ecke (z. B. Ruhepunkt 0.3 -> Mitte)
  let at = from.clone();
  let begin = from.clone();
  for (const s of segs) {
    if (s.start != null && s.t0 === 0) at = begin = from.clone().lerp(centre, s.start);
    if (!s.to) continue;
    const end = from.clone().lerp(centre, s.part ?? 1);
    if (t >= s.t0 + s.dur) at = end;
    else if (t >= s.t0) at = begin.clone().lerp(end, (t - s.t0) / s.dur);
    begin = end;
  }
  p.group.position.copy(at);
  const clip = p.fig.model.clips[seg.anim];
  const action = p.fig.mixer.clipAction(clip);
  p.fig.mixer.stopAllAction();
  action.reset().play();
  action.time = seg.anim === 'Idle' || seg.anim === 'WalkInPlace' ? local % clip.duration : Math.min(local, clip.duration);
  p.fig.mixer.update(0);
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/png');
}

// ---------------------------------------------------------------------------
// Spiellogik
// ---------------------------------------------------------------------------

const game = new Chess();
let playerColor = 'w';
// Nur für Tests (chessApp.bothSides): beide Seiten selbst ziehen, ohne Computer, damit Kampfszenen beider Farben
// auslösbar sind; playerColor bleibt 'w' für die Kamera. Im Spiel nicht wählbar (Modus „Beide“ am 29.11. entfernt)
let hotseat = false;
let bothSidesTest = false;
const toMove = () => (hotseat ? game.turn() : playerColor);
let selected = null;
let busy = false;
let thinking = false;
let gameToken = 0;
let lastMove = null;
let flipped = false;

const worker = new Worker('/ai-worker.js', { type: 'module' });
let requestId = 0;
const pending = new Map();
worker.onmessage = (e) => {
  const cb = pending.get(e.data.id);
  pending.delete(e.data.id);
  cb?.(e.data.move);
};
function askEngine(fen, level) {
  return new Promise((resolve) => {
    const id = ++requestId;
    pending.set(id, resolve);
    worker.postMessage({ id, fen, level });
  });
}

function refreshMarks() {
  marks.clear();
  if (lastMove) {
    addMark(lastMove.from, 'last', 0.004);
    addMark(lastMove.to, 'last', 0.004);
  }
  if (game.inCheck()) {
    const king = game.findPiece({ type: 'k', color: game.turn() })[0];
    if (king) addMark(king, 'check', 0.006);
  }
  if (selected) {
    addMark(selected, 'selected', 0.007);
    for (const m of game.moves({ square: selected, verbose: true })) {
      addMark(m.to, m.captured ? 'ring' : 'dot', 0.008);
    }
  }
}

function resultText() {
  if (game.isCheckmate()) {
    if (hotseat) return `Schachmatt – ${game.turn() === 'w' ? 'Schwarz' : 'Weiß'} gewinnt.`;
    return game.turn() === playerColor ? 'Schachmatt – der Computer gewinnt.' : 'Schachmatt – du gewinnst!';
  }
  if (game.isStalemate()) return 'Patt – Remis.';
  if (game.isThreefoldRepetition()) return 'Remis durch dreifache Wiederholung.';
  if (game.isInsufficientMaterial()) return 'Remis – zu wenig Material.';
  if (game.isDraw()) return 'Remis (50-Züge-Regel).';
  return null;
}

function updateUI() {
  const result = resultText();
  statusEl.classList.toggle('over', !!result);
  if (result) statusEl.textContent = result;
  else if (thinking) statusEl.textContent = 'Computer denkt nach …';
  else if (busy) statusEl.textContent = hotseat ? 'Zug läuft …' : game.turn() === playerColor ? 'Computer zieht …' : 'Dein Zug läuft …';
  else if (hotseat) statusEl.textContent = `${game.turn() === 'w' ? 'Weiß' : 'Schwarz'} ist am Zug${game.inCheck() ? ' (Schach!)' : ''}.`;
  else if (game.turn() === playerColor) statusEl.textContent = game.inCheck() ? 'Schach! Du bist am Zug.' : 'Du bist am Zug.';
  else statusEl.textContent = 'Computer ist am Zug.';

  const history = game.history();
  movesEl.innerHTML = '';
  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${history[i]}</span>${history[i + 1] ? `<span>${history[i + 1]}</span>` : ''}`;
    movesEl.appendChild(li);
  }
  movesEl.scrollTop = movesEl.scrollHeight;
  undoBtn.disabled = busy || thinking || (hotseat ? !game.history().length : !game.history().some((_, i) => (i % 2 === 0) === (startTurn() === playerColor)));
  refreshMarks();
}

function startTurn() {
  // Farbe am Zug in der Ausgangsstellung (nach game.load kann das Schwarz sein)
  const n = game.history().length;
  return n % 2 === 0 ? game.turn() : game.turn() === 'w' ? 'b' : 'w';
}

async function playMove(moveInput) {
  const token = gameToken;
  const move = game.move(moveInput);
  lastMove = move;
  selected = null;
  busy = true;
  updateUI();
  await viewForMove();
  await animateMove(move);
  if (token !== gameToken) return;
  busy = false;
  controls.enabled = true;
  updateUI();
  if (!game.isGameOver() && game.turn() !== toMove()) await computerTurn();
}

async function computerTurn() {
  const token = gameToken;
  thinking = true;
  updateUI();
  const started = performance.now();
  const move = await askEngine(game.fen(), Number(levelSel.value));
  const elapsed = performance.now() - started;
  if (elapsed < MIN_THINK_MS) await wait(MIN_THINK_MS - elapsed);
  if (token !== gameToken) return;
  thinking = false;
  if (move) await playMove(move);
  else updateUI();
}

function choosePromotion() {
  const dlg = $('promotion');
  dlg.hidden = false;
  return new Promise((resolve) => {
    const onClick = (e) => {
      const piece = e.target.closest('button')?.dataset.piece;
      if (!piece) return;
      dlg.hidden = true;
      dlg.removeEventListener('click', onClick);
      resolve(piece);
    };
    dlg.addEventListener('click', onClick);
  });
}

async function onSquareClicked(sq) {
  if (busy || thinking || game.isGameOver() || game.turn() !== toMove() || !sq) return;
  const piece = game.get(sq);

  if (selected) {
    const legal = game.moves({ square: selected, verbose: true }).filter((m) => m.to === sq);
    if (legal.length) {
      let promotion;
      if (legal.some((m) => m.promotion)) {
        busy = true;
        promotion = await choosePromotion();
        busy = false;
      }
      await playMove({ from: selected, to: sq, promotion });
      return;
    }
  }
  selected = piece && piece.color === toMove() && sq !== selected ? sq : null;
  refreshMarks();
}

// Startansicht: fester Blickwinkel, Abstand so gewählt, dass die 64 Felder (ohne Rand)
// das Bild maximal ausfüllen. Die perspektivische Asymmetrie (hintere Reihe erscheint
// kleiner) wird per vertikalem Lens-Shift ausgeglichen, damit oben kein Platz verloren geht.
const HOME_ELEVATION = Math.atan2(10.5, 9.5);
const HOME_MARGIN = 0.96; // Anteil des Bildes, den das Brett höchstens einnimmt
// > 0 hält auch Figuren dieser Höhe auf der hinteren Reihe im Bild (Schnitzfiguren: König 1,9 Feldbreiten)
const setLook = PIECE_SET_LOOK[choice.figuren];
const HOME_TOP_HEIGHT = setLook.top ?? (setLook.height ? Math.max(...Object.values(setLook.height)) + 0.1 : 1.1);
const fitCam = new THREE.PerspectiveCamera();
const boardCorners = [[-4, -4, HOME_TOP_HEIGHT], [4, -4, HOME_TOP_HEIGHT], [-4, 4, 0], [4, 4, 0]]
  .map(([x, z, y]) => new THREE.Vector3(x, y, z));
let homeFit = { dist: 14, shift: 0 };
let atHome = true;

function projectBoard(dist) {
  fitCam.position.set(0, Math.sin(HOME_ELEVATION) * dist, Math.cos(HOME_ELEVATION) * dist);
  fitCam.lookAt(0, 0, 0);
  fitCam.updateMatrixWorld();
  let xMax = 0, yMin = Infinity, yMax = -Infinity;
  for (const c of boardCorners) {
    const v = c.clone().project(fitCam);
    xMax = Math.max(xMax, Math.abs(v.x));
    yMin = Math.min(yMin, v.y);
    yMax = Math.max(yMax, v.y);
  }
  return { xMax, yMin, yMax };
}

function computeHomeFit() {
  fitCam.fov = camera.fov;
  fitCam.aspect = camera.aspect;
  fitCam.near = camera.near;
  fitCam.far = camera.far;
  fitCam.updateProjectionMatrix();
  const fits = (b) => b.xMax <= HOME_MARGIN && b.yMax - b.yMin <= 2 * HOME_MARGIN;
  let lo = 4, hi = 60;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(projectBoard(mid))) hi = mid; else lo = mid;
  }
  const b = projectBoard(hi);
  // Oberkante des Bretts an die Oberkante des Bildes (mit gleichem Randanteil) schieben
  homeFit = { dist: hi, shift: HOME_MARGIN - b.yMax };
}

function applyLensShift(w, h) {
  // Positiver Offset verschiebt den Bildausschnitt nach unten, der Inhalt wandert nach oben
  camera.setViewOffset(w, h, 0, (battleShift ?? homeFit.shift) * h / 2, w, h);
}

// Sätze mit fixedView: vor dem Zug zurück in die Startansicht, Kamera bis zum Ende des Zugs sperren
async function viewForMove() {
  if (!PIECE_SET_LOOK[choice.figuren].fixedView) return;
  controls.enabled = false;
  // Nachlauf (Dämpfung) eines Drehens verwerfen: update() ohne Dämpfung leert ihn, die Position bleibt
  const pos = camera.position.clone();
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = true;
  camera.position.copy(pos);
  // ein Klick auf ein Feld meldet sich bei den Controls auch als Drehen (atHome false), daher die Lage vergleichen
  if (camera.position.distanceTo(homeView().pos) > 1e-3) await cameraHome();
  else atHome = true;
}

function cameraHome(animated = true) {
  const side = viewSide();
  // Beschriftung zum Betrachter drehen
  for (const l of labels) l.rotation.z = side > 0 ? 0 : Math.PI;
  atHome = true;
  const d = homeFit.dist;
  const target = new THREE.Vector3(0, Math.sin(HOME_ELEVATION) * d, Math.cos(HOME_ELEVATION) * d * side);
  if (!animated) { camera.position.copy(target); return Promise.resolve(); }
  const from = camera.position.clone();
  const r0 = Math.hypot(from.x, from.z);
  const a0 = Math.atan2(from.x, from.z);
  const a1 = Math.atan2(target.x, target.z);
  const r1 = Math.hypot(target.x, target.z);
  return tween(0.9, (t) => {
    const a = angleLerp(a0, a1, t);
    const r = r0 + (r1 - r0) * t;
    camera.position.set(Math.sin(a) * r, from.y + (target.y - from.y) * t, Math.cos(a) * r);
  });
}

/** Neues Spiel aus der Grundstellung, einer FEN oder (nach dem Neuladen) einer gespeicherten Partie als PGN. */
function newGame(fen, restore) {
  gameToken++;
  pending.clear();
  thinking = false;
  busy = false;
  selected = null;
  lastMove = null;
  flipped = restore?.flipped ?? false;
  hotseat = bothSidesTest;
  playerColor = hotseat ? 'w' : colorSel.value || 'w';
  game.reset();
  if (restore?.pgn) {
    try { game.loadPgn(restore.pgn); } catch { game.reset(); }
    lastMove = game.history({ verbose: true }).at(-1) || null;
  } else if (fen) {
    game.load(fen);
  }
  for (const tw of tweens) tw.resolve();
  tweens.clear();
  // abgebrochene Kampfszene
  battleGate?.();
  stopSounds();
  battleShift = null;
  battlePhase = null;
  setBattleScale(1);
  hideBattle();
  controls.target.set(0, 0, 0);
  controls.enabled = true;
  if (renderer.domElement.clientWidth) applyLensShift(renderer.domElement.clientWidth, renderer.domElement.clientHeight);
  syncPieces();
  cameraHome(!restore);
  updateUI();
  if (!game.isGameOver() && game.turn() !== toMove()) computerTurn();
}

function undo() {
  if (busy || thinking || !game.history().length) return;
  game.undo();
  while (game.history().length && game.turn() !== toMove()) game.undo();
  if (game.turn() !== toMove()) {
    // Stellung, in der der Computer anfängt – nicht weiter zurück
    const moves = game.history({ verbose: true });
    lastMove = moves[moves.length - 1] || null;
    syncPieces();
    updateUI();
    computerTurn();
    return;
  }
  const moves = game.history({ verbose: true });
  lastMove = moves[moves.length - 1] || null;
  selected = null;
  syncPieces();
  updateUI();
}

// ---------------------------------------------------------------------------
// Eingabe
// ---------------------------------------------------------------------------

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;

/** Feld unter dem Mauszeiger: nur die Brettebene zählt (die Figuren selbst fangen keine Klicks). */
function squareAtEvent(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const point = raycaster.ray.intersectPlane(ground, new THREE.Vector3());
  return point ? posToSquare(point.x, point.z) : null;
}

renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt) return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved < 6) onSquareClicked(squareAtEvent(e));
});

$('newGame').addEventListener('click', () => newGame());
undoBtn.addEventListener('click', undo);
$('flip').addEventListener('click', () => { flipped = !flipped; cameraHome(); });
colorSel.addEventListener('change', () => newGame());

const infoDlg = $('info');
$('infoBtn').addEventListener('click', () => { infoDlg.hidden = false; });
$('infoClose').addEventListener('click', () => { infoDlg.hidden = true; });
infoDlg.addEventListener('click', (e) => { if (e.target === infoDlg) infoDlg.hidden = true; });
// Lizenztexte erst beim Aufklappen laden
for (const d of infoDlg.querySelectorAll('details[data-license]')) {
  d.addEventListener('toggle', async () => {
    const pre = d.querySelector('pre');
    if (!d.open || pre.textContent) return;
    try {
      pre.textContent = await (await fetch(d.dataset.license)).text();
    } catch {
      pre.textContent = 'Lizenztext konnte nicht geladen werden.';
    }
  });
}
toonBox.checked = settings.toon;
toonBox.addEventListener('change', () => {
  settings.toon = toonBox.checked;
  saveSettings();
  for (const p of livePieces) applyPieceStyle(p);
});
// Material je Farbe: nur für Sätze, die es erlauben (Staunton)
$('pieceMaterials').hidden = !PIECE_SET_LOOK[choice.figuren].materials;
for (const [id, color] of [['materialWhite', 'w'], ['materialBlack', 'b']]) {
  const sel = $(id);
  for (const [k, label] of Object.entries(PIECE_MATERIALS[color])) sel.add(new Option(label, k));
  sel.value = PIECE_MATERIALS[color][settings.material?.[color]] ? settings.material[color] : 'holz';
  sel.addEventListener('change', () => {
    settings.material = { ...settings.material, [color]: sel.value };
    saveSettings();
    for (const p of livePieces) if (p.color === color) applyPieceMaterial(p);
  });
}
const aoBox = $('ao');
aoBox.checked = settings.ao;
aoBox.addEventListener('change', () => {
  settings.ao = aoBox.checked;
  saveSettings();
});
renderInfoBox.checked = settings.renderInfo;
statsEl.hidden = !settings.renderInfo;
soundBox.checked = settings.sound;
soundBox.addEventListener('change', () => {
  settings.sound = soundBox.checked;
  saveSettings();
  if (!settings.sound) {
    stopSounds();
    for (const p of livePieces) if (audio) stopRoll(p);
  }
});

renderInfoBox.addEventListener('change', () => {
  settings.renderInfo = renderInfoBox.checked;
  saveSettings();
  statsEl.hidden = !settings.renderInfo;
});

function applyLight() {
  for (const [g, list] of Object.entries(GROUPS)) {
    for (const [obj, base, prop = 'intensity'] of list) obj[prop] = base * light[g];
  }
  boardMaterial.color.setScalar(BOARD_LIGHT * light.board);
  for (const m of toyBoardMats) m.color.copy(m.userData.baseColor).multiplyScalar(light.board);
  for (const p of livePieces) applyPieceLight(p);
  for (const [id, prop] of SLIDERS) $(id + 'Val').textContent = `${Math.round(light[prop] * 100)} %`;
  try { localStorage.setItem(LIGHT_KEY, JSON.stringify(light)); } catch { /* egal */ }
}
for (const [id, prop] of SLIDERS) {
  const el = $(id);
  el.value = light[prop];
  el.addEventListener('input', () => { light[prop] = Number(el.value); applyLight(); });
}

// Einstellungen auf Standard: gespeicherte Schalter, Materialien und Licht löschen und neu laden (wie beim Wechsel
// des Satzes bleibt die laufende Partie erhalten); Figurensatz und Brett bleiben
$('resetSettings').addEventListener('click', () => {
  try {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(LIGHT_KEY);
    sessionStorage.setItem(GAME_KEY, JSON.stringify({ pgn: game.pgn(), color: colorSel.value, level: levelSel.value, flipped }));
  } catch { /* egal */ }
  location.reload();
});

// Brett und Figurensatz: Wechsel lädt die Seite neu (nur die gewählten Modelle werden geladen); die laufende
// Partie wird vorher gespeichert und danach wiederhergestellt
for (const [id, sets, prop] of [['boardSet', BOARD_SETS, 'brett'], ['pieceSet', PIECE_SETS, 'figuren']]) {
  const sel = $(id);
  for (const [k, label] of Object.entries(sets)) sel.add(new Option(label, k));
  sel.value = choice[prop];
  sel.addEventListener('change', () => {
    choice[prop] = sel.value;
    try {
      localStorage.setItem(SET_KEY, JSON.stringify(choice));
      sessionStorage.setItem(GAME_KEY, JSON.stringify({ pgn: game.pgn(), color: colorSel.value, level: levelSel.value, flipped }));
    } catch { /* egal */ }
    // Testparameter (?brett, ?figurensatz) entfernen, sonst überschreiben sie die neue Auswahl
    const q = new URLSearchParams(location.search);
    q.delete('brett');
    q.delete('figurensatz');
    location.search = q.toString();
  });
}

// ---------------------------------------------------------------------------
// Render-Schleife
// ---------------------------------------------------------------------------

function resize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  const pr = renderer.getPixelRatio();
  gtao.setSize(Math.round(w * pr * ao.res), Math.round(h * pr * ao.res));
  camera.aspect = w / h;
  computeHomeFit();
  applyLensShift(w, h);
  if (battleShown) layoutBattle();
  if (atHome && !battlePhase) cameraHome(false);
}
controls.addEventListener('start', () => { atHome = false; });
window.addEventListener('resize', resize);
resize();

// FPS werden über ein halbsekündiges Fenster gemittelt
let fps = 0;
let fpsFrames = 0;
let fpsStart = performance.now();
function updateStats() {
  fpsFrames++;
  const now = performance.now();
  if (now - fpsStart < 500) return;
  fps = fpsFrames * 1000 / (now - fpsStart);
  fpsFrames = 0;
  fpsStart = now;
  if (settings.renderInfo) statsEl.textContent = `${fps.toFixed(0)} FPS`;
}

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  updateTweens(dt);
  for (const p of livePieces) {
    p.fig.update(dt);
    for (const e of p.fig.takeEvents()) pieceSound(p, e);
  }
  controls.update();
  // Frontlicht wandert mit der Kamera
  front.position.copy(FRONT_OFFSET).applyQuaternion(camera.quaternion).add(camera.position);
  front.target.position.copy(controls.target);
  if (settings.ao) composer.render(); else renderer.render(scene, camera);
  if (battleShown) renderBattleVideo();
  updateStats();
});

// ---------------------------------------------------------------------------
// Testschnittstelle (für Playwright)
// ---------------------------------------------------------------------------

window.chessApp = {
  fen: () => game.fen(),
  history: () => game.history(),
  isIdle: () => !busy && !thinking && tweens.size === 0 && [...livePieces].every((p) => !p.fig.walk),
  playerColor: () => playerColor,
  // Aussehen der Figur auf einem Feld (Modellfarbe: w = weiße/blaue Modelle)
  lookAt: (sq) => pieces.get(sq)?.look ?? null,
  squarePos: (sq) => squareToPos(sq).toArray(),
  newGame: (fen, pgn) => newGame(fen, pgn ? { pgn } : undefined),
  pieceAt: (sq) => {
    const p = pieces.get(sq);
    return p ? p.color + p.type : null;
  },
  pieceCount: () => pieces.size,
  // laufende Animation der Figur, die auf dem Feld steht oder gerade dorthin unterwegs ist
  anim: (sq) => {
    const goal = (p) => p.fig.walk && posToSquare(p.fig.walk.segs.at(-1).to.x, p.fig.walk.segs.at(-1).to.z);
    return (pieces.get(sq) ?? [...livePieces].find((p) => goal(p) === sq))?.fig.anim ?? null;
  },
  sets: () => ({ ...choice }),
  // Umgebung justieren (Kalibrierung): Helligkeitsbasis und Drehung um die senkrechte Achse
  // alle 64 Felder schachbrettartig markieren (Prüfen, ob die Markierungen auf den Feldern des Brettbilds sitzen)
  markAll() { for (let i = 0; i < 64; i++) if ((i + (i >> 3)) % 2 === 0) addMark(FILES[i % 8] + ((i >> 3) + 1), 'last', 0.004); },
  // Umgebungsverdeckung justieren (Vergleich): res, radius, thickness, blend
  setAO(v) {
    Object.assign(ao, v);
    gtao.updateGtaoMaterial({ radius: ao.radius, thickness: ao.thickness });
    gtao.blendIntensity = ao.blend;
    resize();
  },
  setEnv(base, rot) { if (base !== undefined) GROUPS.ambient[0][1] = base; if (rot !== undefined) scene.environmentRotation.y = rot; applyLight(); },
  setLight(v) { Object.assign(light, v); for (const [id, p] of SLIDERS) $(id).value = light[p]; applyLight(); },
  toon: () => settings.toon,
  // Kamera auf eine feste Ansicht stellen (Bilder für die README)
  setView(pos, target) {
    atHome = false;
    camera.position.set(...pos);
    controls.target.set(...target);
    controls.update();
  },
  // Lage einer Figur in der aktuellen Animationsphase (Feldbreiten, relativ zur Feldmitte; z > 0 = Richtung Weiß):
  // tiefster Punkt, Umriss und Schwerpunkt der Punkte bis 3 % der Höhe über dem tiefsten (Sohlen, Saum)
  pieceBounds(sq, raw = false) {
    const p = pieces.get(sq);
    if (!p) return null;
    p.group.updateMatrixWorld(true);
    const c = squareToPos(sq);
    const pts = [];
    const v = new THREE.Vector3();
    p.group.traverse((o) => {
      if (!o.isSkinnedMesh && !o.isMesh) return;
      if (o.userData.outline) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 2) {
        o.getVertexPosition(i, v);
        v.applyMatrix4(o.matrixWorld);
        pts.push([v.x - c.x, v.y, v.z - c.z]);
      }
    });
    if (raw) return pts;
    const ext = (k, f) => f(...pts.map((q) => q[k]));
    const y0 = ext(1, Math.min);
    const h = ext(1, Math.max) - y0;
    const low = pts.filter((q) => q[1] < y0 + 0.03 * h);
    const mean = (arr, k) => arr.reduce((a, q) => a + q[k], 0) / arr.length;
    return { minY: y0, height: h, x: [ext(0, Math.min), ext(0, Math.max)], z: [ext(2, Math.min), ext(2, Math.max)],
      lowX: [Math.min(...low.map((q) => q[0])), Math.max(...low.map((q) => q[0]))],
      lowZ: [Math.min(...low.map((q) => q[2])), Math.max(...low.map((q) => q[2]))],
      lowMean: [mean(low, 0), mean(low, 2)], all: [mean(pts, 0), mean(pts, 2)] };
  },
  // Kamera: gesperrt (während eines Zugs bei fixedView), in der Startansicht, Position
  camera: () => ({ locked: !controls.enabled, home: atHome, pos: camera.position.toArray() }),
  fps: () => fps,
  battleStudio,
  battleStudioRig,
  battleStudioRigFrame,
  // Schrittgeräusche: Aufsetzpunkte je Modell (s im Gangzyklus) und gezählte Ereignisse
  walkSteps: () => Object.fromEntries(Object.entries(templates).map(([k, m]) => [k, m.steps])),
  // natürliches Lauftempo je Figur (Feldbreiten/s aus dem Gangclip) und tatsächliches (Test)
  walkSpeeds: () => Object.fromEntries([...livePieces].map((p) => [p.color + p.type,
    { natural: p.fig.naturalSpeed?.(), speed: p.fig.walkSpeed?.() }])),
  walkEvents: () => ({ ...walkEvents }),
  walkRolling: () => [...livePieces].filter((p) => p.roll).length,
  battleStepping: (on) => { battleStepping = on; },
  battleContinue: () => battleGate?.(),
  // Test: beide Seiten selbst ziehen (kein Computer), startet ein neues Spiel
  bothSides: (on) => { bothSidesTest = on; newGame(); },
  // Lage des Videobereichs (CSS-Pixel im Spielbild) für meta, z. B. { frac, up } eines Videos mit eigenem Ausschnitt
  battleRect: (meta) => battleRect(meta, renderer.domElement.clientWidth, renderer.domElement.clientHeight),
  // Test/Doku: bestimmtes Bild der laufenden Kampfszene zeigen (während sie am Haltepunkt 'video' wartet)
  battleDrawFrame: (i) => currentBattle && drawFrame(currentBattle, Math.min(i, currentBattle.count - 1)),
  battleState: () => ({ phase: battlePhase, frame: battleFrame, loading: battleLoading, pose: battlePose,
    segment: currentBattle?.segment?.(battleFrame), sounds: battleVoices.length, cached: battleFrames.size,
    winner: battleWinner?.group.position.toArray(),
    // Lage und Blickrichtung (Gier) der beiden Kämpfer, für den Ablauf des Anlaufs
    fighters: [battleWinner, battleVictim].map((p) => p && { pos: p.group.position.toArray(), yaw: p.fig.root.rotation.y,
      walking: !!p.fig.walk }),
    camera: camera.position.toArray(),
    opacity: battleQuad.material.opacity,
    shadow: sun.shadow.intensity,   // Schattenstärke (blendet mit der Kamerafahrt aus und wieder ein)
    live: livePieces.size,   // Figuren in der Szene (das Opfer verschwindet erst nach der Überblendung)
    front: [...livePieces].filter((p) => p.group.layers.isEnabled(FRONT_LAYER)).map((p) => p.square), canvas: battleShown ? (() => {
    // Lage des Videos in Bildschirmkoordinaten wie getBoundingClientRect (früher ein eigenes Element)
    const s = renderer.domElement.getBoundingClientRect();
    const r = battleShown.rect;
    return { left: s.left + r.left, top: s.top + r.top, width: r.width, height: r.height, x: s.left + r.left,
      y: s.top + r.top, right: s.left + r.left + r.width, bottom: s.top + r.top + r.height };
  })() : null, scene: renderer.domElement.getBoundingClientRect().toJSON() }),
  // Bildschirmkoordinaten (CSS-Pixel) eines Feldmittelpunkts, optional in einer Höhe darüber
  squareToScreen: (sq, height = 0) => {
    const v = squareToPos(sq).setY(height).project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
  },
  // Feld, das ein Klick an dieser Bildschirmstelle treffen würde (gleiche Logik wie beim echten Klick)
  squareAtScreen: (x, y) => squareAtEvent({ clientX: x, clientY: y }),
};

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

/** Ersetzt die Studio-Umgebung durch das gerenderte Zimmer. */
async function loadEnvironment() {
  if (new URLSearchParams(location.search).get('umgebung') === 'studio') return;
  const tex = await new HDRLoader().loadAsync(ENV_HDR);
  const gen = new THREE.PMREMGenerator(renderer);
  scene.environment = gen.fromEquirectangular(tex).texture;
  tex.dispose();
  gen.dispose();
  scene.environmentRotation.y = ENV_ROTATION;
  GROUPS.ambient[0][1] = ENV_HDR_INTENSITY;
}

const [boardTex] = await Promise.all([
  choice.brett === 'schnitz' ? new THREE.TextureLoader().loadAsync('assets/board/brett_klassisch.png') : null,
  loadModels(),
  loadEnvironment(),
]);
if (choice.brett === 'tiere') buildToyBoard(); else buildBoard(boardTex);
// Nebel in Hintergrundfarbe: der Rand des Tisches verschwindet in der Ferne
scene.fog = new THREE.Fog(scene.background, 30, 60);
applyLight();

let restore = null;
try {
  restore = JSON.parse(sessionStorage.getItem(GAME_KEY));
  sessionStorage.removeItem(GAME_KEY);
} catch { /* egal */ }
if (restore) {
  colorSel.value = restore.color;
  levelSel.value = restore.level;
}
cameraHome(false);
newGame(undefined, restore);
$('loading').classList.add('done');
document.body.dataset.ready = '1';
