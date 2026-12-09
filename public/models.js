// Echte 3D-Figuren (geriggte GLB mit eigenen Animationen): root, anim, walk, play(), walkTo(), walkPath(), update().
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const FADE = 0.3;   // s Überblendung zwischen Animationen
// Lauftempo: konstant, unabhängig von der Weglänge (lange Wege dauern länger). Figuren mit langsamerem Gang laufen
// so schnell, ihr Gangclip wird im selben Verhältnis schneller abgespielt (die Füße bleiben am Boden)
const WALK_SPEED = 1.6;   // Feldbreiten/s mindestens
// Drehen: konstante Drehgeschwindigkeit, die Dauer ergibt sich aus dem Winkel (45° bei 30 Bildern/s in gut 5 Bildern).
// Größere Richtungswechsel dreht die Figur zuerst auf der Stelle und läuft erst danach los (kein Seitwärtslaufen)
const TURN_SPEED = 4.5;   // rad/s
const TURN_IN_PLACE = 0.2;   // rad: ab diesem Winkel erst auf der Stelle drehen, kleinere Abweichungen im Laufen

/** Kleinster Winkel von b nach a (rad, -π..π). */
function angleDiff(a, b) {
  return ((a - b + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
}

/** Lädt ein Modell einmal; Figuren daraus teilen sich Geometrie und Textur. */
export async function loadModel(url) {
  const gltf = await loader.loadAsync(url);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const height = box.max.y - box.min.y;
  // Schrittlänge (Hüftweg pro Gangzyklus): die Schnitzfiguren bringen sie als Eigenschaft "stride" (in Figurenhöhen)
  // am Skelett-Knoten mit (tools/anim_figur.py); sonst aus der Vorwärtsbewegung eines Clips "Walk" mit Root Motion
  let given = 0;
  gltf.scene.traverse((o) => { if (o.userData?.stride) given = o.userData.stride; });
  const walk = gltf.animations.find((c) => c.name === 'Walk');
  // Gangzyklus: der Clip, der beim Laufen gespielt wird (Tierfiguren haben nur "Walk", auf der Stelle)
  const gait = gltf.animations.find((c) => c.name === 'WalkInPlace') || walk;
  let stride = 0.5 * height;
  const hips = walk?.tracks.find((t) => /Hips\.position$/.test(t.name));
  if (given) {
    stride = given * height;
  } else if (hips) {
    const v = hips.values;
    const n = v.length / 3;
    stride = Math.hypot(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 2] - v[2]);
  }
  return {
    steps: footfalls(gltf.scene, gait),
    scene: gltf.scene,
    clips: Object.fromEntries(gltf.animations.map((c) => [c.name, c])),
    height,
    // Fußpunkt: Mitte unten. Die geriggten Schnitzfiguren stehen schon bei 0; ungeriggte Modelle haben den Ursprung oft
    // in der Mitte und würden sonst zur Hälfte im Brett stecken
    foot: new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2),
    stride,
    cycle: gait ? gait.duration : 1,
  };
}

/**
 * Zeitpunkte im Gangzyklus, an denen ein Fuß aufsetzt (für Schrittgeräusche): der Clip wird einmal abgetastet, ein
 * Schritt ist der Moment, in dem ein Fußknochen von oben unter 20 % seines Hubs sinkt. Füße: Foot.L/R
 * (tools/rig_figur.py), foot.L/R (Zweibeiner der Tierfiguren) oder die Unterschenkel leg_lo.FL/FR/BL/BR der Vierbeiner.
 * Fast gleichzeitige Tritte (Trab: diagonale Beine) zählen als einer. Ohne Füße (Räder, Schnecke, starr) null.
 */
const FEET = [['Foot.L', 'Foot.R'], ['foot.L', 'foot.R'], ['leg_lo.FL', 'leg_lo.FR', 'leg_lo.BL', 'leg_lo.BR']];
function footfalls(scene, clip) {
  if (!clip) return null;
  const obj = SkeletonUtils.clone(scene);
  // GLTFLoader entfernt Punkte aus Knotennamen (Foot.L -> FootL)
  const find = (n) => obj.getObjectByName(n) || obj.getObjectByName(n.replace('.', ''));
  const feet = FEET.map((names) => names.map(find)).find((f) => f.every(Boolean));
  if (!feet) return null;
  const mixer = new THREE.AnimationMixer(obj);
  const action = mixer.clipAction(clip);
  action.play();
  const N = 120;
  const ys = feet.map(() => []);
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    action.time = clip.duration * i / N;
    mixer.update(0);
    obj.updateMatrixWorld(true);
    feet.forEach((f, k) => ys[k].push(f.getWorldPosition(v).y));
  }
  const times = [];
  for (const y of ys) {
    const lo = Math.min(...y);
    const hi = Math.max(...y);
    if (hi - lo < 1e-4) continue;
    const thr = lo + 0.2 * (hi - lo);
    for (let i = 0; i < N; i++) {
      if (y[(i + N - 1) % N] >= thr && y[i] < thr) times.push(clip.duration * i / N);
    }
  }
  times.sort((a, b) => a - b);
  const merged = times.filter((t, i) => i === 0 || t - times[i - 1] > clip.duration * 0.06);
  return merged.length ? merged : null;
}

export class ModelFigure {
  /**
   * @param model   Ergebnis von loadModel
   * @param height  Höhe der Figur in Feldbreiten
   * @param tint    Farbe, mit der die Textur multipliziert wird (Weiß: 0xffffff, Schwarz: dunkles Holz)
   * @param facing  Blickrichtung im Stand als Winkel um die senkrechte Achse (0 = zur Kamera, +Z)
   * @param sink    Anteil der Höhe, um den die Figur ins Brett eingesenkt wird
   * @param pure    Material des Modells unverändert lassen (keine Tönung, Metall/Rauheit wie geliefert)
   */
  constructor(model, height, tint, facing, sink = 0, pure = false) {
    this.pure = pure;
    this.model = model;
    this.height = height;
    this.root = new THREE.Group();
    const obj = SkeletonUtils.clone(model.scene);
    const s = height / model.height;
    obj.scale.setScalar(s);
    this.scale = s;
    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;   // Skinning verschiebt die Geometrie; Kasten der Ruhepose wäre falsch
        if (pure) return;
        o.material = o.material.clone();
        o.material.color.set(tint);
        // geschnitztes Holz/Elfenbein: kein Metall (image_to_3d liefert oft Metallanteile -> Kupferglanz), seidenmatt
        o.material.metalness = 0;
        o.material.metalnessMap = null;
        o.material.roughness = 0.75;
        o.material.roughnessMap = null;
        o.material.envMapIntensity = 0.6;
      }
    });
    // sink: Anteil der Höhe, den die Figur ins Brett einsinkt (versteckt z. B. Schuhe unter einem langen Gewand)
    obj.position.copy(model.foot).multiplyScalar(-s);
    obj.position.y -= sink * height;
    // eigene Drehung des Modells (offset.yaw) um die Senkrechte durch den Fußpunkt
    if (model.yaw) {
      obj.rotation.y = model.yaw;
      obj.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), model.yaw);
    }
    this.root.add(obj);
    this.obj = obj;
    this.objY = obj.position.y;
    this.homeFacing = facing;
    this.root.rotation.y = facing;
    this.mixer = new THREE.AnimationMixer(obj);
    this.actions = {};
    this.anim = null;
    this.walk = null;
    this.speedScale = 1;
    // Ereignisse für Geräusche, abgeholt mit takeEvents(): 'start' und 'end' eines Weges, 'step' beim Aufsetzen
    this.events = [];
    this.gaitTime = null;
    this.settlers = [];   // warten auf settle(): Weg zu Ende und in Grundrichtung gedreht
    this.endPose = null;  // Überblendzeit: am Wegende statt Idle in die Studio-Pose (Kampf, während der letzten Drehung)
    this.poseTime = null; // Sekunden seit Beginn der Überblendung in die Studio-Pose
    this.poseWaiters = [];
    this.play('Idle', { randomStart: true });
  }

  /** Spielt einen Clip und blendet weich vom vorigen über. Kurznamen 'idle' und 'walk' gehen auch. */
  play(name, { randomStart = false, speed = 1, fade = FADE } = {}) {
    let clipName = { idle: 'Idle', walk: 'WalkInPlace' }[name] || name;
    if (!this.model.clips[clipName] && clipName === 'WalkInPlace') clipName = 'Walk';   // Pferd: Gang auf der Stelle heißt Walk
    const clip = this.model.clips[clipName];
    if (!clip || this.anim === clipName) return;
    const next = this.actions[clipName] ||= this.mixer.clipAction(clip);
    next.reset();
    next.timeScale = speed;
    if (randomStart) next.time = Math.random() * clip.duration;
    next.play();
    const prev = this.anim && this.actions[this.anim];
    if (prev) next.crossFadeFrom(prev, fade, false);
    this.anim = clipName;
  }

  /**
   * Weich in die Studio-Pose überblenden: Idle bei Zeit 0, angehalten (so rendert battleStudio die Vorlagen der
   * Kampfvideos). Danach sieht die 3D-Figur genau wie das erste bzw. letzte Videobild aus, kein Sprung beim Schnitt.
   * play('idle') danach läuft wieder ab Zeit 0 weiter, also ebenfalls ohne Sprung.
   */
  studioPose(fade = FADE) {
    const clip = this.model.clips.Idle;
    this.poseTime = 0;
    if (!clip) { this.poseTime = Infinity; return; }
    const pose = this.actions.IdlePose ||= this.mixer.clipAction(clip.clone());
    pose.reset();
    pose.play();
    pose.paused = true;
    const prev = this.anim && this.actions[this.anim];
    if (prev && prev !== pose) pose.crossFadeFrom(prev, fade, false);
    this.anim = 'IdlePose';
  }

  /** Erfüllt sich, sobald die Figur seit mindestens seconds in der Studio-Pose überblendet (bzw. dort steht). */
  poseReady(seconds) {
    if (this.anim === 'IdlePose' && this.poseTime >= seconds) return Promise.resolve();
    return new Promise((resolve) => this.poseWaiters.push({ seconds, resolve }));
  }

  /** Läuft geradeaus zum Ziel. */
  walkTo(target) {
    return this.walkPath([target]);
  }

  /** Natürliches Lauftempo in Feldbreiten/s: aus der Schrittlänge des Walk-Clips, oder fest (Tiere laufen auf der Stelle). */
  naturalSpeed() {
    return this.model.walkSpeed ?? this.model.stride * this.scale / this.model.cycle;
  }

  /** Abschnitte des Weges ab der aktuellen Position, je mit Dauer (Hüpfen: ein Abschnitt aus ganzen Sprüngen). */
  segments(points) {
    const pts = [this.root.position.clone(), ...points.map((p) => p.clone())];
    const hop = this.model.hop;
    if (hop) {
      const from = pts[0];
      const to = pts[pts.length - 1];
      const hops = Math.max(1, Math.round(from.distanceTo(to) * hop.perSquare));
      return { segs: [{ from, to, duration: hops * hop.time }], hops };
    }
    const natural = this.naturalSpeed();
    const speed = this.walkSpeed();
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
      const len = pts[i - 1].distanceTo(pts[i]);
      if (len > 1e-6) segs.push({ from: pts[i - 1], to: pts[i], duration: len / speed });
    }
    return { segs, hops: 0, pace: speed / natural };
  }

  /** Tatsächliches Lauftempo in Feldbreiten/s (konstant, mindestens WALK_SPEED). */
  walkSpeed() {
    return Math.max(WALK_SPEED, this.naturalSpeed());
  }

  /** Blickrichtung (Gier) entlang eines Wegabschnitts. */
  static segYaw(seg) {
    return Math.atan2(seg.to.x - seg.from.x, seg.to.z - seg.from.z);
  }

  /** Dauer des Weges in Sekunden samt Drehungen auf der Stelle (für das Timing beim Schlagen). */
  travelTime(points) {
    const { segs } = this.segments(points);
    let yaw = this.root.rotation.y;
    let t = 0;
    for (const s of segs) {
      if (!this.model.rigid) {
        const d = Math.abs(angleDiff(ModelFigure.segYaw(s), yaw));
        if (d > TURN_IN_PLACE) t += d / TURN_SPEED;
        yaw = ModelFigure.segYaw(s);
      }
      t += s.duration;
    }
    return t;
  }

  /** Läuft die Punkte nacheinander ab; dreht sich unterwegs weich in Laufrichtung und am Ende zurück. */
  walkPath(points) {
    return new Promise((done) => {
      const { segs, hops, pace } = this.segments(points);
      if (!segs.length) { done(); return; }
      this.walk = { segs, i: 0, t: 0, hops, pace, done, turning: false };
      this.events.push('start');
      this.gaitTime = null;
      this.hopPhase = null;
      this.beginSegment();
    });
  }

  // Wegabschnitt beginnen: weicht die Laufrichtung deutlich ab, erst auf der Stelle drehen (im Stand), sonst gehen
  beginSegment() {
    const w = this.walk;
    const d = Math.abs(angleDiff(ModelFigure.segYaw(w.segs[w.i]), this.root.rotation.y));
    w.turning = !this.model.rigid && d > TURN_IN_PLACE;
    if (w.turning) this.play('idle', { fade: 0.15 });
    else this.startGait();
  }

  startGait() {
    const w = this.walk;
    if (w.hops) {
      // Hüpfen: ganze Sprünge, der Clip wird auf die Sprungdauer gestreckt und beginnt mit dem ersten Absprung
      this.play('walk', { speed: this.model.cycle / this.model.hop.time, fade: 0.05 });   // kurz überblenden, sonst fehlt der erste Sprung
    } else {
      this.play('walk', { fade: 0.15 });
      if (this.actions[this.anim]) this.actions[this.anim].timeScale = w.pace;
    }
  }

  /** Erfüllt sich, sobald die Figur steht und fertig in ihre Grundrichtung (homeFacing) gedreht ist. */
  settle() {
    return new Promise((resolve) => this.settlers.push(resolve));
  }

  /** Seit dem letzten Aufruf angefallene Ereignisse ('start', 'step', 'end'). */
  takeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // Schritt melden, wenn die Zeit des Gangclips seit dem letzten Bild über einen Aufsetzpunkt gelaufen ist; beim Hüpfen
  // bei jeder Landung (Ende der Flugphase hop.air)
  detectSteps() {
    const w = this.walk;
    if (w?.hops) {
      const seg = w.segs[w.i];
      const land = this.model.hop.air[1];
      const h = Math.min(w.t / seg.duration, 1) * w.hops;
      const p = this.hopPhase ?? 0;
      this.hopPhase = h;
      if (Math.floor(p - land) < Math.floor(h - land)) this.events.push('step');
      return;
    }
    this.hopPhase = null;
    const steps = this.model.steps;
    const a = this.walk && !this.walk.hops && steps && this.actions[this.anim];
    if (!a || !/^Walk/.test(this.anim)) { this.gaitTime = null; return; }
    const t = a.time;
    const p = this.gaitTime;
    this.gaitTime = t;
    if (p === null) return;
    if (steps.some((s) => (t >= p ? s > p && s <= t : s > p || s <= t))) this.events.push('step');
  }

  update(dt) {
    this.mixer.update(dt);
    if (this.anim === 'IdlePose' && this.poseTime !== null) {
      this.poseTime += dt;
      this.poseWaiters = this.poseWaiters.filter((w) => (this.poseTime >= w.seconds ? (w.resolve(), false) : true));
    }
    this.detectSteps();
    const w = this.walk;
    // Blickrichtung: unterwegs in Laufrichtung, sonst die Grundrichtung; weich nachgeführt. Starre Figuren
    // (gedrechselt) drehen sich nie, sie gleiten in Grundrichtung (Drehen sieht bei Turm und Co. seltsam aus)
    let yaw = this.homeFacing;
    if (w && !this.model.rigid) yaw = ModelFigure.segYaw(w.segs[w.i]);
    const diff = angleDiff(yaw, this.root.rotation.y);
    const step = TURN_SPEED * dt;
    this.root.rotation.y += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
    if (!w) {
      if (this.settlers.length && Math.abs(diff) <= step) this.settlers.splice(0).forEach((r) => r());
      return;
    }
    if (w.turning) {
      // erst weiter, wenn die Drehung auf der Stelle fertig ist
      if (Math.abs(diff) > step) return;
      w.turning = false;
      this.startGait();
      return;
    }
    w.t += dt;
    const seg = w.segs[w.i];
    let k = Math.min(w.t / seg.duration, 1);
    if (w.hops) {
      // Vorwärts nur zwischen Absprung und Landung jedes Sprungs, dazwischen steht der Hase
      const [up, down] = this.model.hop.air;
      const h = Math.min(k * w.hops, w.hops - 1e-6);
      const i = Math.floor(h);
      const u = Math.min(1, Math.max(0, (h - i - up) / (down - up)));
      const eased = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      k = k >= 1 ? 1 : (i + eased) / w.hops;
    }
    this.root.position.lerpVectors(seg.from, seg.to, k);
    if (this.model.rigid) this.rigidMotion(w, seg, k);
    if (k < 1) return;
    if (w.i < w.segs.length - 1) {
      const over = w.t - seg.duration;
      w.i++;
      this.beginSegment();
      w.t = w.turning ? 0 : over;   // ohne Drehung nahtlos weiter
      return;
    }
    this.walk = null;
    if (w.hops) {   // letzte Landung, falls sie ins selbe Bild wie das Wegende fiel
      const land = this.model.hop.air[1];
      if (Math.floor((this.hopPhase ?? 0) - land) < Math.floor(w.hops - land)) this.events.push('step');
    }
    this.events.push('end');
    if (this.model.rigid) this.rigidMotion(null);
    if (this.endPose !== null) this.studioPose(this.endPose);   // Kampf: schon während der letzten Drehung
    else this.play('idle');
    this.endPose = null;
    w.done();
  }

  /**
   * Starre Figuren (ohne Skelett, z. B. gedrechselte): gleiten mit leichtem Wippen und neigen sich in
   * Laufrichtung; mit model.jump springen sie in einem Bogen dieser Höhe (Feldbreiten) über die anderen.
   */
  rigidMotion(w, seg, k) {
    const obj = this.obj;
    if (!w) {
      obj.position.y = this.objY;
      obj.rotation.x = 0;
      obj.rotation.z = 0;
      return;
    }
    const total = w.segs.reduce((t, s) => t + s.duration, 0);
    const done = (w.segs.slice(0, w.i).reduce((t, s) => t + s.duration, 0) + k * seg.duration) / total;
    // Neigung in Bewegungsrichtung (die Figur dreht sich nicht): Richtung ins eigene Koordinatensystem drehen
    const dx = seg.to.x - seg.from.x;
    const dz = seg.to.z - seg.from.z;
    const len = Math.hypot(dx, dz) || 1;
    const yaw = this.root.rotation.y;
    const lx = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / len;
    const lz = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / len;
    const lean = (a) => {
      obj.rotation.x = a * lz;    // Oberteil nach +Z
      obj.rotation.z = -a * lx;   // Oberteil nach +X
    };
    if (this.model.jump) {
      obj.position.y = this.objY + this.model.jump * 4 * done * (1 - done);
      lean(0.25 * (1 - 2 * done));   // Absprung in Sprungrichtung geneigt, Landung dagegen
      return;
    }
    // kleine Schritte: zwei Wipper je Feldbreite, Neigung in Laufrichtung, am Anfang und Ende weich
    const dist = done * w.segs.reduce((t, s) => t + s.from.distanceTo(s.to), 0);
    const ramp = Math.min(1, done * 6, (1 - done) * 6);
    obj.position.y = this.objY + 0.035 * Math.abs(Math.sin(dist * Math.PI * 2));
    lean(0.07 * ramp);
  }
}
