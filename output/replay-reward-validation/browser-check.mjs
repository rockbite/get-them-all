import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Isolated save and staged puzzle outcomes. Buttons use normal touch input.
const output = new URL('./', import.meta.url);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9339');
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
const page = await context.newPage();
const errors = [], checks = [];
page.on('pageerror', error => errors.push(error.message));
await context.addInitScript(() => {
  if (sessionStorage.getItem('replay-fixture')) return;
  sessionStorage.setItem('replay-fixture', 'true');
  localStorage.setItem('get-them-out:player:rescue', JSON.stringify({ version: 1, updatedAtMs: Date.now(), data: {
    profile: { name: '' }, gems: '0', puzzles: {}, tutorials: { rescueIntroViews: 2, parkBuild: 'waiting' },
    build: { completed: 0, pending: null, introSeen: true }, park: { version: 2, happiness: '0', parts: {} },
    tickets: { amount: '5e0', nextAtMs: 0 },
  } }));
});

async function attach() {
  console.log('Waiting for game');
  await page.waitForFunction(() => !!window.__GET_THEM_OUT__);
  console.log('Game ready');
  await page.evaluate(async () => {
    const loaded = performance.getEntriesByType('resource').find(entry => entry.name.includes('/src/ui/minigame/RescueMiniGame.ts'));
    const { RescueMiniGame } = await import(loaded.name);
    const update = RescueMiniGame.prototype.update;
    RescueMiniGame.prototype.update = function (...args) {
      window.replayMini = this;
      return update.apply(this, args);
    };
  });
  await page.waitForFunction(() => !!window.replayMini);
  console.log('Attached');
}
async function score(count, finish = true) {
  await page.evaluate(({ count, finish }) => {
    const mini = window.replayMini, puzzle = mini.currentPuzzle;
    puzzle.rescued = count;
    puzzle.lost = finish ? puzzle.survivors.length - count : 0;
    for (let i = 0; i < puzzle.survivors.length; i++)
      puzzle.survivors[i].state = i < count ? 'rescued' : finish ? 'lost' : 'walking';
    puzzle.reward.set(count);
    if (finish) mini.finish();
  }, { count, finish });
}
async function receipt() {
  return page.evaluate(() => {
    const mini = window.replayMini, content = mini.resultContent;
    const bounds = mini.panel.getBounds();
    return {
      screen: mini.currentScreen,
      previous: content.previous.value.text, added: content.added.value.text,
      bankLabel: content.added.title.text, explanation: content.explanation.text,
      bank: mini.rewards.gems.toIntegerString(), tickets: mini.rewards.tickets.toIntegerString(),
      bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
      viewport: { width: innerWidth, height: innerHeight },
      overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
      textBounds: [content.title, content.attempt, content.count, content.explanation,
        content.previous.title, content.previous.value, content.previous.icon,
        content.added.title, content.added.value, content.added.icon].map(node => {
        const b = node.getBounds(); return { text: node.text, x: b.x, y: b.y, width: b.width, height: b.height };
      }),
    };
  });
}
async function capture(name) {
  await page.waitForFunction(() => window.replayMini.width === document.querySelector('#game').clientWidth);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  console.log('Capturing', name, await page.evaluate(() => ({hidden:document.hidden, elapsed:window.replayMini.resultContent.elapsed,screen:window.replayMini.currentScreen})));
  await page.waitForFunction(() => window.replayMini.resultContent.elapsed >= .55);
  const state = await receipt();
  assert.equal(state.overflow, false);
  assert.ok(state.bounds.x >= 0 && state.bounds.y >= 0);
  assert.ok(state.bounds.x + state.bounds.width <= state.viewport.width + 1);
  assert.ok(state.bounds.y + state.bounds.height <= state.viewport.height + 1);
  for (const b of state.textBounds) assert.ok(b.x >= 0 && b.x + b.width <= state.viewport.width + 1, b.text);
  await page.screenshot({ path: new URL(name + '.png', output).pathname, scale: 'css' });
  checks.push({ name, ...state });
  console.log(name, state.previous, state.added, state.bank);
  return state;
}
async function tap(id) {
  await page.waitForFunction(() => window.replayMini.width === document.querySelector('#game').clientWidth);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const point = await page.evaluate(id => {
    const b = window.replayMini.panelInput.get(id).getBounds();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, id);
  await page.touchscreen.tap(point.x, point.y);
}
async function locale(id) {
  await page.evaluate(async id => (await import('/src/localization/index.ts')).setLocale(id), id);
  await page.waitForFunction(id => document.documentElement.lang === id, id);
  await page.evaluate(() => window.replayMini.redraw());
}

try {
  await page.goto('http://127.0.0.1:5193');
  await attach();
  console.log('Opening puzzle');
  await page.evaluate(() => window.replayMini.open(1));
  console.log('Opened');
  await score(4);
  assert.equal((await capture('first-attempt')).added, '+4');
  await tap('retry');
  await page.waitForFunction(() => window.replayMini.currentScreen === 'playing');
  await score(3);
  const replay = await capture('replay-no-new-gems');
  assert.equal(replay.previous, '4'); assert.equal(replay.added, '+0'); assert.equal(replay.bank, '4');
  assert.equal(replay.tickets, '3'); assert.match(replay.explanation, /already earned 4/);
  await page.setViewportSize({ width: 320, height: 568 });
  await capture('replay-small-phone');
  for (const id of ['hy', 'de', 'ar', 'ja']) {
    await locale(id); await capture('replay-small-' + id);
  }
  await locale('en');
  await page.setViewportSize({ width: 390, height: 844 });
  await tap('retry');
  await page.waitForFunction(() => window.replayMini.currentScreen === 'playing');
  await score(5, false);
  await page.evaluate(() => window.replayMini.showExit());
  const exit = await capture('exit-pending-improvement');
  assert.equal(exit.bankLabel, 'New gems'); assert.equal(exit.added, '+1'); assert.equal(exit.bank, '4');
  await tap('continue');
  await page.evaluate(() => window.replayMini.checkpoint());
  await score(5);
  const improved = await capture('replay-new-best');
  assert.equal(improved.added, '+1'); assert.equal(improved.previous, '4'); assert.equal(improved.bank, '5');
  await tap('retry');
  await page.waitForFunction(() => window.replayMini.currentScreen === 'playing');
  await score(3);
  await tap('retry');
  await page.waitForFunction(() => window.replayMini.currentScreen === 'playing');
  await score(3);
  const beforeEmpty = await receipt();
  await tap('retry');
  assert.equal((await receipt()).screen, 'result');
  assert.equal((await receipt()).added, beforeEmpty.added);
  await page.screenshot({ path: new URL('empty-ticket-retry.png', output).pathname });
  checks.push({ name: 'empty-ticket-retains-result', ...(await receipt()) });
  // Close the ticket dialog using its real HUD button via keyboard focus.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.replayMini.panelInput.available('continue'));
  await tap('continue');
  await page.waitForFunction(() => !window.replayMini.active);
  // Full-claimed replay is a separate seeded save, reloaded through the real storage reader.
  await page.evaluate(() => {
    const key = 'get-them-out:player:rescue', data = JSON.parse(localStorage.getItem(key));
    data.data.puzzles['1'] = { best: '1.2e1', completed: true };
    data.data.gems = '1.2e1'; data.data.tickets = { amount: '5e0', nextAtMs: 0 };
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload(); await attach();
  console.log('Opening puzzle');
  await page.evaluate(() => window.replayMini.open(1));
  console.log('Opened');
  await score(12);
  const full = await capture('all-rewards-claimed');
  assert.equal(full.added, '+0'); assert.equal(full.explanation, 'All rewards already claimed.');
  await page.setViewportSize({ width: 320, height: 568 });
  await capture('all-claimed-small-phone');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: checks.length, errors }));
} finally {
  await writeFile(new URL('browser-results.json', output), JSON.stringify({ checks, errors }, null, 2) + '\n');
  await context.close();
  await browser.close();
}
