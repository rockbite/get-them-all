import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import cueFiles from '../src/vfx/hudCueFiles.json' with { type: 'json' };
import { PNG } from 'pngjs';
import { loadVfxExportBundle } from 'nixie-fx/export';

const source = new URL('../nixiefx/out/vfx/', import.meta.url);
const output = new URL('../nixiefx/game/', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, source), 'utf8'));
const manifest = read('manifest.json');
const effectsByPath = Object.fromEntries(manifest.effects.map(({ path }) => [path, read(path)]));
const bundle = loadVfxExportBundle({ manifest, effectsByPath }, { requiredBackend: 'pixi2d' });
const editable = new URL('../nixiefx/effects/', import.meta.url);
for (const file of new Set(Object.values(cueFiles))) {
  if (!existsSync(new URL(file, editable))) throw Error('Missing editable HUD effect: ' + file);
  if (!bundle.effectsByPath.has('effects/' + file)) throw Error('Missing exported HUD effect: ' + file);
}
for (const effect of bundle.effectsById.values()) {
  for (const e of effect.emitters) {
    if (e.mode !== 'billboard' || !['alpha', 'additive'].includes(e.render.blend) || e.render.material || !e.render.texture ||
        e.modules.trails || e.modules.lights || e.modules.subEmitters) {
      throw Error(effect.name + ' / ' + e.name + ' requires a different particle batch');
    }
  }
}

const items = manifest.assets.map(({ path, type }) => {
  if (type !== 'texture') throw Error('Unexpected HUD particle asset ' + path);
  return { path, image: PNG.sync.read(readFileSync(new URL(path, source))) };
}).sort((a, b) => b.image.height - a.image.height || a.path.localeCompare(b.path));
const width = Math.max(...items.map(({ image }) => image.width)) + 2;
const frames = {};
let x = 1, y = 1, row = 0;
for (const { path, image } of items) {
  if (x + image.width + 1 > width) { x = 1; y += row + 2; row = 0; }
  frames[path] = [x, y, image.width, image.height];
  x += image.width + 2;
  row = Math.max(row, image.height);
}
const atlas = new PNG({ width, height: y + row + 1 });
for (const { path, image } of items) {
  const [left, top] = frames[path];
  PNG.bitblt(image, atlas, 0, 0, image.width, image.height, left, top);
}
mkdirSync(output, { recursive: true });
function publish(name, bytes) {
  const file = new URL(name, output);
  if (!existsSync(file) || !bytes.equals(readFileSync(file))) writeFileSync(file, bytes);
}
publish('hud.png', PNG.sync.write(atlas));
publish('hud.json', Buffer.from(JSON.stringify({ manifest, effectsByPath, frames })));
