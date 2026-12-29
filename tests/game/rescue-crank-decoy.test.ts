import assert from 'node:assert/strict';
import test from 'node:test';
import { rescueLayout, validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';

function fixture(): RescueLayout {
  const base = rescueLayout(14);
  return { ...base, counterRotationPairs: undefined, walkSpeed: .1,
    wheels: base.wheels.map(wheel => ({ ...wheel, initialAngle: Math.PI / 4 })),
    wheelPassengers: [{ wheel: 2, pocket: 2, kind: 'people', count: 1 }],
    crankDecoy: { commitSeconds: 3.6, spawns: [{ room: 0, spawn: [0, -10], count: 1 }] } };
}
function advance(puzzle: RescuePuzzle, seconds: number, dt = 1 / 60) {
  for (let left = seconds; left > 1e-8; left -= dt) puzzle.update(Math.min(left, dt));
}
function signal(puzzle: RescuePuzzle, wheel: number, amount = .02) {
  assert.equal(puzzle.beginDrag(wheel), true);
  puzzle.drag(amount * puzzle.crank.gearRatio, 1 / 60);
  puzzle.update(1 / 60);
  puzzle.endDrag();
}
function stroke(puzzle: RescuePuzzle, wheel: number, radians: number, seconds: number) {
  const dt = 1 / 120;
  assert.equal(puzzle.beginDrag(wheel), true);
  for (let left = seconds; left > 1e-8; left -= dt) {
    const step = Math.min(left, dt);
    puzzle.drag(radians / seconds * step * puzzle.crank.gearRatio, step);
    puzzle.update(step);
  }
  puzzle.endDrag();
}

test('only actual movement at a connected room mouth makes an audible decoy', () => {
  const p = new RescuePuzzle(fixture()), target = p.decoyTargets[0], zombie = p.zombies[0];
  assert.deepEqual([zombie.x, zombie.z], [0, -10], 'authored corridor spawn is exact');
  assert.equal(zombie.area, 'holding', 'physical room identity must match survivors');
  assert.equal(zombie.motion, 'hunt');
  p.beginDrag(0); advance(p, .1); p.endDrag();
  assert.equal(target.targetWheel, -1, 'touching a stationary wheel makes no signal');
  signal(p, 2);
  assert.equal(target.targetWheel, -1, 'a nearby wheel behind another room wall cannot be heard');
  signal(p, 1);
  assert.equal(target.targetWheel, 1);
  assert.equal(target.targetPort, 3);
  assert.equal(target.room, 0);
  assert.equal(target.active, true);
  assert.ok(target.remaining > 3.58 && target.remaining <= 3.6);
  assert.ok(zombie.x > 0, 'the body walks towards the audible receiving mouth');
  assert.equal(p.decoyTargets[0], target, 'HUD state is retained');
});

test('commitment survives release and later sounds cannot steal or queue another destination', () => {
  const p = new RescuePuzzle(fixture()), target = p.decoyTargets[0];
  signal(p, 1);
  advance(p, 1);
  const remaining = target.remaining;
  signal(p, 0);
  assert.equal(target.targetWheel, 1);
  assert.ok(target.remaining < remaining, 'a competing turn does not renew the timer');
  advance(p, 3);
  assert.equal(target.remaining, 0);
  assert.equal(target.targetWheel, -1, 'an old sound is not replayed after commitment expires');
  assert.equal(p.zombies[0].motion, 'hunt');
  signal(p, 0);
  assert.equal(target.targetWheel, 0);
  assert.equal(target.targetPort, 1, 'the donor outlet is also a physical room mouth');
  const x = p.zombies[0].x;
  advance(p, .1);
  assert.ok(p.zombies[0].x < x, 'the new target reverses the zombie against the floor arrows');
});

test('a still-moving wheel is reconsidered only when the current commitment expires', () => {
  const p = new RescuePuzzle({ ...fixture(), walkSpeed: .01 }), target = p.decoyTargets[0];
  signal(p, 1);
  stroke(p, 1, .2, 1);
  assert.ok(target.remaining > 2.58 && target.remaining < 2.61);
  stroke(p, 1, .6, 3);
  assert.equal(target.targetWheel, 1);
  assert.ok(target.remaining > 3.15 && target.remaining < 3.25, 'a second interval begins at expiry, not on every frame');
});

test('expired attraction returns to real room pursuit and does not leave a false queue', () => {
  const p = new RescuePuzzle(fixture()), zombie = p.zombies[0], person = p.survivors[0];
  person.area = 'holding'; person.room = 0; person.motion = 'waiting'; person.x = -.9; person.z = -10.5;
  signal(p, 1);
  advance(p, 3.7);
  assert.equal(p.decoyTargets[0].active, false);
  assert.equal(zombie.motion, 'hunt');
  const x = zombie.x;
  advance(p, .3);
  assert.ok(zombie.x < x, 'the zombie turns back towards the person after expiry');
});

test('attraction is not invulnerability: physical contact still bites', () => {
  const p = new RescuePuzzle(fixture()), zombie = p.zombies[0], person = p.survivors[0];
  person.area = 'holding'; person.room = 0; person.motion = 'waiting'; person.x = .1; person.z = -10;
  signal(p, 1);
  assert.equal(zombie.motion, 'attacking');
  advance(p, .4);
  assert.equal(p.lost, 1);
});

test('a sealed mouth blocks the attracted body and a real open pocket admits it', () => {
  const p = new RescuePuzzle({ ...fixture(), walkSpeed: 2 }), zombie = p.zombies[0];
  signal(p, 1);
  advance(p, 1.5);
  assert.equal(zombie.area, 'holding');
  assert.equal(zombie.motion, 'queue');
  assert.equal(p.decoyTargets[0].active, true);
  stroke(p, 1, -Math.PI / 4, .8);
  advance(p, .5);
  assert.equal(zombie.area, 'wheel');
  assert.equal(zombie.wheel, 1);
  assert.equal(zombie.motion, 'riding');
  assert.equal(zombie.pocket, 3, 'it occupies the actual inlet compartment');
  assert.equal(p.decoyTargets[0].remaining, 0);
  signal(p, 0);
  assert.equal(p.decoyTargets[0].active, false, 'wheel blades isolate the captured zombie from new sounds');
  assert.equal(p.decoyTargets[0].targetWheel, -1);
});

test('attracted bodies follow the existing bent passage navigation instead of crossing walls', () => {
  const layout = fixture();
  layout.walkSpeed = 3;
  layout.crankDecoy = { commitSeconds: 3.6, spawns: [{ room: 4, spawn: [-10, -7], count: 1 }] };
  const p = new RescuePuzzle(layout), zombie = p.zombies[0];
  signal(p, 0);
  for (let step = 0; step < 90; step++) {
    p.update(1 / 60);
    assert.ok(layout.rooms[4].floor.some(box => zombie.x >= box[0] && zombie.x <= box[2]
      && zombie.z >= box[1] && zombie.z <= box[3]));
  }
  assert.ok(Math.abs(zombie.x + 10) < .5, 'the body stays in the vertical leg until it reaches the bend');
  assert.ok(zombie.z < -10);
});

test('a captured zombie hears the mouths of its new corridor after a physical wheel exit', () => {
  const p = new RescuePuzzle({ ...fixture(), walkSpeed: 2 }), zombie = p.zombies[0];
  signal(p, 1);
  advance(p, 1.5);
  stroke(p, 1, -Math.PI / 4, .8);
  advance(p, .5);
  assert.equal(zombie.motion, 'riding');
  stroke(p, 1, -Math.PI / 2, .8);
  for (let step = 0; step < 300 && zombie.area === 'wheel'; step++) p.update(1 / 60);
  assert.equal(zombie.room, 1);
  assert.equal(zombie.area, 'holding');
  assert.equal(p.decoyTargets[0].active, true, 'the wheel is still moving when the zombie physically exits');
  assert.equal(p.decoyTargets[0].targetWheel, 1);
  assert.equal(p.decoyTargets[0].targetPort, 2, 'the fresh commitment uses the new corridor mouth');
  assert.equal(p.decoyTargets[0].room, 1);
  signal(p, 3);
  assert.equal(p.decoyTargets[0].targetWheel, 1, 'a later new-room sound still cannot steal this commitment');
});

test('pause preserves commitment while finish and retry clear it', () => {
  for (const rescue of [false, true]) {
    const p = new RescuePuzzle(fixture());
    signal(p, 1);
    const target = p.decoyTargets[0], remaining = target.remaining;
    for (let step = 0; step < 50; step++) p.update(0);
    assert.equal(target.remaining, remaining);
    assert.equal(p.busy, true);
    if (rescue) p.debugRescueAll(); else p.finish();
    assert.equal(target.remaining, 0);
    assert.equal(target.targetWheel, -1);
    assert.equal(target.active, false);
    const retry = new RescuePuzzle(fixture());
    assert.equal(retry.decoyTargets[0].remaining, 0);
    assert.deepEqual([retry.zombies[0].x, retry.zombies[0].z], [0, -10]);
  }
});

test('ordinary and Counter-Rotation boards have no decoy state or added zombies', () => {
  for (const id of [1, 13, 14, 15, 16]) {
    const layout = rescueLayout(id), p = new RescuePuzzle(layout);
    assert.equal(p.decoyTargets.length, 0);
    const expected = layout.rooms.reduce((n, room) => n + (room.kind === 'zombies' ? room.count : 0), 0)
      + (layout.wheelPassengers ?? []).reduce((n, group) => n + (group.kind === 'zombies' ? group.count : 0), 0)
      + (layout.roomThreats ?? []).reduce((n, group) => n + group.count, 0);
    assert.equal(p.zombies.length, expected);
  }
});

test('decoy data rejects malformed timers, spawns and bodies outside the room floor', () => {
  const bad: unknown[] = [null, [], {}, { commitSeconds: 0, spawns: [] }, { commitSeconds: NaN, spawns: [] },
    { commitSeconds: 3.6, spawns: null }, { commitSeconds: 3.6, spawns: [], unknown: true },
    { commitSeconds: 3.6, spawns: [null] }, { commitSeconds: 3.6, spawns: [{ room: -1, spawn: [0, -10], count: 1 }] },
    { commitSeconds: 3.6, spawns: [{ room: 0, spawn: [0], count: 1 }] },
    { commitSeconds: 3.6, spawns: [{ room: 0, spawn: [0, -10], count: 5 }] },
    { commitSeconds: 3.6, spawns: [{ room: 0, spawn: [100, -10], count: 1 }] },
    { commitSeconds: 3.6, spawns: [{ room: 0, spawn: [1, -10], count: 2 }] }];
  for (const crankDecoy of bad)
    assert.throws(() => validateRescueLayout({ ...fixture(), crankDecoy } as RescueLayout), /[Dd]ecoy/);
  assert.doesNotThrow(() => validateRescueLayout({ ...fixture(), crankDecoy: { commitSeconds: 3.6, spawns: [] } }));
});
