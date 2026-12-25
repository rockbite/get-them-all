import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { doorUpgradeIds } from '../../src/game/economy/types';
import type { GameSession } from '../../src/game/GameSession';
import { TutorialEvents } from '../../src/tutorial/TutorialEvents';
import { admit, analyticsFixture, plain, ringsText, walker } from './analyticsFixture';

const closedDoor = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
  `${actual} is not ${expected}`);

test('a station dispatch pays its fare for every passenger at the exit', () => {
  const f = analyticsFixture({ levelIndex: 1, run: { stations: [3, 12], upgrades: [], door: closedDoor } }, false);
  const { game } = f, rewards: number[][] = [];
  const first = plain(game.run.stationValue(0)), second = plain(game.run.stationValue(1));
  assert.ok(first > 0 && second > first);
  game.onReward = (x, z, amount) => rewards.push([x, z, plain(amount)]);
  const revision = game.revision;
  admit(game, 1, 2, false, walker(0));
  close(plain(game.wallet.rings), first);
  admit(game, 3, 4, true, walker(1, 5));
  close(plain(game.wallet.rings), first + 5 * second);
  assert.equal(rewards.length, 2);
  assert.deepEqual(rewards.map(([x, z]) => [x, z]), [[1, 2], [3, 4]]);
  close(rewards[0][2], first);
  close(rewards[1][2], 5 * second);
  assert.deepEqual([game.data.admitted, game.data.levelAdmitted], [6, 6]);
  assert.equal(game.revision, revision + 2);

  // The next passenger gets the purchased quote, including when the upgrade raises only the load.
  const oldLoad = game.run.outingCount(1);
  game.wallet.earn(game.run.stationCost(1)!);
  assert.equal(game.buyStation(1), true);
  const raised = plain(game.run.stationValue(1));
  assert.ok(raised >= second && (raised > second || game.run.outingCount(1) > oldLoad));
  admit(game, 0, 0, false, walker(1));
  close(rewards[2][2], raised);

  // Income is saved half a second after it arrives.
  assert.equal(f.persisted().admitted, 6);
  game.tick(.5);
  assert.equal(f.persisted().admitted, 7);
  close(Number(f.persisted().rings), plain(game.wallet.rings));
  game.destroy();
});

test('each flung walker rounds its tip before the boost and batch size apply', () => {
  const { game } = analyticsFixture({ levelIndex: 1, incomeBoostUntil: Date.now() + 60_000,
    run: { stations: [25, 0], upgrades: ['tip-1'], door: closedDoor } }, false);
  const expected = new BigNumber().set(game.run.stationValue(0)).mul(1.5).round().mul(6);
  // Round the fling tip for one walker before multiplying by the boost and three walkers.
  const popup = new BigNumber();
  game.onReward = (_x, _z, amount) => popup.set(amount);
  admit(game, 0, 0, true, walker(0, 3));
  assert.equal(popup.compareTo(expected), 0);
  assert.equal(game.wallet.rings.compareTo(popup), 0);
  game.destroy();
});

test('every passenger in an opening burst receives its station fare and per-person fling tip', () => {
  const { game } = analyticsFixture({ levelIndex: 4,
    run: { stations: [1, 0, 0, 0, 0], upgrades: ['tip-1'], door: closedDoor } }, false);
  const count = Math.max(1, Math.floor(game.run.outingCount(0)));
  const unit = game.run.stationValue(0);
  for (let i = 0; i < count; i++) admit(game, 0, 0, false, walker(0));
  const burst = new BigNumber().set(unit).mul(count);
  assert.equal(game.wallet.rings.compareTo(burst), 0);
  for (let i = 0; i < count; i++) admit(game, 0, 0, true, walker(0));
  const tipped = new BigNumber().set(unit).mul(game.run.flingPay);
  if (unit.compareToNumber(1) >= 0 && game.run.flingPay !== 1) tipped.round();
  assert.equal(game.wallet.rings.compareTo(burst.add(tipped.mul(count))), 0);
  game.destroy();
});

test('the income boost doubles what every walker pays while it runs', t => {
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ incomeBoostUntil: now + 1000 }, false);
  const { game } = f, value = plain(game.run.stationValue(0));
  admit(game, 0, 0, false, walker(0, 3));
  close(plain(game.wallet.rings), 6 * value);
  now += 1000;
  admit(game, 0, 0, false, walker(0, 3));
  close(plain(game.wallet.rings), 9 * value);
  assert.equal(game.incomeBoostSecondsLeft, 0);
  game.destroy();
});

test('a walker from a station the level has not opened is a bug, and pays nothing', () => {
  const f = analyticsFixture({ levelIndex: 1 }, false);
  const { game } = f;
  for (const station of [1, -1, levels[1].stations.length]) {
    assert.throws(() => admit(game, 0, 0, false, walker(station)), /has no open station there/);
  }
  assert.equal(plain(game.wallet.rings), 0);
  assert.deepEqual([game.data.admitted, game.data.levelAdmitted], [0, 0]);
  game.destroy();
});

test('admitting walkers neither grows the BigNumber pool nor leaves anything borrowed from it', () => {
  const f = analyticsFixture({ incomeBoostUntil: Date.now() + 600_000 }, false);
  const { game } = f, person = walker(0, 2);
  for (let warm = 0; warm < 10; warm++) admit(game, 0, 0, false, person);
  const before = BigNumber.poolStats();
  for (let admitted = 0; admitted < 2000; admitted++) admit(game, 0, 0, false, person);
  assert.deepEqual(BigNumber.poolStats(), before);
  game.destroy();
});

/** What the session should find: the cheapest thing `rings` cannot pay for, in seconds of production. */
function expectedWait(game: GameSession, rings: number) {
  const { run, level } = game;
  const prices = [
    ...level.stations.map((_, i) => run.stationCost(i)),
    ...level.upgrades.filter(upgrade => !run.has(upgrade.id)).map(upgrade => run.upgradePrice(upgrade.id)),
    ...doorUpgradeIds.filter(id => run.doorOffered(id)).map(id => run.doorPrice(id)),
  ].filter(price => price !== undefined).map(plain).filter(price => price > rings);
  return (Math.min(...prices) - rings) / plain(run.productionPerSecond(new BigNumber()));
}

test('the wait for the next purchase is the cheapest price the wallet cannot pay, in seconds of production', t => {
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const empty = analyticsFixture({ levelIndex: 1 }, false);
  close(empty.game.secondsToNextPurchase(), expectedWait(empty.game, 0));
  // What the wallet already holds shortens the wait.
  const half = plain(empty.game.run.stationCost(0)!) / 2;
  empty.game.wallet.earn(new BigNumber().set(half));
  close(empty.game.secondsToNextPurchase(), expectedWait(empty.game, half));
  close(empty.game.secondsToNextPurchase(), expectedWait(empty.game, 0) / 2);
  // The boost doubles production, so it halves the wait.
  empty.game.data.incomeBoostUntil = now + 1000;
  close(empty.game.secondsToNextPurchase(), expectedWait(empty.game, half) / 2);
  now += 1000;
  close(empty.game.secondsToNextPurchase(), expectedWait(empty.game, half));
  empty.game.destroy();

  // Once the cheap things are affordable, the wait is for the first one that is not.
  const some = analyticsFixture({ levelIndex: 1, rings: ringsText(100) }, false);
  assert.ok(some.game.wallet.canAfford(some.game.run.stationCost(0)));
  close(some.game.secondsToNextPurchase(), expectedWait(some.game, 100));
  some.game.destroy();

  // A door upgrade that is not offered yet is not waited for, and with nothing out of reach there is no wait.
  const rich = analyticsFixture({ levelIndex: 1, rings: ringsText(1e15) }, false);
  assert.equal(rich.game.secondsToNextPurchase(), Infinity);
  rich.game.destroy();
});

test('twice a second the session tells the tutorial which station and general upgrades the wallet can pay for', t => {
  const emit = t.mock.method(TutorialEvents.prototype, 'emit');
  const count = (event: string) => emit.mock.calls.filter(call => call.arguments[0] === event).length;
  const second = (game: GameSession) => {
    emit.mock.resetCalls();
    for (let frame = 0; frame < 60; frame++) game.tick(1 / 60);
  };


  // An empty wallet affords nothing.
  const empty = analyticsFixture({ levelIndex: 1 }, false);
  const cheapestEntry = empty.game.run.upgradePrice(empty.game.run.nextUpgrades(1)[0].id);
  second(empty.game);
  assert.deepEqual(['station-affordable', 'upgrade-affordable'].map(count), [0, 0]);
  empty.game.destroy();

  // Give the player exactly the price of the first station upgrade.
  const some = analyticsFixture({ levelIndex: 1 }, false);
  some.game.wallet.earn(some.game.run.stationCost(0)!);
  second(some.game);
  assert.deepEqual(['station-affordable', 'upgrade-affordable'].map(count), [2, 0]);
  some.game.destroy();

  // The cheapest entry of the upgrade list is affordable from exactly its price.
  const short = analyticsFixture({ levelIndex: 1, rings: new BigNumber().set(cheapestEntry).mul(.99).toSaveString() }, false);
  second(short.game);
  assert.equal(count('upgrade-affordable'), 0);
  short.game.destroy();
  const enough = analyticsFixture({ levelIndex: 1, rings: cheapestEntry.toSaveString() }, false);
  second(enough.game);
  assert.equal(count('upgrade-affordable'), 2);
  enough.game.destroy();

  // Both kinds of upgrade are affordable.
  const rich = analyticsFixture({ levelIndex: 1, rings: ringsText(1e15) }, false);
  second(rich.game);
  assert.deepEqual(['station-affordable', 'upgrade-affordable'].map(count), [2, 2]);
  rich.game.destroy();
});
