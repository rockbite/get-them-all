import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import { DinosaurEncounter } from '../../src/lte/eventClass/dinosaur-breakout/DinosaurEncounter';
import { openDinosaurVenue, rawSkin } from './dinosaurVenue';

function visit(t: TestContext, saved?: EventEconomySave) {
  const { world, scene, economy, session, dispose } = openDinosaurVenue(saved);
  const gameplay = eventGameplay(world, economy);
  const activity = { mode: '', starts: 0, normal: 0, hits: 0, largestStep: 0 };
  const encounter = new DinosaurEncounter({ scene, gameplay, get read() { return economy.model; } } as EventClassContext,
    (_x, _z, _yaw, mode) => { activity.mode = mode; }, rawSkin.behaviorConfig.cageSeconds,
    () => { activity.normal++; }, {
      start() { activity.starts++; },
      step(_x, _z, _yaw, hits) {
        activity.hits += hits;
        activity.largestStep = Math.max(activity.largestStep, hits);
      },
    });
  encounter.resume();
  t.after(() => { encounter.end(); dispose(); });
  return { encounter, activity, world, session, gameplay, economy };
}

function afterVideo(v: ReturnType<typeof visit>) {
  const round = v.economy.packageAction!.instance!;
  assert.ok(v.economy.reservePackageAction(round));
  assert.ok(v.economy.grantPackageAction('completed-cage-video', undefined, round));
  v.encounter.update(0);
  assert.equal(v.activity.mode, 'caged');
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `Expected ${expected}, got ${actual}`);
}

test('rage starts every thirty active seconds and lasts ten, including on long frames and after a mid-rage save', t => {
  const v = visit(t);
  v.encounter.update(29.999);
  assert.equal(v.activity.mode, 'walk');
  for (let onset = 1; onset <= 3; onset++) {
    v.encounter.update(.002);
    assert.equal(v.activity.mode, 'rage');
    assert.equal(v.activity.starts, onset);
    near(v.gameplay.state.age, .001);
    v.encounter.update(9.998);
    assert.equal(v.activity.mode, 'rage');
    v.encounter.update(.002);
    assert.equal(v.activity.mode, 'walk');
    v.encounter.update(19.998);
    assert.equal(v.activity.mode, 'walk');
  }
  const coarse = visit(t);
  coarse.encounter.update(94.25);
  const fine = visit(t);
  for (let i = 0; i < 94*60+15; i++) fine.encounter.update(1/60);
  for (const game of [coarse, fine]) {
    assert.equal(game.activity.mode, 'rage');
    assert.equal(game.activity.starts, 3);
    near(game.gameplay.state.age, 4.25);
  }
  const resumed = visit(t, fine.economy.save(94_250));
  assert.equal(resumed.activity.mode, 'rage');
  near(resumed.gameplay.state.age, 4.25);
  fine.encounter.update(.5);
  for (let i = 0; i < 30; i++) resumed.encounter.update(1/60);
  for (const key of ['age', 'rageClock', 'x', 'z', 'yaw']) near(resumed.gameplay.state[key], fine.gameplay.state[key]);
  resumed.encounter.update(5.249);
  assert.equal(resumed.activity.mode, 'rage');
  resumed.encounter.update(.002);
  assert.equal(resumed.activity.mode, 'walk');
});

test('rage removes multiple real fares underfoot, while a rewarded cage protects the same crowd for five minutes', t => {
  const open = visit(t), protectedRun = visit(t);
  for (const v of [open, protectedRun]) {
    v.encounter.update(30.001);
    assert.equal(v.activity.mode, 'rage');
    const { x, z, yaw } = v.gameplay.state, forwardX = Math.sin(yaw), forwardZ = Math.cos(yaw);
    assert.equal(v.gameplay.spawnWalkers(0, 45, '7', x + 3.6*forwardX, z + 3.6*forwardZ), 45);
    assert.equal(v.gameplay.spawnWalkers(1, 5, '11', x + 48*forwardZ, z - 48*forwardX), 5);
  }
  // Grant the ad during a moving, already damaging charge.
  for (let i = 0; i < 5*60 && !open.activity.hits; i++) {
    open.encounter.update(1/60);
    protectedRun.encounter.update(1/60);
  }
  const beforeCapture = protectedRun.activity.hits;
  assert.ok(beforeCapture > 0);
  assert.equal(open.activity.hits, beforeCapture);
  const reopened = visit(t, open.economy.save(32_000));
  reopened.encounter.update(0);
  assert.equal(reopened.activity.mode, 'rage');
  assert.equal(reopened.activity.hits, 0, 'Restoring a completed foot contact must not charge its fare again');
  assert.equal(reopened.economy.transit.unpaid(0), 45 - beforeCapture);
  assert.equal(reopened.gameplay.state.rageStep, open.gameplay.state.rageStep);
  afterVideo(protectedRun);
  const framesLeft = Math.floor((9.95 - open.gameplay.state.age) * 60);
  for (let i = 0; i < framesLeft; i++) open.encounter.update(1/60);
  assert.ok(open.activity.largestStep > 1, 'A planted foot must hit several overlapping passengers');
  assert.ok(open.activity.hits >= 10, `Only ${open.activity.hits} passengers in a dense group were hit`);
  assert.equal(open.economy.transit.unpaid(0), 45 - open.activity.hits);
  assert.equal(open.economy.transit.unpaid(1), 5, 'The distant group must retain its fares');
  protectedRun.encounter.update(299.999);
  assert.equal(protectedRun.activity.mode, 'caged');
  assert.equal(protectedRun.activity.hits, beforeCapture);
  assert.equal(protectedRun.activity.normal, 0);
  assert.deepEqual(protectedRun.world.unpaidWalkers([]).slice(0,2), [45 - beforeCapture, 5]);
  protectedRun.encounter.update(.002);
  assert.equal(protectedRun.activity.mode, 'escape');
  protectedRun.encounter.update(1.20);
  assert.equal(protectedRun.economy.packageAction?.instance, 2);
  assert.ok(protectedRun.gameplay.state.rageClock < .01, 'Escape starts a fresh interval before the next stampede');
  const escaped = visit(t, protectedRun.economy.save(301_200));
  escaped.encounter.update(29.995);
  assert.equal(escaped.activity.starts, 0);
  escaped.encounter.update(.01);
  assert.equal(escaped.activity.mode, 'rage');
  open.economy.settleAllTransit();
  protectedRun.economy.settleAllTransit();
  const lostRings = new BigNumber(protectedRun.economy.score).sub(new BigNumber(open.economy.score));
  const additionalLosses = open.activity.hits - beforeCapture;
  assert.ok(additionalLosses > 0);
  assert.equal(lostRings.compareTo(new BigNumber('7').mul(new BigNumber().set(additionalLosses))), 0);
});

test('a rider entering biting range just before rage stays on the pavement for the charge', t => {
  const v = visit(t);
  v.encounter.update(29.1);
  const { x, z, yaw } = v.gameplay.state;
  const px = x + Math.sin(yaw)*1.95, pz = z + Math.cos(yaw)*1.95;
  assert.equal(v.gameplay.spawnWalkers(0, 2, '7', px, pz), 2);
  v.encounter.update(.899);
  assert.equal(v.activity.mode, 'walk');
  v.encounter.update(.002);
  assert.equal(v.activity.mode, 'rage');
  assert.equal(v.activity.normal, 0);
  assert.equal(v.economy.transit.unpaid(0), 2);
});

test('identical manual jeep dispatches retain more fare income under cage protection', t => {
  const open = visit(t), protectedRun = visit(t);
  afterVideo(protectedRun);
  for (const v of [open, protectedRun]) {
    v.world.resize(390, 690, 690);
    assert.ok(v.economy.buyStation(v.economy.stationIds[0], 1));
    for (let frame = 0; frame < 90*60; frame++) {
      v.world.update(1/60);
      if (frame % 120 === 0 && v.economy.readyToWake(0)) v.economy.sendManualTrip(0);
      v.encounter.update(v.session.takeActiveSeconds());
    }
    // Settle the real ledger to include riders still traveling when the stopwatch stops.
    v.economy.settleAllTransit();
  }
  assert.ok(open.activity.hits >= 10, `Only ${open.activity.hits} jeep passengers were hit by the two stampedes`);
  assert.ok(open.activity.normal > 0);
  assert.equal(protectedRun.activity.hits + protectedRun.activity.normal, 0);
  assert.ok(new BigNumber(protectedRun.economy.score).compareTo(new BigNumber(open.economy.score)) > 0);
});

test('the bite tracks a departing rider and charges their fare even with a sleeper closer to contact', t => {
  const v = visit(t), { gameplay, economy, world, encounter } = v;
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  for (let i = 0; i < 10*60; i++) world.update(1/60);
  const sleeper = { x: 0, z: 0 };
  assert.ok(gameplay.targetWalker(sleeper, true, true));
  assert.equal(gameplay.targetWalker({ ...sleeper }, true, false), false);
  const resting = economy.restingLoads[0];
  assert.ok(resting > 0);
  // The active rider is to the right of the strike. Aiming at the closer sleeper would leave yaw at zero.
  const forward = 1.95, side = 0;
  const nearSleeper = { x: sleeper.x - side, z: sleeper.z - forward, yaw: 0 };
  const state = gameplay.state;
  Object.assign(state, nearSleeper, { cooldown: 0, biteWait: 0 });
  assert.equal(gameplay.spawnWalkers(1, 1, '7', sleeper.x + .29, sleeper.z), 1);
  encounter.update(.02);
  assert.equal(v.activity.mode, 'bite');
  assert.ok(state.yaw > .01, 'The dinosaur must turn toward the paid walker during pursuit');

  // Start the final slice with the sleeper under the jaw. The paid rider is
  // physically within the same strike, but farther from the center than the sleeper.
  Object.assign(state, nearSleeper, { age: .64 - .0001 });
  const nearest = { ...sleeper };
  assert.ok(gameplay.targetWalker(nearest, true, true));
  near(nearest.x, sleeper.x);
  assert.ok(gameplay.targetWalker(nearest, true, false));
  near(nearest.x, sleeper.x + .29);
  encounter.update(.0002);
  assert.equal(v.activity.normal, 1);
  near(state.cooldown, 3 - .0001);
  assert.equal(economy.transit.unpaid(1), 0);
  assert.equal(economy.restingLoads[0], resting);
});

test('an overlapping stampede footprint spends its five hits on departing riders first', t => {
  const v = visit(t), { world, gameplay, economy, encounter } = v;
  encounter.update(30.001);
  const { x, z } = gameplay.state;
  assert.equal(gameplay.spawnWalkers(1, 5, '7', x + 110, z + 70), 5);
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  for (let frame = 0; frame < 10*60; frame++) world.update(1/60);
  const crowd = world.plaza!.dense!.people;
  assert.equal(crowd.filter(p => !p.restSpot).length, 5);
  const sleeping = economy.restingLoads[0];
  assert.ok(sleeping >= 5, 'the waiting group must be large enough to take all five hits');
  assert.ok(crowd.slice(-sleeping).every(p => p.restSpot), 'The newer sleepers would win an unfiltered reverse-order query');

  // Place the real passengers within the first sole's footprint, retaining their
  // original ownership, insertion order and fares. The host does all removals.
  let placed = false;
  const hit = gameplay.hitWalkers.bind(gameplay);
  t.mock.method(gameplay, 'hitWalkers', (...args: Parameters<typeof hit>) => {
    if (!placed) {
      const [ax, az, bx, bz] = args;
      for (const person of crowd) {
        const body = person.body;
        body.previousX = body.x = (ax + bx)/2 - world.gate.offsetX + .04*Math.cos(person.serial);
        body.previousZ = body.z = (az + bz)/2 - world.gate.offsetZ + .04*Math.sin(person.serial);
      }
      placed = true;
    }
    return hit(...args);
  });
  encounter.update(.74);
  assert.ok(placed);
  assert.equal(v.activity.hits, 5);
  assert.equal(economy.transit.unpaid(1), 0);
  assert.equal(economy.restingLoads[0], sleeping);
});

for (const jeep of ['idle', 'dispatching'] as const) {
  test(`each mixed-route stampede reaches departing passengers with the ${jeep} Jeep and automated Pickup`, t => {
    const v = visit(t), { economy, encounter, gameplay, session, world } = v;
    world.resize(390, 690, 690);
    assert.ok(economy.buyStation(economy.stationIds[0], 1));
    const walkingByWave = [0, 0, 0];
    let waitingLost = 0;
    const unpaid = () => economy.stationIds.reduce((count, _, slot) => count + economy.transit.unpaid(slot), 0);
    const hit = gameplay.hitWalkers.bind(gameplay);
    t.mock.method(gameplay, 'hitWalkers', (...args: Parameters<typeof hit>) => {
      const before = unpaid();
      const removed = hit(...args);
      if (gameplay.state.phase === 5 && removed) {
        const active = before - unpaid();
        walkingByWave[v.activity.starts - 1] += active;
        waitingLost += removed - active;
      }
      return removed;
    });
    for (let frame = 0; frame < 100*60; frame++) {
      // Open B after A. With the real vehicle's travel and unloading time this
      // puts a departing pickup load on the pavement during all three waves.
      if (frame === 10 * 60) {
        economy.runtime.setBusinessLevel(economy.stationIds[1], 81);
        economy.runtime.setHostAutomation(economy.stationIds[1], true);
      }
      world.update(1/60);
      if (jeep === 'dispatching' && frame % 120 === 0 && economy.readyToWake(0)) economy.sendManualTrip(0);
      encounter.update(session.takeActiveSeconds());
    }
    const walkingLost = walkingByWave.reduce((a, b) => a + b, 0);
    assert.ok(walkingByWave.every(n => n > 0), `Missed the walking stream in a wave: ${walkingByWave.join(', ')}`);
    assert.ok(walkingLost > waitingLost, `Lost ${walkingLost} active riders and ${waitingLost} waiting riders`);
    assert.equal(walkingLost + waitingLost, v.activity.hits);
  });
}
