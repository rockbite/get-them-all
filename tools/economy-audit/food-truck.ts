/** Replay an ordinary San Francisco Food Truck with the recovered restaurant records.
 * Run: node --import tsx tools/economy-audit/food-truck.ts /path/to/eatventure/1.55.5 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BigNumber } from '../../src/game-data/BigNumber';

type Point = { x: number; y: number };
type Slot = { Position: Point; Direction: Point };
type Kind = 'WorkerCountUpgrades' | 'CustomerCountUpgrades' | 'WorkerSpeedUpgrades' |
  'AllItemProfitUpgrades' | 'StationProfitUpgrades' | 'StationCookSpeedUpgrades';
type Package = {
  ranks: { station_index: string; internal_level: string; base_open_price: string; base_upgrade_price: string;
           base_item_value: string; base_prep_seconds: string; tier: string }[];
  perks: { kind: Kind; station: number; price: string; effect: string | number }[];
  renovation: string; slots: Slot[][]; counters: Point[]; spawns: Point[]; floor: Point[]; entry: Point[]; outdoorCounters: Point[];
  tiers: { slot_unlock_tiers: number[] }; giftInterval: number; giftLifetime: number;
  giftSeconds: number; idleFactor: string; boostDuration: string; boost: string;
};
const reader = fileURLToPath(new URL('./read-food-truck.py', import.meta.url));
const source: Package = JSON.parse(execFileSync('python3', [reader, ...process.argv.slice(2)], { encoding: 'utf8' }));
const amount = BigNumber.fromSaveString;
const copy = (value: BigNumber) => new BigNumber().set(value);
const rows = source.slots.map((_, i) => source.ranks.filter(row => +row.station_index === i)
  .sort((a, b) => +a.internal_level - +b.internal_level)
  .map(row => ({ open: amount(row.base_open_price), rank: amount(row.base_upgrade_price),
    value: amount(row.base_item_value), prep: +row.base_prep_seconds, tier: +row.tier })));
const perks = source.perks.map(p => ({ ...p, price: amount(p.price), effect: +p.effect }))
  .filter(p => p.station < 0 || p.price.compareTo(rows[p.station].at(-1)!.rank) <= 0)
  .sort((a, b) => a.price.compareTo(b.price));
if (perks.length !== 23 || rows.some(r => r.length !== 75)) throw new Error('Wrong Food Truck profile');
const renovation = amount(source.renovation);
type Mode = { name: string; boost: 'none' | 'once' | 'always' | 'late'; gifts: number };
const modes: Mode[] = [
  { name: 'No ads', boost: 'none', gifts: 0 },
  { name: 'Two investors', boost: 'none', gifts: 2 },
  { name: 'One ×2', boost: 'once', gifts: 0 },
  { name: 'One ×2 plus two investors', boost: 'once', gifts: 2 },
  { name: 'Late ×2 plus three investors', boost: 'late', gifts: 3 },
  { name: 'Sustained ×2', boost: 'always', gifts: 0 },
  { name: 'Sustained ×2 plus two investors', boost: 'always', gifts: 2 },
];
type Guest = { station: number; waiting: number; outstanding: number; needsOrder: boolean; sequence: number; counter: Point; arrival: number };
type Worker = { position: Point; busy: boolean };
const key = (point: Point) => point.x + ':' + point.y;
const adjacent = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const floor = new Set(source.floor.map(key));
const stationFeet = source.slots.map(slots => slots.map(s => ({
  x: s.Position.x + s.Direction.x, y: s.Position.y + s.Direction.y,
})));
const entryDistance = source.entry.slice(1).reduce((sum, p, i) =>
  sum + Math.hypot(p.x - source.entry[i].x, p.y - source.entry[i].y), 0);
const arrivalSeconds = source.outdoorCounters.map(p => {
  const entry = source.entry.at(-1)!;
  const dx = Math.abs(entry.x - p.x), dy = Math.abs(entry.y - p.y);
  // 4368 marks all seven customer-side cells on y10 nonwalkable. Route along y11,
  // then 3065 appends the last step to the actual order slot.
  return (entryDistance + dx + dy) / 2;
});
function simulate(mode: Mode, seed: number, extraDelay: number) {
  let randomState = seed;
  const pick = (n: number) => {
    randomState = (Math.imul(1664525, randomState) + 1013904223) >>> 0;
    return Math.floor(randomState / 4294967296 * n);
  };
  let time = 0, finished = false, walkSpeed = 1, orderIndex = -1, purchases = 0, orderSequence = 0;
  let boostStart = mode.boost === 'late' ? Infinity : 0;
  let giftPresentUntil = -Infinity;
  const wallet = copy(rows[0][0].open).add(1); // Native 2135 grants floor(unlock + 1).
  const ranks = [0, 0, 0], speed = [1, 1, 1], profit = [1, 1, 1], sales = [0, 0, 0];
  const owned = new Set<number>(), busySlots = new Set<string>();
  const workers: Worker[] = [], guests: Guest[] = [];
  const milestones: Record<string, number> = {};
  const quotes: { at: number; ranks: number[]; payout: string; purchases: number; rankPurchases: number }[] = [];
  const events: { time: number; act: () => void; activity?: number | 'walk' }[] = [];
  const after = (seconds: number, act: () => void, activity?: number | 'walk') =>
    events.push({ time: time + seconds, act, activity });
  function rescale(activity: number | 'walk', previous: number, next: number) {
    for (const event of events) if (event.activity === activity)
      event.time = time + (event.time - time) * previous / next;
  }
  function addGuest() {
    const g: Guest = { station: -1, waiting: 0, outstanding: 0, needsOrder: false, sequence: 0,
      counter: source.counters[guests.length], arrival: arrivalSeconds[guests.length] };
    guests.push(g);
    after(g.arrival + extraDelay, () => { g.needsOrder = true; });
  }
  function addWorker() { workers.push({ position: source.spawns[workers.length], busy: false }); }
  function payoutFactor() {
    return mode.boost === 'always' || (['once', 'late'].includes(mode.boost) && time >= boostStart && time < boostStart + +source.boostDuration) ? +source.boost : 1;
  }
  const value = (s: number) => copy(rows[s][ranks[s] - 1].value).mul(profit[s]);
  const slotsAvailable = (s: number) => ranks[s] === 0 ? 0 :
    source.slots[s].filter((_, i) => source.tiers.slot_unlock_tiers[i] <= rows[s][ranks[s] - 1].tier).length;
  let routeKey = '';
  const paths = new Map<string, number>();
  function walk(from: Point, to: Point) {
    const enabled = ranks.map((_, s) => slotsAvailable(s)), signature = enabled.join(',');
    if (signature !== routeKey) { paths.clear(); routeKey = signature; }
    const route = key(from) + '/' + key(to);
    let steps = paths.get(route);
    if (steps === undefined) {
      const blocked = new Set(source.slots.flatMap((slots, s) => slots.slice(0, enabled[s]).map(slot => key(slot.Position))));
      const queue = [{ ...from, steps: 0 }], seen = new Set<string>();
      const open = (p: Point) => floor.has(key(p)) && !blocked.has(key(p));
      while (queue.length) {
        queue.sort((a, b) => b.steps - a.steps);
        const pos = queue.pop()!;
        if (seen.has(key(pos))) continue;
        seen.add(key(pos));
        if (pos.x === to.x && pos.y === to.y) { steps = pos.steps; break; }
        for (const [dx, dy] of adjacent) {
          const next = { x: pos.x + dx, y: pos.y + dy }, xy = key(next);
          if (dx && dy && (!open({ x: pos.x + dx, y: pos.y }) || !open({ x: pos.x, y: pos.y + dy }))) continue;
          if (open(next) && !seen.has(xy)) {
            queue.push({ ...next, steps: pos.steps + Math.hypot(dx, dy) });
          }
        }
      }
      if (steps === undefined) throw new Error('Unreachable Food Truck kitchen destination ' + route);
      paths.set(route, steps);
    }
    return steps / (2 * walkSpeed);
  }
  function buy() {
    while (true) {
      let cheapest = renovation, station = -1, perkIndex = -1;
      for (let s = 0; s < ranks.length; s++) {
        const r = ranks[s];
        if (r === rows[s].length) continue;
        const cost = r ? rows[s][r - 1].rank : rows[s][0].open;
        if (cost.compareTo(cheapest) < 0) { cheapest = cost; station = s; }
      }
      for (let i = 0; i < perks.length; i++) {
        const p = perks[i];
        if (owned.has(i) || (p.station >= 0 && !ranks[p.station])) continue;
        if (p.price.compareTo(cheapest) < 0) { cheapest = p.price; station = -1; perkIndex = i; }
        break;
      }
      if (wallet.compareTo(cheapest) < 0) return;
      wallet.sub(cheapest);
      if (station >= 0) {
        ranks[station]++;
        if ([1, 10, 25, 50, 75].includes(ranks[station])) milestones[station + '/' + ranks[station]] = time;
      } else if (perkIndex >= 0) {
        owned.add(perkIndex);
        const p = perks[perkIndex];
        switch (p.kind) {
          case 'WorkerCountUpgrades': addWorker(); break;
          case 'CustomerCountUpgrades': addGuest(); break;
          case 'WorkerSpeedUpgrades':
            rescale('walk', walkSpeed, walkSpeed + p.effect); walkSpeed += p.effect; break;
          case 'AllItemProfitUpgrades': profit.forEach((_, i) => { profit[i] *= p.effect; }); milestones.overdrive = time; break;
          case 'StationProfitUpgrades': profit[p.station] *= p.effect; break;
          case 'StationCookSpeedUpgrades':
            rescale(p.station, speed[p.station], speed[p.station] + p.effect); speed[p.station] += p.effect; break;
        }
      } else {
        if (ranks.some(r => r !== 75)) throw new Error('Early renovation');
        finished = true; return;
      }
      purchases++;
    }
  }
  function takeOrder(g: Guest) {
    g.sequence = ++orderSequence;
    const open = ranks.filter(Boolean).length;
    orderIndex = (orderIndex + 1) % open;
    const occupied = new Set(guests.filter(x => x.outstanding).map(x => x.station));
    const alternatives = ranks.flatMap((r, s) => r && !occupied.has(s) ? [s] : []);
    g.station = occupied.has(orderIndex) && alternatives.length ? alternatives[pick(alternatives.length)] : orderIndex;
    // Native int Range(1, min(tier+2, 4)), upper endpoint exclusive.
    g.waiting = g.outstanding = 1 + pick(Math.min(4, rows[g.station][ranks[g.station] - 1].tier + 2) - 1);
  }
  function closestWorker(to: Point) {
    if (!workers[0].busy) return workers[0];
    const distance = (w: Worker) => (w.position.x - to.x) ** 2 + (w.position.y - to.y) ** 2;
    return workers.filter(w => !w.busy).sort((a, b) => distance(a) - distance(b))[0];
  }
  function assignOrders() {
    for (const g of guests.filter(g => g.needsOrder)) {
      const w = closestWorker(g.counter);
      if (!w) return;
      w.busy = true; g.needsOrder = false;
      after(walk(w.position, g.counter), () => {
        w.position = g.counter;
        after(1, () => { w.busy = false; takeOrder(g); });
      }, 'walk');
    }
  }
  function assignCooking() {
    // 5299 sorts orders by creation ID, takes the first unoccupied slot in data order,
    // then 5285 picks the closest free worker by squared grid distance.
    for (const g of guests.filter(g => g.waiting).sort((a, b) => a.sequence - b.sequence)) {
      const s = g.station;
      while (g.waiting) {
        const i = stationFeet[s].slice(0, slotsAvailable(s)).findIndex((_, i) => !busySlots.has(s + '/' + i));
        if (i < 0) break;
        const pos = stationFeet[s][i], w = closestWorker(source.slots[s][i].Position);
        if (!w) return;
        w.busy = true; busySlots.add(s + '/' + i); g.waiting--;
        after(walk(w.position, pos), () => {
          w.position = pos;
          after(rows[s][ranks[s] - 1].prep / speed[s], () => {
            busySlots.delete(s + '/' + i);
            const fare = value(s);
            after(walk(pos, g.counter), () => {
              w.position = g.counter; w.busy = false; wallet.add(fare.mul(payoutFactor())); sales[s]++;
              if (--g.outstanding === 0) after(g.arrival + extraDelay, () => { g.needsOrder = true; });
              buy();
            }, 'walk');
          }, s);
        }, 'walk');
      }
    }
  }
  function assign() {
    // Native 5310 rotates attend/cook/harvest/deliver once per frame. A neutral Food Truck
    // cook delivers its own dish; only one rotation phase puts cooking ahead of attending.
    if (Math.floor(time * 60) % 4 === 0) { assignCooking(); assignOrders(); }
    else { assignOrders(); assignCooking(); }
  }
  addWorker(); addGuest(); buy();
  function takeGift() {
    const gift = new BigNumber();
    ranks.forEach((r, s) => { if (r) gift.add(value(s).div(rows[s][r - 1].prep)); });
    gift.mul(+source.idleFactor).mul(source.giftSeconds).mul(payoutFactor());
    const before = [...ranks], n = purchases; wallet.add(gift); buy();
    quotes.push({ at: time, ranks: before, payout: gift.toSaveString(), purchases: purchases - n,
      rankPurchases: ranks.reduce((sum, r, i) => sum + r - before[i], 0) });
    giftPresentUntil = -Infinity;
    if (quotes.length < mode.gifts) after(source.giftInterval, spawnGift);
  }
  function spawnGift() {
    if (mode.boost !== 'late' || time >= boostStart) { takeGift(); return; }
    const expiry = time + source.giftLifetime;
    giftPresentUntil = expiry;
    after(source.giftLifetime, () => {
      if (giftPresentUntil !== expiry) return;
      giftPresentUntil = -Infinity;
      after(source.giftInterval, spawnGift);
    });
  }
  if (mode.gifts) after(source.giftInterval, spawnGift);
  while (!finished) {
    if (mode.boost === 'late' && ranks[2] >= 25 && boostStart === Infinity) {
      boostStart = time;
      if (time < giftPresentUntil) takeGift();
    }
    assign();
    events.sort((a, b) => a.time - b.time);
    const next = events.shift();
    if (!next || next.time > 1e6) throw new Error('Food Truck stalled');
    time = next.time; next.act();
  }
  return { time, quotes, milestones, sales, perksBought: owned.size };
}
const runs = Array.from({ length: 15 }, (_, i) => i + 1);
const report = [0, 2].flatMap(extraDelay => modes.map(mode => {
  const results = runs.map(seed => ({ seed, ...simulate(mode, seed, extraDelay) })).sort((a, b) => a.time - b.time);
  const middle = results[Math.floor(results.length / 2)];
  return { profile: process.argv.includes('--easy') ? 'experiment 135' : 'ordinary', scenario: mode.name, extraArrivalSeconds: extraDelay, runs: runs.length,
    minSeconds: results[0].time, medianSeconds: middle.time, maxSeconds: results.at(-1)!.time, medianRun: middle };
}));
// Fixed snapshot also separates a gift's purchasing power from the buyer's current wallet.
const checkpoint = [75, 63, 42];
const fixed = [false, true].map(overdrive => {
  const profit = [3, 3, 1];
  const quote = new BigNumber();
  for (const [s, r] of checkpoint.entries())
    quote.add(copy(rows[s][r - 1].value).mul(profit[s]).div(rows[s][r - 1].prep));
  quote.mul(+source.idleFactor).mul(source.giftSeconds).mul(+source.boost).mul(overdrive ? 5 : 1);
  const affordable = checkpoint.map((r, s) => {
    const budget = copy(quote);
    let next = r;
    while (next < 75 && budget.compareTo(rows[s][next - 1].rank) >= 0) budget.sub(rows[s][next++ - 1].rank);
    return next - r;
  });
  return { ranks: checkpoint, overdrive, quote: quote.toSaveString(), affordableFromGiftAlone: affordable };
});
console.log(JSON.stringify({ arrivalSeconds, fixed, runs: report }, null, 2));
