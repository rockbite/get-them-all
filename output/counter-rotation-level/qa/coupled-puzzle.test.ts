import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CoupledPuzzle, type CounterPair } from '../src/CoupledPuzzle';
import { layout, pairs } from '../src/level';

const fresh = () => new CoupledPuzzle(layout, pairs);
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

for (const [a, b] of pairs) for (const selected of [a, b]) {
  test(`selecting wheel ${selected} advances both partners equally and oppositely on every tick`, () => {
    const p = fresh();
    assert.equal(p.beginDrag(selected), true);
    const start = p.wheels.map(w => w.angle);
    for (let i = 0; i < 24; i++) {
      p.drag(.12, 1 / 60); p.update(1 / 60);
      close(p.wheels[a].angle - start[a], -(p.wheels[b].angle - start[b]));
      close(p.wheels[a].angularSpeed, -p.wheels[b].angularSpeed);
    }
    assert.notEqual(p.wheels[a].angle, start[a]);
  });
}

test('release stops both partners and discards pending handle input', () => {
  const p = fresh(); p.beginDrag(0); p.drag(.7, .05); p.update(1 / 120); p.endDrag();
  const angles = p.wheels.map(w => w.angle);
  for (let i = 0; i < 120; i++) p.update(1 / 120);
  assert.deepEqual(p.wheels.map(w => w.angle), angles);
  assert.deepEqual(p.wheels.map(w => w.angularSpeed), [0, 0, 0, 0, 0]);
  assert.equal(p.selectedWheel, -1);
});

test('rejected and finished drags cannot activate a follower', () => {
  for (const finished of [false, true]) {
    const p = fresh(); if (finished) p.debugRescueAll();
    assert.equal(p.beginDrag(finished ? 0 : 99), false);
    const angles = p.wheels.map(w => w.angle);
    p.drag(.7, .05); p.update(.05);
    assert.deepEqual(p.wheels.map(w => w.angle), angles);
  }
});

test('the unlinked transfer wheel stays independent', () => {
  const p = fresh(); p.beginDrag(2); p.drag(.7, .05); p.update(.05);
  assert.notEqual(p.wheels[2].angle, 0);
  for (const i of [0, 1, 3, 4]) assert.equal(p.wheels[i].angle, 0);
});

test('a fresh attempt resets every angle and pending drive', () => {
  const old = fresh(); old.beginDrag(0); old.drag(.7, .05); old.update(.05);
  const next = fresh(); next.update(.05);
  assert.deepEqual(next.wheels.map(w => w.angle), layout.wheels.map(w => w.initialAngle ?? 0));
  assert.equal(next.moveCount, 0); assert.equal(next.selectedWheel, -1);
});

test('malformed, repeated and out-of-range pair members are rejected', () => {
  for (const invalid of [[[0, 0]], [[0, 1], [1, 2]], [[0, 5]], [[-1, 0]], [[0, 1.5]], [[0, 1, 2]]])
    assert.throws(() => new CoupledPuzzle(layout, invalid as unknown as CounterPair[]), /distinct, unused/);
});
