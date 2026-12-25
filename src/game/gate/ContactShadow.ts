import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial, Sphere, Vector3 } from 'three/webgpu';
import { BarrierRun, RunFrame } from './BarrierGeometry';

// Sample a soft contact lobe across a run, then cap it with a semicircle at both ends.
const widths = [0, .07, .19, .37, .64, 1];
const density = [1, .70, .39, .20, .067, 0];
const half = widths.length;
const columns = 2 * half;
const fanSteps = 12;

/** The lobe on its own: white vertices whose alpha fades outwards from each run. */
export class ContactShadowGeometry extends BufferGeometry {
  private readonly frame = new RunFrame();
  private readonly vertices: BufferAttribute;

  constructor(private readonly runs: BarrierRun[]) {
    super();
    const indices: number[] = [], colors: number[] = [];
    let count = 0;
    function addPoint(alpha: number) {
      colors.push(1, 1, 1, alpha);
      return count++;
    }
    function connectRows(a: number, b: number, n: number) {
      for (let k = 0; k < n - 1; k++) indices.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
    }
    for (const run of runs) {
      const steps = run.curved || run.swept ? run.steps : 1;
      for (let j = 0; j <= steps; j++) {
        const start = count;
        for (let col = 0; col < columns; col++) {
          addPoint(density[col < half ? half - 1 - col : col - half]);
        }
        if (j > 0) connectRows(start - columns, start, columns);
      }
      for (let end = 0; end < 2; end++) {
        const center = addPoint(1);
        for (let j = 0; j <= fanSteps; j++) {
          const start = count;
          for (const alpha of density) addPoint(alpha);
          if (j > 0) {
            indices.push(center, start - half, start);
            connectRows(start - half, start, half);
          }
        }
      }
    }
    this.vertices = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
    this.setAttribute('position', this.vertices);
    this.setAttribute('color', new BufferAttribute(new Float32Array(colors), 4));
    this.setIndex(indices);
    this.boundingSphere = new Sphere(new Vector3(), 1);
  }

  reshape(bound: number, blur: number) {
    let index = 0;
    for (const run of this.runs) {
      const steps = run.curved || run.swept ? run.steps : 1;
      if (!run.active) {
        const end = index + (steps + 1) * columns + 2 * (1 + (fanSteps + 1) * half);
        this.vertices.array.fill(0, index * 3, end * 3);
        index = end;
        continue;
      }
      for (let j = 0; j <= steps; j++) {
        const base = run.thicknessAt(j / steps) * .37;
        this.frame.sample(run, run.length * j / steps);
        const { x, z, tx, tz } = this.frame;
        for (let col = 0; col < columns; col++) {
          const k = col < half ? half - 1 - col : col - half;
          const u = (col < half ? -1 : 1) * (base + blur * widths[k]);
          this.vertices.setXYZ(index++, x + tz * u, 0, z - tx * u);
        }
      }
      for (let end = 0; end < 2; end++) {
        const base = run.thicknessAt(end) * .37;
        this.frame.sample(run, end * run.length);
        const { x, z, tx, tz } = this.frame;
        this.vertices.setXYZ(index++, x, 0, z);
        for (let j = 0; j <= fanSteps; j++) {
          const phi = j * Math.PI / fanSteps;
          const fwd = Math.sin(phi) * (end === 0 ? -1 : 1), side = Math.cos(phi);
          for (const width of widths) {
            const offset = base + blur * width;
            this.vertices.setXYZ(index++, x + (tx * fwd + tz * side) * offset, 0, z + (tz * fwd - tx * side) * offset);
          }
        }
      }
    }
    this.vertices.needsUpdate = true;
    this.boundingSphere!.radius = bound;
  }
}

/** A lobe drawn on its own, for shapes that change or need their own shader. */
export class ContactShadow extends Mesh<ContactShadowGeometry, MeshBasicNodeMaterial> {
  constructor(runs: BarrierRun[]) {
    super(new ContactShadowGeometry(runs), new MeshBasicNodeMaterial({
      color: 0x59422b, transparent: true, vertexColors: true, depthWrite: false,
      side: DoubleSide, forceSinglePass: true,
    }));
    this.renderOrder = 1;
  }

  reshape(bound: number, blur: number) {
    this.geometry.reshape(bound, blur);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
