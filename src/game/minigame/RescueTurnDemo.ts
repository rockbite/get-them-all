import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import { Group } from 'three/webgpu';
import type { RescueCrowdActor } from './RescueCrowd';
import type { RescueDemoStage } from './RescueDemoScene';
import { RescueFinishArt } from './RescueFinishArt';
import { RescueGateArt } from './RescueGateArt';

export const demoFraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
export const demoEase = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const quarter = Math.PI / 2;
export const demoGate = { x: 0, z: -.9, radius: 2.5 };
const lobby = { z: 4.15, radius: 1.45 };

export interface TurnBeats {
  /** When each quarter turn starts, in seconds. */
  readonly turns: readonly number[];
  readonly turnTime: number;
  readonly walkTime: number;
  /** When everyone hops for joy. */
  readonly cheer: number;
  readonly end: number;
  /** The still moments reduced motion holds, each shown from its own time on. */
  readonly stills: readonly { readonly from: number; readonly show: number }[];
}

/** Presentation only: one door carries a pair of people to the exit with every quarter turn. */
export class RescueTurnDemo {
  /** The first pair waits one pocket before the exit, the next pair two, and so on. */
  readonly actors: RescueCrowdActor[];
  readonly finger = { shown: 0, pressed: false };
  time = 0;
  /** The story moment on screen; reduced motion holds a few still ones. */
  moment = 0;
  angle = 0;
  glow = 0;
  get complete() { return this.time >= this.beats.end; }

  constructor(readonly beats: TurnBeats) {
    this.actors = Array.from({ length: beats.turns.length * 2 }, (_, i) => ({
      x: 0, z: 0, yaw: Math.PI, zombie: false, phase: i * .23, gaitSpeed: 0,
      state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
    }));
    this.pose();
  }
  reset() { this.time = 0; this.pose(); }
  update(dt: number, reduced = false) {
    this.time = Math.min(this.beats.end, this.time + Math.max(0, Math.min(.08, dt))); this.pose(reduced);
  }

  /** When this person reaches the exit. */
  safeAt(person: number) {
    const { turns, turnTime, walkTime } = this.beats;
    return turns[Math.floor(person / 2)] + turnTime + walkTime + person % 2 * .1;
  }

  /** Where a finger holds the door while it swings. */
  fingerPoint(out: { x: number; z: number }) {
    // The finger goes back to the same side for every turn.
    const begun = this.beats.turns.filter(at => this.moment >= at - .3).length;
    const angle = -Math.PI / 4 + this.angle - Math.max(0, begun - 1) * quarter;
    out.x = demoGate.x + Math.sin(angle) * demoGate.radius * .8; out.z = demoGate.z - Math.cos(angle) * demoGate.radius * .8;
  }

  protected pose(reduced = false) {
    const { turns, turnTime, walkTime, stills } = this.beats;
    const t = this.moment = reduced ? stills.reduce((shown, still) => this.time >= still.from ? still.show : shown, 0) : this.time;
    this.angle = turns.reduce((sum, at) => sum + quarter * demoEase(demoFraction(t, at, turnTime)), 0);
    this.finger.shown = 0; this.finger.pressed = false; this.glow = 0;
    for (const at of turns) {
      this.press(at, turnTime);
      this.glow = Math.max(this.glow, Math.sin(Math.PI * demoFraction(t, at + turnTime + walkTime - .1, 1)));
    }
    this.actors.forEach((actor, i) => this.posePerson(actor, i, t));
  }

  /** The finger comes in, holds the door from `at` for `duration` and leaves. */
  protected press(at: number, duration: number) {
    const t = this.moment;
    this.finger.shown = Math.max(this.finger.shown, demoEase(demoFraction(t, at - .6, .25)) * (1 - demoEase(demoFraction(t, at + duration + .05, .2))));
    this.finger.pressed ||= t >= at - .12 && t < at + duration + .04;
  }

  private posePerson(actor: RescueCrowdActor, index: number, t: number) {
    const { turns, turnTime, cheer } = this.beats;
    const pair = Math.floor(index / 2), pairs = turns.length, lane = index % 2 ? .42 : -.42, out = turns[pair] + turnTime;
    // Seats turn with the door, each pair a quarter turn behind the one before.
    const seat = Math.min(this.angle + (1 - pair) * quarter, Math.PI);
    const x = demoGate.x + lane * Math.cos(seat) + 1.55 * Math.sin(seat), z = demoGate.z + lane * Math.sin(seat) - 1.55 * Math.cos(seat);
    const arrive = this.safeAt(index), walk = demoFraction(t, out, arrive - out);
    // Later pairs stand nearer the door and closer together, so everyone stays visible.
    const row = pairs > 1 ? pair / (pairs - 1) : 0;
    const spotX = -Math.sign(lane) * mix(.95, .4, row), spotZ = lobby.z + mix(.4, pairs > 2 ? -.65 : -.35, row);
    actor.x = mix(x, spotX, demoEase(demoFraction(walk, .55, .45))); actor.z = mix(z, spotZ, walk);
    actor.yaw = Math.PI;
    const riding = turns.some(at => t > at && t < at + turnTime) && !walk;
    actor.gaitSpeed = walk > 0 && walk < 1 ? 1.7 : riding ? .7 : 0;
    actor.phase = (t * 1.9 + index * .23) % (Math.PI * 2);
    const hop = (at: number) => t >= at && t < at + .4 ? (t - at) / .4 : 0;
    actor.celebration = hop(arrive) || hop(cheer + index * .06);
  }
}

/** One revolving door and the exit, from the game's own art. */
export function turnDemoStage<Demo extends RescueTurnDemo>(art: SceneArt, settings: SceneSettings, demo: Demo,
  rust?: { readonly turns: number; pose(wheel: RescueGateArt, demo: Demo): void }): RescueDemoStage {
  const root = new Group();
  const wheel = new RescueGateArt(art, settings,
    { center: [demoGate.x, demoGate.z], radius: demoGate.radius, ports: [2], nextRoom: -1, rust: rust?.turns });
  const exit = new RescueFinishArt(art, settings, { safeRadius: lobby.radius, exit: [demoGate.x, lobby.z] });
  root.add(wheel.root, exit.root);
  return {
    root, lookAt: [0, .1],
    pose() { wheel.pose(demo.angle); wheel.press(demo.finger.pressed); exit.glow(demo.glow); rust?.pose(wheel, demo); },
    frame(camera) { camera.zoom = .88; },
    destroy() { wheel.destroy(); exit.destroy(); },
  };
}
