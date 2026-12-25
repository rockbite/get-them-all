import { InstancedMesh, Matrix4, MeshBasicNodeMaterial, Shape, ShapeGeometry, Vector3, type Node } from 'three/webgpu';
import { parkAttraction } from '../../../game/park/ParkCatalog';
import type { ParkCamera } from './ParkCamera';

/** Retained decorative pool: reward accounting is owned by the save/simulation, never by this FX cap. */
export class ParkHappinessFx {
  readonly mesh: InstancedMesh;
  private readonly positions = new Float32Array(64 * 3);
  private readonly ages = new Float32Array(64).fill(2);
  private cursor = 0;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();

  constructor(output: Node) {
    const shape = new Shape();
    shape.moveTo(0, -.38);
    shape.bezierCurveTo(-.12, -.19, -.48, .01, -.40, .27);
    shape.bezierCurveTo(-.34, .49, -.08, .49, 0, .28);
    shape.bezierCurveTo(.08, .49, .34, .49, .40, .27);
    shape.bezierCurveTo(.48, .01, .12, -.19, 0, -.38);
    const material = new MeshBasicNodeMaterial({ color: 0xff5792 });
    material.outputNode = output;
    this.mesh = new InstancedMesh(new ShapeGeometry(shape, 12), material, 64);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  emit(id: number) {
    const a = parkAttraction(id), slot = this.cursor++ % 64;
    this.positions[slot * 3] = a.position.x + (slot % 3 - 1) * .26;
    this.positions[slot * 3 + 1] = a.key === 'ferris' ? 2 : 1.2;
    this.positions[slot * 3 + 2] = a.position.z + a.footprint.depth * .25;
    this.ages[slot] = 0;
  }

  update(dt: number, camera: ParkCamera) {
    let count = 0;
    const b = camera.bounds;
    for (let i = 0; i < 64; i++) {
      const age = this.ages[i] += dt;
      if (age >= 1.7) continue;
      const x = this.positions[i * 3], z = this.positions[i * 3 + 2];
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const size = Math.min(1, age / .14) * Math.min(1, (1.7 - age) / .4) * .48;
      this.position.set(x + Math.sin(age * 3 + i) * .10, this.positions[i * 3 + 1] + age * .8, z);
      this.scale.setScalar(size);
      this.matrix.compose(this.position, camera.camera.quaternion, this.scale);
      this.mesh.setMatrixAt(count++, this.matrix);
    }
    this.mesh.count = count;
    if (count) this.mesh.instanceMatrix.needsUpdate = true;
  }

  destroy() { this.mesh.geometry.dispose(); (this.mesh.material as MeshBasicNodeMaterial).dispose(); }
}
