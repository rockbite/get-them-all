import { RescuePuzzle, rescueTimerDelay } from '../../src/game/minigame/RescuePuzzle';
import type { RescueLayout } from '../../src/game/minigame/RescueLayout';

/** Acceptance uses the real continuous traffic/collision rules, not only the discrete abstraction. */
export function replaySolution(layout: RescueLayout, solution: readonly (readonly number[])[], dt = 1 / 60, settleSeconds = 6) {
  const puzzle = new RescuePuzzle(layout);
  const wait = (seconds = settleSeconds) => { for (let i = 0; i < seconds / dt && !puzzle.lost; i++) puzzle.update(dt); };
  // The timers would start by themselves after this delay.
  wait(Math.min(settleSeconds, rescueTimerDelay));
  for (const [wheel, direction] of solution) {
    if (puzzle.finished || puzzle.lost) break;
    // Wheel -1 taps a glass door; the second number is that door's index.
    if (wheel === -1) { puzzle.openGlassDoor(direction); wait(); continue; }
    const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
    if (!puzzle.beginDrag(wheel)) break;
    for (let step = 0; step < 240 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8 && !puzzle.lost; step++) {
      const delta = Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(1.2 * dt, Math.abs(target - puzzle.wheels[wheel].angle));
      puzzle.drag(delta * puzzle.crank.gearRatio, dt); puzzle.update(dt);
    }
    puzzle.endDrag(); wait();
  }
  wait();
  return { rescued: puzzle.rescued, lost: puzzle.lost, total: puzzle.survivors.length, passed: puzzle.rescued === puzzle.survivors.length && !puzzle.lost };
}
