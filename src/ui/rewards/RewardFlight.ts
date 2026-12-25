import type { Sprite } from 'pixi.js';
import { playResourceSound, type ResourceKind } from '../../audio/ResourceSound';
import { rewardPresented } from './rewardPresented';

const touchDown = .6, bounceTime = .11, collectAt = .85;
const clampX = (x: number) => Math.max(12, Math.min(378, x));

/** One pooled atlas sprite, tossed at the claim site before it arcs into a HUD widget. */
export class RewardFlight {
  active = false;
  private age = 0;
  private x = 0;
  private y = 0;
  private dropX = 0;
  private dropY = 0;
  private peak = 0;
  private bend = 0;
  private tilt = 0;
  private spin = 0;
  private duration = 0;
  private scale = 1;
  private dropped = false;
  private resource: ResourceKind = 'rings';

  constructor(readonly sprite: Sprite) {
    sprite.visible = false;
  }

  start(x: number, y: number, index: number, count: number, scale: number, ring: boolean, delay = 0, resource: ResourceKind = 'rings') {
    const lane = count > 1 ? index / (count - 1) - .5 : 0;
    this.x = x;
    this.y = y;
    this.dropX = clampX(x + lane * 117 + (Math.random() - .5) * 32);
    this.dropY = y + 19 + Math.random() * 7;
    this.peak = 23 + Math.random() * 32;
    this.bend = (Math.random() - .5) * 76;
    this.tilt = (Math.random() - .5) * 1.35;
    this.spin = (Math.random() < .5 ? -1 : 1) * (ring ? Math.PI * 2.4 : .34);
    this.duration = .765 + Math.random() * .159;
    this.age = -(delay + index * .025 + Math.random() * .065);
    this.scale = scale;
    this.active = true;
    this.dropped = false;
    this.resource = resource;
    this.sprite.visible = false;
  }

  clear() {
    this.active = this.sprite.visible = false;
  }

  /** Returns true once, on arrival. The destination is sampled in the current HUD layout. */
  update(dt: number, targetX: number, targetY: number) {
    if (!this.active) return false;
    this.age += dt;
    if (this.age < 0) return false;
    if (this.age >= collectAt + this.duration) {
      if (rewardPresented(this.sprite.parent)) playResourceSound(this.resource, 'collect');
      this.clear();
      return true;
    }
    if (!this.dropped && this.age >= touchDown) {
      this.dropped = true;
      if (this.age < collectAt && rewardPresented(this.sprite.parent)) playResourceSound(this.resource, 'drop');
    }

    const sprite = this.sprite;
    sprite.visible = true;
    if (this.age < collectAt) {
      const t = Math.min(1, this.age / touchDown);
      const bounce = Math.min(1, Math.max(0, (this.age - touchDown) / bounceTime));
      const pop = Math.min(1, this.age / .04);
      // A ballistic toss, then a small second hop with a squash on each contact.
      const lift = 4 * t * (1 - t) * this.peak + 4 * bounce * (1 - bounce) * 10;
      const impact = this.age - touchDown;
      const squash = impact < 0 ? 0 : .12 * Math.max(0, 1 - impact / .06)
        + .06 * Math.max(0, 1 - Math.abs(impact - bounceTime) / .035);
      sprite.position.set(this.x + (this.dropX - this.x) * t, this.y + (this.dropY - this.y) * t - lift);
      sprite.rotation = this.tilt * t;
      const size = this.scale * (1 - .3 * (1 - pop) ** 3);
      sprite.scale.set(size * (1 + squash), size * (1 - squash));
      sprite.alpha = pop;
    } else {
      const raw = (this.age - collectAt) / this.duration;
      const t = raw < .5 ? 2 * raw * raw : 1 - 2 * (1 - raw) ** 2;
      const u = 1 - t;
      const cx = clampX((this.dropX + targetX) * .5 + this.bend);
      const cy = Math.max(12, Math.min(this.dropY, targetY) - 72);
      sprite.position.set(
        u * u * this.dropX + 2 * u * t * cx + t * t * targetX,
        u * u * this.dropY + 2 * u * t * cy + t * t * targetY,
      );
      sprite.rotation = this.tilt + this.spin * raw;
      sprite.scale.set(this.scale);
      sprite.alpha = Math.min(1, (1 - raw) / .14);
    }
    return false;
  }
}
