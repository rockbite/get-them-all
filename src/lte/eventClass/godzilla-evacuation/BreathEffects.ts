import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  LinearFilter,
  TSL,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
  type Node,
} from 'three/webgpu';

type Rail = readonly [offset: number, r: number, g: number, b: number, alpha: number];
const halo: Rail[] = [
  [-1, 0.013, 0.14, 1, 0],
  [-0.57, 0.008, 0.18, 1, 0.15],
  [-0.2, 0.008, 0.34, 1, 0.58],
  [-0.055, 0.1, 0.74, 1, 0.94],
  [0, 0.84, 1, 1, 1],
  [0.055, 0.1, 0.74, 1, 0.94],
  [0.2, 0.008, 0.34, 1, 0.58],
  [0.57, 0.008, 0.18, 1, 0.15],
  [1, 0.013, 0.14, 1, 0],
];
const ray: Rail[] = [
  [-1, 0.02, 0.15, 1, 0],
  [-0.65, 0.015, 0.2, 1, 0.32],
  [-0.36, 0.018, 0.46, 1, 0.93],
  [-0.2, 0.4, 0.91, 1, 1],
  [0, 1, 1, 1, 1],
  [0.2, 0.4, 0.91, 1, 1],
  [0.36, 0.018, 0.46, 1, 0.93],
  [0.65, 0.015, 0.2, 1, 0.32],
  [1, 0.02, 0.15, 1, 0],
];
const ember: Rail[] = [
  [-1, 0.03, 0.32, 1, 0],
  [0, 0.62, 0.94, 1, 1],
  [1, 0.03, 0.32, 1, 0],
];
const scorch: Rail[] = [
  [-1, 0.055, 0.049, 0.075, 0],
  [-0.3, 0.045, 0.035, 0.057, 0.48],
  [0.32, 0.035, 0.038, 0.051, 0.79],
  [1, 0.035, 0.038, 0.051, 0],
];
const ramps = [halo, ray, ember, scorch];
const rampWidth = 256;

// Interpolate the painted gradient in the fragment shader. Retain the centerline so sharp corners follow the plate contour.
function gradientTexture() {
  const bytes = new Uint8Array(rampWidth * ramps.length * 4);
  ramps.forEach((stops, row) => {
    let next = 1;
    for (let i = 0; i < rampWidth; i++) {
      const u = (2 * i) / (rampWidth - 1) - 1;
      while (next < stops.length - 1 && u > stops[next][0]) next++;
      const a = stops[next - 1],
        b = stops[next];
      const t = (u - a[0]) / (b[0] - a[0]);
      for (let k = 1; k <= 4; k++)
        bytes[4 * (row * rampWidth + i) + k - 1] = Math.round(255 * (a[k] + t * (b[k] - a[k])));
    }
  });
  const map = new DataTexture(bytes, rampWidth, ramps.length);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
export const fireStart = 2.63;
export const impactTime = 2.79;
export const breathDamageRadius = 2.8;
export const damageSeconds = 1.45;
const capSteps = 24;
const footprintPoints = 2 * (capSteps + 1);
export const beamRelease = 4.49;
export const beamFadeEnd = beamRelease + 0.24;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
export function ease(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export function plateCharge(index: number, count: number, t: number) {
  const arrival = 0.22 + (1.95 * index) / Math.max(1, count - 1);
  return ease(arrival, arrival + 0.28, t) * (1 - ease(4.35 + index * 0.018, 5.35 + index * 0.018, t));
}

/** One transparent draw for the luminous outlines, beam, ground rings and airborne sparks. */
export class BreathEffects {
  private readonly geometry = new BufferGeometry();
  private readonly points: Float32Array;
  private readonly uv: Float32Array;
  private readonly strengths: Float32Array;
  private readonly indices: Uint16Array;
  private used = 0;
  private count = 0;
  private readonly side = new Vector3();
  private readonly tangent = new Vector3();
  private readonly view = new Vector3();
  private readonly path = Array.from({ length: 65 }, () => new Vector3());
  private readonly end = new Vector3();
  private readonly cross = new Vector3();
  private readonly up = new Vector3();
  readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>;
  constructor(output: Node, crestRows: number) {
    // Five 49-row ground rings, the 19-row ray, two 29-row filaments and twenty 2-row sparks
    // can overlap the damage outline at impact. Gathering happens earlier and uses fewer rows.
    const vertices = 3 * (crestRows + 5 * 49 + footprintPoints + 1 + 19 + 2 * 29 + 20 * 2);
    this.points = new Float32Array(vertices * 3);
    this.uv = new Float32Array(vertices * 2);
    this.strengths = new Float32Array(vertices);
    this.indices = new Uint16Array(vertices * 4);
    for (const [name, array, size] of [
      ['position', this.points, 3],
      ['uv', this.uv, 2],
      ['strength', this.strengths, 1],
    ] as const) {
      this.geometry.setAttribute(name, new BufferAttribute(array, size).setUsage(DynamicDrawUsage));
    }
    this.geometry.setIndex(new BufferAttribute(this.indices, 1).setUsage(DynamicDrawUsage));
    const mat = new MeshBasicNodeMaterial({
      map: gradientTexture(),
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
    });
    mat.opacityNode = TSL.attribute('strength', 'float');
    mat.outputNode = output;
    this.mesh = new Mesh(this.geometry, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }
  begin(viewDirection: Vector3) {
    this.used = 0;
    this.count = 0;
    this.view.copy(viewDirection);
  }
  private strip(
    path: Vector3[],
    n: number,
    width: number,
    alpha: number,
    rails: Rail[],
    closed = false,
    ground = false,
    bias = 0,
    radialCenter?: Vector3,
  ) {
    if (alpha <= 0.002 || width <= 0) return;
    const rows = closed ? n + 1 : n,
      v = (ramps.indexOf(rails) + 0.5) / ramps.length,
      first = this.used;
    for (let i = 0; i < rows; i++) {
      const k = i % n,
        p = path[k];
      const prev = path[closed ? (k + n - 1) % n : Math.max(0, k - 1)],
        next = path[closed ? (k + 1) % n : Math.min(n - 1, k + 1)];
      this.tangent.subVectors(next, prev).normalize();
      if (radialCenter) this.side.subVectors(p, radialCenter).normalize();
      else if (ground) this.side.set(-this.tangent.z, 0, this.tangent.x).normalize();
      else this.side.crossVectors(this.view, this.tangent).normalize();
      for (let edge = 0; edge < 3; edge++) {
        const j = this.used++,
          d = (edge - 1) * width;
        this.points[j * 3] = p.x + this.side.x * d + this.view.x * bias;
        this.points[j * 3 + 1] = p.y + this.side.y * d + this.view.y * bias;
        this.points[j * 3 + 2] = p.z + this.side.z * d + this.view.z * bias;
        this.uv[j * 2] = (0.5 + edge * 0.5 * (rampWidth - 1)) / rampWidth;
        this.uv[j * 2 + 1] = v;
        this.strengths[j] = alpha;
      }
      if (!i) continue;
      for (let column = 0; column < 2; column++) {
        const a = first + (i - 1) * 3 + column,
          b = a + 3;
        this.indices[this.count++] = a;
        this.indices[this.count++] = b;
        this.indices[this.count++] = a + 1;
        this.indices[this.count++] = a + 1;
        this.indices[this.count++] = b;
        this.indices[this.count++] = b + 1;
      }
    }
  }
  dorsal(points: Vector3[], power: number, index: number) {
    const width = (0.074 + index * 0.0048) * (1 + 1.4 * power);
    this.strip(points, points.length, width, 0.8 + 0.2 * power, halo, true, false, 0.013);
  }
  private ring(center: Vector3, r: number, w: number, alpha: number, rails: Rail[]) {
    for (let i = 0; i < 48; i++) {
      const a = (Math.PI * 2 * i) / 48;
      this.path[i].set(center.x + r * Math.cos(a), center.y + 0.014, center.z + r * Math.sin(a));
    }
    this.strip(this.path, 48, w, alpha, rails, true, true);
  }
  damageOutline(start: Vector3, end: Vector3, age: number) {
    const strength = 1 - ease(0.38, damageSeconds, age);
    if (strength <= 0) return;
    const heading = Math.atan2(end.z - start.z, end.x - start.x);
    for (let i = 0; i <= capSteps; i++) {
      const angle = heading - Math.PI / 2 + Math.PI * i / capSteps;
      const dx = breathDamageRadius * Math.cos(angle), dz = breathDamageRadius * Math.sin(angle);
      this.path[i].set(end.x + dx, end.y + 0.014, end.z + dz);
      this.path[capSteps + 1 + i].set(start.x - dx, start.y + 0.014, start.z - dz);
    }
    // The straight edges connecting the two semicircles follow the damaging strip.
    this.strip(this.path, footprintPoints, 0.10 + 0.12 * strength, strength, ray, true, true);
  }
  breath(t: number, muzzle: Vector3, aim: Vector3, hit: Vector3, ground: Vector3, lip: Vector3[]) {
    if (t < 1.82) return;
    this.cross.subVectors(lip[0], muzzle).normalize();
    this.up.crossVectors(aim, this.cross).normalize();
    const gathering = ease(1.82, 2.55, t) * (1 - ease(fireStart, fireStart + 0.2, t));
    if (gathering > 0.001) {
      const radius = muzzle.distanceTo(lip[0]);
      this.strip(lip, lip.length, radius * 0.24, gathering, ray, true, false, 0.009, muzzle);
      for (let i = 0; i < 9; i++) {
        const u = (t * 1.7 + i * 0.618) % 1,
          a = i * 2.4 + t;
        this.path[0]
          .copy(muzzle)
          .addScaledVector(this.cross, Math.cos(a) * (0.12 + 0.42 * u))
          .addScaledVector(this.up, Math.sin(a) * (0.12 + 0.42 * u))
          .addScaledVector(aim, 0.22 * u);
        this.path[1].copy(this.path[0]).lerp(muzzle, 0.28);
        this.strip(this.path, 2, 0.025, gathering * Math.sin(u * Math.PI), ember);
      }
    }
    const intensity = ease(fireStart, fireStart + 0.08, t) * (1 - ease(beamRelease, beamFadeEnd, t));
    if (intensity > 0.001) {
      const reach = ease(fireStart, impactTime, t);
      this.end.copy(muzzle).lerp(hit, reach);
      for (let j = 0; j <= 18; j++) this.path[j].copy(muzzle).lerp(this.end, j / 18);
      this.strip(this.path, 19, (0.21 + 0.018 * Math.sin(t * 32)) * intensity, 1, ray);
      for (let k = 0; k < 2; k++) {
        for (let j = 0; j <= 28; j++) {
          const u = j / 28,
            a = u * 15 - t * 16 + k * Math.PI,
            r = (0.048 + 0.078 * u) * Math.sin(u * Math.PI);
          this.path[j]
            .copy(muzzle)
            .lerp(this.end, u)
            .addScaledVector(this.cross, Math.cos(a) * r)
            .addScaledVector(this.up, Math.sin(a) * r);
        }
        this.strip(this.path, 29, 0.022 * intensity, 0.84, ember);
      }
    }
    if (t < impactTime) return;
    const age = t - impactTime;
    this.ring(ground, 0.48, 0.4, ease(0, 0.18, age) * 0.84, scorch);
    for (let i = 0; i < 3; i++) {
      const p = (age - i * 0.17) / 0.73;
      if (p > 0 && p < 1) this.ring(ground, 0.12 + p * (1.1 + i * 0.12), 0.08 * (1 - p) + 0.02, 1 - p, ray);
    }
    if (intensity > 0.01) this.ring(ground, 0.18, 0.18, intensity, ray);
    for (let i = 0; i < 20; i++) {
      const life = age - i * 0.012;
      if (life <= 0 || life > 0.8) continue;
      const a = i * 2.4,
        speed = 1.1 + (i % 4) * 0.35,
        vertical = 1.9 + (i % 5) * 0.37;
      for (let k = 0; k < 2; k++) {
        const f = Math.max(0, life - k * 0.052);
        this.path[k].set(
          ground.x + Math.cos(a) * speed * f,
          ground.y + 0.04 + Math.max(0, vertical * f - 4.3 * f * f),
          ground.z + Math.sin(a) * speed * f,
        );
      }
      this.strip(this.path, 2, 0.034, 1 - life / 0.8, ember);
    }
  }
  finish() {
    this.geometry.setDrawRange(0, this.count);
    for (const attr of [
      this.geometry.getAttribute('position'),
      this.geometry.getAttribute('uv'),
      this.geometry.getAttribute('strength'),
      this.geometry.index!,
    ]) {
      const buffer = attr as BufferAttribute;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, buffer === this.geometry.index ? this.count : this.used * buffer.itemSize);
      buffer.needsUpdate = true;
    }
  }
  dispose() {
    this.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}
