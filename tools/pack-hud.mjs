import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

const source = new URL('../assets/raw/hud/', import.meta.url);
const output = new URL('../public/assets/generated/', import.meta.url);
const density = 2;
const width = 2048;
const gutter = 2;

function guide(image, vertical, padding = false) {
  const length = vertical ? image.height : image.width;
  const marks = [];
  for (let i = 1; i < length - 1; i++) {
    const x = vertical ? (padding ? image.width - 1 : 0) : i;
    const y = vertical ? i : (padding ? image.height - 1 : 0);
    const at = (y * image.width + x) * 4;
    if (!image.data[at + 3]) continue;
    if (!image.data.subarray(at, at + 4).equals(Buffer.from([0, 0, 0, 255]))) {
      throw Error('Invalid nine-patch guide color');
    }
    marks.push(i - 1);
  }
  if (padding && !marks.length) return [0, 0];
  if (!marks.length || marks.at(-1) - marks[0] + 1 !== marks.length) throw Error('Expected one stretch band');
  return [marks[0] / density, (length - 3 - marks.at(-1)) / density];
}

const items = [];
const shelves = [];
let atlasHeight = 0;
// Tallest-first shelves, with smaller sprites filling the best remaining gap in an earlier row.
// Reusing those gaps keeps the full-resolution artwork inside the phone texture limit.
const sources = readdirSync(source).filter(name => name.endsWith('.png')).sort().map(file => {
  const image = PNG.sync.read(readFileSync(new URL(file, source)));
  const border = file.endsWith('.9.png') ? 1 : 0;
  return { file, image, border, w: image.width - 2 * border, h: image.height - 2 * border };
}).sort((a, b) => b.h - a.h);
// Pixel-identical images (for example territories that share a flag) share one atlas rectangle.
const placed = new Map();
for (const { file, image, border, w, h } of sources) {
  const alias = file.replace(/(?:\.9)?\.png$/, '');
  const pixelsKey = createHash('sha256').update(image.data).update(image.width + 'x' + image.height).digest('hex');
  const twin = placed.get(pixelsKey);
  if (twin) {
    items.push({ alias, record: structuredClone(twin.record), image, border, shared: true });
    continue;
  }
  if (w + 2 * gutter > width) throw Error('Sprite exceeds atlas width: ' + file);
  let shelf, remaining = Infinity;
  for (const candidate of shelves) {
    const gap = width - candidate.x - w - gutter;
    if (candidate.height >= h && gap >= 0 && gap < remaining) {
      shelf = candidate; remaining = gap;
    }
  }
  if (!shelf) {
    shelf = { x: gutter, y: atlasHeight + gutter, height: h };
    shelves.push(shelf);
    atlasHeight += h + 2 * gutter;
  }
  const frame = { x: shelf.x, y: shelf.y, w, h };
  const record = { frame };
  if (border) {
    const [left, right] = guide(image, false), [top, bottom] = guide(image, true);
    record.borders = { left, top, right, bottom };
    const [pl, pr] = guide(image, false, true), [pt, pb] = guide(image, true, true);
    record.padding = { left: pl, top: pt, right: pr, bottom: pb };
  }
  const item = { alias, record, image, border };
  items.push(item);
  placed.set(pixelsKey, item);
  shelf.x += w + 2 * gutter;
}
const atlas = new PNG({ width, height: atlasHeight });
if (atlas.height > 4096) throw Error('HUD atlas is ' + atlas.height + ' pixels tall; some phones cannot sample past 4096');
const frames = {};
for (const { alias, record, image, border, shared } of items) {
  if (Object.hasOwn(frames, alias)) throw Error('Duplicate atlas alias ' + alias);
  frames[alias] = record;
  if (shared) continue;
  const { x, y, w, h } = record.frame;
  for (let j = -gutter; j < h + gutter; j++) for (let i = -gutter; i < w + gutter; i++) {
    const sx = border + Math.max(0, Math.min(w - 1, i)), sy = border + Math.max(0, Math.min(h - 1, j));
    const from = 4 * (image.width * sy + sx);
    image.data.copy(atlas.data, 4 * ((y + j) * width + x + i), from, from + 4);
  }
}
const pixels = PNG.sync.write(atlas);
const hash = createHash('sha256').update(pixels).update(JSON.stringify(frames)).digest('hex').slice(0, 12);
const name = 'hud-' + hash;
mkdirSync(output, { recursive: true });
function publish(file, data) {
  const path = new URL(file, output);
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!existsSync(path) || !readFileSync(path).equals(bytes)) writeFileSync(path, bytes);
}
const assets = [];
if (items.length) {
  publish(name + '.png', pixels);
  publish(name + '.json', JSON.stringify({ frames, meta: {
    image: name + '.png', scale: String(density), size: { w: width, h: atlas.height },
  } }));
  assets.push({ alias: 'hud-atlas', src: 'assets/generated/' + name + '.json' });
}
// Train art has its own GPU page; this bundle remains the single startup asset authority.
const train = JSON.parse(readFileSync(new URL('train-manifest.json', output), 'utf8'));
if (train.alias !== 'train-atlas' || !/^assets\/generated\/train-[a-f0-9]{12}\.json$/.test(train.src)
  || !existsSync(new URL(train.src.slice('assets/generated/'.length), output)))
  throw Error('Invalid generated train atlas manifest; run tools/pack-train.mjs first');
assets.push(train);
publish('manifest.json', JSON.stringify({ bundles: [{ name: 'game-hud', assets }] }, null, 2) + '\n');
// Remove only obsolete pages owned by this packer.
for (const file of readdirSync(output)) {
  if (/^hud-[a-f0-9]{12}\.(png|json)$/.test(file) && !file.startsWith(name + '.')) unlinkSync(new URL(file, output));
}
