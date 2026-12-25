// Bakes the HUD tile backgrounds and tile widgets in assets/raw/hud from the Figma "HUD kit · main components"
// (file Fm6gdzTyeQmDQ9BZUJzUQ4, page 📱 UI Screens): HUD/Tile bg (1049:104866), HUD widget/Alert (997:102597),
// HUD widget/Ad (997:102570), HUD widget/Ribbon (997:102583), HUD widget/Amount (1009:103204),
// HUD widget/Sale tag (1074:108775), HUD widget/Inner pill (1015:103258) and HUD tile/Status pill (970:8459),
// and the balloon offer's capsule (1179:99455) as a nine-patch.
// Run `node tools/bake-hud-tiles.mjs`, then `npm run assets:pack`.
//
// The plates are drawn here from the layer values, as tools/bake-clay.mjs does for the buttons. Text, icons and
// sparkles are not baked: the game draws them on top so they can be translated and change on their own.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { blur, cover, density } from './bake-clay.mjs';

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const samples = 8;

/** Coverage of a polygon given in pixel units. */
function coverPolygon(w, h, points) {
  const out = new Float32Array(w * h);
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const inside = (x, y) => {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  for (let py = Math.max(0, Math.floor(Math.min(...ys))); py < Math.min(h, Math.ceil(Math.max(...ys))); py++) {
    for (let px = Math.max(0, Math.floor(Math.min(...xs))); px < Math.min(w, Math.ceil(Math.max(...xs))); px++) {
      let n = 0;
      for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
        if (inside(px + (sx + .5) / samples, py + (sy + .5) / samples)) n++;
      }
      out[py * w + px] = n / (samples * samples);
    }
  }
  return out;
}

/** Coverage of a rectangle `[x0, y0, x1, y1]` in pixels whose corners have their own radii: top-left, top-right, bottom-right, bottom-left. */
function coverCorners(w, h, [x0, y0, x1, y1], [tl, tr, br, bl]) {
  const out = new Float32Array(w * h);
  const inside = (x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const left = x < (x0 + x1) / 2, upper = y < (y0 + y1) / 2;
    const r = upper ? (left ? tl : tr) : (left ? bl : br);
    const dx = left ? Math.max(0, x0 + r - x) : Math.max(0, x - (x1 - r));
    const dy = upper ? Math.max(0, y0 + r - y) : Math.max(0, y - (y1 - r));
    return dx * dx + dy * dy <= r * r;
  };
  for (let py = Math.max(0, Math.floor(y0)); py < Math.min(h, Math.ceil(y1)); py++) {
    for (let px = Math.max(0, Math.floor(x0)); px < Math.min(w, Math.ceil(x1)); px++) {
      let n = 0;
      for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
        if (inside(px + (sx + .5) / samples, py + (sy + .5) / samples)) n++;
      }
      out[py * w + px] = n / (samples * samples);
    }
  }
  return out;
}

/**
 * Draws layers, bottom to top, on a canvas of `width` × `height` units with `pad` units of room for shadows.
 * Each layer is a rounded rectangle `rect: [x, y, width, height, radius]` in body units, or a `polygon`, with a
 * `fill` that is a colour or a function of the point's position across the body (0–1 on each axis). The radius may
 * be one number or the four corners [top-left, top-right, bottom-right, bottom-left]. A layer may carry a drop
 * `shadow`, or a list of them, and an `inner` shadow, all in Figma's terms.
 */
function bake(width, height, pad, layers) {
  const s = density, w = Math.round((width + pad.left + pad.right) * s), h = Math.round((height + pad.top + pad.bottom) * s);
  const out = new Float32Array(w * h * 4);
  const over = (i, color, alpha) => {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = color[c] * alpha + out[i * 4 + c] * (1 - alpha);
    out[i * 4 + 3] = alpha + out[i * 4 + 3] * (1 - alpha);
  };
  const px = (x, y) => [(pad.left + x) * s, (pad.top + y) * s];
  const shapeCover = (layer, dx = 0, dy = 0, grow = 0) => {
    if (layer.polygon) return coverPolygon(w, h, layer.polygon.map(([x, y]) => px(x + dx, y + dy)));
    const [x, y, bw, bh, r] = layer.rect, [x0, y0] = px(x + dx - grow, y + dy - grow);
    const box = [x0, y0, x0 + (bw + 2 * grow) * s, y0 + (bh + 2 * grow) * s];
    if (Array.isArray(r)) return coverCorners(w, h, box, r.map(v => (v + grow) * s));
    return cover(w, h, [...box, (r + grow) * s])[0];
  };
  for (const layer of layers) {
    // Figma stacks several drop shadows on one layer; each may also be offset sideways.
    for (const shadow of [layer.shadow ?? []].flat()) {
      const { color, alpha, x = 0, y = 0, blur: amount, spread = 0 } = shadow;
      const cast = blur(shapeCover(layer, x, y, spread), w, h, amount * s, 0), tint = rgb(color);
      for (let i = 0; i < w * h; i++) if (cast[i]) over(i, tint, alpha * cast[i]);
    }
    const body = shapeCover(layer);
    // An inner shadow is the shape's outside, moved by its offset, blurred and kept inside the shape.
    const inner = layer.inner && blur(shapeCover(layer, 0, layer.inner.y).map(v => 1 - v), w, h, layer.inner.blur * s, 1);
    const [bx, by, bw, bh] = layer.rect ?? [0, 0, width, height];
    for (let i = 0; i < w * h; i++) {
      if (!body[i]) continue;
      const u = ((i % w) / s - pad.left - bx) / bw, v = (Math.floor(i / w) / s - pad.top - by) / bh;
      const fill = typeof layer.fill === 'function' ? layer.fill(u, v) : [rgb(layer.fill), layer.alpha ?? 1];
      let [color, alpha] = fill;
      if (inner) color = mix(color, rgb(layer.inner.color), layer.inner.alpha * inner[i]);
      over(i, color, alpha * body[i]);
    }
  }
  return { w, h, out };
}

function png({ w, h, out }, guides) {
  const border = guides ? 1 : 0, png = new PNG({ width: w + 2 * border, height: h + 2 * border });
  png.data.fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((y + border) * (w + 2 * border) + x + border) * 4, a = out[i + 3];
    for (let c = 0; c < 3; c++) png.data[o + c] = a ? Math.round(Math.min(1, out[i + c] / a) * 255) : 0;
    png.data[o + 3] = Math.round(a * 255);
  }
  if (guides) {
    // The stretch bands start at `x` and `y`, `width` and `height` units long: one unit across and one pixel down
    // unless given.
    const mark = (x, y) => png.data.set([0, 0, 0, 255], (y * (w + 2) + x) * 4);
    const across = Math.round((guides.width ?? 1) * density), down = guides.height ? Math.round(guides.height * density) : 1;
    for (let i = 0; i < across; i++) mark(1 + guides.x * density + i, 0);
    for (let i = 0; i < down; i++) mark(0, 1 + Math.floor(guides.y * density) + i);
  }
  return png;
}

/** The points of an SVG path of M, L and C commands, its curves cut into short lines, moved `dx` across. */
function outline(d, dx = 0) {
  const points = [];
  for (const [, command, args] of d.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const n = args.trim().split(/[\s,]+/).map(Number);
    if (command !== 'C') { points.push([n[0] + dx, n[1]]); continue; }
    const [x0, y0] = points.at(-1);
    for (let step = 1; step <= 12; step++) {
      const t = step / 12, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
      points.push([a * x0 + b * (n[0] + dx) + c * (n[2] + dx) + e * (n[4] + dx), a * y0 + b * n[1] + c * n[3] + e * n[5]]);
    }
  }
  return points;
}

/** Room for each drop shadow, in units. The game offsets the plates by `left` and `top`. */
export const tilePad = { left: 7, top: 5, right: 7, bottom: 10 };
export const alertPad = { left: 3, top: 2, right: 3, bottom: 5 };
export const ribbonPad = { left: 3, top: 2, right: 3, bottom: 5 };
export const saleTagPad = { left: 5, top: 3, right: 5, bottom: 8 };
export const innerPillPad = { left: 3, top: 2, right: 3, bottom: 5 };

const tileShadow = { color: '#362e29', alpha: .24, y: 2, blur: 5 };
const face = (fill, round = false) => ({ rect: [0, 0, 48, 48, round ? 24 : 12], fill, shadow: tileShadow });
const vertical = (base, top, topAlpha, bottomAlpha) => (_, v) =>
  [mix(rgb(base), rgb(top), topAlpha + (bottomAlpha - topAlpha) * v), 1];
const horizontal = (from, to) => u => [mix(rgb(from), rgb(to), Math.min(1, Math.max(0, u))), 1];
/** A wash whose colour also changes: `from` at full `fromAlpha` on top, fading to `to` at 0 at the bottom. */
const verticalWash = (base, from, to, fromAlpha) => (_, v) =>
  [mix(rgb(base), mix(rgb(from), rgb(to), v), fromAlpha * (1 - v)), 1];
const pink = horizontal('#ff4fa3', '#ff8a3d'), green = horizontal('#67bd3f', '#6de98e');
const ribbonShadow = { color: '#4e2a44', alpha: .45, y: 1, blur: 2.5 };

export const plates = {
  // HUD/Tile bg. Offer: a #ffc72d wash at 55% fading out downwards. Shop: #ff7a27 at 38% growing in downwards over #ffd079.
  // Offer-2 (1218:127500), the event action offer: #fe5991 at 100% on top, turning into #ffc72d as it fades out downwards.
  'tile-plain': [48, 48, tilePad, [face('#fdf3e8')]],
  'tile-offer': [48, 48, tilePad, [face(vertical('#fdf3e8', '#ffc72d', .55, 0))]],
  'tile-offer-2': [48, 48, tilePad, [face(verticalWash('#fdf3e8', '#fe5991', '#ffc72d', 1))]],
  'tile-shop': [48, 48, tilePad, [face(vertical('#ffd079', '#ff7a27', 0, .38))]],
  'tile-round': [48, 48, tilePad, [face('#fdf3e8', true)]],
  'tile-active': [48, 48, tilePad, [face('#ffd477')]],
  // HUD widget/Alert · Upgrade (1328:108318): the Action alert's red plate over its dark red back, with the white
  // rounded arrow "Union" in place of the "!". Every value is Figma's; the arrow is its vector path.
  'alert-upgrade': [18, 18, alertPad, [
    { rect: [0, 0, 18, 18, 4.909], fill: '#b13333', shadow: { color: '#000000', alpha: .25, y: 2.4545, blur: 1.5545 } },
    { rect: [0, 0, 18, 18, 4.909], fill: '#e84c4c', inner: { color: '#ff5e5e', alpha: 1, y: .8182, blur: .8182 } },
    { polygon: outline('M6.96191 8.87067C5.68606 8.87038 5.07098 7.30646 6.00488 6.43707L9.29297 3.37653C9.83229 2.87482 10.6677 2.87482 11.207 3.37653L14.4951 6.43707C15.429 7.30645 14.8139 8.87037 13.5381 8.87067L13.0586 8.87067L13.0586 11.5884C13.0586 12.3642 12.43 12.9935 11.6543 12.9937L8.84375 12.9937C8.06786 12.9936 7.43848 12.3643 7.43848 11.5884L7.43848 8.87067L6.96191 8.87067Z', -1.55469),
      fill: '#ffffff', shadow: [{ color: '#000000', alpha: .3, blur: 1.0678 }, { color: '#000000', alpha: .3, y: .562, blur: .6744 }] },
  ]],
  // HUD widget/Ad: the cream disc behind the video or ticket icon.
  'ad-badge': [18, 18, alertPad, [
    { rect: [0, 0, 18, 18, 9], fill: '#faefe3', inner: { color: '#ffffff', alpha: 1, y: 1, blur: .5 },
      shadow: { color: '#000000', alpha: .25, y: 1, blur: 2.5 } },
  ]],
  // HUD widget/Ribbon and Amount · Short.
  'ribbon-green': [29.5, 12.5, ribbonPad, [{ rect: [0, 0, 29.5, 12.5, 6.25], fill: green, shadow: ribbonShadow }]],
  'ribbon-pink': [29.5, 12.5, ribbonPad, [{ rect: [0, 0, 29.5, 12.5, 6.25], fill: pink, shadow: ribbonShadow }]],
  'amount-green-short': [17.5, 12.5, ribbonPad, [{ rect: [0, 0, 17.5, 12.5, 6.25], fill: green, shadow: ribbonShadow }]],
  // HUD widget/Sale tag: the pink tag with its punched hole. The game tilts it for the Tilted style.
  'sale-tag': [33, 12.5, saleTagPad, [
    { rect: [0, 0, 33, 12.5, 6.25], fill: pink, shadow: { color: '#4e2a44', alpha: .45, y: 2, blur: 5 } },
    { rect: [3.2, 4.75, 3, 3, 1.5], fill: '#ffedf5', inner: { color: '#4f2945', alpha: .6, y: .6, blur: .6 } },
  ]],
};

/**
 * Plates exported as nine-patches: [width, height, pad, layers, stretch], with the stretch bands in body units.
 * Drawn at their Figma size they match Figma exactly; the bands only stretch when the game asks for more room.
 */
export const ninePatches = {
  // Figma "T:balloon" › Capsule (1179:99455): the balloon offer's 114 × 62 violet-to-pink capsule, corners 24, 18, 24
  // and 12, a warm #fdc789 inner shadow 2 below the top and two drop shadows. It stretches between its corners, so a
  // wider capsule keeps an even violet-to-pink wash.
  'balloon-plate': [114, 62, { left: 8, top: 6, right: 9, bottom: 11 }, [{
    rect: [0, 0, 114, 62, [24, 18, 24, 12]], fill: horizontal('#9b6bff', '#ff7fcb'),
    inner: { color: '#fdc789', alpha: 1, y: 2, blur: 2 },
    shadow: [{ color: '#362e29', alpha: .35, y: 3, blur: 6 }, { color: '#3b2b24', alpha: .4, x: 1, y: 1, blur: 4 }],
  }], { x: 24, y: 24, width: 66, height: 14 }],
};

/** Plain-colour pills that stretch sideways: [body height, radius, pad, fill, alpha, shadow]. */
export const pills = {
  // HUD widget/Inner pill: Count and Level (blue), Rank (gold) and Timer (dark).
  'pill-blue': [11, 5.5, innerPillPad, '#4397ee', 1, ribbonShadow],
  'pill-gold': [11, 5.5, innerPillPad, '#ffc852', 1, ribbonShadow],
  'pill-dark': [11, 5.5, innerPillPad, '#352f2a', .88, ribbonShadow],
  // HUD tile/Status pill and HUD widget/Name · Pill, and the Progress pill's orange fill.
  'status-dark': [14, 7, { left: 0, top: 0, right: 0, bottom: 0 }, '#352f2a', .78],
  'status-orange': [14, 7, { left: 0, top: 0, right: 0, bottom: 0 }, '#fe790d', .85],
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = fileURLToPath(new URL('../assets/raw/hud/', import.meta.url));
  for (const [name, [width, height, pad, layers]] of Object.entries(plates)) {
    writeFileSync(out + name + '.png', PNG.sync.write(png(bake(width, height, pad, layers))));
    console.log(name + '.png');
  }
  for (const [name, [width, height, pad, layers, stretch]] of Object.entries(ninePatches)) {
    const guides = { ...stretch, x: pad.left + stretch.x, y: pad.top + stretch.y };
    writeFileSync(out + name + '.9.png', PNG.sync.write(png(bake(width, height, pad, layers), guides)));
    console.log(name + '.9.png');
  }
  for (const [name, [height, radius, pad, fill, alpha, shadow]] of Object.entries(pills)) {
    const width = 2 * radius + 1;
    const art = bake(width, height, pad, [{ rect: [0, 0, width, height, radius], fill, alpha, shadow }]);
    writeFileSync(out + name + '.9.png', PNG.sync.write(png(art, { x: pad.left + radius, y: pad.top + height / 2 })));
    console.log(name + '.9.png');
  }
}
