import type { GameLabel } from './GameLabel';
import { Container, type NineSliceSprite, type Sprite } from 'pixi.js';
import { Vector3, type Camera } from 'three/webgpu';
import type { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import { HudKit, ink, placeInline } from './HudKit';

interface Payout {
  node: Container; plate: NineSliceSprite; label: GameLabel;
  /** The ring, the plus and the amount, in the order they are laid out. */
  run: [Sprite, Sprite, GameLabel];
  x: number; z: number; age: number;
}

export class GatePayouts {
  readonly root = new Container({eventMode: 'none'});
  private readonly pool: Payout[] = [];
  private readonly point = new Vector3();
  private index = 0;
  constructor(private readonly camera: Camera, kit: HudKit) {
    for (let i = 0; i < 18; i++) {
      const node = new Container();
      const plate = kit.panel(node, 'panel', -21, -12, 42, 25);
      const ring = kit.icon(node, 'ring', 0, 0, 8);
      const plus = kit.icon(node, 'plus', 0, 0, 6);
      const label = kit.label(node, '', 0, 0, 11, ink, true);
      node.visible = false;
      this.root.addChild(node);
      this.pool.push({ node, plate, label, run: [ring, plus, label], x: 0, z: 0, age: 2 });
    }
  }

  // Routine walker payouts stay silent. Reward flyouts own the ring drop and collection sounds.
  // The session reuses its amount for the next walker. Format it immediately.
  readonly reward = (x: number, z: number, rings: BigNumber) => {
    const p = this.pool[this.index];
    this.index = (this.index + 1) % this.pool.length;
    p.age = 0; p.x = x; p.z = z; p.label.text = rings.compareToNumber(1) < 0 ? rings.asString(3, false, true) : formatRings(rings);
    const width = placeInline(p.run, 0, 0, 2, .5);
    p.plate.width = Math.max(42, width + 14);
    p.plate.x = -p.plate.width / 2;
    p.node.visible = true;
  };

  clear() { for (const payout of this.pool) payout.node.visible = false; }
  update(dt: number, height: number) {
    for (const p of this.pool) {
      if (!p.node.visible) continue;
      p.age += dt;
      if (p.age >= 1.1) { p.node.visible = false; continue; }
      const pos = this.point.set(p.x, .9, p.z).project(this.camera);
      pos.x = (pos.x + 1) * 195;
      pos.y = (1 - pos.y) * height / 2;
      const t = p.age / 1.1;
      p.node.position.set(pos.x, pos.y - 29 * (1 - (1 - t) ** 3));
      p.node.scale.set(1 + .14 * Math.sin(Math.min(1, p.age / .22) * Math.PI));
      p.node.alpha = Math.min(1, (1.1 - p.age) / .32);
    }
  }
}
