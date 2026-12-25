/** Fit transport output in passenger-seconds. The economy never enters this fit. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { BigNumber } from '../../src/game-data/BigNumber';
import { baseOutingCount } from '../../src/game/economy/LevelDef';
import { levels } from '../../src/game/economy/Balance';
import { calibratedCrowdStep, capForOpenStations, crowdAtStep, crowdBalance, levelCrowdPeak } from '../../src/game/economy/CrowdProgression';
import { referenceDishValue, referencePrepSeconds } from '../../src/game/economy/EconomicReference';
import { campaignSeats } from '../../src/game/economy/CampaignLoad';
import { stationLoad } from '../../src/game/economy/StationLoad';
import layouts from '../../src/game/data/station-layouts.json';
import lifetimes from '../../src/game/data/route-lifetime.json';
import snapshots from '../../src/game/data/crowd-rank-path.json';
import policy from '../../src/game/data/station-load-policy.json';

const { peakCity, stepsPerLevel, openingLoadUpgrades } = crowdBalance;
const cities = [1, peakCity];
// Original walkers/s crossovers that selected the shipped sparse and dense routes.
const outletCrossovers = [4.9072, 11.1, 21.08, 24, 24, 24, 24];
const placements: Record<string, { stations: Record<string, { type: string }> }> = layouts;
const venues = levels.map((def, index) => {
  const id = def.id as keyof typeof lifetimes;
  const route = lifetimes[id], cap = def.maxStationLevel;
  const types = def.stations.map(s => placements[def.layoutId!].stations[s.id].type);
  const periods = def.stations.map(s => s.interval);
  const peak = (city: number) => levelCrowdPeak(city, index + 1);
  const seatCache = new Map<number, number[]>();
  const seats = (city: number, i: number) => {
    if (types.length === 1) return baseOutingCount(def.stations[i], cap, def);
    if (!seatCache.has(city)) seatCache.set(city, campaignSeats(def, peak(city), city));
    return seatCache.get(city)![i];
  };
  const endpoints = cities.map(city => types.map((_, i) => seats(city, i)));
  function routeMask(city: number, pace: number) {
    const rate = types.reduce((sum, _, i) => sum + seats(city, i) / periods[i], 0);
    const live = types.reduce((sum, _, i) => sum + seats(city, i) / periods[i] * route.sparse[pace][i], 0);
    const threshold = outletCrossovers[index] * live / rate;
    let mask = 0;
    for (let step = 1; step <= stepsPerLevel; step++) {
      if (crowdAtStep(peak(city), step).compareToNumber(threshold) >= 0) mask += 2 ** (step - 1);
    }
    return mask;
  }
  const dense = route.sparse.map((_, pace) => {
    const bands: number[][] = [];
    for (let city = 1; city <= peakCity; city++) {
      const mask = routeMask(city, pace);
      if (bands.at(-1)?.[1] !== mask) bands.push([city, mask]);
    }
    return bands;
  });
  const terminalDense = (city: number) => Boolean(routeMask(city, 0) & 2 ** (stepsPerLevel - 1));
  function capacity(city: number, i: number, seconds: number) {
    const limit = seats(city, i);
    if (types.length > 1) return limit;
    const tau = route[terminalDense(city) ? 'dense' : 'sparse'][0][i];
    return Math.min(limit, Math.max(1, Math.round(crowdBalance.singleStationCap * seconds / tau)));
  }
  // Several outlets share the sketch's growth formula over station rank, evaluated in
  // the game. Only the vehicle seats and the dense-route masks are baked for them.
  if (types.length > 1) return { shape: 1, endpoints, dense, protectedRanks: [] };
  // Fit one smooth shape per venue to the reference buyer's aggregate checkpoints.
  // A threshold purchase never receives a special award.
  const available = cap * periods.length - 1;
  const checkpoints = cities.flatMap(city => snapshots[id].map(({ranks, upgrades}) => {
    const step = calibratedCrowdStep(id, ranks.reduce((sum, r) => sum + r, -1), available);
    const owned = def.upgrades.filter(u => upgrades.includes(u.id));
    const pace = owned.filter(u => u.walkSpeed !== undefined).length;
    const mask = routeMask(city, pace);
    const tau = route[mask & 2 ** (step - 1) ? 'dense' : 'sparse'][pace];
    const open = ranks.filter(Boolean).length;
    const target = capForOpenStations(crowdAtStep(peak(city), step), open);
    const stations = def.stations.map((station, i) => {
      const seconds = owned.reduce((t, u) => !u.station || u.station === station.id
        ? t * (u.arrivalInterval ?? 1) / (u.walkers ?? 1) : t, periods[i]);
      const terminal = capacity(city, i, seconds);
      const extra = Math.max(1, ...owned.filter(u => !u.station || u.station === station.id).map(u => u.arrivalParty ?? 1)) - 1;
      const percent = owned.reduce((sum, u) => sum + ((!u.station || u.station === station.id) ? u.extraWalkerPercent ?? 0 : 0), 0);
      return {terminal, extra, percent, livePerSeat: tau[i] / seconds};
    });
    return {ranks, target, stations, open};
  }));
  let shape = 1, best = Infinity;
  for (let bend = policy.rankCurve.minimumBend; bend <= policy.rankCurve.maximumBend; bend += 0.25) {
    let error = 0;
    for (const {ranks, target, stations, open} of checkpoints) {
      const actual = new BigNumber();
      stations.forEach(({terminal, extra, percent, livePerSeat}, i) => {
        const load = stationLoad(ranks[i], cap, terminal, openingLoadUpgrades, bend, extra, percent);
        actual.add(new BigNumber().set(load).mul(livePerSeat));
      });
      const ratio = Number(capForOpenStations(actual, open).div(target).toSaveString());
      error += Math.log(ratio) ** 2;
    }
    if (error < best) { best = error; shape = bend; }
  }
  // Certify where a rounded reference fare already exceeds every protected earlier
  // fare. The proof uses ratios of budgets, so it covers every income boost >= 1.
  // Only the exceptional rank intervals need any predecessor lookup in the game.
  const protectedRanks = def.stations.map((station, i) => {
    let durations = new Set([periods[i]]);
    const partyExtras = new Set([0]);
    let percentages = new Set([0]);
    for (const upgrade of def.upgrades) {
      if (upgrade.station && upgrade.station !== station.id) continue;
      if (upgrade.extraWalkerPercent) percentages = new Set([...percentages, ...Array.from(percentages, p => p + upgrade.extraWalkerPercent!)]);
      if (upgrade.arrivalParty) partyExtras.add(upgrade.arrivalParty - 1);
      const factor = (upgrade.arrivalInterval ?? 1) / (upgrade.walkers ?? 1);
      if (factor !== 1) durations = new Set([...durations, ...Array.from(durations, s => s * factor)]);
    }
    const budgets = Array.from({length: cap + 1}, (_, r) =>
      referenceDishValue(index, i, r, new BigNumber()).mul(Math.min(...durations) / referencePrepSeconds(i)));
    const inverse = budgets.map((b, r) => r ? Number(new BigNumber().set(1).div(b).toSaveString()) : 0);
    const growth = budgets.map((b, r) => r > 1 ? Number(new BigNumber().set(budgets[r - 1]).div(b).toSaveString()) : 0);
    const unsafe = Array<boolean>(cap + 1).fill(false);
    const checked = new Set<string>();
    for (let city = 1; city <= peakCity; city++) {
      for (const seconds of durations) {
        const terminal = capacity(city, i, seconds);
        for (const extra of partyExtras) {
          for (const percent of percentages) {
            const key = [terminal, extra, percent].join('/');
            if (checked.has(key)) continue;
            checked.add(key);
            let previousUpper = 0, previousCount = 0;
            for (let r = 1; r <= cap; r++) {
              const count = stationLoad(r, cap, terminal, openingLoadUpgrades, shape, extra, percent);
              assert(r === 1 || count - previousCount <= Math.max(1, Math.ceil(previousCount * policy.rankCurve.maximumRankGainFraction)),
                'Steep rank ' + r + ' at ' + id + ' station ' + station.id);
              previousCount = count;
              const previous = previousUpper * growth[r];
              const tolerance = inverse[r] * 2 + 1e-8 * Math.max(previous, 1 / count);
              if (r > 1 && 1 / count <= previous + 2 * tolerance) unsafe[r] = true;
              previousUpper = Math.max(previous, 1 / count) + tolerance;
            }
          }
        }
      }
    }
    const ranges: number[][] = [];
    for (let r = 2; r <= cap; r++) if (unsafe[r]) {
      const last = ranges.at(-1);
      if (last && last[1] === r - 1) last[1] = r;
      else ranges.push([r, r]);
    }
    return ranges;
  });
  for (const city of cities) {
    const tau = route[terminalDense(city) ? 'dense' : 'sparse'][0];
    const live = new BigNumber();
    for (const [i, period] of periods.entries()) live.add(new BigNumber().set(capacity(city, i, period)).mul(tau[i] / period));
    const target = peak(city);
    console.log(`City ${city} ${id}, max ranks at base cadence: ${live.round().toIntegerString()} modeled live / ${target.toIntegerString()} target`);
  }
  return { shape, endpoints, dense, protectedRanks };
});
const json = JSON.stringify({ cities, venues }) + '\n';
const file = new URL('../../src/game/data/station-schedule.json', import.meta.url);
if (process.argv.includes('--check')) assert.equal(readFileSync(file, 'utf8'), json, 'Station schedule is stale');
else writeFileSync(file, json);
console.log('Baked ' + venues.length + ' venues in ' + Buffer.byteLength(json) + ' bytes.');
