/** Compare the same greedy station policy against instant credit and simulated gate queues.
 * Usage: npm run sim:lte -- [balance path] [evacuation knob path or -] [seconds] [opening].
 */
import { readFileSync } from 'node:fs';
import { loadLteBalance, LteRuntime, BigNumber as Decimal } from '../../vendor/lte-runner/src/runtime';
import { TransitLedger } from '../../src/lte/economy/TransitLedger';
import { eventDispatchWheel } from '../../src/lte/economy/EventRun';
import { BigNumber } from '../../src/game-data/BigNumber';
import { sparseWheelCapacity } from '../../src/game/economy/DoorCapacity';
import { authoredEvacuationTuning, evacuationTuning } from '../../src/lte/content/evacuationTuning';
import { suppliedWheelCapacity } from './supplied-wheel';
import { buyLevels, eventStations, eventVenue, tend } from './lte-player';
import routes from '../../src/game/data/route-lifetime.json';

const [balancePath = 'backend/lte/balances/tpb-b2/1/balance.json', knobPath, duration = '14400', scenario] = process.argv.slice(2);
const balance = loadLteBalance(JSON.parse(readFileSync(balancePath, 'utf8')));
const knobs = knobPath && knobPath !== '-'
  ? authoredEvacuationTuning({ ...balance, evacuation: JSON.parse(readFileSync(knobPath, 'utf8')) })
  : evacuationTuning(balance);
if (scenario !== undefined && scenario !== 'opening') throw Error('Unknown pacing scenario: ' + scenario);
const seconds = Number(duration);
if (!Number.isSafeInteger(seconds) || seconds < 1) throw Error('Seconds must be a positive integer');
const stations = eventStations(balance);
const { venue, layoutId, minimum, load } = eventVenue(stations, knobs);
const dense = suppliedWheelCapacity(eventDispatchWheel(layoutId), 0, 1, 1.15 ** knobs.walkers.walkPacePurchases);
const route = routes[venue.id as keyof typeof routes].sparse;
/** Same action order, seed and quarter-second decision interval used for the spec 2 reference measurements. */
function play(r: LteRuntime) {
  tend(r, stations);
  buyLevels(r, stations);
}
function simulate(label: string, delays: readonly number[] | null, capacity: number, priority = false) {
  let seed = 12345;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const r = new LteRuntime(balance, undefined, random, random, random);
  let now = 0;
  let firstGate: number | undefined;
  const ledger = new TransitLedger(stations.length, (amount) => {
    if (amount.gt(0)) firstGate ??= now;
    r.creditCollected(amount);
  }, undefined, knobs.policy?.distributeWholeRings);
  const arrivals = stations.map(() => [] as { count: number; due: number }[]);
  const last = stations.map(() => -Infinity),
    out = new BigNumber();
  const stages: number[] = [];
  const index = new Map(stations.map((s, i) => [s.id, i]));
  if (delays) r.collectionSink = (amount, id, n) => ledger.collect(index.get(id)!, amount, new Decimal(n));
  let oneHour = '',
    fourHours = '',
    budget = 0,
    nextSlot = 0;
  const step = 0.25;
  for (let t = 0; t < seconds; t += step) {
    now = t;
    play(r);
    if (delays) {
      for (let i = 0; i < stations.length; i++) {
        if (ledger.potIsEmpty(i) || t - last[i] < minimum) continue;
        const walkers = load(r, i);
        const n = ledger.maxDispatch(i, Math.max(0, Math.min(walkers, knobs.walkers.unpaidVehicles * walkers - ledger.unpaid(i))));
        ledger.dispatch(i, n);
        last[i] = t;
        if (n) arrivals[i].push({ count: n, due: t + delays[i] });
      }
      budget = Math.min(budget + capacity * step, Math.max(1, capacity));
      let moved = true;
      while (budget >= 1 && moved) {
        moved = false;
        for (let k = 0; k < stations.length && budget >= 1; k++) {
          const slot = priority ? k : (nextSlot + k) % stations.length;
          const head = arrivals[slot][0];
          if (!head || head.due > t) continue;
          const n = priority ? Math.min(head.count, Math.floor(budget)) : 1;
          ledger.admit(slot, n, out);
          budget -= n;
          head.count -= n;
          moved = true;
          if (!head.count) arrivals[slot].shift();
          nextSlot = (slot + 1) % stations.length;
        }
      }
      ledger.flush();
    }
    r.tick(step);
    now = t + step;
    while (
      stages.length < balance.settings.milestoneThresholds.length &&
      r.lifetimeCashEarned.gte(balance.settings.milestoneThresholds[stages.length])
    )
      stages.push(Math.round(now));
    if (now === 3600) oneHour = r.lifetimeCashEarned.toPrecision(4);
    if (now === 14400) fourHours = r.lifetimeCashEarned.toPrecision(4);
  }
  return {
    label, firstGate, stages: stages.length, stage1: stages[0], stage2: stages[1], oneHour, fourHours,
    openStations: stations.filter(s => r.getBusinessProgress(s.id).level > 0).length,
    final: r.lifetimeCashEarned.toPrecision(4),
  };
}
const measured = (pace: number) => route[Math.min(pace, route.length - 1)].map((t) => Number(t.toFixed(1)));
const fast = measured(knobs.walkers.walkPacePurchases),
  base = measured(0);
const short = stations.length === 5 ? [6, 6, 8, 9, 9] : fast.map(Math.floor);
const slow = stations.length === 5 ? [8, 8, 11, 13, 13] : base.map(Math.floor);
console.table(scenario === 'opening' ? [
  simulate('Starting wheel', fast, sparseWheelCapacity(venue, knobs.wheel.start)),
] : [
  simulate('Instant', null, dense),
  simulate('Fast walk', fast, dense),
  simulate('Base walk', base, dense),
  simulate('5 walkers/s', short, 5),
  simulate('2 walkers/s', short, 2),
  simulate('2 walkers/s, slot priority', slow, 2, true),
]);
