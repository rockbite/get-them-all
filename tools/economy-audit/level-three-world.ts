/** Run one Food Truck counterpart from its first dispatch through renovation in the production world.
 * node --import tsx tools/economy-audit/level-three-world.ts none|once|two|late|sustained
 * "late" watches one income ad at station three rank 25, then the next three cash balloons.
 * "two" watches one income ad and the first two cash balloons. Ad playback time is excluded.
 * --hand keeps cranking after the first motor. --instant-fares pays the schedule directly
 * to isolate time spent dispatching and collecting fares at the wheel.
 */
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GameSession } from '../../src/game/GameSession';
import { World } from '../../src/game/World';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PassengerFares } from '../../src/game/economy/PassengerFares';
import { doorUpgradeIds } from '../../src/game/economy/types';
import { finishQuest, questReady } from '../../src/game/economy/Quests';
import { levelForCity } from '../../src/game/economy/Balance';
import { referenceDishValue, referencePrepSeconds } from '../../src/game/economy/EconomicReference';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { wheelAfterLevel } from '../../src/game/economy/WheelSteps';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';

const scenario = process.argv[2] ?? 'none';
assert(['none', 'once', 'two', 'late', 'sustained'].includes(scenario));
const instantFares = process.argv.includes('--instant-fares');
const keepCranking = process.argv.includes('--hand');
const def = levelForCity(2, 1);
const seed = new LevelRun(def).snapshot();
seed.door = wheelAfterLevel({ ...seed.door, gear: levelForCity(1, 1).door.gear.length });
const store = new Map([[SAVE_KEY, JSON.stringify({
  version: 3, wheelCatalog: 1, location: 0, levelIndex: 2, run: seed, stationCreditUnit: 'passengers',
  managers: {}, managerGiftBoxes: [], managerGiftSchedule: 1,
  stationCredit: startingCredit(def), rings: '0', levelSpentRings: '0', levelPeakRings: '0', gems: '0',
})]]);
Object.assign(globalThis, {
  window: new EventTarget(), document: new EventTarget(),
  localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
});
let rng = 1977;
Math.random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
let frame = 0;
const fps = 60;
const seconds = () => Number((frame / fps).toFixed(3));
Date.now = () => 1_800_000_000_000 + Math.round(frame * 1000 / fps);

const receipts = def.stations.map(() => new BigNumber());
const released = def.stations.map(() => 0), paid = def.stations.map(() => 0);
const release = PassengerFares.prototype.release;
PassengerFares.prototype.release = function (i, n, multiplier) {
  release.call(this, i, n, multiplier);
  released[i] += n;
};
const settle = PassengerFares.prototype.settleAtDoor;
PassengerFares.prototype.settleAtDoor = function (i, n, tip, out, multiplier) {
  const result = settle.call(this, i, n, tip, out, multiplier);
  assert(result.compareToNumber(0) > 0, 'Every physical exit on an open route must pay a positive fare');
  receipts[i].add(result);
  paid[i] += n;
  return result;
};

const world = new World(readSettings(preferred));
const game = new GameSession(new PlayerSave(), world);
world.resize(390, 844, 844);
const { run } = game;
assert.equal(game.managerCircleBonus, 0);
assert.deepEqual(game.data.managers, {});
type Purchase = { name: string; price: BigNumber; buy(): boolean };
function nextPurchase(): Purchase {
  const offers: Purchase[] = [];
  for (const [i, level] of run.stationLevels.entries()) {
    const price = run.stationCost(i);
    if (price) offers.push({ name: 'rank/' + i + '/' + (level + 1), price, buy: () => game.buyStation(i) });
  }
  for (const upgrade of game.level.upgrades) {
    if (run.upgradeOffered(upgrade)) offers.push({
      name: 'shop/' + upgrade.id, price: run.upgradePrice(upgrade.id), buy: () => game.buyUpgrade(upgrade.id),
    });
  }
  for (const id of doorUpgradeIds) {
    const price = run.doorPrice(id);
    if (price && run.doorOffered(id)) offers.push({
      name: 'wheel/' + id + '/' + (run.door[id] + 1), price, buy: () => game.buyDoor(id),
    });
  }
  if (run.stationsMaxed) offers.push({ name: 'renovate', price: run.finishPrice, buy: () => game.finishLevel() });
  assert(offers.length);
  return offers.reduce((a, b) => b.price.lessThen(a.price) ? b : a);
}
const amount = new BigNumber();
const checkpoints: object[] = [];
const balloons: object[] = [];
function snapshot() {
  return { seconds: seconds(), ranks: [...run.stationLevels], wallet: game.wallet.rings.toSaveString(),
    paid: [...paid], released: [...released], receipts: receipts.map(a => a.toSaveString()),
    scheduledPerSecond: run.productionPerSecond(amount).toSaveString() };
}

// Native investor cash on the exact same station ranks and item-profit purchases.
function matchedInvestorGift() {
  const total = new BigNumber();
  for (const [i, rank] of run.stationLevels.entries()) {
    const station = def.stations[i];
    const value = referenceDishValue(2, i, rank, new BigNumber());
    for (const perk of def.upgrades) {
      if (perk.value && run.has(perk.id) && (!perk.station || perk.station === station.id)) value.mul(perk.value);
    }
    total.add(value.div(referencePrepSeconds(i)));
  }
  return total.mul(Math.fround(.1) * 500 * game.doorIncomeMultiplier);
}

function affordableRanks(reward: BigNumber, i: number) {
  const copy = new LevelRun(def, run.snapshot(), run.effects);
  const remaining = new BigNumber().set(reward);
  const start = copy.stationLevels[i];
  for (let price = copy.stationCost(i); price && !remaining.lessThen(price); price = copy.stationCost(i)) {
    remaining.sub(price);
    copy.upgradeStation(i);
  }
  return copy.stationLevels[i] - start;
}

let boosts = 0;
function boost() { assert(game.grantIncomeBoostAd('boost-' + ++boosts)); }
const tick = 1 / fps;
let next = nextPurchase();
try {
  if (scenario !== 'none' && scenario !== 'late') boost();
  for (frame = 1; frame <= 24 * 60 * 60 * fps; frame++) {
    if (scenario === 'late' && !boosts && run.stationLevels[2] >= 25) boost();
    if (scenario === 'sustained' && game.incomeBoostSecondsLeft <= 0) boost();
    if (instantFares) {
      // Counterfactual: every scheduled fare is spendable immediately, at the current rank.
      game.tick(tick);
      game.wallet.earn(run.productionPerSecond(amount).mul(tick * game.doorIncomeMultiplier));
    } else {
      if (keepCranking || !run.door.motor) world.crank(1.5 * 2 * Math.PI * tick, tick);
      world.update(tick);
    }
    const liveOffer = game.balloonOfferRings;
    let claim: { purchased: string[]; [key: string]: unknown } | undefined;
    const eligible = scenario === 'two' ? 2 : scenario === 'late' && boosts ? 3 : 0;
    if (liveOffer && balloons.length < eligible) {
      // Older revisions locked the amount at spawn. Newer revisions lock it on tap.
      const rings = game.openBalloonOffer?.(game.balloonOfferUntil) ?? liveOffer;
      const sourceGift = matchedInvestorGift();
      claim = { ...snapshot(), matchedInvestor: sourceGift.toSaveString(), matchedInvestorRanks: run.stationLevels.map((_, i) => affordableRanks(sourceGift, i)),
        itemProfitPurchases: def.upgrades.filter(u => u.value && run.has(u.id)).map(u => u.id), reward: rings.toSaveString(), nextCost: next.price.toSaveString(),
        ranksAffordableByStation: run.stationLevels.map((_, i) => affordableRanks(rings, i)), purchased: [] };
      assert(game.grantBalloonOfferAd('balloon-' + balloons.length, rings, undefined, game.balloonOfferUntil));
      balloons.push(claim);
    }
    while (game.wallet.canAfford(next.price)) {
      const name = next.name;
      if (name === 'renovate') {
        assert(instantFares || game.quests.active().some(q => q.id === finishQuest), 'Finish quest must be visible');
        checkpoints.push({ action: name, ...snapshot() });
      }
      assert(next.buy(), name);
      claim?.purchased.push(name);
      if (game.levelFinished) break;
      if (/^rank\/[0-2]\/(1|25|50|75)$/.test(name) || name.startsWith('wheel/motor/') || name === 'shop/all-value-1') checkpoints.push({ action: name, ...snapshot() });
      next = nextPurchase();
    }
    if (game.levelFinished) break;
    if (frame % fps === 0) {
      for (const quest of [...game.quests.active()]) if (quest.id !== finishQuest && questReady(quest)) game.claimQuest(quest);
      if (frame % (fps * 600) === 0) console.error(scenario, seconds(), run.stationLevels, next.name);
    }
  }
  assert(game.levelFinished, 'Exceeded 24 hours of simulated play');
  assert.equal(scenario !== 'two' || balloons.length === 2, true);
  console.log(JSON.stringify({ scenario, instantFares, keepCranking, seconds: seconds(), boostAds: boosts, balloons, checkpoints }, null, 2));
} finally {
  game.destroy();
  world.dispose();
}
