import { Vector3 } from 'three/webgpu';
import type { World } from '../World';
import type { GameSession } from '../GameSession';
import { managerDef, managerRoster } from './ManagerEconomy';
import type { GroundPoint } from '../gate/GateContact';
import { stationKind } from '../stations/StationLayout';
import { fieldCenterY, type FieldCard } from './FieldManagers';

interface ManagerBinding { id: string; art: string }
export interface ManagerHit { id: string; location: 'station' | 'wall' }
interface StationManagerBinding extends ManagerBinding { index: number }
interface StationManagerSource {
  world: World;
  stations(): StationManagerBinding[];
  wallManagers(): ManagerBinding[];
  splitWallManagers?: boolean;
}

function campaignSource(game: GameSession): StationManagerSource {
  return {
    world: game.world,
    stations: () => !game.managersUnlocked ? [] : game.run.stationLevels.flatMap((level, index) => {
      if (!level) return [];
      const kind = stationKind(game.level, index);
      const manager = managerRoster.find(m => m.scope === 'station' && m.transports[0] === kind);
      return manager && game.data.managers[manager.id]?.level ? [{ id: manager.id, art: manager.id, index }] : [];
    }),
    // Saved roster entries retain the order in which managers were recruited.
    wallManagers: () => !game.managersUnlocked ? [] : Object.keys(game.data.managers).filter(id => {
      const { scope } = managerDef(id);
      return scope === 'group' || scope === 'global';
    }).map(id => ({ id, art: id })),
  };
}

export class StationManagers {
  private key = '';
  private plaza?: World['plaza'];
  private bindings: (FieldCard & { center: GroundPoint; target: ManagerHit })[] = [];
  private readonly point = new Vector3();
  private readonly visitorPosition = new Vector3();
  private readonly source: StationManagerSource;

  constructor(source: GameSession | StationManagerSource) {
    this.source = 'stations' in source ? source : campaignSource(source);
  }

  refresh(visitor?: FieldCard) {
    const { world } = this.source;
    const stations = this.source.stations();
    const row = this.source.wallManagers();
    const key = stations.map(s => s.index + '/' + s.id + '/' + s.art).join(',') + '/' +
      row.map(m => m.id + '/' + m.art).join(',') + '/' + (visitor?.id ?? '');
    const plaza = world.plaza;
    if (key === this.key && plaza === this.plaza) return;
    this.plaza = plaza;
    this.key = key;
    const spots = world.gate.setWallManagerCount(row.length, this.source.splitWallManagers);
    const bind = (manager: ManagerBinding, location: ManagerHit['location'], center: GroundPoint) => ({
      target: { id: manager.id, location }, id: manager.art, center, position: this.worldPosition(center, new Vector3()),
    });
    this.bindings = plaza ? stations.map(s => bind(s, 'station', plaza.places[s.index].managerPosition)) : [];
    this.bindings.push(...row.map((manager, i) => bind(manager, 'wall', spots[i])));
    plaza?.standing.setManagerCenters(this.bindings.map(b => b.center));
    if (visitor) this.visitorPosition.copy(visitor.position);
    world.fieldManagers.set(visitor ? [...this.bindings, visitor] : this.bindings);
  }

  private worldPosition(center: GroundPoint, target: Vector3) {
    const { gate } = this.source.world;
    return target.set(gate.offsetX + center.x, .045, gate.offsetZ + center.z);
  }

  place(visitor?: FieldCard) {
    if (visitor && !this.visitorPosition.equals(visitor.position)) {
      this.visitorPosition.copy(visitor.position);
      this.source.world.fieldManagers.move(this.bindings.length, visitor.position);
    }
    for (let i = 0; i < this.bindings.length; i++) {
      const { center, position } = this.bindings[i];
      this.worldPosition(center, this.point);
      if (position.equals(this.point)) continue;
      position.copy(this.point);
      this.source.world.fieldManagers.move(i, position);
    }
  }

  wallManagerHead(id: string) {
    const binding = this.bindings.find(({ target }) => target.location === 'wall' && target.id === id);
    if (!binding) return;
    this.point.copy(binding.position);
    this.point.y += 2 * fieldCenterY;
    return this.point.project(this.source.world.camera);
  }

  at(x: number, y: number, height: number) {
    let hit: ManagerHit | undefined, nearest = Infinity;
    for (const { position, target } of this.bindings) {
      this.point.copy(position);
      this.point.y += fieldCenterY;
      this.point.project(this.source.world.camera);
      const distance = Math.hypot((this.point.x / 2 - x) * 390, (-this.point.y / 2 - y) * height);
      if (distance <= 22 && distance < nearest) { hit = target; nearest = distance; }
    }
    return hit;
  }

  destroy() {
    this.source.world.gate.setWallManagerCount(0);
    this.plaza?.standing.setManagerCenters([]);
    this.source.world.fieldManagers.set([]);
    this.bindings = [];
  }
}
