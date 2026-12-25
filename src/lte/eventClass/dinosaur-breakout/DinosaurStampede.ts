import { Vector3 } from 'three/webgpu';
import type { EventStationView } from '../../economy/EventReadModel';
import type { EventClassContext } from '../EventClass';

import type { DinosaurStreets } from './DinosaurStreets';

export const stampedeTiming = { duration: 10, windup: .65, step: .27 } as const;
// The authored stance carries each planted foot back 1.07 world units.
const speed = 1.07 / stampedeTiming.step;
const turnSpeed = 3.25;
const crowdThreshold = 80, chargeSteps = 5;
const epsilon = 1e-9;
// Sole centers of the current Walk clip at touchdown, one and two thirds of
// stance, lift-off, and two thirds of the return swing (actor-local x/z).
const leftFoot = { side: .475, plant: .665, firstThird: .315, secondThird: -.045, lift: -.405, swing: .435 };
const rightFoot = { side: -.485, plant: .660, firstThird: .305, secondThird: -.055, lift: -.405, swing: .425 };
// Empty-plaza runs cross the streets linking the front and rear depot approaches.
// Coordinates are depth beyond the gate rim and lateral distance from its approach axis.
const crossings = [[4.2, -3.6], [10.3, 3.8], [15.5, -.8], [4.4, 4.0]] as const;

function dispatching(station: EventStationView) {
  return (station.state === 'automated' || station.state === 'running') && station.unpaidWalkers > 0;
}

type Step = (x: number, z: number, yaw: number, hits: number, age: number, pendingHits: number, kickSide?: number) => void;

export class DinosaurStampede {
  private readonly state: Record<string, number>;
  private readonly crowd = Array.from({ length: 24 }, () => ({ x: 0, z: 0 }));
  private readonly depot = new Vector3();
  private readonly rider = { x: 0, z: 0 };

  constructor(private ctx: EventClassContext, private onStep: Step, private streets: DinosaurStreets) {
    this.state = ctx.gameplay.state;
  }

  begin() {
    const s = this.state;
    s.rageStep = 0;
    s.rageSample = 0;
    s.rageSoleHits = 0;
    s.rageLeg = 0;
    s.rageLaunched = 0;
    s.rageCoast = 0;
    s.rageCrowdUntil = 0;
    s.rageWarning = 0;
    s.rageStrideX = s.x;
    s.rageStrideZ = s.z;
    s.rageStrideYaw = s.yaw;
  }

  update(dt: number, elapsed: number, remaining: number) {
    const start = Math.max(elapsed, stampedeTiming.windup);
    const end = Math.min(elapsed + dt, stampedeTiming.duration);
    const s = this.state;
    if (elapsed < stampedeTiming.windup) {
      if (!s.rageWarning) {
        s.rageWarning = 1;
        if (!this.chargeCrowd() && !this.seek()) this.chooseStreet();
      }
      const turn = turnSpeed * Math.min(dt, stampedeTiming.windup - elapsed);
      s.yaw += Math.max(-turn, Math.min(turn, this.bearingError()));
      this.streets.constrain(s);
      s.rageStrideYaw = s.yaw;
    }
    if (end <= start) return;
    if (!s.rageLaunched) {
      s.rageLaunched = 1;
      // The first grounded stance is FootL before the first FootR plant.
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      s.rageFootX = s.x + sin * leftFoot.plant + cos * leftFoot.side;
      s.rageFootZ = s.z + cos * leftFoot.plant - sin * leftFoot.side;
      this.startSwing(rightFoot);
      if (!s.rageCrowdUntil) this.seek();
      this.steer();
    }
    // Check the stance in thirds. An emerging rider can cross a planted foot
    // between footfalls. At most two samples fall in one host slice (dt ≤ .1).
    let cursor = start;
    while (true) {
      const contact = stampedeTiming.windup + (s.rageSample + 1) * stampedeTiming.step / 3;
      if (end < contact - epsilon) break;
      this.move(Math.max(0, contact - cursor));
      cursor = contact;
      s.rageSample++;
      const age = remaining + Math.max(0, end - contact);
      if (s.rageSample % 3) this.stance(s.rageSample % 3, age);
      else this.finishStride(age);
    }
    this.move(Math.max(0, end - cursor));
  }

  private finishStride(age: number) {
    const s = this.state;
    const hits = this.plant(age);
    if (s.rageStep < s.rageCrowdUntil || (s.rageStep % chargeSteps === 0 && this.chargeCrowd())) {
      this.steer();
      return;
    }
    // Carry the body through the first row before picking up a new line. Starting
    // the turn inside the group would leave it at the center of a tight orbit.
    if (s.rageCoast > 0) s.rageCoast--;
    else if (hits) {
      s.rageCoast = 1;
      s.rageGoalX = s.x + 3.6 * Math.sin(s.yaw);
      s.rageGoalZ = s.z + 3.6 * Math.cos(s.yaw);
      s.rageHunt = 0;
    } else if (!this.seek() && (s.rageHunt || s.rageStep - s.rageLegStart >= 9 ||
        Math.hypot(s.rageGoalX - s.x, s.rageGoalZ - s.z) < 1.25)) this.chooseStreet();
    this.steer();
  }

  private sampleCrowd(resting: boolean) {
    // The non-nearest query starts at a random passenger. Multiple draws can
    // resolve to the same eligible rider when a large crew is still emerging.
    let count = 0;
    for (let i = 0; i < this.crowd.length; i++) {
      const p = this.crowd[count];
      if (!this.ctx.gameplay.targetWalker(p, false, resting)) return 0;
      let duplicate = false;
      for (let j = 0; j < count; j++) {
        if (this.crowd[j].x === p.x && this.crowd[j].z === p.z) { duplicate = true; break; }
      }
      if (!duplicate) count++;
    }
    return count;
  }

  private chargeCrowd() {
    if (this.ctx.gameplay.passengers.available < crowdThreshold) return false;
    const unpaid = this.unpaid();
    if (unpaid > 0 && unpaid < crowdThreshold) return false;
    const count = this.sampleCrowd(unpaid === 0);
    const { gate, approachAxis: axis } = this.ctx.scene;
    const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    let best = 0, goal;
    for (let i = 0; i < count; i++) {
      const p = this.crowd[i];
      const dx = p.x - s.x, dz = p.z - s.z, range = Math.hypot(dx, dz);
      if (range < 2.5 || !this.streets.canTurnAt(p.x, p.z)) continue;
      const rx = p.x - gate.offsetX, rz = p.z - gate.offsetZ;
      if (rx * axis.x + rz * axis.z < gate.radius - 2 || Math.hypot(rx, rz) < gate.radius) continue;
      const fx = dx / range, fz = dz / range;
      // Score an occupied strip of pavement. Riders on the next few strides
      // count most, so a distant group cannot pull a charge out of a busy lane.
      let density = 0;
      for (let j = 0; j < count; j++) {
        const x = this.crowd[j].x - s.x, z = this.crowd[j].z - s.z;
        const forward = x * fx + z * fz;
        if (forward > 0 && forward <= range + 1 && Math.abs(x * fz - z * fx) < 1.5)
          density += 1 / (1 + .065 * forward);
      }
      if (density < 1.8) continue;
      const score = density * (1 + .22 * (fx * sin + fz * cos));
      if (score > best) { best = score; goal = p; }
    }
    if (!goal) return false;
    const rx = goal.x - gate.offsetX, rz = goal.z - gate.offsetZ;
    this.setGoal(rx * axis.x + rz * axis.z - gate.radius, rx * axis.z - rz * axis.x);
    s.rageCrowdUntil = s.rageStep + chargeSteps;
    s.rageCoast = 0;
    return true;
  }

  private seek() {
    // The ordinary pavement query excludes every sleeper. The mixed query also
    // contains crews still waiting to be dispatched and can mask a passing rider.
    if (this.target(false)) return true;
    // Between departing batches, keep crossing the active lane. A resting crew
    // remains a target when the open depots have no live dispatch to intercept.
    return !this.ctx.read.stations.some(dispatching) && this.target(true);
  }

  private target(stationCrowds: boolean) {
    const s = this.state;
    const { gate, approachAxis: axis } = this.ctx.scene;
    const foot = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
    const reach = speed * stampedeTiming.step + foot.plant;
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    this.rider.x = s.x + sin * reach + cos * foot.side;
    this.rider.z = s.z + cos * reach - sin * foot.side;
    if (!this.ctx.gameplay.targetWalker(this.rider, true, stationCrowds)) return false;
    if (this.aimAtRider(stationCrowds)) return true;
    // A closer rider on inaccessible ground can mask a real queue at the gate mouth.
    this.rider.x = gate.offsetX + axis.x * (gate.radius + 1.5);
    this.rider.z = gate.offsetZ + axis.z * (gate.radius + 1.5);
    return this.ctx.gameplay.targetWalker(this.rider, true, stationCrowds) && this.aimAtRider(stationCrowds);
  }

  private aimAtRider(stationCrowds: boolean) {
    const { gate, approachAxis: axis } = this.ctx.scene;
    const rx = this.rider.x - gate.offsetX, rz = this.rider.z - gate.offsetZ;
    const depth = rx * axis.x + rz * axis.z - gate.radius, side = rx * axis.z - rz * axis.x;
    const radius = Math.hypot(rx,rz);
    if (radius < gate.radius - .1 || depth < -2) return false;
    // Aim the next sole at the rider instead of passing them between the two feet.
    const s = this.state;
    const dx = this.rider.x - s.x, dz = this.rider.z - s.z;
    const range = Math.max(.01, Math.hypot(dx,dz));
    const fx = dx/range, fz = dz/range;
    const foot = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
    // Departing riders keep walking toward the wheel between this decision and the next footfall.
    const lead = stationCrowds ? 0 : Math.min(stampedeTiming.step * 1.65, Math.max(0, radius - gate.radius));
    const aimX = -fz * foot.side - lead*rx/radius;
    const aimZ = fx * foot.side - lead*rz/radius;
    this.setGoal(depth + aimX*axis.x + aimZ*axis.z, side + aimX*axis.z - aimZ*axis.x);
    s.rageHunt = 1;
    return true;
  }

  private chooseStreet() {
    const s = this.state;
    const { gate, approachAxis: axis } = this.ctx.scene;
    const stations = this.ctx.read.stations;
    const departures = stations.some(dispatching);
    // When the pavement empties, cross the open depots' egress and approach lanes
    // while the next load is arriving. Avoid running to stations still locked.
    for (let n = 0; n < stations.length; n++) {
      const station = stations[(s.rageLeg + n) % stations.length];
      if (station.level <= 0 || (departures && !dispatching(station)) ||
          !this.ctx.scene.stationCenter(station.slot, this.depot)) continue;
      const dx = this.depot.x - gate.offsetX, dz = this.depot.z - gate.offsetZ;
      const depth = dx * axis.x + dz * axis.z - gate.radius, side = dx * axis.z - dz * axis.x;
      const outward = (s.rageLeg + n) % (2 * stations.length) < stations.length;
      const reach = outward ? 1 : .28;
      this.setGoal(depth * reach + (outward ? 1.4 : .25), side * reach);
      if (Math.hypot(s.rageGoalX - s.x, s.rageGoalZ - s.z) < 1.8) {
        const otherEnd = outward ? .28 : 1;
        this.setGoal(depth * otherEnd, side * otherEnd);
      }
      s.rageLeg += n + 1;
      return;
    }
    const stop = crossings[s.rageLeg++ % crossings.length];
    this.setGoal(stop[0], stop[1]);
    if (Math.hypot(s.rageGoalX - s.x, s.rageGoalZ - s.z) < 2) {
      const next = crossings[s.rageLeg++ % crossings.length];
      this.setGoal(next[0], next[1]);
    }
  }

  private setGoal(depth: number, side: number) {
    const s = this.state;
    const { gate, approachAxis: axis } = this.ctx.scene;
    // Authored station positions and real riders can sit outside the old four-stop patrol area.
    const along = gate.radius + Math.max(-2, depth);
    const across = side;
    const clear = Math.max(1, (gate.radius + .65) / Math.max(.001, Math.hypot(along, across)));
    s.rageGoalX = gate.offsetX + (axis.x * along + axis.z * across) * clear;
    s.rageGoalZ = gate.offsetZ + (axis.z * along - axis.x * across) * clear;
    s.rageLegStart = s.rageStep;
    s.rageHunt = 0;
  }

  private bearingError() {
    const s = this.state;
    const target = this.streets.route(s.x, s.z, s.rageGoalX, s.rageGoalZ);
    const desired = Math.atan2(target.x - s.x, target.z - s.z);
    return Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
  }

  private steer() {
    const s = this.state;
    const delta = this.bearingError();
    s.rageSpeed = speed * (1 - .4 * Math.min(1, Math.abs(delta)));
    s.rageTurn = Math.max(-turnSpeed, Math.min(turnSpeed, delta / stampedeTiming.step));
  }

  private move(dt: number) {
    if (dt <= 0) return;
    const s = this.state;
    const { gate } = this.ctx.scene;
    // Integrate a constant-curvature stride, including partial frames and mid-turn saves.
    const halfTurn = s.rageTurn * dt * .5;
    const distance = s.rageSpeed * dt * (Math.abs(halfTurn) > 1e-8 ? Math.sin(halfTurn) / halfTurn : 1);
    const dx = Math.sin(s.yaw + halfTurn) * distance, dz = Math.cos(s.yaw + halfTurn) * distance;
    const rx = s.x - gate.offsetX, rz = s.z - gate.offsetZ;
    // Follow the curved wheel rim. Its shoulders can hold real pavement riders
    // closer than the front lip's tangent plane while still outside the gate.
    const rim = Math.min(gate.radius + .65, Math.hypot(rx, rz));
    const clear = Math.max(1, rim / Math.max(.001, Math.hypot(rx + dx, rz + dz)));
    s.x = gate.offsetX + (rx + dx) * clear;
    s.z = gate.offsetZ + (rz + dz) * clear;
    s.yaw += 2 * halfTurn;
    this.streets.constrain(s);
  }

  private startSwing(foot: typeof leftFoot) {
    const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    s.rageSwingHits = 0;
    s.rageSwingX = s.x + sin * foot.lift + cos * foot.side;
    s.rageSwingZ = s.z + cos * foot.lift - sin * foot.side;
  }

  private plant(age: number) {
    const s = this.state;
    // Right and left sole centers at their actual authored plant frames.
    const { side, plant: fore } = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
    const prevSin = Math.sin(s.rageStrideYaw), prevCos = Math.cos(s.rageStrideYaw);
    // A mid-rage save from an older skin only has the last stride origin.
    const startX = s.rageSwingX ?? s.rageStrideX + prevSin * fore + prevCos * side;
    const startZ = s.rageSwingZ ?? s.rageStrideZ + prevCos * fore - prevSin * side;
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    const x = s.x + sin * fore + cos * side, z = s.z + cos * fore - sin * side;
    s.rageStrideX = s.x;
    s.rageStrideZ = s.z;
    s.rageStrideYaw = s.yaw;
    const swingHits = s.rageSwingHits ?? 0;
    this.startSwing(s.rageStep % 2 === 0 ? leftFoot : rightFoot);
    s.rageStep++;
    s.rageFootX = x;
    s.rageFootZ = z;
    const landed = this.hits(startX, startZ, x, z, s.yaw, 5 - swingHits, age, true);
    s.rageSoleHits = swingHits + landed;
    // Only a group still underfoot at touchdown should extend a straight charge.
    return landed;
  }

  private stance(third: number, age: number) {
    const s = this.state;
    const foot = s.rageStep % 2 === 1 ? rightFoot : leftFoot;
    const { side } = foot, fore = third === 1 ? foot.firstThird : foot.secondThird;
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    const x = s.x + sin * fore + cos * side, z = s.z + cos * fore - sin * side;
    const fromX = s.rageFootX, fromZ = s.rageFootZ;
    s.rageFootX = x;
    s.rageFootZ = z;
    s.rageSoleHits += this.hits(fromX, fromZ, x, z, s.yaw, 5 - s.rageSoleHits, age, false);
    if (third === 2) {
      // The opposite foot swings at shin height. Sweep its actual path from
      // behind the hips before touchdown, so riders in its way get kicked.
      const swing = s.rageStep % 2 === 0 ? rightFoot : leftFoot;
      const kickX = s.x + sin * swing.swing + cos * swing.side;
      const kickZ = s.z + cos * swing.swing - sin * swing.side;
      if (s.rageSwingX !== undefined)
        s.rageSwingHits = this.hits(s.rageSwingX, s.rageSwingZ, kickX, kickZ, s.yaw, 3, age, false, Math.sign(swing.side));
      s.rageSwingX = kickX;
      s.rageSwingZ = kickZ;
    }
  }

  private hits(ax: number, az: number, x: number, z: number, yaw: number, limit: number, age: number, plant: boolean, kickSide = 0) {
    let hits = 0, pending = 0;
    if (limit > 0 && this.ctx.gameplay.passengers.available) {
      const unpaid = this.unpaid();
      // Give a walking commuter beneath this sole its place in the impact budget
      // before later-created sleepers or riders still emerging from the station.
      if (unpaid) hits = this.ctx.gameplay.hitWalkers(ax, az, x, z, .46, limit, false);
      if (hits < limit) hits += this.ctx.gameplay.hitWalkers(ax, az, x, z, .46, limit - hits, true);
      if (hits) pending = Math.max(0, Math.min(hits, hits - (unpaid - this.unpaid())));
    }
    if (hits && kickSide) this.onStep((ax + x)/2, (az + z)/2, yaw, hits, age, pending, kickSide);
    else if (hits || plant) this.onStep(x, z, yaw, hits, age, pending);
    return hits;
  }

  private unpaid() {
    let count = 0;
    for (const station of this.ctx.read.stations) count += station.unpaidWalkers;
    return count;
  }
}
