import { Box3, Group, Mesh } from 'three/webgpu';
import { parkAttractions, type ParkAttraction, type ParkAttractionKey } from '../../../game/park/ParkCatalog';
import type { ParkRideRuntime, ParkVisitor } from '../../../game/park/ParkTypes';
import { clamp01, plotTop } from '../../../game/park/ParkRideShapes';
import { ParkMaterials, ParkShapeBatch, parkColors as C, roundedPlatform, disposeParkGeometry } from './ParkGeometry';
import { ParkAssembly, ParkLock, type PieceLanding } from './ParkAssembly';
import { ParkPuffs } from './ParkPuffs';
import { ParkRideMotion } from './ParkRideMotion';
import { buildRide, pivoted, type RideModel } from './ParkRideModels';
import type { ParkCamera } from './ParkCamera';

interface AttractionCell {
  definition: ParkAttraction; root: Group; base: Mesh; built: RideModel; motion: ParkRideMotion;
  completed: number; available: boolean; slotReveal: number;
  height: number; assembly?: ParkAssembly; reveal: number; revealEnd: number; final: boolean; cheer: number;
}
/** Plinth outline: corner radius, or a number of lobes. */
const plinths: Record<ParkAttractionKey, readonly [radius: number, lobes: number]> = {
  slide: [1.5, 0], trampoline: [.9, 0], teacups: [0, 14], ferris: [1.1, 0], bumper: [1.3, 0], swings: [2.4, 0], stage: [1.9, 0],
};
const none: readonly ParkVisitor[] = [];

function lockModel(materials: ParkMaterials) {
  const body = new ParkShapeBatch(materials), shackle = new ParkShapeBatch(materials);
  body.box(1.24, 1.04, .56, C.orange, 0, 0, 0, .24);
  body.ball(.15, C.dark, 0, .1, .25, 1, .5); body.bar(0, .04, .26, 0, -.25, .26, .06, C.dark, .1);
  shackle.tube([[-.34, .3, 0], [-.34, .74, 0], [-.22, 1.0, 0], [0, 1.1, 0], [.22, 1.0, 0], [.34, .74, 0], [.34, .3, 0]], .115, C.bright);
  return new ParkLock(materials, body.finish(), pivoted(shackle.finish(), 0, 0, 0), plotTop + .78);
}

/** Finished rides, plus the one dusty plot that comes next. */
export class ParkAttractions {
  readonly root = new Group();
  /** Fires for each piece that slams home, in park coordinates. */
  onLand?: (landing: PieceLanding) => void;
  onUnlock?: () => void;
  onFinish?: (id: number) => void;
  private readonly cells: AttractionCell[] = [];
  private readonly lock: ParkLock;

  constructor(private readonly materials: ParkMaterials, readonly puffs = new ParkPuffs(materials.output)) {
    this.root.add(puffs.mesh);
    this.lock = lockModel(materials); this.lock.hide(); this.root.add(this.lock.root);
    for (const definition of parkAttractions) {
      const b = new ParkShapeBatch(materials), { width, depth } = definition.footprint, [radius, lobes] = plinths[definition.key];
      b.add(roundedPlatform(width, depth, .2, radius, lobes), C.ivory);
      const root = b.finish(), base = root.children[0] as Mesh;
      base.material = materials.wake(C.ivory);
      root.position.set(definition.position.x, 0, definition.position.z);
      const built = buildRide(materials, definition);
      for (const part of definition.parts) for (const key of part.visuals)
        if (!built.parts[key]?.length) throw Error('Missing park visual stage: ' + definition.key + ':' + key);
      const height = new Box3().setFromObject(built.root).max.y;
      for (const groups of Object.values(built.parts)) for (const group of groups) group.visible = false;
      root.add(built.root); this.root.add(root); root.visible = false;
      this.cells.push({ definition, root, base, built, motion: new ParkRideMotion(definition, built, this.puffs), height, completed: 0,
        available: false, slotReveal: -1, reveal: -1, revealEnd: 0, final: false, cheer: -1 });
    }
  }

  setProgress(counts: readonly number[], revealNext = false) {
    const next = this.cells.findIndex((c, i) => counts[i] < c.definition.parts.length);
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i], total = c.definition.parts.length, available = counts[i] === total || i === next;
      const fresh = available && !c.available;
      if (fresh && revealNext) c.slotReveal = 0;
      const changed = fresh || c.completed !== counts[i];
      c.available = available; c.completed = counts[i];
      if (c.reveal >= 0) continue;
      this.showParts(c);
      c.base.userData.wake = c.completed ? 1 : .12;
      if (available && c.completed < total) {
        if (!c.assembly) this.assemble(c);
        if (changed || !c.assembly!.root.children.length) c.assembly!.showRubble(c.completed);
        if (!c.completed) {
          this.lock.root.position.set(c.definition.position.x, 0, c.definition.position.z + .35);
          this.lock.show(revealNext);
        } else this.lock.hide();
      } else if (c.assembly) { c.assembly.dispose(); c.assembly = undefined; }
    }
    if (next < 0) this.lock.hide();
  }

  private showParts(c: AttractionCell, count = c.completed) {
    c.definition.parts.forEach((part, p) => { for (const key of part.visuals) for (const group of c.built.parts[key]) group.visible = p < count; });
  }

  private assemble(c: AttractionCell) {
    const { x, z } = c.definition.position, cos = Math.cos(c.definition.facing), sin = Math.sin(c.definition.facing);
    c.assembly = new ParkAssembly(this.materials, c.definition, c.built, landing => {
      const px = x + landing.x * cos + landing.z * sin, pz = z - landing.x * sin + landing.z * cos;
      this.puffs.dust(px, landing.y, pz, Math.min(1.9, landing.radius), Math.round(5 + Math.min(9, landing.radius * 4)));
      this.onLand?.({ ...landing, x: px, z: pz });
    });
    c.built.root.add(c.assembly.root);
  }

  available(id: number) { return this.cells[id - 1]?.available ?? false; }
  height(id: number) { return this.cells[id - 1].height; }
  get lockFalling() { return this.lock.falling; }
  get busy() { return this.cells.some(c => c.reveal >= 0); }

  /** Plays one paid part and returns its full running time. */
  animatePart(id: number, completed: number) {
    const c = this.cells[id - 1], first = completed === 1;
    if (!c.assembly) this.assemble(c);
    c.available = true; c.completed = completed; c.final = completed === c.definition.parts.length;
    this.showParts(c, completed - 1);
    if (first) {
      this.lock.root.position.set(c.definition.position.x, 0, c.definition.position.z + .35);
      this.lock.burst = () => {
        this.puffs.confetti(this.lock.root.position.x, this.lock.root.position.y + .4, this.lock.root.position.z, 22, .8); this.onUnlock?.();
      };
      this.lock.open();
    }
    c.reveal = 0; c.cheer = -1;
    c.revealEnd = c.assembly!.begin(completed - 1, first ? .8 : .3) + (c.final ? .95 : 0);
    return c.revealEnd;
  }

  update(dt: number, rides: readonly ParkRideRuntime[], camera: ParkCamera, visitors: readonly ParkVisitor[] = none) {
    const b = camera.bounds;
    this.lock.update(dt);
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i], a = c.definition;
      const within = a.position.x + a.footprint.width / 2 > b.minX && a.position.x - a.footprint.width / 2 < b.maxX
        && a.position.z + a.footprint.depth / 2 > b.minZ && a.position.z - a.footprint.depth / 2 < b.maxZ;
      c.root.visible = within && c.available;
      if (c.slotReveal >= 0) {
        c.slotReveal = Math.min(1, c.slotReveal + dt / .7);
        const t = c.slotReveal, scale = 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
        c.root.scale.setScalar(Math.max(.01, scale));
        if (t === 1) c.slotReveal = -1;
      }
      if (c.reveal >= 0) this.build(c, dt);
      if (within && c.available && c.reveal < 0 && c.completed === a.parts.length) c.motion.update(rides[i], visitors, dt);
    }
    this.puffs.update(dt);
  }

  private build(c: AttractionCell, dt: number) {
    c.reveal += dt;
    if (c.completed === 1) c.base.userData.wake = .12 + .88 * clamp01((c.reveal - .78) / .35);
    c.assembly!.update(dt);
    if (!c.assembly!.busy) {
      this.showParts(c);
      if (c.final && c.cheer < 0) {
        c.cheer = 0;
        const { x, z } = c.definition.position;
        for (const side of [-1, 1]) this.puffs.confetti(x + side * c.definition.footprint.width * .36, .9, z + .8, 34, 1.15);
        this.onFinish?.(c.definition.id);
      }
    }
    if (c.cheer >= 0) {
      // The finished ride gives one deep, happy squash.
      c.cheer += dt;
      const ring = Math.exp(-c.cheer * 5) * Math.sin(c.cheer * 15) * .15;
      c.built.root.scale.set(1 + ring * .5, 1 - ring, 1 + ring * .5);
    }
    if (c.reveal < c.revealEnd) return;
    c.reveal = c.cheer = -1; c.built.root.scale.setScalar(1); c.base.userData.wake = 1;
    this.showParts(c);
    if (c.final) { c.assembly!.dispose(); c.assembly = undefined; }
  }

  inspect() { return this.cells.map(c => ({ id: c.definition.id, available: c.available, completed: c.completed, visible: c.root.visible })); }

  destroy() {
    for (const c of this.cells) c.assembly?.dispose();
    disposeParkGeometry(this.root); this.puffs.dispose();
  }
}
