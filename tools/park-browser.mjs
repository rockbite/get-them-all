// Isolated, persistent local acceptance session. JSON commands on stdin keep one browser/page alive.
import { chromium } from 'playwright-core';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.PARK_QA_DPR ?? 2),
  isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
const output = resolve('output/park-validation');
mkdirSync(output, { recursive: true });
await page.goto('http://127.0.0.1:5193/?webgl=1');
await page.waitForFunction(() => !!window.__GET_THEM_OUT__);
console.log('READY');
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  try {
    const c = JSON.parse(line);
    let result;
    if (c.action === 'snapshot') {
      await page.waitForFunction(() => !!window.__GET_THEM_OUT__);
      result = await page.evaluate(() => window.__GET_THEM_OUT__.snapshot());
      writeFileSync(resolve(output, 'last-snapshot.json'), JSON.stringify(result, null, 2));
      if (!c.full) result = { active: result.active, screen: result.screen, gems: result.gems,
        labels: result.labels, build: result.build, stats: result.stats, errors };
    } else if (c.action === 'shot') {
      if (!/^[a-z0-9-]+$/.test(c.name)) throw Error('Invalid screenshot name');
      result = resolve(output, c.name + '.png'); await page.screenshot({ path: result, scale: 'css' });
    } else if (c.action === 'tap') await page.touchscreen.tap(c.x, c.y);
    else if (c.action === 'drag') {
      await page.mouse.move(c.x, c.y); await page.mouse.down();
      await page.mouse.move(c.toX, c.toY, { steps: c.steps ?? 30 }); await page.mouse.up();
    } else if (c.action === 'wheel') { await page.mouse.move(c.x ?? 195, c.y ?? 300); await page.mouse.wheel(c.dx ?? 0, c.dy); }
    else if (c.action === 'key') await page.keyboard.press(c.key);
    else if (c.action === 'console') {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      await page.keyboard.press('Backquote');
      const input = page.locator('input[aria-label="Command"]:enabled');
      await input.fill(c.command); await input.press('Enter');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    } else if (c.action === 'evaluate') result = await page.evaluate(c.source);
    else if (c.action === 'resize') await page.setViewportSize({ width: c.width, height: c.height });
    else if (c.action === 'reload') { await page.reload(); await page.waitForFunction(() => !!window.__GET_THEM_OUT__); }
    else if (c.action === 'wait') await page.waitForTimeout(Math.min(10000, c.ms));
    else if (c.action === 'quit') { await context.close(); break; }
    else throw Error('Unknown browser command');
    console.log(JSON.stringify({ ok: true, action: c.action, result }));
  } catch (error) { console.log(JSON.stringify({ ok: false, error: String(error) })); }
}
process.exit(0);
