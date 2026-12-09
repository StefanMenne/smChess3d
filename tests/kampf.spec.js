import { test, expect } from '@playwright/test';

// Kampfszenen (Ritter, wie Battle Chess): Anlauf in die Ecken, Kampfkamera, Video statt der zwei Figuren, zurück.
const SHOTS = 'konzepte/web_shots';
test.describe.configure({ timeout: 180_000 });

async function clickSquare(page, sq) {
  const { x, y } = await page.evaluate((s) => {
    for (const h of [0, 0.3, 0.6, 0.9, 1.2]) {
      const p = window.chessApp.squareToScreen(s, h);
      if (window.chessApp.squareAtScreen(p.x, p.y) === s) return p;
    }
    return window.chessApp.squareToScreen(s);
  }, sq);
  await page.mouse.click(x, y);
}

const state = (page) => page.evaluate(() => window.chessApp.battleState());

test('Ritter: weißer Bauer schlägt schwarzen Bauern im Kampf je Paar (exd5)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.getByTestId('level').selectOption('1');
  // 1. e4 d5, Weiß am Zug
  await page.evaluate(() => window.chessApp.newGame('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2'));
  await page.evaluate(() => window.chessApp.battleStepping(true));
  await page.waitForTimeout(1200);
  const home = await page.evaluate(() => window.chessApp.squareToScreen('d5'));
  const hoehe = () => page.evaluate(() => window.chessApp.pieceBounds('d1').height);   // unbeteiligte Dame
  const h0 = await hoehe();
  await clickSquare(page, 'e4');
  await clickSquare(page, 'd5');

  await page.waitForFunction(() => window.chessApp.battleState().phase === 'anlauf');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/kampf_1_anlauf.png` });

  // Haltepunkte: Übergänge Szene -> Video und Video -> Szene müssen deckungsgleich sein (Bilder vergleichen)
  const step = async (phase, shot) => {
    await page.waitForFunction((p) => window.chessApp.battleState().phase === p, phase, { timeout: 30_000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${shot}.png` });
  };
  await step('bereit', 'kampf_2_vorher');
  // im Kampf alle Figuren auf 0,9 (BATTLE.shrink; Idle atmet etwas, ±1 %)
  expect(Math.abs((await hoehe()) / h0 - 0.9)).toBeLessThan(0.01);
  expect((await state(page)).shadow).toBe(0);   // Schatten sind mit der Kamerafahrt ausgeblendet (Video hat keine)
  await page.evaluate(() => window.chessApp.battleContinue());
  await step('video', 'kampf_3_video_erstes');
  // Video: das Feld liegt exakt in der Bildmitte, das Video sitzt über der Mitte; es blendet erst ein (Überblendung),
  // die 3D-Kämpfer stehen noch
  const s = await state(page);
  const centre = await page.evaluate(() => window.chessApp.squareToScreen('d5'));
  expect(Math.abs(centre.x - (s.scene.left + s.scene.width / 2))).toBeLessThan(0.5);
  expect(Math.abs(centre.y - (s.scene.top + s.scene.height / 2))).toBeLessThan(0.5);
  expect(Math.abs(s.canvas.left + s.canvas.width / 2 - centre.x)).toBeLessThan(1);
  expect(s.canvas.height).toBeCloseTo(s.scene.height * 0.85, 0);   // gemeinsamer Videobereich (BATTLE.frac)
  expect(await page.evaluate(() => window.chessApp.pieceCount())).toBe(30);   // Angreifer zählt erst nach dem Zug
  expect(s.live).toBe(31);   // harter Schnitt: beide 3D-Kämpfer sofort ersetzt (Angreifer zählt erst nach dem Zug)
  expect(s.opacity).toBe(1);
  expect(s.frame).toBe(0);
  await page.evaluate(() => window.chessApp.battleContinue());
  // Ton aller Teile ist eingeplant (Schalter „Ton“ standardmäßig an): Kampf je Paar (bereit ×2, Kampf, heim) = 4
  await page.waitForFunction(() => window.chessApp.battleState().phase === 'video'
    && window.chessApp.battleState().frame > 0);
  expect((await state(page)).sounds).toBe(4);
  await page.waitForFunction(() => window.chessApp.battleState().frame >= 40);
  // nach der Überblendung: Video voll da, beide 3D-Kämpfer ersetzt (Angreifer zählt erst nach dem Zug)
  expect((await state(page)).opacity).toBe(1);
  expect((await state(page)).live).toBe(31);
  await page.screenshot({ path: `${SHOTS}/kampf_4_video_mitte.png` });
  await step('videoEnde', 'kampf_5_video_letztes');
  // bereit 54 (Bauer blau: 8 Bilder Übergang vom 3D-Studiobild + 49, 3 ruhige gestrichen; Bauer rot 51 beginnt 3 Bilder
  // später) + Kampf 120 + heim 72 Bilder (Leiche blendet während heim aus) -> letztes Bild 245
  expect((await state(page)).frame).toBe(245);
  await page.evaluate(() => window.chessApp.battleContinue());
  await step('sieger', 'kampf_6_nachher');
  expect((await state(page)).canvas).toBeNull();
  // der Angreifer endet im Video in der Feldmitte mit Blick in seine Grundrichtung (= 3D-Figur danach)
  const mitte = await page.evaluate(() => window.chessApp.squarePos('d5'));
  const sieger = (await state(page)).fighters[0];
  expect(Math.hypot(sieger.pos[0] - mitte[0], sieger.pos[2] - mitte[2])).toBeLessThan(0.01);
  expect(Math.cos(sieger.yaw - Math.PI)).toBeCloseTo(1, 4);
  await page.evaluate(() => window.chessApp.battleContinue());
  await page.waitForFunction(() => window.chessApp.battleState().phase === null, null, { timeout: 15_000 });
  expect((await state(page)).shadow).toBe(1);   // mit der Rückfahrt wieder volle Schatten
  // Haltepunkte aus: schlägt der Computer zurück, liefe sonst seine Kampfszene in den Haltepunkt und bliebe stehen
  await page.evaluate(() => window.chessApp.battleStepping(false));
  await page.waitForFunction(() => window.chessApp.isIdle() && window.chessApp.history().length === 2, null,
    { timeout: 150_000 });   // Antwort des Computers samt Animation (bei Zurückschlagen mit Kampfszene)
  expect(await page.evaluate(() => window.chessApp.history()[0])).toBe('exd5');   // Historie ab der FEN
  expect(await page.evaluate(() => window.chessApp.pieceAt('d5'))).toMatch(/^(wp|b.)$/);   // Schwarz darf zurückschlagen
  const back = await page.evaluate(() => window.chessApp.squareToScreen('d5'));
  expect(Math.abs(back.x - home.x) + Math.abs(back.y - home.y)).toBeLessThan(1);
  expect(Math.abs((await hoehe()) / h0 - 1)).toBeLessThan(0.02);   // danach wieder volle Größe (Idle atmet etwas, ±1 %)
  await page.screenshot({ path: `${SHOTS}/kampf_7_zurueck.png` });
  expect(errors).toEqual([]);
});

test('Ritter: kein Modus „Beide“ mehr, nur Weiß und Schwarz', async ({ page }) => {
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  const values = await page.getByTestId('color').locator('option').evaluateAll((os) => os.map((o) => o.value));
  expect(values).toEqual(['w', 'b']);
});

test('Ritter: Kamera frei drehbar, beim Zug zurück in die Startansicht und gesperrt', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.getByTestId('level').selectOption('1');
  await page.waitForTimeout(1200);
  const cam = () => page.evaluate(() => window.chessApp.camera());
  const start = await cam();
  const away = (c) => Math.hypot(...c.pos.map((v, i) => v - start.pos[i]));
  expect(start.locked).toBe(false);
  // Ziehen mit der linken Maustaste dreht nicht (ein verrutschter Klick soll die Kamera nicht verstellen)
  await page.mouse.move(500, 450);
  await page.mouse.down();
  await page.mouse.move(700, 400, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  expect(away(await cam())).toBeLessThan(0.01);
  // mit der rechten Maustaste drehen
  await page.mouse.move(500, 450);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(700, 400, { steps: 10 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(1500);
  const turned = await cam();
  expect(turned.home).toBe(false);
  expect(away(turned)).toBeGreaterThan(1);
  await clickSquare(page, 'e2');
  await clickSquare(page, 'e4');
  // sofort gesperrt, dann zurück in die Startansicht (ohne GPU langsam, daher warten statt fester Zeit)
  expect((await cam()).locked).toBe(true);
  await page.waitForFunction((p) => {
    const c = window.chessApp.camera();
    return Math.hypot(...c.pos.map((v, i) => v - p[i])) < 0.01;
  }, start.pos, { timeout: 30_000 });
  // Mausrad und Ziehen ändern während des Zugs nichts
  await page.mouse.move(500, 450);
  await page.mouse.wheel(0, -600);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(700, 400, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(1500);
  expect(away(await cam())).toBeLessThan(0.01);
  // nach dem Zug (und der Antwort des Computers) wieder frei
  await page.waitForFunction(() => window.chessApp.isIdle() && window.chessApp.history().length === 2, null, { timeout: 90_000 });
  expect((await cam()).locked).toBe(false);
  expect(errors).toEqual([]);
});

test('Ritter: schwarzer Bauer schlägt weißen Bauern im Kampf in Sequenzen (dxe4, beide Seiten)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.evaluate(() => window.chessApp.bothSides(true));
  // 1. e4 d5 2. a3, Schwarz am Zug
  await page.evaluate(() => window.chessApp.newGame('rnbqkbnr/ppp1pppp/8/3p4/4P3/P7/1PPP1PPP/RNBQKBNR b KQkq - 0 2'));
  await page.evaluate(() => window.chessApp.battleStepping(true));
  await page.waitForTimeout(1200);
  await clickSquare(page, 'd5');
  await clickSquare(page, 'e4');
  const step = async (phase, shot) => {
    await page.waitForFunction((p) => window.chessApp.battleState().phase === p, phase, { timeout: 30_000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${shot}.png` });
  };
  await step('bereit', 'kampf_rot_2_vorher');
  await page.evaluate(() => window.chessApp.battleContinue());
  await step('video', 'kampf_rot_3_video_erstes');
  // harter Schnitt auf das erste Bild, keine Überblendung mit den 3D-Kämpfern
  expect((await state(page)).canvas.height).toBeCloseTo((await state(page)).scene.height * 0.85, 0);
  expect((await state(page)).opacity).toBe(1);
  expect((await state(page)).live).toBe(31);
  await page.evaluate(() => window.chessApp.battleContinue());
  await page.waitForFunction(() => window.chessApp.battleState().frame >= 45);
  await page.screenshot({ path: `${SHOTS}/kampf_rot_4_video_mitte.png` });
  await step('videoEnde', 'kampf_rot_5_video_letztes');
  await page.evaluate(() => window.chessApp.battleContinue());
  await step('sieger', 'kampf_rot_6_nachher');
  expect((await state(page)).canvas).toBeNull();
  const mitte = await page.evaluate(() => window.chessApp.squarePos('e4'));
  const sieger = (await state(page)).fighters[0];
  expect(Math.hypot(sieger.pos[0] - mitte[0], sieger.pos[2] - mitte[2])).toBeLessThan(0.01);
  expect(Math.cos(sieger.yaw)).toBeCloseTo(1, 4);   // Rot schaut in seine Grundrichtung (+Z, 0)
  await page.evaluate(() => window.chessApp.battleContinue());
  await page.waitForFunction(() => window.chessApp.isIdle() && window.chessApp.history().length === 1, null,
    { timeout: 60_000 });
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['dxe4']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('e4'))).toBe('bp');
  expect(errors).toEqual([]);
});

// Schlagfolge, beide Seiten zieht der Test: je Zug wird die Kampfszene bis ins Video abgewartet und mitten im Video fotografiert
async function captures(page, fen, moves) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.evaluate(() => window.chessApp.bothSides(true));
  await page.evaluate((f) => window.chessApp.newGame(f), fen);
  await page.waitForTimeout(1200);
  for (const [i, [from, to, shot]] of moves.entries()) {
    await clickSquare(page, from);
    await clickSquare(page, to);
    await page.waitForFunction(() => window.chessApp.battleState().phase === 'anlauf', null, { timeout: 60_000 });
    await page.waitForFunction(() => window.chessApp.battleState().phase === 'video'
      && window.chessApp.battleState().frame >= 60, null, { timeout: 60_000 });
    if (shot === 'kampf_vordere_reihe') expect((await state(page)).front.sort()).toEqual(['a2', 'e1', 'e4', 'f4']);
    // Ton: Kampf je Paar 4 (bereit ×2, Kampf, heim), noch nicht umgestellte Paare in Sequenzen 6 (je drei Segmente)
    if (/^kampf_(springer|laeufer|damen?|turm|koenig)_/.test(shot)) expect([4, 6]).toContain((await state(page)).sounds);
    await page.screenshot({ path: `${SHOTS}/${shot}.png` });
    await page.waitForFunction((k) => window.chessApp.isIdle() && window.chessApp.history().length === k, i + 1,
      { timeout: 90_000 });
  }
  return errors;
}

test('Ritter: Läufer schlagen Läufer, beide Farben (Lxe5 Lxe5, beide Seiten)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '4k3/2b4p/8/4b3/8/2B5/P7/4K3 w - - 0 1',
    [['c3', 'e5', 'kampf_laeufer_blau'], ['c7', 'e5', 'kampf_laeufer_rot']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Bxe5', 'Bxe5']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('e5'))).toBe('bb');
  // Bilder nach jedem Kampf freigegeben (sonst ~0,8 GB je Kampf im Speicher)
  expect((await state(page)).cached).toBe(0);
  expect(errors).toEqual([]);
});

test('Ritter: Türme schlagen Türme, beide Farben (Txe5 Txe5, beide Seiten)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '4k3/8/8/r3r3/8/8/8/4RK2 w - - 0 1',
    [['e1', 'e5', 'kampf_turm_blau'], ['a5', 'e5', 'kampf_turm_rot']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Rxe5+', 'Rxe5']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('e5'))).toBe('br');
  expect(errors).toEqual([]);
});

test('Ritter: Damen schlagen Bauern mit Zauberblitz, beide Farben (beide Seiten)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '6k1/7q/8/4p3/8/8/7P/Q3K3 w - - 0 1',
    [['a1', 'e5', 'kampf_dame_blau'], ['h7', 'h2', 'kampf_dame_rot']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Qxe5', 'Qxh2']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('h2'))).toBe('bq');
  expect(errors).toEqual([]);
});

test('Ritter: blaue Dame schlägt roten Turm in Sequenzen (Vorrang vor dem Kombi-Video), endet mit der Dame in der Mitte (Dxe5)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.evaluate(() => window.chessApp.bothSides(true));
  await page.evaluate(() => window.chessApp.newGame('6k1/8/8/4r3/8/8/8/Q3K3 w - - 0 1'));
  await page.evaluate(() => window.chessApp.battleStepping(true));
  await page.waitForTimeout(1200);
  await clickSquare(page, 'a1');
  await clickSquare(page, 'e5');
  const step = async (phase) => {
    await page.waitForFunction((p) => window.chessApp.battleState().phase === p, phase, { timeout: 60_000 });
    await page.waitForTimeout(300);
  };
  await step('bereit');
  // beide Kämpfer stehen fertig gedreht einander zugewandt (wie im Startbild des Videos)
  const [a, v] = (await state(page)).fighters;
  expect(Math.abs(Math.sin((a.yaw - v.yaw) / 2))).toBeCloseTo(1, 3);
  await page.evaluate(() => window.chessApp.battleContinue());
  await step('video');
  const s = await state(page);
  expect(s.canvas.height).toBeCloseTo(s.scene.height * 0.85, 0);   // gemeinsamer Videobereich (BATTLE.frac)
  expect(s.frame).toBe(0);
  await page.evaluate(() => window.chessApp.battleContinue());
  await page.waitForFunction(() => window.chessApp.battleState().frame > 0, null, { timeout: 30_000 });
  // Kampf je Paar (4 Töne) oder noch in Sequenzen (6 Töne), je nachdem ob das Paar schon eingebaut ist
  const pair = (await state(page)).sounds === 4;
  if (!pair) expect((await state(page)).sounds).toBe(6);
  await page.waitForFunction(() => window.chessApp.battleState().frame >= 100, null, { timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/kampf_dame_turm.png` });
  await step('videoEnde');
  // je Paar: bereit 57 (Dame blau mit 8 Bildern Übergang, nichts gekürzt) + Kampf 120 + heim 72 (letztes Bild 248); in Sequenzen: Segmente je 49 Bilder (ab dem zweiten
  // ohne das erste) = 145, dann 19 Bilder Auflösen (letztes Bild 163)
  expect((await state(page)).frame).toBe(pair ? 248 : 163);
  await page.evaluate(() => window.chessApp.battleContinue());
  await step('sieger');
  // meta.winner 'vorn': die Dame steht in der Feldmitte und schaut schon in ihre Grundrichtung (Weiß: π)
  const centre = await page.evaluate(() => window.chessApp.squarePos('e5'));
  const w = (await state(page)).fighters[0];
  expect(Math.hypot(w.pos[0] - centre[0], w.pos[2] - centre[2])).toBeLessThan(0.01);
  expect(Math.cos(w.yaw - Math.PI)).toBeCloseTo(1, 4);
  await page.evaluate(() => window.chessApp.battleContinue());
  await page.waitForFunction(() => window.chessApp.isIdle() && window.chessApp.history().length === 1, null,
    { timeout: 60_000 });
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Qxe5']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('e5'))).toBe('wq');
  expect(errors).toEqual([]);
});

test('Ritter: Damen schlagen Damen, beide Farben (Dxe5 Dxe5, beide Seiten)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '6k1/8/8/q3q3/8/8/8/4QK2 w - - 0 1',
    [['e1', 'e5', 'kampf_damen_blau'], ['a5', 'e5', 'kampf_damen_rot']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Qxe5', 'Qxe5']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('e5'))).toBe('bq');
  expect(errors).toEqual([]);
});

test('Ritter: Könige schlagen Bauern mit Druckwelle, beide Farben (Kxd2 Kxf7, beide Seiten)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '8/5P2/4k3/8/8/8/3p4/4K3 w - - 0 1',
    [['e1', 'd2', 'kampf_koenig_blau'], ['e6', 'f7', 'kampf_koenig_rot']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Kxd2', 'Kxf7']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('f7'))).toBe('bk');
  expect(errors).toEqual([]);
});

test('Ritter: Springer schlagen Springer, beide Farben (Sxe5 Sxe5, beide Seiten)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '4k3/8/2n5/4n3/8/5N2/8/4K3 w - - 0 1',
    [['f3', 'e5', 'kampf_springer_blau'], ['c6', 'e5', 'kampf_springer_rot']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Nxe5', 'Nxe5']);
  expect(await page.evaluate(() => window.chessApp.pieceAt('e5'))).toBe('bn');
  expect(errors).toEqual([]);
});

test('Ritter: Figuren vor dem Kampffeld stehen vor dem Video (Lxe5 mit Dame e4, Turm f4)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await captures(page, '4k3/7p/8/4b3/4QR2/2B5/P7/4K3 w - - 0 1', [['c3', 'e5', 'kampf_vordere_reihe']]);
  expect(await page.evaluate(() => window.chessApp.history())).toEqual(['Bxe5']);
  expect(errors).toEqual([]);
});

test('Ritter: mit Schwarz hat der Spieler Blau vorn, Kampfkamera von seiner Seite (exd4)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.getByTestId('color').selectOption('b');
  await page.evaluate(() => window.chessApp.newGame('4k3/8/8/4p3/3P4/8/8/4K3 b - - 0 1'));
  await page.waitForTimeout(1500);
  // Schwarz (Spieler) hat die blauen Modelle, Weiß die roten
  expect(await page.evaluate(() => [window.chessApp.lookAt('e5'), window.chessApp.lookAt('d4')])).toEqual(['w', 'b']);
  await clickSquare(page, 'e5');
  await clickSquare(page, 'd4');
  await page.waitForFunction(() => window.chessApp.battleState().phase === 'video'
    && window.chessApp.battleState().frame >= 40, null, { timeout: 60_000 });
  const s = await state(page);
  // Kamera auf der Seite von Schwarz (-Z), Brett also nicht für den Kampf herumgedreht
  expect(s.camera[2]).toBeLessThan(await page.evaluate(() => window.chessApp.squarePos('d4')[2]));
  await page.screenshot({ path: `${SHOTS}/kampf_schwarz_spieler.png` });
  await page.waitForFunction(() => window.chessApp.history().length >= 1 && window.chessApp.battleState().phase === null,
    null, { timeout: 90_000 });
  expect(await page.evaluate(() => window.chessApp.history()[0])).toBe('exd4');
  expect(errors).toEqual([]);
});

test('Ritter: Videobereich je Video (meta.frac/up), sonst der gemeinsame', async ({ page }) => {
  await page.goto('/?figurensatz=ritter&brett=schnitz');
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  const [std, own, h, w] = await page.evaluate(() => [window.chessApp.battleRect({}),
    window.chessApp.battleRect({ frac: 0.6, up: 0.08 }), window.chessApp.battleState().scene.height,
    window.chessApp.battleState().scene.width]);
  expect(std.height).toBeCloseTo(h * 0.85, 3);
  expect(std.top).toBeCloseTo((h - std.height) / 2 - 0.12 * h, 3);
  expect(own.height).toBeCloseTo(h * 0.6, 3);
  expect(own.top).toBeCloseTo((h - own.height) / 2 - 0.08 * h, 3);
  expect(own.left + own.width / 2).toBeCloseTo(w / 2, 3);
});
