import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from 'three/webgpu';

/** A run starts at its end face. Angle is measured from +X towards +Z. */
export class BarrierRun {
  constructor(readonly steps: number, readonly curved = false) {}

  x = 0;
  z = 0;
  angle = 0;
  length = 1;
  radius = 1;
  thickness = 0.25;
  tipThickness?: number;
  shade = 1;

  thicknessAt(fraction: number) {
    if (this.tipThickness === undefined) return this.thickness;
    return this.thickness + (this.tipThickness - this.thickness) * Math.min(1, Math.max(0, fraction));
  }
  height = 1;
  lift = 0;
  bevel = 0.045;
  joint?: BarrierRun;
  active = true;
  swept = false;
  bend = 0;
  startRadius = 0;
  bendAt = 0;
  bendPower = 1;
  fork = 0;
  forkStart = 0;
  forkAt = 0;

  forkFraction(u: number) {
    return Math.max(0, Math.min(1, (u - this.forkAt) / (1 - this.forkAt)));
  }
}

// Shared temporary frame. Both solid and shadow sweeps sample the same centerline.
export class RunFrame {
  x = 0; z = 0;
  tx = 1; tz = 0;

  sample(run: BarrierRun, distance: number) {
    if (run.swept) {
      const t = Math.min(1, Math.max(0, distance / run.length));
      const u = run.forkStart + (1 - run.forkStart) * t;
      const v = Math.max(0, (u - run.bendAt) / (1 - run.bendAt));
      const forkT = run.forkFraction(u);
      const a = run.angle + run.bend * v ** run.bendPower + run.fork * forkT * (2 - forkT);
      const derivative = (run.bend * run.bendPower * v ** (run.bendPower - 1)
        * (1 - run.forkStart) / (1 - run.bendAt) * Number(u >= run.bendAt) + (u >= run.forkAt ? 2 * run.fork * (1 - forkT) * (1 - run.forkStart) / (1 - run.forkAt) : 0)) / run.length;
      const r = run.startRadius + distance, c = Math.cos(a), s = Math.sin(a);
      this.x = r * c; this.z = r * s;
      const dx = c - r * derivative * s, dz = s + r * derivative * c;
      const magnitude = Math.hypot(dx, dz);
      this.tx = dx / magnitude; this.tz = dz / magnitude;
    } else if (run.curved) {
      const angle = run.angle + distance / run.radius;
      this.tx = -Math.sin(angle);
      this.tz = Math.cos(angle);
      this.x = run.x + run.radius * this.tz;
      this.z = run.z - run.radius * this.tx;
    } else {
      this.tx = Math.cos(run.angle);
      this.tz = Math.sin(run.angle);
      this.x = run.x + distance * this.tx;
      this.z = run.z + distance * this.tz;
    }
  }
}

const corners = Array.from({ length: 16 }, (_, index) => {
  const quadrant = Math.floor(index / 4);
  const angle = (quadrant + (index % 4) / 3) * Math.PI / 2;
  return {
    u: Math.cos(angle), y: Math.sin(angle),
    signU: quadrant === 0 || quadrant === 3 ? 1 : -1,
    signY: quadrant < 2 ? 1 : -1,
  };
});


// Intermediate face samples give the sides a subtle crown and a soft contact gradient.
const corner = corners.flatMap((point, i) => {
  if (i % 4 !== 3) return [point];
  if (i === 3 || i === 11) return [point, { ...point, signU: 0 }];
  const direction = i === 7 ? 1 : -1;
  return [point, ...[.65, 0, -.65].map(y => ({ ...point, signY: y * direction }))];
});

const CAP_STEPS = 3;
const HUB_SEGMENTS = 48;
// The drum stands proud of the wings and has rolled top and bottom edges.
const hubProfile = [
  [0, 0, 0, -1], [.92, 0, 0, -1], [.977, .009, .71, -.71],
  [1, .033, 1, -.055], [1.012, .36, 1, -.012], [1.011, .7, 1, .018], [1, .967, 1, .06], [.977, .991, .71, .71],
  [.92, 1, 0, 1], [0, 1, 0, 1],
];

function attribute(count: number) {
  return new BufferAttribute(new Float32Array(count * 3), 3);
}

/** A single opaque draw for all compatible runs, including their rounded ends. */
export class BarrierGeometry extends BufferGeometry {
  private readonly positionBuffer: BufferAttribute;
  private readonly normalBuffer: BufferAttribute;
  private readonly frame = new RunFrame();
  private readonly colorBuffer: BufferAttribute;

  constructor(private readonly runs: BarrierRun[], private readonly hub = false) {
    super();
    const indices: number[] = [];
    let count = 0;
    for (const run of runs) {
      const rows = run.steps + 1 + CAP_STEPS * 2;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < corner.length; i++) {
          const base = count + j * corner.length;
          const a = base + i, b = base + (i + 1) % corner.length;
          if (j + 1 < rows) indices.push(a, b, a + corner.length, b, b + corner.length, a + corner.length);
        }
      }
      for (let i = 1; i + 1 < corner.length; i++) {
        const last = count + (rows - 1) * corner.length;
        indices.push(count, count + i + 1, count + i, last, last + i, last + i + 1);
      }
      count += rows * corner.length;
    }
    if (hub) {
      for (let j = 0; j < hubProfile.length; j++) {
        for (let i = 0; i < HUB_SEGMENTS; i++) {
          const a = count + j * HUB_SEGMENTS + i;
          const b = count + j * HUB_SEGMENTS + (i + 1) % HUB_SEGMENTS;
          if (j + 1 < hubProfile.length) indices.push(a, a + HUB_SEGMENTS, b, b, a + HUB_SEGMENTS, b + HUB_SEGMENTS);
        }
      }
      count += HUB_SEGMENTS * hubProfile.length;
    }
    this.positionBuffer = attribute(count).setUsage(DynamicDrawUsage);
    this.normalBuffer = attribute(count).setUsage(DynamicDrawUsage);
    this.setAttribute('position', this.positionBuffer);
    this.setAttribute('normal', this.normalBuffer);
    this.colorBuffer = attribute(count).setUsage(DynamicDrawUsage);
    this.setAttribute('color', this.colorBuffer);
    this.setIndex(indices);
    this.boundingSphere = new Sphere(new Vector3(), 1);
  }

  reshape(bound: number, hubRadius = 0, hubHeight = 0) {
    let vertex = 0;
    for (const run of this.runs) {
      if (!run.active) {
        const end = vertex + (run.steps + 1 + CAP_STEPS * 2) * corner.length;
        this.positionBuffer.array.fill(0, vertex * 3, end * 3);
        vertex = end;
        continue;
      }
      const bevel = Math.min(run.bevel, run.height * .49, Math.min(run.thickness, run.tipThickness ?? run.thickness) * .49, run.length * .49);
      const halfHeight = run.height * .5 - bevel;
      for (let row = -CAP_STEPS; row <= run.steps + CAP_STEPS; row++) {
        let longitudinal = Math.min(run.steps, Math.max(0, row)) / run.steps;
        // Concentrate straight-wall samples at the joint; no need to subdivide its distant tail.
        if (!run.curved && !this.hub && row < run.steps) {
          longitudinal *= longitudinal * Math.min(1, 10 / run.length);
        }
        const capAngle = (row < 0 ? row : Math.max(0, row - run.steps)) * Math.PI / (2 * CAP_STEPS);
        const along = Math.sin(capAngle), across = Math.cos(capAngle);
        const distance = bevel + longitudinal * (run.length - 2 * bevel) + bevel * along;
        const halfWidth = run.thicknessAt(longitudinal) * .5 - bevel;
        this.frame.sample(run, distance);
        const { x, z, tx, tz } = this.frame;
        const nearRoot = Math.exp(-Math.max(0, distance - bevel) * 4 / run.height);
        const nearTip = Math.exp(-(run.length - distance) * 4 / run.height);
        const joint = run.joint;
        const jointDistance = joint ? Math.hypot(x - joint.x, z - joint.z) : 0;
        const cavity = joint ? .28 * Math.exp(-jointDistance * 4 / run.height)
          : (this.hub ? .34 : .25) * nearRoot + (this.hub ? .12 * nearTip : 0);
        for (const c of corner) {
          const side = c.u * across, up = c.y * across;
          const crown = .012 * c.signU * (1 - c.signY * c.signY) * Math.abs(side);
          const u = c.signU * halfWidth + bevel * side + crown;
          const y = run.lift + run.height * .5 + c.signY * halfHeight + bevel * up;
          this.positionBuffer.setXYZ(vertex, x + tz * u, y, z - tx * u);
          const nu = side + .055 * c.signU * Math.abs(up);
          const ny = up + .085 * c.signY * Math.abs(side);
          this.normalBuffer.setXYZ(vertex, tz * nu + tx * along, ny, -tx * nu + tz * along);
          const h = (y - run.lift) / run.height;
          const contact = .14 * Math.exp(-h * 6) + .035 * (1 - h);
          const atJoint = cavity * (joint ? Math.max(0, c.signU) : 1) * (1 - .64 * Math.max(0, up));
          const shade = run.shade * (1 - contact - atJoint);
          const sideWarmth = this.hub ? 1 - Math.max(0, up) : 0;
          this.colorBuffer.setXYZ(vertex++,
            shade * (1 + .075 * sideWarmth),
            shade * (1 - .105 * (contact + atJoint)) * (1 - .15 * sideWarmth),
            shade * (1 - .26 * (contact + atJoint)) * (1 - .29 * sideWarmth),
          );
        }
      }
    }
    if (this.hub) {
      for (const [radial, vertical, nr, ny] of hubProfile) {
        for (let i = 0; i < HUB_SEGMENTS; i++) {
          const phi = i * 2 * Math.PI / HUB_SEGMENTS;
          const x = Math.cos(phi), z = Math.sin(phi);
          this.positionBuffer.setXYZ(vertex, x * radial * hubRadius, vertical * hubHeight, z * radial * hubRadius);
          this.normalBuffer.setXYZ(vertex, x * nr, ny, z * nr);
          const bladeJunction = Math.pow(Math.abs(Math.cos(2 * phi)), 8);
          const sideShade = 1 - .085 * (1 - vertical) - .185 * bladeJunction * (1 - .72 * vertical);
          const shade = 1 + (sideShade - 1) * Math.min(1, nr);
          this.colorBuffer.setXYZ(vertex++, shade, shade, shade);
        }
      }
    }
    this.positionBuffer.needsUpdate = this.normalBuffer.needsUpdate = this.colorBuffer.needsUpdate = true;
    this.boundingSphere!.radius = bound;
  }
}
