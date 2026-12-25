import { Group } from 'three/webgpu';
import { parkAttractions, type ParkAttraction } from '../../../game/park/ParkCatalog';
import type { ParkRideRuntime } from '../../../game/park/ParkTypes';
import { sampleParkRidePose } from '../../../game/park/ParkRideBehaviors';
import { ParkMaterials, ParkShapeBatch, parkColors as C, roundedPlatform, disposeParkGeometry } from './ParkGeometry';
import { bumperModel, slideModel, stageModel, swingsModel, teacupModel, trampolineModel, type RideModel } from './ParkRideModels';
import { ferrisModel, poseFerris } from './ParkFerris';
import type { ParkCamera } from './ParkCamera';

interface AttractionCell {
  definition: ParkAttraction; root: Group; built: RideModel; construction: Group;
  reveal: number; revealed: boolean; operational: boolean;
}
const builders = { trampoline: trampolineModel, slide: slideModel, teacups: teacupModel,
  bumper: bumperModel, swings: swingsModel, stage: stageModel };

/** Stable cells own appearance; simulation owns capacity, clocks and rider placement. */
export class ParkAttractions {
  readonly root = new Group();
  private readonly cells: AttractionCell[] = [];
  private readonly pose = { x: 0, y: 0, z: 0, yaw: 0, animation: 'idle' as const, animationTime: 0 };

  constructor(materials: ParkMaterials) {
    for (const definition of parkAttractions) {
      const b = new ParkShapeBatch(materials);
      const { width, depth } = definition.footprint;
      b.add(roundedPlatform(width, depth, .20, definition.key === 'teacups' ? 1.5 : .68), C.ivory);
      const root = b.finish(); root.position.set(definition.position.x, 0, definition.position.z);
      const built = definition.key === 'ferris' ? ferrisModel(materials, definition.capacity) : builders[definition.key](materials);
      const construction = this.makeConstruction(materials, definition);
      root.add(built.root, construction); this.root.add(root);
      built.root.visible = false;
      this.cells.push({ definition, root, built, construction, reveal: -1, revealed: false, operational: false });
    }
  }

  private makeConstruction(materials: ParkMaterials, a: ParkAttraction) {
    const b = new ParkShapeBatch(materials), w = a.footprint.width, d = a.footprint.depth;
    if (a.key === 'ferris') {
      b.bar(-1.55, .3, -.4, 0, 3.65, -.4, .16, C.cream);
      b.bar(1.55, .3, -.4, 0, 3.65, -.4, .16, C.cream);
      b.box(.8, .44, .72, C.orange, -1.45, .48, 1.6, .16);
      b.box(.8, .44, .72, C.orange, -.44, .48, 1.83, .16);
    } else if (a.key === 'slide') {
      for (let i = 0; i < 5; i++) b.box(.8, .14, .43, C.cream, -.45, .3 + i * .19, 1.15 - i * .42);
    } else if (a.key === 'trampoline') {
      b.box(w - .65, .13, d - .7, C.cream, 0, .32, 0, .065);
    } else if (a.key === 'swings') {
      b.bar(-1.3, .26, -.5, -1.3, 1.45, -.5, .09, C.cream);
      b.bar(1.3, .26, -.5, 1.3, 1.45, -.5, .09, C.cream);
    } else if (a.key === 'stage') b.box(2.9, .18, .30, C.cream, 0, .4, -.8);
    else b.cylinder(Math.min(w, d) * .30, .10, C.cream, 0, .30);
    b.box(.55, .45, .52, C.ivory, w * .23, .48, d * .16);
    b.box(.55, .45, .52, C.ivory, w * .23 - .55, .48, d * .16);
    b.box(.55, .45, .52, C.ivory, w * .23 - .27, .93, d * .16);
    b.box(1.0, .12, .22, C.orange, .3, .34, d * .31);
    b.box(.8, .12, .22, C.orange, .2, .47, d * .31);
    return b.finish();
  }

  get busy() { for (const c of this.cells) if (c.reveal >= 0 && c.reveal < 2) return true; return false; }
  animateUnlock(id: number) {
    const cell = this.cells[id - 1];
    if (!cell || cell.revealed) return;
    cell.reveal = 0; cell.built.root.visible = true;
  }

  update(dt: number, rides: readonly ParkRideRuntime[], camera: ParkCamera) {
    const b = camera.bounds;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i], ride = rides[i], a = c.definition;
      const within = a.position.x + a.footprint.width / 2 > b.minX && a.position.x - a.footprint.width / 2 < b.maxX
        && a.position.z + a.footprint.depth / 2 > b.minZ && a.position.z - a.footprint.depth / 2 < b.maxZ;
      c.root.visible = within;
      if (ride.operational && c.reveal < 0) { c.revealed = true; c.operational = true; }
      if (ride.operational && c.reveal >= 2) c.operational = true;
      if (!ride.operational && c.operational) {
        c.revealed = false; c.operational = false; c.reveal = -1;
        c.built.root.scale.setScalar(1); c.construction.scale.setScalar(1);
      }
      if (c.reveal >= 0 && c.reveal < 2) {
        c.reveal = Math.min(2, c.reveal + dt);
        const t = Math.min(1, c.reveal / 1.4), ease = t * t * (3 - 2 * t);
        c.built.root.scale.set(1, Math.max(.02, ease), 1);
        c.built.root.position.y = (1 - ease) * -.12;
        c.construction.scale.setScalar(Math.max(.001, 1 - c.reveal / .55));
        if (c.reveal === 2) c.revealed = true;
      }
      c.built.root.visible = c.revealed || c.reveal >= 0;
      c.construction.visible = !c.revealed && c.reveal < .55;
      if (!within || !c.built.root.visible) continue;
      const model = c.built;
      switch (a.key) {
        case 'trampoline': model.moving[0].scale.y = 1 + (ride.occupied ? Math.sin(ride.clock * 5) * .025 : 0); break;
        case 'teacups': model.moving[0].rotation.y = ride.angle; break;
        case 'ferris': poseFerris(model, ride.angle, a.capacity); break;
        case 'bumper':
          for (let s = 0; s < model.moving.length; s++) {
            sampleParkRidePose(a, s, ride.progress, this.pose, ride.angle);
            model.moving[s].position.set(this.pose.x - a.position.x, 0, this.pose.z - a.position.z);
            model.moving[s].rotation.y = this.pose.yaw;
          }
          break;
        case 'swings':
          for (let s = 0; s < model.moving.length; s++) {
            const p = ride.progress;
            model.moving[s].rotation.x = -Math.sin(p * Math.PI * 6 + s * Math.PI) * Math.sin(p * Math.PI) * .7;
          }
          break;
      }
    }
  }

  destroy() { disposeParkGeometry(this.root); }
}
