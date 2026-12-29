import fs from 'node:fs';
import type { RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution, type RescueTimedStep } from '../../../../src/debug/RescueTimedPlayback';

export const turn = (wheel: number, degrees: number): RescueTimedStep => ({ wheel, degrees });
export const wait = (seconds: number): RescueTimedStep => ({ wait: seconds });

export function run(layout: RescueLayout, steps: RescueTimedStep[], speed = 1.2, dt = 1 / 60) {
  const puzzle = new RescuePuzzle(layout);
  const seconds = playTimedRescueSolution(puzzle, steps, dt, speed);
  return { rescued: puzzle.rescued, lost: puzzle.lost, seconds,
    success: puzzle.rescued === puzzle.survivors.length && puzzle.lost === 0,
    angles: puzzle.wheels.map(wheel => +(wheel.angle * 180 / Math.PI).toFixed(2)),
    actors: puzzle.actors.map(actor => ({ zombie: actor.zombie, state: actor.state,
      motion: actor.motion, area: actor.area, room: actor.room, wheel: actor.wheel,
      pocket: actor.pocket, x: +actor.x.toFixed(2), z: +actor.z.toFixed(2) })) };
}

if (process.argv[2]) {
  const layout = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as RescueLayout;
  const plans = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) as Record<string, RescueTimedStep[]>;
  const results = Object.fromEntries(Object.entries(plans).map(([name, steps]) => [name, run(layout, steps)]));
  console.log(JSON.stringify(results, null, 2));
}
