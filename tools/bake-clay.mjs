// Bakes the clay button plates in assets/raw/hud from the Figma "Button" set
// (file Fm6gdzTyeQmDQ9BZUJzUQ4, node 11:43). Run `node tools/bake-clay.mjs`, then `npm run assets:pack`.
//
// Figma's PNG export places these plates on a white matte and 0.4 px off the pixel grid, so the plates
// are drawn here from the same layer values instead: a darker back plate, a lighter face two units
// shorter, one drop shadow and two one-unit inner shadows along the face's top and bottom.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';

/** Atlas pixels per HUD unit, as in pack-hud.mjs. */
export const density = 2;
export const radius = 12;
/** How far the back plate shows below the face, in units. */
export const edge = 2;
/** Room for the drop shadow around the body, in units. HudKit.clay() offsets the plate by the same amounts. */
export const pad = { left: 4, top: 2, right: 4, bottom: 5 };
/** Drop shadow on the back plate: black at 20%, one unit down, blur 2.7 and spread 1. */
const shadow = { alpha: .2, y: 1, blur: 2.7, spread: 1 };

/** The State variants of Figma's Button set. Inner shadows are one unit long with blur 0.8. */
export const plates = {
  green: { node: '24:12081', back: '#5fa646', face: '#a3e087', light: ['#f4ffc4', .76], dark: ['#5fa646', .72] },
  yellow: { node: '24:11999', back: '#e67614', face: '#ffd665', light: ['#ffefae', 1], dark: ['#e67614', .67] },
  blue: { node: '24:12165', back: '#5279cf', face: '#a6d0ff', light: ['#d2f3ff', .95], dark: ['#5279cf', .66] },
  gray: { node: '24:12187', back: '#817c79', face: '#c8c2bb', light: ['#fff9f2', .54], dark: ['#817c79', .8] },
  peach: { node: '52:27562', back: '#c57e58', face: '#fbdab3', light: ['#ffebcc', 1], dark: ['#c3774e', .7] },
  red: { node: '52:27667', back: '#b13131', face: '#e84c4c', light: ['#ffa68b', .81], dark: ['#b03131', .72] },
  // Max is a flat plate without an edge or shadow.
  max: { node: '24:12195', flat: '#e3dacf' },
};

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const samples = 8;
/** Figma blur value over Gaussian standard deviation. 2.4 fits Figma's own 2x exports of these plates best. */
const blurPerSigma = 2.4;

/**
 * Coverage of rounded rectangles [x0, y0, x1, y1, radius] (pixel units) over every pixel of a canvas.
 * Shapes are listed bottom to top and each subsample counts only for the topmost shape that holds it,
 * so a lower shape never shows through the antialiased edge of the one above.
 */
export function cover(w, h, ...shapes) {
  const out = shapes.map(() => new Float32Array(w * h));
  const inside = (x, y, [x0, y0, x1, y1, r]) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const dx = Math.max(x0 + r - x, 0, x - (x1 - r)), dy = Math.max(y0 + r - y, 0, y - (y1 - r));
    return dx * dx + dy * dy <= r * r;
  };
  const left = Math.max(0, Math.floor(Math.min(...shapes.map(s => s[0])))), top = Math.max(0, Math.floor(Math.min(...shapes.map(s => s[1]))));
  const right = Math.min(w, Math.ceil(Math.max(...shapes.map(s => s[2])))), bottom = Math.min(h, Math.ceil(Math.max(...shapes.map(s => s[3]))));
  for (let py = top; py < bottom; py++) for (let px = left; px < right; px++) {
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
      const x = px + (sx + .5) / samples, y = py + (sy + .5) / samples;
      for (let k = shapes.length - 1; k >= 0; k--) {
        if (inside(x, y, shapes[k])) { out[k][py * w + px] += 1 / (samples * samples); break; }
      }
    }
  }
  return out;
}

/** Separable Gaussian blur of a Figma blur value in pixels. Pixels beyond the canvas read `outside`. */
export function blur(src, w, h, value, outside) {
  const sigma = value / blurPerSigma;
  const reach = Math.ceil(sigma * 3), kernel = [];
  let sum = 0;
  for (let i = -reach; i <= reach; i++) { const k = Math.exp(-i * i / (2 * sigma * sigma)); kernel.push(k); sum += k; }
  const pass = (from, horizontal) => {
    const to = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -reach; i <= reach; i++) {
        const sx = horizontal ? x + i : x, sy = horizontal ? y : y + i;
        v += kernel[i + reach] * (sx < 0 || sy < 0 || sx >= w || sy >= h ? outside : from[sy * w + sx]);
      }
      to[y * w + x] = v / sum;
    }
    return to;
  };
  return pass(pass(src, true), false);
}

/**
 * Draws one plate whose body is `width` × `height` units with its top-left at pixel (x, y) of a
 * `canvasWidth` × `canvasHeight` canvas. Returns premultiplied RGBA in 0–1.
 */
export function render(plate, width, height, x, y, canvasWidth, canvasHeight) {
  const w = canvasWidth, h = canvasHeight, s = density, out = new Float32Array(w * h * 4);
  const over = (i, color, alpha) => {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = color[c] * alpha + out[i * 4 + c] * (1 - alpha);
    out[i * 4 + 3] = alpha + out[i * 4 + 3] * (1 - alpha);
  };
  const right = x + width * s, bottom = y + height * s, r = radius * s;
  if (plate.flat) {
    const [plateCover] = cover(w, h, [x, y, right, bottom, r]), color = rgb(plate.flat);
    for (let i = 0; i < w * h; i++) if (plateCover[i]) over(i, color, plateCover[i]);
    return out;
  }
  // Back plate: the full body less its top unit. The face: the full body less the edge.
  const backTop = y + 1 * s, faceBottom = bottom - edge * s;
  const grow = shadow.spread * s, drop = shadow.y * s;
  const [cast] = cover(w, h, [x - grow, backTop - grow + drop, right + grow, bottom + grow + drop, r + grow]);
  const castBlur = blur(cast, w, h, shadow.blur * s, 0);
  const [back, face] = cover(w, h, [x, backTop, right, bottom, r], [x, y, right, faceBottom, r]);
  // An inner shadow is the shape's outside, moved by its offset, blurred and kept inside the face.
  const inner = offset => blur(cover(w, h, [x, y + offset * s, right, faceBottom + offset * s, r])[0].map(v => 1 - v),
    w, h, .8 * s, 1);
  const light = inner(1), dark = inner(-1);
  const backColor = rgb(plate.back), faceColor = rgb(plate.face);
  const lightColor = rgb(plate.light[0]), darkColor = rgb(plate.dark[0]);
  for (let i = 0; i < w * h; i++) {
    if (castBlur[i]) over(i, [0, 0, 0], shadow.alpha * castBlur[i]);
    const body = back[i] + face[i];
    if (!body) continue;
    const color = [...faceColor];
    for (const [tint, a] of [[lightColor, plate.light[1] * light[i]], [darkColor, plate.dark[1] * dark[i]]]) {
      for (let c = 0; c < 3; c++) color[c] += (tint[c] - color[c]) * a;
    }
    // Back and face share one coverage, so the edge colour comes from whichever of them holds each subsample.
    over(i, [0, 1, 2].map(c => (color[c] * face[i] + backColor[c] * back[i]) / body), body);
  }
  return out;
}

/** The smallest body whose corners and edge leave a one-unit band to stretch on each axis. */
export function template(plate) {
  const p = plate.flat ? { left: 0, top: 0, right: 0, bottom: 0 } : pad;
  const width = 2 * radius + 1, height = 2 * radius + 1 + (plate.flat ? 0 : edge);
  return { pad: p, width, height, stretchX: p.left + radius, stretchY: p.top + radius };
}

/** A pack-hud nine-patch: the art inside a one-pixel border whose black top and left marks stretch. */
export function ninePatch(plate) {
  const t = template(plate), s = density;
  const w = (t.width + t.pad.left + t.pad.right) * s, h = (t.height + t.pad.top + t.pad.bottom) * s;
  const art = render(plate, t.width, t.height, t.pad.left * s, t.pad.top * s, w, h);
  const png = new PNG({ width: w + 2, height: h + 2 });
  png.data.fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((y + 1) * (w + 2) + x + 1) * 4, a = art[i + 3];
    for (let c = 0; c < 3; c++) png.data[o + c] = a ? Math.round(Math.min(1, art[i + c] / a) * 255) : 0;
    png.data[o + 3] = Math.round(a * 255);
  }
  const mark = (x, y) => png.data.set([0, 0, 0, 255], (y * (w + 2) + x) * 4);
  for (let i = 0; i < s; i++) { mark(1 + t.stretchX * s + i, 0); mark(0, 1 + t.stretchY * s + i); }
  return png;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = fileURLToPath(new URL('../assets/raw/hud/', import.meta.url));
  for (const [name, plate] of Object.entries(plates)) {
    writeFileSync(out + `clay-${name}.9.png`, PNG.sync.write(ninePatch(plate)));
    console.log(`clay-${name}.9.png`);
  }
}
