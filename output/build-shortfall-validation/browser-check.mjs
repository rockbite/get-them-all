import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const output = new URL('./', import.meta.url);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9339');
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
const page = await context.newPage(), errors = [], checks = [];
page.on('pageerror', error => errors.push(error.message));
await context.addInitScript(() => {
  localStorage.setItem('get-them-out:player:rescue', JSON.stringify({ version: 1, updatedAtMs: Date.now(), data: {
    profile: { name: '' }, gems: '2e1', puzzles: { 1: { best: '1.2e1', completed: true } },
    tutorials: { rescueIntroViews: 2, parkBuild: 'complete' },
    build: { completed: 0, pending: null, introSeen: true },
    park: { version: 2, happiness: '0', parts: { slide: 2, teacups: 4, trampoline: 3, ferris: 3 } },
    tickets: { amount: '5e0', nextAtMs: 0 },
  } }));
});
const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function tap(id, shortfall = false) {
  await frames();
  const p = await page.evaluate(({ id, shortfall }) => {
    const popup = window.shortfallBuild.popup;
    const dialog = shortfall ? popup.shortfall.panel.dialog : popup.dialog;
    const bounds = dialog.input.get(id).getBounds();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  }, { id, shortfall });
  await page.touchscreen.tap(p.x, p.y);
}
async function snapshot() {
  return page.evaluate(() => {
    const s = window.shortfallBuild, p = s.popup.shortfall.panel;
    const labels = [];
    function visit(node) { if (!node.visible) return; if (typeof node.text === 'string') labels.push(node.text); for (const c of node.children) visit(c); }
    visit(p.face);
    const b = p.face.getBounds();
    return { ...s.inspect().construction, gems: s.model.gems.toSaveString(), tickets: s.model.tickets.toSaveString(),
      tab: window.__GET_THEM_OUT__.snapshot().build.tab, labels: [...new Set(labels)],
      bounds: { x: b.x, y: b.y, width: b.width, height: b.height },
      viewport: { width: innerWidth, height: innerHeight },
      overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight };
  });
}
async function capture(name) {
  await page.waitForFunction(() => window.shortfallBuild.popup.shortfall.panel.dialog.progress === 1);
  await frames();
  const s = await snapshot();
  assert.equal(s.overflow, false);
  assert.ok(s.bounds.x >= 0 && s.bounds.y >= 0 && s.bounds.x + s.bounds.width <= s.viewport.width + 1
    && s.bounds.y + s.bounds.height <= s.viewport.height + 1);
  await page.screenshot({ path: new URL(name + '.png', output).pathname, scale: 'css' });
  checks.push({ name, ...s }); console.log(name);
  return s;
}
async function locale(id) {
  await page.evaluate(async id => (await import('/src/localization/index.ts')).setLocale(id), id);
  await page.waitForFunction(id => document.documentElement.lang === id, id);
  await frames();
}
try {
  await page.goto('http://127.0.0.1:5193');
  await page.waitForFunction(() => !!window.__GET_THEM_OUT__);
  await page.evaluate(async () => {
    for (const name of ['BuildScreen', 'HomeBuild']) {
      const resource = performance.getEntriesByType('resource').find(r => r.name.includes('/src/ui/home/' + name + '.ts'));
      const module = await import(resource.name), type = module[name], original = type.prototype.update;
      type.prototype.update = function (...args) {
        window[name === 'BuildScreen' ? 'shortfallBuild' : 'shortfallHome'] = this;
        return original.apply(this, args);
      };
    }
  });
  await page.waitForFunction(() => !!window.shortfallBuild && !!window.shortfallHome);
  await page.evaluate(() => { window.shortfallHome.debugFocus(4); window.shortfallBuild.openConstruction(4); });
  await page.waitForFunction(() => window.shortfallBuild.popup.dialog.progress === 1);
  await tap('park-build-action');
  const initial = await capture('need-gems-390');
  assert.equal(initial.shortfall.missing, '5e1');
  assert.equal(initial.completed, 3); assert.equal(initial.gems, '2e1'); assert.equal(initial.tickets, '5e0');
  assert.ok(initial.labels.includes('Need 50 more gems'));
  await tap('close', true);
  await page.waitForFunction(() => !window.shortfallBuild.popup.shortfall.root.visible);
  assert.equal((await snapshot()).open, true);
  checks.push({ name: 'close-retains-construction', ...(await snapshot()) });
  await tap('park-build-action');
  await capture('need-gems-reopened');
  await tap('close', true);
  await page.waitForFunction(() => !window.shortfallBuild.popup.shortfall.root.visible);
  assert.equal((await snapshot()).open, true);
  await tap('park-build-action');
  await page.setViewportSize({ width: 320, height: 568 });
  await capture('need-gems-320');
  for (const id of ['hy', 'de', 'ar', 'ja']) {
    await locale(id); await capture('need-gems-' + id);
  }
  await locale('en');
  await tap('shortfall-rescue', true);
  await page.waitForFunction(() => window.__GET_THEM_OUT__.snapshot().build.tab === 'rescue');
  const navigated = await snapshot();
  assert.equal(navigated.open, false); assert.equal(navigated.shortfall.open, false);
  assert.equal(navigated.gems, '2e1'); assert.equal(navigated.tickets, '5e0'); assert.equal(navigated.completed, 3);
  assert.equal(await page.evaluate(() => window.__GET_THEM_OUT__.snapshot().active), false);
  await frames(); await page.screenshot({ path: new URL('rescue-map.png', output).pathname });
  checks.push({ name: 'rescue-map-no-spend', ...navigated });
  assert.deepEqual(errors, []); console.log(JSON.stringify({ passed: checks.length, errors }));
} finally {
  await writeFile(new URL('browser-results.json', output), JSON.stringify({ checks, errors }, null, 2) + '\n');
  await context.close(); await browser.close();
}
