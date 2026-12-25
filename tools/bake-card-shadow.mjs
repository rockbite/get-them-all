// Bakes the drop shadow of Figma's "Panel/Card" (file Fm6gdzTyeQmDQ9BZUJzUQ4, Daily Quests 1069:105522):
// #362E29 at 24%, blur 5, offset y 2. Run `node tools/bake-card-shadow.mjs`, then `npm run assets:pack`.
//
// - card-shadow.9.png: under a card with a ten-unit corner radius.
// - card-shadow-r12.9.png: the same shadow under a twelve-unit radius, as on the event station rows and the
//   HUD speech bubbles (the Transit Chief callout's body, 678:113099).
// - callout-pointer.png and callout-pointer-shadow.png: the bubbles' cream pointer (component 678:106771), a
//   16 × 9 triangle whose tip is rounded to four units, and its shadow. Callers draw both shadows, then the body,
//   then the pointer, so the pointer's cream runs into the body without a seam.
//
// A Pixi blur filter cached as a texture is clipped to the card's own bounds and loses the shadow, and an
// uncached one re-blurs every card each frame. These images draw the same shadow from the atlas.
// A shadow covers its shape plus `pad` on every side; callers move it down by the Figma offset (2 units).
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

/** Atlas pixels per HUD unit, as in pack-hud.mjs. */
const density = 2;
const alpha = .24, blurValue = 5, color = [0x36, 0x2e, 0x29];
/** Figma blur value over Gaussian standard deviation, as measured for the clay plates in bake-clay.mjs. */
const blurPerSigma = 2.4;
/** Room around the shape for the blur, in units. Keep in step with DailyQuestsDialog's `shadowPad`. */
export const pad = 8;
/** Figma's speech-bubble pointer and the bubble's cream body colour. */
export const pointer = { width: 16, height: 9, tipRadius: 4 };
const cream = [0xfd, 0xf3, 0xe8];
/** The pointer's cream starts this far inside the body so the two shapes overlap instead of meeting on an edge. */
export const pointerOverlap = 1;

const s = density;

/** Coverage of `inside` over a width × height unit grid offset by `margin`, four samples per pixel. */
function coverage(width, height, margin, inside) {
  const w = (width + 2 * margin) * s, h = (height + 2 * margin) * s;
  const mask = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let hit = 0;
    for (const dy of [.25, .75]) for (const dx of [.25, .75]) hit += inside((i + dx) / s - margin, (j + dy) / s - margin) ? 1 : 0;
    mask[j * w + i] = hit / 4;
  }
  return { mask, w, h };
}

/** Separable Gaussian blur at the Figma blur value. */
function blur({ mask, w, h }) {
  const sigma = blurValue / blurPerSigma * s, reach = Math.ceil(sigma * 3), kernel = [];
  let sum = 0;
  for (let k = -reach; k <= reach; k++) { const v = Math.exp(-k * k / (2 * sigma * sigma)); kernel.push(v); sum += v; }
  const pass = (src, horizontal) => {
    const out = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let v = 0;
      for (let k = -reach; k <= reach; k++) {
        const x = horizontal ? i + k : i, y = horizontal ? j : j + k;
        if (x >= 0 && y >= 0 && x < w && y < h) v += src[y * w + x] * kernel[k + reach];
      }
      out[j * w + i] = v / sum;
    }
    return out;
  };
  return pass(pass(mask, true), false);
}

/** Writes `values` (0..1) as `rgb` at `opacity` into a PNG, with a one-pixel nine-patch border when `band` is given. */
function write(file, values, w, h, rgb, opacity, band) {
  const border = band ? 1 : 0;
  const png = new PNG({ width: w + 2 * border, height: h + 2 * border });
  png.data.fill(0);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const at = ((j + border) * png.width + i + border) * 4;
    png.data[at] = rgb[0]; png.data[at + 1] = rgb[1]; png.data[at + 2] = rgb[2];
    png.data[at + 3] = Math.round(255 * opacity * values[j * w + i]);
  }
  // The stretch band is the body's middle, clear of the corners and blur.
  if (band) for (let i = band[0]; i < band[1]; i++) {
    for (const at of [(i + 1) * 4, ((i + 1) * png.width) * 4]) png.data.set([0, 0, 0, 255], at);
  }
  writeFileSync(new URL('../assets/raw/hud/' + file, import.meta.url), PNG.sync.write(png));
  console.log(file, png.width + 'x' + png.height, 'pad', pad, 'units');
}

function cardShadow(radius, file) {
  /** A small card body: its corners and one stretchable unit band in each direction. */
  const body = 2 * radius + 4;
  const inside = (x, y) => {
    const cx = Math.min(Math.max(x, radius), body - radius), cy = Math.min(Math.max(y, radius), body - radius);
    return x >= 0 && y >= 0 && x <= body && y <= body && (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius;
  };
  const grid = coverage(body, body, pad, inside);
  write(file, blur(grid), grid.w, grid.h, color, alpha, [(pad + radius) * s, (pad + body - radius) * s]);
}

/** Figma rounds the tip with an arc tangent to both sides; above the chord through the tangent points the triangle is unchanged. */
function insidePointer(x, y) {
  const { width, height, tipRadius } = pointer, half = width / 2;
  if (y < 0 || y > height || Math.abs(x - half) > half * (1 - y / height)) return false;
  const side = Math.hypot(half, height);
  const centreY = height - tipRadius * side / half;
  const chordY = height - tipRadius * height / half * height / side;
  return y <= chordY || (x - half) ** 2 + (y - centreY) ** 2 <= tipRadius * tipRadius;
}

cardShadow(10, 'card-shadow.9.png');
cardShadow(12, 'card-shadow-r12.9.png');
const shadowGrid = coverage(pointer.width, pointer.height, pad, insidePointer);
write('callout-pointer-shadow.png', blur(shadowGrid), shadowGrid.w, shadowGrid.h, color, alpha);
const fill = coverage(pointer.width, pointer.height + pointerOverlap, 0, (x, y) => y < pointerOverlap || insidePointer(x, y - pointerOverlap));
write('callout-pointer.png', fill.mask, fill.w, fill.h, cream, 1);
