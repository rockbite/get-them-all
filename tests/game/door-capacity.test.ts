import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import table from '../../src/game/data/door-capacity.json';
import { doorCapacity, doorSpeed, listedDoorCapacity } from '../../src/game/economy/DoorCapacity';
import type { DoorLevels } from '../../src/game/economy/types';
import settings from '../../src/game/preferred.json';
import { balance } from '../../src/game/UpgradeCatalog';
import { measure } from '../../src/game/crowd/SparseWheelProbe';

const tick = 1 / 60;

/** The speed a real door holds at these levels with a steady hand on the pointer. */
function gateSpeed(door: DoorLevels, handTurnsPerSecond: number, motorMultiplier = 1) {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades(door, settings, true, motorMultiplier);
  let from = 0;
  const warmup = door.flywheel ? 900 : 60;
  for (let i = 0; i < warmup + 60; i++) {
    if (i === warmup) from = gate.angle;
    gate.crank(2 * Math.PI * handTurnsPerSecond * tick, tick);
    gate.update(tick, 0);
  }
  const turnedInOneSecond = gate.angle - from;
  gate.dispose();
  return turnedInOneSecond;
}

const drives: [name: string, door: DoorLevels, handTurnsPerSecond: number][] = [
  ['the motor alone', { gear: 2, flywheel: 1, motor: 4, size: 3, blade: 1 }, 0],
  ['the hand alone', { gear: 4, flywheel: 0, motor: 0, size: 0, blade: 0 }, .5],
  ['motor and hand together', { gear: 9, flywheel: 3, motor: 5, size: 6, blade: 2 }, .1],
  ['a fast hand above the motor rating', { gear: 6, flywheel: 0, motor: 7, size: 1, blade: 4 }, 4],
];
for (const [name, door, hand] of drives) {
  test(`doorSpeed matches the real door turned by ${name}`, () => {
    const real = gateSpeed(door, hand);
    assert.ok(real > 0);
    assert.ok(Math.abs(doorSpeed(door, hand) - real) <= .02 * real, `rules ${doorSpeed(door, hand)}, door ${real} rad/s`);
  });
}

test('a bare wheel limits each tick of a batched swipe, including motor speed and gear bonuses', () => {
  const gate = new Gate();
  const door = { gear: 4, flywheel: 0, motor: 7, size: 3, blade: 1 };
  gate.apply(settings);
  try {
    for (const ballast of [0, 1]) {
      gate.setUpgrades(door, settings, true, 1, undefined, { width: 1, gear: 1.12, coast: ballast });
      const motor = gate.angularSpeed, cap = gate.normalCrankRating;
      gate.crank(.01, tick);
      gate.update(tick, 0);
      assert.ok(Math.abs(gate.angularSpeed - motor - .01 / gate.gearRatio / tick) < 1e-9);
      // The same fast gesture may arrive in one, two or three ticks' worth of travel.
      for (const ticks of [1, 3, 2, 1]) {
        gate.crank(4 * 2 * Math.PI * ticks * tick, ticks * tick);
        for (let i = 0; i < ticks; i++) {
          gate.update(tick, 0);
          const shaftSpeed = (gate.angle - gate.previousAngle) / tick;
          assert.ok(Math.abs(shaftSpeed - cap) < 1e-9);
        }
      }
      gate.update(tick, 0);
      if (ballast) assert.ok(gate.angularSpeed > motor && gate.angularSpeed < cap);
      else assert.ok(Math.abs(gate.angularSpeed - motor) < 1e-9);
    }
  } finally {
    gate.dispose();
  }
});

test('Motor Tune-Up adds 25% to automatic rotation at every Subway motor level', () => {
  for (const motor of [1, 2, 3]) {
    const door = { gear: 1, flywheel: 0, motor, size: 0, blade: 0 };
    const tuned = gateSpeed(door, 0, 1.25);
    assert.ok(Math.abs(tuned / gateSpeed(door, 0) - 1.25) < 1e-9);
    assert.ok(Math.abs(tuned - doorSpeed(door, 0, 1.25)) < 1e-9);
  }
});

test('the capacity table still matches the real door', () => {
  assert.equal(table.baseRadius, settings.radius);
  const doors: [door: DoorLevels, handTurnsPerSecond: number][] = [
    [{ gear: 0, flywheel: 0, motor: 5, size: 0, blade: 0 }, 0],
    [{ gear: 9, flywheel: 0, motor: 9, size: 4, blade: 2 }, 2],
    [{ gear: 3, flywheel: 0, motor: 7, size: 8, blade: 4 }, 0],
  ];
  for (const [door, hand] of doors) {
    const listed = listedDoorCapacity(door, hand);
    assert.ok(listed !== undefined, `No published measurement for the blade ${door.blade}, size ${door.size} comparison`);
    assert.equal(doorCapacity(door, hand), listed);
    // Compare an independently simulated gate against the stored or interpolated sample.
    const real = measure(door.blade, door.size, doorSpeed(door, hand), 8, 30).perSecond;
    assert.ok(Math.abs(real - listed) <= .05 * listed,
      `blade ${door.blade}, size ${door.size}: the table lists ${listed} per second, the door passes ${real}. Run npm run door:measure.`);
  }
});

test('doorCapacity interpolates between measured speeds', () => {
  const { speeds, perSecond } = table.cells[5][0];
  const door = { gear: 4, flywheel: 0, motor: 0, size: 0, blade: 5 };
  const turnsFor = (speed: number) => speed * balance.gearRatios[door.gear] / (2 * Math.PI);
  const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
  near(doorCapacity(door, turnsFor(speeds[3])), perSecond[3]);
  near(doorCapacity(door, turnsFor((speeds[3] + speeds[4]) / 2)), (perSecond[3] + perSecond[4]) / 2);
  near(doorCapacity({ ...door, motor: 3 }), perSecond[3]);
});

test('doorCapacity rejects a blade or size the table does not hold', () => {
  const door = { gear: 0, flywheel: 0, motor: 1, size: 0, blade: 0 };
  assert.throws(() => doorCapacity({ ...door, blade: 6 }), /blade 6/);
  assert.throws(() => doorCapacity({ ...door, size: 14 }), /size 14/);
  assert.throws(() => doorCapacity({ ...door, size: -1 }), /size -1/);
  const turbine = {...door, blade:5};
  const lower = doorCapacity(turbine), upper = doorCapacity({...turbine, size:3});
  const between = doorCapacity({...turbine, size:1.5});
  assert.ok(between >= Math.min(lower, upper) && between <= Math.max(lower, upper));
});
