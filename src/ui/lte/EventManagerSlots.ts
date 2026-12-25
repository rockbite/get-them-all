import { Container, Graphics } from 'pixi.js';
import { Vector3 } from 'three/webgpu';
import type { World } from '../../game/World';
import { fieldCenterY } from '../../game/managers/FieldManagers';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { HudKit } from '../HudKit';

/** Project the slot at the manager's feet and keep its tap target attached as the camera moves. */
export class EventManagerSlots {
  readonly root = new Container({ eventMode: 'none' });
  private readonly point = new Vector3();
  private readonly slots;

  constructor(private readonly world: World, private readonly economy: EventEconomy, kit: HudKit) {
    this.slots = economy.model.stations.map(() => {
      const root = this.root.addChild(new Container({ visible: false }));
      const outline = root.addChild(new Graphics());
      const corners = [[-18, 0], [0, -8], [18, 0], [0, 8]];
      corners.forEach(([x, y], i) => {
        const [endX, endY] = corners[(i + 1) % corners.length];
        for (const start of [0, .5]) {
          outline.moveTo(x + (endX - x) * start, y + (endY - y) * start)
            .lineTo(x + (endX - x) * (start + .32), y + (endY - y) * (start + .32));
        }
      });
      outline.stroke({ color: 0x685b53, width: 2, cap: 'round' });
      const badge = root.addChild(new Container());
      kit.panel(badge, 'panel', -11, -11, 22, 22);
      const automate = kit.icon(badge, 'automate', 0, -1, 12);
      return { root, outline, badge, automate };
    });
  }

  update(height: number) {
    const { model } = this.economy;
    for (const station of model.stations) {
      const { root, outline, badge, automate } = this.slots[station.slot];
      const center = this.world.plaza?.places[station.slot]?.managerPosition;
      const owned = station.automation.managerLevel > 0;
      root.visible = !!center && (owned || station.state !== 'locked') && !!station.automation.managerId &&
        station.automation.state !== 'automated' && station.automation.state !== 'unavailable';
      if (!center || !root.visible) continue;
      const { gate, camera } = this.world;
      const x = gate.offsetX + center.x, z = gate.offsetZ + center.z;
      this.point.set(x, .045, z).project(camera);
      root.position.set((1 + this.point.x) * 195, (1 - this.point.y) * height / 2);
      outline.visible = !owned;
      badge.visible = owned;
      if (!owned) continue;
      automate.tint = station.automation.state === 'available' ? 0x487338 : 0x756658;
      this.point.set(x, .045 + 2 * fieldCenterY, z).project(camera);
      badge.position.set((1 + this.point.x) * 195 - root.x, (1 - this.point.y) * height / 2 - root.y - 9);
    }
  }

  at(x: number, y: number, height: number) {
    const px = (x + .5) * 390, py = (y + .5) * height;
    for (const station of this.economy.model.stations) {
      const { root, outline, badge } = this.slots[station.slot];
      if (!root.visible) continue;
      const dx = px - root.x, dy = py - root.y;
      if ((outline.visible && Math.abs(dx) <= 22 && Math.abs(dy) <= 22) ||
          (badge.visible && Math.abs(dx - badge.x) <= 12 && Math.abs(dy - badge.y) <= 12)) return station.id;
    }
  }
}
