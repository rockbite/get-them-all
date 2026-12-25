import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { formatRings } from '../../src/game-data/formatAmount';
import { levelForCity } from '../../src/game/economy/Balance';
import { readLevel } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { Wallet } from '../../src/game/economy/Wallet';
import { cheapestAffordableStation } from '../../src/ui/StationHint';
import { outingDuration, ringsPerWalker, starProgress } from '../../src/ui/StationUpgradeCard';

// Station a starts open and its next level costs 10. Station b starts locked and costs 5 to open.
// At max level they send 1.5 walkers a second between them, 45 held in 30 seconds: a target of 90 people makes the final group 2.
const level = readLevel({
  id: 'test', maxStationLevel: 25, starLevels: [10, 25], crowdSeconds: 30, crowdTarget: 90,
  stations: [
    { id: 'a', firstCost: 10, value: 1, interval: 2, stars: ['walkers', 'value'] },
    { id: 'b', firstCost: 3, value: 40, interval: 4, stars: ['value', 'walkers'] },
  ],
  upgrades: [],
  door: { gear: [5], flywheel: [], motor: [10], size: [], blade: [] },
  finishPrice: 1000,
  questsShown: 3,
}, 'station card test level');

const walletWith = (rings: number) => new Wallet(new BigNumber().set(rings).toSaveString());

function raise(run: LevelRun, station: number, to: number) {
  while (run.stationLevels[station] < to) assert.equal(run.upgradeStation(station), true);
}

test('the meter runs from level 1 to the first star, then from each star to the next', () => {
  const run = new LevelRun(level);
  assert.equal(starProgress(run, 0), 0);
  raise(run, 0, 4);
  assert.equal(starProgress(run, 0), 3 / 9);
  raise(run, 0, 9);
  assert.equal(starProgress(run, 0), 8 / 9);
  raise(run, 0, 10);
  assert.equal(run.starsEarned(0), 1);
  assert.equal(starProgress(run, 0), 0);
  raise(run, 0, 16);
  assert.equal(starProgress(run, 0), 6 / 15);
});

test('the meter is empty for a locked station and full once every star is earned', () => {
  const run = new LevelRun(level);
  assert.equal(run.stationLevels[1], 0);
  assert.equal(starProgress(run, 1), 0);
  raise(run, 0, 25);
  assert.equal(run.nextStar(0), undefined);
  assert.equal(starProgress(run, 0), 1);
});

test('the meter is full in a level with no stars', () => {
  const plain = readLevel({
    id: 'plain', maxStationLevel: 5, starLevels: [], crowdSeconds: 30, crowdTarget: 15,
    stations: [{ id: 'a', firstCost: 10, value: 1, interval: 2, stars: [] }],
    upgrades: [], door: { gear: [], flywheel: [], motor: [], size: [], blade: [] }, finishPrice: 10, questsShown: 3,
  }, 'plain test level');
  assert.equal(starProgress(new LevelRun(plain), 0), 1);
});

test('the clock shows short outings in seconds and longer outings in minutes', () => {
  assert.equal(outingDuration(1.67), '1.67s');
  assert.equal(outingDuration(1.336), '1.34s');
  assert.equal(outingDuration(60), '1m');
  assert.equal(outingDuration(75), '1m 15s');
});

test('the card previews the per-walker share, including for locked stations', () => {
  const run = new LevelRun(level), pooled = BigNumber.poolStats().used;
  assert.equal(ringsPerWalker(run, 0, 1), '1');
  assert.equal(ringsPerWalker(run, 1, 1), '40');
  assert.equal(ringsPerWalker(run, 0, 2), '1.08');
  raise(run, 0, 25);
  assert.equal(run.outingCount(0), 2);
  assert.equal(ringsPerWalker(run, 0, 25), '12.6');
  assert.equal(BigNumber.poolStats().used, pooled);
});

test('the Zeppelin Dock card formats a large per-walker fare like the wallet', () => {
  const run = new LevelRun(levelForCity(6, 1));
  const fare = run.stationQuoteAt(9, 42).ringsPerWalker;
  const label = ringsPerWalker(run, 9, 42);
  assert.equal(label, formatRings(fare));
  assert.match(label, /[a-zA-Z]+$/);
});

test('the hint picks the cheapest station step the wallet can pay for', () => {
  const run = new LevelRun(level);
  assert.equal(cheapestAffordableStation(run, walletWith(0)), -1);
  // Opening b costs 5, the next level of a costs 10.
  assert.equal(cheapestAffordableStation(run, walletWith(4)), -1);
  assert.equal(cheapestAffordableStation(run, walletWith(7)), 1);
  assert.equal(cheapestAffordableStation(run, walletWith(100)), 1);
  // Level 8 of b costs 3 x 1.2^7, about 10.7: a is now the cheaper step.
  raise(run, 1, 8);
  assert.equal(cheapestAffordableStation(run, walletWith(100)), 0);
  assert.equal(cheapestAffordableStation(run, walletWith(9)), -1);
});

test('the hint passes over a station at max level', () => {
  const run = new LevelRun(level);
  raise(run, 0, 25);
  assert.equal(run.stationCost(0), undefined);
  assert.equal(cheapestAffordableStation(run, walletWith(1e9)), 1);
  raise(run, 1, 25);
  assert.equal(cheapestAffordableStation(run, walletWith(1e9)), -1);
});
