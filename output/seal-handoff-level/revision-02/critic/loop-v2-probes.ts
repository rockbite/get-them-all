import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { run, turn as T, wait as W } from './probe';

const layout = JSON.parse(fs.readFileSync(new URL('../design-b/candidate-v2.json', import.meta.url), 'utf8')) as RescueLayout;
const successes = [];
let probes = 0;
for (const speed of [.7, 1.2, 2.25]) {
  for (const earlyWait of [0, .5, 1, 2, 3, 4]) {
    for (const lateWait of [0, .5, 1, 2, 3, 4, 6, 9, 12]) {
      for (const receiver of [180, -180]) {
        const steps = [T(2, -45), T(1, -45), W(earlyWait), T(1, -180), W(lateWait), T(0, 180), W(3), T(1, receiver), W(3), T(2, 180), W(12)];
        const result = run(layout, steps, speed);
        probes++;
        if (result.success) successes.push({ policy: 'no-initial-staging', speed, steps, result });
      }
    }
  }
}
const output = {probes, successes};
fs.writeFileSync(new URL('./loop-v2-probes.json', import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ probes, successes: successes.length, examples: successes.slice(0, 3) }, null, 2));
