import assert from 'node:assert/strict';
import test from 'node:test';
import { HandCrankDrive } from '../../src/game/gate/HandCrankDrive';
import { RescueDelayedDrive, delayedDriveStep } from '../../src/game/minigame/RescueDelayedDrive';
import { rescueLayout, validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle, type RescueWheel } from '../../src/game/minigame/RescuePuzzle';

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
function fixture() {
  const layout = structuredClone(rescueLayout(14));
  layout.counterRotationPairs = [];
  layout.delayedDrives = [{ driver: 0, follower: 1, delay: 2 }];
  layout.wheelPassengers = [{ wheel: 2, pocket: 0, kind: 'people', count: 1 }];
  return layout;
}
function advance(puzzle: RescuePuzzle, seconds: number, frame = 1 / 60) {
  for (let left = seconds; left > 1e-8; left -= frame) puzzle.update(Math.min(left, frame));
}
function stroke(puzzle: RescuePuzzle, wheel: number, speed: number, seconds: number, frame = 1 / 60) {
  assert.equal(puzzle.beginDrag(wheel), true);
  for (let left = seconds; left > 1e-8; left -= frame) {
    const dt = Math.min(left, frame);
    puzzle.drag(speed * dt * puzzle.crank.gearRatio, dt);
    puzzle.update(dt);
  }
  puzzle.endDrag();
}
function wheels(): RescueWheel[] {
  return [0, 1].map(() => ({ angle: 0, previousAngle: 0, angularSpeed: 0, drive: new HandCrankDrive() }));
}

test('the follower replays actual source displacement exactly two seconds later', () => {
  const p = new RescuePuzzle(fixture());
  const state = p.delayedDrives[0];
  stroke(p, 0, 1, .5);
  close(p.wheels[0].angle, .5);
  close(p.wheels[1].angle, 0);
  close(state.pendingRadians, -.5);
  close(state.pendingTravel, .5);
  close(state.nextSeconds, 1.5);
  assert.equal(state.nextDirection, -1);
  assert.ok(p.busy, 'released input with a committed transmission remains busy');
  advance(p, 1.5);
  close(p.wheels[1].angle, 0);
  advance(p, .25);
  close(p.wheels[1].angle, -.25);
  close(state.pendingTravel, .25);
  advance(p, .25);
  close(p.wheels[1].angle, -.5);
  close(state.pendingTravel, 0);
  assert.equal(state.nextDirection, 0);
  assert.equal(p.moveCount, 1, 'automatic follower motion does not add player moves');
  advance(p, 4);
  close(p.wheels[0].angle, .5);
  close(p.wheels[1].angle, -.5);
  assert.equal(p.delayedDrives[0], state, 'presentation reads a retained state object');
});

test('release discards unsampled input but retains all actual movement already committed', () => {
  const p = new RescuePuzzle(fixture());
  p.beginDrag(0); p.drag(20, .05); p.update(delayedDriveStep); p.endDrag();
  const moved = p.wheels[0].angle;
  assert.ok(moved > 0 && moved < .1);
  close(p.delayedDrives[0].pendingTravel, moved);
  advance(p, 3);
  close(p.wheels[0].angle, moved);
  close(p.wheels[1].angle, -moved);
});

test('opposite commands preserve their order and remain visible when their signed sum cancels', () => {
  const p = new RescuePuzzle(fixture());
  stroke(p, 0, 1, .5);
  stroke(p, 0, -1, .5);
  const state = p.delayedDrives[0];
  close(state.pendingRadians, 0);
  close(state.pendingTravel, 1);
  close(state.pendingPositiveRadians, .5);
  close(state.pendingNegativeRadians, .5);
  assert.equal(state.nextDirection, -1);
  assert.ok(p.busy);
  advance(p, 1.5);
  close(p.wheels[1].angle, -.5);
  assert.equal(state.nextDirection, 1);
  advance(p, .5);
  close(p.wheels[1].angle, 0);
  close(state.pendingTravel, 0);
});

test('the follower cannot be dragged but independent doors can move while motion is pending', () => {
  const p = new RescuePuzzle(fixture());
  assert.equal(p.beginDrag(1), false);
  stroke(p, 0, 1, .5);
  assert.equal(p.beginDrag(1), false);
  stroke(p, 3, -1, .5);
  close(p.wheels[3].angle, -.5);
  advance(p, 1.25);
  assert.ok(p.wheels[1].angularSpeed < 0);
  assert.equal(p.beginDrag(3), true);
  p.endDrag();
  assert.ok(p.wheels[1].angularSpeed < 0, 'releasing another door must not stop the driven follower');
  advance(p, .25);
  close(p.wheels[1].angle, -.5);
});

test('no simulation time means no countdown; interrupted updates resume the same transmission', () => {
  const p = new RescuePuzzle(fixture());
  stroke(p, 0, 1, .25);
  const state = p.delayedDrives[0], waiting = state.nextSeconds;
  for (let i = 0; i < 60; i++) p.update(0);
  close(state.nextSeconds, waiting);
  close(p.wheels[1].angle, 0);
  advance(p, 2);
  close(p.wheels[1].angle, -.25);
});

test('fixed delayed physics produces the same commitment at common and fractional render cadences', () => {
  for (const fps of [30, 60, 120, 144]) {
    const p = new RescuePuzzle(fixture());
    stroke(p, 0, 1, .5, 1 / fps);
    stroke(p, 0, -.5, .5, 1 / fps);
    advance(p, 3, 1 / fps);
    close(p.wheels[0].angle, .25);
    close(p.wheels[1].angle, -.25);
    close(p.delayedDrives[0].pendingTravel, 0);
  }
});

test('finish and full rescue clear future motion; retry starts with an empty transmission', () => {
  for (const rescued of [false, true]) {
    const p = new RescuePuzzle(fixture());
    stroke(p, 0, 1, .5);
    if (rescued) p.debugRescueAll(); else p.finish();
    assert.ok(p.finished);
    close(p.delayedDrives[0].pendingTravel, 0);
    advance(p, 4);
    close(p.wheels[1].angle, 0);
    assert.equal(p.beginDrag(0), false);
    const retry = new RescuePuzzle(fixture());
    advance(retry, 3);
    close(retry.wheels[1].angle, 0);
    close(retry.delayedDrives[0].pendingTravel, 0);
  }
});

test('bounded history preserves alternating input through repeated wraparound', () => {
  const w = wheels(), transmission = new RescueDelayedDrive([{ driver: 0, follower: 1, delay: 2 }], 2);
  const history: number[] = [];
  let expected = 0;
  for (let tick = 0; tick < 3600; tick++) {
    const amount = tick < 3000 ? (tick % 3 ? -.007 : .011) : 0;
    history.push(amount);
    w[0].previousAngle = w[0].angle; w[0].angle += amount;
    transmission.step(w);
    if (tick >= 240) expected -= history[tick - 240];
    close(w[1].angle, expected);
  }
  close(transmission.states[0].pendingTravel, 0);
});

test('fractional authored delays replay interval portions without rounding away motion', () => {
  const w = wheels(), transmission = new RescueDelayedDrive([{ driver: 0, follower: 1, delay: 2.004 }], 2);
  w[0].previousAngle = 0; w[0].angle = .1;
  transmission.step(w);
  for (let tick = 1; tick < 240; tick++) {
    w[0].previousAngle = w[0].angle;
    transmission.step(w);
  }
  close(w[1].angle, 0);
  transmission.step(w);
  close(w[1].angle, -.1 * (delayedDriveStep - .004) / delayedDriveStep);
  transmission.step(w);
  close(w[1].angle, -.1);
});

test('delayed drive data rejects malformed links, overlap, cycles and unbounded history', () => {
  const invalid: unknown[] = [null, {}, [null], [0], [{ driver: 0, follower: 0, delay: 2 }],
    [{ driver: 0, follower: 1, delay: 0 }], [{ driver: 0, follower: 1, delay: NaN }],
    [{ driver: 0, follower: 1, delay: 11 }], [{ driver: 0, follower: 1, delay: 2, extra: true }],
    [{ driver: -1, follower: 1, delay: 2 }], [{ driver: 0, follower: 4, delay: 2 }],
    [{ driver: 0, follower: 1, delay: 2 }, { driver: 1, follower: 2, delay: 2 }],
    [{ driver: 0, follower: 1, delay: 2 }, { driver: 1, follower: 0, delay: 2 }]];
  for (const delayedDrives of invalid) assert.throws(() => validateRescueLayout({ ...fixture(), delayedDrives } as RescueLayout), /[Dd]elayed/);
  assert.throws(() => validateRescueLayout({ ...fixture(), counterRotationPairs: [[0, 3]] }), /[Dd]elayed/);
  assert.doesNotThrow(() => validateRescueLayout({ ...fixture(), delayedDrives: [] }));
});
