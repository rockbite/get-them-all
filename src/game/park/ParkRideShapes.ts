/**
 * Pure ride geometry: one set of curves drives the clay models and the people riding them.
 * Coordinates are local to the attraction. +Z faces the camera; y = 0 is the ground.
 */
export interface Spot { x: number; y: number; z: number; yaw: number }

const TAU = Math.PI * 2;
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** Top of every plinth. */
export const plotTop = .3;

type Knot = readonly [x: number, y: number, z: number];

/** Catmull-Rom curve with an arc-length table, so riders keep an even pace through every bend. */
export class RideTrack {
  readonly points: Float64Array;
  private readonly lengths: Float64Array;
  readonly length: number;
  constructor(knots: readonly Knot[], private readonly steps = 72) {
    this.points = new Float64Array((steps + 1) * 3);
    this.lengths = new Float64Array(steps + 1);
    const last = knots.length - 1;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps * last, k = Math.min(last - 1, Math.floor(f)), t = f - k;
      const a = knots[Math.max(0, k - 1)], b = knots[k], c = knots[k + 1], d = knots[Math.min(last, k + 2)];
      for (let n = 0; n < 3; n++) this.points[i * 3 + n] = .5 * (2 * b[n] + (c[n] - a[n]) * t
        + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
      if (i) this.lengths[i] = this.lengths[i - 1] + Math.hypot(this.points[i * 3] - this.points[i * 3 - 3],
        this.points[i * 3 + 1] - this.points[i * 3 - 2], this.points[i * 3 + 2] - this.points[i * 3 - 1]);
    }
    this.length = this.lengths[steps];
  }
  /** Position and heading at a 0..1 fraction of the travelled distance. */
  at(fraction: number, out: Spot) {
    const wanted = clamp01(fraction) * this.length;
    let lo = 0, hi = this.steps;
    while (hi - lo > 1) { const mid = lo + hi >> 1; if (this.lengths[mid] <= wanted) lo = mid; else hi = mid; }
    const span = this.lengths[hi] - this.lengths[lo], t = span ? (wanted - this.lengths[lo]) / span : 0;
    const p = this.points, a = lo * 3, b = hi * 3;
    out.x = p[a] + (p[b] - p[a]) * t; out.y = p[a + 1] + (p[b + 1] - p[a + 1]) * t; out.z = p[a + 2] + (p[b + 2] - p[a + 2]) * t;
    out.yaw = Math.atan2(p[b] - p[a], p[b + 2] - p[a + 2]);
    return out;
  }
  /** Horizontal distance to the curve; writes the closest height to `nearestY`. */
  nearestY = 0;
  distance(x: number, z: number) {
    let best = Infinity;
    for (let i = 0; i <= this.steps; i++) {
      const d = Math.hypot(this.points[i * 3] - x, this.points[i * 3 + 2] - z);
      if (d < best) { best = d; this.nearestY = this.points[i * 3 + 1]; }
    }
    return best;
  }
}

// ── Slide hill ──────────────────────────────────────────────────────────────
export const slideHill = { x: -.3, z: -.55, rx: 2.1, rz: 1.95, height: 2.55, steps: 10 };
export const slideStairs = new RideTrack([[-1.72, .5, 1.62], [-1.66, 1.05, .78], [-1.45, 1.72, -.08],
  [-1.08, 2.4, -.82], [-.5, 2.92, -1.3]]);
export const slideChute = new RideTrack([[-.42, 2.98, -1.26], [.14, 2.8, -.98], [.74, 2.22, -.42],
  [.72, 1.5, .24], [.78, .98, .74], [1.12, .84, 1.16]]);
export const slideCushion = { x: 1.24, z: 1.5, radius: .92, top: .66 };
const chuteEnd = slideChute.at(1, { x: 0, y: 0, z: 0, yaw: 0 });

/** A soft dome, pulled up beneath the steps and carved beneath the chute. */
export function slideHillHeight(x: number, z: number) {
  const u = Math.hypot((x - slideHill.x) / slideHill.rx, (z - slideHill.z) / slideHill.rz);
  if (u >= 1) return 0;
  let h = slideHill.height * (.5 + .5 * Math.cos(Math.PI * u)) ** .56;
  const stairs = slideStairs.distance(x, z), stepY = slideStairs.nearestY - plotTop - .2;
  h = Math.max(h, stepY - Math.max(0, stairs - .38) * 2.6);
  h = Math.min(h, stepY + .06 + Math.max(0, stairs - .46) * 2.4);
  const chute = slideChute.distance(x, z), chuteY = slideChute.nearestY - plotTop;
  h = Math.max(h, chuteY - .3 - Math.max(0, chute - .4) * 2.2);
  h = Math.min(h, chuteY - .16 + Math.max(0, chute - .5) * 2.4);
  return Math.max(0, h) * smooth(clamp01((1 - u) / .16));
}

export const slideTimes = { climb: .4, launch: .47, leave: .75, land: .805 };
export interface RidePose extends Spot { pitch: number; arms: number; floor: number; animation: 'idle' | 'walk' | 'sit' | 'jump' | 'cheer' | 'slide' }

export function poseSlide(t: number, p: RidePose) {
  const time = slideTimes;
  if (t < time.climb) {
    const f = t / time.climb, step = f * slideHill.steps;
    slideStairs.at(f, p);
    p.floor = p.y; p.y += Math.abs(Math.sin(step * Math.PI)) * .15;
    p.animation = 'walk';
  } else if (t < time.launch) {
    const f = (t - time.climb) / (time.launch - time.climb);
    slideChute.at(0, p); const yaw = p.yaw;
    slideStairs.at(1, p);
    const from = Math.PI - .55; p.x += (-.42 - p.x) * f; p.z += (-1.26 - p.z) * f;
    p.yaw = from + (yaw - from) * smooth(f); p.floor = p.y = 2.95;
    // A little "ready?" hop on the summit.
    p.y += Math.sin(f * Math.PI) * .32; p.animation = 'cheer'; p.arms = -2.7;
  } else if (t < time.leave) {
    const f = (t - time.launch) / (time.leave - time.launch), d = f ** 1.55;
    slideChute.at(d, p); p.floor = p.y; p.y -= .16;
    p.pitch = .34; p.arms = -2.55 + Math.sin(t * 90) * .16; p.animation = 'slide';
  } else if (t < time.land) {
    const f = (t - time.leave) / (time.land - time.leave), c = slideCushion;
    p.x = chuteEnd.x + (c.x - chuteEnd.x) * f; p.z = chuteEnd.z + (c.z - chuteEnd.z) * f;
    p.y = chuteEnd.y - .16 + (c.top - .28 - chuteEnd.y + .16) * f + Math.sin(f * Math.PI) * .42;
    p.floor = c.top; p.yaw = chuteEnd.yaw; p.pitch = .34 * (1 - f); p.arms = -2.7; p.animation = 'slide';
  } else {
    // Sink into the cushion, then two shrinking bounces on the feet.
    const f = (t - time.land) / (1 - time.land), c = slideCushion, bounce = f * 2.5;
    const height = Math.abs(Math.sin(bounce * Math.PI)) * .62 * (1 - f) ** 1.2;
    p.x = c.x; p.z = c.z; p.floor = c.top; p.y = c.top - .16 + height;
    p.yaw = chuteEnd.yaw + smooth(clamp01(f * 1.4)) * (TAU - chuteEnd.yaw); p.arms = -2.6; p.animation = 'cheer';
  }
}

// ── Bounce castle ───────────────────────────────────────────────────────────
export const bounce = { columns: 3, gapX: 1.24, gapZ: 1.42, top: .98, bottom: .5, jumps: 5 };
export const bounceSpot = (slot: number) => ({ x: (slot % 3 - 1) * bounce.gapX, z: (Math.floor(slot / 3) - .5) * bounce.gapZ + .06 });

export function poseBounce(slot: number, t: number, p: RidePose) {
  const spot = bounceSpot(slot), travel = Math.min(bounce.jumps - 1e-6, t * bounce.jumps);
  const jump = Math.floor(travel), f = travel - jump, last = jump === bounce.jumps - 1;
  const height = last ? .75 : 1.2 + (slot * 7 + jump * 5) % 4 * .24;
  const contact = clamp01(1 - Math.min(f, 1 - f) / .13);
  p.x = spot.x; p.z = spot.z; p.floor = bounce.top;
  p.y = bounce.top + height * 4 * f * (1 - f) - contact * contact * .24;
  p.yaw = Math.sin((slot * 1.7 + jump) * 2.1) * .55;
  p.arms = -1.2 - 1.5 * Math.sin(f * Math.PI); p.animation = 'jump';
  // Alternate riders somersault, so the castle always has someone upside down.
  if (!last && (jump + slot) % 2 === 1) p.pitch = (slot % 2 ? 1 : -1) * TAU * smooth(clamp01((f - .1) / .8));
}

// ── Teacups ─────────────────────────────────────────────────────────────────
export const teacups = { orbit: 1.5, seat: .27, turns: 2, spins: [-3, 4, -3] };
export const teacupOrbit = (cup: number, t: number) => cup * TAU / 3 + smooth(t) * TAU * teacups.turns;
export const teacupSpin = (cup: number, t: number) => smooth(t) * TAU * teacups.spins[cup];

export function poseTeacup(slot: number, t: number, p: RidePose) {
  const cup = Math.floor(slot / 2), orbit = teacupOrbit(cup, t), facing = orbit + teacupSpin(cup, t);
  const side = slot % 2 ? 1 : -1, whirl = Math.sin(t * Math.PI);
  p.x = Math.sin(orbit) * teacups.orbit + Math.cos(facing) * side * teacups.seat;
  p.z = Math.cos(orbit) * teacups.orbit - Math.sin(facing) * side * teacups.seat;
  p.y = .5; p.floor = .5; p.yaw = facing + side * .5; p.animation = 'sit';
  p.arms = -.5 - 2 * smooth(clamp01(whirl * 1.6 - .35)); p.pitch = .2 * whirl;
}

// ── Ferris wheel ────────────────────────────────────────────────────────────
/** The wheel leans away from the camera, so it reads as a circle from the park's high view. */
export const ferris = { hubY: 3.72, hubZ: -1.05, radius: 2.4, lean: .3, front: 1, seat: 1.34 };
const leanCos = Math.cos(ferris.lean), leanSin = Math.sin(ferris.lean);
export function ferrisPivot(angle: number, out: Spot) {
  const drop = Math.cos(angle) * ferris.radius;
  out.x = Math.sin(angle) * ferris.radius;
  out.y = ferris.hubY - drop * leanCos + ferris.front * leanSin;
  out.z = ferris.hubZ + drop * leanSin + ferris.front * leanCos;
  return out;
}

export function poseFerrisRider(slot: number, angle: number, capacity: number, p: RidePose) {
  const at = angle + slot * TAU / capacity;
  ferrisPivot(at, p);
  p.y -= ferris.seat; p.floor = p.y; p.yaw = 0; p.animation = 'sit';
  // Hands go up over the top of the wheel.
  p.arms = -.5 - 2.1 * smooth(clamp01(-Math.cos(at) * 1.5 - .2));
}

// ── Bumper cars ─────────────────────────────────────────────────────────────
export const bumper = { cars: 4, halfX: 2.06, halfZ: 1.86, car: .6, seconds: 9, rate: 30 };
export interface BumperHit { time: number; x: number; z: number; a: number; b: number; power: number }
const homes = [[-1.05, .85], [1.05, .85], [1.05, -.75], [-1.05, -.75]] as const;

/** Real little collisions, solved once and replayed: the same fun every lap and nothing per frame. */
function driveBumpers() {
  const frames = bumper.seconds * bumper.rate, dt = 1 / bumper.rate, n = bumper.cars;
  const track = new Float32Array((frames + 1) * n * 3), hits: BumperHit[] = [];
  const x = homes.map(h => h[0] as number), z = homes.map(h => h[1] as number);
  const vx = [0, 0, 0, 0], vz = [0, 0, 0, 0], yaw = homes.map(h => Math.atan2(-h[0], -h[1])), spin = [0, 0, 0, 0];
  const start = [...yaw];
  for (let f = 0; f <= frames; f++) {
    const time = f * dt, home = smooth(clamp01((time - 7.2) / 1.6));
    for (let i = 0; i < n; i++) {
      const at = (f * n + i) * 3;
      track[at] = x[i] + (homes[i][0] - x[i]) * home; track[at + 1] = z[i] + (homes[i][1] - z[i]) * home;
      const turn = Math.atan2(Math.sin(start[i] - yaw[i]), Math.cos(start[i] - yaw[i]));
      track[at + 2] = yaw[i] + turn * home;
    }
    const drive = clamp01(time / .5) * (1 - home);
    for (let i = 0; i < n; i++) {
      // Chase a rival, peel away, then pick the next one.
      const beat = Math.floor(time / 1.15 + i * .37), rival = (i + 1 + beat % 3) % n, flee = (beat + i) % 3 === 2;
      let dx = flee ? Math.sin(beat * 2.4 + i * 1.9) * 1.3 - x[i] : x[rival] - x[i];
      let dz = flee ? Math.cos(beat * 1.7 + i * 2.3) * 1.1 - z[i] : z[rival] - z[i];
      const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      vx[i] = (vx[i] + dx * 7.5 * drive * dt) * (1 - 1.7 * dt); vz[i] = (vz[i] + dz * 7.5 * drive * dt) * (1 - 1.7 * dt);
      x[i] += vx[i] * dt; z[i] += vz[i] * dt;
      const heading = Math.atan2(vx[i], vz[i]), turn = Math.atan2(Math.sin(heading - yaw[i]), Math.cos(heading - yaw[i]));
      if (Math.hypot(vx[i], vz[i]) > .3) yaw[i] += turn * Math.min(1, dt * 5);
      yaw[i] += spin[i] * dt; spin[i] *= 1 - 3.2 * dt;
      const limitX = bumper.halfX - bumper.car, limitZ = bumper.halfZ - bumper.car;
      if (Math.abs(x[i]) > limitX) { x[i] = Math.sign(x[i]) * limitX; vx[i] *= -.9; spin[i] += vz[i] * 1.4; }
      if (Math.abs(z[i]) > limitZ) { z[i] = Math.sign(z[i]) * limitZ; vz[i] *= -.9; spin[i] -= vx[i] * 1.4; }
    }
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const dx = x[b] - x[a], dz = z[b] - z[a], d = Math.hypot(dx, dz) || 1, overlap = bumper.car * 2 - d;
      if (overlap <= 0) continue;
      const nx = dx / d, nz = dz / d, closing = (vx[a] - vx[b]) * nx + (vz[a] - vz[b]) * nz;
      x[a] -= nx * overlap / 2; z[a] -= nz * overlap / 2; x[b] += nx * overlap / 2; z[b] += nz * overlap / 2;
      if (closing <= 0) continue;
      const kick = closing * .95 + .5;
      vx[a] -= nx * kick; vz[a] -= nz * kick; vx[b] += nx * kick; vz[b] += nz * kick;
      spin[a] += (a + b) % 2 ? 4.5 : -4.5; spin[b] -= (a + b) % 2 ? 3.5 : -3.5;
      if (home === 0) hits.push({ time, x: (x[a] + x[b]) / 2, z: (z[a] + z[b]) / 2, a, b, power: Math.min(1, closing / 3) });
    }
  }
  return { track, hits };
}
const driven = driveBumpers();
export const bumperHits: readonly BumperHit[] = driven.hits;

export function bumperCar(slot: number, t: number, out: Spot) {
  const frames = bumper.seconds * bumper.rate, f = clamp01(t) * frames, a = Math.min(frames - 1, Math.floor(f)), k = f - a;
  const i = (a * bumper.cars + slot) * 3, j = i + bumper.cars * 3, d = driven.track;
  out.x = d[i] + (d[j] - d[i]) * k; out.z = d[i + 1] + (d[j + 1] - d[i + 1]) * k; out.y = 0;
  out.yaw = d[i + 2] + Math.atan2(Math.sin(d[j + 2] - d[i + 2]), Math.cos(d[j + 2] - d[i + 2])) * k;
  return out;
}

export function poseBumper(slot: number, t: number, p: RidePose) {
  bumperCar(slot, t, p); p.y = .47; p.floor = p.y; p.animation = 'sit'; p.arms = -1.15;
  const time = t * bumper.seconds;
  for (const hit of bumperHits) if ((hit.a === slot || hit.b === slot) && time >= hit.time && time < hit.time + .5) {
    const k = 1 - (time - hit.time) / .5;
    p.arms = -1.15 - 1.5 * k * hit.power; p.pitch = -.35 * k * hit.power * Math.sin((time - hit.time) * 18);
  }
}

// ── Flying chairs ───────────────────────────────────────────────────────────
export const chairs = { ring: 1.5, chain: 1.95, height: 3.05, turns: 4, flare: .6, rise: .45, wave: .12 };
const ramp = .24;
/** Speed ramps up, holds and ramps down; its integral keeps the start and end angles identical. */
export function chairTurn(t: number) {
  const total = 1 - ramp;
  const area = t < ramp ? t * t / (2 * ramp) : t > 1 - ramp ? total - (1 - t) ** 2 / (2 * ramp) : t - ramp / 2;
  return area / total * TAU * chairs.turns;
}
export const chairLift = (t: number) => smooth(clamp01(Math.min(t, 1 - t) / .3));
export function chairSeat(slot: number, capacity: number, t: number, out: Spot) {
  const angle = slot * TAU / capacity + chairTurn(t), lift = chairLift(t), flare = chairs.flare * lift;
  const reach = chairs.ring + Math.sin(flare) * chairs.chain;
  out.x = Math.sin(angle) * reach; out.z = Math.cos(angle) * reach; out.yaw = angle;
  out.y = chairs.height + chairs.rise * lift - Math.cos(flare) * chairs.chain + Math.sin(angle) * reach * chairs.wave * lift;
  return out;
}

export function poseChair(slot: number, capacity: number, t: number, p: RidePose) {
  chairSeat(slot, capacity, t, p);
  p.y -= .3; p.floor = plotTop; p.yaw += Math.PI / 2; p.animation = 'sit';
  const lift = chairLift(t); p.pitch = .25 * lift; p.arms = -.5 - 2.1 * lift;
}

// ── Dance stage ─────────────────────────────────────────────────────────────
export const dance = { floorX: 0, floorZ: .62, floor: .46, bpm: 116 };
export function poseDance(slot: number, beat: number, p: RidePose) {
  const row = Math.floor(slot / 4), column = slot % 4;
  const move = Math.floor(beat / 4) % 4, f = beat - Math.floor(beat), hop = Math.sin(f * Math.PI);
  p.x = (column - 1.5) * .88 + (row ? .22 : -.22); p.z = dance.floorZ + (row ? -.52 : .56);
  p.yaw = 0; p.floor = dance.floor; p.y = dance.floor; p.animation = 'cheer';
  const bar = beat / 4 - Math.floor(beat / 4);
  if (move === 0) { p.y += hop * .22; p.arms = -2.7 + Math.cos(f * TAU) * .5; }
  else if (move === 1) {
    // Everyone steps left and right together.
    p.x += Math.sin(bar * TAU) * .24; p.y += hop * .1; p.yaw = Math.cos(bar * TAU) * .6; p.arms = -1.6 + Math.sin(beat * Math.PI) * 1;
  } else if (move === 2) { p.yaw = smooth(bar) * TAU * (row ? -1 : 1); p.y += hop * .14; p.arms = -1.65; }
  else {
    const wave = clamp01(1 - Math.abs(bar * 5.5 - .75 - column) / .9);
    p.y += Math.sin(wave * Math.PI / 2) * .75; p.arms = -.6 - wave * 2.2;
  }
}
