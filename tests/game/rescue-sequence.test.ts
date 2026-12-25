import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayout, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { rescueWallPaths } from '../../src/game/minigame/RescueWallPaths';
import { rescueWallGeometry } from '../../src/game/minigame/RescueWallGeometry';
import { rescueFlowPaths } from '../../src/game/minigame/RescueFlowPaths';
import { referenceSettings } from '../../src/game/settings';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';
import { registerRescueCheats } from '../../src/debug/RescueCheats';

type Move = readonly [number, number];
// Stage the upper group, clear the middle door, then reuse the loop before the last rescue.
const solution: readonly Move[] = [[0, -1], [1, -1], [1, -1], [0, -1], [2, -1],
  [2, -1], [1, -1], [2, 1], [1, -1], [2, -1]];
const wait = (puzzle: RescuePuzzle, dt: number, seconds = 8) => {
  for (let i = 0; i < Math.ceil(seconds / dt); i++) puzzle.update(dt);
};
function turn(puzzle: RescuePuzzle, [wheel, quarters]: Move, dt: number, speed = 1.2) {
  const target = puzzle.wheels[wheel].angle + quarters * Math.PI / 2;
  assert.ok(puzzle.beginDrag(wheel));
  for (let i = 0; i < 30 / dt && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-7 && !puzzle.finished; i++) {
    const delta = Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(speed * dt, Math.abs(target - puzzle.wheels[wheel].angle));
    puzzle.drag(delta * puzzle.crank.gearRatio, dt); puzzle.update(dt);
  }
  puzzle.endDrag(); wait(puzzle, dt);
}
function play(moves: readonly Move[], dt = 1 / 60) {
  const puzzle = new RescuePuzzle(rescueLayout(4));
  wait(puzzle, dt);
  for (const move of moves) { if (puzzle.finished) break; turn(puzzle, move, dt); }
  return puzzle;
}

test('the sequence puzzle rescues all twelve people using the real drag, traffic and collision simulation', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const puzzle = play(solution, dt);
    assert.equal(puzzle.lost, 0);
    assert.equal(puzzle.rescued, 12);
    assert.equal(puzzle.reward.compareTo(new BigNumber('12')), 0);
    assert.equal(puzzle.finished, true);
    assert.ok(puzzle.wheels.every(wheel => wheel.angularSpeed === 0));
  }
});

test('the same turns in a different order send the upper survivors into the occupied middle door', () => {
  const reordered = [...solution];
  [reordered[0], reordered[4]] = [reordered[4], reordered[0]];
  assert.deepEqual([...reordered].sort(), [...solution].sort());
  const puzzle = play(reordered);
  assert.ok(puzzle.lost > 0);
  assert.ok(puzzle.rescued < 12);
});

test('both colors leave an upward-facing pocket along exactly the same marked path, even with north entry history', () => {
  const variants = (['people', 'zombies'] as const).map(kind => {
    const layout = structuredClone(rescueLayout(4));
    for (const room of layout.rooms) { room.count = 0; room.wheelCount = 0; }
    layout.rooms[0].count = 1; // Keep the puzzle active while testing either passenger color.
    layout.rooms[3].kind = kind; layout.rooms[3].count = layout.rooms[3].wheelCount = 4;
    const puzzle = new RescuePuzzle(layout);
    for (const actor of puzzle.actors.slice(1)) {
      actor.pocket = actor.port = 0;
      actor.x = Math.sin(actor.across) * actor.radial;
      actor.z = -Math.cos(actor.across) * actor.radial;
    }
    return puzzle;
  });
  for (let i = 0; i < 8 * 60; i++) {
    for (const puzzle of variants) puzzle.update(1 / 60);
    for (let j = 1; j < 5; j++) {
      const a = variants[0].actors[j], b = variants[1].actors[j];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-8);
      assert.equal(a.motion, b.motion); assert.equal(a.room, b.room);
    }
  }
  for (const puzzle of variants) assert.ok(puzzle.actors.slice(1).every(actor =>
    actor.area === 'wheel' && actor.wheel === 1 && actor.port === 1));
});

test('fast clockwise shortcuts still have consequences, independent of campaign upgrades', () => {
  for (const dt of [1 / 30, 1 / 60]) for (const speed of [.7, 1.2, 1000]) {
    const puzzle = new RescuePuzzle(rescueLayout(4), { gearRatio: 5, rating: 1000 });
    wait(puzzle, dt); turn(puzzle, [2, 1], dt, speed);
    assert.ok(puzzle.lost > 0);
    assert.equal(puzzle.rescued, 0);
    assert.ok(puzzle.wheels.every(wheel => wheel.angularSpeed === 0));
  }
});

test('parking zombies in the middle door does not free its remaining survivors', () => {
  const puzzle = play(solution.slice(0, 6));
  assert.equal(puzzle.rescued, 8); assert.equal(puzzle.lost, 0);
  for (const move of [[2, -2], [2, 2], [2, -4]] as const) turn(puzzle, move, 1 / 60);
  assert.equal(puzzle.rescued, 8); assert.equal(puzzle.lost, 0);
  assert.ok(puzzle.survivors.slice(0, 4).every(actor => actor.wheel === 1));
});

test('puzzle 4 has a closed loop, connected wall mouths, and a console command', () => {
  const layout = rescueLayout(4);
  validateRescueLayout(layout);
  const paths = rescueWallPaths(layout, referenceSettings);
  assert.equal(paths.filter(path => !path.closed).length, 1, 'Only the finish corridor has open wall ends');
  assert.equal(paths.filter(path => path.closed).length, 1, 'The loop has one enclosed wall island');
  const geometry = rescueWallGeometry(paths, referenceSettings.wallThickness, referenceSettings.wallHeight);
  for (const part of [geometry.solid, geometry.shadow]) {
    for (const attribute of Object.values(part.attributes)) assert.ok(Array.from(attribute.array).every(Number.isFinite));
    part.dispose();
  }
  const registry = new CheatCommandRegistry(), opened: number[] = [];
  registerRescueCheats(registry, id => opened.push(id));
  const context = { print() {}, resetSave() {}, toggleFpsOverlay: () => false };
  registry.execute('mini4', [], context); registry.execute('mini', ['4'], context);
  assert.deepEqual(opened, [4, 4]);
  const broken = structuredClone(layout);
  broken.wheels[2].outlets![0].port = 1;
  broken.wheels[2].outlets![0].room = 4;
  assert.throws(() => validateRescueLayout(broken), /both an inlet and an outlet/);
  const hidden = structuredClone(layout);
  Object.assign(hidden.wheels[2].outlets![0], { zombiesOnly: true });
  assert.throws(() => validateRescueLayout(hidden), /Unknown rescue outlet field/);
});

test('visible arrows cover every actual corridor and exit, with no unmarked fork', () => {
  const layout = rescueLayout(4), paths = rescueFlowPaths(layout);
  assert.equal(paths.length, layout.rooms.length + 1);
  for (const path of paths) {
    if (path.fromWheel >= 0) assert.ok(layout.wheels[path.fromWheel].outlets!.some(outlet =>
      outlet.port === path.fromPort && outlet.room === path.room));
    if (path.room >= 0) {
      const room = layout.rooms[path.room];
      assert.equal(path.toWheel, room.wheel); assert.equal(path.toPort, room.port);
      for (const point of path.points) assert.ok(room.floor.some(rect =>
        point[0] >= rect[0] && point[0] <= rect[2] && point[1] >= rect[1] && point[1] <= rect[3]));
      assert.ok(!layout.wheels[path.toWheel].outlets!.some(outlet => outlet.port === path.toPort));
    } else assert.equal(path.toWheel, -1);
  }
});
