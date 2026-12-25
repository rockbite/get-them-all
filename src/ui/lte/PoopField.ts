import { Container, Graphics } from 'pixi.js';
import { Vector3 } from 'three/webgpu';
import type { World } from '../../game/World';
import { poopLanding } from './poopLanding';
import { EXIT_ANGLE } from '../../game/gate/GateContact';
import type { PoopDelivery } from '../../lte/contract/swordHolder';
import { t } from '../../localization';
import { cleanDuration, PoopMotion } from './PoopMotion';
import { playerSaveKey } from '../../storage/playerSaveScope';
import { HudInput } from '../HudInput';
import type { HudKit } from '../HudKit';

const exitX = Math.cos(EXIT_ANGLE), exitZ = Math.sin(EXIT_ANGLE);

export class PoopField {
  readonly root = new Container({ label: 'Sword deliveries' });
  private readonly point = new Vector3();
  private readonly drops = new Map<string, ReturnType<PoopField['create']>>();
  private room = Infinity;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly seenKey = playerSaveKey('seen-event-deliveries');
  private seen = new Set<string>();
  constructor(
    private kit: HudKit,
    private world: World,
    private inspect: (drop: PoopDelivery) => void,
    private store: Storage
  ) {
    try {
      const ids: unknown = JSON.parse(store.getItem(this.seenKey) ?? '[]');
      if (Array.isArray(ids)) this.seen = new Set(ids.filter((id) => typeof id === 'string'));
    } catch {
      /* Arrival motion still works with storage disabled. */
    }
  }
  private saveSeen() {
    try {
      this.store.setItem(this.seenKey, JSON.stringify([...this.seen]));
    } catch {
      /* Cosmetic device state. */
    }
  }

  private create(drop: PoopDelivery, slot: number, batchIndex: number) {
    const node = this.root.addChild(new Container());
    const shadow = node.addChild(new Graphics().ellipse(0, 0, 15, 4).fill({ color: 0x3b2419, alpha: 0.24 }));
    const sprite = this.kit.icon(node, 'event-poop', 0, 0, 36, 0xffffff);
    sprite.anchor.set(0.5, 1);
    const input = new HudInput(node);
    input.set(
      'poop',
      { x: -22, y: -41, width: 44, height: 46 },
      { label: t('Special Delivery'), activate: () => this.inspect(drop) }
    );
    const seed = Number.parseInt(drop.id.slice(0, 8), 16);
    return {
      node,
      input,
      motion: new PoopMotion(sprite, shadow, seed),
      slot,
      landing: poopLanding(slot, seed),
      rank: drop.rank,
      age: this.seen.has(drop.id) ? 1 : -(batchIndex % 6) * 0.105,
      leaving: -1,
    };
  }

  sync(inbox: readonly PoopDelivery[]) {
    const live = new Set(inbox.map((d) => d.id));
    for (const [id, drop] of this.drops)
      if (!live.has(id) && drop.leaving < 0) {
        drop.leaving = 0;
        drop.motion.startClean();
        drop.input.root.visible = false;
      }
    const count = this.seen.size;
    for (const id of this.seen) if (!live.has(id)) this.seen.delete(id);
    if (count !== this.seen.size) this.saveSeen();
    const occupied = new Set(Array.from(this.drops.values(), (d) => d.slot));
    let slot = 0, batchIndex = 0;
    for (const delivery of inbox) {
      if (this.drops.has(delivery.id)) continue;
      while (occupied.has(slot)) slot++;
      const drop = this.create(delivery, slot++, batchIndex++);
      for (const other of this.drops.values()) this.reserveRoom(drop, other);
      this.drops.set(delivery.id, drop);
    }
  }

  private reserveRoom(a: ReturnType<PoopField['create']>, b: ReturnType<PoopField['create']>) {
    const distance = Math.hypot(a.landing.x - b.landing.x, a.landing.z - b.landing.z);
    this.room = Math.min(this.room, distance);
  }

  update(dt: number, h: number) {
    const { gate, camera } = this.world;
    const pixels = (390 * camera.zoom) / (camera.right - camera.left);
    // The shortest projected ground direction is foreshortened by the camera elevation.
    const floorPixels = pixels * Math.abs(camera.matrixWorld.elements[9]);
    let firstSeen = false, removed = false;
    for (const [id, d] of this.drops) {
      if (d.leaving >= 0 && (d.leaving += dt) >= cleanDuration) {
        d.input.destroy();
        d.node.destroy({ children: true });
        this.drops.delete(id);
        removed = true;
        continue;
      }
      const p = this.point
        .set(
          gate.offsetX + exitX * gate.radius + d.landing.x,
          0.06,
          gate.offsetZ + exitZ * gate.radius + d.landing.z
        )
        .project(camera);
      d.node.position.set((p.x + 1) * 195, ((1 - p.y) * h) / 2);
      const visible = p.x > -1.2 && p.x < 1.2 && d.node.y > 148 && d.node.y < h + 16;
      d.node.renderable = visible;
      if (!visible) continue;
      if (d.leaving < 0 && !this.seen.has(id)) {
        this.seen.add(id);
        firstSeen = true;
      }
      d.age += dt;
      const extent =
        Math.min(62, Math.max(23, pixels * 2.2), this.room * floorPixels * 0.48) * (d.rank === 1 ? 1 : d.rank === 2 ? 0.8 : 0.63);
      d.node.scale.set(extent / 36);
      d.motion.update(d.age, d.leaving, this.reduced.matches);
    }
    if (removed) {
      const remaining = Array.from(this.drops.values());
      this.room = Infinity;
      for (let a = 0; a < remaining.length; a++)
        for (let b = a + 1; b < remaining.length; b++) this.reserveRoom(remaining[a], remaining[b]);
    }
    if (firstSeen) this.saveSeen();
  }
  destroy() {
    for (const d of this.drops.values()) d.input.destroy();
    this.drops.clear();
    this.root.destroy({ children: true });
  }
}
