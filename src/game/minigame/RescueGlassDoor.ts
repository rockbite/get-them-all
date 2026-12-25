import type { RescueWheelLayout } from './RescueLayout';

/** A zombie this close to the panes makes them slide aside. */
export const rescueGlassSensor = 1.5;
/** Seconds without anyone passing before a door the player opened closes again. */
export const rescueGlassCloseDelay = 1;
/** Someone this close to the panes is still in the doorway, so they stay apart. */
export const rescueGlassDoorway = .45;

/** An automatic shop door across a corridor: zombies trip its sensor, people wait until the player opens it for them. */
export class RescueGlassDoor {
  /** Opened by the player; it closes by itself once nobody has passed for a while. */
  opened = false;
  private idle = 0;
  /** 0 while the panes meet, 1 once they are fully apart. */
  slide = 0;
  /** Horizontal direction from the revolving door it leads to, back up the corridor. */
  readonly ux: number;
  readonly uz: number;

  constructor(readonly room: number, private readonly wheel: RescueWheelLayout, port: number, readonly distance: number) {
    this.ux = Math.round(Math.sin(port * Math.PI / 2)); this.uz = -Math.round(Math.cos(port * Math.PI / 2));
  }

  get x() { return this.wheel.center[0] + this.ux * this.distance; }
  get z() { return this.wheel.center[1] + this.uz * this.distance; }

  /** Signed distance up the corridor: positive on the side where people wait. */
  before(x: number, z: number) { return (x - this.x) * this.ux + (z - this.z) * this.uz; }

  open() { this.opened = true; this.idle = 0; }

  /** `sensed` says a zombie sets it off, `passing` that anyone is using it. */
  advance(dt: number, sensed: boolean, passing: boolean) {
    this.idle = passing ? 0 : this.idle + dt;
    if (this.idle > rescueGlassCloseDelay) this.opened = false;
    const step = dt / .3;
    this.slide = Math.max(0, Math.min(1, this.slide + (this.opened || sensed ? step : -step)));
  }
}
