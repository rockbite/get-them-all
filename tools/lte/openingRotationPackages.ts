/** Rebuild the opening rotation's adapted skin and reward documents from the immutable v1s. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { readSkin } from '../../src/lte/content/readSkin';
import { validateSkin } from '../../src/lte/content/validate';
import type { ClientCatalog, RewardItem, RewardPackDoc, SkinDoc } from '../../src/lte/content/types';
import { BigNumber } from '../../src/game-data/BigNumber';
import { availableLocales } from '../../src/localization/LocaleService';

const root = fileURLToPath(new URL('../../backend/lte/', import.meta.url));
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const catalog: ClientCatalog = read(join(root, 'client-catalogs/7.json'));

function writeOnce(path: string, bytes: Buffer) {
  if (existsSync(path)) {
    if (!readFileSync(path).equals(bytes)) throw Error('Existing content differs: ' + path);
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes, { flag: 'wx' });
}

function writeJson(path: string, doc: unknown) {
  writeOnce(path, Buffer.from(JSON.stringify(doc, null, 2) + '\n'));
}

function firstSkin(id: string) {
  return readSkin(read(join(root, 'skins', id, '1/skin.json')));
}

const stationCast = firstSkin('the-great-flood');
const astronaut = firstSkin('moonfall');
function members(skin: SkinDoc) {
  return [...Object.values(skin.cast.leads), ...skin.cast.support, ...skin.cast.globals, ...skin.cast.collectors];
}

function adaptSkin(id: string, layoutId: string, support: string[], globals: string[], collectors: string[]) {
  const skin = firstSkin(id);
  const layout = catalog.layouts[layoutId];
  // Keep the event's cast spelling first. Additional members already have approved package translations.
  const donors = [structuredClone(skin), stationCast, astronaut];
  function donor(art: string) {
    const source = donors.find(doc => members(doc).some(member => member.art === art));
    if (!source) throw Error('No translated cast member ' + art);
    return source;
  }
  function member(art: string) {
    return members(donor(art)).find(candidate => candidate.art === art)!;
  }
  const stations = Object.entries(layout.stations);
  skin.version = 2;
  skin.venues = [{ stations: stations.length, layoutId, stationIds: stations.map(([key]) => key) }];
  skin.cast = {
    leads: Object.fromEntries(stations.map(([, type]) => [type, member(stationCast.cast.leads[type].art)])),
    support: support.map(member),
    globals: globals.map(member),
    collectors: collectors.map(member),
  };
  for (const { id: locale } of availableLocales) {
    if (locale === 'en') continue;
    const copy = skin.translations![locale];
    copy.cast = Object.fromEntries(members(skin).map(({ art }) => {
      const name = donor(art).translations![locale].cast![art];
      if (!name) throw Error('Missing ' + locale + ' name for ' + art);
      return [art, name];
    }));
  }
  const issues = validateSkin(readSkin(skin), catalog);
  if (issues.length) throw Error(JSON.stringify(issues));
  const folder = join(root, 'skins', id);
  for (const { file } of Object.values(skin.assets))
    writeOnce(join(folder, '2', file), readFileSync(join(folder, '1', file)));
  writeJson(join(folder, '2/skin.json'), skin);
}

const floodSupport = stationCast.cast.support.map(member => member.art);
adaptSkin('zombie-outbreak', 'commuter-hub', [], ['firefighter', 'hazmat', 'nurse'], ['police']);
adaptSkin('the-great-flood', 'heliport', floodSupport.slice(0, 7), ['admiral', 'mayor'], []);
adaptSkin('dinosaur-breakout', 'commuter-hub', ['dispatcher', 'police', 'inspector', 'construction'], ['explorer', 'beekeeper'], []);
adaptSkin('alien-pickup', 'ferry-terminal', [], ['inspector', 'astronaut', 'pilot'], []);
adaptSkin('volcano-evacuation', 'ferry-terminal', [], ['beekeeper', 'mayor'], ['admiral', 'firefighter']);
adaptSkin('pandemic-evacuation', 'international-airport',
  ['dispatcher', 'police', 'firefighter', 'inspector', 'construction', 'candidate', 'explorer', 'beekeeper', 'marine', 'mayor'],
  ['hazmat', 'nurse'], ['admiral']);
adaptSkin('robot-uprising', 'commuter-hub',
  ['dispatcher', 'police', 'inspector', 'ground-crew', 'firefighter', 'pilot', 'explorer', 'hazmat'],
  ['construction', 'mayor'], []);

// For shorter tracks, group the original gifts. The first index is the displayed headline.
type Stages = RewardPackDoc['stages'];
const group = (groups: number[][]) => (stages: Stages): Stages =>
  groups.map(indices => ({ items: indices.flatMap(n => stages[n - 1].items) }));

const cash = (amount: string): RewardItem => ({ kind: 'cash', amount });
const gems = (amount: string): RewardItem => ({ kind: 'gems', amount });
const card = (managerId: string, count = 1): RewardItem => ({ kind: 'manager-cards', managerId, count });
const box = (box: 'small' | 'big'): RewardItem => ({ kind: 'box', box, count: 1 });
const track = (rows: RewardItem[][]) => () => rows.map(items => ({ items }));

function budget(stages: Stages) {
  const totals = new Map<string, BigNumber>();
  for (const { items } of stages) for (const item of items) {
    const key = 'managerId' in item ? item.kind + '/' + item.managerId : item.kind === 'box' ? 'box/' + item.box : item.kind;
    const amount = 'amount' in item ? item.amount : 'count' in item ? String(item.count) : '1';
    const total = totals.get(key) ?? new BigNumber();
    totals.set(key, total.add(new BigNumber(amount)));
  }
  return JSON.stringify([...totals].map(([key, value]) => [key, value.toIntegerString()]).sort());
}

function adaptPack(id: string, layout: (stages: Stages) => Stages) {
  const folder = join(root, 'reward-packs', id);
  const original = readRewardPack(read(join(folder, '1/pack.json')));
  const pack = readRewardPack({ ...original, version: 2, stages: layout(original.stages) });
  if (budget(original.stages) !== budget(pack.stages)) throw Error('Stage budget changed for ' + id);
  writeJson(join(folder, '2/pack.json'), pack);
}

const sixteenToTen = group([[1], [2, 3], [5, 4], [6, 7], [8, 9], [10], [12, 11], [13, 14], [15], [16]]);
adaptPack('zombie-outbreak-managers', sixteenToTen);
adaptPack('robot-uprising-managers', sixteenToTen);
adaptPack('the-great-flood-managers', group([[1], [2, 3], [5, 4], [6, 7], [9, 8], [11, 10], [12, 13], [15, 14], [16, 17], [18]]));
adaptPack('volcano-evacuation-managers', group([[1, 3], [2, 4, 5], [7, 6], [10, 8, 9], [12, 11], [14, 13], [16, 15], [18, 17]]));

adaptPack('dinosaur-breakout-managers', track([
  [cash('50')], [card('explorer')], [gems('3')], [cash('60')],
  [box('small')], [card('dispatcher')], [cash('80')], [card('explorer')],
  [gems('5')], [cash('100')], [box('small')], [cash('140')],
  [card('dispatcher')], [cash('170')], [gems('7')], [card('explorer'), box('big')],
]));
adaptPack('pandemic-evacuation-managers', track([
  [cash('20')], [card('hazmat')], [gems('2')], [cash('30')], [box('small')], [cash('40')],
  [gems('3')], [cash('50')], [card('hazmat')], [cash('60')], [card('police')], [cash('75')],
  [gems('4')], [cash('85')], [gems('6')], [cash('110')], [cash('130')], [card('hazmat'), box('big')],
]));
adaptPack('main-managers-a', track([
  [cash('50')], [card('marine')], [gems('5')], [box('small')],
  [card('marine')], [cash('75')], [card('marine')], [cash('75')],
  [card('marine', 2)], [gems('10')], [box('big')], [cash('100')],
  [card('marine', 2)], [cash('200')], [card('marine', 2)], [card('marine', 6), gems('25')],
]));
