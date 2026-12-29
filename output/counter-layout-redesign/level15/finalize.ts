import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RescuePuzzle } from '../../../src/game/minigame/RescuePuzzle';
import { validateRescueLayout, type RescueLayout } from '../../../src/game/minigame/RescueLayout';
import { playTimedRescueSolution, type RescueTimedStep } from '../../../src/debug/RescueTimedPlayback';
import { Model, type Move } from './model';

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const layout = read('./candidate.json') as RescueLayout, proof = read('./proof.json'), audit = read('./audit.json');
const timed = read('./timed-proof.json'), failures = read('./failure-prefixes.json');
validateRescueLayout(layout);
const idle = new RescuePuzzle(layout);
playTimedRescueSolution(idle, [{ wait: 120 }]);
assert.equal(idle.rescued, 0); assert.equal(idle.lost, 0);
assert.equal(idle.survivors.length, 12); assert.equal(idle.zombies.length, 20);
assert.ok(idle.survivors.every(a => a.motion !== 'bitten'));
const failureAcceptance = failures.map((f: {name:string;safePrefixTurns:number;editTurn:number;firstLossTurn:number}) => {
  const puzzle = new RescuePuzzle(layout), steps = timed.failures[f.name] as RescueTimedStep[];
  const split = 1 + f.safePrefixTurns * 2;
  playTimedRescueSolution(puzzle, steps.slice(0, split));
  const prefix = { rescued: puzzle.rescued, lost: puzzle.lost, bitten: puzzle.survivors.filter(a => a.motion === 'bitten').length };
  assert.equal(prefix.lost, 0); assert.equal(prefix.bitten, 0);
  playTimedRescueSolution(puzzle, steps.slice(split));
  assert.ok(puzzle.lost > 0);
  return { ...f, prefix, laterLoss: puzzle.lost };
});
const permutations = (a: number[]): number[][] => a.length ? a.flatMap((v, i) => permutations(a.filter((_, j) => i !== j)).map(t => [v, ...t])) : [[]];
const sweeps = [];
for (const order of permutations([0, 1, 3])) for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) {
  const m = new Model(layout); let s = m.initial()!, turns = 0;
  const directions = new Map([[0,a],[1,b],[3,d]]);
  for (; turns < 60 && s && !m.won(s); turns++) s = m.move(s, [order[turns % 3], directions.get(order[turns % 3])!] as Move)!;
  sweeps.push({ order, signs: [a,b,d], turns, won: !!s && m.won(s) });
}
assert.ok(sweeps.every(s => !s.won));
const summary = { id: 15, people: idle.survivors.length, zombies: idle.zombies.length,
  wheels: layout.wheels.length, pairs: layout.counterRotationPairs, independentWheel: 3,
  initialIdle120: { rescued: idle.rescued, lost: idle.lost, bitten: 0 },
  shortestSettledQuarterTurns: proof.proof.solution.length, firstSettledRescue: audit.model.first.depth,
  modelCaveat: 'The shortest path and essential-control results apply to settled quarter-turn whole-pocket transfers, not arbitrary continuous inputs or measured human difficulty.',
  matrix: audit.matrix.map((r: any) => ({ hz: r.hz, speed: r.speed, rescued: r.rescued, lost: r.lost, passed: r.passed })),
  waits: audit.waits.map((r: any) => ({ pause: r.pause, rescued: r.rescued, lost: r.lost, passed: r.passed })),
  mirrored: { rescued: audit.mirrorResult.rescued, lost: audit.mirrorResult.lost, passed: audit.mirrorResult.passed },
  omittedControls: audit.model.without, failureAcceptance,
  fixedSweepProbes: { count: sweeps.length, wins: sweeps.filter(s => s.won).length, probes: sweeps } };
writeFileSync(new URL('./robustness.json', import.meta.url), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ ...summary, fixedSweepProbes: { count: sweeps.length, wins: 0 } }, null, 2));
