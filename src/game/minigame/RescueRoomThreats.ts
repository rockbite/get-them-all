import type { RescueActor, RescuePuzzle } from './RescuePuzzle';

/** A first corridor entry starts a visible pursuit once; boarding a wheel does not reset it. */
export class RescueRoomThreats {
  private readonly waiting: RescueActor[];

  constructor(private readonly puzzle: RescuePuzzle) {
    this.waiting = puzzle.zombies.filter(actor => actor.motion === 'waiting');
  }

  update() {
    for (const threat of this.waiting) {
      if (threat.motion !== 'waiting') continue;
      for (const person of this.puzzle.survivors) {
        if (person.state !== 'walking' || person.motion === 'bitten' || person.area === 'wheel'
          || person.room !== threat.room) continue;
        threat.motion = 'walking';
        break;
      }
    }
  }
}
