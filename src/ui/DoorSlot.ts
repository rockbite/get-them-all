import type { GameLabel } from './GameLabel';
import { t } from '../localization';
import { Container, Graphics, type Sprite } from 'pixi.js';
import type { BigNumber } from '../game-data/BigNumber';
import { formatPrice } from '../game-data/formatAmount';
import { HudKit, ink, muted, shortOnLight } from './HudKit';
import type { DoorUpgrade } from './UpgradeDock';
import { creamPlate, doorDock } from './hud/doorDockArt';

const outBack = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const half = doorDock.slot / 2;

/**
 * Where each part's art sits in Figma's 58 × 58 "HUD/Door slot": the centre of its painted bounds,
 * from the slot centre, and its longer side. Figma draws every part in a 40 × 40 icon at (9, 2).
 */
const iconArt: Record<DoorUpgrade, { x: number; y: number; extent: number }> = {
  gear: { x: 0, y: -7.1, extent: 35.6 },
  flywheel: { x: 0, y: -7, extent: 33.8 },
  motor: { x: .6, y: -8.9, extent: 33.8 },
  size: { x: .8, y: -7, extent: 36.6 },
  blade: { x: 0, y: -6.1, extent: 31.3 },
};
// The price pill: "Track" 36 × 14, #e8d8c5, radius 7, at (11, 40). The ring is 15 × 14 and the price is
// Asap ExtraBold 12 in ink, 2 after it; "Max" is the same type in the muted brown.
const pill = { y: 40 + 7 - half, height: 14, minWidth: 36, color: 0xe8d8c5, gap: 2, ring: 14, pad: 6 };
/** Figma's upgrade alert hangs off the slot's top-right corner: 22 across, centred at (51, 2). */
export const doorAlert = { x: 51 - half, y: 2 - half, size: 18 };

export class DoorSlot {
  readonly root = new Container();
  readonly icon: Sprite;
  private readonly track = new Graphics();
  private readonly cost = new Container();
  private readonly price: GameLabel;
  private readonly ring;
  private trackWidth = 0;
  enter = 0;
  pulse = 1;
  shake = 1;
  ready = false;

  constructor(kit: HudKit, readonly id: DoorUpgrade, readonly x: number) {
    creamPlate(kit, this.root, -half, -half, doorDock.slot, doorDock.slot);
    const art = iconArt[id];
    this.icon = kit.icon(this.root, `door-${id}`, art.x, art.y, art.extent, 0xffffff);
    this.root.addChild(this.track);
    this.ring = kit.icon(this.cost, 'ring', pill.ring / 2, 0, pill.ring);
    this.price = kit.label(this.cost, '', pill.ring + pill.gap, 0, 12, ink, true);
    this.cost.y = pill.y;
    this.root.addChild(this.cost);
    this.root.visible = false;
  }
  bind(price: BigNumber | undefined, ready: boolean, _chosen: boolean, delay: number) {
    this.ring.visible = price !== undefined;
    if (!this.root.visible) this.enter = -delay;
    else if (ready && !this.ready) this.pulse = 0;
    this.ready = ready;
    this.price.text = price ? formatPrice(price) : t('Max');
    this.price.x = this.ring.visible ? pill.ring + pill.gap : 0;
    const content = this.price.x + this.price.width;
    this.cost.x = -content / 2;
    this.price.tint = !price ? muted : ready ? ink : shortOnLight;
    const width = Math.max(pill.minWidth, Math.ceil(content) + pill.pad * 2);
    if (width !== this.trackWidth) {
      this.trackWidth = width;
      this.track.clear().roundRect(-width / 2, pill.y - pill.height / 2, width, pill.height, pill.height / 2).fill(pill.color);
    }
    this.root.visible = true;
  }
  animate(dt: number) {
    this.enter += dt;
    const t = Math.max(0, Math.min(1, this.enter / .42));
    this.pulse = Math.min(1, this.pulse + dt / .62);
    this.shake = Math.min(1, this.shake + dt / .35);
    const bounce = Math.sin(this.pulse * 3 * Math.PI) * (1 - this.pulse) ** 2;
    const shake = Math.sin(this.shake * 6 * Math.PI) * (1 - this.shake) ** 2;
    this.root.alpha = Math.min(1, Math.max(0, this.enter / .12));
    this.root.scale.set(Math.max(.01, outBack(t)) * (1 + .22 * bounce));
    this.root.position.set(this.x + 4 * shake, (1 - t) ** 2 * 13);
    this.icon.rotation = (1 - t) ** 2 * -.34 + .14 * bounce;
  }
}
