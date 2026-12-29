import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { replaySolution } from '../../../../tools/puzzles/replay';
import { solveGroupOrder } from './group-order-model';

const layout = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as RescueLayout;
const groups = layout.wheelPassengers!.filter(group => group.kind === 'people');
function permutations(values: number[]): number[][] {
  return values.length ? values.flatMap(value => permutations(values.filter(other => other !== value)).map(rest => [value, ...rest])) : [[]];
}
const results = [];
for (const order of permutations(groups.map((_, index) => index))) {
  const proof = solveGroupOrder(layout, order);
  const real = proof.solution ? replaySolution(layout, proof.solution, 1 / 30, 12) : undefined;
  const result = { order, proof, real };
  results.push(result);
  console.log(JSON.stringify(result));
}
fs.writeFileSync(process.argv[3], JSON.stringify({groups, results}, null, 2));
