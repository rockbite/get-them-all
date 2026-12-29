import assert from 'node:assert/strict';
import test from 'node:test';
import proofs from '../../tools/puzzles/solutions.json';
import { RescueEnergy } from '../../src/game/minigame/RescueEnergy';
import { energyDemoCharge, RescueEnergyDemo } from '../../src/game/minigame/RescueEnergyDemo';
import { rescueLayout, rescueLayouts, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  writes = 0;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.writes++; this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

const quarter = Math.PI / 2, dt = 1 / 60;
const level = rescueLayout(31), proof = proofs.find(row => row.id === 31)!;

function settle(puzzle: RescuePuzzle, seconds: number) {
  for (let i = 0; i < seconds / dt && !puzzle.finished; i++) puzzle.update(dt);
}
/** Turns like a finger does; stops where the door stops. */
function turn(puzzle: RescuePuzzle, wheel: number, radians: number) {
  if (!puzzle.beginDrag(wheel)) return false;
  const target = puzzle.wheels[wheel].angle + radians;
  for (let i = 0; i < 1200 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-7 && puzzle.heldWheel === wheel; i++) {
    const left = target - puzzle.wheels[wheel].angle;
    puzzle.drag(Math.sign(left) * Math.min(1.5 * dt, Math.abs(left)) * puzzle.crank.gearRatio, dt); puzzle.update(dt);
  }
  puzzle.endDrag();
  return true;
}

test('energy pays for the angle turned, in either direction, and shows whole units', () => {
  const energy = new RescueEnergy(3);
  assert.equal(energy.units, 3);
  assert.equal(energy.spend(quarter / 2), quarter / 2);
  assert.equal(energy.remaining, 2.5); assert.equal(energy.units, 3);
  assert.equal(energy.spend(-quarter / 2), -quarter / 2, 'turning back costs the same again');
  assert.equal(energy.units, 2);
  assert.ok(Math.abs(energy.spend(-quarter * 5) + quarter * 2) < 1e-9, 'a door goes only as far as the charge takes it');
  assert.equal(energy.empty, true); assert.equal(energy.units, 0);
  assert.equal(Math.abs(energy.spend(quarter)), 0);
});

test('only levels 31 to 36 have an energy budget, and a budget must be a positive whole number', () => {
  for (const layout of rescueLayouts) assert.equal(!!new RescuePuzzle(layout).energy, layout.id >= 31 && layout.id <= 36, `Puzzle ${layout.id}`);
  for (const energy of [0, -1, 1.5, NaN]) assert.throws(() => validateRescueLayout({ ...level, energy }));
});

test('the stored solution rescues everyone with two energy to spare', () => {
  const puzzle = new RescuePuzzle(level);
  settle(puzzle, 2);
  for (const [wheel, direction] of proof.solution) { assert.ok(turn(puzzle, wheel, direction * quarter)); settle(puzzle, 4); }
  assert.equal(puzzle.rescued, 16); assert.equal(puzzle.lost, 0); assert.equal(puzzle.stranded, false);
  assert.ok(Math.abs(puzzle.energy!.remaining - (level.energy! - proof.solution.length)) < 1e-6);
  assert.equal(puzzle.energy!.units, 2);
});

test('every energy level leaves two units after its best known plan', () => {
  for (const { id, solution } of proofs.filter(row => row.id >= 31 && row.id <= 36)) {
    const puzzle = new RescuePuzzle(rescueLayout(id));
    settle(puzzle, 1);
    for (const [wheel, direction] of solution) { assert.ok(turn(puzzle, wheel, direction * quarter), `Puzzle ${id}`); settle(puzzle, 3); }
    settle(puzzle, 4);
    assert.equal(puzzle.rescued, puzzle.survivors.length, `Puzzle ${id}`);
    assert.equal(puzzle.energy!.units, 2, `Puzzle ${id}`);
  }
});

test('spending the last unit on the last rescue still counts as a win', () => {
  const puzzle = new RescuePuzzle({ ...level, energy: proof.solution.length });
  settle(puzzle, 2);
  for (const [wheel, direction] of proof.solution) { turn(puzzle, wheel, direction * quarter); settle(puzzle, 4); }
  assert.equal(puzzle.rescued, 16); assert.equal(puzzle.stranded, false);
});

test('wasted turns stop every door and strand the people left inside', () => {
  const puzzle = new RescuePuzzle(level);
  settle(puzzle, 2);
  // The last door is empty: rocking it back and forth endangers no one and only burns energy.
  for (let i = 0; i < level.energy!; i++) assert.ok(turn(puzzle, 3, i % 2 ? -quarter : quarter));
  assert.equal(puzzle.energy!.empty, true);
  for (let wheel = 0; wheel < puzzle.wheels.length; wheel++) assert.equal(puzzle.beginDrag(wheel), false);
  const angles = puzzle.wheels.map(wheel => wheel.angle);
  assert.equal(puzzle.stranded, false, 'a short pause lets people already on their way get out');
  settle(puzzle, 11);
  assert.equal(puzzle.stranded, true); assert.equal(puzzle.finished, false); assert.equal(puzzle.lost, 0);
  assert.deepEqual(puzzle.wheels.map(wheel => wheel.angle), angles);
});

test('the charge runs out in the middle of a drag and the door slips from the hand', () => {
  const puzzle = new RescuePuzzle({ ...level, energy: 1 });
  settle(puzzle, 2);
  turn(puzzle, 3, quarter * 3);
  assert.ok(Math.abs(Math.abs(puzzle.wheels[3].angle) - quarter) < 1e-6);
  assert.equal(puzzle.heldWheel, -1);
});

test('the introduction spends one unit per quarter turn, moves two pairs in two turns and can play again', () => {
  const demo = new RescueEnergyDemo();
  assert.equal(demo.remaining, energyDemoCharge);
  for (let i = 0; i < 1000 && !demo.complete; i++) demo.update(dt);
  assert.ok(Math.abs(demo.remaining - (energyDemoCharge - 2)) < 1e-6);
  assert.ok(demo.actors.every(person => person.z > 3), 'everyone stands in the exit');
  demo.reset(); assert.equal(demo.time, 0); assert.equal(demo.remaining, energyDemoCharge);
  for (let i = 0; i < 1000 && !demo.complete; i++) demo.update(dt, true);
  assert.ok(demo.actors.every(person => person.z > 3), 'reduced motion ends on the same picture');
});

test('the save remembers the energy introduction once, and older saves still load', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  assert.equal(save.needsEnergyIntro, true);
  save.recordRescueIntro();
  assert.equal('energyIntroSeen' in JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.tutorials, false);
  save.recordEnergyIntro();
  const writes = storage.writes; save.recordEnergyIntro(); assert.equal(storage.writes, writes);
  assert.equal(new RescueSave(storage).needsEnergyIntro, false);
  save.resetEnergyIntro(); assert.equal(new RescueSave(storage).needsEnergyIntro, true);
  const broken = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!); broken.data.tutorials.energyIntroSeen = 'yes';
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(broken));
  assert.throws(() => new RescueSave(storage), /tutorial progress/);
});
