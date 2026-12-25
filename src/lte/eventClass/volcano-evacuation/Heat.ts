import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  TSL,
  Vector3,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { ease } from './Timing';

const sparks = 19;
const shadow = new Color(0x26182f),
  fire = new Color(0xff520b),
  gold = new Color(0xffdc3e);
const whiteHot = new Color(0xfff39d);
const rose = new Color(0xd66069),
  plum = new Color(0x644467),
  ash = new Color(0x86698a);
const puffs = 7,
  sides = 11;
const tau = 2 * Math.PI;

// A puff has a convex crown, a warm lower rim and a feathered silhouette.
// The three radial bands inside the lip use solid UVs. Only the outside
// ring samples the same radial falloff as the sparks and pools of light.
function smokeShell() {
  const points = [];
  for (const radius of [0, 0.46, 0.76, 0.89, 1]) {
    for (let j = 0; j < (radius ? sides : 1); j++) {
      const a = (j * tau) / sides;
      const x = Math.cos(a) * radius,
        y = Math.sin(a) * radius;
      const depth = Math.sqrt(1 - radius * radius);
      const key = Math.max(0, -0.38 * x + 0.72 * y + 0.58 * depth);
      points.push({
        x,
        y,
        depth,
        edge: radius === 1 ? 1 : radius === 0.89 ? 0.56 : 0,
        shade: 0.39 + 0.98 * key + 0.17 * depth,
        rim: Math.max(0, -0.23 * x - 0.94 * y + 0.19 * depth) ** 2,
      });
    }
  }
  return points;
}
const shell = smokeShell();
const vertices = puffs * 2 * shell.length + (6 + 2 * sparks) * 4;

// Smoke, soft contact, reflected lava and drifting cinders need translucent
// falloff. All share one depth-tested draw on the existing colour target.
export class Heat {
  private readonly p = new Float32BufferAttribute(new Float32Array(vertices * 3), 3);
  private readonly c = new Float32BufferAttribute(new Float32Array(vertices * 4), 4);
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly front = new Vector3();
  private readonly shadowOrigin = new Vector3();
  private readonly tint = new Color();
  private readonly geometry = new BufferGeometry();
  private cursor = 0;

  constructor(private readonly scene: EventClassScene) {
    const g = this.geometry,
      uv: number[] = [],
      indices: number[] = [];
    function spots(count: number) {
      for (let j = 0; j < count; j++) {
        const i = uv.length / 2;
        uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
      }
    }
    spots(3);
    for (let i = 0; i < puffs * 2; i++) {
      const center = uv.length / 2;
      for (const pt of shell) uv.push(pt.x * pt.edge, pt.y * pt.edge);
      for (let j = 0; j < sides; j++) {
        let a = center + 1 + j,
          b = center + 1 + ((j + 1) % sides);
        indices.push(center, a, b);
        for (let row = 1; row < 4; row++) {
          indices.push(a, a + sides, b, b, a + sides, b + sides);
          a += sides;
          b += sides;
        }
      }
    }
    spots(3 + 2 * sparks);
    g.setAttribute('position', this.p);
    g.setAttribute('color', this.c);
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    const material = new MeshBasicNodeMaterial({
      side: DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
    });
    material.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(2);
    material.outputNode = scene.output;
    const mesh = new Mesh(g, material);
    mesh.name = 'Crater heat';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    scene.root.add(mesh);
  }

  private spot(x: number, y: number, z: number, r: number, tint: Color, alpha: number, stretch = 1, tilt = 0) {
    const { right, up, p, c } = this;
    for (let j = 0; j < 4; j++) {
      const v = (j < 2 ? -r : r) * stretch;
      const u = (j === 0 || j === 3 ? -r : r) + tilt * v;
      p.setXYZ(this.cursor, x + u * right.x + v * up.x, y + u * right.y + v * up.y, z + u * right.z + v * up.z);
      c.setXYZW(this.cursor++, tint.r, tint.g, tint.b, alpha);
    }
  }

  private puff(x: number, y: number, z: number, radius: number, opacity: number, bounce: number) {
    const { right, up, front, tint, p, c } = this;
    for (let i = 0; i < shell.length; i++) {
      const pt = shell[i],
        u = pt.x * radius,
        v = pt.y * radius * 0.92,
        d = pt.depth * radius * 0.57;
      p.setXYZ(
        this.cursor,
        x + u * right.x + v * up.x + d * front.x,
        y + u * right.y + v * up.y + d * front.y,
        z + u * right.z + v * up.z + d * front.z
      );
      const reflected = bounce * pt.rim;
      c.setXYZW(
        this.cursor++,
        tint.r * pt.shade + reflected,
        tint.g * pt.shade + 0.29 * reflected,
        tint.b * pt.shade + 0.035 * reflected,
        opacity
      );
    }
  }

  private plume(crater: Vector3, time: number, heat: number) {
    const { right, tint } = this;
    // The trade wind curls the smoke to the left of the count. Sample
    // oldest first so the youngest billows roll over the preceding pair.
    const clock = time * 3.13;
    for (let i = puffs - 1; i >= 0; i--) {
      const age = (i + (clock % 1)) / puffs;
      const turn = (Math.floor(clock) - i) * 2.4 + age * 4.8;
      const drift = 0.21 + 2.61 * age + 0.18 * Math.sin(3.63 * age) + 0.093 * Math.sin(turn);
      const rise = 0.09 + 2.16 * age + 0.11 * Math.cos(turn);
      const back = 0.12 + 0.52 * age;
      const x = crater.x - right.x * drift + right.z * back;
      const y = crater.y + rise;
      const z = crater.z - right.z * drift - right.x * back;
      const size = (0.262 + 0.57 * age) * (1 + 0.116 * Math.cos(turn));
      const alpha = heat * ease(age * 10) * (1 - ease((age - 0.62) / 0.38));
      const lowerLight = 2.3 * (1 - age) ** 2 + 0.23;
      tint
        .copy(fire)
        .lerp(rose, ease(age * 2.89))
        .lerp(plum, ease((age - 0.21) / 0.41))
        .lerp(ash, ease((age - 0.66) / 0.34));
      this.puff(x, y, z, size, alpha * 0.93, lowerLight);
      const roll = 0.78 * size * Math.cos(turn),
        lift = 0.72 * size * Math.sin(turn);
      this.puff(x + right.x * roll, y + lift, z + right.z * roll, size * 0.62, alpha * 0.78, lowerLight);
    }
  }

  update(origin: Vector3, crater: Vector3, time: number, heat: number) {
    // During the five-minute cooldown only a change to the gate can move the shadow.
    if (heat <= 0 && this.geometry.drawRange.count === 12 && this.shadowOrigin.equals(origin)) return;
    this.shadowOrigin.copy(origin);
    this.cursor = 0;
    this.right.set(1, 0, 0);
    this.up.set(0, 0, 0.79);
    this.spot(origin.x, 0.061, origin.z, 3.28, shadow, 0.66);
    this.spot(origin.x, 0.063, origin.z, 2.36, shadow, 0.74);
    this.geometry.setDrawRange(0, heat > 0 ? this.geometry.index!.count : 12);
    if (heat > 0) {
      const pulse = 0.95 + 0.071 * Math.sin(4.4 * time) + 0.054 * Math.sin(7.1 * time);
      this.spot(origin.x, 0.064, origin.z, 2.82, fire, 0.32 * heat * pulse);
      const { x, y, z } = crater;
      this.right.setFromMatrixColumn(this.scene.camera.matrixWorld, 0);
      this.up.setFromMatrixColumn(this.scene.camera.matrixWorld, 1);
      this.front.setFromMatrixColumn(this.scene.camera.matrixWorld, 2);
      this.plume(crater, time, heat);
      this.spot(x, y + 0.18, z, 1.74 * pulse, fire, 0.54 * heat);
      this.spot(x, y + 0.105, z, 1.12, gold, 0.69 * heat, 0.82);
      this.spot(x, y + 0.116, z, 0.702 * pulse, whiteHot, 0.72 * heat, 0.69);
      for (let i = 0; i < sparks; i++) {
        const t = (time * (0.54 + 0.073 * (i % 7)) + i * 0.673) % 1;
        const a = i * 2.4 + t * 0.83,
          u = Math.sin(t * Math.PI);
        const width = 0.052 + 0.018 * (i % 3);
        const drift = 0.654 * t * t;
        const px = x + Math.cos(a) * (0.43 + t * 0.94) - drift * this.right.x;
        const py = y + (2.37 + 0.37 * (i % 5)) * t - 1.76 * t * t;
        const pz = z + Math.sin(a) * (0.31 + t * 0.51) - drift * this.right.z;
        this.spot(px, py, pz, width * 3.46, fire, heat * u * 0.57);
        this.spot(px, py, pz, width, i % 3 ? gold : whiteHot, heat * u * 1.39, 1.73, Math.cos(a) * 0.39 - 0.18);
      }
    }
    this.p.needsUpdate = this.c.needsUpdate = true;
  }
}
