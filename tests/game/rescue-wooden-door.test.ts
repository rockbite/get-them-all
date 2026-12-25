import assert from 'node:assert/strict';
import test from 'node:test';
import { rescueLayout, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle, rescueTimerDelay } from '../../src/game/minigame/RescuePuzzle';
import { rescueWallPaths } from '../../src/game/minigame/RescueWallPaths';
import { RescueWoodenDoorDemo, woodenDoorDemoZ } from '../../src/game/minigame/RescueWoodenDoorDemo';
import { referenceSettings } from '../../src/game/settings';
import { replaySolution } from '../../tools/puzzles/replay';
import proofs from '../../tools/puzzles/solutions.json';

const proof = proofs.find(item => item.id === 11)!;
const wait = (puzzle: RescuePuzzle, seconds: number, dt = 1 / 60) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) puzzle.update(dt);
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

test('the wooden door starts one second into an untouched attempt and breaks after its authored seconds at any frame rate', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) for (const seconds of [10, 4]) {
    const layout = structuredClone(rescueLayout(11));
    layout.rooms[0].woodenDoor!.seconds = seconds;
    const puzzle = new RescuePuzzle(layout), [door] = puzzle.woodenDoors;
    wait(puzzle, rescueTimerDelay, dt);
    assert.equal(door.remaining, seconds, 'the first second is free');
    assert.equal(puzzle.lost, 0);
    let elapsed = 0;
    while (!door.broken) { puzzle.update(dt); elapsed += dt; assert.ok(elapsed < seconds + .1); }
    assert.ok(Math.abs(elapsed - seconds) <= dt * 1.5);
    assert.equal(puzzle.moveCount, 0, 'nobody touched a door');
  }
});

test('touching any door starts the timers at once, before it turns, and a new attempt waits again', () => {
  const puzzle = new RescuePuzzle(rescueLayout(11)), [door] = puzzle.woodenDoors;
  wait(puzzle, .2);
  assert.equal(door.age, 0);
  assert.ok(puzzle.beginDrag(2)); wait(puzzle, .5);
  assert.equal(puzzle.moveCount, 0);
  assert.ok(Math.abs(door.age - .5) < .02);
  puzzle.endDrag(); wait(puzzle, .5);
  assert.ok(Math.abs(door.age - 1) < .03, 'letting go does not stop them');
  const replayed = new RescuePuzzle(rescueLayout(11));
  wait(replayed, .9);
  assert.equal(replayed.woodenDoors[0].age, 0);
});

test('zombies stay in their den until the break, then reach a survivor who was left behind', () => {
  const puzzle = new RescuePuzzle(rescueLayout(11)), [door] = puzzle.woodenDoors, { den } = puzzle.layout.rooms[0].woodenDoor!;
  turn(puzzle, 0, -1);
  while (!door.broken) {
    for (const zombie of door.zombies) assert.ok(zombie.area === 'den' && zombie.z > den[1] && zombie.z < den[3]);
    assert.equal(puzzle.lost, 0);
    puzzle.update(1 / 60);
  }
  wait(puzzle, 8);
  assert.ok(puzzle.lost > 0, 'the group still facing the room is caught');
});

test('after an early evacuation the invaders follow the arrows into the open compartment', () => {
  const puzzle = new RescuePuzzle(rescueLayout(11)), [door] = puzzle.woodenDoors;
  turn(puzzle, 0, -1); wait(puzzle, 2); turn(puzzle, 0, -1); wait(puzzle, 20);
  assert.ok(door.broken);
  assert.equal(puzzle.lost, 0);
  assert.ok(door.zombies.every(zombie => zombie.area === 'wheel' && zombie.wheel === 0));
});

test('level 11 is a full rescue at different frame rates, and its order matters', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) for (const settle of [2, 3, 5])
    assert.ok(replaySolution(rescueLayout(11), proof.solution, dt, settle).passed, `${dt} ${settle}`);
  assert.ok(replaySolution(rescueLayout(11), proof.solution, 1 / 60, 12).lost > 0, 'dawdling lets the zombies in');
});

/** Break times of the levels that don't use two 10-second doors. */
const woodenSeconds: Record<number, number[]> = { 14: [20, 10], 16: [10, 10, 20], 18: [20, 10], 20: [20, 10] };

test('levels 12 to 20 are full rescues at different paces with their wooden doors, and waiting loses', () => {
  for (const id of [12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    const layout = rescueLayout(id), { solution } = proofs.find(item => item.id === id)!;
    assert.deepEqual(new RescuePuzzle(layout).woodenDoors.map(door => door.seconds), woodenSeconds[id] ?? [10, 10]);
    assert.ok(layout.rooms.every(room => !room.glassDoor));
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) for (const settle of [1.5, 3])
      assert.ok(replaySolution(layout, solution, dt, settle).passed, `${id} ${dt} ${settle}`);
    assert.ok(replaySolution(layout, solution, 1 / 60, 12).lost > 0, 'dawdling lets the zombies in');
  }
  const early = new RescuePuzzle(rescueLayout(12));
  turn(early, 0, -1); wait(early, 14);
  assert.ok(early.woodenDoors.every(door => door.broken));
  assert.ok(early.lost > 0, 'the group behind the second door is caught');
});

test('den and room share one outer wall, and malformed doors are rejected', () => {
  const layout = rescueLayout(11), paths = rescueWallPaths(layout, referenceSettings);
  assert.equal(paths.filter(path => !path.closed).length, 1, 'only the finish has open wall ends');
  for (const change of [{ seconds: 0 }, { seconds: NaN }, { count: 5 }, { count: 0 }, { den: [0, 0, 1, 1] }]) {
    const invalid = structuredClone(layout);
    Object.assign(invalid.rooms[0].woodenDoor!, change);
    assert.throws(() => validateRescueLayout(invalid), /Invalid rescue wooden door/);
  }
});

test('the door lesson swings the people out just before the planks break, with and without reduced motion', () => {
  for (const reduced of [false, true]) {
    const demo = new RescueWoodenDoorDemo(), order: string[] = [];
    const note = (step: string) => { if (!order.includes(step)) order.push(step); };
    const people = demo.actors.filter(actor => !actor.zombie), zombies = demo.actors.filter(actor => actor.zombie);
    while (!demo.complete) {
      demo.update(1 / 60, reduced);
      for (const actor of demo.actors) {
        assert.ok(actor.phase >= 0 && actor.phase < Math.PI * 2);
        assert.notEqual(actor.motion, 'bitten'); assert.equal(actor.fade, 1);
      }
      if (!demo.door.broken) assert.ok(zombies.every(zombie => zombie.z < woodenDoorDemoZ - .5));
      if (zombies[0].motion === 'pounding') note('pounding');
      if (demo.angle > 0) note('swing');
      if (demo.door.broken) {
        note('broken');
        // The blades already stand between the two groups.
        assert.ok(demo.angle > Math.PI / 2);
        assert.ok(Math.min(...people.map(person => person.z)) > Math.max(...zombies.map(zombie => zombie.z)));
      }
      if (people.every(person => person.z > 3.2)) note('rescued');
    }
    assert.deepEqual(order, ['pounding', 'swing', 'broken', 'rescued']);
    demo.reset();
    assert.equal(demo.door.broken, false); assert.equal(demo.angle, 0);
  }
});
