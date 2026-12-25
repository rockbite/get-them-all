import type { RescueActor } from './RescuePuzzle';

/** A visible countdown: the planks weaken once the timers start, then let the den into the room. */
export class RescueWoodenDoor {
  age = 0;
  /** Seconds since the planks gave way, for the burst animation. */
  brokenAge = 0;
  broken = false;

  constructor(readonly room: number, readonly seconds: number, readonly zombies: readonly RescueActor[]) {}

  get remaining() { return Math.max(0, this.seconds - this.age); }
  get damage() { return this.age / this.seconds; }

  /** Returns true once, on the step that breaks the door. */
  advance(dt: number, running: boolean) {
    if (this.broken) { this.brokenAge += dt; return false; }
    if (!running) return false;
    this.age = Math.min(this.seconds, this.age + dt);
    // Repeated sixtieths and hundred-twentieths must reach the same authored second.
    if (this.seconds - this.age > 1e-6) return false;
    this.age = this.seconds;
    return this.broken = true;
  }
}
