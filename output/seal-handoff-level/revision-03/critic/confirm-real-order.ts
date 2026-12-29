import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import type { RescueTimedStep } from '../../../../src/debug/RescueTimedPlayback';
import { tracePlan } from './trace-plan';

const layout = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as RescueLayout;
const audit = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const winning = audit.results.find((entry: any) => entry.real?.passed);
if (!winning) throw Error('No winning restricted witness to confirm');
const steps: RescueTimedStep[] = [{wait: 12}, ...winning.proof.solution.flatMap(([wheel, direction]: number[]) =>
  [{wheel, degrees: direction * 90}, {wait: 12}])];
const trace = tracePlan(layout, steps);
const groups = layout.wheelPassengers!.filter(group => group.kind === 'people');
const names = groups.map(group => `H:W${group.wheel}P${group.pocket}`);
const violations = trace.handoffs.filter(event => {
  const groupIndex = names.indexOf(event.group);
  if (groupIndex < 0) return false;
  const rank = winning.order.indexOf(groupIndex);
  return winning.order.slice(0, rank).some((earlier: number) => event.rescuedGroups[names[earlier]] < groups[earlier].count);
});
const result = { order: winning.order, rescued: trace.rescued, lost: trace.lost, violations,
  firstHandoffs: names.map(group => trace.handoffs.find(event => event.group === group)), trace };
fs.writeFileSync(process.argv[4], JSON.stringify(result, null, 2));
console.log(JSON.stringify({order:result.order,rescued:result.rescued,lost:result.lost,
  violations:result.violations.length,firstHandoffs:result.firstHandoffs}, null, 2));
