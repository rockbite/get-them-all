import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import level3 from '../../src/game/data/levels/level-3.json';
import { campaignRankPaths } from '../../src/game/economy/StationCrowd';
import { levelCrowdPeak } from '../../src/game/economy/CrowdProgression';
import { grammar, levels, levelForCity } from '../../src/game/economy/Balance';
import { readLevel } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { doorUpgradeIds, type RunSnapshot } from '../../src/game/economy/types';

const coffeeTruck = readLevel(level3, 'level-3.json');

// With everything maxed and bought, station A sends 12 walkers a second and station B 1.5: 405 held in 30 seconds.
// A target of 1,620 people makes the final group 4.
const file = {
  id: 'test', maxStationLevel: 6, starLevels: [3, 5, 6], crowdSeconds: 30, crowdTarget: 1620,
  stations: [
    { id: 'a', firstCost: 10, value: 1, interval: 2, stars: ['walkers', 'value', 'walkers'] },
    { id: 'b', firstCost: 500, value: 40, interval: 4, stars: ['value', 'walkers', 'value'] },
  ],
  upgrades: [
    { id: 'all-value', price: 900, value: 5 },
    { id: 'a-walkers', price: 50, station: 'a', walkers: 2 },
    { id: 'b-value', price: 700, station: 'b', value: 3 },
    { id: 'all-walkers', price: 300, walkers: 3 },
    { id: 'walk', price: 100, walkSpeed: 1.2 },
    { id: 'walk-more', price: 2000, walkSpeed: 1.5 },
  ],
  door: { gear: [5, 50], flywheel: [30], motor: [10, 20, 30], size: [200], blade: [400] },
  finishPrice: 1000,
  questsShown: 3,
};
const small = readLevel(file, 'test level');

const big = (value: BigNumber | number) => new BigNumber().set(value);
/** An amount times a multiplier. The amount is a BigNumber from the start. */
const times = (amount: number, multiplier: number) => big(amount).mul(multiplier);
const noDoor = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };

/** The amount is within `within` of the expected one, as a share of it. */
function near(actual: BigNumber | undefined, expected: BigNumber | number, within = 1e-9) {
  assert(actual, 'an amount was expected');
  // Two bounds, not a difference: BigNumber.sub leaves a small difference in a form that compares wrongly.
  const least = big(expected).mul(1 - within), most = big(expected).mul(1 + within);
  assert(!actual.lessThen(least) && !most.lessThen(actual), `${actual.toSaveString()} is not within ${within} of ${big(expected).toSaveString()}`);
}

function raise(run: LevelRun, station: number, level: number) {
  for (let from = run.stationLevels[station]; from < level; from++) assert.equal(run.upgradeStation(station), true);
  assert.equal(run.stationLevels[station], level);
}

test('each paid campaign rank delivers its integer quote and improves at least one stat', () => {
  for (const city of Array.from({ length: 61 }, (_, city) => city + 1)) for (const [levelIndex] of levels.entries()) {
    const def = levelForCity(levelIndex, city);
    for (const [i] of def.stations.entries()) {
      const run = new LevelRun(def), previousFare = new BigNumber();
      let previousCount = 0;
      for (let rank = 1; rank <= def.maxStationLevel; rank++) {
        const count = run.outingCountAt(i, rank), fare = run.stationValueAt(i, rank, new BigNumber());
        assert.ok(Number.isSafeInteger(count) && count >= Math.max(1, previousCount));
        assert.match(fare.toIntegerString(), /^[1-9]\d*$/);
        assert.equal(fare.compareTo(new BigNumber().set(fare).round()), 0);
        assert.ok(!fare.lessThen(previousFare) && (count > previousCount || previousFare.lessThen(fare)));
        near(run.emissionRateAt(i, rank, new BigNumber()).mul(run.outingSeconds(i, rank)), count);
        previousCount = count;
        previousFare.set(fare);
      }
      // Exercise a real buy across every global step and after every preceding station opens.
      const state = run.snapshot();
      state.stations = state.stations.map((_, j) => j < i ? def.maxStationLevel : j === 0 ? 1 : 0);
      const buying = new LevelRun(def, state);
      for (const anchor of campaignRankPaths[def.id]) {
        const rank = Math.max(1, Math.min(def.maxStationLevel, anchor.ranks[i]));
        if (rank <= buying.stationLevels[i]) continue;
        const snapshot = buying.snapshot();
        snapshot.stations[i] = rank - 1;
        if (i === 0 && rank === 1) continue;
        const step = new LevelRun(def, snapshot);
        const batch = step.outingCountAt(i, rank), fare = step.stationValueAt(i, rank, new BigNumber());
        assert.ok(step.upgradeStation(i));
        assert.equal(step.outingCount(i), batch);
        assert.equal(step.stationValue(i).toIntegerString(), fare.toIntegerString());
      }
    }
  }
});

test('terminal crowd forecasts count physical seats at the purchased cadence and retain the separate design target', () => {
  for (const city of [1, 60, 61]) for (const [levelIndex] of levels.entries()) {
    const def = levelForCity(levelIndex, city);
    const run = new LevelRun(def, { stations: def.stations.map(() => def.maxStationLevel),
      upgrades: def.upgrades.map(u => u.id), door: noDoor });
    const target = levelCrowdPeak(city, levelIndex + 1), live = new BigNumber();
    const expectedLive = new BigNumber();
    for (const [i] of def.stations.entries()) {
      live.add(run.stationPopulationAt(i, def.maxStationLevel, new BigNumber()));
      expectedLive.add(big(run.outingCapacity(i)).mul(run.walkerLifetime(i)).div(run.outingSeconds(i)));
      assert.equal(run.passengersPerSlot(i), 1);
      assert.equal(run.groupSize(i), 1);
    }
    near(run.crowdTargetAtProgress(new BigNumber()), target);
    near(live, expectedLive);
    if (levelIndex === 2) assert.ok(live.lessThen(target));
  }
});

test("the last station level costs what Eatventure's Coffee Truck charges", () => {
  const run = new LevelRun(coffeeTruck);
  for (let i = 0; i < 3; i++) raise(run, i, 74);
  near(run.stationCost(0), 1.99e6, .005);
  near(run.stationCost(1), 99.5e6, .005);
  near(run.stationCost(2), 4.98e9, .005);
});

test("the legacy Coffee Truck template pays the final item value at its authored trip interval", () => {
  const run = new LevelRun(coffeeTruck);
  for (let i = 0; i < 3; i++) raise(run, i, coffeeTruck.maxStationLevel);
  for (const upgrade of coffeeTruck.upgrades) assert.equal(run.buyUpgrade(upgrade.id), true);
  // These raw templates are used for legacy saves. The live campaign applies its native shop.
  const perSecond = [big(571e3).div(5), big(22.8e6).div(10), big(913e6).div(15)], output = new BigNumber();
  perSecond.forEach((expected, i) => near(output.set(run.stationValue(i)).mul(run.walkersPerSecond(i)), expected, .005));
  near(run.productionPerSecond(output), big(perSecond[0]).add(perSecond[1]).add(perSecond[2]), .005);
});

test('unlocking a station costs five thirds of its first level', () => {
  const run = new LevelRun(coffeeTruck);
  near(run.stationCost(0), coffeeTruck.stations[0].firstCost);
  near(run.stationCost(1), times(coffeeTruck.stations[1].firstCost, 5 / 3));
  near(run.stationCost(2), times(coffeeTruck.stations[2].firstCost, 5 / 3));
  assert.equal(run.upgradeStation(1), true);
  near(run.stationCost(1), coffeeTruck.stations[1].firstCost);
});

test('a level starts with its first station open and the others locked', () => {
  const run = new LevelRun(small);
  assert.deepEqual(run.stationLevels, [1, 0]);
  assert.deepEqual(run.door, { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 });
  near(run.stationValue(0), 1);
  assert.equal(run.walkersPerSecond(0), .5);
  near(run.stationValue(1), 0);
  assert.equal(run.walkersPerSecond(1), 0);
  assert.equal(run.totalWalkersPerSecond, .5);
  near(run.productionPerSecond(new BigNumber()), .5);
  assert.equal(run.walkSpeed, 1);
  assert.equal(run.revision, 0);
  assert.equal(run.stationsMaxed, false);
  near(run.finishPrice, 1000);
});

test('each level grows the item value and every star doubles it before the outing split', () => {
  const run = new LevelRun(small), { costGrowth, valueGrowth } = grammar;
  assert.deepEqual(run.nextStar(0), { level: 3, kind: 'walkers' });
  assert.equal(run.upgradeStation(0), true);
  near(run.stationValue(0), times(1, valueGrowth));
  near(run.stationCost(0), times(10, costGrowth));
  assert.equal(run.walkersPerSecond(0), .5);
  assert.equal(run.starsEarned(0), 0);

  assert.equal(run.upgradeStation(0), true);
  assert.equal(run.starsEarned(0), 1);
  assert.equal(run.walkersPerSecond(0), .5);
  near(run.stationValue(0), times(2, valueGrowth ** 2));
  assert.deepEqual(run.nextStar(0), { level: 5, kind: 'value' });

  raise(run, 0, 5);
  assert.equal(run.walkersPerSecond(0), 1.5);
  near(run.stationValue(0), times(4, valueGrowth ** 4).div(3));
  near(run.stationCost(0), times(10, costGrowth ** 4));

  raise(run, 0, 6);
  assert.equal(run.starsEarned(0), 3);
  assert.equal(run.walkersPerSecond(0), 2);
  near(run.stationValue(0), times(1, 2 * valueGrowth ** 5));
  assert.equal(run.nextStar(0), undefined);

  // Station B's stars are the other way round: value, walkers, value.
  raise(run, 1, 3);
  assert.equal(run.walkersPerSecond(1), .25);
  near(run.stationValue(1), times(40, 2 * valueGrowth ** 2));
  raise(run, 1, 6);
  assert.equal(run.walkersPerSecond(1), .5);
  near(run.stationValue(1), times(40, 4 * valueGrowth ** 5));
});

test('a station can be previewed at another level', () => {
  const run = new LevelRun(small), out = new BigNumber();
  assert.equal(run.stationValueAt(0, 5, out), out);
  near(out, times(4, grammar.valueGrowth ** 4).div(3));
  assert.equal(run.walkersPerSecondAt(0, 6), 2);
  near(run.stationValueAt(1, 0, out), 0);
  assert.equal(run.walkersPerSecondAt(1, 0), 0);
  near(run.stationValueAt(1, 1, out), 40);
  // A preview changes nothing.
  assert.deepEqual(run.stationLevels, [1, 0]);
  near(run.stationValue(0), 1);
});

test('walker and value upgrades reach one station or all of them', () => {
  const run = new LevelRun(small), out = new BigNumber();
  assert.equal(run.upgradeStation(1), true);
  assert.equal(run.buyUpgrade('a-walkers'), true);
  assert.equal(run.walkersPerSecond(0), 1);
  assert.equal(run.walkersPerSecond(1), .25);
  assert.equal(run.buyUpgrade('all-walkers'), true);
  assert.equal(run.walkersPerSecond(0), 3);
  assert.equal(run.walkersPerSecond(1), .75);
  assert.equal(run.totalWalkersPerSecond, 3.75);
  assert.equal(run.buyUpgrade('b-value'), true);
  near(run.stationValue(0), 1);
  near(run.stationValue(1), 120);
  assert.equal(run.buyUpgrade('all-value'), true);
  near(run.stationValue(0), 5);
  near(run.stationValue(1), 600);
  near(run.productionPerSecond(out), times(5, 3).add(times(600, .75)));
  // Previews carry the bought multipliers too.
  near(run.stationValueAt(0, 2, out), times(5, grammar.valueGrowth));
  assert.equal(run.walkersPerSecondAt(1, 5), 1.5);
});

test('station-specific count and duration upgrades affect only their own stat and survive reload', () => {
  const def = readLevel({ ...file, upgrades: [
    { id: 'seats', title: 'Extra seats', station: 'a', price: 5, arrivalParty: 2 },
    { id: 'express', title: 'Express', station: 'b', price: 5, arrivalInterval: .8 },
  ] }, 'station outings');
  const run = new LevelRun(def);
  run.upgradeStation(1);
  const stats = (r: LevelRun, i: number) => [r.stationValue(i).toSaveString(), r.outingCount(i), r.outingSeconds(i)];
  assert.ok(run.buyUpgrade('seats'));
  assert.deepEqual(stats(run, 0), ['1e0', 2, 2]);
  assert.deepEqual(stats(run, 1), ['4e1', 1, 4]);
  assert.ok(run.buyUpgrade('express'));
  const restored = new LevelRun(def, run.snapshot());
  assert.deepEqual(stats(restored, 0), ['1e0', 2, 2]);
  assert.deepEqual(stats(restored, 1), ['4e1', 1, 3.2]);
});

test("a station's group grows from one person at level 1 to the level's final group at max level", () => {
  const run = new LevelRun(small), top = small.maxStationLevel;
  // The first station is open at level 1 and the second is locked: a walker is one person in both.
  assert.equal(run.groupSize(0), 1);
  assert.equal(run.groupSize(1), 1);
  assert.equal(run.groupSizeAt(1, 0), 1);
  assert.equal(run.groupSizeAt(0, 1), 1);
  assert.equal(run.groupSizeAt(0, top), 4);
  // Each level multiplies the group by the same factor, and every station follows the same curve.
  for (let level = 2; level <= top; level++) {
    const size = run.groupSizeAt(0, level);
    assert(size > run.groupSizeAt(0, level - 1), `the group shrank at level ${level}`);
    assert(Math.abs(size / run.groupSizeAt(0, level - 1) - 4 ** (1 / (top - 1))) < 1e-12, `an uneven step at level ${level}`);
    assert.equal(run.groupSizeAt(1, level), size);
  }
  // The run's own figures follow the station's level, and people are walkers times the group.
  raise(run, 0, 4);
  assert.equal(run.groupSize(0), run.groupSizeAt(0, 4));
  assert.equal(run.peoplePerSecond(0), run.walkersPerSecond(0) * run.groupSize(0));
  assert.equal(run.peoplePerSecond(1), 0);
  raise(run, 0, top);
  assert.equal(run.groupSize(0), 4);
  assert.equal(run.peoplePerSecond(0), 2 * 4);
  // An upgrade moves walkers and never the group.
  assert.equal(run.buyUpgrade('all-walkers'), true);
  assert.equal(run.groupSize(0), 4);
  assert.equal(run.peoplePerSecond(0), 6 * 4);

  // A level whose stations stop at level 1 has only its final group.
  const flat = new LevelRun(readLevel({ ...file, maxStationLevel: 1, starLevels: [], stations: file.stations.map(station => ({ ...station, stars: [] })) }, 'flat level'));
  assert.equal(flat.groupSize(0), flat.def.crowdTarget / (30 * (3 + .75)));
  assert.equal(flat.groupSize(1), 1);
});

test('legacy plaza capacity and campaign held inventory equal the configured seconds of station production', () => {
  const same = (actual: number, expected: number, what: string) => assert(Math.abs(actual / expected - 1) < 1e-9, `${what}: ${actual}, not ${expected}`);
  for (const def of [small, ...levels]) {
    const run = new LevelRun(def);
    // At the start the one open station sends walkers of one person each.
    same(run.crowdCapacity, def.crowdSeconds * run.outingCountAt(0, 1) / run.outingSeconds(0), `${def.id} at the start`);
    let before = run.crowdCapacity;
    def.stations.forEach((_, i) => {
      while (run.upgradeStation(i)) {
        if (def.campaign) {
          const rate = def.stations.reduce((sum, _, j) => sum + run.peoplePerSecond(j), 0);
          same(run.crowdCapacity, run.crowdSeconds * rate, def.id);
        } else assert(run.crowdCapacity >= before, `${def.id}: the plaza shrank when station ${i} reached level ${run.stationLevels[i]}`);
        before = run.crowdCapacity;
      }
    });
    if (def.upgrades.some(upgrade => upgrade.motorSpeed)) { run.upgradeDoor('gear'); run.upgradeDoor('motor'); }
    for (const upgrade of def.upgrades) assert.equal(run.buyUpgrade(upgrade.id), true);
    if (!def.campaign) same(run.crowdCapacity, def.crowdTarget, `${def.id} at the end`);
    let people = 0;
    for (let i = 0; i < def.stations.length; i++) people += run.peoplePerSecond(i);
    same(run.crowdSeconds * people, run.crowdCapacity, `${def.id}, crowdSeconds of its people`);
  }
});

test('walking speed is the product of the bought walk upgrades', () => {
  const run = new LevelRun(small);
  assert.equal(run.buyUpgrade('walk'), true);
  assert.equal(run.walkSpeed, 1.2);
  assert.equal(run.buyUpgrade('walk-more'), true);
  assert.equal(run.walkSpeed, 1.2 * 1.5);
  assert.equal(run.walkersPerSecond(0), .5);
});

test('upgrades are offered cheapest first and leave the list once bought', () => {
  const run = new LevelRun(small), ids = (count: number) => run.nextUpgrades(count).map(upgrade => upgrade.id);
  assert.deepEqual(ids(3), ['a-walkers', 'walk', 'all-walkers']);
  near(run.upgradePrice('walk'), 100);
  assert.equal(run.has('walk'), false);
  assert.equal(run.buyUpgrade('walk'), true);
  assert.equal(run.has('walk'), true);
  assert.deepEqual(ids(3), ['a-walkers', 'all-walkers', 'b-value']);
  assert.deepEqual(ids(99), ['a-walkers', 'all-walkers', 'b-value', 'all-value', 'walk-more']);
  assert.deepEqual(ids(0), []);
  assert.equal(run.buyUpgrade('walk'), false);
  assert.equal(run.buyUpgrade('no-such-upgrade'), false);
  assert.throws(() => run.upgradePrice('no-such-upgrade'), /no upgrade/);
  assert.equal(run.revision, 1);

  // Two prices that agree to seven digits are still told apart: they print as 2.22B and 2.21B.
  const close = [{ id: 'dear', price: 2210000500, value: 2 }, { id: 'cheap', price: 2210000000, value: 2 }];
  const sorted = new LevelRun(readLevel({ ...file, upgrades: close }, 'close prices')).nextUpgrades(2);
  assert.deepEqual(sorted.map(upgrade => upgrade.id), ['cheap', 'dear']);
});

test('door upgrades follow the unlock chain', () => {
  const run = new LevelRun(small), offered = () => doorUpgradeIds.filter(id => run.doorOffered(id));
  assert.deepEqual(offered(), ['gear']);
  for (const id of ['flywheel', 'motor', 'size', 'blade'] as const) assert.equal(run.upgradeDoor(id), false);
  assert.equal(run.upgradeDoor('gear'), true);
  assert.deepEqual(offered(), ['gear', 'flywheel', 'motor']);
  assert.equal(run.upgradeDoor('size'), false);
  assert.equal(run.upgradeDoor('flywheel'), true);
  assert.deepEqual(offered(), ['gear', 'flywheel', 'motor', 'size']);
  assert.equal(run.upgradeDoor('blade'), false);
  assert.equal(run.upgradeDoor('size'), true);
  assert.deepEqual(offered(), ['gear', 'flywheel', 'motor', 'size', 'blade']);
  assert.equal(run.upgradeDoor('blade'), true);
  assert.deepEqual(run.door, { gear: 1, flywheel: 1, motor: 0, size: 1, blade: 1 });

  // A motor opens the door size as well as a flywheel does.
  const other = new LevelRun(small);
  assert.equal(other.upgradeDoor('gear'), true);
  assert.equal(other.upgradeDoor('motor'), true);
  assert.equal(other.doorOffered('size'), true);
});

test("door prices walk the level's list and stop at its cap", () => {
  const run = new LevelRun(small);
  // Each upgrade has a list of its own, walked here in the order the unlock chain opens them.
  for (const id of ['gear', 'flywheel', 'motor', 'size', 'blade'] as const) {
    const prices = file.door[id];
    assert.equal(run.doorCap(id), prices.length);
    for (const price of prices) {
      near(run.doorPrice(id), price);
      assert.equal(run.upgradeDoor(id), true);
    }
    assert.equal(run.doorPrice(id), undefined);
    assert.equal(run.upgradeDoor(id), false);
    assert.equal(run.door[id], prices.length);
    assert.equal(run.doorOffered(id), true);
  }

  // An upgrade the level does not have is never offered, whatever the chain says.
  const bladeless = new LevelRun(readLevel({ ...file, door: { ...file.door, blade: [] } }, 'bladeless level'));
  for (const id of ['gear', 'flywheel', 'size'] as const) assert.equal(bladeless.upgradeDoor(id), true);
  assert.equal(bladeless.doorCap('blade'), 0);
  assert.equal(bladeless.doorOffered('blade'), false);
  assert.equal(bladeless.doorPrice('blade'), undefined);
  assert.equal(bladeless.upgradeDoor('blade'), false);
});

test('a mutation at its limit returns false and leaves the revision alone', () => {
  const run = new LevelRun(small);
  for (let level = 2; level <= small.maxStationLevel; level++) {
    assert.equal(run.upgradeStation(0), true);
    assert.equal(run.revision, level - 1);
  }
  const revision = run.revision, before = run.snapshot();
  assert.equal(run.upgradeStation(0), false);
  assert.equal(run.upgradeStation(7), false);
  assert.equal(run.upgradeDoor('blade'), false);
  assert.equal(run.buyUpgrade('no-such-upgrade'), false);
  assert.equal(run.revision, revision);
  assert.deepEqual(run.snapshot(), before);
  assert.equal(run.stationCost(0), undefined);

  assert.equal(run.stationsMaxed, false);
  raise(run, 1, small.maxStationLevel);
  assert.equal(run.stationsMaxed, true);
  assert.equal(run.revision, revision + small.maxStationLevel);
});

test('a level can be finished only with every station at max level', () => {
  const top = small.maxStationLevel;
  const maxed = (stations: number[]) => new LevelRun(small, { stations, upgrades: [], door: noDoor }).stationsMaxed;
  assert.equal(maxed([top, top - 1]), false);
  assert.equal(maxed([top - 1, top]), false);
  assert.equal(maxed([top - 1, top - 1]), false);
  assert.equal(maxed([top, top]), true);
});

test('the amounts a run hands out are its own instances', () => {
  const run = new LevelRun(small), pooled = BigNumber.poolStats().used;
  const cost = run.stationCost(0), value = run.stationValue(0), gear = run.doorPrice('gear'), walk = run.upgradePrice('walk');
  assert(cost && gear, 'a fresh run prices its first station and the gear');
  const read = () => [cost, value, gear, walk, run.finishPrice].map(amount => amount.toSaveString());
  const before = read();

  // Reading, previewing and summing give the same instances and leave them alone.
  const out = new BigNumber();
  run.stationValueAt(0, 4, out);
  run.productionPerSecond(out);
  run.nextUpgrades(3);
  assert.equal(run.stationCost(0), cost);
  assert.equal(run.stationValue(0), value);
  assert.equal(run.doorPrice('gear'), gear);
  assert.equal(run.upgradePrice('walk'), walk);
  assert.deepEqual(read(), before);

  // A mutation rewrites the station's cost and value and the door upgrade's price in place,
  // so an instance a caller kept shows the new amount.
  assert.equal(run.upgradeStation(0), true);
  assert.equal(run.buyUpgrade('all-value'), true);
  assert.equal(run.stationCost(0), cost);
  assert.equal(run.stationValue(0), value);
  near(cost, times(10, grammar.costGrowth));
  near(value, times(5, grammar.valueGrowth));
  assert.equal(run.upgradeDoor('gear'), true);
  assert.equal(run.doorPrice('gear'), gear);
  near(gear, 50);
  // The other door upgrades keep their own instances and prices.
  near(run.doorPrice('motor'), 10);
  assert.notEqual(run.doorPrice('motor'), gear);
  // List prices never change.
  assert.equal(run.upgradePrice('walk'), walk);
  near(walk, 100);
  near(run.finishPrice, 1000);
  // Nothing was taken from the pool and kept.
  assert.equal(BigNumber.poolStats().used, pooled);
});

test('a snapshot restores the same run', () => {
  const run = new LevelRun(small);
  raise(run, 0, 4);
  assert.equal(run.upgradeStation(1), true);
  for (const id of ['walk', 'a-walkers', 'all-value']) assert.equal(run.buyUpgrade(id), true);
  for (const id of ['gear', 'motor', 'motor', 'size'] as const) assert.equal(run.upgradeDoor(id), true);

  const saved = run.snapshot();
  assert.deepEqual(saved, { stations: [4, 1], upgrades: ['walk', 'a-walkers', 'all-value'], door: { gear: 1, flywheel: 0, motor: 2, size: 1, blade: 0 } });
  const restored = new LevelRun(small, JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(restored.snapshot(), saved);
  assert.equal(restored.revision, 0);
  for (let i = 0; i < 2; i++) {
    assert.equal(restored.stationCost(i)?.toSaveString(), run.stationCost(i)?.toSaveString());
    assert.equal(restored.stationValue(i).toSaveString(), run.stationValue(i).toSaveString());
    assert.equal(restored.walkersPerSecond(i), run.walkersPerSecond(i));
  }
  for (const id of doorUpgradeIds) assert.equal(restored.doorPrice(id)?.toSaveString(), run.doorPrice(id)?.toSaveString());
  assert.equal(restored.walkSpeed, run.walkSpeed);
  assert.deepEqual(restored.nextUpgrades(9), run.nextUpgrades(9));

  // The snapshot is a copy: changing it does not reach the run.
  saved.stations[0] = 6;
  saved.upgrades.push('walk-more');
  saved.door.gear = 2;
  assert.deepEqual(run.snapshot(), restored.snapshot());
});

test('a snapshot that does not fit the level is rejected', () => {
  const good = (): RunSnapshot => ({ stations: [3, 2], upgrades: ['walk'], door: { gear: 1, flywheel: 0, motor: 1, size: 0, blade: 0 } });
  assert.doesNotThrow(() => new LevelRun(small, good()));
  const broken: ((saved: any) => void)[] = [
    saved => saved.stations.push(1),
    saved => saved.stations.pop(),
    saved => saved.stations[1] = small.maxStationLevel + 1,
    saved => saved.stations[1] = -1,
    saved => saved.stations[1] = 2.5,
    saved => saved.stations[0] = 0,
    saved => delete saved.stations,
    saved => saved.upgrades.push('no-such-upgrade'),
    saved => saved.upgrades.push('walk'),
    saved => saved.upgrades = 'walk',
    saved => saved.door.gear = small.door.gear.length + 1,
    saved => saved.door.motor = '1',
    saved => delete saved.door.blade,
    saved => delete saved.door,
  ];
  for (const change of broken) {
    const saved = good();
    change(saved);
    assert.throws(() => new LevelRun(small, saved), /does not fit test/, `accepted ${JSON.stringify(saved)}`);
  }
});

test('prices and values stay exact far beyond level 250', () => {
  const tall = readLevel({ ...file, maxStationLevel: 5000 }, 'tall level');
  const at = (level: number) => new LevelRun(tall, { stations: [level, level], upgrades: [], door: noDoor });
  /** growth^steps, worked out through logarithms and not through the multiplication under test. */
  const grown = (growth: number, steps: number) => new BigNumber().setLog10(steps * Math.log10(growth));
  const { costGrowth, valueGrowth } = grammar, [a, b] = tall.stations;

  const run = at(250);
  near(run.stationCost(0), grown(costGrowth, 249).mul(big(a.firstCost)));
  near(run.stationCost(1), grown(costGrowth, 249).mul(big(b.firstCost)));
  near(run.stationValue(1), grown(valueGrowth, 249).mul(times(b.value, 8)));

  // A step at level 4,999 costs about 1e396 rings, more than a JS number can hold.
  const far = at(4999);
  assert.equal(far.stationCost(0)?.lessThen(big(Number.MAX_VALUE)), false);
  near(far.stationCost(0), grown(costGrowth, 4998).mul(big(a.firstCost)), 1e-7);
  near(far.stationCost(1), grown(costGrowth, 4998).mul(big(b.firstCost)), 1e-7);
  near(far.stationValue(0), grown(valueGrowth, 4998).mul(times(a.value, 2)), 1e-7);
  // Station A sends 2 a second worth twice its base value, station B half a walker a second worth four times its own.
  const perSecond = times(a.value, 2 * 2).add(times(b.value, .5 * 4));
  near(far.productionPerSecond(new BigNumber()), grown(valueGrowth, 4998).mul(perSecond), 1e-7);
});
