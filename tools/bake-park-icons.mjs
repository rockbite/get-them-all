// Retained HUD atlas artwork; no vector drawing or canvas rasterization at runtime.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { blur } from './bake-clay.mjs';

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
bake('park-heart', (px, py) => {
  const x = (px - 72) / 51, y = (78 - py) / 51;
  return (x * x + y * y - 1) ** 3 - x * x * y ** 3 <= 0;
}, (x, y, inside) => {
  const edge = !inside(x - 2, y) || !inside(x + 2, y) || !inside(x, y + 2);
  const shine = Math.exp(-((x - 43) ** 2 / 900 + (y - 28) ** 2 / 450)) * 34;
  return [Math.min(255, 253 - y * .10 + shine), 112 - y * .38 + shine, 158 - y * .26 + shine].map(c => c * (edge ? .9 : 1));
});
bake('park-gate', (x, y) => rounded(x, y, 14, 57, 130, 87, 9) || rounded(x, y, 57, 14, 87, 130, 9),
  (x, y) => {
    const hub = Math.hypot(x - 72, y - 72) < 23;
    const shine = Math.max(0, 14 - y * .12);
    return hub ? [255, 157 + shine, 32] : [255 - y * .05, 145 - y * .2 + shine, 14];
  });
