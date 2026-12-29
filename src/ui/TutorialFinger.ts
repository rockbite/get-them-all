import { Container, Point } from 'pixi.js';
import type { HudKit } from './HudKit';

/** Position the fingertip in its parent's coordinates. */
export class TutorialFinger extends Container {
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly targetPoint = new Point();
  private time = 0;

  constructor(kit: HudKit) {
    super({ eventMode: 'none', visible: false });
    // Offset silhouettes give the hand a thin rim and a slightly deeper lower edge.
    for (const [x, y] of [[-.9, 0], [.9, 0], [0, -.9], [0, 1.5]]) {
      const rim = kit.icon(this, 'tutorial-finger', x, y, 49, 0x72513c);
      rim.anchor.set(.095, .06);
      rim.alpha = .84;
    }
    kit.icon(this, 'tutorial-finger', 0, 0, 49, 0xffffff).anchor.set(.095, .06);
  }

  /** Let a tap on the hand activate the same control as a tap on its face. */
  includeInHitArea(target: Container) {
    const button = target.hitArea!;
    const point = new Point();
    target.hitArea = { contains: (x, y) => {
      if (button.contains(x, y)) return true;
      if (!this.visible || this.destroyed) return false;
      this.toLocal(point.set(x, y), target, point);
      return this.getLocalBounds().containsPoint(point.x, point.y);
    } };
  }

  pointAt(x: number, y: number, dt: number) {
    this.time = this.visible ? this.time + dt : 0;
    this.visible = true;
    const lift = this.reducedMotion.matches ? 0 : 3 * (1 - Math.cos(this.time * 5));
    this.position.set(x + lift, y + lift);
  }

  /** Follow a retained HUD control through world movement, resize and dialog transitions. */
  pointAtControl(target: Container, dt: number) {
    const area = target.boundsArea!;
    this.targetPoint.set(area.x + area.width * .7, area.y + area.height * .65);
    this.parent!.toLocal(this.targetPoint, target, this.targetPoint);
    this.pointAt(this.targetPoint.x, this.targetPoint.y, dt);
  }
}
