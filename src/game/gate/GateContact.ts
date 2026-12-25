import { BladeSweep } from './BladeSweep';
import { RunFrame, BarrierRun } from './BarrierGeometry';

export interface GroundPoint { x: number; z: number }
export const ENTRY_ANGLE = Math.atan2(.96, -.28);
export const EXIT_ANGLE = ENTRY_ANGLE + Math.PI - .045;
export function wrapAngle(a: number) {
  const pi = Math.PI, full = 2*pi;
  if (a > 3*pi || a < -3*pi) a %= full;
  return a > pi ? a-full : a < -pi ? a+full : a;
}

const entryX = Math.cos(ENTRY_ANGLE), entryZ = Math.sin(ENTRY_ANGLE);
const exitX = Math.cos(EXIT_ANGLE), exitZ = Math.sin(EXIT_ANGLE);
// The mouths are slightly off opposite. Use the direction from the exit midpoint
// to the entrance midpoint for the centerline through the hub.
const mouthDistance = Math.hypot(entryX - exitX, entryZ - exitZ);
export const gateAxis = { x: (entryX - exitX) / mouthDistance, z: (entryZ - exitZ) / mouthDistance } as const;

function repel(p: GroundPoint, x: number, z: number, reach: number, fallbackX: number, fallbackZ: number) {
  const dx = p.x - x, dz = p.z - z;
  const squared = dx * dx + dz * dz;
  if (squared >= reach * reach) return false;
  const d = Math.sqrt(squared);
  p.x = x + reach * (d > .000001 ? dx / d : fallbackX);
  p.z = z + reach * (d > .000001 ? dz / d : fallbackZ);
  return true;
}

/** Circle against a rounded run, with the end faces at the rendered endpoints. */
function segment(p: GroundPoint, x: number, z: number, dx: number, dz: number,
  length: number, half: number, radius: number) {
  const along = (p.x - x) * dx + (p.z - z) * dz;
  const t = Math.max(half, Math.min(length - half, along));
  return repel(p, x + dx * t, z + dz * t, half + radius, -dz, dx);
}

export class GateContact {
  private readonly frame = new RunFrame();
  private readonly segments = new Float32Array(10 * 12 * 5);
  private used = 0;
  private compiled?: BladeSweep;
  private geometryChanged = true;
  readonly exitCrossing: GroundPoint = { x: 0, z: 0 };
  /** Per blade run: first and end segment offsets, then its rotor-frame box (min x, min z, max x, max z). */
  private readonly runs = new Float32Array(10 * 6);
  private runCount = 0;
  // Geometry is fixed in rotor space between upgrades. Each square contains
  // the short span of chords a normal walker can reach on each blade.
  private side = 0;
  private halfGrid = 0;
  private nearby = new Uint16Array(0);
  private spans = new Uint16Array(0);
  constructor(private readonly walls: readonly BarrierRun[], private readonly blades: BarrierRun[]) {}
  revision = 0;
  get supportsCompiledSweep() { return !this.forked && this.side > 0; }

  movementLayout() {
    return { walls: this.walls, blades: this.blades, hub: this.hubRadius, forked: this.forked, turbine: this.turbine };
  }

  static fromMovementLayout(layout: ReturnType<GateContact['movementLayout']>) {
    const restore = (run: BarrierRun) => Object.assign(new BarrierRun(run.steps, run.curved), run);
    const contact = new GateContact(layout.walls.map(restore), layout.blades.map(restore));
    contact.hubRadius = layout.hub;
    contact.syncWalls();
    contact.syncBlades(layout.forked, layout.turbine);
    return contact;
  }

  private get blade() { return this.blades[0]; }

  private exitCos = 1;
  private entryCos = 1;
  hubRadius = .36;
  push = 0;
  pump = 0;

  setOpenings(entry: number, exit: number) {
    this.entryCos = Math.cos(entry);
    this.exitCos = Math.cos(exit);
  }

  private inExit(x: number, z: number, radial: number) {
    return x * exitX + z * exitZ > radial * this.exitCos;
  }

  private forked = false;
  private turbine = false;
  private forkBodyRadius = -1;
  private forkFloor = 0;

  syncBlades(forked: boolean, turbine = false) {
    this.turbine = turbine;
    this.geometryChanged = true;
    this.revision++;
    this.forked = forked;
    this.forkBodyRadius = -1;
    this.used = 0;
    this.runCount = 0;
    for (const run of this.blades) {
      if (!run.active) continue;
      const first = this.used;
      const count = Math.abs(run.bend) + Math.abs(run.fork) < .001 ? 1 : run.steps;
      this.frame.sample(run, 0);
      let x = this.frame.x, z = this.frame.z;
      for (let i = 1; i <= count; i++) {
        this.frame.sample(run, i * run.length / count);
        const dx = this.frame.x - x, dz = this.frame.z - z;
        const length = Math.hypot(dx, dz);
        this.segments[this.used++] = x; this.segments[this.used++] = z;
        this.segments[this.used++] = dx / length; this.segments[this.used++] = dz / length;
        this.segments[this.used++] = length;
        x += dx; z += dz;
      }
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = first; i < this.used; i += 5) {
        const sx = this.segments[i], sz = this.segments[i + 1], l = this.segments[i + 4];
        const ex = sx + this.segments[i + 2] * l, ez = sz + this.segments[i + 3] * l;
        minX = Math.min(minX, sx, ex); maxX = Math.max(maxX, sx, ex);
        minZ = Math.min(minZ, sz, ez); maxZ = Math.max(maxZ, sz, ez);
      }
      const pad = run.thickness / 2;
      this.runs.set([first, this.used, minX - pad, minZ - pad, maxX + pad, maxZ + pad], 6 * this.runCount++);
    }
    this.indexBladeSegments();
  }

  private indexBladeSegments() {
    this.halfGrid = Math.ceil(this.tipRadius + this.blade.thickness + 2);
    this.side = 2 * this.halfGrid + 1;
    const cells = this.side * this.side;
    if (this.nearby.length < cells) {
      this.nearby = new Uint16Array(cells);
      this.spans = new Uint16Array(cells * 10);
    }
    this.nearby.fill(0, 0, cells);
    const pad = .25 + .5 * Math.max(this.blade.thickness, this.blade.tipThickness ?? 0);
    for (let run = 0; run < this.runCount; run++) {
      const first = this.runs[6 * run], end = this.runs[6 * run + 1], bit = 1 << run;
      for (let i = first; i < end; i += 5) {
        const x = this.segments[i], z = this.segments[i + 1], length = this.segments[i + 4];
        const endX = x + this.segments[i + 2] * length, endZ = z + this.segments[i + 3] * length;
        const left = Math.max(0, this.halfGrid + Math.floor(Math.min(x, endX) - pad));
        const right = Math.min(this.side - 1, this.halfGrid + Math.floor(Math.max(x, endX) + pad));
        const top = Math.max(0, this.halfGrid + Math.floor(Math.min(z, endZ) - pad));
        const bottom = Math.min(this.side - 1, this.halfGrid + Math.floor(Math.max(z, endZ) + pad));
        const segment = (i - first) / 5;
        for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) {
          const mx = col - this.halfGrid + .5 - x, mz = row - this.halfGrid + .5 - z;
          const ux = this.segments[i+2], uz = this.segments[i+3];
          const along = Math.max(0, Math.min(length,mx*ux+mz*uz));
          if ((mx-along*ux)**2 + (mz-along*uz)**2 > (pad+Math.SQRT1_2+.000001)**2) continue;
          const cell = row * this.side + col, at = cell * 10 + run;
          const start = this.nearby[cell] & bit ? this.spans[at] >> 8 : segment;
          this.spans[at] = (start << 8) | (segment + 1);
          this.nearby[cell] |= bit;
        }
      }
    }
  }

  private bladeCell(x: number, z: number) {
    const col = Math.floor(x) + this.halfGrid, row = Math.floor(z) + this.halfGrid;
    return col >= 0 && col < this.side && row >= 0 && row < this.side ? row * this.side + col : -1;
  }

  private readonly sweepCos = new Float64Array(33*33);
  private readonly sweepSin = new Float64Array(33*33);
  private readonly cachedSweep = new Uint8Array(33);
  private sweepStart = 0;
  private sweepDelta = 0;
  private startCos = 1;
  private startSin = 0;
  private endCos = 1;
  private endSin = 0;
  private sweepTurn = 0;

  beginSweep(start: number, end: number, bodies = 0) {
    if (bodies >= 128 && !this.forked && this.side > 0) {
      this.compiled ??= new BladeSweep((p,r,x,z,state)=>this.wallsAt(p,r,x,z,state),this.exitCrossing);
      if (this.geometryChanged) {
        const b=this.blade;
        this.compiled.layout([this.radius,b.startRadius,b.length,b.thickness,b.tipThickness??b.thickness,
          b.bend,this.hubRadius,this.wallInnerRadius,entryX,entryZ,this.entryCos,exitX,exitZ,this.exitCos,0,0],
          this.runs,this.segments,this.side,this.halfGrid,this.runCount,this.nearby,this.spans);
        this.geometryChanged=false;
      }
      this.compiled.begin(start,end,this.push,this.pump);
    }
    this.cachedSweep.fill(0); this.sweepStart=start; this.sweepDelta=end-start;
    this.startCos = Math.cos(start); this.startSin = Math.sin(start);
    this.endCos = Math.cos(end); this.endSin = Math.sin(end);
    this.sweepTurn = Math.abs(end - start);
    return bodies>=128 && !this.forked && this.side>0 ? this.compiled : undefined;
  }

  /** The rotor-space arc stays inside the endpoint box plus the interpolation
   * error bound max|f''| / 8. Indexed cells already include the body radius. */
  clearSweep(x: number, z: number, endX: number, endZ: number, radius: number) {
    if (radius > .25 || this.forked || !this.side) return false;
    const dx = endX - x, dz = endZ - z;
    const distance = Math.abs(dx) + Math.abs(dz);
    const startSq = x*x + z*z, endSq = endX*endX + endZ*endZ;
    const inner = this.wallInnerRadius - radius;
    // A static-wall correction could push a rider into a different blade cell.
    if (inner <= 0 || startSq >= inner*inner || endSq >= inner*inner ||
        startSq <= (this.hubRadius + radius + distance)**2) return false;
    const ax = this.startCos*x - this.startSin*z, az = this.startSin*x + this.startCos*z;
    const bx = this.endCos*endX - this.endSin*endZ, bz = this.endSin*endX + this.endCos*endZ;
    const angle = this.sweepTurn;
    const pad = (angle*angle*this.radius + 2*angle*distance)/8 + .000001;
    const left = Math.max(0, this.halfGrid + Math.floor(Math.min(ax,bx)-pad));
    const right = Math.min(this.side-1, this.halfGrid + Math.floor(Math.max(ax,bx)+pad));
    const top = Math.max(0, this.halfGrid + Math.floor(Math.min(az,bz)-pad));
    const bottom = Math.min(this.side-1, this.halfGrid + Math.floor(Math.max(az,bz)+pad));
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++)
        if (this.nearby[row*this.side + col]) return false;
    return true;
  }

  get compartments() {
    if (this.forked) return 3;
    // During the four-wing to Fork morph the extra two runs are emerging prongs.
    return this.turbine || this.runCount > 6 ? this.runCount : 4;
  }

  get wallHalfThickness() { return this.walls[0].thickness / 2; }

  /** Rotor-space angle of a wing's centreline, before its two fork prongs diverge. */
  wingBend(radius: number) {
    const blade = this.blade;
    const u = Math.min(1, Math.max(0, (radius - blade.startRadius) / blade.length));
    const bend = Math.max(0, (u - blade.bendAt) / (1 - blade.bendAt));
    return blade.bend * bend ** blade.bendPower;
  }

  /** Leave room for a body beside the angled blade surface and both fork prongs. */
  wingClearance(radius: number) {
    const blade = this.blade, u = Math.min(1, Math.max(0, (radius - blade.startRadius) / blade.length));
    const fork = blade.forkFraction(u);
    const normal = Math.hypot(1, radius * (this.wingBend(radius + .02) - this.wingBend(radius - .02)) / .04);
    return Math.asin(Math.min(.99, (.25 + blade.thicknessAt(u) / 2) * normal / radius)) + Math.abs(blade.fork) * fork * (2 - fork);
  }

  get radius() { return this.walls[0].radius; }
  get tipRadius() { return this.blade.startRadius + this.blade.length; }
  get height() { return this.walls[0].height; }

  private wallInnerRadius = 0;
  private wallOuterRadius = 0;
  private wallEnds = new Float64Array(0);
  private wallAxes = new Float64Array(0);
  private wallBounds = new Float64Array(0);

  syncWalls() {
    this.geometryChanged = true;
    this.revision++;
    // Largest central disc that cannot touch either a curved wall or a facade.
    this.wallInnerRadius = this.radius;
    this.wallOuterRadius = this.radius;
    if (this.wallAxes.length !== this.walls.length * 2) {
      this.wallEnds = new Float64Array(this.walls.length * 7);
      this.wallAxes = new Float64Array(this.walls.length * 2);
      this.wallBounds = new Float64Array(this.walls.length * 4);
    }
    for (let i = 0; i < this.walls.length; i++) {
      const wall = this.walls[i];
      let distance = wall.radius;
      if (wall.curved) {
        this.wallOuterRadius = Math.max(this.wallOuterRadius, wall.radius + wall.thickness/2);
        const half = wall.length / (2*wall.radius);
        const mid = wall.angle + half, end = half - wall.thickness/(2*wall.radius);
        this.wallEnds.set([Math.cos(mid),Math.sin(mid),Math.cos(end),
          Math.cos(mid-end),Math.sin(mid-end),Math.cos(mid+end),Math.sin(mid+end)], 7*i);
      } else {
        const dx = Math.cos(wall.angle), dz = Math.sin(wall.angle);
        this.wallAxes[2*i] = dx; this.wallAxes[2*i+1] = dz;
        this.wallEnds[i*7] = dx*wall.z - dz*wall.x;
        const x = wall.x + dx * wall.length, z = wall.z + dz * wall.length;
        const pad = wall.length < wall.thickness ? wall.thickness : wall.thickness / 2;
        this.wallBounds.set([Math.min(x, wall.x) - pad, Math.max(x, wall.x) + pad,
          Math.min(z, wall.z) - pad, Math.max(z, wall.z) + pad], 4 * i);
        const along = Math.max(0, Math.min(wall.length, -wall.x*dx-wall.z*dz));
        distance = Math.hypot(wall.x+along*dx, wall.z+along*dz);
      }
      this.wallInnerRadius = Math.min(this.wallInnerRadius, distance-wall.thickness/2);
    }
  }

  wallsAt(p: GroundPoint, radius: number, previousX = p.x, previousZ = p.z, state?: 'arrival' | 'drum' | 'leaving') {
    const free = this.wallInnerRadius - radius;
    if (free > 0 && p.x*p.x+p.z*p.z < free*free && previousX*previousX+previousZ*previousZ < this.radius**2) return;
    const oldSq = previousX*previousX + previousZ*previousZ;
    const outer = this.wallOuterRadius+radius;
    if (oldSq >= this.radius*this.radius && p.x*p.x + p.z*p.z > outer*outer) {
      let nearFacade = false;
      for (let w = 0; w < this.walls.length; w++) {
        const wall = this.walls[w];
        if (!wall.curved && Math.abs(this.wallAxes[w*2]*p.z-this.wallAxes[w*2+1]*p.x-this.wallEnds[w*7])
            <= radius + wall.thickness/2) { nearFacade = true; break; }
      }
      if (!nearFacade) return;
    }
    // Resolve the facade first. At its joints the ring owns the final side constraint.
    for (let w = this.walls.length - 1; w >= 0; w--) {
      const wall = this.walls[w], half = wall.thickness / 2;
      if (!wall.curved) {
        const j = w * 4;
        if (p.x < this.wallBounds[j] - radius || p.x > this.wallBounds[j+1] + radius ||
            p.z < this.wallBounds[j+2] - radius || p.z > this.wallBounds[j+3] + radius) continue;
        segment(p, wall.x, wall.z, this.wallAxes[2*w], this.wallAxes[2*w+1], wall.length, half, radius);
        continue;
      }
      const squared = p.x*p.x + p.z*p.z;
      const side = oldSq < wall.radius*wall.radius ? -1 : 1;
      const clearance = half + radius, limit = wall.radius + side*clearance;
      if ((side > 0 ? squared >= limit*limit : limit > 0 && squared <= limit*limit) || squared < 1e-12) continue;
      const radial = Math.hypot(p.x, p.z), e = 7*w;
      const mx = this.wallEnds[e], mz = this.wallEnds[e+1];
      if (p.x*mx + p.z*mz >= radial*this.wallEnds[e+2]) {
        const scale = limit / radial;
        p.x *= scale; p.z *= scale;
      } else {
        const tip = e + (mx*p.z - mz*p.x < 0 ? 3 : 5);
        const x = this.wallEnds[tip], z = this.wallEnds[tip+1];
        repel(p, wall.radius * x, wall.radius * z, clearance, side * x, side * z);
      }
    }
    // A rounded end can project the walker across the rim in a single correction.
    // Check the actual intersection as well as the destination before allowing a crossing.
    const r = this.radius;
    const squared = p.x * p.x + p.z * p.z;
    if ((oldSq < r*r) === (squared < r*r)) return;
    const oldRadius = Math.hypot(previousX, previousZ);
    const dx = p.x - previousX, dz = p.z - previousZ;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq === 0) return;
    const dot = previousX * dx + previousZ * dz;
    const root = Math.sqrt(Math.max(0, dot * dot - lengthSq * (oldRadius * oldRadius - r * r)));
    const t = Math.max(0, Math.min(1, (-dot + (oldRadius < r ? root : -root)) / lengthSq));
    const x = previousX + t * dx, z = previousZ + t * dz;
    const radial = Math.sqrt(squared);
    if (this.inExit(x, z, r) && this.inExit(p.x, p.z, radial)) {
      if (oldRadius < r) {
        this.exitCrossing.x = x; this.exitCrossing.z = z;
        return true;
      }
      if (state !== 'leaving') return;
    }
    const throughEntrance = x * entryX + z * entryZ > r * this.entryCos &&
      p.x * entryX + p.z * entryZ > radial * this.entryCos;
    if (throughEntrance && !(state === 'drum' && oldRadius < r)) return;
    const clearance = throughEntrance ? radius : radius + this.walls[0].thickness * .5;
    const scale = (r + (oldRadius < r ? -clearance : clearance)) / Math.max(radial, .000001);
    p.x *= scale; p.z *= scale;
  }

  // Store the closest point and its outward tangent in the shared frame.
  private nearestOnRun(px: number, pz: number, runOffset: number, span = 0) {
    const first = this.runs[runOffset], end = this.runs[runOffset + 1];
    const half = this.blade.thickness / 2;
    let best = Infinity;
    const start = span ? first + 5 * (span >> 8) : first;
    const stop = span ? first + 5 * (span & 255) : end;
    for (let i = start; i < stop; i += 5) {
      const x = this.segments[i], z = this.segments[i + 1];
      const dx = this.segments[i + 2], dz = this.segments[i + 3], length = this.segments[i + 4];
      const inset = Math.min(half, length * .5);
      const from = i === first ? inset : 0;
      const to = i + 5 === end ? length - Math.min((this.blade.tipThickness ?? this.blade.thickness) / 2, length * .5) : length;
      const along = Math.max(from, Math.min(to, (px - x) * dx + (pz - z) * dz));
      const sx = x + dx * along, sz = z + dz * along;
      const distanceSq = (px - sx) ** 2 + (pz - sz) ** 2;
      if (distanceSq >= best) continue;
      best = distanceSq;
      this.frame.x = sx; this.frame.z = sz;
      this.frame.tx = dx; this.frame.tz = dz;
    }
    return best;
  }

  // Find the first radius where a whole walker fits between both rounded prongs.
  // All three forks share a profile, so this only runs on a shape or body-size change.
  private fitFork(p: GroundPoint, radial: number, bodyRadius: number) {
    const blade = this.blade, split = this.blades[3].startRadius;
    if (radial <= split || radial >= this.tipRadius) return false;
    if (this.forkBodyRadius !== bodyRadius) {
      this.forkBodyRadius = bodyRadius;
      let low = split, high = this.tipRadius;
      const required = (bodyRadius + blade.thickness * .5) ** 2;
      for (let pass = 0; pass < 14; pass++) {
        const r = (low + high) / 2;
        const angle = blade.bend * ((r - blade.startRadius) / blade.length) ** blade.bendPower;
        const x = r * Math.cos(angle), z = r * Math.sin(angle);
        const clearance = Math.min(this.nearestOnRun(x, z, 0), this.nearestOnRun(x, z, 3 * 6));
        if (clearance < required) low = r; else high = r;
      }
      this.forkFloor = high;
    }
    if (radial >= this.forkFloor) return false;
    const u = (radial - blade.startRadius) / blade.length;
    const forkT = blade.forkFraction(u);
    const bend = blade.bend * u ** blade.bendPower;
    const spacing = 2 * Math.PI / 3;
    const spoke = Math.round((Math.atan2(p.z, p.x) - bend) / spacing) * spacing;
    if (Math.abs(wrapAngle(Math.atan2(p.z, p.x) - spoke - bend)) > Math.abs(blade.fork) * forkT * (2 - forkT)) return false;
    const floorAngle = spoke + blade.bend * ((this.forkFloor - blade.startRadius) / blade.length) ** blade.bendPower;
    p.x = this.forkFloor * Math.cos(floorAngle); p.z = this.forkFloor * Math.sin(floorAngle);
    return true;
  }

  sweptBlade(p: GroundPoint, radius: number, steps: number, k: number, travel: number, dt: number) {
    const at=33*steps;
    if (!this.cachedSweep[steps]) {
      for (let n=1; n<=steps; n++) {
        const angle=this.sweepStart+this.sweepDelta*n/steps;
        this.sweepCos[at+n]=Math.cos(angle); this.sweepSin[at+n]=Math.sin(angle);
      }
      this.cachedSweep[steps]=1;
    }
    return this.bladeContact(p,radius,this.sweepCos[at+k],this.sweepSin[at+k],travel,dt);
  }

  bladesAt(p: GroundPoint, radius: number, angle: number, tipTravel: number, dt: number) {
    return this.bladeContact(p,radius,Math.cos(angle),Math.sin(angle),tipTravel,dt);
  }

  private bladeContact(p: GroundPoint, radius: number, c: number, s: number, tipTravel: number, dt: number) {
    const reach = this.tipRadius + radius + this.blade.thickness / 2;
    if (p.x * p.x + p.z * p.z > reach * reach) return false;
    if (!this.forked && radius <= .25 && this.side &&
        p.x*p.x+p.z*p.z > (this.hubRadius+radius)**2 &&
        !this.nearby[this.bladeCell(c*p.x-s*p.z,s*p.x+c*p.z)]) return false;
    const radial = Math.hypot(p.x, p.z);
    repel(p, 0, 0, this.hubRadius + radius, 0, 1);
    let hit = false;
    const wx = p.x, wz = p.z;
    p.x = c * wx - s * wz; p.z = s * wx + c * wz;
    if (this.forked) hit = this.fitFork(p, radial, radius);
    const inExit = this.inExit(wx, wz, radial);
    const inEntry = wx * entryX + wz * entryZ > radial * this.entryCos;
    const flow = radial >= .5 * this.radius ? Number(inExit) - Number(inEntry) : 0;
    let slide = this.push * dt + this.pump * tipTravel;
    if (this.blade.bend < 0) slide = Math.min(slide, .75 * tipTravel);
    const runs = this.runs;
    const indexed = radius <= .25 && this.side !== 0;
    let cell = indexed ? this.bladeCell(p.x, p.z) : -1;
    let mask = indexed ? this.nearby[cell] ?? 0 : (1 << this.runCount) - 1;
    for (let r = 0; r < this.runCount && mask; r++) {
      if (!(mask & (1 << r))) continue;
      mask &= ~(1 << r);
      // Skip a whole blade when the person is clear of its box.
      const o = 6 * r;
      if (p.x < runs[o + 2] - radius || p.z < runs[o + 3] - radius || p.x > runs[o + 4] + radius || p.z > runs[o + 5] + radius) continue;
      // Resolve the nearest point once per wing. A seam between chords is not a second blade.
      const half = this.blade.thicknessAt((radial - this.blade.startRadius) / this.blade.length) / 2;
      const best = this.nearestOnRun(p.x, p.z, o, indexed ? this.spans[cell*10 + r] : 0);
      if (best >= (half + radius) ** 2) continue;
      const { x: closestX, z: closestZ, tx: tangentX, tz: tangentZ } = this.frame;
      hit = true;
      const distance = Math.sqrt(best);
      let nx = distance > .000001 ? (p.x - closestX) / distance : tangentZ;
      let nz = distance > .000001 ? (p.z - closestZ) / distance : -tangentX;
      const penetration = half + radius - distance;
      if (flow && (nx * p.x + nz * p.z) * flow < 0) {
        // At either mouth, resolve an opposing face or tip sideways around the hub.
        const r = Math.hypot(p.x, p.z);
        const ax = -p.z / r, az = p.x / r;
        const normalAlongArc = ax * nx + az * nz;
        const gain = (normalAlongArc >= 0 ? 1 : -1) / Math.max(.3, Math.abs(normalAlongArc));
        nx = ax * gain; nz = az * gain;
      }
      p.x += nx * penetration; p.z += nz * penetration;
      const goalX = (this.radius + 1) * (c * exitX - s * exitZ) - p.x;
      const goalZ = (this.radius + 1) * (s * exitX + c * exitZ) - p.z;
      const towardGoal = tangentX * goalX + tangentZ * goalZ;
      const direction = flow || (towardGoal >= 0 ? 1 : -Math.max(0, Math.min(1, (radial / this.radius - .45) / .25)));
      p.x += tangentX * slide * direction; p.z += tangentZ * slide * direction;
      if (indexed) {
        cell = this.bladeCell(p.x, p.z);
        mask = (this.nearby[cell] ?? 0) & ~((2 << r) - 1);
      }
    }
    const localX = p.x;
    p.x = c * localX + s * p.z; p.z = c * p.z - s * localX;
    if (this.blade.bend !== 0 && inExit && radial >= .3 * this.radius && hit && tipTravel > 0) {
      // The reference spills a struck walker toward the open rim once per sweep.
      const spill = .5 * tipTravel / Math.hypot(p.x, p.z);
      p.x += p.x * spill; p.z += p.z * spill;
    }
    return hit;
  }
}
