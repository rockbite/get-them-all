import type { EventClassContext } from '../EventClass';
import type { PackageAction } from '../PackageGameplay';
import type { Impact } from './DinosaurImpact';
import { DinosaurStampede, stampedeTiming } from './DinosaurStampede';
import { holdingBay, recovery } from './DinosaurRecovery';
import { DinosaurStreets } from './DinosaurStreets';

// Phase 4 was the kick. The dinosaur only bites now; a save taken mid-kick resumes walking.
const walking = 0, biting = 1, caged = 2, escaping = 3, retiredKick = 4, raging = 5;
const escapeSeconds = 1.2;
const ragePeriod = 30;
// The closing jaws pass through rider head height at .64 s in the authored bite.
const bite = { contact: .64, length: 1.55, forward: 1.95, side: 0, radius: .40 } as const;
// Each 34-frame stance carries the planted foot back 1.07 model units.
const stepInterval = 34 / 24, walkSpeed = 1.07 / stepInterval;
const lossCooldown = 3;
// Follow the streets between the four commuter-hub stops, measured from the gate rim.
const patrol = [[3.8, 1.4], [1.7, 3.7], [3.8, 0.5], [1.5, -3.6], [5.4, -1.9]] as const;

const cageIcon: PackageAction['icon'] = [
  // Raised lifting handle, pallet feet and the cut corners read in silhouette at HUD size.
  { color: 0x203236, points: [18, 8, 18, 4, 21, 1, 30, 1, 33, 4, 33, 8, 29, 8, 29, 5, 22, 5, 22, 8] },
  { color: 0x1a2c30, points: [2, 12, 12, 6, 43, 6, 46, 9, 46, 35, 36, 42, 35, 42, 35, 45, 29, 45, 29, 42, 11, 42, 11, 45, 5, 45, 5, 41, 2, 38] },
  { color: 0x678589, points: [5, 12, 13, 8, 42, 8, 34, 12] },
  { color: 0x34545b, points: [36, 15, 44, 10, 44, 34, 36, 39] },
  { color: 0x93acac, points: [38, 16, 41, 14, 41, 31, 38, 33] },
  { color: 0x385a5f, points: [4, 14, 34, 14, 34, 39, 4, 39] },
  { color: 0x12272b, points: [7, 17, 31, 17, 31, 34, 7, 34] },
  { color: 0xb9d0cd, points: [10, 16, 13, 16, 13, 35, 10, 35] },
  { color: 0xb9d0cd, points: [17, 16, 20, 16, 20, 35, 17, 35] },
  { color: 0xb9d0cd, points: [24, 16, 27, 16, 27, 35, 24, 35] },
  { color: 0xf1b74b, points: [28, 22, 35, 22, 35, 28, 28, 28] },
  { color: 0x473924, points: [30, 24, 33, 24, 33, 26, 30, 26] },
  { color: 0xd79836, points: [5, 35, 32, 35, 32, 39, 5, 39] },
  { color: 0x293639, points: [11, 35, 15, 35, 12, 39, 8, 39] },
  { color: 0x293639, points: [23, 35, 27, 35, 24, 39, 20, 39] },
];

type Pose = (x: number, z: number, yaw: number, mode: 'walk' | 'bite' | 'caged' | 'escape' | 'rage', seconds: number, transported?: boolean) => void;
export type OnHit = (kind: Impact, x: number, z: number, age: number, yaw: number,
  pending: boolean, towardCamera: boolean, kickCatch: boolean) => void;
interface RageEffects {
  start(x: number, z: number, age: number): void;
  step(x: number, z: number, yaw: number, hits: number, age: number, pendingHits?: number, kickSide?: number): void;
}

export class DinosaurEncounter {
  private readonly state: Record<string, number>;
  private readonly prey = { x: 0, z: 0 };
  private readonly stance = { x: 0, z: 0 };
  private readonly previousRider = { x: Infinity, z: Infinity };
  private holdRider = false;
  private readonly victim = { x: 0, z: 0 };
  private remaining = 0;
  private tracking = false;
  private nextSearch = 0;
  private readonly stampede: DinosaurStampede;
  private readonly bay;

  constructor(private ctx: EventClassContext, private pose: Pose, private cageSeconds: number,
    private impact: OnHit, private rageEffects?: RageEffects, private streets = new DinosaurStreets()) {
    this.bay = holdingBay(ctx.scene);
    this.state = ctx.gameplay.state;
    this.stampede = new DinosaurStampede(ctx, (...args) => this.rageEffects?.step(...args), streets);
  }

  resume(restoreVisual?: OnHit) {
    this.resetPursuit();
    const s = this.state;
    s.rageClock ??= 0;
    if (s.phase === retiredKick) Object.assign(s, { phase: walking, age: 0, biteWait: .85 });
    delete s.nextKick;
    delete s.chainedCatch;
    if (s.round === undefined) {
      const { gate, approachAxis: axis } = this.ctx.scene;
      const [depth, side] = patrol[0];
      Object.assign(s, {
        phase: walking, round: 1, age: 0, walk: 0, waypoint: 1, cooldown: 4, biteWait: 0,
        x: gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side,
        z: gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side,
        yaw: Math.atan2(-axis.x, -axis.z),
      });
    }
    if (s.phase === caged || s.phase === escaping) Object.assign(s, holdingBay(this.ctx.scene, this.bay));
    else this.streets.constrain(s);
    // A receipt can arrive before the package remounts. Consume it before restoring the offer.
    if (!this.capture() && s.phase !== caged && s.phase !== escaping) {
      this.offer();
      if (restoreVisual && s.phase !== raging && s.cooldown > 0 && s.throwX !== undefined)
        this.showLastHit(restoreVisual, lossCooldown - s.cooldown);
    }
    this.draw();
  }

  private offer() {
    this.ctx.gameplay.offer({
      title: 'Cage the dinosaur',
      description: 'Stop stampedes and protect fares for 5 minutes.',
      videoDismissed: 'Finish the video to cage the dinosaur.',
      instance: this.state.round, icon: cageIcon, useActionArt: true,
    });
  }

  private capture() {
    const s = this.state;
    if (s.phase === caged || s.phase === escaping || !this.ctx.gameplay.takeAction()) return false;
    s.pickupX = s.x;
    s.pickupZ = s.z;
    s.pickupYaw = s.yaw;
    Object.assign(s, holdingBay(this.ctx.scene, this.bay));
    s.phase = caged;
    s.rageClock = 0;
    s.age = 0;
    this.tracking = false;
    this.resetPursuit();
    this.ctx.gameplay.offer();
    return true;
  }

  update(seconds: number) {
    const s = this.state;
    if (s.phase === caged || s.phase === escaping) Object.assign(s, holdingBay(this.ctx.scene, this.bay));
    if (this.capture()) {
      // This interval began before the reward arrived. Start protection at the receipt.
      this.draw();
      return;
    }
    while (seconds > 0) {
      if (s.phase === caged || s.phase === escaping) {
        const duration = s.phase === caged ? this.cageSeconds : escapeSeconds;
        const remaining = duration - s.age;
        if (seconds < remaining) { s.age += seconds; break; }
        seconds -= remaining;
        s.age = 0;
        if (s.phase === caged) s.phase = escaping;
        else {
          s.phase = walking;
          s.round++;
          s.cooldown = s.biteWait = this.nextSearch = 0;
          this.offer();
        }
      } else if (s.phase === raging) {
        const dt = Math.min(seconds, .1, stampedeTiming.duration - s.age);
        seconds -= dt;
        this.stampede.update(dt, s.age, seconds);
        s.age += dt;
        s.rageClock = s.age;
        if (s.age >= stampedeTiming.duration - 1e-9) {
          s.phase = walking;
          s.rageClock = stampedeTiming.duration;
          s.age = 0;
          s.biteWait = .85;
          this.tracking = false;
          this.nextSearch = 0;
        }
      } else {
        // Sample contacts along the motion even when the active clock advances by a long frame.
        const attacking = s.phase === biting;
        const dt = Math.min(seconds, .1, ragePeriod - s.rageClock, attacking ? bite.length - s.age : Infinity);
        seconds -= dt;
        this.remaining = seconds;
        s.cooldown = Math.max(0, s.cooldown - dt);
        s.biteWait = Math.max(0, s.biteWait - dt);
        s.rageClock += dt;
        if (attacking) this.attack(dt);
        else this.walk(dt);
        if (s.rageClock >= ragePeriod - 1e-9) {
          s.phase = raging;
          s.age = s.rageClock = s.cooldown = 0;
          this.stampede.begin();
          this.rageEffects?.start(s.x, s.z, seconds);
        }
      }
    }
    this.draw();
  }

  private walk(dt: number) {
    const s = this.state;
    const { gate, approachAxis: axis } = this.ctx.scene;
    const { forward: reach, side: lateral } = bite;
    const hunting = s.cooldown < 1.8 && this.ctx.gameplay.passengers.available >= 2;
    this.nextSearch -= dt;
    if (this.nextSearch <= 0) {
      this.nextSearch = .10;
      this.tracking = hunting && this.walkingTarget(reach, lateral);
      if (!this.tracking) this.resetPursuit();
    }
    const toPreyX = this.prey.x - s.x, toPreyZ = this.prey.z - s.z;
    const preyRange = Math.hypot(toPreyX, toPreyZ);
    const aim = this.holdRider && preyRange < .05 ? s.yaw : Math.atan2(toPreyX, toPreyZ) - Math.atan2(lateral, reach);
    const chasing = hunting && this.tracking && preyRange < 8 && (preyRange > .35 || this.holdRider) && this.biteStance(aim);
    const [depth, side] = patrol[s.waypoint];
    const goalX = chasing ? this.stance.x : gate.offsetX + axis.x * (gate.radius + depth) + axis.z * side;
    const goalZ = chasing ? this.stance.z : gate.offsetZ + axis.z * (gate.radius + depth) - axis.x * side;
    const target = this.streets.route(s.x, s.z, goalX, goalZ);
    const dx = target.x - s.x, dz = target.z - s.z;
    const distance = Math.hypot(dx, dz);
    if (!chasing && this.streets.finalLeg && distance < .45) s.waypoint = (s.waypoint + 1) % patrol.length;
    // A rider under the chest needs a backwards step to get in front of the jaws.
    // Keep facing the rider when the clear route to the bite stance runs directly behind us.
    const alongJaw = dx * Math.sin(aim) + dz * Math.cos(aim);
    const backingUp = this.holdRider && preyRange < reach && alongJaw < -.95 * distance;
    const aimAtRider = chasing && this.streets.finalLeg && (distance < .7 || alongJaw > .95 * distance || backingUp);
    const desired = aimAtRider ? aim : Math.atan2(dx, dz);
    const difference = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
    const turn = Math.max(-2.5 * dt, Math.min(2.5 * dt, difference));
    const startX = s.x, startZ = s.z;
    s.yaw += turn;
    const forwardX = Math.sin(s.yaw), forwardZ = Math.cos(s.yaw);
    // Leave time for the bite to finish before the next stampede.
    if (chasing && !s.cooldown && !s.biteWait && s.rageClock + bite.length < ragePeriod &&
        Math.hypot(toPreyX - reach * forwardX - lateral * forwardZ,
          toPreyZ - reach * forwardZ + lateral * forwardX) < .85) {
      this.streets.constrain(s);
      this.resetPursuit();
      s.phase = biting;
      s.age = 0;
      this.nextSearch = 0;
      return;
    }
    const gaitSeconds = dt * (chasing ? 1.75 : 1);
    const travel = Math.min(distance, walkSpeed * gaitSeconds);
    let stride = 0;
    if (distance > 0.001) {
      // During a turn reduce travel until the animated feet face the direction of motion.
      const alignment = (forwardX * dx + forwardZ * dz) / distance;
      stride = travel * (aimAtRider && preyRange < reach ? Math.abs(alignment) : Math.max(0, alignment));
      s.x += dx / distance * stride;
      s.z += dz / distance * stride;
    }
    this.streets.constrain(s);
    if (stride > 0) {
      // Only the part of the requested step that survived the bumper counts as walking.
      // Turning, waiting for a bite, or being pushed sideways must not cycle the feet.
      const alongRoute = ((s.x - startX) * dx + (s.z - startZ) * dz) / distance;
      s.walk += Math.max(0, Math.min(stride, alongRoute)) / walkSpeed;
    }
  }

  // If the rider is beside a vehicle, look around them for a stance with both feet clear.
  // A rider deep inside a reserved lane should never pin the dinosaur against the bumper.
  private biteStance(aim: number) {
    const { gate, approachAxis: axis } = this.ctx.scene;
    for (let i = 0; i < 12; i++) {
      const turn = Math.ceil(i / 2) * Math.PI / 6 * (i % 2 ? 1 : -1);
      const x = this.prey.x - Math.sin(aim + turn) * bite.forward;
      const z = this.prey.z - Math.cos(aim + turn) * bite.forward;
      if ((x-gate.offsetX)*axis.x + (z-gate.offsetZ)*axis.z < gate.radius + .65 || !this.streets.canTurnAt(x,z))
        continue;
      this.stance.x = x;
      this.stance.z = z;
      return true;
    }
    return false;
  }

  private resetPursuit() {
    this.holdRider = false;
    this.previousRider.x = Infinity;
  }

  private walkingTarget(reach: number, side: number) {
    const { x, z } = this.prey;
    if (this.holdRider && Math.hypot(x - this.state.x, z - this.state.z) < 8 &&
        (this.targetNear(this.prey, x, z, .65, false) || this.targetNear(this.prey, x, z, .65, true))) return true;
    this.holdRider = false;
    if (!this.findRider(reach, side)) return false;
    // Turning the jaws can make two close passengers swap nearest place every search.
    // If the same rider is selected again after a switch, commit to that approach.
    if (this.tracking && Math.hypot(x - this.prey.x, z - this.prey.z) > .35) {
      this.holdRider = Math.hypot(this.prey.x - this.state.x, this.prey.z - this.state.z) < reach &&
        Math.hypot(this.prey.x - this.previousRider.x, this.prey.z - this.previousRider.z) < .3;
      this.previousRider.x = x;
      this.previousRider.z = z;
    }
    return true;
  }

  private findRider(reach: number, side: number) {
    const s = this.state, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    const x = s.x + sin * reach + cos * side, z = s.z + cos * reach - sin * side;
    const radius = s.phase === walking ? 8 : 2.3;
    if (this.targetNear(this.prey, x, z, radius, false) &&
        (s.phase !== walking || Math.hypot(this.prey.x - s.x, this.prey.z - s.z) < 8)) return true;
    return this.targetNear(this.prey, x, z, radius, true);
  }

  private targetNear(out: { x: number; z: number }, x: number, z: number, radius: number, stationCrowds: boolean) {
    out.x = x;
    out.z = z;
    return this.ctx.gameplay.targetWalker(out, true, stationCrowds) && Math.hypot(out.x - x, out.z - z) <= radius;
  }

  private attack(dt: number) {
    const s = this.state, before = s.age;
    const { contact, length, forward, side, radius } = bite;
    s.age += dt;
    if (before < contact) {
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      this.nextSearch -= dt;
      if (this.nextSearch <= 0) {
        this.nextSearch = .045;
        this.tracking = this.findRider(forward, side);
      }
      if (this.tracking) {
        const dx = this.prey.x - s.x, dz = this.prey.z - s.z;
        if (Math.hypot(dx - sin * forward - cos * side, dz - cos * forward + sin * side) < 2.3) {
          const aimTime = Math.min(dt, contact - before);
          const desired = Math.atan2(dx, dz) - Math.atan2(side, forward);
          const delta = Math.atan2(Math.sin(desired - s.yaw), Math.cos(desired - s.yaw));
          s.yaw += Math.max(-2.2 * aimTime, Math.min(2.2 * aimTime, delta));
          const rangeError = Math.hypot(dx, dz) - Math.hypot(forward, side);
          const shift = Math.max(-2.35 * aimTime, Math.min(2.35 * aimTime, rangeError));
          s.x += Math.sin(s.yaw) * shift;
          s.z += Math.cos(s.yaw) * shift;
          this.streets.constrain(s);
        }
      }
      if (s.age >= contact) this.contact(forward, side, radius, this.remaining + s.age - contact);
    }
    if (s.age >= length) {
      s.phase = walking;
      s.age = 0;
      s.biteWait = .85;
      this.nextSearch = 0;
    }
  }

  private contact(forward: number, side: number, radius: number, age: number) {
    const { x: hipX, z: hipZ, yaw } = this.state;
    const { gameplay } = this.ctx;
    // A thin early dispatch still gets a passenger through. Retire at most one fare per contact.
    if (this.state.cooldown || gameplay.passengers.available < 2) return;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const x = hipX + sin * forward + cos * side, z = hipZ + cos * forward - sin * side;
    // A departing rider under the jaws takes priority over a waiting crew.
    const stationCrowds = !this.targetNear(this.victim, x, z, radius, false);
    if (stationCrowds && !this.targetNear(this.victim, x, z, radius, true)) return;
    // The host removes in crowd order. Pin the query to the actual touching rider, so the
    // burst and the lost fare refer to the same rider even when two are inside one footprint.
    const { x: riderX, z: riderZ } = this.victim;
    const unpaid = this.unpaidCount();
    if (!gameplay.hitWalkers(riderX, riderZ, riderX, riderZ, .0001, 1, stationCrowds)) return;
    // A waiting rider is retired from the station's resting load, a walking rider
    // from its in-transit count. Compare across this one synchronous host action.
    const pending = this.unpaidCount() === unpaid;
    const s = this.state;
    s.cooldown = lossCooldown - (s.age - bite.contact);
    s.throwIndex = ((s.throwIndex ?? 0) + 1) % 20;
    s.throwX = riderX;
    s.throwZ = riderZ;
    s.throwYaw = yaw;
    s.throwPending = Number(pending);
    this.showLastHit(this.impact, age);
  }

  private showLastHit(show: OnHit, age: number) {
    const s = this.state;
    show('bite', s.throwX, s.throwZ, age, s.throwYaw, !!s.throwPending, s.throwIndex % 5 === 2, false);
  }

  private unpaidCount() {
    let count = 0;
    for (const station of this.ctx.read.stations) count += station.unpaidWalkers;
    return count;
  }

  private draw() {
    const s = this.state;
    const mode = s.phase === walking ? 'walk' : s.phase === biting ? 'bite' :
      s.phase === raging ? 'rage' : s.phase === caged ? 'caged' : 'escape';
    if (mode === 'caged' && s.pickupX !== undefined) {
      const t = recovery.travel(s.age);
      const turn = Math.atan2(Math.sin(s.yaw-s.pickupYaw), Math.cos(s.yaw-s.pickupYaw));
      this.pose(s.pickupX+(s.x-s.pickupX)*t, s.pickupZ+(s.z-s.pickupZ)*t,
        s.pickupYaw+turn*t, mode, s.age, true);
    } else this.pose(s.x, s.z, s.yaw, mode, s.phase === walking ? s.walk : s.age);
  }

  end() { this.ctx.gameplay.offer(); }
}
