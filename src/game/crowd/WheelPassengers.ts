import { exitFadeLength, exitFadeStart } from './exitFade';
import type { PassengerFare } from '../economy/PassengerFares';
import type { Gate } from '../Gate';
import { ENTRY_ANGLE, EXIT_ANGLE, wrapAngle } from '../gate/GateContact';
import type { Walker } from './DoorTraffic';
import { advanceWalkPhase } from './bakedWalk';
import { drumPace, entrancePace } from './walkingPace';

interface Seat {
  sector: number;
  depth: number;
  across: number;
  overflow?: boolean;
}
interface Point { x: number; z: number }

const tau = 2 * Math.PI;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const wrap = (a: number) => a - tau * Math.floor(a / tau);
const pitch = .58;

class Passenger {
  fare?: PassengerFare;
  x = 0; z = 0; previousX = 0; previousZ = 0;
  yaw = 0; speed = 0; phase = 0; scale = 1;
  pace = 1;
  owner?: Walker;
  state: 'mouth' | 'riding' | 'exit' = 'mouth';
  goldenExit = false;
  seat?: Seat;
  radial = 0; across = .5; outward = false; rideTime = 0;
}

/** The other members of a weighted admission use individual standing positions between
 * the actual wings. Only the group's simulated leader takes a slot and pays admission. */
export class WheelPassengers {
  onExit?: (point: Point, kind: Walker['kind']) => void;
  readonly people: Passenger[] = [];
  private readonly pool: Passenger[] = [];
  private free: Seat[][] = [];
  private builtRadius = 0;
  private capacity = 0;
  private serial = 0;
  private seed = 76123;
  atEntrance = 0;
  beforeExit = 0;

  capacityPerTurn(gate: Gate) {
    if (this.free.length !== gate.contact.compartments || Math.abs(gate.radius - this.builtRadius) > .45) this.rebuild(gate);
    return this.capacity;
  }

  canReceive(weight: number, gate: Gate) {
    if (weight <= 1) return true;
    const count = gate.contact.compartments, width = tau / count, rim = Math.max(.5, gate.radius - .43);
    if (this.free.length !== count || Math.abs(gate.radius - this.builtRadius) > .45) this.rebuild(gate);
    const bend = gate.contact.wingBend(rim);
    const from = Math.floor((ENTRY_ANGLE - gate.entryHalfGap + gate.angle - bend) / width);
    const to = Math.floor((ENTRY_ANGLE + gate.entryHalfGap + gate.angle - bend) / width);
    let seats = 0;
    for (let i = from; i <= to; i++) seats += this.free[(i % count + count) % count].length;
    // Three walkable rows at the physical opening. Everyone else remains in the plaza.
    const staging = Math.max(weight - 1, 3 * Math.floor(2 * gate.radius * Math.sin(gate.entryHalfGap) / pitch));
    // A party larger than one small compartment may straddle successive openings.
    return this.atEntrance < seats && this.atEntrance + weight - 1 <= staging;
  }

  add(owner: Walker, members?: readonly Point[]) {
    const count = owner.weight;
    owner.wheelMembers = Math.max(0, count - 1);
    for (let i = 1; i < count; i++) {
      const p = this.pool.pop() ?? new Passenger();
      const seed = (++this.serial * .61803398875) % 1;
      const start = members?.[i];
      const a = ENTRY_ANGLE + (seed - .5) * .12;
      const r = Math.hypot(owner.x, owner.z) + i * .012;
      p.x = p.previousX = start?.x ?? r * Math.cos(a);
      p.z = p.previousZ = start?.z ?? r * Math.sin(a);
      p.state = 'mouth'; p.owner = owner;
      p.goldenExit = false;
      p.fare = owner.additionalFares?.[i - 1];
      p.seat = undefined; p.outward = false; p.rideTime = 0;
      p.scale = 1; p.phase = seed * 6;
      p.yaw = Math.atan2(p.x, p.z); p.speed = 0; p.pace = .9 + seed * .2;
      this.people.push(p);
      this.atEntrance++;
      this.beforeExit++;
    }
  }

  clear() {
    for (const p of this.people) { p.owner = undefined; this.pool.push(p); }
    this.people.length = this.atEntrance = this.beforeExit = 0;
    this.free = []; this.builtRadius = 0;
  }

  private reserve(sector: number) {
    const free = this.free[sector];
    if (!free.length) return undefined;
    // People entering a shared compartment move past its lip towards the clear interior.
    // Sample two vacancies instead of repeatedly filling the last spot vacated near the rim.
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    const a = Math.floor(this.seed / 4294967296 * free.length);
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    const b = Math.floor(this.seed / 4294967296 * free.length);
    const i = free[a].depth < free[b].depth ? a : b;
    const seat = free[i];
    free[i] = free[free.length - 1]; free.pop();
    return seat;
  }

  /** Even spacing in the free area of each sector, including a whole-body margin by the wings. */
  private rebuild(gate: Gate) {
    const count = gate.contact.compartments, sectorWidth = tau / count;
    this.free = Array.from({ length: count }, () => []);
    this.builtRadius = gate.radius;
    const inner = gate.contact.hubRadius + .38, outer = gate.radius - .43;
    const rows = Math.max(1, Math.floor((outer - inner) / pitch));
    for (let row = 0; row < rows; row++) {
      const depth = (row + .5) / rows, radial = inner + (outer - inner) * depth;
      const width = sectorWidth - 2 * gate.contact.wingClearance(radial);
      const columns = Math.floor(width * radial / pitch);
      for (let col = 0; col < columns; col++) {
        const across = (col + .5) / columns;
        for (let sector = 0; sector < count; sector++) this.free[sector].push({ sector, depth, across });
      }
    }
    this.capacity = Math.max(count, this.free.reduce((total, seats) => total + seats.length, 0));
    for (const p of this.people) {
      if (p.state !== 'riding') continue;
      const radial = Math.hypot(p.x, p.z);
      const local = wrap(Math.atan2(p.z,p.x) + gate.angle - gate.contact.wingBend(radial));
      const sector = Math.floor(local / sectorWidth) % count;
      p.across = clamp((local % sectorWidth - gate.contact.wingClearance(radial)) /
        Math.max(.05, sectorWidth - 2 * gate.contact.wingClearance(radial)), 0, 1);
      p.seat = this.reserve(sector) ?? { sector, depth: clamp((radial - inner) / Math.max(.1, outer - inner), 0, 1),
        across: p.across, overflow: true };
    }
  }

  tick(gate: Gate, dt: number, walkSpeed: number, pressure = 0) {
    if (!this.people.length) return;
    const count = gate.contact.compartments, width = tau / count, radius = gate.radius;
    if (this.free.length !== count || Math.abs(radius - this.builtRadius) > .45) this.rebuild(gate);
    const rim = radius - .43, inner = gate.contact.hubRadius + .38;
    const mouthMargin = gate.contact.wingClearance(rim), mouthBend = gate.contact.wingBend(rim);
    const turn = Math.abs(gate.angle - gate.previousAngle) / dt;
    const entry = entrancePace(pressure) * gate.entrancePull, inside = drumPace(turn * gate.contact.tipRadius);
    this.atEntrance = this.beforeExit = 0;
    let retained = 0;
    for (const p of this.people) {
      p.previousX = p.x; p.previousZ = p.z;
      const pace = p.state === 'mouth' ? entry : p.state === 'riding' ? inside : 1;
      const stride = dt * Math.min(9, walkSpeed * 1.65 * p.pace * pace);
      if (p.state === 'mouth') {
        const angle = Math.atan2(p.z,p.x);
        const local = wrap(angle + gate.angle - mouthBend);
        const sector = Math.floor(local / width), along = local - sector * width;
        const open = this.free[sector]?.length && along >= mouthMargin && along <= width - mouthMargin;
        if (open) {
          const r = Math.hypot(p.x, p.z), next = Math.max(rim, r - stride);
          p.x *= next / r; p.z *= next / r;
          if (next <= rim) p.seat = this.reserve(sector);
        } else {
          // Slide along the lip to the nearest accessible part of the entry. A stopped
          // wing can divide the opening and one side may already be full.
          let closest = Infinity, destination = angle;
          for (let lane = 0; lane <= 10; lane++) {
            const target = ENTRY_ANGLE + (lane / 5 - 1) * Math.max(0, gate.entryHalfGap - .29 / radius);
            const pos = wrap(target + gate.angle - mouthBend), aisle = Math.floor(pos / width);
            const within = pos - aisle * width;
            if (!this.free[aisle]?.length || within < mouthMargin || within > width - mouthMargin) continue;
            const dist = wrapAngle(target - angle);
            if (Math.abs(dist) < closest) { closest = Math.abs(dist); destination = angle + dist; }
          }
          const r = Math.hypot(p.x,p.z), a = angle + clamp(destination - angle, -stride / r, stride / r);
          p.x = r * Math.cos(a); p.z = r * Math.sin(a);
        }
        if (p.seat) {
          p.state = 'riding';
          p.radial = Math.hypot(p.x,p.z);
          p.across = (along - mouthMargin) / (width - 2 * mouthMargin);
        } else this.atEntrance++;
      } else if (p.state === 'riding') {
        const seat = p.seat!;
        const seatedRadius = inner + seat.depth * (rim - inner);
        const radialStep = Math.max(stride, Math.min(5, turn * radius * .60) * dt * p.pace);
        const goal = p.outward ? rim : seatedRadius;
        p.radial += clamp(goal - p.radial, -radialStep, radialStep);
        const sideways = radialStep / Math.max(.4, p.radial * width);
        p.across += clamp(seat.across - p.across, -sideways, sideways);
        if (!p.outward && Math.abs(p.radial - seatedRadius) < .04 && Math.abs(p.across - seat.across) < .035) {
          p.rideTime += dt;
          // Leave only after actually reaching the reserved position and riding in it.
          // A spiral's angle at this radius differs from its angle at the exit lip.
          const rimAngle = seat.sector * width + mouthBend + mouthMargin + (width - 2 * mouthMargin) * seat.across - gate.angle;
          const remaining = wrap(rimAngle - EXIT_ANGLE);
          const exitTravel = (rim - p.radial) / (radialStep / dt);
          const timeToLip = remaining / Math.max(.001, turn);
          if (p.rideTime >= .8 + (1 - seat.depth) * .75 && (timeToLip <= exitTravel + .24 ||
            Math.abs(wrapAngle(rimAngle - EXIT_ANGLE)) < gate.exitHalfGap * (.39 / .44))) p.outward = true;
        }
        const clearance = Math.min(width * .49, gate.contact.wingClearance(p.radial));
        const a = seat.sector * width + gate.contact.wingBend(p.radial)
          + clearance + (width - 2 * clearance) * p.across - gate.angle;
        p.x = Math.cos(a) * p.radial; p.z = Math.sin(a) * p.radial;
        if (p.outward && p.radial >= rim - .03 && Math.abs(wrapAngle(a - EXIT_ANGLE)) < gate.exitHalfGap * (.43 / .44) - .02) {
          p.state = 'exit';
          if (!seat.overflow) this.free[seat.sector].push(seat);
          p.seat = undefined;
        }
      } else {
        const r = Math.hypot(p.x,p.z);
        const angle = EXIT_ANGLE + (p.pace - 1) * 2.7;
        // Cross the threshold radially before fanning into the lobby.
        const dx = p.x / r, dz = p.z / r;
        const fan = clamp((r - radius) / 1.5, 0, 1);
        p.x += ((1-fan)*dx + fan*Math.cos(angle)) * stride * 1.7;
        p.z += ((1-fan)*dz + fan*Math.sin(angle)) * stride * 1.7;
        if (p.owner && Math.hypot(p.x, p.z) >= radius) {
          p.goldenExit = gate.goldenDoorActive;
          this.onExit?.(p, p.owner.kind);
          p.owner.wheelMembers--;
          p.owner = undefined;
        }
        p.scale = clamp((radius + exitFadeStart + exitFadeLength - r) / exitFadeLength, 0, 1);
        if (!p.scale) { p.owner = undefined; this.pool.push(p); continue; }
      }
      const dx = p.x - p.previousX, dz = p.z - p.previousZ;
      p.speed = Math.min(4, Math.hypot(dx,dz) / dt);
      if (p.speed > .08) p.yaw += wrapAngle(Math.atan2(-dx,-dz) - p.yaw) * Math.min(1, dt * 14);
      p.phase = advanceWalkPhase(p.phase, p.speed, dt);
      if (p.owner) this.beforeExit++;
      this.people[retained++] = p;
    }
    this.people.length = retained;
  }
}
