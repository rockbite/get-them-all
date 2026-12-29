import type { RescueLayout } from './RescueLayout';
import type { RescuePuzzle } from './RescuePuzzle';

const quarter = Math.PI / 2;
/** A turn counts just past halfway, where the next opening begins to let people through. Smaller wobbles are free. */
const commit = 47 * Math.PI / 180;
/** Radians per second of the last turn, which the door finishes without the player. */
const seizeSpeed = 2.6;

/** One rusty door: it makes a few quarter turns, in either direction, and then jams at its last stop. */
export class RescueRust {
  remaining: number;
  /** The stop the door last turned to, in quarter turns from its start. */
  stop = 0;
  jammed = false;

  constructor(readonly turns: number) { this.remaining = turns; }

  /** The last turn is under way: the door no longer follows the hand. */
  get seizing() { return this.remaining === 0 && !this.jammed; }

  /** Takes the door from `angle` by the player's `radians` and returns where it really gets to. */
  advance(angle: number, radians: number, dt: number) {
    if (this.jammed) return angle;
    let next = angle + radians;
    while (this.remaining > 0 && Math.abs(next - this.stop * quarter) >= commit) {
      this.stop += Math.sign(next - this.stop * quarter);
      this.remaining--;
    }
    if (this.remaining > 0) return next;
    const end = this.stop * quarter, left = end - angle, step = Math.max(Math.abs(radians), seizeSpeed * dt);
    if (Math.abs(left) > step) return angle + Math.sign(left) * step;
    this.jammed = true;
    return end;
  }
}

/**
 * For every door and mouth: can someone standing there still reach the exit with the turns that are left?
 * Ignores zombies and other people, so "no" is certain and "yes" is only a chance.
 */
export function rescueWaysOut(layout: RescueLayout, rust: readonly (RescueRust | undefined)[]) {
  const ways = layout.wheels.map(() => [false, false, false, false]);
  for (let changed = true; changed;) {
    changed = false;
    layout.wheels.forEach((wheel, w) => {
      const turns = rust[w]?.remaining ?? 2;
      for (let port = 0; port < 4; port++) {
        if (ways[w][port]) continue;
        ways[w][port] = (wheel.outlets ?? []).some(outlet => {
          const apart = Math.abs(outlet.port - port), next = layout.rooms[outlet.room];
          return Math.min(apart, 4 - apart) <= turns && (outlet.room === -1 || ways[next.wheel][next.port]);
        });
        changed ||= ways[w][port];
      }
    });
  }
  return ways;
}

/** People still inside whom no remaining turn can bring out. */
export function rescueTrapped(puzzle: RescuePuzzle, ways: readonly (readonly boolean[])[]) {
  let trapped = 0;
  for (const person of puzzle.survivors) {
    if (person.state !== 'walking' || person.motion === 'bitten' || person.area === 'exit') continue;
    const inside = person.area === 'wheel', room = puzzle.layout.rooms[person.room];
    const wheel = inside ? person.wheel : room.wheel;
    const port = inside ? person.pocket + Math.round(puzzle.wheels[wheel].angle / quarter) : room.port;
    if (!ways[wheel][(port % 4 + 4) % 4]) trapped++;
  }
  return trapped;
}
