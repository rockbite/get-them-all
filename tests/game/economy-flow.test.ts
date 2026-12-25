import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { steadyFlow, type Flow } from '../../src/game/economy/Flow';
import { readLevel } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';

// The example in docs/eatventure-plan/pacing.md, "A problem: cheap walkers crowd out valuable ones":
// station A sends 10 per second worth 1, station B sends 1 per second worth 40.
const level = readLevel({
  id: 'crowding', maxStationLevel: 5, starLevels: [], crowdSeconds: 30, crowdTarget: 630,
  stations: [
    { id: 'a', firstCost: 10, value: 1, interval: .1, stars: [] },
    { id: 'b', firstCost: 500, value: 40, interval: 1, stars: [] },
  ],
  upgrades: [{ id: 'a-walkers', price: 100, station: 'a', walkers: 2 }],
  door: { gear: [], flywheel: [], motor: [], size: [], blade: [] },
  finishPrice: 1000,
  questsShown: 3,
}, 'crowding level');

const big = (value: BigNumber | number) => new BigNumber().set(value);

/** Checks the settled flow through a door of this capacity. `rings` is rings per second. */
function settles(run: LevelRun, doorCapacity: number, expected: Flow & { rings: BigNumber }, out: Flow = { admitted: [], walkers: 0, doorLimited: false }) {
  // `rings` starts with what a caller's reused scratch would still hold from its last call.
  const rings = big(123456), { rings: expectedRings, ...flow } = expected, pooled = BigNumber.poolStats().used;
  steadyFlow(run, doorCapacity, out, rings);
  assert.equal(BigNumber.poolStats().used, pooled, 'steadyFlow kept a pooled amount');
  assert.equal(out.doorLimited, flow.doorLimited);
  assert.ok(Math.abs(out.walkers - flow.walkers) < 1e-9);
  assert.equal(out.admitted.length, flow.admitted.length);
  out.admitted.forEach((n, i) => assert.ok(Math.abs(n - flow.admitted[i]) < 1e-9));
  // Compared as amounts, to one part in a billion.
  const least = big(expectedRings).mul(1 - 1e-9), most = big(expectedRings).mul(1 + 1e-9);
  assert(!rings.lessThen(least) && !most.lessThen(rings), `${rings.toSaveString()} rings per second, not ${expectedRings.toSaveString()}`);
  return rings;
}

function bothOpen() {
  const run = new LevelRun(level);
  assert.equal(run.upgradeStation(1), true);
  return run;
}

test('a crowded shared door serves stations in proportion to arrivals', () => {
  const run = bothOpen();
  settles(run, 10, { admitted: [100/11, 10/11], walkers: 10, doorLimited: true, rings: big(500).div(11) });
  assert.equal(run.buyUpgrade('a-walkers'), true);
  assert.equal(run.walkersPerSecond(0), 20);
  settles(run, 10, { admitted: [200/21, 10/21], walkers: 10, doorLimited: true, rings: big(600).div(21) });
});

test('a door with room admits everyone', () => {
  const run = bothOpen();
  settles(run, 11, { admitted: [10, 1], walkers: 11, doorLimited: false, rings: big(50) });
  assert.equal(run.buyUpgrade('a-walkers'), true);
  const rings = settles(run, 100, { admitted: [20, 1], walkers: 21, doorLimited: false, rings: big(60) });
  // With room for everyone the door earns all that the stations produce.
  assert.equal(rings.compareTo(run.productionPerSecond(new BigNumber())), 0);
});

test('a door too small for the best station still fills', () => {
  settles(bothOpen(), .5, { admitted: [5/11, .5/11], walkers: .5, doorLimited: true, rings: big(25).div(11) });
  settles(bothOpen(), 0, { admitted: [0, 0], walkers: 0, doorLimited: true, rings: big(0) });
});

test('a locked station sends nobody, and the result overwrites what the caller passed in', () => {
  const stale: Flow = { admitted: [7, 7, 7], walkers: 99, doorLimited: true };
  settles(new LevelRun(level), 4, { admitted: [4, 0], walkers: 4, doorLimited: true, rings: big(4) }, stale);
});

test('group size changes the crowd and nothing the door or the wallet sees', () => {
  // The same level with a hundred times the crowd target: a final group of 100 people where it was 1.
  const crowded = readLevel({ ...level, id: 'crowded', crowdTarget: 100 * level.crowdTarget }, 'crowded level');
  const few = new LevelRun(level), many = new LevelRun(crowded);
  const flow = (run: LevelRun, doorCapacity: number) => {
    const out: Flow = { admitted: [], walkers: 0, doorLimited: false }, rings = big(0);
    steadyFlow(run, doorCapacity, out, rings);
    return { ...out, rings: rings.toSaveString() };
  };
  /** Door load, income and prices, as exact text. */
  const economy = (run: LevelRun) => ({
    flows: [0, .5, 4, 10, 100].map(doorCapacity => flow(run, doorCapacity)),
    walkers: [run.walkersPerSecond(0), run.walkersPerSecond(1), run.totalWalkersPerSecond],
    values: [run.stationValue(0).toSaveString(), run.stationValue(1).toSaveString()],
    costs: [run.stationCost(0)?.toSaveString(), run.stationCost(1)?.toSaveString()],
    production: run.productionPerSecond(new BigNumber()).toSaveString(),
  });
  const steps: ((run: LevelRun) => boolean)[] = [
    run => run.upgradeStation(1),
    run => run.upgradeStation(0),
    run => run.buyUpgrade('a-walkers'),
    run => {
      for (let station = 0; station < 2; station++) while (run.upgradeStation(station));
      return run.stationsMaxed;
    },
  ];
  assert.deepEqual(economy(many), economy(few));
  for (const step of steps) {
    assert.equal(step(few), true);
    assert.equal(step(many), true);
    assert.deepEqual(economy(many), economy(few));
  }
  // Only the crowd differs. Each run ends holding its own target.
  assert.deepEqual([few.groupSize(0), few.peoplePerSecond(0), few.crowdCapacity], [1, 20, 630]);
  assert.deepEqual([many.groupSize(0), many.peoplePerSecond(0), many.crowdCapacity], [100, 2000, 63000]);
});

test('airport passengers share wheel capacity across station fares', () => {
  const def = levels[6];
  const snapshot = new LevelRun(def).snapshot();
  snapshot.stations[0] = 32;
  snapshot.stations[1] = 12;
  const run = new LevelRun(def, snapshot);
  // Each physical passenger consumes one slot, at the fare computed for its outlet.
  assert.ok(run.stationValue(0).lessThen(run.stationValue(1)));
  const admitted = def.stations.map((_, i) => run.walkersPerSecond(i) / run.totalSlotsPerSecond);
  const total = admitted.reduce((sum, n) => sum + n, 0);
  const earnings = run.productionPerSecond(new BigNumber()).div(run.totalSlotsPerSecond);
  settles(run, 1, { admitted, walkers: total, doorLimited: true, rings: earnings });

  // Native preparation improvements raise reference sales at the same visible plateau.
  snapshot.stations[0] = 1;
  snapshot.stations[1] = 0;
  snapshot.upgrades = ['a-walkers-2-0', 'a-walkers-2-2'];
  const heavy = new LevelRun(def, snapshot);
  admitted.fill(0);
  const capacity = heavy.walkersPerSecond(0) / 2;
  admitted[0] = capacity;
  settles(heavy, capacity, { admitted, walkers: capacity, doorLimited: true, rings: big(heavy.stationValue(0)).mul(capacity) });
});
