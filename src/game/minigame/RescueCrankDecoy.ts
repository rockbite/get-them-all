import type { RescueActor, RescuePuzzle } from './RescuePuzzle';
import { rescueRoomMouths } from './RescueRoutes';

/** Retained intent view; a hidden commitment can briefly survive an interrupted admission. */
export interface RescueDecoyTarget {
  readonly actorIndex: number;
  readonly room: number;
  readonly targetWheel: number;
  readonly targetPort: number;
  readonly remaining: number;
  readonly active: boolean;
}

class DecoyTarget implements RescueDecoyTarget {
  targetWheel = -1;
  targetPort = -1;
  remaining = 0;
  commitRoom = -1;

  constructor(readonly actorIndex: number, private readonly actor: RescueActor) {}

  get room() { return this.actor.area === 'wheel' || this.actor.area === 'exit' ? -1 : this.actor.room; }
  get active() { return this.remaining > 0 && this.room === this.commitRoom && this.room >= 0; }

  clear() {
    this.targetWheel = this.targetPort = this.commitRoom = -1;
    this.remaining = 0;
  }
}

/** Sound selects an intention; ordinary navigation, blades and encounters still own every body. */
export class RescueCrankDecoy {
  readonly targets: readonly RescueDecoyTarget[];
  private readonly states: DecoyTarget[] = [];
  private readonly mouths;
  private readonly commitSeconds: number;

  constructor(private readonly puzzle: RescuePuzzle) {
    this.commitSeconds = puzzle.layout.crankDecoy!.commitSeconds;
    this.mouths = puzzle.layout.rooms.map((_, index) => rescueRoomMouths(puzzle.layout, index));
    for (let index = 0; index < puzzle.actors.length; index++)
      if (puzzle.actors[index].zombie) this.states.push(new DecoyTarget(index, puzzle.actors[index]));
    this.targets = this.states;
  }

  get active() {
    for (const state of this.states) if (state.remaining > 0) return true;
    return false;
  }

  private hunt(actor: RescueActor) {
    if (actor.motion === 'attacking') actor.resumeMotion = 'hunt';
    else actor.motion = 'hunt';
    actor.pathLength = actor.pathCursor = 0;
  }

  private attract(actor: RescueActor, state: DecoyTarget, wheel: number, port: number) {
    state.targetWheel = wheel; state.targetPort = port;
    state.commitRoom = actor.room; state.remaining = this.commitSeconds;
    // One endpoint is enough: RescueTraffic walks it through the existing room corner graph.
    actor.motion = 'walking'; actor.wheel = actor.queueWheel = wheel; actor.queuePort = port;
    actor.pathCursor = 0; actor.pathLength = 2;
    const target = this.puzzle.layout.wheels[wheel], angle = port * Math.PI / 2 + (actor.lane ? .12 : -.12);
    actor.path[0] = target.center[0] + Math.sin(angle) * (target.radius + .6);
    actor.path[1] = target.center[1] - Math.cos(angle) * (target.radius + .6);
  }

  update(dt: number) {
    for (const state of this.states) {
      const actor = this.puzzle.actors[state.actorIndex];
      if (state.remaining > 0) state.remaining = Math.max(0, state.remaining - dt);
      if (actor.state !== 'walking' || actor.area === 'exit' || actor.area === 'wheel' && actor.motion !== 'entering') {
        state.clear();
        continue;
      }
      // Admission is atomic with respect to intent. If a blade pushes the actor back out,
      // the same commitment resumes; a fully occupied compartment blocks all other sound.
      if (actor.area === 'wheel') continue;
      if (state.targetWheel >= 0 && (state.remaining === 0 || state.commitRoom !== actor.room)) {
        state.clear();
        this.hunt(actor);
      }
      if (!state.remaining && actor.motion !== 'attacking') {
        let wheel = -1, port = -1, strongest = 1e-9;
        for (const mouth of this.mouths[actor.room]) {
          const rotor = this.puzzle.wheels[mouth.wheel];
          const movement = Math.abs(rotor.angle - rotor.previousAngle);
          if (movement > strongest || movement === strongest && mouth.wheel < wheel) {
            strongest = movement; wheel = mouth.wheel; port = mouth.port;
          }
        }
        if (wheel >= 0) this.attract(actor, state, wheel, port);
      }
    }
  }

  clear() { for (const state of this.states) state.clear(); }
}
