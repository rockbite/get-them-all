import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

const source = new URL('../assets/raw/train/', import.meta.url);
const output = new URL('../public/assets/generated/', import.meta.url);
const density = 2, width = 2048, gutter = 2;
// Pixel widths at 2× density. Keep this artwork in its own page, outside the existing HUD atlas.
const extents = {
  'train-engine': 480, 'train-coach': 480, 'train-crane': 480,
  'train-station': 600, 'train-bridge': 760, 'train-bridge-span': 400,
  'train-tunnel': 480, 'train-radio': 160, 'train-track': 760, 'train-person': 120,
  'train-engine-broken': 480, 'train-engine-lit': 480, 'train-engine-panel': 224, 'train-coach-empty': 480,
  'train-person-seated': 120, 'train-radio-module': 240, 'train-steam': 200,
};

function alphaBounds(image, alias) {
  let left = image.width, top = image.height, right = -1, bottom = -1, clear = 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    if (image.data[4 * (y * image.width + x) + 3] <= 1) { clear++; continue; }
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (right < left || !clear) throw Error('Expected nonempty transparent train source: ' + alias);
  // Generated cutouts contain alpha=1 noise far outside their visible art. Trim that padding,
  // leaving a two-pixel guard and preserving every original alpha value inside the crop.
  left = Math.max(0, left - 2); top = Math.max(0, top - 2);
  right = Math.min(image.width - 1, right + 2); bottom = Math.min(image.height - 1, bottom + 2);
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

function downsample(image, crop, targetWidth) {
  const w = Math.min(targetWidth, crop.w), h = Math.max(1, Math.round(crop.h * w / crop.w));
  const result = new PNG({ width: w, height: h });
  // Area sampling in premultiplied space prevents dark or pale fringes at soft transparent edges.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const left = crop.x + i * crop.w / w, right = crop.x + (i + 1) * crop.w / w;
    const top = crop.y + j * crop.h / h, bottom = crop.y + (j + 1) * crop.h / h;
    let red = 0, green = 0, blue = 0, alpha = 0;
    for (let sy = Math.floor(top); sy < Math.ceil(bottom); sy++) {
      for (let sx = Math.floor(left); sx < Math.ceil(right); sx++) {
        const weight = (Math.min(right, sx + 1) - Math.max(left, sx)) * (Math.min(bottom, sy + 1) - Math.max(top, sy));
        const at = 4 * (sy * image.width + sx), a = image.data[at + 3] * weight;
        alpha += a; red += image.data[at] * a; green += image.data[at + 1] * a; blue += image.data[at + 2] * a;
      }
    }
    const at = 4 * (j * w + i);
    result.data[at] = alpha ? Math.round(red / alpha) : 0;
    result.data[at + 1] = alpha ? Math.round(green / alpha) : 0;
    result.data[at + 2] = alpha ? Math.round(blue / alpha) : 0;
    result.data[at + 3] = Math.round(alpha / ((right - left) * (bottom - top)));
  }
  return result;
}

const files = readdirSync(source).filter(file => file.endsWith('.png')).sort();
const aliases = Object.keys(extents).sort();
if (JSON.stringify(files.map(file => file.slice(0, -4)).sort()) !== JSON.stringify(aliases))
  throw Error('Train source aliases do not match the authored packing manifest');
const sources = aliases.map(alias => {
  const original = PNG.sync.read(readFileSync(new URL(alias + '.png', source)));
  const crop = alphaBounds(original, alias);
  return { alias, original, crop };
});
// Paired before/after art shares a registration rectangle so repairs never shift the wheelbase.
for (const pair of [['train-engine', 'train-engine-broken', 'train-engine-lit'], ['train-coach', 'train-coach-empty']]) {
  const rows = pair.map(alias => sources.find(row => row.alias === alias));
  if (rows.some(row => row.original.width !== rows[0].original.width || row.original.height !== rows[0].original.height))
    throw Error('Registered train variants must use the same source canvas');
  const x = Math.min(...rows.map(row => row.crop.x)), y = Math.min(...rows.map(row => row.crop.y));
  const right = Math.max(...rows.map(row => row.crop.x + row.crop.w));
  const bottom = Math.max(...rows.map(row => row.crop.y + row.crop.h));
  for (const row of rows) row.crop = { x, y, w: right - x, h: bottom - y };
}
const items = sources.map(({ alias, original, crop }) => ({ alias,
  image: downsample(original, crop, extents[alias]), crop,
})).sort((a, b) => b.image.height - a.image.height || a.alias.localeCompare(b.alias));

let x = gutter, y = gutter, row = 0;
const frames = {};
for (const { alias, image } of items) {
  const w = image.width, h = image.height;
  if (w + 2 * gutter > width) throw Error('Train sprite exceeds atlas width: ' + alias);
  if (x + w + gutter > width) { x = gutter; y += row + 2 * gutter; row = 0; }
  frames[alias] = { frame: { x, y, w, h } };
  x += w + 2 * gutter;
  row = Math.max(row, h);
}
const height = y + row + gutter;
if (height > 4096) throw Error('Train atlas exceeds the 4096-pixel height limit');
const atlas = new PNG({ width, height });
for (const { alias, image } of items) {
  const { x, y, w, h } = frames[alias].frame;
  for (let j = -gutter; j < h + gutter; j++) for (let i = -gutter; i < w + gutter; i++) {
    const sx = Math.max(0, Math.min(w - 1, i)), sy = Math.max(0, Math.min(h - 1, j));
    const from = 4 * (image.width * sy + sx), to = 4 * ((y + j) * width + x + i);
    image.data.copy(atlas.data, to, from, from + 4);
  }
}

const pixels = PNG.sync.write(atlas);
const hash = createHash('sha256').update(pixels).update(JSON.stringify(frames)).digest('hex').slice(0, 12);
const name = 'train-' + hash;
mkdirSync(output, { recursive: true });
function publish(file, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value), path = new URL(file, output);
  if (!existsSync(path) || !readFileSync(path).equals(bytes)) writeFileSync(path, bytes);
}
publish(name + '.png', pixels);
publish(name + '.json', JSON.stringify({ frames, meta: {
  image: name + '.png', scale: String(density), size: { w: width, h: height },
} }));
publish('train-manifest.json', JSON.stringify({ alias: 'train-atlas', src: 'assets/generated/' + name + '.json' }, null, 2) + '\n');
for (const file of readdirSync(output)) {
  if (/^train-[a-f0-9]{12}\.(png|json)$/.test(file) && !file.startsWith(name + '.')) unlinkSync(new URL(file, output));
}
console.log(`Packed ${items.length} train sprites at ${density}× into ${width}×${height} (${(width * height * 4 / 1048576).toFixed(2)} MiB RGBA)`);
