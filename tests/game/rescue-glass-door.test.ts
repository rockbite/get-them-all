import assert from 'node:assert/strict';
import test from 'node:test';
import catalog from '../../src/game/data/minigames.json';
import solutions from '../../tools/puzzles/solutions.json';
import { glassDoorTrial } from '../../src/debug/glassDoorTrial';
import { validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { rescueGlassCloseDelay } from '../../src/game/minigame/RescueGlassDoor';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { replaySolution } from '../../tools/puzzles/replay';
import level from './fixtures/glass-door-level.json';

const wait = (puzzle: RescuePuzzle, seconds: number, dt = 1 / 60, check?: () => void) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) { puzzle.update(dt); check?.(); }
};
function turn(puzzle: RescuePuzzle, wheel: number, direction: number, dt = 1 / 60) {
  const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
  assert.ok(puzzle.beginDrag(wheel));
  for (let i = 0; i < 400 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
    const rest = target - puzzle.wheels[wheel].angle;
    puzzle.drag(Math.sign(rest) * Math.min(2 * dt, Math.abs(rest)) * puzzle.crank.gearRatio, dt); puzzle.update(dt);
  }
  puzzle.endDrag();
}

test('zombies slide the glass door open and walk through it unaided', () => {
  const puzzle = new RescuePuzzle(glassDoorTrial), [door] = puzzle.glassDoors;
  turn(puzzle, 0, 1);
  let slid = 0;
  wait(puzzle, 6, 1 / 60, () => { slid = Math.max(slid, door.slide); });
  assert.equal(slid, 1);
  assert.equal(puzzle.zombies.filter(zombie => zombie.area === 'wheel' && zombie.wheel === 1).length, 4);
  assert.equal(door.slide, 0, 'the panes close behind them');
  assert.equal(door.opened, false);
});

test('the glass holds the whole crowd, even while zombies wait past it, until the player opens it', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const puzzle = new RescuePuzzle(glassDoorTrial), [door] = puzzle.glassDoors;
    turn(puzzle, 0, 1, dt); wait(puzzle, 6, dt);
    turn(puzzle, 0, 1, dt);
    wait(puzzle, 20, dt, () => {
      for (const person of puzzle.survivors) if (person.area === 'holding') assert.ok(door.before(person.x, person.z) > .2);
    });
    assert.ok(puzzle.survivors.every(person => person.area === 'holding' && person.motion === 'queue' && !person.moving));
    assert.equal(puzzle.lost, 0);
    turn(puzzle, 1, 1, dt); wait(puzzle, 3, dt);
    assert.ok(puzzle.survivors.every(person => person.area === 'holding'), 'an empty door ahead changes nothing');

    const moves = puzzle.moveCount;
    assert.ok(puzzle.openGlassDoor(0));
    assert.equal(puzzle.openGlassDoor(0), false);
    assert.equal(puzzle.moveCount, moves + 1);
    wait(puzzle, 6, dt);
    assert.ok(puzzle.survivors.every(person => person.area === 'wheel' && person.wheel === 1));
    assert.equal(door.opened, false); assert.equal(door.slide, 0, 'it closes behind them');
    turn(puzzle, 1, -1, dt); turn(puzzle, 1, -1, dt); wait(puzzle, 6, dt);
    assert.equal(puzzle.rescued, 4);
    assert.equal(puzzle.lost, 0);
  }
});

test('an opened glass door closes one second after the last person passes, and can be opened again', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const puzzle = new RescuePuzzle(glassDoorTrial), [door] = puzzle.glassDoors;
    // Nobody is there yet: it closes after the same second.
    assert.ok(puzzle.openGlassDoor(0));
    wait(puzzle, rescueGlassCloseDelay - .1, dt); assert.equal(door.opened, true);
    wait(puzzle, .2, dt); assert.equal(door.opened, false);
    wait(puzzle, .4, dt); assert.equal(door.slide, 0);

    turn(puzzle, 0, 1, dt); wait(puzzle, 6, dt); turn(puzzle, 0, 1, dt); wait(puzzle, 6, dt);
    turn(puzzle, 1, 1, dt); wait(puzzle, 3, dt);
    assert.ok(puzzle.openGlassDoor(0), 'it opens again');
    let quiet = 0;
    wait(puzzle, 8, dt, () => {
      const passing = puzzle.survivors.some(person => person.area !== 'wheel' && person.moving && Math.abs(door.before(person.x, person.z)) < 1.4);
      quiet = passing ? 0 : quiet + dt;
      if (door.slide < 1) for (const person of puzzle.survivors) if (person.area === 'holding' && !door.opened && quiet)
        assert.ok(Math.abs(door.before(person.x, person.z)) > .3, 'the panes never close on anyone');
      if (passing) assert.ok(door.opened, 'it waits for the whole group');
    });
    assert.ok(puzzle.survivors.every(person => person.area === 'wheel'));
    assert.equal(door.opened, false); assert.equal(puzzle.lost, 0);
  }
});

test('the glass door works across corridors in every direction', () => {
  for (const port of [1, 3]) {
    const side = port === 1 ? 1 : -1, near = 2.31, far = 8;
    const floor = side > 0 ? [near, -.95, far, .95] : [-far, -.95, -near, .95];
    const puzzle = new RescuePuzzle({ ...glassDoorTrial, wheelPassengers: undefined, bounds: [-9, -3, 9, 8],
      wheels: [{ center: [0, 0], radius: 2.5, ports: [port, 2].sort(), nextRoom: -1, outlets: [{ port: 2, room: -1 }] }],
      rooms: [{ kind: 'people', floor: [floor], wheel: 0, port, spawn: [side * 6.3, 0], count: 4, columns: 2, glassDoor: { distance: 4.6 } }] });
    wait(puzzle, 6);
    assert.ok(puzzle.survivors.every(person => person.area === 'people' && Math.abs(person.x) > 4.8));
    puzzle.openGlassDoor(0); wait(puzzle, 6);
    assert.ok(puzzle.survivors.every(person => person.area === 'wheel'));
  }
});

test('the two-door layout kept for a later level is a full rescue, and needs its glass doors', () => {
  const layout = level.layout as RescueLayout, { solution } = level;
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) for (const settle of [2, 5])
    assert.ok(replaySolution(layout, solution, dt, settle).passed, `${dt} ${settle}`);
  assert.ok(replaySolution(layout, [[-1, 0]]).lost > 0, 'opening the first door at once feeds the zombies');
  const open = structuredClone(layout);
  for (const room of open.rooms) delete room.glassDoor;
  assert.ok(replaySolution(open, solution.filter(([wheel]) => wheel !== -1)).lost > 0, 'the glass is what keeps the crowd safe');
});

test('level 27 is the first level with a glass door, and tapping it too early loses', () => {
  const rescue = catalog.rescue as unknown as RescueLayout[];
  assert.equal(rescue.find(layout => layout.rooms.some(room => room.glassDoor))?.id, 27);
  const layout = rescue.find(({ id }) => id === 27)!, { solution } = solutions.find(({ id }) => id === 27)!;
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) for (const settle of [1, 2, 5])
    assert.ok(replaySolution(layout, solution, dt, settle).passed, `${dt} ${settle}`);
  assert.ok(replaySolution(layout, [[-1, 0]]).lost > 0, 'the zombies behind the glass are still there');
  const closed = replaySolution(layout, solution.filter(([wheel]) => wheel !== -1));
  assert.ok(!closed.passed, 'the people behind the glass need the tap');
  const taps = solution.flatMap(([wheel], i) => wheel === -1 ? [i] : []);
  assert.equal(taps.length, 2);
  assert.ok(!replaySolution(layout, solution.filter((_, i) => i !== taps[1])).passed, 'it closed behind the first group, so the second needs its own tap');
  const open = structuredClone(layout);
  for (const room of open.rooms) delete room.glassDoor;
  assert.ok(replaySolution(open, solution.filter(([wheel]) => wheel !== -1)).lost > 0, 'the glass is what keeps the crowd safe');
});

test('misplaced glass doors are rejected', () => {
  for (const distance of [NaN, 2, 3, 7.5, 40]) {
    const invalid = structuredClone(glassDoorTrial);
    invalid.rooms[1].glassDoor!.distance = distance;
    assert.throws(() => validateRescueLayout(invalid), /Invalid rescue glass door/, String(distance));
  }
});
