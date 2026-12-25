import type { RescueActor, RescuePuzzle } from './RescuePuzzle';
import { rescuePersonalSpace } from './RescueCrowdSpacing';

export const rescueBiteAt = .32;
export const rescueFallAt = .84;
export const rescueFadeAt = 1.05;
export const rescueGoneAt = 1.65;

export function rescueTarget(zombie: RescueActor, puzzle: RescuePuzzle) {
  let target: RescueActor | undefined, nearest = Infinity;
  for (const person of puzzle.survivors) {
    if (person.state !== 'walking' || person.motion === 'bitten' || person.motion === 'safe' || person.area !== zombie.area) continue;
    if (person.area !== 'wheel' && person.room !== zombie.room) continue;
    // The blade and the room wall protect people on the other side, even when they look close together.
    if (person.area === 'wheel' && (person.wheel !== zombie.wheel || person.pocket !== zombie.pocket
      || person.motion !== 'riding' || zombie.motion !== 'riding')) continue;
    const distance = Math.hypot(person.x - zombie.x, person.z - zombie.z);
    if (distance < nearest) { nearest = distance; target = person; }
  }
  return target;
}

/** One victim per bite: anticipation, contact, a fall, then a separate fade. */
export class RescueEncounters {
  constructor(private readonly puzzle: RescuePuzzle) {}

  get active() {
    for (const actor of this.puzzle.survivors) if (actor.motion === 'bitten' && actor.fade > 0) return true;
    return false;
  }

  advance(dt: number) {
    for (const person of this.puzzle.survivors) {
      if (person.motion !== 'bitten') continue;
      person.encounterAge = Math.min(rescueGoneAt, person.encounterAge + dt);
      if (person.encounterAge >= rescueBiteAt && person.state === 'walking') {
        person.state = 'lost'; person.moving = false; person.gaitSpeed = 0;
        this.puzzle.lost++;
      }
      person.fade = Math.max(0, Math.min(1, (rescueGoneAt - person.encounterAge) / (rescueGoneAt - rescueFadeAt)));
    }
    for (const zombie of this.puzzle.zombies) {
      if (zombie.motion !== 'attacking') continue;
      zombie.encounterAge += dt;
      if (zombie.encounterAge >= .7) {
        zombie.motion = zombie.resumeMotion;
        zombie.partner = undefined;
      }
    }
  }

  meet() {
    for (const zombie of this.puzzle.zombies) {
      if (zombie.motion === 'attacking' || zombie.motion === 'entering') continue;
      const person = rescueTarget(zombie, this.puzzle);
      if (!person || Math.hypot(person.x - zombie.x, person.z - zombie.z) > rescuePersonalSpace + .06) continue;
      zombie.resumeMotion = zombie.motion;
      zombie.motion = 'attacking'; person.motion = 'bitten';
      zombie.partner = person;
      zombie.encounterAge = person.encounterAge = 0;
      zombie.yaw = Math.atan2(zombie.x - person.x, zombie.z - person.z);
      person.yaw = zombie.yaw + Math.PI;
      zombie.moving = person.moving = false;
      zombie.gaitSpeed = person.gaitSpeed = 0;
    }
  }
}
