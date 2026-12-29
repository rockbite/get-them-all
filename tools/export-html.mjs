import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'output/standalone/get-them-out.html');
const dataUrl = async (file, mime) => 'data:' + mime + ';base64,' + (await readFile(file)).toString('base64');
const manifest = JSON.parse(await readFile(resolve(root, 'public/assets/generated/manifest.json'), 'utf8'));
for (const bundle of manifest.bundles) {
  for (const asset of bundle.assets) {
    const path = resolve(root, 'public', asset.src);
    const atlas = JSON.parse(await readFile(path, 'utf8'));
    if (atlas.meta.related_multi_packs?.length) throw Error('Standalone export needs a multipack adapter');
    asset.parser = 'standalone-atlas';
    asset.data = { atlas, image: await dataUrl(resolve(dirname(path), atlas.meta.image), 'image/png') };
  }
}
const fonts = {};
for (const file of await readdir(resolve(root, 'public/assets/fonts'))) {
  if (file.endsWith('.woff2')) fonts[file.slice(0, -6)] = await dataUrl(resolve(root, 'public/assets/fonts', file), 'font/woff2');
}

const result = await build({
  root,
  base: './',
  // Never embed local service credentials or dev hooks into a shareable export.
  envDir: false,
  define: { 'import.meta.env.VITE_DEBUG': '"false"' },
  plugins: [{
    name: 'standalone-assets',
    enforce: 'pre',
    resolveId(source) {
      if (source.endsWith('/public/assets/generated/manifest.json')) return '\0standalone-manifest';
    },
    load(id) {
      if (id === '\0standalone-manifest') {
        return `import ${JSON.stringify(resolve(root, 'tools/standalone-atlas.ts'))};\nexport default ${JSON.stringify(manifest)};`;
      }
    },
    transform(code, id) {
      if (id === resolve(root, 'src/localization/hudFonts.ts')) {
        const source = "new URL('assets/fonts/' + file + '.woff2', new URL(import.meta.env.BASE_URL, document.baseURI))";
        if (!code.includes(source)) throw Error('Font loader changed; update the standalone adapter');
        return `const embeddedFonts: Record<string, string> = ${JSON.stringify(fonts)};\n` +
          code.replace(source, 'new URL(embeddedFonts[file])');
      }
      if (id.startsWith(root + 'src/')) return code.replaceAll('?url&no-inline', '?url&inline');
    },
  }],
  build: {
    write: false,
    copyPublicDir: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
if (Array.isArray(result)) throw Error('Expected one standalone build');
const chunks = result.output.filter(item => item.type === 'chunk');
if (chunks.length !== 1 || chunks[0].imports.length ||
    chunks[0].dynamicImports.some(file => file !== chunks[0].fileName) || /\bimport\s*\(/.test(chunks[0].code)) {
  throw Error('Standalone export must contain one self-contained JavaScript chunk: ' + JSON.stringify(
    chunks.map(({ fileName, imports, dynamicImports }) => ({ fileName, imports, dynamicImports }))));
}
const htmlAsset = result.output.find(item => item.fileName === 'index.html');
if (!htmlAsset || htmlAsset.type !== 'asset') throw Error('Missing built HTML');
let html = String(htmlAsset.source);
for (const item of result.output) {
  if (item.type === 'chunk') {
    html = html.replace(/<script\b[^>]*src="[^"]+"[^>]*><\/script>/, () =>
      '<script type="module">' + item.code.replaceAll('</script', '<\\/script') + '</script>');
  } else if (item.fileName.endsWith('.css')) {
    html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/, () =>
      '<style>' + String(item.source).replaceAll('</style', '<\\/style') + '</style>');
  } else if (item.fileName !== 'index.html') {
    throw Error('Unembedded asset: ' + item.fileName);
  }
}
html = html.replace(/\s*<link\b[^>]*rel="(?:manifest|apple-touch-icon)"[^>]*>/g, '');
if (/<(?:script|link)\b[^>]*(?:src|href)="(?!data:)/.test(html)) throw Error('External HTML dependency remains');
const licenses = [];
for (const directory of ['public/assets/fonts', 'public/assets/licenses']) {
  for (const file of await readdir(resolve(root, directory))) {
    if (file.endsWith('.txt')) licenses.push(file + '\n' + await readFile(resolve(root, directory, file), 'utf8'));
  }
}
html = html.replace('</body>', () => '<script type="text/plain" id="asset-licenses">' +
  licenses.join('\n\n').replaceAll('</script', '<\\/script') + '</script>\n</body>');
await mkdir(dirname(output), { recursive: true });
await writeFile(output, html);
console.log(`Standalone HTML: ${output} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MiB)`);
