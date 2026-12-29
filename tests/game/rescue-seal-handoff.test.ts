import assert from 'node:assert/strict';
import test from 'node:test';
import timedSolutions from '../../tools/puzzles/timed-solutions.json';
import { playTimedRescueSolution, type RescueTimedStep } from '../../src/debug/RescueTimedPlayback';
import { rescueLayout, rescueMaximumReward, validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';

const proof = timedSolutions.find(proof => proof.id === 11)!;
const solution = proof.solution as readonly RescueTimedStep[];

// Retain the original floor-pursuer board as an explicit regression fixture. The
// campaign's revised board uses preloaded hazards, but roomThreats remains supported.
const roomThreatFixture: RescueLayout = {
  id: 11, bounds: [-13, -13.1, 3.1, 7.8],
  wheels: [
    { center: [0, -10], radius: 2.5, ports: [2], nextRoom: 0, outlets: [{ port: 2, room: 0 }] },
    { center: [0, 0], radius: 2.5, ports: [0, 2], nextRoom: -1,
      outlets: [{ port: 2, room: -1 }], initialAngle: Math.PI / 4 },
  ],
  rooms: [{ kind: 'holding',
    floor: [[-.97355, -7.69735, .97355, -2.30265], [-13, -5.97355, .97355, -4.02645]],
    wheel: 1, port: 0, spawn: [0, -3.8], count: 0, columns: 2, wheelCount: 0, corners: [[0, -5]] }],
  wheelPassengers: [{ wheel: 0, pocket: 0, kind: 'people', count: 4 }],
  roomThreats: [{ room: 0, spawn: [-12, -5], count: 1 }],
  exit: [0, 5.5], safeRadius: 1.7, capacity: 4, walkSpeed: 2.4, maxAngularSpeed: 2.25,
  rewardPerSurvivor: '1',
};
const roomThreatSolution: readonly RescueTimedStep[] = [
  { wheel: 1, degrees: -45 }, { wheel: 0, degrees: 180 }, { wait: 3 },
  { wheel: 1, degrees: 180 }, { wait: 8 },
];

function advance(puzzle: RescuePuzzle, seconds: number, dt = 1 / 60) {
  for (let left = seconds; left > 1e-8; left -= dt) puzzle.update(Math.min(left, dt));
}

function assertRescued(puzzle: RescuePuzzle) {
  assert.equal(puzzle.lost, 0);
  assert.equal(puzzle.rescued, puzzle.survivors.length);
  assert.equal(puzzle.reward.compareTo(rescueMaximumReward(puzzle.layout)), 0);
  assert.ok(puzzle.finished);
  assert.ok(puzzle.wheels.every(wheel => wheel.angularSpeed === 0));
}

for (const fps of [30, 60, 120]) for (const speed of [.7, 1.2, 2.25]) {
  test(`Seal & Handoff rescues both groups at ${fps} fps and ${speed} rad/s`, () => {
    const puzzle = new RescuePuzzle(rescueLayout(11));
    playTimedRescueSolution(puzzle, solution, 1 / fps, speed);
    assertRescued(puzzle);
  });
}

test('the mirrored quarantine path also rescues everyone without releasing a hazard', () => {
  const puzzle = new RescuePuzzle(rescueLayout(11));
  playTimedRescueSolution(puzzle, proof.mirrored as readonly RescueTimedStep[], 1 / 60, proof.speed);
  assertRescued(puzzle);
  assert.ok(puzzle.zombies.every(zombie => zombie.area === 'wheel' && zombie.motion === 'riding'));
});

for (const speed of [.7, 2.25]) {
  test(`safe states allow generous pauses at ${speed} rad/s`, () => {
    const puzzle = new RescuePuzzle(rescueLayout(11));
    advance(puzzle, 120);
    assert.equal(puzzle.lost, 0);
    assert.equal(puzzle.rescued, 0);
    assert.ok(puzzle.actors.every(actor => actor.area === 'wheel' && actor.motion === 'riding'));
    const unhurried = solution.map(step => 'wait' in step ? { wait: 60 } : step);
    playTimedRescueSolution(puzzle, unhurried, 1 / 60, speed);
    assertRescued(puzzle);
  });
}

for (const fps of [30, 60, 120]) for (const [name, steps] of Object.entries(proof.failures)) {
  test(`Seal & Handoff rejects ${name} at ${fps} fps`, () => {
    const puzzle = new RescuePuzzle(rescueLayout(11));
    playTimedRescueSolution(puzzle, steps as readonly RescueTimedStep[], 1 / fps, proof.speed);
    assert.ok(puzzle.lost > 0, 'The same traffic and encounter rules produce a real loss');
    assert.ok(puzzle.rescued < puzzle.survivors.length);
  });
}

test('the captured hazard changes which final half-turn is safe', () => {
  const puzzle = new RescuePuzzle(rescueLayout(11));
  playTimedRescueSolution(puzzle, solution.slice(0, 7));
  assert.equal(puzzle.rescued, 2, 'Only the first pair has reached safety');
  const captured = puzzle.zombies.find(zombie => zombie.area === 'wheel' && zombie.wheel === 1);
  assert.ok(captured, 'The intervening hazard has boarded the receiving door');
  assert.ok(puzzle.survivors.filter(person => person.state === 'walking')
    .every(person => person.area === 'wheel' && person.wheel === 0), 'The second pair is still contained in the source');

  playTimedRescueSolution(puzzle, solution.slice(7, 10));
  const remaining = puzzle.survivors.filter(person => person.state === 'walking');
  assert.equal(remaining.length, 2);
  assert.ok(remaining.every(person => person.area === 'wheel' && person.wheel === 1 && person.motion === 'riding'));
  assert.ok(remaining.every(person => person.pocket !== captured.pocket),
    'The quarter-turn exposes a clean receiving compartment while retaining the hazard');
  advance(puzzle, 60);
  assert.equal(puzzle.lost, 0, 'Separate compartments protect the second pair without a deadline');
  playTimedRescueSolution(puzzle, solution.slice(10));
  assertRescued(puzzle);
  assert.ok(puzzle.zombies.every(zombie => zombie.area === 'wheel'));

  const wrongDirection = new RescuePuzzle(rescueLayout(11));
  playTimedRescueSolution(wrongDirection, solution.slice(0, 10));
  playTimedRescueSolution(wrongDirection, [{ wheel: 1, degrees: 180 }, { wait: 8 }]);
  assert.equal(wrongDirection.rescued, 2);
  assert.ok(wrongDirection.lost > 0);
  assert.ok(wrongDirection.zombies.some(zombie => zombie.area === 'exit' && zombie.motion === 'attacking'),
    'The other half-turn releases the captured hazard into the exit before the second pair');
});

test('the room pursuer waits for entry, then keeps approaching after everyone boards', () => {
  const puzzle = new RescuePuzzle(roomThreatFixture), threat = puzzle.zombies[0];
  const waitingPosition = [threat.x, threat.z];
  advance(puzzle, 120);
  assert.equal(threat.motion, 'waiting');
  assert.deepEqual([threat.x, threat.z], waitingPosition);
  assert.equal(puzzle.lost, 0);
  assert.equal(puzzle.rescued, 0);

  playTimedRescueSolution(puzzle, roomThreatSolution.slice(0, 1));
  assert.equal(threat.motion, 'waiting', 'Preparing an empty receiver does not start pursuit');
  playTimedRescueSolution(puzzle, roomThreatSolution.slice(1, 2));
  assert.equal(threat.motion, 'walking');
  assert.ok(puzzle.survivors.some(person => person.area !== 'wheel' && person.room === threat.room));

  const boarded = () => puzzle.survivors.every(person => person.area === 'wheel'
    && person.wheel === 1 && person.motion === 'riding');
  for (let i = 0; i < 300 && !boarded(); i++) puzzle.update(1 / 60);
  assert.ok(boarded(), 'The real corridor delivers the complete group into the receiver');
  assert.equal(threat.motion, 'walking');
  const previousPosition = [threat.x, threat.z];
  advance(puzzle, .5);
  assert.ok(Math.hypot(threat.x - previousPosition[0], threat.z - previousPosition[1]) > .1,
    'Pursuit stays latched even though no person remains in the room');
  assert.notEqual(threat.motion, 'waiting');

  const paused = JSON.stringify({ actors: puzzle.actors, angles: puzzle.wheels.map(wheel => wheel.angle) });
  for (let i = 0; i < 120; i++) puzzle.update(0);
  assert.equal(JSON.stringify({ actors: puzzle.actors, angles: puzzle.wheels.map(wheel => wheel.angle) }), paused);

  playTimedRescueSolution(puzzle, roomThreatSolution.slice(3));
  assertRescued(puzzle);
});

test('authored initial angles rotate every preloaded passenger without changing its compartment', () => {
  const original = new RescuePuzzle(rescueLayout(11));
  const layout = structuredClone(rescueLayout(11)), angle = Math.PI / 3;
  const delta = angle - original.wheels[0].angle;
  layout.wheels[0].initialAngle = angle;
  const rotated = new RescuePuzzle(layout), [cx, cz] = layout.wheels[0].center;
  assert.equal(rotated.wheels[0].angle, angle);
  assert.equal(rotated.wheels[0].previousAngle, angle);
  for (let i = 0; i < original.actors.length; i++) {
    const before = original.actors[i], after = rotated.actors[i];
    if (before.wheel !== 0 || before.area !== 'wheel') continue;
    const x = before.x - cx, z = before.z - cz;
    assert.equal(after.wheel, before.wheel);
    assert.equal(after.pocket, before.pocket);
    assert.equal(after.radial, before.radial);
    assert.equal(after.across, before.across);
    assert.ok(Math.abs(after.x - (cx + x * Math.cos(delta) - z * Math.sin(delta))) < 1e-9);
    assert.ok(Math.abs(after.z - (cz + x * Math.sin(delta) + z * Math.cos(delta))) < 1e-9);
  }
});

test('authored wheel angles reject nonfinite values', () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    const layout = structuredClone(rescueLayout(11));
    layout.wheels[1].initialAngle = value;
    assert.throws(() => validateRescueLayout(layout), /Invalid revolving rescue layout/);
  }
});

test('room pursuers require a real holding room, finite in-room spawn and bounded whole count', () => {
  const base = roomThreatFixture, group = base.roomThreats![0];
  const invalid = [
    { ...group, room: -1 }, { ...group, room: base.rooms.length }, { ...group, room: .5 },
    { ...group, spawn: [NaN, 0] }, { ...group, spawn: [0] }, { ...group, spawn: [1000, 1000] },
    { ...group, count: 0 }, { ...group, count: base.capacity + 1 }, { ...group, count: 1.5 },
  ];
  for (const threat of invalid) {
    const layout = structuredClone(base);
    layout.roomThreats = [threat];
    assert.throws(() => validateRescueLayout(layout), /Invalid revolving rescue layout/);
  }
  const wrongRoom = structuredClone(base);
  wrongRoom.rooms[group.room].kind = 'people';
  assert.throws(() => validateRescueLayout(wrongRoom), /Invalid revolving rescue layout/);
});
