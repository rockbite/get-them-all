import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import type { RescueLayout } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution, type RescueTimedStep } from '../../src/debug/RescueTimedPlayback';
import { solve, Model, type Move } from './model';
import { timed, replay } from './replay';

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const layout = read('./candidate.json') as RescueLayout, solution = read('./first-proof.json').solution as Move[];
function run(steps: RescueTimedStep[], speed = 1.2, hz = 60, noise = true) {
  const puzzle = new RescuePuzzle(layout);
  // Same bodies and initial positions; suppress only sound intention to isolate its effect.
  if (!noise) (puzzle as unknown as { crankDecoy: { update: () => void } }).crankDecoy.update = () => {};
  playTimedRescueSolution(puzzle, steps, 1 / hz, speed);
  return { rescued: puzzle.rescued, lost: puzzle.lost, passed: puzzle.rescued === 12 && puzzle.lost === 0 };
}
const matrix = [];
for (const hz of [30, 60, 120]) for (const speed of [.7, 1.2, 2.25]) {
  const normal = run(timed(solution, 8, 120), speed, hz), withoutAttraction = run(timed(solution, 8, 120), speed, hz, false);
  matrix.push({ hz, speed, normal, withoutAttraction });
  console.log({ hz, speed, normal, withoutAttraction });
  assert.ok(normal.passed);
  assert.ok(withoutAttraction.lost > 0);
}
const waits = [4, 6, 12, 60].map(wait => ({ wait, ...run(timed(solution, wait, 120)) }));
const slow = [.25, .35, .5].map(speed => ({ speed, ...run(timed(solution, 8, 120), speed) }));
console.log({ waits, slow });
const failures: { name: string; changedTurn: number; safePrefixTurns: number; firstLossTurn: number; plan: Move[] }[] = [];
for (let at = 0; at < solution.length; at++) {
  const changed = solution.map(move => [...move]) as [number, number][];
  changed[at][1] *= -1;
  const result = replay(layout, changed, 1 / 60, 8, 1.2, 120);
  if (result.lost) failures.push({ name: `reverse-turn-${at + 1}`, changedTurn: at + 1,
    safePrefixTurns: result.steps.findIndex(step => step.lost > 0), firstLossTurn: result.steps.findIndex(step => step.lost > 0) + 1,
    plan: changed });
}
const skipped = solution.slice(2);
const skipResult = replay(layout, skipped, 1 / 60, 8, 1.2, 120);
if (skipResult.lost) failures.unshift({ name: 'skip-decoy-quarantine', changedTurn: 1,
  safePrefixTurns: skipResult.steps.findIndex(step => step.lost > 0), firstLossTurn: skipResult.steps.findIndex(step => step.lost > 0) + 1,
  plan: skipped });
const selectedFailures = ['skip-decoy-quarantine', 'reverse-turn-1', 'reverse-turn-8', 'reverse-turn-11']
  .map(name => failures.find(f => f.name === name)!);
assert.ok(selectedFailures.every(Boolean), 'Expected spatial planning errors must lose');
const post = structuredClone(layout);
post.wheelPassengers = [...post.wheelPassengers!, { wheel: 0, pocket: 2, kind: 'zombies', count: 2 }];
const omittedControls = [0, 1, 2, 3, 4].map(omitted => ({ omitted,
  result: solve(post, 800000, 40, [0, 1, 2, 3, 4].filter(wheel => wheel !== omitted)) }));
const m = new Model(post), sweeps: { order: number[]; directions: number[]; won: boolean }[] = [];
const orders = [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [3, 0, 1, 2, 4], [4, 2, 1, 0, 3],
  [0, 2, 4, 1, 3], [3, 1, 4, 2, 0]];
for (const order of orders) for (let mask = 0; mask < 32; mask++) {
  const directions = [0, 1, 2, 3, 4].map(wheel => mask & 1 << wheel ? 1 : -1);
  let state = m.initial()!, won = false;
  for (let move = 0; move < 80; move++) {
    const wheel = order[move % order.length], next = m.move(state, [wheel, directions[wheel]]);
    if (!next) break;
    state = next;
    if (m.won(state)) { won = true; break; }
  }
  sweeps.push({ order, directions, won });
}
const proof = { id: 18, speed: 1.2, solution: timed(solution, 8),
  failures: Object.fromEntries(selectedFailures.map(f => [f.name, timed(f.plan, 8)])) };
writeFileSync(new URL('./timed-proof.json', import.meta.url), JSON.stringify(proof, null, 2) + '\n');
writeFileSync(new URL('./audit.json', import.meta.url), JSON.stringify({ matrix, waits, slow, failures, omittedControls, sweeps }, null, 2) + '\n');
writeFileSync(new URL('./robustness.json', import.meta.url), JSON.stringify({ matrix, waits, slow,
  wrongPlans: selectedFailures.map(({ name, changedTurn, safePrefixTurns, firstLossTurn }) => ({ name, changedTurn, safePrefixTurns, firstLossTurn })),
  omittedControls, fixedSweepProbes: sweeps.length, fixedSweepWins: sweeps.filter(s => s.won).length,
  caveat: 'The 16-turn minimum applies only after the two verified quarantine strokes in a settled quarter-turn surrogate. It is not a full-board continuous-input minimum or a measurement of human difficulty.' }, null, 2) + '\n');
console.log({ selectedFailures, omittedControls, sweepWins: sweeps.filter(s => s.won).length });
