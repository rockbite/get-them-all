import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import test from 'node:test';
import { levelForCity, levelForLegacyRun, levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { campaignWheelRanksAt } from '../../src/game/economy/WheelSteps';
import { doorUpgradeIds } from '../../src/game/economy/types';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import { ratedAngularSpeed } from '../../src/game/gate/BladeProfile';
import { replay, stationReceipts, wheelReceipts } from '../../tools/sim/crowd-pacing-wheel';
import { motorSpeed, preview, radiusAt } from '../../src/game/UpgradeCatalog';
import { Gate } from '../../src/game/Gate';
import preferred from '../../src/game/preferred.json';
import busProbe from '../../tools/sim/compact-wheel-probes.json';
import { analyticsFixture } from './analyticsFixture';

test('all city shops have nondecreasing rank caps within a city and matching hardware has the same physical motor speed', () => {
  const measured = new Map<string, number>();
  let sharedHardware = 0;
  for (let city = 1; city <= 60; city++) for (const i of levels.keys()) {
    const def = levelForCity(i,city);
    const state = new LevelRun(def).snapshot();
    state.stations.fill(def.maxStationLevel);
    state.upgrades = def.upgrades.map(u => u.id);
    for (const key of doorUpgradeIds) {
      state.door[key] = def.door[key].length;
      if (i) assert.ok(state.door[key] >= levelForCity(i-1,city).door[key].length);
      for (let j = 1; j < state.door[key]; j++) assert.ok(def.door[key][j-1].lessThen(def.door[key][j]));
    }
    for (const quest of def.quests ?? []) if (quest.type === 'door') assert.ok(state.door[quest.upgrade] >= quest.level);
    const run = new LevelRun(def,state);
    const motor = doorSpeed(state.door, 0, run.motorMultiplier);
    assert.ok(motor > 0 && Number.isFinite(motor));
    const hardware = JSON.stringify([state.door, run.motorMultiplier, run.walkSpeed]);
    const previous = measured.get(hardware);
    if (previous === undefined) measured.set(hardware, motor);
    else {
      assert.ok(Math.abs(previous - motor) < 1e-6, `Identical hardware changed speed at city ${city} venue ${i+1}`);
      sharedHardware++;
    }
    const { generated, outletIncome, outlets } = stationReceipts(run);
    assert.ok(outlets > 0 && outlets <= run.totalWalkersPerSecond + 1e-6);
    assert.ok(outletIncome.compareTo(generated) <= 0);
  }
  assert.ok(sharedHardware > 0);
});

test('the opening Bus Stop sells one native size step and a faster Scoop for its new passenger load', () => {
  const rows = replay(1, 'motor', false, 2)[1];
  const purchases = rows.filter(row => row.action.startsWith('wheel/'));
  const sizes = purchases.filter(row => row.action === 'wheel/size');
  assert.deepEqual(sizes.map(row => row.door.size), [1]);
  assert.equal(sizes[0].door.size, 1);
  assert.ok(Math.abs(radiusAt(sizes[0].door.size, preferred.radius) - 4.392) < 1e-5);
  for (const key of doorUpgradeIds) {
    const start = key === 'gear' ? 3 : 0;
    assert.equal(rows[0].door[key], start);
    const ranks = purchases.filter(row => row.action === 'wheel/' + key).map(row => row.door[key]);
    assert.deepEqual(ranks, levelForCity(1, 1).door[key].map((_, i) => i + 1).slice(start));
  }
  const last = purchases.at(-1)!;
  const prior = rows[rows.indexOf(last) - 1];
  assert.equal(last.action, 'wheel/motor');
  assert.equal(last.door.motor, 7);
  assert.deepEqual(prior.door, {...last.door, motor:6});
  assert.equal(last.door.size, 1);
  assert.equal(last.door.blade, 1);
  const traffic = stationReceipts(new LevelRun(levelForCity(1,1),
    {stations:prior.ranks, upgrades:prior.shop, door:prior.door})).outlets;
  const before = busProbe.samples.find(row => row.motor === 6 && row.size === 1 && row.blade === 1)!;
  const after = busProbe.samples.find(row => row.motor === 7 && row.size === 1 && row.blade === 1)!;
  assert.ok(after.paid > before.paid && traffic > 0);
  const full = new LevelRun(levelForCity(1, 1), {
    stations: rows.at(-1)!.ranks, upgrades: rows.at(-1)!.shop, door: last.door,
  });
  assert.ok(traffic >= Math.min(before.paid / busProbe.seconds, stationReceipts(full).outlets));
  assert.ok(last.bought < rows.at(-1)!.bought);
});

test('a measured undersized airport motor limits the fares that can fund purchases', () => {
  const def = levelForCity(6, 60), saved = new LevelRun(def).snapshot();
  saved.stations.fill(def.maxStationLevel);
  saved.upgrades = def.upgrades.map(upgrade => upgrade.id);
  for (const key of doorUpgradeIds) saved.door[key] = def.door[key].length;
  Object.assign(saved.door, {size:10, blade:4, motor:7});
  saved.retainedDoor = {...saved.door};
  const run = new LevelRun(def, saved);
  // Independent off-grid sample, with all station traffic removed:
  // measure-packed-wheel.ts 10 4 0.25464791906583134 1.75
  const measured = 394.05;
  assert.equal(run.door.size, 10);
  assert.equal(run.door.blade, 4);
  const rated = ratedAngularSpeed(run.door.blade,radiusAt(run.door.size,preferred.radius));
  assert.ok(Math.abs(doorSpeed(run.door,0,run.motorMultiplier) / rated - .25464791906583134) < 1e-6);
  assert.ok(Math.abs(run.walkSpeed - 1.75) < 1e-6);
  const { outlets, outletIncome, paid } = wheelReceipts(run, measured);
  assert.ok(outlets > measured && paid.lessThen(outletIncome), 'This wheel cannot pay the full airport timetable');
});

test('finishing level one carries the earned gear up to three and prices the next rank', () => {
  const def = levelForCity(0, 1);
  for (const [earned, carried] of [[0, 0], [1, 1], [2, 2], [3, 3], [4, 3]]) {
    const state = new LevelRun(def).snapshot();
    state.stations.fill(def.maxStationLevel);
    state.door.gear = earned;
    state.door.motor = 1;
    const fixture = analyticsFixture({ run: state, rings: new BigNumber().set(def.finishPrice).toSaveString() });
    try {
      assert.ok(fixture.game.finishLevel());
      const expected = { gear: carried, flywheel: 0, motor: 0, size: 0, blade: 0 };
      assert.deepEqual(fixture.persisted().run.door, expected);
      fixture.game.continueToNextLevel();
      assert.deepEqual(fixture.game.run.door, expected);
      assert.equal(fixture.game.run.doorPrice('gear')!.compareTo(new BigNumber().set(def.door.gear[carried])), 0);
      fixture.game.wallet.earn(new BigNumber().set(def.door.gear[carried]));
      assert.ok(fixture.game.buyDoor('gear'));
      assert.equal(fixture.game.wallet.rings.compareTo(BigNumber.ZERO), 0);
      fixture.game.destroy();
      assert.deepEqual(fixture.reload().run.door, { ...expected, gear: carried + 1 });
    } finally {
      fixture.game.destroy();
    }
  }
});

test('maxed level-three flywheel builds extra speed with sustained effort and carries it through slowdown and release', () => {
  const def = levelForCity(2, 1);
  const saved = new LevelRun(def).snapshot();
  for (const key of doorUpgradeIds) saved.door[key] = def.door[key].length;
  saved.upgrades = def.upgrades.map(upgrade => upgrade.id);
  const run = new LevelRun(def, saved);
  assert.equal(run.door.gear, 4); // Two finger turns add one rotor turn.
  const gate = new Gate();
  const tick = 1 / 60;
  gate.apply(preferred);
  try {
    for (const samplesPerSecond of [30, 60, 120]) {
      gate.setUpgrades(run.door, preferred, true, run.motorMultiplier);
      gate.update(tick, 0);
      const motor = gate.angularSpeed;
      function turn(turnsPerSecond: number, ticks: number) {
        const sampleArc = turnsPerSecond * 2 * Math.PI / samplesPerSecond;
        for (let i = 0; i < ticks; i++) {
          const samples = Math.ceil((i + 1) * samplesPerSecond / 60) - Math.ceil(i * samplesPerSecond / 60);
          for (let j = 0; j < samples; j++) gate.crank(sampleArc, 1 / samplesPerSecond);
          gate.update(tick, 0);
        }
        return gate.angularSpeed;
      }
      const rating = gate.normalCrankRating;
      const first = turn(2, 1);
      assert.ok(first > motor && first < motor + .1 * (rating - motor));
      const afterOneSecond = turn(2, 59);
      const afterThreeSeconds = turn(2, 120);
      assert.ok(afterThreeSeconds > afterOneSecond && afterThreeSeconds > rating);
      const faster = turn(4, 300);
      assert.ok(faster > afterThreeSeconds);
      const slowerHand = turn(.125, 1);
      assert.ok(slowerHand < faster && slowerHand > faster * .99);
      const released = turn(0, 1);
      assert.ok(released < slowerHand && released > slowerHand * .99);
      const coasting = turn(0, 240);
      assert.ok(coasting > motor && coasting < released);
      assert.ok(Math.abs(turn(0, 120 * 60) - motor) < 1e-8);

      // Even implausibly fast input cannot bank unlimited speed for release.
      const peak = turn(50, 900);
      assert.ok(peak > faster && peak <= rating * 1.4);
      assert.ok(Math.abs(peak - doorSpeed(run.door, 50, run.motorMultiplier)) < .01);
    }
  } finally {
    gate.dispose();
  }
});

test('the next venue starts at its own motor speed even while the old flywheel is spinning up', () => {
  const gate = new Gate();
  const dt = 1 / 60;
  const door = { gear: 1, flywheel: 1, motor: 0, size: 0, blade: 0 };
  gate.apply(preferred);
  for (const nextMotor of [0, 1]) {
    gate.setUpgrades(door, preferred, true);
    gate.setUpgrades({ ...door, motor: 1 }, preferred, false);
    gate.crank(1, dt);
    gate.update(dt, 0);
    assert.ok(gate.spin > 0);
    gate.setUpgrades({ ...door, motor: nextMotor }, preferred, true);
    const expected = motorSpeed(nextMotor, door.blade, gate.radius);
    for (let frame = 0; frame < 60; frame++) {
      gate.update(dt, 0);
      assert.equal(gate.spin, 0);
      assert.ok(Math.abs((gate.angle - gate.previousAngle) / dt - expected) < 1e-9);
    }
  }
  gate.dispose();
});

test('a maxed Bus Stop save keeps its installed hardware and station progress after the price rebake', () => {
  const def = levelForCity(1,1);
  const saved = new LevelRun(def).snapshot();
  saved.stations = [50,50];
  saved.door = {gear:4,flywheel:2,motor:4,size:6,blade:2};
  const fixture = analyticsFixture({location:0,levelIndex:1,run:saved});
  try {
    assert.deepEqual(fixture.game.run.stationLevels,[50,50]);
    assert.deepEqual(fixture.game.run.door,saved.door);
    assert.equal(fixture.game.run.doorPrice('size'),undefined);
    assert.deepEqual(fixture.reload().run.door,saved.door);
  } finally { fixture.game.destroy(); }
});

test('previously sold ranks survive changes to the campaign shop', () => {
  for (const [city, venue, door] of [
    [1, 2, {gear:4, flywheel:4, motor:7, size:1, blade:1}],
    [8, 7, {gear:2, flywheel:1, motor:8, size:7, blade:2}],
    [11, 6, {gear:2, flywheel:1, motor:8, size:7, blade:2}],
    [15, 7, {gear:2, flywheel:1, motor:8, size:7, blade:5}],
    [10, 7, {gear:2, flywheel:1, motor:9, size:11, blade:5}],
  ] as const) {
    const def = levelForLegacyRun(venue - 1, city);
    const saved = new LevelRun(def).snapshot();
    saved.stations.fill(def.maxStationLevel);
    saved.door = {...door};
    const fixture = analyticsFixture({location:city-1, levelIndex:venue-1, run:saved});
    try {
      assert.deepEqual(fixture.game.run.stationLevels, saved.stations);
      assert.deepEqual(fixture.game.run.door, door);
      assert.deepEqual(fixture.reload().run.door, door);
    } finally { fixture.game.destroy(); }
  }
});

test('legacy split purchases keep their hardware until the current venue is finished', () => {
  const state = new LevelRun(levelForLegacyRun(4, 60)).snapshot();
  state.stations.fill(levelForLegacyRun(4, 60).maxStationLevel);
  state.wheelRankUnit = 'purchase';
  state.door = {gear:7, flywheel:5, motor:9, size:3, blade:2};
  const f = analyticsFixture({wheelCatalog:undefined, location:59, levelIndex:4, run:state, rings:'1e100'});
  assert.deepEqual(f.game.run.door, {gear:7,flywheel:5,motor:9,size:6,blade:2});
  const converted = {...f.game.run.door};
  const reloaded = f.reload();
  assert.deepEqual(reloaded.run.door, converted);
  assert.equal(reloaded.finishLevel(), true);
  reloaded.continueToNextLevel();
  assert.deepEqual(reloaded.run.door, {gear:3, flywheel:0, motor:0, size:0, blade:0});
  assert.deepEqual(f.reload().run.door, reloaded.run.door);
  reloaded.destroy();
});

test('old unmarked physical half-ranks retain their hardware at whole catalog ranks', () => {
  const state = new LevelRun(levelForLegacyRun(6, 60)).snapshot();
  state.door = {gear:9, flywheel:5, motor:6.5, size:4.5, blade:4};
  const f = analyticsFixture({wheelCatalog:undefined, location:59, levelIndex:6, run:state});
  const upgraded = {...f.game.run.door};
  assert.deepEqual(upgraded, {gear:9, flywheel:5, motor:9, size:9, blade:4});
  assert.deepEqual(f.reload().run.door, upgraded);
  f.game.destroy();
});

test('catalog purchases match the Steam hardware at the paired crowd milestones', () => {
  const gate = new Gate();
  gate.apply(preferred);
  for (const [count, size, motor, blade, gear, flywheel] of [
    [20,1,1,1,1,1], [1000,6,4,2,4,2], [2500,6,4,2,4,2],
    [5780,10,7,4,7,4], [19120,11,8,5,8,5], [50000,12,9,5,9,5],
  ]) {
    const bought = campaignWheelRanksAt(new BigNumber().set(count));
    assert.deepEqual(bought, {size, motor, blade, gear, flywheel});
    gate.setUpgrades(bought, preferred, true);
    assert.equal(gate.radius, radiusAt(size, 3.6));
    assert.ok(Math.abs(gate.entryHalfGap - 40 * Math.PI / 180) < 1e-6);
    assert.equal(gate.exitHalfGap, gate.entryHalfGap);
    for (const key of ['size', 'motor'] as const) {
      const previous = {...bought, [key]: bought[key] - 1};
      const row = preview(key, previous, bought[key], preferred.radius)[0];
      gate.update(1 / 60, 0);
      const value = key === 'size' ? gate.radius : (gate.angle - gate.previousAngle) * 60 * 30 / Math.PI;
      assert.ok(Math.abs(parseFloat(row.next) - value) <= .005);
    }
  }
  gate.dispose();
});

test('every venue charges the debut price for each wheel rank, including repeat cities', () => {
  const prices = new Map<string, string>();
  for (const city of [...Array.from({length: 60}, (_, i) => i + 1), 61, 161]) {
    for (const v of levels.keys()) {
      const {door} = levelForCity(v, city);
      for (const key of doorUpgradeIds) {
        if (city > 60) assert.equal(door[key].length, levelForCity(v, 60).door[key].length);
        door[key].forEach((price, rank) => {
          const id = key + '/' + (rank + 1);
          const charged = new BigNumber().set(price).toSaveString();
          if (!prices.has(id)) prices.set(id, charged);
          assert.equal(charged, prices.get(id), 'City ' + city + ' venue ' + (v + 1) + ' ' + id);
        });
      }
    }
  }
});
