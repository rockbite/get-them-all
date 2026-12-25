/** Compare the same final purchase after the first rotation and after repeated wins.
 * Run with node --import tsx tools/sim/event-repeat-pressure.ts from the repository root. */
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { EvacuationEffects, type EvacuationBonuses } from '../../src/game/economy/EvacuationEffects';
import { referenceDishValue, referenceFinishPrice } from '../../src/game/economy/EconomicReference';
import { levels } from '../../src/game/economy/Balance';
import { managerBonuses, managerRoster, type ManagerProgress } from '../../src/game/managers/ManagerEconomy';
import config from '../../src/game/data/managers.json';

const sample = 64;
const cities = [30, 60, 100, 161];
const airport = levels[6];
const lastStation = airport.stations.length - 1;
const baseFare = referenceDishValue(6, lastStation, airport.maxStationLevel, new BigNumber());
const exclusiveIds = managerRoster.filter(card => card.eventExclusive).map(card => card.id);

function rostersAt(city: number): ManagerProgress[] {
  const snapshots = execFileSync(process.execPath, ['--import', 'tsx', 'tools/sim/manager-pool.ts',
    String(sample), 'default', '0', '0', String(city)], { encoding: 'utf8' });
  return snapshots.trim().split('\n').map(line => JSON.parse(line).managers);
}

/** Highest quality-adjusted fare among ten equal-base riders from one station.
 * With one rider per departure, alternate ten-rider blocks include two or three fourth trips. */
function expectedHighFare(sources: readonly EvacuationBonuses[], effects: EvacuationEffects) {
  const global = sources.filter(source => !source.transports?.length);
  const sum = (key: 'highValueChance' | 'highestValueChance' | 'highValueBonus' | 'highestValueBonus') =>
    global.reduce((value, bonus) => value + (bonus[key] ?? 0), 0);
  const high = Math.min(1, sum('highValueChance')), highest = Math.min(1, sum('highestValueChance'));
  const tiers = [
    { factor: 1, probability: (1 - highest) * (1 - high) },
    { factor: 6 * (1 + sum('highValueBonus')), probability: (1 - highest) * high },
    { factor: 26 * (1 + sum('highestValueBonus')), probability: highest },
  ];
  assert(Math.abs(tiers.reduce((mean, t) => mean + t.probability * t.factor, 0) - effects.expectedQuality) < 1e-8);
  const fourth = 1 + effects.fourthTripFareBonus;
  const thresholds = [...new Set(tiers.flatMap(tier => [tier.factor, tier.factor * fourth]))].sort((a, b) => a - b);
  let peak = 0, previousProbability = 0;
  for (const value of thresholds) {
    const cumulative = (factor: number) => tiers.reduce((p, t) => p + (t.factor * factor <= value ? t.probability : 0), 0);
    const regular = cumulative(1), boosted = cumulative(fourth);
    // All ten must be at or below this value for their maximum to qualify.
    const probability = (regular ** 8 * boosted ** 2 + regular ** 7 * boosted ** 3) / 2;
    peak += value * (probability - previousProbability);
    previousProbability = probability;
  }
  return peak;
}

function medianSales(city: number, rosters: ManagerProgress[], eventLevel: number) {
  const price = referenceFinishPrice(6, lastStation, airport.maxStationLevel, city, new BigNumber());
  const sales = rosters.map(ordinary => {
    const owned = { ...ordinary };
    if (eventLevel > 0) {
      for (const id of exclusiveIds) owned[id] = { level: eventLevel, cards: 0 };
    }
    const bonuses = managerBonuses(owned);
    const effects = new EvacuationEffects();
    effects.replaceManagers(bonuses.sources, bonuses.circleBonus);
    const regular = effects.expectedQuality * (1 + effects.fourthTripFareBonus / 4);
    const outbreak = effects.outbreakBonus ? effects.outbreakBonus * expectedHighFare(bonuses.sources, effects) / 10 : 0;
    const fare = new BigNumber().set(baseFare).mul(1 + bonuses.circleBonus).mul(regular + outbreak);
    return new BigNumber().set(price).div(fare);
  }).sort((a, b) => a.compareTo(b));
  return new BigNumber().set(sales[sample / 2 - 1]).add(sales[sample / 2]).div(2);
}

const rows = cities.map(city => {
  const rosters = rostersAt(city);
  return Array.from({ length: config.eventProgression.cap + 1 }, (_, level) => medianSales(city, rosters, level));
});
const target = rows[0][1];
console.log('city,exclusive_level,median_sale_equivalents,relative_to_city30_level1');
for (const [index, row] of rows.entries()) {
  for (const [level, demand] of row.entries()) {
    console.log([cities[index], level, demand.toSaveString(), new BigNumber().set(demand).div(target).toSaveString()].join(','));
  }
}
