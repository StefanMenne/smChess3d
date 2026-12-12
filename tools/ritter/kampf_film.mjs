// Kampfszene im Spiel als Film für die README aufnehmen, Bild für Bild mit gesteuerter Uhr (page.clock: Schritte von
// 32 ms, nach jedem ein Screenshot des Spielbilds; Echtzeit-Mitschnitt schafft headless nur wenige Bilder/s):
//   node tools/ritter/kampf_film.mjs <ziel-ordner> <fen> <von> <nach> <kampf-ordner>
// z. B. node tools/ritter/kampf_film.mjs /tmp/film '5rk1/pp1b1ppp/2n5/4r3/8/2QB1N2/P4PPP/5RK1 w - - 0 1' c3 e5 \
//         public/assets/sets/ritter/kampf/paare/wq-br
// -> <ziel>/bilder/00000.jpg … (31,25 fps), <ziel>/info.json (Beginn des Kampfvideos in s, Töne mit Einsatz in s).
//    Den Film setzt tools/ritter/kampf_film.sh daraus zusammen. Töne wie im Spiel (pairBattle in main.js): bereit
//    beider Figuren, Kampf des Paars, heim des Siegers, jeweils ab ihrem Bild; der Beginn des Abspielens ergibt sich
//    aus den Bildnummern, die das Spiel bei den Aufnahmen zeigte. Beide Seiten zieht das Skript selbst (kein Computerzug).
// LABEL=1: hinten an jeden Dateinamen, was gerade passiert (Zeit, Phase, gehen/drehen/stehen beider Kämpfer bzw.
//    Videobild), z. B. 00123_t3.94s_anlauf_A-steht_O-dreht.jpg – zum Prüfen des Ablaufs Bild für Bild
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { chromium } from '@playwright/test';

const [dir, fen, from, to, battleDir] = process.argv.slice(2);
if (!battleDir) { console.error('Aufruf: kampf_film.mjs <ziel> <fen> <von> <nach> <kampf-ordner>'); process.exit(1); }
mkdirSync(`${dir}/bilder`, { recursive: true });
// Ordner wie battleDirs in main.js: <kampf>/sequenz/<art>_<farbe>/bereit|heim, Paar <kampf>/paare/<a>-<v>
const ART = { p: 'bauer', n: 'springer', b: 'laeufer', r: 'turm', q: 'dame', k: 'koenig' };
const seqDir = (c) => `${dirname(dirname(battleDir))}/sequenz/${ART[c[1]]}_${c[0] === 'w' ? 'weiss' : 'schwarz'}`;
const [codeA, codeV] = basename(battleDir).split('-');
const meta = (d) => JSON.parse(readFileSync(`${d}/meta.json`, 'utf8'));
const [ba, bv, fight, home] = [`${seqDir(codeA)}/bereit`, `${seqDir(codeV)}/bereit`, battleDir, `${seqDir(codeA)}/heim`]
  .map((d) => ({ d, m: meta(d) }));
const vfps = fight.m.fps;
const n1 = Math.max(ba.m.frames, bv.m.frames);
const n2 = fight.m.frames - 1;
const plan = [[ba, n1 - ba.m.frames], [bv, n1 - bv.m.frames], [fight, n1 - 1], [home, n1 + n2 - 1]]
  .filter(([x]) => x.m.sound).map(([x, at]) => ({ file: `${x.d}/${x.m.sound}`, at }));
const PORT = '3127';
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT }, stdio: 'ignore' });
try {
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=gl'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => console.error(e.message));
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${PORT}/?figurensatz=ritter&brett=schnitz`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.evaluate(() => window.chessApp.bothSides(true));
  await page.evaluate((f) => window.chessApp.newGame(f), fen);
  await page.waitForTimeout(2500);
  const scene = await page.evaluate(() => window.chessApp.battleState().scene);
  const clip = { x: scene.left, y: scene.top, width: scene.width, height: scene.height };
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  // page.clock löst requestAnimationFrame alle 16 ms aus: Schritte von genau 2 Takten (32 ms = 31,25 Bilder/s), sonst
  // fallen mal 2, mal 3 Spielbilder in ein Filmbild und Bewegungen ruckeln
  const STEP = 32;
  const FPS = 1000 / STEP;
  let n = 0;
  let lastYaw = null;
  const label = async () => {
    if (!process.env.LABEL) return '';
    const s = await page.evaluate(() => window.chessApp.battleState());
    const t = `_t${(n / FPS).toFixed(2)}s`;
    if (!s.phase) return `${t}_ruhe`;
    if (s.phase === 'video' || s.phase === 'videoEnde') return `${t}_video_bild${String(s.frame).padStart(3, '0')}_${s.segment ?? ''}`;
    const yaw = s.fighters.map((f) => f?.yaw ?? 0);
    const who = s.fighters.map((f, i) => (f?.walking ? 'geht'
      : lastYaw && Math.abs(yaw[i] - lastYaw[i]) > 1e-3 ? 'dreht' : 'steht'));
    lastYaw = yaw;
    return `${t}_${s.phase}_A-${who[0]}_O-${who[1]}${s.pose ? '_studiopose' : ''}${s.loading ? '_laedt' : ''}`;
  };
  // Beginn des Abspielens (Filmzeit): das Spiel zeigt Bild floor((jetzt - Beginn) * vfps), jede Aufnahme mit
  // Bild f >= 1 grenzt den Beginn ein
  let lo = -Infinity;
  let hi = Infinity;
  const shot = async () => {
    await page.clock.runFor(STEP);
    const st = await page.evaluate(() => window.chessApp.battleState());
    if (st.phase === 'video' && st.frame >= 1) {
      const t = n / FPS;
      lo = Math.max(lo, t - (st.frame + 1) / vfps);
      hi = Math.min(hi, t - st.frame / vfps);
    }
    const l = await label();
    await page.screenshot({ path: `${dir}/bilder/${String(n).padStart(5, '0')}${l}.jpg`, clip, type: 'jpeg', quality: 92 });
    n++;
  };
  for (let i = 0; i < 20; i++) await shot();   // Ruhe vor dem Zug
  const click = async (sq) => {
    // Höhe suchen, in der der Klick das Feld trifft (große Figuren verdecken sonst das Nachbarfeld; wie in den Tests)
    const p = await page.evaluate((s) => {
      for (const h of [0.3, 0, 0.6, 0.9, 1.2]) {
        const q = window.chessApp.squareToScreen(s, h);
        if (window.chessApp.squareAtScreen(q.x, q.y) === s) return q;
      }
      return window.chessApp.squareToScreen(s, 0.3);
    }, sq);
    await page.mouse.click(p.x, p.y);
  };
  await click(from);
  await shot();
  await click(to);
  let videoStart = null;
  let started = false;
  for (let guard = 0; guard < FPS * 60; guard++) {
    const { phase } = await page.evaluate(() => window.chessApp.battleState());
    if (phase) started = true;
    if (phase === 'video' && videoStart === null) videoStart = n / FPS;
    if (started && phase === null) break;
    // solange die Kampfbilder noch dekodiert werden, steht die Szene (Anlauf fertig): echte Zeit lassen
    await page.waitForTimeout(phase === 'anlauf' ? 60 : 0);
    await shot();
  }
  for (let i = 0; i < 30; i++) await shot();   // Ruhe danach
  await browser.close();
  const playStart = (lo + hi) / 2;
  const sounds = plan.map((p) => ({ file: p.file, at: +(playStart + p.at / vfps).toFixed(3) }));
  writeFileSync(`${dir}/info.json`, `${JSON.stringify({ fps: FPS, frames: n, videoStart, playStart, sounds }, null, 1)}\n`);
  console.log(`${n} Bilder (${(n / FPS).toFixed(1)} s), Kampfvideo ab ${videoStart?.toFixed(2)} s, abgespielt ab `
    + `${playStart.toFixed(3)} s (±${((hi - lo) / 2 * 1000).toFixed(0)} ms)`);
} finally {
  server.kill();
}
