import type { RescuePuzzle } from '../game/minigame/RescuePuzzle';

/** Recorded hand movements and pauses; playback never changes actors or grants success. */
export type RescueTimedStep = { wheel: number; degrees: number } | { wait: number };

export function playTimedRescueSolution(puzzle: RescuePuzzle, steps: readonly RescueTimedStep[],
  dt = 1 / 60, speed = 1.2) {
  if (!Number.isFinite(dt) || dt <= 0 || dt > .1 || !Number.isFinite(speed) || speed <= 0)
    throw Error('Invalid rescue playback cadence');
  for (const step of steps) {
    if ('wait' in step) {
      if (!Number.isFinite(step.wait) || step.wait < 0) throw Error('Invalid rescue playback wait');
    } else if (!Number.isInteger(step.wheel) || !puzzle.wheels[step.wheel]
      || !Number.isFinite(step.degrees) || step.degrees === 0) throw Error('Invalid rescue playback turn');
  }
  let elapsed = 0;
  const advance = (seconds: number) => { puzzle.update(seconds); elapsed += seconds; };
  for (const step of steps) {
    if (puzzle.finished || puzzle.lost) break;
    if ('wait' in step) {
      for (let left = step.wait; left > 1e-8 && !puzzle.finished && !puzzle.lost; left -= dt)
        advance(Math.min(left, dt));
      continue;
    }
    const wheel = puzzle.wheels[step.wheel], target = wheel.angle + step.degrees * Math.PI / 180;
    const rate = Math.min(speed, puzzle.crank.rating, puzzle.layout.maxAngularSpeed ?? speed);
    const limit = Math.ceil((Math.abs(target - wheel.angle) / rate + 2) / dt);
    if (!puzzle.beginDrag(step.wheel)) throw Error('Cannot start recorded rescue turn');
    try {
      for (let i = 0; i < limit && Math.abs(target - wheel.angle) > 1e-8 && !puzzle.finished && !puzzle.lost; i++) {
        const delta = Math.sign(target - wheel.angle) * Math.min(rate * dt, Math.abs(target - wheel.angle));
        puzzle.drag(delta * puzzle.crank.gearRatio, dt);
        advance(dt);
      }
      if (!puzzle.finished && !puzzle.lost && Math.abs(target - wheel.angle) > 1e-6)
        throw Error('Recorded rescue turn did not reach its angle');
    } finally { puzzle.endDrag(); }
  }
  return elapsed;
}
