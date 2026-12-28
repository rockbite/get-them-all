const quarter = Math.PI / 2;

/** A shared charge for every door of one attempt. One unit pays for a quarter turn, in either direction. */
export class RescueEnergy {
  remaining: number;
  /** Seconds since the charge ran out. */
  emptyFor = 0;

  constructor(readonly capacity: number) { this.remaining = capacity; }

  get empty() { return this.remaining === 0; }
  /** Whole units left, as shown to the player. A quarter turn counts as finished a hair before its exact angle. */
  get units() { return Math.max(0, Math.ceil(this.remaining - .04)); }

  /** Pays for a turn and returns how far the remaining charge can really take the door. */
  spend(radians: number) {
    const paid = Math.min(this.remaining, Math.abs(radians) / quarter);
    this.remaining -= paid;
    if (this.remaining < 1e-6) this.remaining = 0;
    return Math.sign(radians) * paid * quarter;
  }
}
