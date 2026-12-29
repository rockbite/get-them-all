import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import type { RescueTimedStep } from '../../../../src/debug/RescueTimedPlayback';
import { run, turn as T, wait as W } from './probe';

const layout = JSON.parse(fs.readFileSync(new URL('../design-a/final-candidate.json', import.meta.url), 'utf8')) as RescueLayout;
const plans = JSON.parse(fs.readFileSync(new URL('../design-a/final-plans.json', import.meta.url), 'utf8')) as Record<string, RescueTimedStep[]>;
let probes = 0;
const merged = [];
for (const speed of [.7, 1.2, 2.25]) for (const prep of [-45, 45])
  for (const donor of [-225, -405, 135, 315, 495]) for (const delay of [0, 1, 2, 3, 4, 5, 6])
    for (const receiver of [180, -180, 360, -360]) {
      const steps = [T(1, prep), T(0, donor), W(delay), T(1, receiver), W(12)];
      const result = run(layout, steps, speed);
      probes++;
      if (result.success) merged.push({ speed, steps, result });
    }
const behavioral = [];
for (const speed of [.5, .7, 1.2, 2.25]) {
  for (const [name, steps] of Object.entries(plans)) {
    const result = run(layout, steps, speed);
    behavioral.push({ name, speed, result });
  }
}
const prefix = [T(1, -45), T(0, -45), W(4), T(1, 180), W(3), T(0, 90), W(4)];
const parking = [];
let parkingProbes = 0;
for (const speed of [.7, 1.2, 2.25]) for (const park of [0, -135, -90, -45, 45, 90, 135])
  for (const settle of [0, 2, 4, 8]) for (const finish of [-270, -225, -180, -135, -90, 90, 135, 180, 225, 270]) {
    const steps = [...prefix, ...(park ? [T(1, park)] : []), T(0, 90), W(settle), T(1, finish), W(12)];
    const result = run(layout, steps, speed);
    parkingProbes++;
    if (result.success) parking.push({ speed, park, settle, finish, steps, result });
  }
const output = { initialMerge: {probes, successes: merged}, behavioral,
  parking: {probes:parkingProbes, successes:parking},
  idle: run(layout, [W(120)]), afterIdle: run(layout, [W(120), ...plans.correct]) };
fs.writeFileSync(new URL('./final-a-audit.json', import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ initialMerge: { probes, successes: merged.length },
  behavioral: behavioral.map(({name, speed, result}) => ({name, speed, rescued:result.rescued, lost:result.lost, success:result.success})),
  parking: {probes:parkingProbes, successes:parking.length, successfulAngles:[...new Set(parking.map(p=>p.park))], examples:parking.filter(p=>Math.abs(p.park)===45||p.park===0).map(({result,...p})=>p).slice(0,5)},
  idle: {lost:output.idle.lost}, afterIdle: {rescued:output.afterIdle.rescued,lost:output.afterIdle.lost}
}, null, 2));
