import { chromium } from 'playwright-core';
import { mkdir, writeFile, readFile } from 'node:fs/promises';

// Isolated local Chrome profile only. Commands exercise UI; solve uses the game's explicit dev playback.
const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const context = browser.contexts()[0];
const page = context.pages().find(p => p.url().includes('127.0.0.1:5193')) ?? await context.newPage();
await page.setViewportSize({ width: 390, height: 844 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const output = new URL('../../output/qa/train-story/', import.meta.url);
await mkdir(output, { recursive: true });
if (!page.url().includes('127.0.0.1:5193') || !page.url().includes('webgl=1'))
  await page.goto('http://127.0.0.1:5193/?webgl=1', { waitUntil: 'networkidle' });
await page.bringToFront();
await page.waitForFunction(() => !!window.__GET_THEM_OUT__, undefined, { timeout: 20000 });
const snapshot = () => page.evaluate(() => window.__GET_THEM_OUT__?.snapshot());
const action = process.argv[2] ?? 'inspect';
if (action === 'close-qa') {
  const session = await browser.newBrowserCDPSession();
  await session.send('Browser.close');
  process.exit(0);
}
if (action === 'chapter') {
  const { runChapter } = await import('./train-story-flow.mjs');
  await runChapter(page, output, errors);
}
if (action === 'viewport') await page.setViewportSize({ width: Number(process.argv[3]), height: Number(process.argv[4]) });
if (action === 'fixture' || action === 'restore-final') {
  // Visual QA only, on this disposable Chrome profile. Retain the actual earned chapter save.
  const backup = new URL('earned-chapter-save.json', output);
  if (action === 'fixture') {
    let saved;
    try { saved = JSON.parse(await readFile(backup, 'utf8')); }
    catch {
      saved = await page.evaluate(() => {
        const key = Object.keys(localStorage).find(key => key.endsWith(':player:rescue'));
        return { key, value: localStorage.getItem(key) };
      });
      if (JSON.parse(saved.value).data.build.completed !== 8) throw Error('Finish earned chapter before visual fixtures');
      await writeFile(backup, JSON.stringify(saved));
    }
    const id = Number(process.argv[3]);
    if (!Number.isInteger(id) || id < 1 || id > 8) throw Error('Visual fixture quest must be 1–8');
    const value = JSON.parse(saved.value), costs = [12, 8, 10, 10, 22, 24, 16, 22];
    const balance = 124 - costs.slice(0, id).reduce((a, b) => a + b, 0);
    value.data.build = { completed: id - 1, pending: id, introSeen: true };
    value.data.gems = balance ? balance.toExponential().replace('e+', 'e') : '0';
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: saved.key, value: JSON.stringify(value) });
  } else {
    const saved = JSON.parse(await readFile(backup, 'utf8'));
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), saved);
  }
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__GET_THEM_OUT__, undefined, { timeout: 20000 });
}
if (action === 'click') await page.mouse.click(Number(process.argv[3]), Number(process.argv[4]));
if (action === 'reload') {
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__GET_THEM_OUT__, undefined, { timeout: 20000 });
}
if (action === 'solve') console.log('playback', await page.evaluate(() => window.__GET_THEM_OUT__.solve()));
if (action === 'console') {
  await page.keyboard.press('Backquote');
  await page.locator('input').last().fill(process.argv[3]);
  await page.keyboard.press('Enter');
}
if (action === 'build-action') {
  const state = await snapshot(), bounds = state.build.action.bounds;
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}
if (action === 'story-frame') {
  const bounds = (await snapshot()).build.action.bounds;
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.waitForFunction(time =>
    window.__GET_THEM_OUT__.snapshot().build.scene.animationTime >= time,
  Number(process.argv[3] ?? 1.5), { timeout: 15000 });
}
if (action === 'wait-story') await page.waitForFunction(() => !window.__GET_THEM_OUT__?.snapshot().build.scene.busy, undefined, { timeout: 15000 });
await page.waitForTimeout(400);
const state = await snapshot();
const name = process.argv[5] ?? action;
await page.screenshot({ path: new URL(name + '.png', output).pathname });
await writeFile(new URL('latest.json', output), JSON.stringify({ state, errors }, null, 2));
console.log(JSON.stringify({ active: state?.active, screen: state?.screen, level: state?.level,
  gems: state?.gems, build: state?.build, labels: state?.labels, errors,
  body: await page.locator('body').innerText() }, null, 2));
process.exit(0);
