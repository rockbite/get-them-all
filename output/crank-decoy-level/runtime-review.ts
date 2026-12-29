import { readFileSync, writeFileSync } from 'node:fs';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { validateRescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { playTimedRescueSolution, type RescueTimedStep } from '../../src/debug/RescueTimedPlayback';

const layout = JSON.parse(readFileSync(new URL('./candidate.json', import.meta.url), 'utf8')) as RescueLayout;
const proof = JSON.parse(readFileSync(new URL('./timed-proof.json', import.meta.url), 'utf8'));
const turns = proof.solution.filter((step: RescueTimedStep) => 'wheel' in step) as { wheel: number; degrees: number }[];
validateRescueLayout(layout);
function run(plan = turns, noise = true, settle = 8) {
  const puzzle = new RescuePuzzle(layout), trace = [];
  if (!noise) (puzzle as unknown as { crankDecoy: { update: () => void } }).crankDecoy.update = () => {};
  playTimedRescueSolution(puzzle, [{ wait: 6 }], 1 / 60, proof.speed);
  for (const turn of plan) {
    if (puzzle.lost || puzzle.finished) break;
    playTimedRescueSolution(puzzle, [turn, { wait: settle }], 1 / 60, proof.speed);
    trace.push({ turn: String.fromCharCode(65 + turn.wheel) + (turn.degrees > 0 ? '+' : '-') + Math.abs(turn.degrees),
      rescued: puzzle.rescued, lost: puzzle.lost,
      pockets: puzzle.wheels.map((rotor, wheel) => [0, 1, 2, 3].map(port => puzzle.actors.filter(actor =>
        actor.state === 'walking' && actor.area === 'wheel' && actor.wheel === wheel
        && (actor.pocket + Math.round(rotor.angle / (Math.PI / 2)) + 400) % 4 === port).map(actor => actor.zombie ? 'Z' : 'H').join(''))),
      freeZombies: puzzle.zombies.filter(actor => actor.area !== 'wheel').map(actor => ({ room: actor.room, motion: actor.motion })) });
  }
  return { rescued: puzzle.rescued, lost: puzzle.lost, passed: puzzle.rescued === 12 && !puzzle.lost, trace };
}
const normal = run(), silent = run(turns, false);
const omissions = turns.map((_, index) => {
  const { trace, ...result } = run(turns.filter((_, i) => i !== index));
  return { omitted: index + 1, ...result };
});
const merges = [];
for (let index = 0; index < turns.length - 1; index++) {
  const first = turns[index], next = turns[index + 1];
  if (first.wheel !== next.wheel) continue;
  const plan = turns.slice(0, index).concat(first.degrees + next.degrees
    ? [{ wheel: first.wheel, degrees: first.degrees + next.degrees }] : [], turns.slice(index + 2));
  const { trace, ...result } = run(plan);
  merges.push({ merged: [index + 1, index + 2], netDegrees: first.degrees + next.degrees, ...result });
}
const compact = turns.slice(0, 2).map(turn => ({ ...turn }));
for (const turn of turns.slice(2)) {
  const prior = compact[compact.length - 1];
  if (prior.wheel === turn.wheel && Math.sign(prior.degrees) === Math.sign(turn.degrees)) prior.degrees += turn.degrees;
  else compact.push({ ...turn });
}
const compactResult = run(compact);
const result = { normal, silent, omissions, merges, compact, compactResult };
writeFileSync(new URL('./runtime-review.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
