/** With npm run dev on port 5190, run node tools/sim/hud-dialog-visibility.cjs. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(path.resolve('trailer/node_modules/playwright'));

// Exercise the actual HUD update and hit testing. A widget test alone misses a parent hidden by a dialog.
async function checkCampaign(page) {
  await page.goto('http://localhost:5190/?webgl&vaultPreview=on&balloonOfferPreview=500');
  await page.waitForFunction(() => window.hudProbe?.hud.balloonOffer.root.visible);
  await page.evaluate(() => {
    const { game } = window.hudProbe;
    game.data.haykBalloonTestMode = 'on';
    game.savePlayerData();
  });
  await page.reload();
  await page.waitForFunction(() => {
    const tile = window.hudProbe?.hud.balloonOffer;
    return tile?.treatment && tile.root.visible && tile.root.alpha === 1;
  });
  const state = () => page.evaluate(() => {
    const { hud } = window.hudProbe;
    const items = [hud.balloonOffer.root, hud.vault.entry, hud.shop.door.generalButton, hud.boost.button.root,
      hud.mapEntry.root, hud.boxShop.entry, hud.progressBar.root, hud.questTrack.root];
    return {
      drawn: items.every(node => {
        for (let p = node; p; p = p.parent) if (!p.visible || !p.renderable || p.alpha === 0) return false;
        return true;
      }),
      input: hud.balloonOffer.root.getChildByLabel('balloon-offer', true)?.eventMode,
    };
  });
  assert.deepEqual(await state(), { drawn: true, input: 'static' });
  const tap = async id => {
    console.log('Checking', id);
    const point = await page.waitForFunction(id => {
      const { hud, view } = window.hudProbe;
      const node = hud.root.getChildByLabel(id, true);
      if (!node?.visible) return false;
      const b = node.getBounds();
      const x = (b.minX + b.maxX) / 2, y = (b.minY + b.maxY) / 2;
      const boundary = view.ui.renderer.events.rootBoundary;
      boundary.rootTarget = view.ui.stage.parent;
      return boundary.hitTest(x, y) === node && { x, y };
    }, id);
    const { x, y } = await point.jsonValue();
    await page.mouse.click(x, y);
  };
  await tap('slot-gear');
  await page.waitForFunction(() => window.hudProbe.hud.shop.doorOpen);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal((await state()).drawn, true, 'wheel upgrade pop-up');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.hudProbe.hud.shop.open);
  for (const [target, panel] of [['city-map', 'cityMap'], ['general-upgrades', 'general'], ['balloon-offer', 'adDialog']]) {
    await tap(target);
    await page.waitForFunction(key => window.hudProbe.hud[key]?.root.visible, panel);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await state(), { drawn: true, input: 'none' }, panel);
    await page.keyboard.press('Escape');
    await page.waitForFunction(key => !window.hudProbe.hud[key].root.visible, panel);
    assert.deepEqual(await state(), { drawn: true, input: 'static' }, panel);
  }
}

async function checkEvent(page) {
  await page.goto('http://localhost:5190/?webgl&ltePreview=hud');
  await page.waitForFunction(() => window.hudProbe?.lte?.modes.mode.kind === 'event');
  const result = await page.evaluate(async () => {
    const hud = window.hudProbe.lte.modes.activeHud;
    const { play } = hud.opt;
    const items = [hud.rankButton.root, hud.home.root, play.commerce.boost.root, play.play.dock, hud.rail];
    hud.goto('stages');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      open: hud.rewards.visible,
      drawn: items.every(node => {
        for (let p = node; p; p = p.parent) if (!p.visible || !p.renderable || p.alpha === 0) return false;
        return true;
      }),
      interactive: hud.venue.interactiveChildren,
    };
  });
  assert.deepEqual(result, { open: true, drawn: true, interactive: false });
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    // Expose the existing game objects only in this isolated preview browser.
    await page.route('**/src/main.ts*', async route => {
      const response = await route.fetch();
      const source = await response.text();
      const start = 'view.start(debug?.frame';
      assert.ok(source.includes(start), 'Expected game startup in the Vite dev module');
      await route.fulfill({ response, body: source.replace(start, 'window.hudProbe = { hud, game, lte, view }; ' + start) });
    });
    await checkCampaign(page);
    await checkEvent(page);
    console.log('Campaign and event HUD dialog checks passed.');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
