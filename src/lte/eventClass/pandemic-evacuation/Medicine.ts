import {
  BufferGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Mesh, MeshBasicNodeMaterial,
  TSL, Vector3, type Group, type Object3D,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';

export const sprayStart = 1.35, impact = 2, sprayEnd = 3.38;
const vertical = new Vector3(0, 1, 0);
const descent = impact - sprayStart;
const clouds = 42, specks = 118, ground = 54, crosses = 14;
const particles = clouds + specks;
const quads = 1 + 2 * particles + ground + 4 * crosses;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// The same path supplies the aircraft and the release point of each particle.
// Once emitted, a puff stays behind as the aircraft flies on.
export function positionAt(t: number, out: Vector3) {
  const along = (t - sprayStart) / (sprayEnd - sprayStart) - .5;
  return out.set(-4.55 * along, 5.45 + .11 * Math.sin(t * 4.3), -.47 + 1.08 * along);
}

// A repeatable, even spread over a disc keeps both fans full when a flight resumes.
const samples = Array.from({ length: particles }, (_, i) => {
  const angle = i * 2.39996;
  const r = Math.sqrt((i * .754878) % 1);
  return { x: r * Math.cos(angle), z: r * Math.sin(angle), phase: (i * .618034) % 1 };
});

export class Medicine {
  private readonly positions = new Float32BufferAttribute(new Float32Array(quads * 12), 3).setUsage(DynamicDrawUsage);
  private readonly colors = new Float32BufferAttribute(new Float32Array(quads * 16), 4).setUsage(DynamicDrawUsage);
  private readonly mesh;
  private readonly emitter = new Vector3();
  private readonly origin = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private cursor = 0;

  constructor(private readonly scene: EventClassScene, private readonly parent: Group) {
    const g = new BufferGeometry();
    const uv = new Float32BufferAttribute(new Float32Array(quads * 8), 2);
    const indices: number[] = [];
    for (let i = 0; i < quads; i++) {
      const j = 4 * i;
      indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
      // Medical crosses use the opaque center of the same feathered disc.
      if (i < quads - 4 * crosses) {
        uv.setXY(j, -1, -1).setXY(j + 1, 1, -1).setXY(j + 2, 1, 1).setXY(j + 3, -1, 1);
      }
    }
    g.setIndex(indices);
    g.setAttribute('position', this.positions);
    g.setAttribute('color', this.colors);
    g.setAttribute('uv', uv);
    // The opaque clay batch cannot feather vapor. All mist, sparkles, healing
    // marks and the soft rotor shadow share one transparent draw.
    const mat = new MeshBasicNodeMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    });
    mat.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(1.65);
    mat.outputNode = scene.output;
    this.mesh = new Mesh(g, mat);
    this.mesh.name = 'Medicine';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    parent.add(this.mesh);
  }

  private quad(x: number, y: number, z: number, w: number, h: number,
    red: number, green: number, blue: number, alpha: number) {
    const { right, up } = this;
    for (let j = 0; j < 4; j++) {
      const a = j === 0 || j === 3 ? -w : w, b = j < 2 ? -h : h;
      this.positions.setXYZ(this.cursor, x + right.x * a + up.x * b,
        y + right.y * a + up.y * b, z + right.z * a + up.z * b);
      this.colors.setXYZW(this.cursor++, red, green, blue, alpha);
    }
  }

  private fan(t: number, cabin: Object3D, side: number, start: number, end: number) {
    // Outboard atomizers on the two short wings of the medical helicopter.
    const nozzle = this.emitter.set(-.31, -.70, side * 2.067).applyMatrix4(cabin.matrix).sub(cabin.position);
    const time = (t - sprayStart) / descent;
    for (let i = start; i < end; i++) {
      const seed = samples[i];
      const u = (time + seed.phase + (side > 0 ? .31 : 0)) % 1;
      const born = t - u * descent;
      const alpha = clamp((born - sprayStart) * 9) * clamp((sprayEnd - born) * 8);
      const p = positionAt(born, this.origin);
      const spread = u * (1.55 - .55 * u);
      const swirl = Math.sin(6 * born + seed.z * 4) * .25;
      const x = p.x + nozzle.x + (2.85 * seed.x + .44 * side + swirl) * spread - .34 * u;
      const y = (p.y + nozzle.y) * (1 - u) ** 1.32 + .27 * u;
      const z = p.z + nozzle.z * (1 - .64 * u) + (2 * seed.z + .72) * spread;
      if (i < clouds) {
        const radius = .29 + spread * (1.29 + .31 * seed.z);
        this.quad(x, y, z, radius, radius * .81, .045 + .35 * u, 1, .88, alpha * (.53 - .26 * u));
      } else {
        const r = (.043 + .038 * (1 + seed.z)) * (1 + .45 * u);
        const light = i % 3 === 0;
        this.quad(x, y, z, r, r * (1.45 - .42 * u), light ? 1.45 : .014, light ? 1.6 : .82, .97, alpha);
      }
    }
  }

  draw(t: number, cabin: Object3D) {
    this.cursor = 0;
    this.right.set(1, 0, 0);
    this.up.set(0, 0, 1);
    this.quad(cabin.position.x, .045, cabin.position.z, 2.4, 1.76, .045, .03, .09, .21);
    if (t >= sprayStart && t <= sprayEnd + descent + 1.25) {
      const { quaternion } = this.scene.camera;
      this.right.applyQuaternion(quaternion);
      this.up.set(0, 1, 0).applyQuaternion(quaternion);
      // Transform billboard axes into the aircraft path's local coordinates.
      const yaw = -this.parent.rotation.y;
      this.right.applyAxisAngle(vertical, yaw);
      this.up.applyAxisAngle(vertical, yaw);

      // Low clouds roll out over the pavement and dissipate behind the pass.
      for (let i = 0; i < ground; i++) {
        const u = ((t - sprayStart) / 1.08 + samples[i].phase) % 1;
        const born = t - u * 1.08 - descent;
        const p = positionAt(born, this.origin);
        const opacity = clamp((born - sprayStart) * 6) * clamp((sprayEnd - born) * 5) * Math.sin(Math.PI * u);
        const r = .9 + 1.6 * u;
        this.quad(p.x + samples[i].x * (3.4 + u), .36 + .52 * u, p.z + 1 + samples[i].z * (2 + u),
          r, r * .46, .25, 1.05, .88, .32 * opacity);
      }
      this.fan(t, cabin, -1, 0, clouds);
      this.fan(t, cabin, 1, 0, clouds);
      this.fan(t, cabin, -1, clouds, particles);
      this.fan(t, cabin, 1, clouds, particles);
      for (let i = 0; i < crosses; i++) {
        const u = clamp((t - impact - i * .143) / 1.29);
        const x = 2.3 - i * .36 + Math.sin(i * 2.4) * 2.27;
        const y = .72 + 1.87 * u, z = 1.1 + Math.cos(2.4 * i) * 1.86;
        const size = (.205 + .037 * (i % 3)) * Math.sin(Math.PI * u);
        for (let j = 0; j < 4; j++) {
          const edge = j < 2;
          const w = size * (edge ? 1.17 : 1), h = size * (edge ? .52 : .35);
          this.quad(x, y, z, j % 2 ? h : w, j % 2 ? w : h, edge ? 1.4 : .01, edge ? 1.5 : .78, edge ? 1.6 : .43, 1);
        }
      }
    }
    this.mesh.geometry.setDrawRange(0, this.cursor / 4 * 6);
    this.positions.needsUpdate = this.colors.needsUpdate = true;
  }
}
