import { Group } from 'three/webgpu';
import { parkAttractions, parkLayout } from '../../../game/park/ParkCatalog';
import type { ParkSimulation } from '../../../game/park/ParkSimulation';
import { ParkMaterials, ParkShapeBatch, parkColors as C, disposeParkGeometry } from './ParkGeometry';

/** Ground stays continuous white. Only arrows and the permitted return-area divider describe the loop. */
export class ParkGround {
  readonly root = new Group();
  private route = new Group();
  private ids: number[] = [];
  private initialized = false;
  private readonly points = new Float64Array(128);

  constructor(private readonly materials: ParkMaterials) {
    this.root.add(this.route);
  }

  update(sim: ParkSimulation) {
    let changed = !this.initialized || this.ids.length !== sim.operationalIds.length;
    for (let i = 0; i < sim.operationalIds.length; i++) if (this.ids[i] !== sim.operationalIds[i]) changed = true;
    if (!changed) return;
    this.initialized = true;
    this.ids.length = 0;
    for (let i = 0; i < sim.operationalIds.length; i++) this.ids.push(sim.operationalIds[i]);
    this.root.remove(this.route); disposeParkGeometry(this.route);
    const b = new ParkShapeBatch(this.materials);
    if (this.ids.length) {
      const start = parkLayout.start;
      let x = start.x, z = start.z;
      for (let i = 0; i < this.ids.length; i++) {
        const a = parkAttractions[this.ids[i] - 1];
        this.path(b, sim, x, z, a.position.x + a.entry.x, a.position.z + a.entry.z);
        x = a.position.x + a.exit.x; z = a.position.z + a.exit.z;
      }
      const returnZ = sim.navigation.returnZ;
      this.path(b, sim, x, z, parkLayout.returnX, returnZ);
      this.path(b, sim, parkLayout.returnX, returnZ, parkLayout.gate.x, parkLayout.gate.z - parkLayout.gateRadius - .4);
      this.path(b, sim, parkLayout.gate.x, parkLayout.gate.z + parkLayout.gateRadius + .7, start.x, start.z);
      const end = 1.5, begin = returnZ + .7;
      b.box(.25, .22, end - begin, C.ivory, parkLayout.dividerX, .12, (end + begin) / 2, .10);
    }
    this.route = b.finish(); this.root.add(this.route);
  }

  private path(b: ParkShapeBatch, sim: ParkSimulation, x: number, z: number, tx: number, tz: number) {
    const count = sim.navigation.plan(x, z, tx, tz, this.points);
    for (let i = 0; i < count; i++) {
      const nx = this.points[i * 2], nz = this.points[i * 2 + 1];
      const length = Math.hypot(nx - x, nz - z);
      if (length > .75) {
        const steps = Math.max(1, Math.floor(length / 2.6));
        for (let j = 0; j < steps; j++) {
          const f = (j + .5) / steps;
          this.arrow(b, x + (nx - x) * f, z + (nz - z) * f, Math.atan2(nx - x, nz - z));
        }
      }
      x = nx; z = nz;
    }
  }

  private arrow(b: ParkShapeBatch, x: number, z: number, yaw: number) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (let n = 0; n < 2; n++) {
      const offset = (n - .5) * .18;
      const tipX = x + s * (.12 + offset), tipZ = z + c * (.12 + offset);
      for (const side of [-1, 1]) {
        const tailX = x + c * side * .15 + s * (-.06 + offset);
        const tailZ = z - s * side * .15 + c * (-.06 + offset);
        b.bar(tailX, .029, tailZ, tipX, .029, tipZ, .024, C.orange);
      }
    }
  }

  destroy() { disposeParkGeometry(this.root); }
}
