import { readFileSync, writeFileSync } from 'node:fs';
import { solve } from './model';
import { replay } from './replay';
import type { RescueLayout } from '../../src/game/minigame/RescueLayout';
const base = JSON.parse(readFileSync(new URL('./base.json', import.meta.url), 'utf8')) as RescueLayout;
const post = structuredClone(base);
post.wheelPassengers = [...post.wheelPassengers!, { wheel: 0, pocket: 2, kind: 'zombies', count: 2 }];
const proof = solve(post, 800000, 36);
if (!proof || !('solution' in proof)) throw Error(JSON.stringify(proof));
const solution = [[3, -1], [3, -1], ...proof.solution] as const;
const result = replay(base, solution, 1 / 60, 8, 1.2, 120);
writeFileSync(new URL('./first-proof.json', import.meta.url), JSON.stringify({ proof, solution, result }, null, 2) + '\n');
console.log({ moves: solution.length, proof, rescued: result.rescued, lost: result.lost,
  stopped: result.steps.length });
