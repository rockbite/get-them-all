import { evacuationTuning } from '../../src/lte/content/evacuationTuning';
import { buildBehavior } from './buildBehavior';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { resolve, join, dirname, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';
import { stationRoles } from '../../src/lte/content/bindRoles';
import { canonicalThreshold } from '../../src/lte/content/canonicalThreshold';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { validateSkin } from '../../src/lte/content/validate';
import { skinAssetFilename } from '../../src/lte/content/skinAssets';
import { readSkin } from '../../src/lte/content/readSkin';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { rewardPackIssues } from '../../src/lte/content/rewards';
import type { ContentKind, PublishedEntry } from '../../src/lte/content/types';

const root = fileURLToPath(new URL('../../backend/lte/', import.meta.url));
const ledgerFile = join(root, 'published.json');
const catalogPath = join(root, 'client-catalogs', clientCatalog.version + '.json');
const ledger: { format: string; schemaVersion: number; entries: PublishedEntry[] } = existsSync(ledgerFile)
  ? JSON.parse(readFileSync(ledgerFile, 'utf8'))
  : { format: 'get-them-out.lte-published', schemaVersion: 1, entries: [] };
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
function stamp(path: string) {
  const bytes = readFileSync(path);
  return {
    file: relative(root, path),
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
function check(entry: PublishedEntry) {
  for (const file of [entry, ...Object.values(entry.assets ?? {})]) {
    const actual = stamp(join(root, file.file));
    if (actual.bytes !== file.bytes || actual.sha256 !== file.sha256)
      throw Error('Published bytes changed: ' + file.file);
  }
}
function inspect(kind: ContentKind, id: string, version: number, publish = false): PublishedEntry {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || !Number.isSafeInteger(version) || version < 1)
    throw Error('Invalid content address');
  const file = join(
    root,
    kind + 's',
    id,
    String(version),
    (kind === 'reward-pack' ? 'pack' : kind) + '.json'
  );
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  if (raw.id !== id || (kind !== 'balance' && raw.version !== version))
    throw Error('Incorrect address ' + file);
  const entry: PublishedEntry = { ...stamp(file), kind, id, version, publishedAt: new Date().toISOString() };
  if (kind === 'balance') {
    if (publish && (!raw.evacuation || !Number.isSafeInteger(raw.requiresCatalog) || raw.requiresCatalog < 2 ||
      !existsSync(join(root, 'client-catalogs', String(raw.requiresCatalog) + '.json'))))
      throw Error('New balances must declare evacuation tuning and a published host catalog (2 or later)');
    evacuationTuning(raw);
    const balance = loadLteBalance(raw);
    const { stations, roles } = stationRoles(balance);
    if (
      !stations.length ||
      stations.some((s, i) => s.visualSlot !== i) ||
      roles.length !== balance.characters.length
    )
      throw Error('Invalid stations or character roles: ' + id);
    balance.settings.milestoneThresholds.forEach(canonicalThreshold);
  }
  if (
    kind !== 'balance' &&
    raw.requiresCatalog !== clientCatalog.version &&
    !existsSync(join(root, 'client-catalogs', String(raw.requiresCatalog) + '.json'))
  )
    throw Error('Unknown catalog version');
  const catalog =
    kind === 'balance' || raw.requiresCatalog === clientCatalog.version
      ? clientCatalog
      : (JSON.parse(
          readFileSync(join(root, 'client-catalogs', String(raw.requiresCatalog) + '.json'), 'utf8')
        ) as typeof clientCatalog);
  if (kind === 'reward-pack') {
    const pack = readRewardPack(raw);
    const issues = rewardPackIssues(pack, catalog);
    if (issues.length) throw Error(issues.join('\n'));
  }
  if (kind === 'skin') {
    if (publish) {
      for (const key of new Set(['header', 'icon', ...Object.keys(raw.assets)])) {
        const image = skinAssetFilename(key);
        const { sha256, bytes } = stamp(join(dirname(file), image));
        raw.assets[key] = { file: image, sha256, bytes };
      }
    }
    const skin = readSkin(raw);
    const issues = validateSkin(skin, catalog);
    if (issues.length) throw Error(json(issues));
    const asset = (key: string) => {
      const ref = skin.assets[key],
        path = join(dirname(file), ref.file),
        bytes = readFileSync(path);
      if (ref.file.endsWith('.glb')) {
        if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length)
          throw Error('Expected GLB 2: ' + path);
      } else if (key === 'behavior') {
        if (!bytes.toString('utf8').startsWith('export const apiVersion = 1;')) throw Error('Invalid behavior module');
      } else if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP')
        throw Error('Expected WebP: ' + path);
      const result = stamp(path);
      if (ref.sha256 !== result.sha256 || ref.bytes !== result.bytes)
        throw Error('Wrong asset stamp: ' + path);
      return result;
    };
    entry.assets = { header: asset('header'), icon: asset('icon') };
    for (const key of Object.keys(skin.assets)) if (key !== 'header' && key !== 'icon') entry.assets[key] = asset(key);
    if (publish) {
      writeFileSync(file + '.tmp', json(raw));
      renameSync(file + '.tmp', file);
      Object.assign(entry, stamp(file));
    }
  }
  return entry;
}
const [action, kind, id, version] = process.argv.slice(2);
if (action === 'catalog') {
  mkdirSync(dirname(catalogPath), { recursive: true });
  writeFileSync(catalogPath, json(clientCatalog));
} else {
  ledger.entries.forEach(check);
  if (action === 'publish') {
    if (!['skin', 'balance', 'reward-pack'].includes(kind))
      throw Error('Usage: publish <kind> <id> <version>');
    const versions = ledger.entries.filter((e) => e.kind === kind && e.id === id).map((e) => e.version);
    if (Number(version) !== Math.max(0, ...versions) + 1)
      throw Error('Version must follow the last publication');
    if (kind === 'skin' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
      const dir = join(root, 'skins', id, version);
      const skin = JSON.parse(readFileSync(join(dir, 'skin.json'), 'utf8'));
      if (skin.eventClass === 'the-great-flood' && skin.behaviorConfig)
        await (await import('./flood/bake')).bakeFloodSkin(dir);
      if (skin.assets.behavior) await buildBehavior(skin.eventClass, join(dir, 'behavior.mjs'), skin.behaviorConfig);
    }
    ledger.entries.push(inspect(kind as ContentKind, id, Number(version), true));
    writeFileSync(ledgerFile + '.tmp', json(ledger));
    renameSync(ledgerFile + '.tmp', ledgerFile);
  } else if (action === 'check') {
    if (readFileSync(catalogPath, 'utf8') !== json(clientCatalog)) throw Error('Client catalog differs');
    for (const kind of ['skin', 'balance', 'reward-pack'] as const) {
      const parent = join(root, kind + 's');
      for (const id of readdirSync(parent))
        for (const version of readdirSync(join(parent, id))) inspect(kind, id, Number(version));
    }
    for (const art of clientCatalog.managerArt) {
      if (!existsSync(resolve(root, '../../assets/runtime/managers', art + '-ui.glb')))
        throw Error('Missing manager model: ' + art);
    }
    for (const folder of ['src', 'vendor/lte-runner/src']) {
      for (const path of readdirSync(resolve(root, '../..', folder), {
        recursive: true,
        withFileTypes: true,
      })) {
        if (
          !path.parentPath.startsWith(resolve(root, '../../src/lab') + '/') && path.isFile() &&
          /\.tsx?$/.test(path.name) &&
          /(?:from\s*|import\s*\()\s*['"][^'"]*backend\//.test(
            readFileSync(join(path.parentPath, path.name), 'utf8')
          )
        )
          throw Error('Bundled backend import: ' + path.name);
      }
    }
    console.log(ledger.entries.length + ' verified content versions');
  } else throw Error('Expected check, publish or catalog');
}
