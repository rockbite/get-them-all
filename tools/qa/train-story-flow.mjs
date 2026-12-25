import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

/** Acceptance playback in a disposable local profile; no grants or authored puzzle changes. */
export async function runChapter(page, output, errors) {
  const log = [];
  const state = () => page.evaluate(() => window.__GET_THEM_OUT__.snapshot());
  const wait = predicate => page.waitForFunction(predicate, undefined, { timeout: 30000 });
  const capture = name => page.screenshot({ path: new URL(name + '.png', output).pathname });
  async function report(event) {
    const s = await state();
    const row = { event, gems: s.gems, completed: s.build.completed, pending: s.build.pending,
      levels: s.levels.filter(l => l.status === 'completed').length };
    log.push(row); console.log(JSON.stringify(row));
    await writeFile(new URL('chapter-results.json', output), JSON.stringify({ log, errors }, null, 2));
  }
  async function command(text) {
    await page.keyboard.press('Backquote');
    await page.locator('input').last().fill(text);
    await page.keyboard.press('Enter');
  }
  async function action() {
    const b = (await state()).build.action.bounds;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(150);
  }
  async function reload() {
    await page.reload({ waitUntil: 'networkidle' });
    await wait(() => !!window.__GET_THEM_OUT__);
  }
  async function solve(id) {
    await wait(() => window.__GET_THEM_OUT__.snapshot().active);
    if (id <= 2) {
      await wait(() => window.__GET_THEM_OUT__.snapshot().labels.includes('Got it'));
      await page.mouse.click(195, 608);
      await page.waitForTimeout(500);
    }
    const result = await page.evaluate(() => window.__GET_THEM_OUT__.solve());
    assert.equal(result.id, id); assert.equal(result.rescued, result.total); assert.equal(result.lost, 0);
    await wait(() => window.__GET_THEM_OUT__.snapshot().screen === 'result');
    await capture('puzzle-' + id + '-result');
    await page.mouse.click(195, 560);
    await wait(() => !window.__GET_THEM_OUT__.snapshot().active);
    await report('puzzle-' + id);
  }

  // This reset only affects the dedicated QA Chrome profile launched for this script.
  await Promise.all([page.waitForEvent('load'), command('reset')]);
  await page.waitForLoadState('networkidle');
  await wait(() => !!window.__GET_THEM_OUT__ && window.__GET_THEM_OUT__.snapshot().active);
  assert.equal((await state()).level, 1);
  await solve(1);
  assert.equal((await state()).build.tab, 'build');
  await capture('quest-1-before');

  let nextPuzzle = 2;
  for (let id = 1; id <= 8; id++) {
    let s = await state();
    while (!s.build.action.enabled) {
      await page.mouse.click(290, 799);
      assert.equal((await state()).build.tab, 'rescue');
      s = await state();
      const gate = s.map.levels.find(l => l.id === nextPuzzle);
      assert(s.map.visibleLevels.includes(nextPuzzle), 'Current level is visible in Rescue map');
      await page.mouse.click(gate.x, gate.y - 60);
      await solve(nextPuzzle++);
      // A shortfall keeps the player on the Rescue map; inspect the Build cost again.
      if ((await state()).build.tab !== 'build') await page.mouse.click(100, 799);
      await page.waitForTimeout(150);
      s = await state();
    }
    const wallet = Number(s.gems);
    await action();
    s = await state();
    assert.equal(s.build.pending, null); assert.equal(s.build.completed, id);
    assert(Number(s.gems) < wallet);
    assert((await state()).build.scene.busy);
    await capture('quest-' + id + '-animated');
    // Duplicate taps cannot debit or complete an extra quest.
    const after = (await state()).gems;
    await action();
    assert.equal((await state()).gems, after);
    if (id === 3) {
      await page.mouse.click(290, 799);
      const paused = (await state()).build.scene.animationTime;
      await page.waitForTimeout(450);
      assert.equal((await state()).build.scene.animationTime, paused);
      await page.mouse.click(100, 799);
    }
    await wait(() => !window.__GET_THEM_OUT__.snapshot().build.scene.busy);
    assert.equal((await state()).build.pending, null);
    await capture('quest-' + id + '-complete');
    await report('quest-' + id + '-complete');
    if (id === 1 || id === 5) {
      const balance = (await state()).gems;
      await reload(); s = await state();
      assert.equal(s.gems, balance); assert.equal(s.build.completed, id);
      assert.equal(s.build.pending, null);
      await report('quest-' + id + '-completed-reload');
    }
  }
  const final = await state();
  assert.equal(final.build.completed, 8); assert.equal(Number(final.gems), 0);
  assert.equal(final.levels.filter(l => l.status === 'completed').length, 10);
  await reload();
  assert.equal((await state()).build.completed, 8); assert.equal(Number((await state()).gems), 0);
  assert.equal(errors.length, 0, errors.join('\n'));
  await report('chapter-complete-reload');
}
