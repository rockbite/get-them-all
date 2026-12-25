import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescueBestReward, RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { regressionRescueLayout as rescueLayout } from './fixtures/rescue-regression-layouts';
import { rescueSurvivorCapacity } from '../../src/game/minigame/RescueLayout';

const dt = 1 / 120;
const safeTurns = [
  // Park the middle room's two zombies in the empty final door.
  [2, 1], [3, 1],
  // Collect both upper zombie groups in the middle door's side compartment.
  [0, -1], [1, 1], [2, 1],
  // Shuttle each human group through both locks, alternating the safe direction.
  [0, -1], [2, -1], [2, -1], [3, -1], [3, -1],
  [0, -1], [2, 1], [2, 1], [3, 1], [3, 1],
  [1, 1], [2, -1], [2, -1], [3, -1], [3, -1],
  [1, 1], [2, 1], [2, 1], [3, 1], [3, 1],
];
function settle(step: () => void) { for (let i = 0; i < 720; i++) step(); }
function turn(puzzle: RescuePuzzle, wheel: number, direction: number, step = () => puzzle.update(dt)) {
  const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
  assert.ok(puzzle.beginDrag(wheel));
  for (let i = 0; i < 1000 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8; i++) {
    puzzle.drag(Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(.01, Math.abs(target - puzzle.wheels[wheel].angle)) * puzzle.crank.gearRatio, dt);
    step();
  }
  puzzle.endDrag(); settle(step);
}

test('Puzzle 3 starts everyone in the upper rooms, with no easy rescues at the final door', () => {
  const puzzle = new RescuePuzzle(rescueLayout(3));
  assert.equal(puzzle.wheels.length, 4);
  assert.equal(puzzle.survivors.length, 12); assert.equal(puzzle.zombies.length, 6);
  assert.ok(puzzle.survivors.every(person => person.area === 'people'));
  assert.ok(rescueSurvivorCapacity >= puzzle.survivors.length, 'Every survivor needs a reserved gem effect');
  settle(() => puzzle.update(dt));
  assert.equal(puzzle.survivors.filter(person => person.wheel === 3).length, 0);
  for (const wheel of [0, 1, 2]) assert.equal(puzzle.zombies.filter(zombie => zombie.wheel === wheel).length, 2);
  turn(puzzle, 3, 1); turn(puzzle, 3, 1);
  assert.equal(puzzle.rescued, 0);
  assert.equal(puzzle.reward.compareTo(new BigNumber()), 0);
});

test('all twelve people can escape while both downstream doors retain their zombie groups', () => {
  const puzzle = new RescuePuzzle(rescueLayout(3));
  let minimum = Infinity;
  const step = () => {
    puzzle.update(dt);
    for (let i = 0; i < puzzle.actors.length; i++) for (let j = 0; j < i; j++) {
      const a = puzzle.actors[i], b = puzzle.actors[j];
      if (a.state !== 'lost' && b.state !== 'lost') minimum = Math.min(minimum, Math.hypot(a.x - b.x, a.z - b.z));
    }
  };
  settle(step);
  for (const [wheel, direction] of safeTurns) turn(puzzle, wheel, direction, step);
  assert.equal(puzzle.rescued, 12); assert.equal(puzzle.lost, 0); assert.ok(puzzle.finished);
  assert.equal(puzzle.reward.compareTo(new BigNumber('12')), 0);
  assert.ok(minimum > .53, `Minimum body spacing: ${minimum}`);
  assert.ok(puzzle.zombies.every(zombie => zombie.area === 'wheel'));
  assert.equal(puzzle.zombies.filter(zombie => zombie.wheel === 2).length, 4);
  assert.equal(puzzle.zombies.filter(zombie => zombie.wheel === 3).length, 2);
});

test('releasing people before isolating the final door zombies sacrifices the arriving group', () => {
  const puzzle = new RescuePuzzle(rescueLayout(3)); settle(() => puzzle.update(dt));
  for (const [wheel, direction] of safeTurns.slice(0, 8)) if (wheel !== 3) turn(puzzle, wheel, direction);
  settle(() => puzzle.update(dt));
  assert.ok(puzzle.lost > 0); assert.equal(puzzle.rescued, 0);
});

test('a fresh Puzzle 3 retry has its own twelve-person reward and clean door state', () => {
  const first = new RescuePuzzle(rescueLayout(3)); settle(() => first.update(dt));
  for (const [wheel, direction] of safeTurns.slice(0, 10)) turn(first, wheel, direction);
  first.finish();
  const best = new RescueBestReward(); best.record(first);
  const retry = new RescuePuzzle(rescueLayout(3));
  assert.equal(best.amount.compareTo(new BigNumber('4')), 0);
  assert.equal(retry.rescued, 0); assert.equal(retry.lost, 0); assert.equal(retry.survivors.length, 12);
  assert.equal(retry.reward.compareTo(new BigNumber()), 0);
  assert.ok(retry.wheels.every(wheel => wheel.angle === 0));
});
