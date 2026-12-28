// Local acceptance run in a disposable browser context; never touches the player's browser save.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
const output = new URL('../output/park-construction-validation/', import.meta.url);
mkdirSync(output, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await context.newPage(), errors = [], checks = [];
page.on('pageerror', e => errors.push(String(e)));
const snapshot = () => page.evaluate(() => window.__GET_THEM_OUT__.snapshot());
const shot = name => page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), scale: 'css' });
const tap = async bounds => { assert.ok(bounds); await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); };
async function command(value) {
  await page.keyboard.press('Backquote');
  const input = page.locator('input[aria-label="Command"]:enabled');
  await input.fill(value); await input.press('Enter'); await page.keyboard.press('Escape');
}
async function ready() { await page.waitForFunction(() => !!window.__GET_THEM_OUT__); await page.waitForTimeout(250); }
/** A paid part assembles itself; the card returns for the next part, or the plot after it drops in. */
async function assembled(final) {
  await page.waitForFunction(final => {
    const b = window.__GET_THEM_OUT__.snapshot().build;
    return !b.scene.busy && b.construction.open === !final;
  }, final, { timeout: 8000 });
  await page.waitForTimeout(final ? 400 : 250);
}
async function openBuild() {
  await page.waitForFunction(() => window.__GET_THEM_OUT__.snapshot().build.marker.visible, null, { timeout: 8000 });
  await page.waitForTimeout(500);
  const state = await snapshot();
  await tap(state.build.marker.bounds); await page.waitForTimeout(250);
  assert.equal((await snapshot()).build.construction.open, true);
}
try {
  await page.goto('http://127.0.0.1:5193/?webgl=1'); await ready();
  let state = await snapshot();
  assert.equal(state.active, true); assert.equal(state.level, 1);
  await shot('00-fresh-puzzle');
  // The demo finishes before its focused confirmation can dismiss the first-run briefing.
  await page.waitForFunction(() => window.__GET_THEM_OUT__.snapshot().labels.includes('Got it'), null, { timeout: 20000 });
  await page.keyboard.press('Enter'); await page.waitForTimeout(250);
  await page.evaluate(() => window.__GET_THEM_OUT__.solve());
  await page.waitForFunction(() => !window.__GET_THEM_OUT__.snapshot().active, null, { timeout: 15000 });
  state = await snapshot(); assert.equal(state.build.tab, 'build'); assert.equal(state.build.population, 12);
  await shot('04-rescue-return');
  await page.reload(); await ready();
  state = await snapshot(); assert.equal(state.active, false); assert.equal(state.build.tab, 'build');
  assert.deepEqual(state.build.scene.attractions.filter(a => a.available).map(a => a.id), [1]);
  await shot('01-park-on-reload');
  await page.touchscreen.tap(195, 790); await page.waitForTimeout(300);
  state = await snapshot(); assert.equal(state.build.tab, 'rescue');
  await shot('03-rescue-map'); checks.push({ map: state.map });
  await page.touchscreen.tap(31, 30); await page.waitForTimeout(300);
  assert.equal((await snapshot()).build.tab, 'build');

  await openBuild(); await tap((await snapshot()).build.action.bounds);
  await page.waitForTimeout(500);
  state = await snapshot();
  assert.equal(state.build.construction.open, false, 'the card steps aside while the ride builds itself');
  assert.equal(state.build.rescueVisible, false, 'Rescue leaves the screen during the build');
  await assembled(false);
  state = await snapshot(); assert.equal(state.build.construction.completed, 1); assert.deepEqual(state.build.simulation.operational, []);
  await shot('05-slide-supports');
  await page.reload(); await ready(); state = await snapshot();
  assert.equal(state.build.scene.attractions[0].completed, 1); assert.deepEqual(state.build.simulation.operational, []);
  await shot('06-partial-reload');
  await openBuild(); await tap((await snapshot()).build.action.bounds); await assembled(true);
  state = await snapshot(); assert.deepEqual(state.build.simulation.operational, [1]);
  assert.deepEqual(state.build.scene.attractions.filter(a => a.available).map(a => a.id), [1, 2]);
  await shot('07-slide-open-next-slot');
  checks.push({ slideCompletion: state.build });
  await page.waitForTimeout(3600); // The camera stays with the first riders, then glides to the next lock.
  await openBuild(); assert.equal((await snapshot()).build.action.enabled, false);
  await shot('02-unaffordable'); await page.keyboard.press('Escape'); await page.waitForTimeout(250);

  // Seed only this disposable QA save to exercise all 29 structural parts without rebalance.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.endsWith(':player:rescue'));
    const save = JSON.parse(localStorage.getItem(key)); save.data.gems = '1e4';
    localStorage.setItem(key, JSON.stringify(save));
  });
  await page.reload(); await ready();
  const catalog = JSON.parse(readFileSync(new URL('../src/game/data/park.json', import.meta.url)));
  for (const ride of catalog.attractions.slice(1)) {
    await command('park-focus ' + ride.id); await page.waitForTimeout(1200);
    await openBuild();
    for (let i = 0; i < ride.parts.length; i++) {
      state = await snapshot(); assert.equal(state.build.construction.completed, i);
      await tap(state.build.action.bounds); await assembled(i === ride.parts.length - 1);
      state = await snapshot();
      if (i < ride.parts.length - 1) {
        assert.equal(state.build.simulation.operational.includes(ride.id), false);
        assert.equal(state.build.scene.attractions[ride.id - 1].completed, i + 1);
      }
      await shot('ride-' + ride.id + '-part-' + (i + 1));
    }
    assert.equal(state.build.simulation.operational.includes(ride.id), true);
    assert.equal(state.build.scene.attractions.filter(a => a.available).length, Math.min(7, ride.id + 1));
    checks.push({ ride: ride.key, operational: state.build.simulation.operational,
      returnConnection: state.build.simulation.returnConnection, draws: state.build.scene.lastSceneDraws });
    console.log('Verified ' + ride.title);
  }
  await command('park-step 600'); await page.waitForTimeout(250);
  state = await snapshot();
  assert.equal(state.build.simulation.population, 12);
  assert.ok(state.build.simulation.interactions >= 84);
  assert.equal(state.build.marker.visible, false);
  await shot('08-completed-park');
  await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(300); await shot('09-small-screen');
  assert.deepEqual(errors, []);
  checks.push({ fullPark: state.build, errors });
  writeFileSync(new URL('checks.json', output), JSON.stringify(checks, null, 2));
  console.log('PASS: park navigation, partial reload, all stages, visitor route, small viewport, no page errors');
} finally { await context.close(); await browser.close(); }
