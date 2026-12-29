import { parkAttractions } from './ParkCatalog';
import type { Spot } from './ParkRideShapes';

const attraction = parkAttractions.find(a => a.key === 'bumper')!;
export const bumper = { cars: attraction.capacity, columns: 5, halfX: 5.5, halfZ: 4.75,
  spacing: 2.1, car: .6, seconds: attraction.interactionDuration, rate: 60, corner: 1.1 };
export interface BumperHit { time: number; x: number; z: number; a: number; b: number; power: number }
const homes = Array.from({ length: bumper.cars }, (_, i) => [
  (i % bumper.columns - (bumper.columns - 1) / 2) * bumper.spacing,
  (Math.floor(i / bumper.columns) - (Math.ceil(bumper.cars / bumper.columns) - 1) / 2) * bumper.spacing,
]);

/** Solve the crowded arena once. Retracing the outbound track parks every car without crossing another. */
function driveBumpers() {
  const frames = Math.round(bumper.seconds * bumper.rate / 2), dt = 1 / bumper.rate, n = bumper.cars;
  const track = new Float32Array((frames + 1) * n * 3), hits: BumperHit[] = [];
  const x = homes.map(h => h[0]), z = homes.map(h => h[1]);
  const vx = new Float64Array(n), vz = new Float64Array(n), spin = new Float64Array(n);
  const yaw = homes.map(h => Math.atan2(-h[0], -h[1]));
  const limitX = bumper.halfX - bumper.car - .07, limitZ = bumper.halfZ - bumper.car - .07;
  const radius = bumper.corner - .25 - bumper.car, cornerX = limitX - radius, cornerZ = limitZ - radius;
  const confine = (i: number) => {
    const beforeX = x[i], beforeZ = z[i];
    x[i] = Math.max(-limitX, Math.min(limitX, x[i]));
    z[i] = Math.max(-limitZ, Math.min(limitZ, z[i]));
    const dx = Math.max(0, Math.abs(x[i]) - cornerX), dz = Math.max(0, Math.abs(z[i]) - cornerZ);
    const distance = Math.hypot(dx, dz);
    if (distance > radius) {
      x[i] = Math.sign(x[i]) * (Math.min(Math.abs(x[i]), cornerX) + dx * radius / distance);
      z[i] = Math.sign(z[i]) * (Math.min(Math.abs(z[i]), cornerZ) + dz * radius / distance);
    }
    if (beforeX !== x[i]) vx[i] *= -.8;
    if (beforeZ !== z[i]) vz[i] *= -.8;
  };
  for (let f = 0; f <= frames; f++) {
    const time = f * dt;
    for (let i = 0; i < n; i++) {
      const at = (f * n + i) * 3;
      track[at] = x[i]; track[at + 1] = z[i]; track[at + 2] = yaw[i];
    }
    if (f === frames) break;
    const drive = Math.min(1, time / .5, (frames / bumper.rate - time) / .5);
    for (let i = 0; i < n; i++) {
      const beat = Math.floor(time / 1.15 + i * .37), rival = (i + 1 + beat % (n - 1)) % n;
      let dx = x[rival] - x[i], dz = z[rival] - z[i];
      if ((beat + i) % 3 === 2) {
        dx = Math.sin(beat * 2.4 + i * 1.9) * limitX * .85 - x[i];
        dz = Math.cos(beat * 1.7 + i * 2.3) * limitZ * .85 - z[i];
      }
      const d = Math.hypot(dx, dz) || 1;
      vx[i] = (vx[i] + dx / d * 7.5 * drive * dt) * (1 - 1.7 * dt);
      vz[i] = (vz[i] + dz / d * 7.5 * drive * dt) * (1 - 1.7 * dt);
      x[i] += vx[i] * dt; z[i] += vz[i] * dt;
      const heading = Math.atan2(vx[i], vz[i]), turn = Math.atan2(Math.sin(heading - yaw[i]), Math.cos(heading - yaw[i]));
      if (Math.hypot(vx[i], vz[i]) > .3) yaw[i] += turn * dt * 5;
      yaw[i] += spin[i] * dt; spin[i] *= 1 - 3.2 * dt;
      confine(i);
    }
    // Multiple contact passes prevent one resolved pair from pushing a car into its other neighbour.
    for (let pass = 0; pass < 10; pass++) {
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const dx = x[b] - x[a], dz = z[b] - z[a], d = Math.hypot(dx, dz), overlap = bumper.car * 2 - d;
        if (overlap <= 0) continue;
        const nx = d > 1e-8 ? dx / d : 1, nz = d > 1e-8 ? dz / d : 0;
        x[a] -= nx * overlap / 2; z[a] -= nz * overlap / 2;
        x[b] += nx * overlap / 2; z[b] += nz * overlap / 2;
        if (pass) continue;
        const closing = (vx[a] - vx[b]) * nx + (vz[a] - vz[b]) * nz;
        if (closing <= 0) continue;
        const kick = closing * .95 + .5, power = Math.min(1, closing / 3);
        vx[a] -= nx * kick; vz[a] -= nz * kick; vx[b] += nx * kick; vz[b] += nz * kick;
        spin[a] += (a + b) % 2 ? 4.5 : -4.5; spin[b] -= (a + b) % 2 ? 3.5 : -3.5;
        const hit = { time: time + dt, x: (x[a] + x[b]) / 2, z: (z[a] + z[b]) / 2, a, b, power };
        hits.push(hit, { ...hit, time: bumper.seconds - hit.time });
      }
      for (let i = 0; i < n; i++) confine(i);
    }
  }
  hits.sort((a, b) => a.time - b.time);
  return { track, hits, frames };
}
const driven = driveBumpers();
export const bumperHits: readonly BumperHit[] = driven.hits;

/** Sampling allocates nothing; the same positions drive the car mesh and its seated visitor. */
export function bumperCar(slot: number, t: number, out: Spot) {
  const phase = Math.max(0, Math.min(1, t)), f = Math.min(phase, 1 - phase) * 2 * driven.frames;
  const a = Math.min(driven.frames - 1, Math.floor(f)), k = f - a;
  const i = (a * bumper.cars + slot) * 3, j = i + bumper.cars * 3, d = driven.track;
  out.x = d[i] + (d[j] - d[i]) * k; out.z = d[i + 1] + (d[j + 1] - d[i + 1]) * k; out.y = 0;
  out.yaw = d[i + 2] + Math.atan2(Math.sin(d[j + 2] - d[i + 2]), Math.cos(d[j + 2] - d[i + 2])) * k;
  return out;
}
