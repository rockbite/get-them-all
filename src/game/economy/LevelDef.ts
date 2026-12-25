import { BigNumber } from '../../game-data/BigNumber';
import metroCurve from '../data/levels/metro-count-curve.json';
import {
  doorHardCaps, doorUpgradeIds, type DoorUpgrade, type LevelDef, type QuestDef, type StarKind, type StationDef, type UpgradeDef,
} from './types';

const effects = ['walkers', 'value', 'walkSpeed', 'crowd', 'fling', 'arrivalParty', 'arrivalInterval', 'motorSpeed'] as const;

/** What one star multiplies walkers or value by. */
export const starFactor = 2;

/** Sample the approved Metro plot over this station's level range, then round once per outing. */
function metroProgress(stationLevel: number, def: LevelDef) {
  const maxLevel = def.maxStationLevel;
  const last = metroCurve.length - 1;
  const at = maxLevel === 1 ? last : (Math.max(1, stationLevel) - 1) / (maxLevel - 1) * last;
  const left = Math.floor(at), right = Math.min(last, left + 1);
  const sample = metroCurve[left] + (metroCurve[right] - metroCurve[left]) * (at - left);
  return (sample - metroCurve[0]) / (metroCurve[last] - metroCurve[0]);
}

/** Reference outings define the measured door demand and the unit used by older saves. */
export function referenceOutingCount(station: StationDef, stationLevel: number, def: LevelDef) {
  const progress = metroProgress(stationLevel, def);
  let first = def.openingOutingSize ?? 1;
  const walkerStars = station.stars.filter(kind => kind === 'walkers').length;
  // Keep room for the outing to grow even when the opening count reaches the old endpoint.
  let final = walkerStars ? Math.max(first + 1, starFactor ** walkerStars) : first;
  if (station.walkerRateRange) {
    first = station.walkerRateRange[0] * station.interval / 60;
    final = station.walkerRateRange[1] * station.interval / 60;
  }
  return Math.max(1, Math.round(first + progress * (final - first)));
}

/** A vehicle's capacity grows with its rank and the late acceleration of the Metro curve. */
export function baseOutingCount(station: StationDef, stationLevel: number, def: LevelDef) {
  if (!station.outingRange) return referenceOutingCount(station, stationLevel, def);
  const rank = def.maxStationLevel === 1 ? 1 : (Math.max(1, stationLevel) - 1) / (def.maxStationLevel - 1);
  const progress = (rank + metroProgress(stationLevel, def)) / 2;
  const [first, final] = station.outingRange;
  const load = first + progress * (final - first);
  const scale = def.outingScale;
  if (!scale) return Math.round(load);
  const tail = Math.max(0, stationLevel - scale.throughRank) / (def.maxStationLevel - scale.throughRank);
  const multiplier = scale.initial * (scale.final / scale.initial) ** tail;
  return Math.max(1, Math.round(load * multiplier));
}

/**
 * People the plaza would hold at the end of the level if every walker stood for one person:
 * every station at max level, every walker upgrade bought and the door the limit. It is the
 * smallest crowdTarget the level can have.
 */
export function walkerCrowd(level: LevelDef) {
  let perSecond = 0;
  for (const station of level.stations) {
    let walkers = baseOutingCount(station, level.maxStationLevel, level) / station.interval;
    let party = 1;
    for (const upgrade of level.upgrades) {
      if (upgrade.station !== undefined && upgrade.station !== station.id) continue;
      party = Math.max(party, upgrade.arrivalParty ?? 1);
      walkers /= upgrade.arrivalInterval ?? 1;
      walkers *= upgrade.walkers ?? 1;
    }
    perSecond += walkers * party;
  }
  // A bigger plaza holds more of the same walkers.
  for (const upgrade of level.upgrades) if (upgrade.crowd !== undefined) perSecond *= upgrade.crowd;
  // Twelve digits. The sum carries float noise, such as 288.00000000000006, and this is a limit people type into a level file.
  return Number((level.crowdSeconds * perSecond).toPrecision(12));
}

/**
 * People one walker stands for at max station level: what makes the plaza hold the level's
 * crowdTarget at the end. It is the same for every station of the level.
 */
export const finalGroupSize = (level: LevelDef) => level.crowdTarget / walkerCrowd(level);

/** Walkers each station holds when the level starts. */
export const startingCredit = (level: LevelDef) => level.stations.map((station, i) => station.startWalkers ?? (level.campaign && i === 0 ? 1 : 0));

/** The most quest cards the HUD has room for. */
const mostQuestsShown = 3;

/** Validates one level file. Throws an Error naming the file and the field. Fills in no defaults. */
export function readLevel(raw: unknown, source: string): LevelDef {
  function fail(field: string, problem: string): never {
    throw new Error(`${source}: ${field} ${problem}`);
  }
  function record(value: unknown, field: string) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(field, 'must be an object');
    return value as Record<string, unknown>;
  }
  function list(value: unknown, field: string): unknown[] {
    if (!Array.isArray(value)) fail(field, 'must be a list');
    return value;
  }
  function text(value: unknown, field: string) {
    if (typeof value !== 'string' || !value) fail(field, 'must be a non-empty string');
    return value;
  }
  function positive(value: unknown, field: string) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) fail(field, 'must be a finite number above 0');
    return value;
  }
  function amount(value: unknown, field: string) {
    if (typeof value !== 'string') return positive(value, field);
    if (!/^[1-9](?:\.\d+)?e\d{1,9}$/.test(value)) fail(field, 'must be a positive amount in scientific notation');
    return BigNumber.fromSaveString(value);
  }
  function whole(value: unknown, field: string) {
    const number = positive(value, field);
    if (!Number.isInteger(number)) fail(field, 'must be a whole number');
    return number;
  }
  function ascending(values: number[], field: string) {
    values.forEach((value, k) => {
      if (k > 0 && value <= values[k - 1]) fail(`${field}[${k}]`, 'must be above the entry before it');
    });
  }
  function distinct(entries: { id: string }[], field: string) {
    entries.forEach((entry, i) => {
      if (entries.findIndex(other => other.id === entry.id) !== i) fail(`${field}[${i}].id`, `repeats "${entry.id}"`);
    });
  }

  const file = record(raw, 'level');
  const maxStationLevel = whole(file.maxStationLevel, 'maxStationLevel');
  const starLevels = list(file.starLevels, 'starLevels').map((level, k) => whole(level, `starLevels[${k}]`));
  ascending(starLevels, 'starLevels');
  starLevels.forEach((level, k) => {
    if (level > maxStationLevel) fail(`starLevels[${k}]`, 'is above maxStationLevel');
  });

  const stations = list(file.stations, 'stations').map((entry, i): StationDef => {
    const at = `stations[${i}]`, station = record(entry, at);
    const stars = list(station.stars, `${at}.stars`).map((kind, k): StarKind => {
      if (kind !== 'walkers' && kind !== 'value') fail(`${at}.stars[${k}]`, 'must be "walkers" or "value"');
      return kind;
    });
    if (stars.length !== starLevels.length) fail(`${at}.stars`, `must have one entry for each of the ${starLevels.length} starLevels`);
    const def: StationDef = {
      id: text(station.id, `${at}.id`),
      firstCost: amount(station.firstCost, `${at}.firstCost`),
      value: amount(station.value, `${at}.value`),
      interval: positive(station.interval, `${at}.interval`),
      stars,
    };
    if (station.startWalkers !== undefined) def.startWalkers = whole(station.startWalkers, `${at}.startWalkers`);
    if (station.outingRange !== undefined) {
      const field = at + '.outingRange', range = list(station.outingRange, field);
      if (range.length !== 2) fail(field, 'needs opening and maximum passenger counts');
      def.outingRange = [whole(range[0], field), whole(range[1], field)];
      if (def.outingRange[1] < def.outingRange[0]) fail(field, 'must grow or stay constant');
    }
    if (station.walkerRateRange !== undefined) {
      const field = at + '.walkerRateRange', range = list(station.walkerRateRange, field);
      if (range.length !== 2) fail(field, 'needs a starting and ending rate');
      def.walkerRateRange = [positive(range[0], field), positive(range[1], field)];
      if (def.walkerRateRange[1] < def.walkerRateRange[0]) fail(field, 'must grow or stay constant');
    }
    return def;
  });
  if (!stations.length) fail('stations', 'must not be empty');
  distinct(stations, 'stations');

  const upgrades = list(file.upgrades, 'upgrades').map((entry, i): UpgradeDef => {
    const at = `upgrades[${i}]`, upgrade = record(entry, at);
    const given = effects.filter(effect => upgrade[effect] !== undefined);
    if (given.length !== 1) fail(at, `must have exactly one of ${effects.join(', ')}`);
    const effect = given[0];
    const def: UpgradeDef = {
      id: text(upgrade.id, `${at}.id`),
      price: amount(upgrade.price, `${at}.price`),
      [effect]: positive(upgrade[effect], `${at}.${effect}`),
    };
    if (['arrivalParty', 'motorSpeed', 'arrivalInterval'].includes(effect) || upgrade.title !== undefined) def.title = text(upgrade.title, `${at}.title`);
    if (upgrade.slotLoadMultiplier !== undefined) {
      if (effect !== 'value') fail(at + '.slotLoadMultiplier', 'requires a fare multiplier');
      def.slotLoadMultiplier = positive(upgrade.slotLoadMultiplier, at + '.slotLoadMultiplier');
    }
    if (upgrade.requires !== undefined) def.requires = text(upgrade.requires, `${at}.requires`);
    if (effect === 'arrivalParty') whole(def.arrivalParty, `${at}.arrivalParty`);
    if (upgrade.station !== undefined) {
      if (!['walkers', 'value', 'arrivalParty', 'arrivalInterval'].includes(effect)) fail(`${at}.station`, `cannot be set with ${effect}`);
      const station = stations.find(candidate => candidate.id === upgrade.station);
      if (!station) fail(`${at}.station`, 'names no station of this level');
      def.station = station.id;
    }
    return def;
  });
  distinct(upgrades, 'upgrades');
  upgrades.forEach((upgrade, i) => {
    if (upgrade.requires && !upgrades.slice(0, i).some(previous => previous.id === upgrade.requires)) {
      fail(`upgrades[${i}].requires`, 'must name an earlier upgrade');
    }
  });

  const doorFile = record(file.door, 'door');
  function doorPrices(id: DoorUpgrade) {
    const at = `door.${id}`;
    const prices = list(doorFile[id], at).map((price, k) => positive(price, `${at}[${k}]`));
    if (prices.length > doorHardCaps[id]) fail(at, `has ${prices.length} levels and the door allows ${doorHardCaps[id]}`);
    ascending(prices, at);
    return prices;
  }

  const doorCaps = {
    gear: doorPrices('gear'), flywheel: doorPrices('flywheel'), motor: doorPrices('motor'),
    size: doorPrices('size'), blade: doorPrices('blade'),
  };
  function stationId(value: unknown, field: string) {
    const station = stations.find(candidate => candidate.id === value);
    if (!station) fail(field, 'names no station of this level');
    return station.id;
  }
  function quest(entry: unknown, i: number): QuestDef {
    const at = `quests[${i}]`, file = record(entry, at), id = text(file.id, `${at}.id`);
    if (id === 'finish') fail(`${at}.id`, 'cannot be "finish": the finish quest is added by the game');
    switch (file.type) {
      case 'admit': return { id, type: 'admit', count: whole(file.count, `${at}.count`) };
      case 'rings': case 'earn-rings': {
        const amount = text(file.amount, `${at}.amount`);
        if (!/^[1-9][0-9]{0,11}$/.test(amount) && !/^[1-9](?:\.[0-9]{1,11})?e[0-9]{1,3}$/.test(amount)) {
          fail(`${at}.amount`, 'must be a positive ring amount such as "25" or "2.5e18"');
        }
        return { id, type: file.type, amount };
      }
      case 'open-station': {
        const station = stationId(file.station, `${at}.station`);
        if (station === stations[0].id) fail(`${at}.station`, 'is the first station, which starts open');
        return { id, type: 'open-station', station };
      }
      case 'station-level': {
        const target = whole(file.level, `${at}.level`);
        if (target < 2 || target > maxStationLevel) fail(`${at}.level`, `must be from 2 to maxStationLevel (${maxStationLevel})`);
        return { id, type: 'station-level', station: stationId(file.station, `${at}.station`), level: target };
      }
      case 'door': {
        const upgrade = doorUpgradeIds.find(candidate => candidate === file.upgrade);
        if (!upgrade) fail(`${at}.upgrade`, `must be one of ${doorUpgradeIds.join(', ')}`);
        const target = whole(file.level, `${at}.level`);
        if (target > doorCaps[upgrade].length) fail(`${at}.level`, `is above this level's ${upgrade} cap of ${doorCaps[upgrade].length}`);
        return { id, type: 'door', upgrade, level: target };
      }
      default: return fail(`${at}.type`, 'must be "admit", "rings", "earn-rings", "open-station", "station-level" or "door"');
    }
  }
  const questsShown = whole(file.questsShown, 'questsShown');
  if (questsShown > mostQuestsShown) fail('questsShown', `must be at most ${mostQuestsShown}`);
  const quests = file.quests === undefined ? undefined : list(file.quests, 'quests').map(quest);
  if (quests) distinct(quests, 'quests');

  const level: LevelDef = {
    id: text(file.id, 'id'),
    maxStationLevel,
    starLevels,
    crowdSeconds: positive(file.crowdSeconds, 'crowdSeconds'),
    crowdTarget: positive(file.crowdTarget, 'crowdTarget'),
    stations,
    upgrades,
    door: doorCaps,
    finishPrice: amount(file.finishPrice, 'finishPrice'),
    questsShown,
  };
  if (file.layoutId !== undefined) level.layoutId = text(file.layoutId, 'layoutId');
  if (file.openingOutingSize !== undefined) level.openingOutingSize = whole(file.openingOutingSize, 'openingOutingSize');
  if (file.outingScale !== undefined) {
    const scale = record(file.outingScale, 'outingScale');
    const throughRank = whole(scale.throughRank, 'outingScale.throughRank');
    if (throughRank >= maxStationLevel) fail('outingScale.throughRank', 'must be below maxStationLevel');
    const initial = positive(scale.initial, 'outingScale.initial'), final = positive(scale.final, 'outingScale.final');
    if (final < initial) fail('outingScale.final', 'must be at least the initial multiplier');
    level.outingScale = { throughRank, initial, final };
  }
  if (quests) level.quests = quests;
  // A smaller target would need fewer people than walkers: a group size below 1.
  const least = walkerCrowd(level);
  if (level.crowdTarget < least) fail('crowdTarget', `must be at least ${least}, the crowd this level's walkers make at one person each`);
  return level;
}
