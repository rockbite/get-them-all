// npm run splash:export requires local Chrome and ffmpeg with libx264 and libwebp.
// Only the two generated files ship. The lab owns the poses, timing, lighting and shadows.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const fps = 60;
const output = 'assets/runtime/splash';
const frames = await mkdtemp(join(tmpdir(), 'logo-intro-'));
const server = await createServer({
  configFile: false, cacheDir: 'node_modules/.vite-splash', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, watch: null },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  page.on('pageerror', error => console.error(error));
  await page.goto(server.resolvedUrls.local[0] + 'lab/logo-intro/?webgl&splash');
  await page.waitForFunction(() => window.logoIntro);
  const duration = await page.evaluate(() => window.logoIntro.durations.rows);
  const count = Math.ceil(duration * fps);
  for (let frame = 0; frame <= count; frame++) {
    const png = await page.evaluate(time => {
      window.logoIntro.seek(time, 512, 512, 'rows', true);
      return document.querySelector('canvas').toDataURL().split(',')[1];
    }, frame / fps);
    await writeFile(join(frames, frame + '.png'), Buffer.from(png, 'base64'));
  }
  await mkdir(output, { recursive: true });
  const encode = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
  encode('-framerate', String(fps), '-i', join(frames, '%d.png'), '-frames:v', String(count),
    '-vf', 'scale=384:384:flags=lanczos', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output + '/intro.mp4');
  encode('-i', join(frames, count + '.png'), '-vf', 'scale=384:384:flags=lanczos',
    '-c:v', 'libwebp', '-quality', '85', output + '/logo.webp');
} finally {
  await browser?.close();
  await server.close();
  await rm(frames, { recursive: true, force: true });
}
