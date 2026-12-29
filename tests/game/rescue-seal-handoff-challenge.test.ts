import assert from 'node:assert/strict';
import test from 'node:test';
import timedSolutions from '../../tools/puzzles/timed-solutions.json';
import { playTimedRescueSolution, type RescueTimedStep } from '../../src/debug/RescueTimedPlayback';
import { rescueLayout, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';

const proof = timedSolutions.find(proof => proof.id === 12)!;
const solution = proof.solution as readonly RescueTimedStep[];

function advance(puzzle: RescuePuzzle, seconds: number) {
  for (let left = seconds; left > 1e-8; left -= 1 / 60) puzzle.update(Math.min(left, 1 / 60));
}

function assertRescued(puzzle: RescuePuzzle) {
  assert.equal(puzzle.lost, 0);
  assert.equal(puzzle.rescued, puzzle.survivors.length);
  assert.equal(puzzle.reward.compareTo(rescueMaximumReward(puzzle.layout)), 0);
  assert.ok(puzzle.finished);
  assert.ok(puzzle.wheels.every(wheel => wheel.angularSpeed === 0));
}

for (const fps of [30, 60, 120]) for (const speed of [.7, 1.2, 2.25]) {
  test(`five-wheel handoff challenge rescues everyone at ${fps} fps and ${speed} rad/s`, () => {
    const puzzle = new RescuePuzzle(rescueLayout(12));
    playTimedRescueSolution(puzzle, solution, 1 / fps, speed);
    assertRescued(puzzle);
  });
}

test('the five-wheel challenge waits safely for the player to plan', () => {
  const puzzle = new RescuePuzzle(rescueLayout(12));
  advance(puzzle, 120);
  assert.equal(puzzle.lost, 0);
  assert.equal(puzzle.rescued, 0);
  assert.ok(puzzle.actors.every(actor => actor.area === 'wheel' && actor.motion === 'riding'));
  playTimedRescueSolution(puzzle, solution, 1 / 60, proof.speed);
  assertRescued(puzzle);
});

// These prefixes include later handoffs after the mistaken turn. The failure is
// a consequence of where a returning hazard arrives, rather than instant damage.
const delayedFailures = [
  { name: 'wrong-first-source-turn', safeTurns: 10 },
  { name: 'wrong-second-source-turn', safeTurns: 10 },
  { name: 'wrong-return-direction', safeTurns: 12 },
] as const;

for (const { name, safeTurns } of delayedFailures) for (const speed of [.7, 1.2, 2.25]) {
  test(`${name} remains initially safe but causes a later loss at ${speed} rad/s`, () => {
    const steps = proof.failures[name] as readonly RescueTimedStep[];
    const puzzle = new RescuePuzzle(rescueLayout(12)), prefixLength = safeTurns * 2;
    playTimedRescueSolution(puzzle, steps.slice(0, prefixLength), 1 / 60, speed);
    assert.equal(puzzle.lost, 0, 'The earlier choice must not cause an immediate loss');
    assert.ok(puzzle.survivors.every(person => person.motion !== 'bitten'));
    playTimedRescueSolution(puzzle, steps.slice(prefixLength), 1 / 60, speed);
    assert.ok(puzzle.lost > 0, 'The later handoff exposes the consequence of the earlier choice');
    assert.ok(puzzle.rescued < puzzle.survivors.length);
  });
}

test('the plan retains a group, returns a hazard to the emptied source, and reuses its compartment', () => {
  const puzzle = new RescuePuzzle(rescueLayout(12));
  const sourcePeople = puzzle.survivors.filter(person => person.wheel === 0);
  const stagedPeople = puzzle.survivors.filter(person => person.wheel === 2);
  assert.equal(sourcePeople.length, 8);
  assert.equal(stagedPeople.length, 4);

  playTimedRescueSolution(puzzle, solution.slice(0, 4), 1 / 60, proof.speed);
  const transferredHazards = puzzle.zombies.filter(zombie => zombie.area === 'wheel' && zombie.wheel === 2);
  assert.equal(transferredHazards.length, 4);
  const reusedPocket = transferredHazards[0].pocket;
  assert.ok(stagedPeople.every(person => person.area === 'wheel' && person.wheel === 2
    && person.pocket !== reusedPocket), 'The blades retain people separately while another wheel sends a hazard');

  playTimedRescueSolution(puzzle, solution.slice(4, 10), 1 / 60, proof.speed);
  assert.ok(sourcePeople.every(person => person.area === 'wheel' && person.wheel === 1));
  assert.equal(new Set(sourcePeople.map(person => person.pocket)).size, 2,
    'The receiving wheel holds the two source groups in separate compartments');

  playTimedRescueSolution(puzzle, solution.slice(10, 12), 1 / 60, proof.speed);
  assert.ok(transferredHazards.every(zombie => zombie.area === 'wheel' && zombie.wheel === 0),
    'The evacuated source becomes the safe destination for the returning hazard');
  assert.ok(stagedPeople.every(person => person.area === 'wheel' && person.wheel === 2));

  playTimedRescueSolution(puzzle, solution.slice(12, 18), 1 / 60, proof.speed);
  assert.equal(sourcePeople.filter(person => person.area === 'wheel'
    && person.wheel === 2 && person.pocket === reusedPocket).length, 4,
  'The later handoff uses the compartment that previously held the transferred hazard');
  assert.equal(sourcePeople.filter(person => person.area !== 'wheel').length, 4,
    'The receiving compartment cannot absorb both source groups at once');
  advance(puzzle, 60);
  assert.equal(puzzle.lost, 0, 'The occupied buffer remains safe during a planning pause');
  playTimedRescueSolution(puzzle, solution.slice(18), 1 / 60, proof.speed);
  assertRescued(puzzle);
  assert.ok(transferredHazards.every(zombie => zombie.area === 'wheel' && zombie.wheel === 0),
    'The evacuated source retains its quarantined occupants through the later handoffs');
});
