import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import { Group } from 'three/webgpu';
import type { RescueCrowdActor } from './RescueCrowd';
import type { RescueDemoStage } from './RescueDemoScene';
import { RescueEnergy } from './RescueEnergy';
import { RescueFinishArt } from './RescueFinishArt';
import { RescueGateArt } from './RescueGateArt';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Two quarter turns, in seconds. The first moves both groups; the second only has to finish the job. */
export const energyBeats = { turns: [1.3, 3.5], turnTime: .9, walkTime: .85, end: 6.4 } as const;
const { turns, turnTime, walkTime, end } = energyBeats;
const stills = [0, 2.3, 4.5, end];
const gate = { x: 0, z: -.9, radius: 2.5 };
const lobby = { z: 4.15, radius: 1.45 };
/** The charge the lesson starts with: enough for its two turns and one to spare. */
export const energyDemoCharge = 3;

/** Presentation only: one door carries two groups to the exit while the battery pays for each quarter turn. */
export class RescueEnergyDemo {
  /** The first pair waits one pocket before the exit, the second pair two pockets before it. */
  readonly actors: RescueCrowdActor[] = Array.from({ length: 4 }, (_, i) => ({
    x: 0, z: 0, yaw: Math.PI, zombie: false, phase: i * .23, gaitSpeed: 0,
    state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
  }));
  readonly finger = { shown: 0, pressed: false };
  time = 0;
  /** The story moment on screen; reduced motion holds a few still ones. */
  moment = 0;
  angle = 0;
  glow = 0;
  get complete() { return this.time >= end; }
  /** Charge left after the turning shown so far. */
  get remaining() {
    const energy = new RescueEnergy(energyDemoCharge);
    energy.spend(this.angle);
    return energy.remaining;
  }

  constructor() { this.pose(); }
  reset() { this.time = 0; this.pose(); }
  update(dt: number, reduced = false) {
    this.time = Math.min(end, this.time + Math.max(0, Math.min(.08, dt))); this.pose(reduced);
  }

  /** When this person reaches the exit. */
  safeAt(person: number) { return turns[person < 2 ? 0 : 1] + turnTime + walkTime + person % 2 * .1; }

  /** Where a finger holds the door while it swings. */
  fingerPoint(out: { x: number; z: number }) {
    // The finger goes back to the same side for the second turn.
    const held = this.moment < turns[1] - .3 ? this.angle : this.angle - Math.PI / 2;
    const angle = -Math.PI / 4 + held;
    out.x = gate.x + Math.sin(angle) * gate.radius * .8; out.z = gate.z - Math.cos(angle) * gate.radius * .8;
  }

  private pose(reduced = false) {
    const t = this.moment = !reduced ? this.time : this.time < turns[0] ? stills[0] : this.time < turns[1] ? stills[1]
      : this.time < 5.4 ? stills[2] : stills[3];
    this.angle = turns.reduce((sum, at) => sum + Math.PI / 2 * ease(fraction(t, at, turnTime)), 0);
    this.finger.shown = 0; this.finger.pressed = false; this.glow = 0;
    for (const at of turns) {
      this.finger.shown = Math.max(this.finger.shown, ease(fraction(t, at - .6, .25)) * (1 - ease(fraction(t, at + turnTime + .05, .2))));
      this.finger.pressed ||= t >= at - .12 && t < at + turnTime + .04;
      this.glow = Math.max(this.glow, Math.sin(Math.PI * fraction(t, at + turnTime + walkTime - .1, 1)));
    }
    this.actors.forEach((actor, i) => this.posePerson(actor, i, t));
  }

  private posePerson(actor: RescueCrowdActor, index: number, t: number) {
    const second = index >= 2, lane = index % 2 ? .42 : -.42, out = turns[second ? 1 : 0] + turnTime;
    // Seats turn with the door. The first pair starts a quarter turn ahead of the second.
    const angle = this.angle + (second ? 0 : Math.PI / 2), seat = Math.min(angle, Math.PI);
    const x = gate.x + lane * Math.cos(seat) + 1.55 * Math.sin(seat), z = gate.z + lane * Math.sin(seat) - 1.55 * Math.cos(seat);
    const arrive = this.safeAt(index), walk = fraction(t, out, arrive - out);
    const spotX = -Math.sign(lane) * (second ? .4 : .95), spotZ = lobby.z + (second ? -.35 : .4);
    actor.x = mix(x, spotX, ease(fraction(walk, .55, .45))); actor.z = mix(z, spotZ, walk);
    actor.yaw = Math.PI;
    const riding = turns.some(at => t > at && t < at + turnTime) && !walk;
    actor.gaitSpeed = walk > 0 && walk < 1 ? 1.7 : riding ? .7 : 0;
    actor.phase = (t * 1.9 + index * .23) % (Math.PI * 2);
    const hop = (at: number) => t >= at && t < at + .4 ? (t - at) / .4 : 0;
    actor.celebration = hop(arrive) || hop(5.45 + index * .06);
  }
}

/** One revolving door and the exit, from the game's own art. */
export function energyDemoStage(art: SceneArt, settings: SceneSettings, demo: RescueEnergyDemo): RescueDemoStage {
  const root = new Group();
  const wheel = new RescueGateArt(art, settings, { center: [gate.x, gate.z], radius: gate.radius, ports: [2], nextRoom: -1 });
  const exit = new RescueFinishArt(art, settings, { safeRadius: lobby.radius, exit: [gate.x, lobby.z] });
  root.add(wheel.root, exit.root);
  return {
    root, lookAt: [0, .1],
    pose() { wheel.pose(demo.angle); wheel.press(demo.finger.pressed); exit.glow(demo.glow); },
    frame(camera) { camera.zoom = .88; },
    destroy() { wheel.destroy(); exit.destroy(); },
  };
}
