// Downsample the approved clay artwork into the shared HUD atlas. No runtime filters or vector drawing.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

function sprite(name, extent) {
  const source = PNG.sync.read(readFileSync(new URL('../assets/raw/park/build-progress/' + name + '.png', import.meta.url)));
  let left = source.width, top = source.height, right = -1, bottom = -1;
  // Measure the solid artwork, leaving a consistent small margin for its baked shadow.
  for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
    if (source.data[(y * source.width + x) * 4 + 3] < 128) continue;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < left) throw Error('Empty build progress sprite: ' + name);
  const margin = Math.ceil(Math.max(right - left, bottom - top) * .06);
  left -= margin; top -= margin; right += margin; bottom += margin;
  const step = Math.max(right - left + 1, bottom - top + 1) / extent;
  const width = Math.ceil((right - left + 1) / step), height = Math.ceil((bottom - top + 1) / step);
  const image = new PNG({ width, height });
  // Area sampling in premultiplied alpha preserves soft edges at phone resolution.
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = left + x * step, x1 = x0 + step, y0 = top + y * step, y1 = y0 + step;
    let red = 0, green = 0, blue = 0, alpha = 0;
    for (let sy = Math.max(0, Math.floor(y0)); sy < Math.min(source.height, Math.ceil(y1)); sy++) {
      for (let sx = Math.max(0, Math.floor(x0)); sx < Math.min(source.width, Math.ceil(x1)); sx++) {
        const weight = (Math.min(x1, sx + 1) - Math.max(x0, sx)) * (Math.min(y1, sy + 1) - Math.max(y0, sy));
        const at = (sy * source.width + sx) * 4, a = source.data[at + 3] * weight;
        alpha += a; red += source.data[at] * a; green += source.data[at + 1] * a; blue += source.data[at + 2] * a;
      }
    }
    const at = (y * width + x) * 4;
    image.data[at] = alpha ? red / alpha : 0;
    image.data[at + 1] = alpha ? green / alpha : 0;
    image.data[at + 2] = alpha ? blue / alpha : 0;
    image.data[at + 3] = alpha / (step * step);
  }
  writeFileSync(new URL('../assets/raw/hud/build-progress-' + name + '.png', import.meta.url), PNG.sync.write(image));
}

function connector(name, upper, lower) {
  const width = 224, height = 32, image = new PNG({ width, height });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const center = height / 2 + 5 * Math.sin(x / (width - 1) * Math.PI * 2);
    const distance = Math.abs(y + .5 - center), alpha = Math.max(0, Math.min(1, 6.5 - distance));
    const shade = Math.max(0, Math.min(1, (y + .5 - center + 6) / 12));
    const at = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) image.data[at + c] = upper[c] + (lower[c] - upper[c]) * shade;
    image.data[at + 3] = Math.round(alpha * 255);
  }
  writeFileSync(new URL('../assets/raw/hud/build-progress-' + name + '.png', import.meta.url), PNG.sync.write(image));
}

export function bakeBuildProgress() {
  sprite('built', 80); sprite('future', 80); sprite('current', 104);
  sprite('next', 136); sprite('hammer', 124); sprite('flag', 60);
  connector('path-built', [255, 181, 70], [246, 150, 34]);
  connector('path-future', [240, 218, 184], [230, 207, 173]);
}
