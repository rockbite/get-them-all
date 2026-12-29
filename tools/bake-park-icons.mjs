// Retained HUD atlas artwork; no vector drawing or canvas rasterization at runtime.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { blur } from './bake-clay.mjs';
import { bakeBuildProgress } from './bake-build-progress.mjs';
import { bakeRescueSafeZone } from './bake-rescue-safe-zone.mjs';

const size = 144, samples = 4;
const rounded = (x, y, left, top, right, bottom, r) => {
  const dx = Math.max(left + r - x, 0, x - right + r);
  const dy = Math.max(top + r - y, 0, y - bottom + r);
  return x >= left && x <= right && y >= top && y <= bottom && dx * dx + dy * dy < r * r;
};
function bake(name, inside, color) {
  const image = new PNG({ width: size, height: size });
  const mask = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++)
      if (inside(x + (sx + .5) / samples, y + (sy + .5) / samples)) mask[y * size + x] += 1 / samples ** 2;
  }
  const shade = blur(mask, size, size, 7, 0);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, face = mask[i];
    const shadow = .22 * shade[Math.max(0, y - 3) * size + x];
    const a = face + shadow * (1 - face), rgb = color(x, y, inside);
    image.data[i * 4] = a ? (rgb[0] * face + 82 * shadow * (1 - face)) / a : 0;
    image.data[i * 4 + 1] = a ? (rgb[1] * face + 45 * shadow * (1 - face)) / a : 0;
    image.data[i * 4 + 2] = a ? (rgb[2] * face + 26 * shadow * (1 - face)) / a : 0;
    image.data[i * 4 + 3] = a * 255;
  }
  writeFileSync(new URL('../assets/raw/hud/' + name + '.png', import.meta.url), PNG.sync.write(image));
}
// Preserve the selected generated artwork; only trim transparent padding and downsample for the HUD.
function bakeGeneratedIcon(file, alias, trimAlpha = 1) {
  const source = PNG.sync.read(readFileSync(new URL('../assets/raw/' + file, import.meta.url)));
  let left = source.width, top = source.height, right = -1, bottom = -1;
  for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
    if (source.data[(y * source.width + x) * 4 + 3] <= trimAlpha) continue;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < left) throw Error('Empty ' + alias + ' artwork');
  const step = Math.max(right - left + 1, bottom - top + 1) / (size - 16);
  const originX = (left + right + 1 - size * step) / 2;
  const originY = (top + bottom + 1 - size * step) / 2;
  const image = new PNG({ width: size, height: size });
  // Premultiplied area sampling keeps the original alpha without dark fringes.
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const x0 = originX + x * step, x1 = x0 + step, y0 = originY + y * step, y1 = y0 + step;
    let red = 0, green = 0, blue = 0, alpha = 0;
    for (let sy = Math.max(0, Math.floor(y0)); sy < Math.min(source.height, Math.ceil(y1)); sy++) {
      for (let sx = Math.max(0, Math.floor(x0)); sx < Math.min(source.width, Math.ceil(x1)); sx++) {
        const weight = (Math.min(x1, sx + 1) - Math.max(x0, sx)) * (Math.min(y1, sy + 1) - Math.max(y0, sy));
        const at = (sy * source.width + sx) * 4, a = source.data[at + 3] * weight;
        alpha += a; red += source.data[at] * a; green += source.data[at + 1] * a; blue += source.data[at + 2] * a;
      }
    }
    const at = (y * size + x) * 4;
    image.data[at] = alpha ? Math.round(red / alpha) : 0;
    image.data[at + 1] = alpha ? Math.round(green / alpha) : 0;
    image.data[at + 2] = alpha ? Math.round(blue / alpha) : 0;
    image.data[at + 3] = Math.round(alpha / (step * step));
  }
  writeFileSync(new URL('../assets/raw/hud/' + alias + '.png', import.meta.url), PNG.sync.write(image));
}
bakeGeneratedIcon('park/happiness-smile.png', 'park-happiness');
// Ignore nearly transparent export speckles when finding the ticket's visible bounds.
bakeGeneratedIcon('rescue/ticket-runner.png', 'rescue-ticket', 8);
bakeBuildProgress();
bakeRescueSafeZone();
bake('park-gate', (x, y) => rounded(x, y, 14, 57, 130, 87, 9) || rounded(x, y, 57, 14, 87, 130, 9),
  (x, y) => {
    const hub = Math.hypot(x - 72, y - 72) < 23;
    const shine = Math.max(0, 14 - y * .12);
    return hub ? [255, 157 + shine, 32] : [255 - y * .05, 145 - y * .2 + shine, 14];
  });

// A hammer marker, baked into the same atlas as all park HUD art.
bake('park-build', (x, y) => {
  const dx = x - 72, dy = y - 72;
  const u = 72 + dx * .76 + dy * .65, v = 72 - dx * .65 + dy * .76;
  return rounded(u, v, 61, 37, 83, 132, 9) || rounded(u, v, 29, 18, 115, 56, 10);
}, (_x, y) => [255 - y * .07, 246 - y * .2, 224 - y * .22]);
execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./bake-park-previews.ts', import.meta.url))], { stdio: 'inherit' });
