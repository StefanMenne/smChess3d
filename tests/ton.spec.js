import { test, expect } from '@playwright/test';

test.describe.configure({ timeout: 240_000 });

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

// Schrittgeräusche: Aufsetzpunkte der Füße aus dem Gangclip, je Schritt ein Ereignis, Turm rollt (start/end)
// beide Seiten zieht der Test selbst (Test-Schalter bothSides), der Computer zieht nicht dazwischen
for (const [satz, name] of [['ritter', 'Ritter'], ['schnitz', 'Schnitzfiguren'], ['tiere', 'Tierfiguren']]) {
test(`${name}: Schritte werden erkannt (zwei je Gangzyklus), Turm ohne Füße`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/?figurensatz=${satz}&brett=schnitz`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  const steps = await page.evaluate(() => window.chessApp.walkSteps());
  console.log(JSON.stringify(steps));
  // Zweibeiner zwei Tritte je Gangzyklus; Vierbeiner der Tierfiguren (Trab: diagonale Beine zugleich) mindestens einen
  for (const code of ['wp', 'bp', 'wn', 'bn', 'wb', 'bb', 'wq', 'bq', 'wk', 'bk']) {
    if (satz === 'tiere') expect(steps[code]?.length, code).toBeGreaterThanOrEqual(1);
    else expect(steps[code]?.length, code).toBe(2);
  }
  expect(steps.wr).toBeNull();
  await page.evaluate(() => window.chessApp.bothSides(true));
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => window.chessApp.walkEvents());
  await clickSquare(page, 'e2');
  await clickSquare(page, 'e4');
  await page.waitForFunction(() => window.chessApp.isIdle() && window.chessApp.history().length >= 1, null,
    { timeout: 90_000 });
  const after = await page.evaluate(() => window.chessApp.walkEvents());
  console.log(JSON.stringify({ before, after }));
  expect(after.start - before.start).toBeGreaterThanOrEqual(1);   // ohne „Beide“ zieht danach evtl. schon der Computer
  expect(after.end - before.end).toBeGreaterThanOrEqual(1);
  expect(after.step - before.step).toBeGreaterThanOrEqual(2);
  if (satz === 'tiere') expect(after.step - before.step).toBe(4);   // Hase: zwei Sprünge je Feld, jede Landung ein Geräusch
  expect(errors).toEqual([]);
});

test(`${name}: Turm rollt mit Geräuschschleife, Schritte und Rollen laden ohne Fehler`, async ({ page }) => {
  const errors = [];
  const failed = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(r.url()); });
  await page.goto(`/?figurensatz=${satz}&brett=schnitz`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  await page.evaluate(() => window.chessApp.bothSides(true));
  await page.mouse.click(5, 5);   // Nutzeraktion: Ton darf starten
  await page.waitForTimeout(800);
  // Turm a1 frei machen: a2-a4, dann Ta1-a3
  for (const [from, to, n] of [['a2', 'a4', 1], ['h7', 'h6', 2], ['a1', 'a3', 3]]) {
    await clickSquare(page, from);
    await clickSquare(page, to);
    if (n === 3) {
      await page.waitForFunction(() => window.chessApp.walkRolling() > 0, null, { timeout: 30_000 });
    }
    await page.waitForFunction((k) => window.chessApp.isIdle() && window.chessApp.history().length >= k, n,
      { timeout: 90_000 });
  }
  expect(await page.evaluate(() => window.chessApp.walkRolling())).toBe(0);
  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
});
}
