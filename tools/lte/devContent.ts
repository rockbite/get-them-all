import { byteRange } from '../../backend/src/content/range';
import { readSkin } from '../../src/lte/content/readSkin';
import { skinHeading } from '../../src/lte/content/skinCopy';
import { skinAssetMime } from '../../src/lte/content/skinAssets';
import type { Plugin } from 'vite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { PublishedEntry, RewardPackDoc } from '../../src/lte/content/types';
const root = fileURLToPath(new URL('../../backend/lte/', import.meta.url));
export function lteContentPlugin(): Plugin {
  return {
    name: 'lte-development-content',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__lte/content', async (request, response) => {
        try {
          const path = (request.url ?? '').split('?')[0];
          const ledger = await readFile(join(root, 'published.json'));
          const entries: PublishedEntry[] = JSON.parse(ledger.toString()).entries;
          const [, kind, id, version, assets, name, ...rest] = path.split('/');
          // Offer previews use a separate fixture pack when the published prizes cover fewer stages.
          // Both the fixture document and its checksum are served only by this Vite dev middleware.
          if (kind === 'reward-pack' && id === 'offer-preview-b1' && version === '1' && !rest.length && !name) {
            const source = entries.find(e => e.kind === 'reward-pack' && e.id === 'main-managers-a' && e.version === 1)!;
            const balance = entries.find(e => e.kind === 'balance' && e.id === 'tpb-b1' && e.version === 1)!;
            const [packFile, balanceFile] = await Promise.all([source, balance].map(e => readFile(join(root, e.file), 'utf8')));
            const pack: RewardPackDoc = JSON.parse(packFile);
            const count = JSON.parse(balanceFile).settings.milestoneThresholds.length;
            const bytes = Buffer.from(JSON.stringify({ ...pack, id, stages: Array.from({ length: count }, (_, i) => pack.stages[i % pack.stages.length]) }));
            response.setHeader('Content-Type', 'application/json');
            if (assets === 'ref') response.end(JSON.stringify({ id, version: 1, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }));
            else if (!assets) response.end(bytes);
            else { response.statusCode = 404; response.end(); }
            return;
          }
          const entry = entries.find((e) => e.kind === kind && e.id === id && String(e.version) === version);
          // In a Vite preview an author can test an explicit skin version before adding it to the ledger.
          // Parse the skin and allow only its declared assets, just like the installed client.
          let skinBytes: Buffer | undefined;
          let draftAssets: PublishedEntry['assets'];
          if (kind === 'skin' && !rest.length && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && /^[1-9]\d*$/.test(version)
            && (!entry || assets === 'ref')) {
            const directory = join('skins', id, version);
            try { skinBytes = await readFile(join(root, directory, 'skin.json')); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
            if (skinBytes) {
              const skin = readSkin(JSON.parse(skinBytes.toString()));
              if (skin.id !== id || skin.version !== Number(version)) throw Error('Incorrect preview skin address');
              draftAssets = Object.fromEntries(Object.entries(skin.assets).map(([key, asset]) =>
                [key, { ...asset, file: join(directory, asset.file) }])) as PublishedEntry['assets'];
              if (assets === 'ref' && !name) {
                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify({ id, version: skin.version, bytes: skinBytes.length,
                  sha256: createHash('sha256').update(skinBytes).digest('hex'), heading: skinHeading(skin) }));
                return;
              }
            }
          }
          const asset = assets === 'assets' &&
            Object.values(entry?.assets ?? draftAssets ?? {}).find(file => file.file.endsWith('/' + name));
          const file = !rest.length && (asset || (!assets && entry));
          const bytes = path === '/published.json' ? ledger : file ? await readFile(join(root, file.file))
            : !assets && !rest.length ? skinBytes : undefined;
          if (!bytes) {
            response.statusCode = 404;
            response.end();
            return;
          }
          response.setHeader('Content-Type', asset ? skinAssetMime(asset.file) : 'application/json');
          if (request.headers.range) {
            const range = byteRange(request.headers.range, bytes.length);
            if (!range) { response.writeHead(416, {'Content-Range': 'bytes */' + bytes.length}).end(); return; }
            response.writeHead(206, {'Content-Range': range.header, 'Accept-Ranges': 'bytes'});
            response.end(bytes.subarray(range.start, range.end + 1));
          } else response.end(bytes);
        } catch {
          response.statusCode = 500;
          response.end();
        }
      });
    },
  };
}
