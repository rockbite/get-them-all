import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { run, turn as T, wait as W } from './probe';

const layout = JSON.parse(fs.readFileSync(new URL('../design-a/candidate.json', import.meta.url), 'utf8')) as RescueLayout;
const successes: unknown[] = [];
let probes = 0;
for (const speed of [.7, 1.2, 2.25]) {
  for (const donor of [180, -180, 270, -270, 360]) {
    for (const delay of [0, .5, 1, 1.5, 2, 2.5, 3, 4, 5]) {
      for (const receiver of [180, -180]) {
        const steps = [T(1, -45), T(0, donor), W(delay), T(1, receiver), W(12)];
        const result = run(layout, steps, speed);
        probes++;
        if (result.success) successes.push({ policy: 'combine-continuous', speed, steps, result });
      }
    }
  }
  for (const firstDelay of [0, .5, 1, 1.5, 2, 3]) {
    for (const secondDelay of [0, .5, 1, 1.5, 2, 3, 4]) {
      for (const receiver of [180, -180]) {
        const steps = [T(1, -45), T(0, 90), W(firstDelay), T(0, 90), W(secondDelay), T(1, receiver), W(12)];
        const result = run(layout, steps, speed);
        probes++;
        if (result.success) successes.push({ policy: 'combine-paused', speed, steps, result });
      }
    }
  }
}
const output = { probes, successes };
fs.writeFileSync(new URL('./a-bypasses.json', import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ probes, successes: successes.length, examples: successes.slice(0, 5) }, null, 2));
