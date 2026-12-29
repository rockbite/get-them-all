import { Container, type Sprite } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import type { RescueRust } from '../../game/minigame/RescueRust';
import { pulse } from '../../platform/native/GameHaptics';
import type { GameLabel } from '../GameLabel';
import { type HudKit, ink, shortOnLight } from '../HudKit';

const size = 25;

/** What a badge shows; the lesson has a scripted door, the game a real one. */
export type RustState = Pick<RescueRust, 'remaining' | 'jammed'>;
/** The middle of a door on screen and half its width. */
export interface RustDoorSpot { x: number; y: number; rx: number }

/** The turns a rusty door has left, on its hub; a lock once it has jammed. */
class RustBadge {
  readonly root;
  private readonly body;
  private readonly count: GameLabel;
  private readonly lock: Sprite;
  private remaining = -1;
  private jammed = false;
  private pop = 0;

  constructor(kit: HudKit, parent: Container) {
    this.root = parent.addChild(new Container());
    this.body = this.root.addChild(new Container());
    kit.pill(this.body, -size / 2, -size / 2, size, size);
    this.count = kit.label(this.body, '', 0, 0, 17, ink, 'black', .5);
    this.lock = kit.icon(this.body, 'lock', 0, -1, 15, shortOnLight);
  }

  update(dt: number, state: RustState, spot: RustDoorSpot, quiet: boolean, still: boolean) {
    if (state.jammed && !this.jammed) {
      this.pop = 1;
      if (!quiet) { playSound('rustJam'); pulse('crisp', .6); }
    } else if (state.remaining !== this.remaining) {
      this.pop = 1;
      if (!quiet && state.remaining > 0) playSound('rustTurn');
    }
    this.jammed = state.jammed; this.remaining = state.remaining;
    this.count.visible = !state.jammed; this.lock.visible = state.jammed;
    this.count.text = String(state.remaining);
    this.count.tint = state.remaining <= 1 ? shortOnLight : ink;
    this.pop = Math.max(0, this.pop - dt / .3);
    this.root.position.set(spot.x, spot.y - spot.rx * .24);
    this.root.scale.set(Math.min(1.1, spot.rx / 40));
    this.body.scale.set(1 + (still ? 0 : .4 * this.pop ** 2));
  }
}

export class RescueRustBadges {
  readonly root = new Container({ label: 'Rusty doors', eventMode: 'none' });
  private readonly badges = new Map<number, RustBadge>();
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private quiet = true;

  constructor(private readonly kit: HudKit, parent: Container) { parent.addChild(this.root); }

  /** The next update shows the doors as they are, without sounds. */
  reset() {
    for (const badge of this.badges.values()) badge.root.destroy({ children: true });
    this.badges.clear(); this.quiet = true;
  }

  update(dt: number, doors: readonly (RustState | undefined)[], spots: readonly RustDoorSpot[]) {
    doors.forEach((door, i) => {
      if (!door) return;
      let badge = this.badges.get(i);
      if (!badge) this.badges.set(i, badge = new RustBadge(this.kit, this.root));
      badge.update(dt, door, spots[i], this.quiet, this.reduced.matches);
    });
    this.quiet = false;
  }

  destroy() { this.root.destroy({ children: true }); }
}
