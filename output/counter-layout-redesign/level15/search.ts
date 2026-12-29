import { writeFileSync } from 'node:fs';
import { layout as base } from './layout';
import { solve } from './model';
import { replay, timed } from './replay';

let seed = 151500; const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const slots = base.wheels.flatMap((w, wheel) => [0, 1, 2, 3]
  .filter(pocket => !w.outlets?.some(o => o.port === pocket)).map(pocket => [wheel, pocket]));
let best = 0, solved = 0;
for (let trial = 1; trial <= 159; trial++) {
  const layout = structuredClone(base);
  const pairings = [[[0,2],[1,3]],[[0,3],[2,4]],[[0,1],[2,4]],[[0,4],[1,2]],[[0,3],[1,4]]];
  layout.counterRotationPairs = pairings[(trial - 1) % pairings.length] as [number,number][];
  const pick = slots.map(v => ({ v, r: random() })).sort((a, b) => a.r - b.r).slice(0, 7 + (trial % 3 === 0 ? 1 : 0)).map(p => p.v);
  layout.wheelPassengers = pick.map(([wheel, pocket], i) => ({ wheel, pocket, kind: i < 3 ? 'people' : 'zombies', count: 4 }));
  const proof = solve(layout, 180000, 34);
  if (!proof || !('solution' in proof)) continue;
  solved++;
  if (proof.solution.length < 18) continue;
  const real = replay(layout, proof.solution, 1 / 30, 6);
  console.log(JSON.stringify({ trial, turns: proof.solution.length, states: proof.explored, rescued: real.rescued, lost: real.lost }));
  const score = proof.solution.length + Math.log2(proof.explored) * .1;
  if (real.passed && score > best) {
    best = score;
    writeFileSync(new URL('./candidate.json', import.meta.url), JSON.stringify(layout, null, 2) + '\n');
    writeFileSync(new URL('./proof.json', import.meta.url), JSON.stringify({ trial, score, proof, real }, null, 2) + '\n');
    writeFileSync(new URL('./plan.json', import.meta.url), JSON.stringify({ id: 15, speed: 1.2, solution: timed(proof.solution) }, null, 2) + '\n');
    console.log('BEST', trial, score);
  }
  if (best >= 25) break;
}
console.log({ best, solved });
