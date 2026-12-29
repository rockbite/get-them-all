import assert from 'node:assert/strict';
import test from 'node:test';
import timedSolutions from '../../tools/puzzles/timed-solutions.json';
import { playTimedRescueSolution, type RescueTimedStep } from '../../src/debug/RescueTimedPlayback';
import { rescueLayout, rescueLayouts, rescueMaximumReward, validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';

const layout = rescueLayout(13);
const proof = timedSolutions.find(proof => proof.id === 13)!;
const solution = proof.solution as readonly RescueTimedStep[];
const fresh = () => new RescuePuzzle(layout);
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

function advance(puzzle: RescuePuzzle, seconds: number) {
  for (let left = seconds; left > 1e-8; left -= 1 / 60) puzzle.update(Math.min(left, 1 / 60));
}

function assertRescued(puzzle: RescuePuzzle) {
  assert.equal(puzzle.rescued, puzzle.survivors.length);
  assert.equal(puzzle.lost, 0);
  assert.equal(puzzle.reward.compareTo(rescueMaximumReward(puzzle.layout)), 0);
  assert.ok(puzzle.finished);
  assert.ok(puzzle.wheels.every(wheel => wheel.angularSpeed === 0));
}

for (const [a, b] of layout.counterRotationPairs!) for (const selected of [a, b]) {
  test(`dragging wheel ${selected} advances both paired drives on every physics tick`, () => {
    const p = fresh();
    assert.equal(p.beginDrag(selected), true);
    const start = p.wheels.map(w => w.angle);
    for (let i = 0; i < 24; i++) {
      p.drag(.12, 1 / 60); p.update(1 / 60);
      close(p.wheels[a].angle - start[a], -(p.wheels[b].angle - start[b]));
      close(p.wheels[a].angularSpeed, -p.wheels[b].angularSpeed);
    }
    assert.notEqual(p.wheels[a].angle, start[a]);
    assert.equal(p.moveCount, 1, 'a paired stroke is one player move');
    for (let i = 0; i < p.wheels.length; i++) if (i !== a && i !== b)
      assert.equal(p.wheels[i].angle, start[i]);
  });
}

test('release stops both partners and discards unconsumed handle input', () => {
  const p = fresh();
  p.beginDrag(0); p.drag(.7, .05); p.update(1 / 120); p.endDrag(); p.endDrag();
  const stopped = p.wheels.map(w => w.angle);
  advance(p, 2);
  assert.deepEqual(p.wheels.map(w => w.angle), stopped);
  assert.ok(p.wheels.every(w => w.angularSpeed === 0));
  assert.equal(p.beginDrag(4), true, 'release also frees the selected input');
  p.drag(.2, .02); p.update(.02); p.endDrag();
  assert.equal(p.wheels[0].angle, stopped[0]);
  assert.equal(p.wheels[1].angle, stopped[1]);
});

test('unlinked doors and existing levels retain independent input', () => {
  for (const existing of rescueLayouts.filter(level => level.id < 13)) {
    assert.equal(existing.counterRotationPairs, undefined);
    const p = new RescuePuzzle(existing);
    const start = p.wheels.map(w => w.angle);
    p.beginDrag(0); p.drag(.7, .05); p.update(.05); p.endDrag();
    assert.notEqual(p.wheels[0].angle, start[0]);
    assert.deepEqual(p.wheels.slice(1).map(w => w.angle), start.slice(1));
  }
  const p = fresh();
  p.beginDrag(2); p.drag(.7, .05); p.update(.05);
  assert.notEqual(p.wheels[2].angle, 0);
  for (const i of [0, 1, 3, 4]) assert.equal(p.wheels[i].angle, 0);
});

test('invalid or rejected input cannot select another coupled pair', () => {
  const p = fresh();
  assert.equal(p.beginDrag(99), false);
  p.drag(.7, .05); p.update(.05);
  assert.ok(p.wheels.every(w => w.angle === 0));
  assert.equal(p.beginDrag(0), true);
  assert.equal(p.beginDrag(3), false);
  p.drag(NaN, .05); p.drag(.7, Infinity); p.update(.05);
  assert.ok(p.wheels.every(w => w.angle === 0));
  p.drag(.7, .05); p.update(.05);
  assert.notEqual(p.wheels[0].angle, 0);
  close(p.wheels[0].angle, -p.wheels[1].angle);
  assert.equal(p.wheels[3].angle, 0); assert.equal(p.wheels[4].angle, 0);
});

test('completion and abandonment retire both drives; a new attempt starts clean', () => {
  for (const complete of [false, true]) {
    const p = fresh();
    p.beginDrag(3); p.drag(.7, .05); p.update(1 / 120);
    if (complete) p.debugRescueAll(); else p.finish();
    const stopped = p.wheels.map(w => w.angle);
    assert.equal(p.beginDrag(0), false);
    p.drag(.7, .05); advance(p, 1);
    assert.deepEqual(p.wheels.map(w => w.angle), stopped);
    assert.ok(p.wheels.every(w => w.angularSpeed === 0));
    const retry = fresh(); advance(retry, .1);
    assert.deepEqual(retry.wheels.map(w => w.angle), [0, 0, 0, 0, 0]);
    assert.equal(retry.moveCount, 0); assert.equal(retry.rescued, 0); assert.equal(retry.lost, 0);
  }
});

test('coupling preserves authored starting phase through input reversals', () => {
  const phaseLayout = structuredClone(layout);
  phaseLayout.wheels[0].initialAngle = .2; phaseLayout.wheels[1].initialAngle = -.3;
  const p = new RescuePuzzle(phaseLayout);
  p.beginDrag(1);
  for (const amount of [.1, -.2, .15, -.1]) {
    p.drag(amount, .04); p.update(.04);
    close(p.wheels[0].angle + p.wheels[1].angle, -.1);
  }
  p.endDrag();
});

test('counter-rotation data rejects malformed, overlapping and out-of-range pairs', () => {
  const invalid: unknown[] = [null, {}, [0, 1], [null], [[0]], [[0, 1, 2]], [[0, 0]],
    [[0, 1], [1, 2]], [[0, 1], [1, 0]], [[-1, 0]], [[0, 5]], [[0, 1.5]], [[0, NaN]], [['0', 1]]];
  for (const pairs of invalid) {
    const malformed = { ...layout, counterRotationPairs: pairs } as RescueLayout;
    assert.throws(() => validateRescueLayout(malformed), /counter-rotation|Counter-rotation/);
    assert.throws(() => new RescuePuzzle(malformed), /counter-rotation|Counter-rotation/);
  }
  assert.doesNotThrow(() => validateRescueLayout({ ...layout, counterRotationPairs: [] }));
});

for (const fps of [30, 60, 120]) for (const speed of [.7, 1.2, 2.25]) {
  test(`campaign Counter-Rotation rescues everyone at ${fps} fps and ${speed} rad/s`, () => {
    const p = fresh();
    playTimedRescueSolution(p, solution, 1 / fps, speed);
    assertRescued(p);
  });
}

test('the same plan works through the opposite member of both transmissions', () => {
  const p = fresh();
  playTimedRescueSolution(p, proof.mirrored as readonly RescueTimedStep[], 1 / 60, proof.speed);
  assertRescued(p);
});

test('the challenge permits initial observation and long planning pauses', () => {
  const p = fresh(); advance(p, 120);
  assert.equal(p.lost, 0); assert.equal(p.rescued, 0);
  const unhurried = solution.map(step => 'wait' in step ? { wait: 60 } : step);
  playTimedRescueSolution(p, unhurried, 1 / 60, proof.speed);
  assertRescued(p);
});

for (const [name, safeTurns] of [['skip-lower-exchange', 15], ['reverse-upper-transfer', 8]] as const) {
  test(`${name} appears safe before a later coupled transfer exposes the mistake`, () => {
    const p = fresh(), steps = proof.failures[name] as readonly RescueTimedStep[];
    const split = 1 + safeTurns * 2;
    playTimedRescueSolution(p, steps.slice(0, split), 1 / 60, proof.speed);
    assert.equal(p.lost, 0);
    assert.ok(p.survivors.every(actor => actor.motion !== 'bitten'));
    playTimedRescueSolution(p, steps.slice(split), 1 / 60, proof.speed);
    assert.ok(p.lost > 0);
    assert.ok(p.rescued < p.survivors.length);
  });
}
