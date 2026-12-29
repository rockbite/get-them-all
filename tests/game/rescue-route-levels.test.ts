import assert from 'node:assert/strict';
import test from 'node:test';
import catalogSolutions from '../../tools/puzzles/solutions.json';
const solutions = catalogSolutions.filter(proof => proof.id >= 5);
import { rescueLayout, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { rescueFlowPaths } from '../../src/game/minigame/RescueFlowPaths';
import { rescueWallPaths } from '../../src/game/minigame/RescueWallPaths';
import { referenceSettings } from '../../src/game/settings';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';
import { registerRescueCheats } from '../../src/debug/RescueCheats';

function play(id: number, moves: readonly (readonly number[])[], dt = 1 / 60, speed = 1.2) {
  const puzzle = new RescuePuzzle(rescueLayout(id));
  const settle = () => { for (let i = 0; i < 12 / dt && !puzzle.lost; i++) puzzle.update(dt); };
  settle();
  for (const [wheel, direction] of moves) {
    if (puzzle.finished || puzzle.lost) break;
    const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
    assert.ok(puzzle.beginDrag(wheel));
    for (let i = 0; i < 10 / dt && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-7 && !puzzle.finished; i++) {
      const delta = Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(speed * dt, Math.abs(target - puzzle.wheels[wheel].angle));
      puzzle.drag(delta * puzzle.crank.gearRatio, dt); puzzle.update(dt);
    }
    puzzle.endDrag(); settle();
  }
  return puzzle;
}

for (const proof of solutions) {
  test(`puzzle ${proof.id} rescues every passenger without entrance jams at different frame rates and drag speeds`, () => {
    for (const [dt, speed] of [[1 / 30, 1.2], [1 / 60, 1.2], [1 / 120, 1.2], [1 / 60, .7], [1 / 60, 2.25]]) {
      const puzzle = play(proof.id, proof.solution, dt, speed);
      assert.equal(puzzle.lost, 0);
      assert.equal(puzzle.rescued, puzzle.survivors.length);
      assert.equal(puzzle.reward.compareTo(rescueMaximumReward(puzzle.layout)), 0);
      assert.ok(puzzle.finished);
      assert.ok(puzzle.wheels.every(wheel => wheel.angularSpeed === 0));
    }
  });

  test(`puzzle ${proof.id} makes the order of the same door turns matter`, () => {
    const reordered = proof.solution.map(move => [...move]);
    assert.ok(proof.unsafeSwap);
    const [a, b] = proof.unsafeSwap;
    [reordered[a], reordered[b]] = [reordered[b], reordered[a]];
    assert.deepEqual([...reordered].sort(), [...proof.solution].sort());
    const puzzle = play(proof.id, reordered);
    assert.ok(puzzle.lost > 0);
    assert.ok(puzzle.rescued < puzzle.survivors.length);
  });
}

test('new route boards expose connected walls, shared arrow routes and individual cheat commands', () => {
  assert.deepEqual(solutions.map(proof => proof.id), [5, 6, 7, 8, 9, 10, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
  const registry = new CheatCommandRegistry(), opened: number[] = [];
  registerRescueCheats(registry, id => opened.push(id));
  const context = { print() {}, resetSave() {}, toggleFpsOverlay: () => false };
  const connections = new Set<string>();
  for (const { id } of solutions) {
    const layout = rescueLayout(id), paths = rescueWallPaths(layout, referenceSettings);
    assert.equal(paths.filter(path => !path.closed).length, 1, 'Only the finish has open wall ends');
    // Some energy levels are plain branching corridors without islands.
    if (id < 31) assert.ok(paths.some(path => path.closed), 'Loop islands must have a complete boundary');
    connections.add(JSON.stringify(layout.wheels.map(wheel => wheel.outlets!.map(outlet =>
      outlet.room === -1 ? -1 : layout.rooms[outlet.room].wheel))));
    const arrows = rescueFlowPaths(layout);
    assert.equal(arrows.length, layout.rooms.length + 1);
    for (const path of arrows) {
      if (path.fromWheel >= 0) assert.ok(layout.wheels[path.fromWheel].outlets!.some(outlet =>
        outlet.port === path.fromPort && outlet.room === path.room));
      if (path.room < 0) continue;
      const room = layout.rooms[path.room];
      assert.equal(path.toWheel, room.wheel); assert.equal(path.toPort, room.port);
      for (const point of path.points) assert.ok(room.floor.some(rect =>
        point[0] >= rect[0] && point[0] <= rect[2] && point[1] >= rect[1] && point[1] <= rect[3]));
    }
    registry.execute(`mini${id}`, [], context);
  }
  assert.equal(connections.size, 16, 'The new boards change connections, not just crowd counts');
  assert.deepEqual(opened, [5, 6, 7, 8, 9, 10, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
});
