import assert from 'node:assert/strict';
import { rescueLayout, rescueLayouts, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import proofs from './solutions.json';
import { replaySolution } from './replay';
import timedProofs from './timed-solutions.json';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution } from '../../src/debug/RescueTimedPlayback';

assert.deepEqual(rescueLayouts.map(layout => layout.id), Array.from({ length: 19 }, (_, i) => i + 1));
assert.deepEqual([...proofs, ...timedProofs].map(proof => proof.id), rescueLayouts.map(layout => layout.id));
for (const proof of proofs) {
  const layout = rescueLayout(proof.id);
  validateRescueLayout(layout);
  assert.ok(proof.solution.length && proof.solution.every(move => move.length === 2 && Number.isInteger(move[0])
    && move[0] >= 0 && move[0] < layout.wheels.length && Math.abs(move[1]) === 1));
  const result = replaySolution(layout, proof.solution, 1 / 30, proof.settleSeconds);
  assert.ok(result.passed, `Puzzle ${layout.id}: ${JSON.stringify(result)}`);
  if (proof.unsafeSwap) {
    const reordered = proof.solution.map(move => [...move]), [a, b] = proof.unsafeSwap;
    [reordered[a], reordered[b]] = [reordered[b], reordered[a]];
    assert.ok(replaySolution(layout, reordered, 1 / 30, proof.settleSeconds).lost > 0, `Puzzle ${layout.id}: order no longer matters`);
  }
  console.log(`Puzzle ${layout.id}: ${result.rescued}/${result.total} rescued.`);
}
for (const proof of timedProofs) {
  const layout = rescueLayout(proof.id);
  validateRescueLayout(layout);
  for (const key of ['solution', 'mirrored', 'overlap'] as const) {
    const steps = proof[key];
    if (!steps) continue;
    const puzzle = new RescuePuzzle(layout);
    playTimedRescueSolution(puzzle, steps, 1 / 30, proof.speed);
    assert.equal(puzzle.rescued, puzzle.survivors.length, `Puzzle ${proof.id}: ${key} rescue`);
    assert.equal(puzzle.lost, 0, `Puzzle ${proof.id}: ${key} loses survivors`);
  }
  for (const [name, steps] of Object.entries(proof.failures)) {
    const puzzle = new RescuePuzzle(layout);
    playTimedRescueSolution(puzzle, steps, 1 / 30, proof.speed);
    assert.ok(puzzle.lost > 0, `Puzzle ${proof.id}: ${name} no longer exposes the group`);
  }
  console.log(`Puzzle ${proof.id}: full rescue and ${Object.keys(proof.failures).length} unsafe plans verified.`);
}
console.log(`All ${rescueLayouts.length} puzzles verified in the continuous gameplay simulation.`);
