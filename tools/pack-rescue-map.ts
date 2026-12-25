import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';
import { rescueLayouts } from '../src/game/minigame/RescueLayout';
import { rescueRoadHeight, rescueRoadStop, rescueRoadTileHeight, rescueRoadWidth } from '../src/ui/home/RescueRoadLayout';

// Split and resize the approved transparent source sheet into atlas-ready sprites.
// Premultiplied area sampling preserves the generated art's soft alpha edges.
const source = PNG.sync.read(readFileSync(new URL('../assets/source/rescue-map/gate-sheet.png', import.meta.url)));
const raw = new URL('../assets/raw/hud/', import.meta.url);
function publish(name: string, png: PNG) {
  const bytes = PNG.sync.write(png), path = new URL(name + '.png', raw);
  if (!existsSync(path) || !readFileSync(path).equals(bytes)) writeFileSync(path, bytes);
}
function crop(name: string, x: number, y: number, w: number, h: number, width: number, height: number) {
  const png = new PNG({ width, height });
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const left = x + i * w / width, right = x + (i + 1) * w / width;
    const top = y + j * h / height, bottom = y + (j + 1) * h / height;
    let red = 0, green = 0, blue = 0, alpha = 0;
    for (let sy = Math.floor(top); sy < Math.ceil(bottom); sy++) for (let sx = Math.floor(left); sx < Math.ceil(right); sx++) {
      const weight = (Math.min(right, sx + 1) - Math.max(left, sx)) * (Math.min(bottom, sy + 1) - Math.max(top, sy));
      const at = 4 * (sy * source.width + sx), a = source.data[at + 3] * weight;
      alpha += a; red += source.data[at] * a; green += source.data[at + 1] * a; blue += source.data[at + 2] * a;
    }
    const at = 4 * (j * width + i);
    png.data[at] = alpha ? Math.round(red / alpha) : 0;
    png.data[at + 1] = alpha ? Math.round(green / alpha) : 0;
    png.data[at + 2] = alpha ? Math.round(blue / alpha) : 0;
    png.data[at + 3] = Math.round(alpha / ((right - left) * (bottom - top)));
  }
  publish(name, png);
}
const cell = source.width / 2;
if (source.width !== source.height || !Number.isInteger(cell)) throw Error('Expected a square 2×2 gate sheet');
for (const [index, name] of ['locked', 'active', 'completed'].entries()) {
  crop('rescue-gate-' + name, index % 2 * cell, Math.floor(index / 2) * cell + cell * .075,
    cell, cell * .8, 280, 224);
}

// Bake the flat road once in tooling. Runtime uses atlas sprites, never vector drawing.
const density = 2, roadRadius = 21;
const road = new PNG({ width: rescueRoadWidth * density, height: rescueRoadHeight * density });
function disc(x: number, y: number) {
  const cx = x * density, cy = y * density, radius = roadRadius * density;
  for (let j = Math.max(0, Math.floor(cy - radius - 1)); j < Math.min(road.height, cy + radius + 1); j++) {
    for (let i = Math.max(0, Math.floor(cx - radius - 1)); i < Math.min(road.width, cx + radius + 1); i++) {
      const coverage = Math.max(0, Math.min(1, radius + .5 - Math.hypot(i + .5 - cx, j + .5 - cy)));
      const at = 4 * (j * road.width + i);
      road.data[at] = 0xe5; road.data[at + 1] = 0xcb; road.data[at + 2] = 0xb0;
      road.data[at + 3] = Math.max(road.data[at + 3], Math.round(coverage * 255));
    }
  }
}
// One gate sits at each alternating side bend of a broad, continuous S-shaped road.
// Every join has the same upward tangent, including the joins underneath gates.
type Point = { x: number; y: number };
function line(a: Point, b: Point) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * density * 2);
  if (!steps) { disc(a.x, a.y); return; }
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    disc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  }
}
function connect(a: Point, b: Point) {
  // Tangent-matched quarter circles form broad semicircular turns at each gate.
  const direction = Math.sign(b.x - a.x);
  const radius = Math.min(Math.abs(b.x - a.x), a.y - b.y) / 2;
  const inset = (a.y - b.y) / 2 - radius;
  line(a, { x: a.x, y: a.y - inset });
  const steps = Math.ceil(Math.PI * radius * density);
  for (let step = 0; step <= steps; step++) {
    const t = step / steps, u = 1 - t;
    disc(a.x + direction * radius * (1 - Math.cos(t * Math.PI / 2)),
      a.y - inset - radius * Math.sin(t * Math.PI / 2));
    disc(b.x - direction * radius * (1 - Math.cos(u * Math.PI / 2)),
      b.y + inset + radius * Math.sin(u * Math.PI / 2));
  }
  line({ x: a.x + direction * radius, y: (a.y + b.y) / 2 },
    { x: b.x - direction * radius, y: (a.y + b.y) / 2 });
  line({ x: b.x, y: b.y + inset }, b);
}
const gates = rescueLayouts.map((_, index) => {
  const stop = rescueRoadStop(index);
  return { x: stop.x, y: stop.y - 12 };
});
for (let index = 0; index < gates.length - 1; index++) {
  connect(gates[index], gates[index + 1]);
}
for (let top = 0, index = 0; top < rescueRoadHeight; top += rescueRoadTileHeight, index++) {
  const height = Math.min(rescueRoadTileHeight, rescueRoadHeight - top) * density;
  const tile = new PNG({ width: road.width, height });
  road.data.copy(tile.data, 0, top * density * road.width * 4, (top * density + height) * road.width * 4);
  publish('rescue-road-' + index, tile);
}
