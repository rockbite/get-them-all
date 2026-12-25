import { Vector3, type OrthographicCamera } from 'three/webgpu';
import type { EventClassContext } from '../EventClass';
import { beamFadeEnd, breathDamageRadius, damageSeconds, ease, impactTime } from './BreathEffects';
import { EncounterArt } from './EncounterArt';
import type { MonsterPerformance } from './MonsterPerformance';
import type { PackageAction } from '../EventGameplay';
import { strikeOffer } from './StrikeOffer';
import { MonsterAudio } from './MonsterAudio';

const approach = 0,
  patrol = 1,
  strike = 2;
const travelSeconds = 210,
  windup = 1.65,
  retreatStart = 2.02,
  retreatEnd = 5.5;
// Keep the lip-ring hold in the clip as the opening runs at double speed.
const chargeStart = 1.82, chargeEnd = 2.6, extraCharge = .9;
function openingBreath(seconds: number) {
  const t = seconds - windup;
  if (t < 0) return -1;
  const stretch = Math.max(0, Math.min(1, (t - chargeStart) / (chargeEnd - chargeStart + extraCharge)));
  return t - stretch * extraCharge;
}
const openingSpeed = 2;
const hitTime = (windup + impactTime + extraCharge) / openingSpeed;
// Give the spent beam and landed roof a beat on screen before following the runners.
const cameraReturnStart = hitTime + (beamFadeEnd - impactTime) + .18;
const cameraReturnSeconds = 1.2;
export class Encounter {
  private readonly art: EncounterArt;
  private readonly state;
  private readonly origin = new Vector3();
  private readonly corner = new Vector3();
  private readonly middle = new Vector3();
  private readonly house = new Vector3();
  private readonly point = new Vector3();
  private readonly target = new Vector3();
  private readonly impactStart = new Vector3();
  private readonly last = new Vector3();
  private readonly focus = new Vector3();
  private readonly bendIn = new Vector3();
  private readonly bendOut = new Vector3();
  private readonly tangent = new Vector3();
  private shotSpan = 0;
  private radius = -1;
  private shot = false;
  private readonly audio: MonsterAudio;

  private readonly reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly offer: PackageAction;
  constructor(private ctx: EventClassContext, hitTest: PackageAction['hitTest']) {
    this.offer = { ...strikeOffer, hitTest };
    this.audio = new MonsterAudio(ctx);
    this.art = ctx.scene.buildParts(() => new EncounterArt(ctx.scene));
    this.state = ctx.gameplay.state;
    this.layout();
  }
  private layout() {
    const { gate } = this.ctx.scene,
      axis = this.ctx.scene.approachAxis;
    if (this.radius === gate.radius) return;
    this.radius = gate.radius;
    const place = (out: Vector3, depth: number, side: number) =>
      out.set(
        gate.offsetX + axis.x * (depth + gate.radius) + axis.z * side,
        0,
        gate.offsetZ + axis.z * (depth + gate.radius) - axis.x * side,
      );
    // The street outside the left-hand stops leads into the cross street between the first two rows.
    place(this.origin, 29, -13);
    place(this.corner, 7.8, -13);
    place(this.middle, 7.8, 0);
    this.bendIn.copy(this.corner).addScaledVector(this.tangent.subVectors(this.origin, this.corner).normalize(), 3);
    this.bendOut.copy(this.corner).addScaledVector(this.tangent.subVectors(this.middle, this.corner).normalize(), 3);
    this.house.copy(this.origin);
    this.house.x += 4.1;
    this.house.z += 1.3;
  }
  start() {
    Object.assign(this.state, { phase: approach, time: 0, intro: 1, released: 0 });
    this.restore();
  }
  restore() {
    this.layout();
    if (this.state.phase === patrol) {
      this.ctx.gameplay.offer(this.offer);
    }
    if (this.state.phase === approach && this.state.intro && this.state.time < cameraReturnStart + cameraReturnSeconds)
      this.openingShot(this.state.time);
    this.art.house(this.house, this.state.phase === approach && this.state.intro ? this.state.time - hitTime : 2);
  }
  private frame(p: Vector3, mix: number) {
    if (!mix && !this.shot) return;
    if (!this.shot) {
      const camera = this.ctx.scene.camera as OrthographicCamera;
      const height = camera.top - camera.bottom, width = camera.right - camera.left;
      // Fit the formation across a portrait screen and respect a player already zoomed further out.
      this.shotSpan = Math.max(height / camera.zoom, 17, 16 * height / width);
    }
    this.ctx.scene.frame(p.x, p.z, mix, this.shotSpan);
    this.shot = mix > 0;
  }
  private openingShot(seconds: number) {
    const blend = this.reducedMotion ? Number(seconds < cameraReturnStart) :
      1 - ease(cameraReturnStart, cameraReturnStart + cameraReturnSeconds, seconds);
    this.focus.copy(this.house).lerp(this.origin, .5);
    this.frame(this.focus, blend);
  }
  private route(u: number, out: Vector3) {
    const first = this.origin.distanceTo(this.bendIn), last = this.bendOut.distanceTo(this.middle);
    // Six units of road are replaced by a tangent-continuous quadratic around the street corner.
    const d = Math.max(0, Math.min(1, u)) * (first + 6 + last);
    if (d <= first) return out.lerpVectors(this.origin, this.bendIn, d / first);
    if (d >= first + 6) return out.lerpVectors(this.bendOut, this.middle, (d - first - 6) / last);
    const t = (d - first) / 6;
    return out.copy(this.bendIn).multiplyScalar((1-t)**2)
      .addScaledVector(this.corner, 2*t*(1-t)).addScaledVector(this.bendOut, t*t);
  }
  private retreat(u: number, out: Vector3) {
    // Carry the patrol offset into the first leg so the monster leaves from its actual feet.
    return this.route(1-u, out).addScaledVector(this.tangent.subVectors(this.last, this.middle), 1-ease(0,.28,u));
  }
  private enterPatrol() {
    Object.assign(this.state, { phase: patrol, time: 0, sinceHit: 0, serious: 0, next: 4, breath: -1 });
    this.ctx.gameplay.offer(this.offer);
  }
  private roam(t: number, out: Vector3) {
    const axis = this.ctx.scene.approachAxis;
    const side = Math.sin(t * 0.15) * 0.95,
      depth = Math.sin(t * 0.21) * 0.65 * ease(0, 2, t);
    return out.set(
      this.middle.x + axis.z * side + axis.x * depth,
      0,
      this.middle.z - axis.x * side + axis.z * depth,
    );
  }
  private aim(at: Vector3, actor: MonsterPerformance, dt: number) {
    const from = actor.root.position;
    if (Math.hypot(at.x - from.x, at.z - from.z) < .001) return;
    const yaw = Math.atan2(at.x - from.x, at.z - from.z) - Math.atan2(actor.groundHit.x, actor.groundHit.z);
    const previous = this.state.yaw ?? yaw;
    const difference = yaw - previous;
    const delta = Math.atan2(Math.sin(difference), Math.cos(difference));
    const step = delta * -Math.expm1(-dt * 4);
    this.state.yaw = actor.root.rotation.y = previous + Math.max(-1.85*dt, Math.min(1.85*dt, step));
  }
  private attack(dt: number, actor: MonsterPerformance) {
    const s = this.state;
    s.sinceHit += dt;
    if (!s.serious && s.sinceHit >= 30) {
      s.serious = 1;
      // A charge already in progress becomes the first deliberate hit.
      s.next = s.breath >= 0 && !s.impacted ? s.time - s.breath + 10 : s.time;
    }
    if (s.breath < 0 && s.time >= s.next) {
      if (!this.ctx.gameplay.targetWalker(this.target, false, true)) {
        s.next = s.time + .5;
        return -1;
      }
      s.tx = this.target.x;
      s.tz = this.target.z;
      s.breath = s.impacted = 0;
      s.next = s.time + (s.serious ? 10 : 8 + Math.random() * 8);
    }
    if (s.breath < 0) return -1;
    this.target.set(s.tx, 0.025, s.tz);
    const previous = s.breath;
    s.breath += dt;
    const impact = !s.impacted && s.breath >= impactTime;
    if (!s.impacted && (impact || Math.floor(previous * 5) !== Math.floor(s.breath * 5))) {
      if (!this.ctx.gameplay.targetWalker(this.target, true, true)) {
        s.breath = -1;
        s.next = s.time + .5;
        return -1;
      }
      s.tx = this.target.x;
      s.tz = this.target.z;
    }
    if (impact) {
      // Only the final, low stretch of the ray crosses the pavement.
      this.impactStart.copy(this.point).lerp(this.target, 0.55);
      s.impactX = this.impactStart.x;
      s.impactZ = this.impactStart.z;
      s.impacted = 1;
      s.victims = 0;
    }
    const age = s.breath - impactTime;
    if (s.impacted && s.victims < 100 && (impact || (age < damageSeconds &&
        Math.floor(age * 10) !== Math.floor((previous - impactTime) * 10)))) {
      const hits = this.ctx.gameplay.hitWalkers(s.impactX, s.impactZ, s.tx, s.tz, breathDamageRadius, 100 - s.victims, true);
      s.victims += hits;
      if (hits) s.sinceHit = 0;
    }
    this.aim(this.target, actor, dt);
    const breath = s.breath;
    if (breath >= actor.breathLength) s.breath = -1;
    return breath;
  }
  update(dt: number, actor: MonsterPerformance) {
    const s = this.state;
    this.layout();
    if (s.yaw !== undefined) actor.root.rotation.y = s.yaw;
    if (s.phase === patrol && this.ctx.gameplay.takeAction()) {
      this.roam(s.time, this.point);
      Object.assign(s, { phase: strike, time: 0, fromX: this.point.x, fromZ: this.point.z, breath: -1, intro: 0 });
      this.ctx.gameplay.offer();
    }
    s.time += dt;
    let breath = -1, snoutLift = 0;
    const beforeImpact = s.phase === approach && s.intro ? Math.max(0, Math.min(dt, hitTime - (s.time - dt))) : 0;
    const run = s.phase === strike
      ? ease(retreatStart, retreatStart + .6, s.time) * (1 - ease(retreatEnd - .6, retreatEnd, s.time))
      : 0;
    s.walk = ((s.walk ?? 0) + dt * (1 + 3 * run) + beforeImpact * (openingSpeed - 1)) % actor.walkLength;
    if (s.phase === approach) {
      this.route(s.time / travelSeconds, this.point);
      const clipTime = s.time + Math.min(s.time, hitTime) * (openingSpeed - 1);
      if (s.intro) {
        const age = s.time - hitTime;
        const stride = 2.1 * (1 - ease(-.5, windup + .15, clipTime));
        const brace = .15 * ease(-.8, -.22, age) * (1 - ease(-.22, 0, age));
        const recoil = .32 * ease(-.02, .15, age) * (1 - ease(.15, .68, age));
        this.point.addScaledVector(this.last.subVectors(this.origin, this.house).normalize(), stride + brace + recoil);
        this.point.y -= .52 * (brace + recoil);
      }
      actor.root.position.copy(this.point);
      if (s.intro && clipTime < windup + extraCharge + actor.breathLength) {
        this.target.copy(this.house);
        this.aim(this.target, actor, dt);
        breath = openingBreath(clipTime);
        snoutLift = 1.15 * ease(.5, 1.86, breath) * (1 - ease(2.22, impactTime, breath));
      } else {
        this.aim(this.route((s.time + 0.2) / travelSeconds, this.target), actor, dt);
      }
      if (s.intro && s.released < 7) {
        // The first pair clear the doorway, followed by the rest as the roof gives way.
        const age = s.time - hitTime;
        const due = age < .18 ? 0 : age < .39 ? 2 : age < .68 ? 4 : 7;
        if (due > s.released) {
          const axis = this.ctx.scene.approachAxis;
          const released = this.ctx.gameplay.spawnWalkers(0, due - s.released, '1',
            this.house.x - .88 * axis.x, this.house.z - .88 * axis.z);
          s.released += released;
          if (dt > 0 && dt <= .25) this.audio.flee(released, this.house);
        }
      }
      if (s.intro) {
        this.art.house(this.house, s.time - hitTime);
        this.openingShot(s.time);
      }
      if (s.time >= travelSeconds) this.enterPatrol();
    } else if (s.phase === patrol) {
      this.roam(s.time, this.point);
      actor.root.position.copy(this.point);

      breath = this.attack(dt, actor);
      if (breath < 0) this.aim(this.roam(s.time + 0.15, this.target), actor, dt);
    } else {
      this.last.set(s.fromX, 0, s.fromZ);
      const progress = ease(retreatStart, retreatEnd, s.time);
      this.retreat(progress, this.point);
      actor.root.position.copy(this.point);
      this.aim(this.retreat(Math.min(1, progress + .012), this.target), actor, dt);
      this.art.strike.fly(s.time, this.last);
      this.frame(
        this.focus.copy(this.last).lerp(this.point, 0.66),
        ease(0, 0.48, s.time) * (1 - ease(3.6, retreatEnd, s.time)),
      );
      if (s.time >= retreatEnd) {
        this.ctx.gameplay.finishAction(this.point.x, this.point.z);
        Object.assign(s, { phase: approach, time: 0, intro: 0 });
      }
    }
    const footprint = s.phase === patrol && breath >= impactTime && s.impacted && s.impactX !== undefined
      ? this.impactStart.set(s.impactX, this.target.y, s.impactZ) : undefined;
    actor.sample(this.ctx.scene.camera, s.walk, breath, 1, 0, breath >= 0 ? this.target : undefined, snoutLift, footprint);
    this.audio.update(dt, breath, s.phase, s.time, s.walk, actor.walkLength, actor.root.position, this.target);
  }
}
