import { Group } from 'three/webgpu';
import { parkAttractions, type ParkAttraction } from '../../../game/park/ParkCatalog';
import type { ParkRideRuntime } from '../../../game/park/ParkTypes';
import { sampleParkRidePose } from '../../../game/park/ParkRideBehaviors';
import { ParkMaterials, ParkShapeBatch, parkColors as C, roundedPlatform, disposeParkGeometry } from './ParkGeometry';
import { bumperModel, slideModel, stageModel, swingsModel, teacupModel, trampolineModel, type RideModel } from './ParkRideModels';
import { ferrisModel, poseFerris } from './ParkFerris';
import type { ParkCamera } from './ParkCamera';

interface AttractionCell {
  definition: ParkAttraction; root: Group; built: RideModel;
  completed: number; available: boolean; reveal: number; slotReveal: number;
  revealing: Group[]; final: boolean;
}
const builders = { trampoline: trampolineModel, slide: slideModel, teacups: teacupModel,
  bumper: bumperModel, swings: swingsModel, stage: stageModel };

/** Independently visible stage batches keep real paid geometry through reloads. */
export class ParkAttractions {
  readonly root = new Group();
  private readonly cells: AttractionCell[] = [];
  private readonly pose = { x: 0, y: 0, z: 0, yaw: 0, animation: 'idle' as const, animationTime: 0 };

  constructor(materials: ParkMaterials) {
    for (const definition of parkAttractions) {
      const b = new ParkShapeBatch(materials), { width, depth } = definition.footprint;
      b.add(roundedPlatform(width, depth, .20, definition.key === 'teacups' ? 1.5 : .68), C.ivory);
      const root = b.finish(); root.position.set(definition.position.x, 0, definition.position.z);
      const built = definition.key === 'ferris' ? ferrisModel(materials, definition.capacity) : builders[definition.key](materials);
      for (const part of definition.parts) for (const key of part.visuals) {
        if (!built.parts[key]?.length) throw Error('Missing park visual stage: ' + definition.key + ':' + key);
      }
      for (const groups of Object.values(built.parts)) for (const group of groups) group.visible = false;
      root.add(built.root); this.root.add(root); root.visible = false;
      this.cells.push({ definition, root, built, completed: 0, available: false, reveal: -1,
        slotReveal: -1, revealing: [], final: false });
    }
  }

  setProgress(counts: readonly number[], revealNext = false) {
    const next = this.cells.findIndex((c, i) => counts[i] < c.definition.parts.length);
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i], available = counts[i] === c.definition.parts.length || i === next;
      if (available && !c.available && revealNext) c.slotReveal = 0;
      c.available = available; c.completed = counts[i];
      for (let p = 0; p < c.definition.parts.length; p++)
        for (const key of c.definition.parts[p].visuals)
          for (const group of c.built.parts[key]) group.visible = p < c.completed;
    }
  }

  available(id: number) { return this.cells[id - 1]?.available ?? false; }
  get busy() { return this.cells.some(c => c.reveal >= 0); }

  animatePart(id: number, completed: number) {
    const c = this.cells[id - 1];
    c.completed = completed; c.reveal = 0; c.final = completed === c.definition.parts.length;
    c.revealing.length = 0;
    for (const key of c.definition.parts[completed - 1].visuals) for (const group of c.built.parts[key]) {
      group.visible = true; group.scale.setScalar(.01); c.revealing.push(group);
    }
  }

  update(dt: number, rides: readonly ParkRideRuntime[], camera: ParkCamera) {
    const b = camera.bounds;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i], ride = rides[i], a = c.definition;
      const within = a.position.x + a.footprint.width / 2 > b.minX && a.position.x - a.footprint.width / 2 < b.maxX
        && a.position.z + a.footprint.depth / 2 > b.minZ && a.position.z - a.footprint.depth / 2 < b.maxZ;
      c.root.visible = within && c.available;
      if (c.slotReveal >= 0) {
        c.slotReveal = Math.min(1, c.slotReveal + dt / .7);
        const t = c.slotReveal, scale = 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
        c.root.scale.setScalar(Math.max(.01, scale));
        if (t === 1) c.slotReveal = -1;
      }
      if (c.reveal >= 0) {
        c.reveal += dt;
        const t = Math.min(1, c.reveal / .7);
        const scale = 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
        for (const group of c.revealing) group.scale.setScalar(Math.max(.01, scale));
        if (c.final && c.reveal > .7) {
          const pulse = Math.sin(Math.min(1, (c.reveal - .7) / .7) * Math.PI) * .06;
          c.built.root.scale.setScalar(1 + pulse);
        }
        if (c.reveal >= 1.5) { c.reveal = -1; c.built.root.scale.setScalar(1); }
      }
      if (!within || !c.available) continue;
      const model = c.built;
      switch (a.key) {
        case 'trampoline': if (c.reveal >= 0) break; model.moving[0].scale.y = 1 + (ride.occupied ? Math.sin(ride.clock * 5) * .025 : 0); break;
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

  inspect() { return this.cells.map(c => ({ id: c.definition.id, available: c.available, completed: c.completed, visible: c.root.visible })); }

  destroy() { disposeParkGeometry(this.root); }
}
