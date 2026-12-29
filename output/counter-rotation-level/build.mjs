import { build } from 'vite';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const folder = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(folder, '../..');
const target = process.argv[2] ?? '/private/tmp/gto-counter-rotation';
await build({configFile: false, root: folder, base: './', publicDir: false,
  define: {__BUILD_ID__: JSON.stringify('counter-rotation-review')},
  build: {outDir: target, emptyOutDir: true, target: 'es2022'}});
const copy = async relative => {
  const output = path.join(target, relative);
  await mkdir(path.dirname(output), {recursive: true});
  await copyFile(path.join(repo, 'public', relative), output);
};
const manifest = JSON.parse(await readFile(path.join(repo, 'public/assets/generated/manifest.json'), 'utf8'));
for (const asset of manifest.bundles.find(b => b.name === 'game-hud').assets) {
  await copy(asset.src);
  const atlas = JSON.parse(await readFile(path.join(repo, 'public', asset.src), 'utf8'));
  await copy(path.join(path.dirname(asset.src), atlas.meta.image));
}
for (const font of ['asap', 'noto-sans-armenian', 'picker-arabic', 'noto-extended', 'picker-han', 'picker-hangul'])
  await copy('assets/fonts/' + font + '.woff2');
console.log('Counter-Rotation preview:', target);
