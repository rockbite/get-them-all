import assert from 'node:assert/strict';
import test from 'node:test';
import timedProofs from '../../tools/puzzles/timed-solutions.json';
import { playTimedRescueSolution, type RescueTimedStep } from '../../src/debug/RescueTimedPlayback';
import { rescueLayout, rescueLayouts, rescueMaximumReward, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { createRescuePlaytest } from '../../src/debug/RescuePlaytest';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';
import { BigNumber } from '../../src/game-data/BigNumber';

/** Ignore wheel labels and port orientation so mirrors cannot masquerade as new route networks. */
function routeGraphKey(layout: RescueLayout) {
  let best: string | undefined;
  const visit = (order: number[]) => {
    if (order.length < layout.wheels.length) {
      for (let wheel = 0; wheel < layout.wheels.length; wheel++)
        if (!order.includes(wheel)) visit([...order, wheel]);
      return;
    }
    const rows = order.map(wheel => (layout.wheels[wheel].outlets ?? [{ port: 2, room: layout.wheels[wheel].nextRoom }]).map(outlet =>
      outlet.room < 0 ? layout.wheels.length : order.indexOf(layout.rooms[outlet.room].wheel))
      .sort((a, b) => a - b).join(','));
    const key = `${order.length}|${rows.join(';')}`;
    if (best === undefined || key < best) best = key;
  };
  visit([]);
  return best!;
}

test('the three new Counter-Rotation boards have different route networks from Puzzle 13 and each other', () => {
  const keys = [13, 14, 15, 16].map(id => routeGraphKey(rescueLayout(id)));
  assert.equal(new Set(keys).size, keys.length, 'renumbering or reflecting the same paths is not a new layout');
});

for (const id of [17, 18, 19]) test(`Puzzle ${id} has a route network no other board uses, within three columns`, () => {
  const key = routeGraphKey(rescueLayout(id));
  for (const layout of rescueLayouts) if (layout.id !== id)
    assert.notEqual(routeGraphKey(layout), key, `Puzzle ${layout.id}`);
  assert.equal(new Set(rescueLayout(id).wheels.map(wheel => wheel.center[0])).size, 3);
});

for (const [id, plans] of [
  [17, [['waitingPeopleFirst', 1, 8], ['straightToTheExit', 4, 0]]],
  [18, [['sendTheRestAhead', 12, 8], ['shortWayRound', 20, 12]]],
  [19, [['emptyTheLowerRoomFirst', 1, 4], ['repeatTheHandoff', 8, 4]]],
] as const) test(`Puzzle ${id} punishes natural plans long after the choice that breaks them`, () => {
  const proof = timedProofs.find(proof => proof.id === id)!;
  // Turn on which the plan leaves the solution, and how many people have escaped when it finally fails.
  for (const [name, wrongTurn, rescued] of plans) {
    const steps = (proof.failures as unknown as Record<string, RescueTimedStep[]>)[name], turns = steps.filter(step => 'wheel' in step).length;
    const puzzle = new RescuePuzzle(rescueLayout(id));
    playTimedRescueSolution(puzzle, steps.slice(0, -2), 1 / 60, proof.speed);
    assert.equal(puzzle.lost, 0, `${name} still looks safe one turn before the end`);
    assert.equal(puzzle.rescued, rescued);
    assert.ok(turns - wrongTurn >= 6);
    const failed = new RescuePuzzle(rescueLayout(id));
    playTimedRescueSolution(failed, steps, 1 / 60, proof.speed);
    assert.ok(failed.lost > 0);
  }
});

for (const id of [14, 15, 16, 17, 18, 19]) {
  test(`Counter-Rotation ${id} preserves paired and independent controls`, () => {
    const layout = rescueLayout(id), pairs = layout.counterRotationPairs!;
    assert.equal(pairs.length, [14, 18].includes(id) ? 1 : 2);
    assert.ok(layout.wheels.length >= 4 && layout.wheels.length <= 5);
    for (let selected = 0; selected < layout.wheels.length; selected++) {
      const puzzle = new RescuePuzzle(layout), before = puzzle.wheels.map(wheel => wheel.angle);
      const pair = pairs.find(pair => pair.includes(selected));
      const partner = pair?.find(wheel => wheel !== selected);
      assert.equal(puzzle.beginDrag(selected), true);
      puzzle.drag(.15, 1 / 30); puzzle.update(1 / 30); puzzle.endDrag();
      const delta = puzzle.wheels[selected].angle - before[selected];
      assert.notEqual(delta, 0);
      for (let wheel = 0; wheel < layout.wheels.length; wheel++) {
        if (wheel === selected) continue;
        assert.ok(Math.abs(puzzle.wheels[wheel].angle - before[wheel] -
          (wheel === partner ? -delta : 0)) < 1e-12);
      }
    }
  });

  for (const [fps, speed] of [[30, .7], [60, 1.2], [120, 2.25]]) {
    test(`Counter-Rotation ${id} fully rescues at ${fps} fps and ${speed} rad/s`, () => {
      const puzzle = new RescuePuzzle(rescueLayout(id));
      const proof = timedProofs.find(proof => proof.id === id)!;
      assert.ok(proof, 'the actual game solver has a recorded solution');
      playTimedRescueSolution(puzzle, proof.solution as RescueTimedStep[], 1 / fps, speed);
      assert.equal(puzzle.rescued, puzzle.survivors.length);
      assert.equal(puzzle.lost, 0);
      assert.equal(puzzle.reward.compareTo(rescueMaximumReward(puzzle.layout)), 0);
      assert.equal(puzzle.finished, true);
    });
  }

  test(`Counter-Rotation ${id} unlocks sequentially and retains rewards on reload and replay`, () => {
    const preview = createRescuePlaytest(`?puzzle=${id}`, { getItem: () => null })!;
    let save = new RescueSave(preview.storage);
    assert.equal(save.completedCount, id - 1);
    assert.equal(save.status(id), 'available');
    if (id < rescueLayouts.length) assert.equal(save.status(id + 1), 'locked');
    else assert.throws(() => save.status(id + 1), /Unknown rescue puzzle/);
    const before = JSON.parse(preview.storage.getItem(RESCUE_SAVE_KEY)!).data;
    const reward = rescueMaximumReward(rescueLayout(id));
    const expected = new BigNumber().set(save.gems).add(reward);
    save.settle(id, reward, true);
    save = new RescueSave(preview.storage);
    assert.equal(save.status(id), 'completed');
    if (id < rescueLayouts.length) assert.equal(save.status(id + 1), 'available');
    else assert.equal(save.completedCount, rescueLayouts.length);
    assert.equal(save.gems.compareTo(expected), 0);
    const completed = preview.storage.getItem(RESCUE_SAVE_KEY);
    assert.equal(save.settle(id, reward, true), false);
    assert.equal(preview.storage.getItem(RESCUE_SAVE_KEY), completed);
    const after = JSON.parse(completed!).data;
    for (const [previous, result] of Object.entries(before.puzzles))
      assert.deepEqual(after.puzzles[previous], result);
  });
}
