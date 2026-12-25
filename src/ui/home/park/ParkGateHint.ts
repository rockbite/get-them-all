import type { HudKit } from '../../HudKit';
import { TutorialFinger } from '../../TutorialFinger';
import type { ParkCamera } from './ParkCamera';
import { parkLayout } from '../../../game/park/ParkCatalog';

const patience = 4, sweep = 2.1, rest = .7;

/** When people wait and the gate stays still, a finger circles it once every few seconds. */
export class ParkGateHint {
  readonly root: TutorialFinger;
  private readonly point = { x: 0, y: 0, visible: false };
  private idle = 0;
  private clock = 0;
  constructor(kit: HudKit, private readonly camera: ParkCamera, private readonly height: number) {
    this.root = new TutorialFinger(kit); this.root.visible = false;
  }

  update(dt: number, waiting: boolean) {
    this.idle = waiting ? this.idle + dt : 0;
    if (this.idle < patience) { this.root.visible = false; this.clock = 0; return; }
    this.clock = (this.clock + dt) % (sweep + rest);
    // The handle travels the way the crank turns: front, right, back.
    const t = Math.min(1, this.clock / sweep), angle = -.7 + (t * t * (3 - 2 * t)) * 3.6, radius = parkLayout.gateRadius * .74;
    this.camera.project(parkLayout.gate.x + Math.sin(angle) * radius, this.height, parkLayout.gate.z + Math.cos(angle) * radius, this.point);
    this.root.visible = this.point.visible && this.point.x > 12 && this.point.x < 378;
    this.root.position.set(this.point.x, this.point.y);
    this.root.alpha = Math.min(1, this.clock * 5, Math.max(0, (sweep + rest - this.clock) * 3));
  }
  clear() { this.idle = 0; this.root.visible = false; }
  destroy() { this.root.destroy({ children: true }); }
}
