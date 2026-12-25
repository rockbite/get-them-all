/** Replay a whole campaign city with real trip rolls, fares, shop rules and a measured gate.
 * Usage: node --import tsx tools/sim/event-card-city.ts --city 30 --wins 0,1,2,3,4,5,6,7,8,9 --seeds 1977,2026,43
 * Optional --level 2 models the next funded upgrade for each owned card.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { BigNumber } from '../../src/game-data/BigNumber';
import { Gate } from '../../src/game/Gate';
import { WheelPassengers } from '../../src/game/crowd/WheelPassengers';
import { levelForCity } from '../../src/game/economy/Balance';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { EvacuationEffects } from '../../src/game/economy/EvacuationEffects';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PassengerFares } from '../../src/game/economy/PassengerFares';
import { Wallet } from '../../src/game/economy/Wallet';
import { applyAwardItems } from '../../src/lte/awards/applyAwardItems';
import { playPhysical } from './event-card-world';
import { managerBonuses, type ManagerProgress } from '../../src/game/managers/ManagerEconomy';
import { WalkerStations } from '../../src/game/stations/WalkerStations';
import { readSettings } from '../../src/game/settings';
import wheelTuning from '../../src/game/data/wheel-flow.json';
import preferred from '../../src/game/preferred.json';
import { fittedCapacity, stationEgressCeiling } from './crowd-pacing-wheel';
import { available, buy, priceOf, type Purchase } from './purchases';

const cards = [
  'frost-medic',
  'barricade-marshal',
  'deepwater-diver',
  'raptor-wrangler',
  'ufo-spotter',
  'blasting-engineer',
  'triage-captain',
  'dispatch-automaton',
  'kaiju-tracker',
];
const { values } = parseArgs({
  options: {
    city: { type: 'string', default: '30' },
    wins: { type: 'string', default: '0,1,2,3,4,5,6,7,8,9' },
    level: { type: 'string', default: '1' },
    seeds: { type: 'string', default: '1977,2026,43' },
    venues: { type: 'string', default: '7' },
    physical: { type: 'boolean' },
    solo: { type: 'boolean' },
    'airport-opening': { type: 'boolean' },
    'airport-100': { type: 'boolean' },
    'outbreak-last': { type: 'boolean' },
    'always-crank': { type: 'boolean' },
  },
});
const city = Number(values.city),
  level = Number(values.level),
  venues = Number(values.venues);
const wins = values.wins!.split(',').map(Number),
  seeds = values.seeds!.split(',').map(Number);
assert(Number.isInteger(city) && city >= 1 && city <= 161 && Number.isInteger(venues) && venues >= 1 && venues <= 7);
assert(wins.every(n => Number.isInteger(n) && n >= 0 && n <= cards.length) && seeds.every(Number.isSafeInteger));
assert(Number.isInteger(level) && level >= 1 && level <= 10);
const rosterOutput = execFileSync(
  process.execPath,
  ['--import', 'tsx', 'tools/sim/manager-pool.ts', '11', 'default', '0', '0', String(city)],
  { encoding: 'utf8' }
);
const rosters: { managers: ManagerProgress; bonus: number }[] = rosterOutput
  .trim()
  .split('\n')
  .map(s => JSON.parse(s));
const ordinary = rosters.sort((a, b) => a.bonus - b.bonus)[Math.floor(rosters.length / 2)];
const step = 2 / 15; // Eight 60 Hz frames is the normal station dispatch interval.
const settings = readSettings(preferred);
const geometry = new Gate();
geometry.apply(settings);
const passengers = new WheelPassengers();
const geometryCache = new Map<string, number>();
if (values['airport-100']) assert(values.physical && venues === 1 && city === 30);

function seatsPerTurn(run: LevelRun) {
  const key = run.door.size + '/' + run.door.blade;
  let seats = geometryCache.get(key);
  if (seats === undefined) {
    geometry.setUpgrades(run.door, settings, true, run.motorMultiplier, wheelTuning.campaignTurbineWings, run.wheelParts);
    seats = passengers.capacityPerTurn(geometry);
    geometryCache.set(key, seats);
  }
  return seats;
}

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** A fixed buyer picks the cheapest legal rank, shop or hardware upgrade.
 * For a full route, renovate immediately after maxing all stations and saving the quoted price. */
function nextPurchase(run: LevelRun): Purchase {
  if (run.stationsMaxed) return { kind: 'finish' };
  const firstLocked = run.stationLevels.indexOf(0);
  const offers = available(run).filter(p => {
    return p.kind !== 'station' || run.stationLevels[p.station] || p.station === firstLocked;
  });
  return offers.reduce((a, b) => (priceOf(run, b).lessThen(priceOf(run, a)) ? b : a));
}

interface Batch {
  station: number;
  count: number;
  arrival: number;
}
function playVenue(index: number, effects: EvacuationEffects, stopAtSecondStation = false) {
  const def = levelForCity(index, city);
  const run = new LevelRun(def, undefined, effects),
    wallet = new Wallet();
  const ledger = new PassengerFares(
    run,
    def.stations.map(() => 0)
  );
  const outlets = new WalkerStations(
    run,
    startingCredit(def),
    run.transportKinds.map(k => k === 'subway')
  );
  const waiting: Batch[] = [],
    routes: Batch[][] = def.stations.map(() => []);
  const outletCredit = def.stations.map(() => 0),
    paid = new BigNumber();
  let elapsed = 0,
    live = 0,
    atDoor = 0,
    capacity = 0,
    seats = 0,
    purchases = 0,
    gateCredit = 0;
  let secondsWithLine = 0,
    secondsSparse = 0;
  let ceilings: readonly number[] = [],
    times = def.stations.map(() => 0);
  function refresh() {
    ceilings = def.stations.map((_, i) => stationEgressCeiling(run, i));
    times = run.stationLevels.map((_, i) => run.walkerLifetime(i));
    capacity = fittedCapacity(run, run.door.motor && !values['always-crank'] ? 0 : 0.25);
    seats = seatsPerTurn(run);
  }
  let target = nextPurchase(run),
    price = priceOf(run, target);
  refresh();
  const room = () => Math.max(0, run.liveWalkerLimit - live);
  function spawn(i: number, requested: number, weight: number, tripMultiplier: number) {
    assert.equal(weight, 1);
    const count = Math.min(requested, Math.floor(outletCredit[i]));
    if (count) {
      outletCredit[i] -= count;
      ledger.release(i, count, tripMultiplier);
      const line = routes[i],
        arrival = Math.max(line.at(-1)?.arrival ?? 0, elapsed + times[i]);
      line.push({ station: i, count, arrival });
      live += count;
    }
    return count;
  }
  for (;;) {
    elapsed += step;
    if (elapsed > 86400 * 10)
      throw Error('City ' + city + ' venue ' + (index + 1) + ' stalled at ' + JSON.stringify(target));
    for (let i = 0; i < routes.length; i++) {
      outletCredit[i] = Math.min(1 + ceilings[i] * step, outletCredit[i] + ceilings[i] * step);
      while (routes[i].length && routes[i][0].arrival <= elapsed) {
        const group = routes[i].shift()!;
        atDoor += group.count;
        waiting.push(group);
      }
    }
    if (atDoor >= seats) secondsWithLine += step;
    if (2 * atDoor < seats) secondsSparse += step;
    outlets.tick(step, room, spawn, undefined, atDoor, seats);
    gateCredit = (gateCredit % 1) + capacity * step;
    while (waiting.length && gateCredit >= 1) {
      const group = waiting[0],
        count = Math.min(group.count, Math.floor(gateCredit));
      wallet.earn(ledger.settleAtDoor(group.station, count, 1, paid));
      group.count -= count;
      live -= count;
      atDoor -= count;
      gateCredit -= count;
      if (group.count === 0) waiting.shift();
    }
    let changed = false;
    while (wallet.spend(price)) {
      buy(run, target);
      purchases++;
      if (target.kind === 'finish' || (stopAtSecondStation && run.stationLevels[1]))
        return {
          seconds: Math.round(elapsed),
          purchases,
          finalDoor: { ...run.door },
          fullLineShare: Number((secondsWithLine / elapsed).toFixed(3)),
          sparseDoorShare: Number((secondsSparse / elapsed).toFixed(3)),
        };
      changed = true;
      target = nextPurchase(run);
      price = priceOf(run, target);
    }
    if (changed) refresh();
  }
}

// Also compare Patient Zero when it is the last remaining card in the rotation.
const rotation = values['outbreak-last'] ? [...cards.filter(id => id !== cards[1]), cards[1]] : cards;
for (const count of wins)
  for (const seed of seeds) {
    const managers = { ...ordinary.managers };
    const owned = values.solo && count ? [cards[count - 1]] : rotation.slice(0, count);
    const account = { managers, cash: new BigNumber(), gems: new BigNumber() };
    for (let repeat = 0; repeat < level; repeat++)
      applyAwardItems(
        account,
        owned.map(managerId => ({ kind: 'event-manager-level', managerId })),
        { city, clearedVenues: 0 }
      );
    for (const id of owned) assert.equal(managers[id].level, level);
    if (values.physical) {
      const { times, paidPassengers, paidRings } = playPhysical(
        city,
        venues,
        managers,
        random(seed),
        nextPurchase,
        !!values['always-crank'],
        !!values['airport-100']
      );
      console.log(
        JSON.stringify({
          city,
          seed,
          wins: count,
          cardLevel: level,
          physical: true,
          airport100: !!values['airport-100'],
          seconds: times.reduce((a, b) => a + b, 0),
          venues: times,
          paidPassengers,
          paidRings,
        })
      );
      continue;
    }
    const bonuses = managerBonuses(managers);
    const rows: ReturnType<typeof playVenue>[] = [];
    if (values['airport-opening']) {
      assert.equal(city, 30);
      const effects = new EvacuationEffects(random(seed + 6));
      effects.replaceManagers(bonuses.sources, bonuses.circleBonus);
      rows.push(playVenue(6, effects, true));
    } else {
      for (let i = 0; i < venues; i++) {
        const effects = new EvacuationEffects(random(seed + i));
        effects.replaceManagers(bonuses.sources, bonuses.circleBonus);
        rows.push(playVenue(i, effects));
      }
    }
    console.log(
      JSON.stringify({
        city,
        seed,
        wins: count,
        cardLevel: level,
        solo: !!values.solo,
        airportOpening: !!values['airport-opening'],
        outbreakLast: !!values['outbreak-last'],
        alwaysCrank: !!values['always-crank'],
        ordinaryCircleBonus: ordinary.bonus,
        seconds: rows.reduce((s, r) => s + r.seconds, 0),
        venues: rows,
      })
    );
  }
