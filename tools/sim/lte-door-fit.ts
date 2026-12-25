/** Fit an event economy's vehicle fill level and door prices to its own station traffic.
 *
 * The reference player collects at once and buys the cheapest station level, for one event
 * of `--hours`. The station level it reaches fills a vehicle. A door rank goes on sale when
 * traffic reaches `--use` of what the installed door passes on its motor. It then costs
 * `--share` of the next level of the player's most developed station. The door grows through the doors of
 * the campaign venues in order, ending at the borrowed venue's own, so a wide door is never
 * sold before the traffic of a wide venue. Within one venue's door the smallest step that
 * clears the traffic is chosen. Ranks the event's own hours never need are priced by buying
 * station levels onward.
 *
 * Use --claim-rewards for a player who also collects every ready currency payout and free box.
 * Usage: npm run sim:lte:fit -- <balance.json>... [--hours 72] [--use 0.9] [--share 1] [--claim-rewards] [--write]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadLteBalance, LteRuntime, BigNumber as Decimal } from '../../vendor/lte-runner/src/runtime';
import { TransitLedger } from '../../src/lte/economy/TransitLedger';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels as venues } from '../../src/game/economy/Balance';
import { doorUpgradeIds, type DoorLevels, type DoorUpgrade, type LevelDef } from '../../src/game/economy/types';
import { authoredEvacuationTuning, type EvacuationTuning } from '../../src/lte/content/evacuationTuning';
import { campaignSuppliedWheelCapacity } from './supplied-wheel';
import { buyLevels, cheapestLevel, dearestNextLevel, eventStations, eventVenue, tend } from './lte-player';
import routes from '../../src/game/data/route-lifetime.json';

const { values: options, positionals: paths } = parseArgs({ allowPositionals: true, options: {
  hours: { type: 'string', default: '72' }, use: { type: 'string', default: '0.9' },
  share: { type: 'string', default: '1' }, 'claim-rewards': { type: 'boolean' },
  write: { type: 'boolean', default: false },
} });
const hours = Number(options.hours), use = Number(options.use), share = Number(options.share);
if (!paths.length || !(hours > 0) || !(use > 0 && use <= 1) || !(share > 0)) throw Error('Usage: lte-door-fit <balance.json>... [--hours n] [--use 0..1] [--share n] [--claim-rewards] [--write]');

type Prices = Record<DoorUpgrade, string[]>;
const doorOf = (venue: LevelDef) => Object.fromEntries(doorUpgradeIds.map(id => [id, venue.door[id].length])) as DoorLevels;
const capacityRanks = ['motor', 'blade', 'size'] as const;
const handRanks = ['gear', 'flywheel'] as const;
interface Purchase { id: DoorUpgrade; rank: number; price: Decimal; seconds?: number; demand: number; before: number; after: number; levels: number[] }
const rounded = (amount: Decimal) => new Decimal(amount.toPrecision(2, Decimal.ROUND_UP)).integerValue(Decimal.ROUND_UP);
const clock = (seconds?: number) => seconds === undefined ? 'later' : seconds < 3600 ? (seconds / 60).toFixed(1) + ' min' : (seconds / 3600).toFixed(1) + ' h';

function fit(path: string) {
  const balance = loadLteBalance(JSON.parse(readFileSync(path, 'utf8')));
  const authored = authoredEvacuationTuning(balance);
  const stations = eventStations(balance);
  const pace = 1.15 ** authored.walkers.walkPacePurchases;
  const rates = new Map<string, number>();
  function capacity(door: DoorLevels) {
    const key = [door.motor, door.size, door.blade].join('/');
    let rate = rates.get(key);
    if (rate === undefined) rates.set(key, rate = campaignSuppliedWheelCapacity(door, 0, 1, pace));
    return rate;
  }

  /** One event. `prices` replays a finished price list. Without it the door is priced as it is needed. */
  function replay(knobs: EvacuationTuning, gate: boolean, prices?: Prices) {
    const world = eventVenue(stations, knobs);
    const caps = doorOf(world.venue);
    const earlier = venues.slice(0, world.venue.campaign!.levelIndex + 1).map(doorOf);
    const delays = routes[world.venue.id as keyof typeof routes].sparse;
    const delay = delays[Math.min(knobs.walkers.walkPacePurchases, delays.length - 1)];
    let seed = 12345;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const r = new LteRuntime(balance, undefined, random, random, random);
    const ledger = new TransitLedger(stations.length, amount => r.creditCollected(amount), undefined, knobs.policy?.distributeWholeRings);
    const index = new Map(stations.map((s, i) => [s.id, i]));
    if (gate) r.collectionSink = (amount, id, n) => ledger.collect(index.get(id)!, amount, new Decimal(n));
    const door = { ...knobs.wheel.start }, purchases: Purchase[] = [], stages: number[] = [];
    const arrivals = stations.map(() => [] as { count: number; due: number }[]);
    const last = stations.map(() => -Infinity), out = new BigNumber();
    const levels = () => stations.map(s => r.getBusinessProgress(s.id).level);
    let wanted: { id: DoorUpgrade; price: Decimal; demand: number } | undefined;
    let now: number | undefined = 0, budget = 0, nextSlot = 0, queued = 0, busy = 0;

    /** The smallest step toward the next venue's door that clears the traffic. When none does, the largest. */
    function nextRank(demand: number) {
      const target = earlier.find(venue => capacityRanks.some(id => door[id] < Math.min(venue[id], caps[id])));
      if (!target) return;
      let best: { id: DoorUpgrade; rate: number } | undefined;
      for (const id of capacityRanks) {
        if (door[id] >= Math.min(target[id], caps[id]) || (prices && door[id] >= prices[id].length)) continue;
        const rate = capacity({ ...door, [id]: door[id] + 1 });
        const clears = rate * use >= demand, bestClears = best ? best.rate * use >= demand : false;
        if (!best || (clears && !bestClears) || (clears === bestClears && (clears ? rate < best.rate : rate > best.rate))) best = { id, rate };
      }
      return best?.id;
    }
    function buy(id: DoorUpgrade, price: Decimal, demand: number) {
      const before = capacity(door);
      door[id]++;
      purchases.push({ id, rank: door[id], price, seconds: now, demand, before, after: capacity(door), levels: levels() });
      wanted = undefined;
    }
    /** Offer the next rank once traffic is close to what the door passes. */
    function shop() {
      const demand = world.demand(r);
      while (!wanted && demand > use * capacity(door)) {
        const id = nextRank(demand), level = dearestNextLevel(r, stations);
        if (!id || !level) return;
        const price = prices ? new Decimal(prices[id][door[id]]) : rounded(level.times(share));
        if (now === undefined) buy(id, price, demand);
        else wanted = { id, price, demand };
      }
      if (wanted && r.cash.gte(wanted.price)) {
        r.spendCash(wanted.price);
        buy(wanted.id, wanted.price, wanted.demand);
        shop();
      }
      // A finished price list also sells the hand parts. The player takes them when they are small change.
      if (prices && now !== undefined && levels().some(level => level > 0)) for (const id of handRanks) {
        const price = prices[id][door[id]];
        if (price && r.cash.gte(new Decimal(price).times(4))) { r.spendCash(new Decimal(price)); door[id]++; }
      }
    }

    for (let t = 0; t < hours * 3600;) {
      const step = t < 600 ? 0.25 : t < 3600 ? 1 : 4;
      now = t;
      if (options['claim-rewards']) {
        for (const collector of r.collectors.getStates()) {
          if (collector.claimable) r.collectors.claim(collector.characterId);
        }
        if (r.crates.claimTimedCrate()) r.openNextCrate();
      }
      tend(r, stations);
      if (gate) shop();
      // Saving for a door rank comes before the next station level.
      if (!wanted) buyLevels(r, stations, gate ? shop : undefined);
      if (gate) {
        for (let i = 0; i < stations.length; i++) {
          if (ledger.potIsEmpty(i) || t - last[i] < world.minimum) continue;
          const walkers = world.load(r, i);
          const n = ledger.maxDispatch(i, Math.max(0, Math.min(walkers, knobs.walkers.unpaidVehicles * walkers - ledger.unpaid(i))));
          ledger.dispatch(i, n);
          last[i] = t;
          if (n) arrivals[i].push({ count: n, due: t + delay[i] });
        }
        const rate = capacity(door);
        if (world.demand(r) > rate) busy += step;
        budget = Math.min(budget + rate * step, Math.max(1, rate * step));
        for (let moved = true; budget >= 1 && moved;) {
          moved = false;
          for (let k = 0; k < stations.length && budget >= 1; k++) {
            const slot = (nextSlot + k) % stations.length, head = arrivals[slot][0];
            if (!head || head.due > t) continue;
            ledger.admit(slot, 1, out);
            budget--;
            moved = true;
            if (!--head.count) arrivals[slot].shift();
            nextSlot = (slot + 1) % stations.length;
          }
        }
        ledger.flush();
        queued = Math.max(queued, stations.reduce((sum, _, i) => sum + ledger.unpaid(i), 0));
      }
      r.tick(step);
      t += step;
      while (stages.length < balance.settings.milestoneThresholds.length
        && r.lifetimeCashEarned.gte(balance.settings.milestoneThresholds[stages.length])) stages.push(t);
    }
    const end = { levels: levels(), score: r.lifetimeCashEarned.toPrecision(4), demand: world.demand(r), queued, door: { ...door },
      busy: busy / (hours * 3600) };
    if (gate && !prices) {
      // Ranks this event never needed: keep buying station levels to find where traffic asks for each.
      now = undefined;
      wanted = undefined;
      r.setCash('1e2000');
      for (let level = cheapestLevel(r, stations); level && capacityRanks.some(id => door[id] < caps[id]); level = cheapestLevel(r, stations)) {
        r.advanceBusinessLevels(level.id, 1);
        shop();
      }
    }
    return { stages, purchases, caps, end, layoutId: world.layoutId, finalDemand: world.demand(r), finalRate: capacity(door) };
  }

  const free = replay(authored, false);
  const fullAtLevel = Math.max(...free.end.levels);
  const knobs: EvacuationTuning = { ...authored, walkers: { ...authored.walkers, fullAtLevel: authored.walkers.fullAtLevel ?? fullAtLevel } };
  const fitted = replay(knobs, true);
  const prices = Object.fromEntries(doorUpgradeIds.map(id => [id, [] as string[]])) as Prices;
  for (const p of fitted.purchases) prices[p.id][p.rank - 1] = p.price.toFixed();
  for (const id of capacityRanks) {
    // The starting rank is installed, so its price is never charged.
    for (let rank = authored.wheel.start[id]; rank > 0; rank--) prices[id][rank - 1] ??= prices[id][rank] ?? '1';
  }
  // Hand parts are sold between the ranks this event's own hours need, at half the price of the rank beside them.
  const paid = fitted.purchases.filter(p => p.seconds !== undefined), hand = handRanks.flatMap(id => Array.from({ length: fitted.caps[id] }, (_, rank) => ({ id, rank })))
    .sort((a, b) => a.rank - b.rank);
  hand.forEach(({ id, rank }, k) => {
    const beside = paid[Math.min(paid.length - 1, Math.floor((k + 1) * paid.length / (hand.length + 1)))];
    prices[id][rank] = rounded(beside.price.div(2)).toFixed();
  });
  const checked = replay(knobs, true, prices);

  console.log(`\n${balance.id}: ${stations.length} stations in ${fitted.layoutId}, vehicles full at level ${knobs.walkers.fullAtLevel}`);
  const boughtAt = (p: Purchase) => checked.purchases.find(other => other.id === p.id && other.rank === p.rank)?.seconds;
  console.table(fitted.purchases.map(p => ({
    part: p.id + ' ' + p.rank, price: p.price.toPrecision(3), needed: clock(p.seconds), bought: clock(boughtAt(p)),
    'traffic/s': +p.demand.toFixed(1), 'door before/s': +p.before.toFixed(1), 'after/s': +p.after.toFixed(1), levels: p.levels.join('/'),
  })));
  console.table(Object.entries({ 'No door': free, 'Fitted door': checked }).map(([run, { stages, end }]) => ({
    run, stages: stages.length, 'stage 1': clock(stages[0]), 'stage 2': clock(stages[1]), 'stage 3': clock(stages[2]),
    score: end.score, levels: end.levels.join('/'), 'end traffic/s': +end.demand.toFixed(1), 'peak unpaid': end.queued,
    'time over door': (100 * end.busy).toFixed(1) + '%',
    door: doorUpgradeIds.map(id => id[0] + end.door[id]).join(' '),
  })));
  if (fitted.finalDemand > fitted.finalRate) console.log(`Every station at its limit sends ${fitted.finalDemand.toFixed(1)}/s. The venue's last door passes ${fitted.finalRate.toFixed(1)}/s.`);
  return { id: balance.id, fit: { fullAtLevel: knobs.walkers.fullAtLevel!, prices } };
}

const book = new URL('../../src/game/data/event-evacuation-fits.json', import.meta.url);
for (const path of paths) {
  const { id, fit: row } = fit(path);
  console.log('FIT ' + JSON.stringify({ [id]: row }));
  if (options.write) {
    const fits = JSON.parse(readFileSync(book, 'utf8'));
    fits[id] = { ...fits[id], ...row };
    writeFileSync(book, JSON.stringify(fits, null, 2) + '\n');
  }
}
