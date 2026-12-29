import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { RescuePuzzle } from '../../../../src/game/minigame/RescuePuzzle';
import { rescueLayout, type RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { playTimedRescueSolution, type RescueTimedStep } from '../../../../src/debug/RescueTimedPlayback';

type Handoff = { seconds: number; actor: number; group: string; from: number; to: number;
  rescuedGroups: Record<string, number> };

/** Observes ordinary continuous updates; never changes actors, routing, or input. */
class ObservedPuzzle extends RescuePuzzle {
  seconds = 0;
  readonly handoffs: Handoff[] = [];
  readonly groups = this.actors.map(actor => `${actor.zombie ? 'Z' : 'H'}:${actor.area === 'wheel'
    ? `W${actor.wheel}P${actor.pocket}` : `R${actor.room}`}`);
  private readonly previousWheel = this.actors.map(actor => actor.area === 'wheel' ? actor.wheel : -1);

  override update(dt: number) {
    super.update(dt);
    this.seconds += dt;
    for (let index = 0; index < this.actors.length; index++) {
      const actor = this.actors[index];
      if (actor.area !== 'wheel' || actor.motion !== 'riding' || actor.wheel === this.previousWheel[index]) continue;
      this.handoffs.push({ seconds: +this.seconds.toFixed(3), actor: index, group: this.groups[index],
        from: this.previousWheel[index], to: actor.wheel,
        rescuedGroups: Object.fromEntries([...new Set(this.groups.filter(group => group.startsWith('H:')))]
          .map(group => [group, this.actors.filter((other, at) => this.groups[at] === group && other.state === 'rescued').length])) });
      this.previousWheel[index] = actor.wheel;
    }
  }
}

export function tracePlan(layout: RescueLayout, steps: readonly RescueTimedStep[], speed = 1.2) {
  const puzzle = new ObservedPuzzle(layout);
  const snapshots = [];
  const snapshot = () => ({ seconds: +puzzle.seconds.toFixed(3), rescued: puzzle.rescued, lost: puzzle.lost,
    wheelDegrees: puzzle.wheels.map(wheel => +(wheel.angle * 180 / Math.PI).toFixed(1)),
    groups: Object.fromEntries([...new Set(puzzle.groups)].map(group => [group,
      puzzle.actors.flatMap((actor, index) => puzzle.groups[index] === group ? [{ id: index, state: actor.state,
        area: actor.area, motion: actor.motion, wheel: actor.wheel, pocket: actor.pocket, room: actor.room }] : [])])) });
  snapshots.push({ step: null, ...snapshot() });
  for (const step of steps) {
    playTimedRescueSolution(puzzle, [step], 1 / 60, speed);
    snapshots.push({ step, ...snapshot() });
    if (puzzle.finished || puzzle.lost) break;
  }
  return { rescued: puzzle.rescued, lost: puzzle.lost, total: puzzle.survivors.length,
    handoffs: puzzle.handoffs, snapshots };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2]) {
  const fixture = process.argv[2] === '10';
  const layout: RescueLayout = fixture ? rescueLayout(10) : JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  let steps: RescueTimedStep[];
  if (fixture) {
    const proof = JSON.parse(fs.readFileSync('tools/puzzles/solutions.json', 'utf8')).find((value: {id: number}) => value.id === 10);
    steps = [{wait: proof.settleSeconds}, ...proof.solution.flatMap(([wheel, direction]: number[]) =>
      [{wheel, degrees: direction * 90}, {wait: proof.settleSeconds}])];
  } else {
    const proof = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
    steps = Array.isArray(proof) ? proof : proof[process.argv[4] ?? 'solution'];
  }
  const result = tracePlan(layout, steps);
  const output = process.argv[5] ?? 'output/seal-handoff-level/revision-03/critic/level10-trace.json';
  fs.writeFileSync(output, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({rescued:result.rescued,lost:result.lost,total:result.total,
    handoffs:result.handoffs.length,groupRoutes:Object.fromEntries([...new Set(result.handoffs.map(event=>event.group))]
      .map(group=>[group,[...new Set(result.handoffs.filter(event=>event.group===group).map(event=>`${event.from}→${event.to}`))]]))},null,2));
}
