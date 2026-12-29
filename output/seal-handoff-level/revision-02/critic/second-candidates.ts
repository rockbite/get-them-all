import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { run, turn as T, wait as W } from './probe';

const a = JSON.parse(fs.readFileSync(new URL('../design-a/double-candidate.json', import.meta.url), 'utf8')) as RescueLayout;
const b = JSON.parse(fs.readFileSync(new URL('../design-b/candidate.json', import.meta.url), 'utf8')) as RescueLayout;
const results: { name: string, probes: number, successes: unknown[] }[] = [];
let probes = 0;
const aSuccesses = [];
for (const speed of [.7, 1.2, 2.25]) {
  for (const donor of [180, -180, 270, -270, 360, -360]) {
    for (const delay of [0, 1, 2, 3, 4, 5, 7]) {
      for (const receiver of [180, -180]) {
        const steps = [T(1, -45), T(0, -45), W(4), T(1, 180), W(3), T(0, donor), W(delay), T(1, receiver), W(12)];
        const result = run(a, steps, speed);
        probes++;
        if (result.success) aSuccesses.push({ policy: 'skip-intervening-zombie', speed, steps, result });
      }
    }
  }
}
results.push({ name: 'double-a', probes, successes: aSuccesses });
probes = 0;
const bSuccesses = [];
for (const speed of [.7, 1.2, 2.25]) {
  for (const receiverPrep of [-135, -45, 45, 135]) {
    for (const donor of [180, -180]) {
      for (const delay of [1.5, 3, 4.5]) {
        for (const receiver of [180, -180, 90, -90, 270, -270]) {
          for (const lastDelay of [1.5, 3, 4.5]) {
            const steps = [T(2, -45), T(1, receiverPrep), T(0, donor), W(delay), T(1, receiver), W(lastDelay), T(2, 180), W(12)];
            const result = run(b, steps, speed);
            probes++;
            if (result.success) bSuccesses.push({ policy: 'skip-preclear', speed, steps, result });
          }
        }
      }
    }
  }
}
results.push({ name: 'loop-b', probes, successes: bSuccesses });
fs.writeFileSync(new URL('./second-candidates.json', import.meta.url), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.map(({ name, probes, successes }) => ({ name, probes, successes: successes.length, examples: successes.slice(0, 2) })), null, 2));
