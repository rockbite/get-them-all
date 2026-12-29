import type { RescueDelayedDriveLayout } from './RescueLayout';
import type { RescueWheel } from './RescuePuzzle';

/** Delayed boards use fixed physics ticks so a bounded history cannot lose a fast input sequence. */
export const delayedDriveStep = 1 / 120;
export const maxRescueDriveDelay = 10;

/** Stable read-only presentation view. Radians describe the follower's committed motion. */
export interface RescueDelayedDriveState extends RescueDelayedDriveLayout {
  readonly pendingRadians: number;
  readonly pendingTravel: number;
  readonly pendingPositiveRadians: number;
  readonly pendingNegativeRadians: number;
  readonly nextSeconds: number;
  readonly nextDirection: -1 | 0 | 1;
  readonly angularSpeed: number;
}

class DelayedLink implements RescueDelayedDriveState {
  readonly driver: number;
  readonly follower: number;
  readonly delay: number;
  private readonly starts: Float64Array;
  private readonly radians: Float64Array;
  private readonly ends: Float64Array;
  private head = 0;
  private count = 0;
  pendingPositiveRadians = 0;
  pendingNegativeRadians = 0;
  nextSeconds = 0;
  nextDirection: -1 | 0 | 1 = 0;
  angularSpeed = 0;

  constructor(layout: RescueDelayedDriveLayout) {
    this.driver = layout.driver; this.follower = layout.follower; this.delay = layout.delay;
    // At most one source sample per tick; two extra slots cover fractional-delay boundaries.
    const capacity = Math.ceil(layout.delay / delayedDriveStep) + 2;
    this.starts = new Float64Array(capacity);
    this.ends = new Float64Array(capacity);
    this.radians = new Float64Array(capacity);
  }

  get pendingRadians() { return this.pendingPositiveRadians - this.pendingNegativeRadians; }
  get pendingTravel() { return this.pendingPositiveRadians + this.pendingNegativeRadians; }

  step(time: number, wheels: readonly RescueWheel[]) {
    const dt = delayedDriveStep, end = time + dt;
    const driver = wheels[this.driver], follower = wheels[this.follower];
    const delta = -(driver.angle - driver.previousAngle);
    if (delta) {
      if (this.count === this.starts.length) throw Error('Delayed rescue drive history overflow');
      const tail = (this.head + this.count++) % this.starts.length;
      this.starts[tail] = time + this.delay;
      this.ends[tail] = end + this.delay;
      this.radians[tail] = delta;
      if (delta > 0) this.pendingPositiveRadians += delta;
      else this.pendingNegativeRadians -= delta;
    }
    let travel = 0;
    while (this.count && this.starts[this.head] < end - 1e-10) {
      const index = this.head, from = this.starts[index], to = this.ends[index];
      const consumed = Math.min(end, to) - from;
      const amount = this.radians[index] * Math.min(1, consumed / (to - from));
      travel += amount;
      if (amount > 0) this.pendingPositiveRadians = Math.max(0, this.pendingPositiveRadians - amount);
      else this.pendingNegativeRadians = Math.max(0, this.pendingNegativeRadians + amount);
      if (to <= end + 1e-10) {
        this.head = (index + 1) % this.starts.length;
        this.count--;
      } else {
        this.starts[index] = end;
        this.radians[index] -= amount;
        break;
      }
    }
    if (!this.count) this.pendingPositiveRadians = this.pendingNegativeRadians = 0;
    this.nextSeconds = this.count ? Math.max(0, this.starts[this.head] - end) : 0;
    this.nextDirection = this.count ? Math.sign(this.radians[this.head]) as -1 | 1 : 0;
    this.angularSpeed = travel / dt;
    follower.angularSpeed = this.angularSpeed;
    follower.angle += travel;
  }

  clear() {
    this.head = this.count = 0;
    this.pendingPositiveRadians = this.pendingNegativeRadians = this.nextSeconds = this.angularSpeed = 0;
    this.nextDirection = 0;
  }
}

/** Replays actual source movement, not unsampled handle input, on the shared simulation clock. */
export class RescueDelayedDrive {
  readonly states: readonly RescueDelayedDriveState[];
  private readonly links: DelayedLink[];
  private readonly followers: Uint8Array;
  private ticks = 0;

  constructor(layouts: readonly RescueDelayedDriveLayout[], wheelCount: number) {
    this.links = layouts.map(layout => new DelayedLink(layout));
    this.states = this.links;
    this.followers = new Uint8Array(wheelCount);
    for (const link of this.links) this.followers[link.follower] = 1;
  }

  isFollower(wheel: number) { return this.followers[wheel] === 1; }
  get pending() {
    for (const link of this.links) if (link.pendingTravel > 0) return true;
    return false;
  }

  step(wheels: readonly RescueWheel[]) {
    const time = this.ticks++ * delayedDriveStep;
    for (const link of this.links) link.step(time, wheels);
  }

  clear() {
    this.ticks = 0;
    for (const link of this.links) link.clear();
  }
}
