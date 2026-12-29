import assert from 'node:assert/strict';
import test from 'node:test';
import proofs from '../../tools/puzzles/solutions.json';
import { rescueLayout, rescueLayouts, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { RescueRust, rescueWaysOut } from '../../src/game/minigame/RescueRust';
import { RescueRustDemo, rustBeats } from '../../src/game/minigame/RescueRustDemo';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

const quarter = Math.PI / 2, dt = 1 / 60, degree = Math.PI / 180;
const level = rescueLayout(37);

function settle(puzzle: RescuePuzzle, seconds: number) {
  for (let i = 0; i < seconds / dt && !puzzle.finished && !puzzle.stranded; i++) puzzle.update(dt);
}
/** Turns like a finger does; gives up when the door has slipped away and stopped. */
function turn(puzzle: RescuePuzzle, wheel: number, radians: number) {
  if (!puzzle.beginDrag(wheel)) return false;
  const door = puzzle.wheels[wheel], target = door.angle + radians;
  for (let i = 0; i < 1200 && Math.abs(target - door.angle) > 1e-7 && !door.rust?.jammed; i++) {
    const left = target - door.angle;
    puzzle.drag(Math.sign(left) * Math.min(1.5 * dt, Math.abs(left)) * puzzle.crank.gearRatio, dt); puzzle.update(dt);
  }
  puzzle.endDrag();
  return true;
}

test('a turn counts past halfway, in either direction, and small wobbles are free', () => {
  const rust = new RescueRust(3);
  let angle = 0;
  const pull = (degrees: number) => { for (let i = 0; i < 20; i++) angle = rust.advance(angle, degrees * degree / 20, dt); };
  pull(40); pull(-80); pull(40);
  assert.equal(rust.remaining, 3, 'rocking the door without opening the next pocket costs nothing');
  pull(90); assert.equal(rust.remaining, 2);
  pull(-90); assert.equal(rust.remaining, 1, 'turning back costs the same again');
  assert.equal(rust.stop, 0); assert.equal(rust.jammed, false);
});

test('the last turn finishes by itself and the door jams exactly at a stop', () => {
  const rust = new RescueRust(1);
  let angle = rust.advance(0, 48 * degree, dt);
  assert.equal(rust.seizing, true);
  for (let i = 0; i < 120; i++) angle = rust.advance(angle, 0, dt);
  assert.equal(angle, quarter); assert.equal(rust.jammed, true); assert.equal(rust.seizing, false);
  assert.equal(rust.advance(angle, -1, dt), quarter);
});

test('only levels 37 to 40 have rusty doors, and a rust count must be a positive whole number without an energy budget', () => {
  for (const layout of rescueLayouts) assert.equal(layout.wheels.some(wheel => wheel.rust), layout.id >= 37, `Puzzle ${layout.id}`);
  assert.deepEqual(level.wheels.map(wheel => wheel.rust), [3, 3, undefined, 3, undefined]);
  for (const rust of [0, -1, 1.5, NaN])
    assert.throws(() => validateRescueLayout({ ...level, wheels: level.wheels.map(wheel => ({ ...wheel, rust })) }));
  assert.throws(() => validateRescueLayout({ ...level, energy: 20 }));
});

test('the stored solutions rescue everyone, turn every door and never cut anyone off', () => {
  for (const { id, solution } of proofs.filter(row => row.id >= 37)) {
    const puzzle = new RescuePuzzle(rescueLayout(id));
    settle(puzzle, 1);
    for (const [wheel, direction] of solution) {
      assert.ok(turn(puzzle, wheel, direction * quarter), `Puzzle ${id}`); settle(puzzle, 3);
      assert.equal(puzzle.trapped, 0, `Puzzle ${id}`);
    }
    settle(puzzle, 4);
    assert.equal(puzzle.rescued, 16, `Puzzle ${id}`); assert.equal(puzzle.lost, 0); assert.equal(puzzle.stranded, false);
    assert.equal(new Set(solution.map(([wheel]) => wheel)).size, puzzle.wheels.length, `Puzzle ${id}`);
  }
});

test('a jammed door slips from the hand, ignores further drags and leaves the others free', () => {
  const puzzle = new RescuePuzzle(level);
  settle(puzzle, 1);
  // Door 1 is empty at the start, so nobody is hurt.
  assert.ok(turn(puzzle, 1, quarter * 5));
  assert.equal(puzzle.heldWheel, -1);
  assert.ok(Math.abs(puzzle.wheels[1].angle - quarter * 3) < 1e-9);
  assert.equal(puzzle.beginDrag(1), false);
  assert.equal(puzzle.beginDrag(2), true);
  puzzle.endDrag();
  assert.equal(puzzle.lost, 0);
  assert.equal(puzzle.trapped, 4, 'the group behind the jammed door is cut off');
  settle(puzzle, 15);
  assert.equal(puzzle.stranded, false, 'the others can still be saved, so the attempt goes on');
});

test('the attempt ends once every way out is rusted shut', () => {
  const puzzle = new RescuePuzzle(level);
  settle(puzzle, 1);
  for (const wheel of [1, 0, 3]) { turn(puzzle, wheel, quarter * 3); settle(puzzle, 2); }
  for (let i = 0; i < 4; i++) { turn(puzzle, 4, -quarter); settle(puzzle, 2); }
  settle(puzzle, 12);
  assert.equal(puzzle.stranded, true); assert.equal(puzzle.finished, false);
  assert.equal(puzzle.rescued + puzzle.lost + puzzle.trapped, puzzle.survivors.length);
});

test('ways out shrink with the turns a door has left', () => {
  const rust = level.wheels.map(wheel => wheel.rust ? new RescueRust(wheel.rust) : undefined);
  assert.equal(rescueWaysOut(level, rust)[1][1], true);
  rust[1]!.remaining = 1;
  assert.equal(rescueWaysOut(level, rust)[1][1], false, 'from the east mouth to the west one takes two turns');
  assert.equal(rescueWaysOut(level, rust)[1][0], true);
  assert.equal(rescueWaysOut(level, rust)[2][0], false, 'the door behind it is cut off as well');
});

test('the introduction saves a pair with each turn, jams, shows a useless pull and can play again', () => {
  const demo = new RescueRustDemo();
  assert.equal(demo.remaining, 3); assert.equal(demo.jammed, false);
  let shaken = 0;
  for (let i = 0; i < 1000 && !demo.complete; i++) { demo.update(dt); if (demo.time > rustBeats.tug) shaken = Math.max(shaken, Math.abs(demo.angle - quarter * 3)); }
  assert.equal(demo.remaining, 0); assert.equal(demo.jammed, true);
  assert.ok(shaken > .01 && shaken < .06); assert.ok(Math.abs(demo.angle - quarter * 3) < 1e-9);
  assert.equal(demo.actors.length, 6); assert.ok(demo.actors.every(person => person.z > 3), 'everyone stands in the exit');
  demo.reset(); assert.equal(demo.remaining, 3);
  for (let i = 0; i < 1000 && !demo.complete; i++) demo.update(dt, true);
  assert.ok(demo.jammed && demo.actors.every(person => person.z > 3), 'reduced motion ends on the same picture');
});

test('the save remembers the rusty door introduction apart from the energy one', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  assert.equal(save.needsRustIntro, true);
  save.recordRustIntro();
  const loaded = new RescueSave(storage);
  assert.equal(loaded.needsRustIntro, false); assert.equal(loaded.needsEnergyIntro, true);
  loaded.resetRustIntro(); assert.equal(new RescueSave(storage).needsRustIntro, true);
  const broken = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!); broken.data.tutorials.rustIntroSeen = 'yes';
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(broken));
  assert.throws(() => new RescueSave(storage), /tutorial progress/);
});
