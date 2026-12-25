import assert from 'node:assert/strict';
import { rescueLayout, rescueLayouts, validateRescueLayout } from '../../src/game/minigame/RescueLayout';
import proofs from './solutions.json';
import { replaySolution } from './replay';

assert.deepEqual(rescueLayouts.map(layout => layout.id), Array.from({ length: 27 }, (_, i) => i + 1));
assert.deepEqual(proofs.map(proof => proof.id), rescueLayouts.map(layout => layout.id));
for (const proof of proofs) {
  const layout = rescueLayout(proof.id);
  validateRescueLayout(layout);
  assert.ok(proof.solution.length && proof.solution.every(move => move.length === 2 && Number.isInteger(move[0])
    && (move[0] === -1 ? !!layout.rooms.filter(room => room.glassDoor)[move[1]]
      : move[0] >= 0 && move[0] < layout.wheels.length && Math.abs(move[1]) === 1)));
  const result = replaySolution(layout, proof.solution, 1 / 30, proof.settleSeconds);
  assert.ok(result.passed, `Puzzle ${layout.id}: ${JSON.stringify(result)}`);
  if (proof.unsafeSwap) {
    const reordered = proof.solution.map(move => [...move]), [a, b] = proof.unsafeSwap;
    [reordered[a], reordered[b]] = [reordered[b], reordered[a]];
    assert.ok(replaySolution(layout, reordered, 1 / 30, proof.settleSeconds).lost > 0, `Puzzle ${layout.id}: order no longer matters`);
  }
  console.log(`Puzzle ${layout.id}: ${result.rescued}/${result.total} rescued.`);
}
console.log('All twenty-seven puzzles verified in the continuous gameplay simulation.');
