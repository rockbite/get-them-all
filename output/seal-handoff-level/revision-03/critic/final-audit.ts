import fs from 'node:fs';
import assert from 'node:assert/strict';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution, type RescueTimedStep } from '../../../../src/debug/RescueTimedPlayback';
import { tracePlan } from './trace-plan';

const read = (path: string) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
const layout = read('../design-b/final-candidate.json') as RescueLayout;
const proof = read('../design-b/final-plan.json');
const solution = proof.solution as RescueTimedStep[];
const old = read('./b-seed53-candidate.json') as RescueLayout;
old.id = layout.id;
old.bounds = layout.bounds;
old.wheels[0].ports = old.wheels[0].ports.filter(port => port !== 0);
old.rooms.splice(6, 1);
old.wheels[3].outlets!.find(outlet => outlet.room === 7)!.room = 6;
assert.deepEqual(layout, old, 'Only the unused north corridor, its mouth, ID and bounds changed');

function run(steps: RescueTimedStep[], speed = 1.2) {
  const puzzle = new RescuePuzzle(layout);
  const seconds = playTimedRescueSolution(puzzle, steps, 1 / 60, speed);
  return { rescued: puzzle.rescued, lost: puzzle.lost, seconds,
    success: puzzle.rescued === puzzle.survivors.length && puzzle.lost === 0 };
}

const idle = run([{wait: 120}]);
assert.equal(idle.rescued, 0); assert.equal(idle.lost, 0);
const safePauses = [.7, 1.2, 2.25].map(speed => ({ speed,
  result: run([{wait: 120}, ...solution.map(step => 'wait' in step ? {wait: 60} : step)], speed) }));
assert.ok(safePauses.every(entry => entry.result.success));

const failures = Object.entries(proof.failures).flatMap(([name, steps]) => [.7, 1.2, 2.25]
  .map(speed => ({name, speed, result: run(steps as RescueTimedStep[], speed)})));
assert.ok(failures.every(entry => entry.result.lost > 0));

const omitted = solution.flatMap((step, index) => 'wheel' in step ? [{index, step,
  result: run([...solution.slice(0, index), ...solution.slice(index + 1), {wait: 20}], 2.25)}] : []);

const compressed: RescueTimedStep[] = [];
for (let index = 0; index < solution.length; index++) {
  const step = solution[index];
  if ('wait' in step) { compressed.push(step); continue; }
  let degrees = step.degrees;
  while (solution[index + 1] && 'wait' in solution[index + 1] && solution[index + 2]
    && 'wheel' in solution[index + 2] && (solution[index + 2] as {wheel: number}).wheel === step.wheel
    && Math.sign((solution[index + 2] as {degrees: number}).degrees) === Math.sign(step.degrees)) {
    index += 2;
    degrees += (solution[index] as {degrees: number}).degrees;
  }
  compressed.push({wheel: step.wheel, degrees});
}
const fastCompression = [0, 1, 3].map(wait => ({wait,
  result: run(compressed.map(step => 'wait' in step ? {wait} : step).concat({wait:20}), 2.25)}));

const sweeps = [];
for (let signs = 0; signs < 32; signs++) for (const settle of [0, 3]) {
  const steps: RescueTimedStep[] = [];
  for (let cycle = 0; cycle < 6; cycle++) for (let wheel = 0; wheel < 5; wheel++)
    steps.push({wheel,degrees: signs & (1 << wheel) ? 90 : -90}, {wait:settle});
  steps.push({wait:20});
  const result = run(steps, 2.25);
  sweeps.push({signs,settle,result});
}

const serialProof = read('./b-seed53-orders.json').results.find((entry: any) => entry.real?.passed);
const serialSteps: RescueTimedStep[] = serialProof.proof.solution.flatMap(([wheel,direction]: number[]) =>
  [{wheel,degrees:direction*90},{wait:12}]);
const serial = tracePlan(layout, serialSteps);
assert.equal(serial.rescued,12); assert.equal(serial.lost,0);
const correctTrace = tracePlan(layout, solution);
const wrongTrace = tracePlan(layout, proof.failures['wrong-first-source-turn']);
const firstLoss = wrongTrace.snapshots.find(snapshot => snapshot.lost > 0);
const output = { geometryMatches: true, idle, safePauses, failures, omitted, fastCompression, sweeps,
  serial: {order:serialProof.order,rescued:serial.rescued,lost:serial.lost,handoffs:serial.handoffs},
  delayedSourceError: {safeAfterWrongTurn:wrongTrace.snapshots[5].lost===0,
    safeAfterFollowingPause:wrongTrace.snapshots[6].lost===0, firstLoss},
  correctTrace };
fs.writeFileSync(new URL('./final-audit.json',import.meta.url),JSON.stringify(output,null,2));
console.log(JSON.stringify({geometryMatches:true,idle,safePauses,
  failureCases:failures.length,allFailuresLose:failures.every(entry=>entry.result.lost>0),
  omissionWins:omitted.filter(entry=>entry.result.success).map(entry=>entry.index),
  fastCompression,sweepWins:sweeps.filter(entry=>entry.result.success),
  serial:{rescued:serial.rescued,lost:serial.lost},
  delayedSourceError:{safeAfterWrongTurn:output.delayedSourceError.safeAfterWrongTurn,
    safeAfterFollowingPause:output.delayedSourceError.safeAfterFollowingPause,
    firstLossSeconds:firstLoss?.seconds}
},null,2));
