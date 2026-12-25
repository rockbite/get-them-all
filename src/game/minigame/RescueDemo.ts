import type { RescueCrowdActor } from './RescueCrowd';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const ease = (t: number) => t * t * (3 - 2 * t);

/** A presentation-only cast: it never advances a puzzle or grants a reward. */
export class RescueDemo {
  readonly actors: RescueCrowdActor[] = Array.from({ length: 4 }, (_, i) => ({
    x: 0, z: 0, yaw: -Math.PI / 2, zombie: i >= 2, phase: i * .23, gaitSpeed: 0,
    state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
  }));
  readonly gate = { center: [1.1, 0], radius: 2.5, ports: [1, 3], nextRoom: -1 };
  time = 0;
  angle = 0;
  gemReveal = 0;
  gemPocket = 0;
  get complete() { return this.time >= 7; }
  get showingGems() { return this.time >= 4.7 && this.time < 6.5; }

  constructor() { this.pose(); }
  reset() { this.time = 0; this.pose(); }
  showProtection() { this.time = 7; this.pose(); }
  update(dt: number, reduced = false) {
    this.time = Math.min(7, this.time + Math.max(0, Math.min(.08, dt))); this.pose(reduced);
  }

  private pose(reduced = false) {
    // Reduced motion uses a short storyboard with the same lesson and completion gate.
    const t = !reduced ? this.time : this.time < 2.7 ? 0 : this.time < 4 ? 2.65
      : this.time < 4.7 ? 4.6 : this.time < 6.35 ? 5.5 : 7;
    const turn = ease(fraction(t, 2.7, 1.3));
    this.angle = -Math.PI / 2 * turn;
    this.gemReveal = ease(fraction(t, 4.7, .3));
    this.gemPocket = ease(fraction(t, 6, .35));
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i], lane = i % 2 === 0 ? -.4 : .4;
      if (!actor.zombie) {
        const walk = ease(fraction(t, .4 + i * .12, 2.1));
        const x = -4 + 3.45 * walk;
        actor.x = turn ? 1.1 - 1.65 * Math.cos(this.angle) - lane * Math.sin(this.angle) : x;
        actor.z = turn ? -1.65 * Math.sin(this.angle) + lane * Math.cos(this.angle) : lane;
        actor.yaw = -Math.PI / 2 - this.angle;
        actor.gaitSpeed = t > .4 + i * .12 && walk < 1 ? 1.5 : turn > 0 && turn < 1 ? .6 : 0;
        actor.celebration = 0;
      } else {
        const chase = ease(fraction(t, .65 + (i - 2) * .12, 2.5));
        const enter = ease(fraction(t, 3.8, .8));
        actor.x = -5.8 + 3.65 * chase + 1.6 * enter;
        actor.z = lane;
        actor.yaw = -Math.PI / 2;
        actor.gaitSpeed = chase > 0 && chase < 1 || enter > 0 && enter < 1 ? 1.4 : 0;
      }
      actor.phase = (t * 1.8 + i * .23) % (Math.PI * 2);
    }
  }
}
