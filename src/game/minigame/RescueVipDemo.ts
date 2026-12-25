import type { OrthographicCamera } from 'three/webgpu';
import { Group } from 'three/webgpu';
import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import type { RescueCrowdActor } from './RescueCrowd';
import type { RescueDemoStage } from './RescueDemoScene';
import { RescueFinishArt } from './RescueFinishArt';
import { RescueGateArt } from './RescueGateArt';
import { RescueHatArt, type RescueHatPose } from './RescueHatArt';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const quarter = Math.PI / 2;

/** Every beat of the story in seconds, shared by the people, the camera, the gems and the sounds. */
export const vipBeats = {
  /** The hats touch down on the first and the second red-hat person. */
  hats: [1.15, 1.45],
  gems: 1.75,
  exits: 2.95,
  /** The two door turns, and when each red-hat person is safe. */
  turns: [3.35, 7.75],
  safe: [4.95, 9.3],
  othersSafe: 4.6,
  /** The person still inside loses a gem at each of these. */
  losses: [5.65, 6.02, 6.39, 6.76, 7.13],
  finale: 9.75,
  end: 11,
} as const;
const turnTime = .65, walkOut = .1, hatFall = .4;
const hitstop = .07;
const stills = [2.4, 4.99, 7.4, vipBeats.end];
const door = { x: 2.3, z: -1.1, radius: 1.9, seat: 1.08 };
const lobbyRadius = 1.45, lobbyZ = 3;
const blueX = -2.3;

interface CameraKey { at: number; x: number; z: number; zoom: number }
/** Close on the hats, wide for the two exits, slowly closer while the last person waits, then on the results. */
const cameraKeys: readonly CameraKey[] = [
  { at: 0, x: 0, z: .6, zoom: 1.16 }, { at: .55, x: 0, z: .6, zoom: 1.16 },
  { at: 1.1, x: 2.2, z: -1.3, zoom: 2 }, { at: 2.5, x: 2.2, z: -1.35, zoom: 2.08 },
  { at: 3.1, x: -.2, z: .4, zoom: 1.12 }, { at: 4.4, x: .3, z: .5, zoom: 1.16 },
  { at: 4.95, x: 1.3, z: .9, zoom: 1.32 }, { at: 5.55, x: 2, z: -.4, zoom: 1.5 },
  { at: 7.5, x: 2.2, z: -.8, zoom: 1.7 }, { at: 8.3, x: 2.2, z: .8, zoom: 1.45 },
  { at: 9.3, x: 2.3, z: 2, zoom: 1.7 }, { at: vipBeats.end, x: 2.3, z: 1.95, zoom: 1.78 },
];

/** Presentation only: two people get red hats. One leaves at once with every gem, the other waits until none are left. */
export class RescueVipDemo {
  /** Two red hats, then two ordinary people. */
  readonly actors: RescueCrowdActor[] = Array.from({ length: 4 }, (_, i) => ({
    x: 0, z: 0, yaw: Math.PI, zombie: false, group: i < 2 ? 'vip' : 'survivor', phase: i * .23, gaitSpeed: 0,
    state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
  }));
  readonly hats: RescueHatPose[] = Array.from({ length: 2 }, () => ({ shown: false, lift: 0, squash: 1, spin: 0 }));
  readonly camera = { x: 0, z: 0, zoom: 1 };
  /** The same number and ring as the reward shown over the real board. */
  readonly reward = { amount: 5, fill: 1 };
  readonly finger = { shown: 0, pressed: false };
  time = 0;
  angle = 0;
  /** The story moment on screen; reduced motion holds a few still ones. */
  moment = 0;
  /** Glow of the blue and the red exit. */
  readonly glow = [0, 0];
  private hold = 0;

  get complete() { return this.time >= vipBeats.end; }
  constructor() { this.pose(); }
  reset() { this.time = 0; this.hold = 0; this.pose(); }

  update(dt: number, reduced = false) {
    let step = Math.max(0, Math.min(.08, dt));
    if (!reduced && this.hold > 0) {
      const wait = Math.min(this.hold, step);
      this.hold -= wait; step -= wait;
      if (this.hold > 1e-9) return;
    }
    const next = Math.min(vipBeats.end, this.time + step);
    // A hat landing and the big payout each hold for a moment, so they land.
    const stop = reduced ? undefined : [...vipBeats.hats, vipBeats.safe[0]].find(at => this.time < at && next >= at);
    if (stop !== undefined) this.hold = hitstop;
    this.time = stop ?? next;
    this.pose(reduced);
  }

  /** Gems this red-hat person still carries. */
  gems(index: number) {
    return index ? 5 - vipBeats.losses.filter(at => this.moment >= at).length : 5;
  }

  private pose(reduced = false) {
    const t = this.moment = !reduced ? this.time : this.time < 2.9 ? stills[0] : this.time < 5.2 ? stills[1]
      : this.time < 8.4 ? stills[2] : stills[3];
    const [first, second] = vipBeats.turns.map(at => ease(fraction(t, at, turnTime)));
    this.angle = quarter * (first + second);
    this.poseVip(0, t); this.poseVip(1, t);
    this.poseOther(2, t); this.poseOther(3, t);
    for (let i = 0; i < this.actors.length; i++) this.actors[i].phase = (t * 1.9 + i * .23) % (Math.PI * 2);
    vipBeats.hats.forEach((land, i) => {
      const hat = this.hats[i], fall = fraction(t, land - hatFall, hatFall), age = Math.max(0, t - land);
      const ring = t < land ? 0 : Math.exp(-7 * age);
      hat.shown = fall > 0;
      hat.lift = 3.4 * (1 - fall * fall) + .3 * ring * Math.abs(Math.sin(13 * age));
      hat.squash = t < land ? 1.18 : 1 - .55 * ring * Math.cos(20 * age);
      hat.spin = (1 - fall) * -4.5;
    });
    const { losses } = vipBeats, lost = losses.filter(at => t >= at).length;
    this.reward.amount = 5 - lost;
    const from = lost ? losses[lost - 1] : losses[0] - (losses[1] - losses[0]) * 5, to = losses[lost];
    this.reward.fill = to === undefined ? 0 : 1 - fraction(t, from, to - from);
    const turn = vipBeats.turns.find(at => t > at - .5 && t < at + turnTime + .3);
    this.finger.shown = turn === undefined ? 0 : ease(fraction(t, turn - .5, .25)) * (1 - ease(fraction(t, turn + turnTime + .05, .22)));
    this.finger.pressed = turn !== undefined && t >= turn - .12 && t < turn + turnTime + .04;
    const beacon = t > vipBeats.exits - .1 && t < vipBeats.exits + 1.2 ? Math.sin(Math.PI * (t - vipBeats.exits + .1) / .65) ** 2 : 0;
    this.glow[0] = Math.sin(Math.PI * fraction(t, vipBeats.othersSafe - .1, .8));
    this.glow[1] = Math.max(beacon, ...vipBeats.safe.map(at => Math.sin(Math.PI * fraction(t, at - .1, .8))));
    this.poseCamera(t, reduced);
  }

  private poseVip(index: number, t: number) {
    const actor = this.actors[index], { hats, safe, turns } = vipBeats;
    const enter = ease(fraction(t, index * .1, .85)), seat = (index ? 0 : quarter) + this.angle;
    const leave = fraction(t, turns[index] + turnTime + walkOut, safe[index] - turns[index] - turnTime - walkOut);
    const radius = door.seat + 1.9 * (1 - enter);
    if (leave > 0) {
      const spot = door.x + (index ? .62 : -.62), start = door.z + door.seat, share = 1 - (1 - leave) ** 1.35;
      const side = ease(fraction(share, .62, .38));
      actor.x = mix(door.x, spot, side); actor.z = mix(start, lobbyZ + .1, share);
      actor.yaw = Math.PI;
    } else {
      actor.x = door.x + Math.sin(seat) * radius; actor.z = door.z - Math.cos(seat) * radius;
      // They face the way out of the door, and the one left behind looks around for help.
      const inward = Math.atan2(Math.sin(seat), -Math.cos(seat));
      const worry = index && t > safe[0] + .3 && t < turns[1] ? .55 * Math.sin((t - safe[0]) * 5) : 0;
      actor.yaw = enter < 1 ? inward : inward + worry + Math.PI * ease(fraction(this.angle - (index ? quarter : 0), 0, quarter));
    }
    actor.gaitSpeed = enter > 0 && enter < 1 || leave > 0 && leave < 1 ? 1.7 : 0;
    const hop = (at: number, duration: number) => t >= at && t < at + duration ? (t - at) / duration : 0;
    actor.celebration = hop(hats[index] + .06, .4) || hop(safe[index], .45) || hop(vipBeats.finale + index * .12, .45)
      || (index ? vipBeats.losses.reduce((most, at) => most || hop(at, .28), 0) : 0);
  }

  private poseOther(index: number, t: number) {
    const actor = this.actors[index], side = index === 2 ? -.5 : .5;
    const enter = ease(fraction(t, (index - 2) * .1, .9));
    const start = vipBeats.exits + .15 + (index - 2) * .1, walk = fraction(t, start, vipBeats.othersSafe - start);
    actor.x = blueX + side * (1 - .2 * Math.sin(Math.PI * walk));
    actor.z = walk > 0 ? mix(-1, lobbyZ + .1, ease(walk)) : mix(-3.9, -1, enter);
    // Everyone turns to see the hats arrive.
    actor.yaw = Math.PI + .9 * ease(fraction(t, .9, .25)) * (1 - ease(fraction(t, vipBeats.exits - .2, .25)));
    actor.gaitSpeed = enter > 0 && enter < 1 || walk > 0 && walk < 1 ? 1.7 : 0;
    actor.celebration = t >= vipBeats.othersSafe && t < vipBeats.othersSafe + .45 ? (t - vipBeats.othersSafe) / .45 : 0;
  }

  private poseCamera(t: number, reduced: boolean) {
    let next = cameraKeys.findIndex(key => key.at > t);
    if (next < 0) next = cameraKeys.length - 1;
    const a = cameraKeys[Math.max(0, next - 1)], b = cameraKeys[next], share = ease(fraction(t, a.at, Math.max(.001, b.at - a.at)));
    this.camera.x = mix(a.x, b.x, share); this.camera.z = mix(a.z, b.z, share); this.camera.zoom = mix(a.zoom, b.zoom, share);
    if (reduced) return;
    for (const [at, power] of [[vipBeats.hats[0], .09], [vipBeats.hats[1], .09], [vipBeats.safe[0], .13]] as const) {
      const age = t - at;
      if (age < 0 || age > .45) continue;
      const kick = power * (1 - age / .45) ** 2;
      this.camera.x += kick * Math.sin(age * 71); this.camera.z += kick * Math.cos(age * 58);
      this.camera.zoom *= 1 + kick * .35;
    }
  }

  /** Where a finger holds the door while it turns. */
  fingerPoint(out: { x: number; z: number }) {
    const turn = this.moment < vipBeats.turns[1] - .6 ? 0 : quarter, angle = Math.PI / 4 + this.angle - turn;
    out.x = door.x + Math.sin(angle) * door.radius * .8; out.z = door.z - Math.cos(angle) * door.radius * .8;
  }
}

/** One revolving door over the red exit, the blue exit beside it, from the game's own art. */
export function vipDemoStage(art: SceneArt, settings: SceneSettings, demo: RescueVipDemo): RescueDemoStage {
  const root = new Group(), size = { safeRadius: lobbyRadius };
  const gate = new RescueGateArt(art, settings, { center: [door.x, door.z], radius: door.radius, ports: [0, 1, 2], nextRoom: -1 });
  const exits = [new RescueFinishArt(art, settings, size, { center: [blueX, lobbyZ], room: -1 }),
    new RescueFinishArt(art, settings, size, { center: [door.x, lobbyZ], group: 'vip', room: -2 })];
  const hats = new RescueHatArt(art, settings, demo.actors);
  root.add(gate.root, ...exits.map(exit => exit.root), hats.root);
  let baseZ: number | undefined;
  return {
    root, lookAt: [0, 0],
    pose() {
      gate.pose(demo.angle); gate.press(demo.finger.pressed);
      exits.forEach((exit, i) => exit.glow(demo.glow[i]));
      hats.pose(demo.actors, demo.hats);
    },
    frame(camera: OrthographicCamera) {
      baseZ ??= camera.position.z;
      camera.position.x = demo.camera.x; camera.position.z = baseZ + demo.camera.z; camera.zoom = demo.camera.zoom;
    },
    destroy() { gate.destroy(); hats.destroy(); for (const exit of exits) exit.destroy(); },
  };
}
