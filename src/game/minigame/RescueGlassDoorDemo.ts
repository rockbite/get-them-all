import { Group, type OrthographicCamera } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import type { RescueCrowdActor } from './RescueCrowd';
import type { RescueDemoStage } from './RescueDemoScene';
import { RescueFinishArt } from './RescueFinishArt';
import { RescueGateArt } from './RescueGateArt';
import { rescueGlassSensor } from './RescueGlassDoor';
import { RescueGlassDoorArt } from './RescueGlassDoorArt';
import { rescueMouthHalfAngle } from './RescueTraffic';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const pulse = (time: number, start: number, duration: number) => Math.sin(Math.PI * fraction(time, start, duration));
const quarter = Math.PI / 2;

/** Every beat of the story in seconds, shared by the crowd, the camera, the gems and the sounds. */
export const glassDoorBeats = {
  /** Zombies run through the glass into the revolving door. */
  run: .15, trapped: 2.1,
  /** People arrive at the closed glass and knock on it. */
  bumps: [3.15, 3.6],
  /** The revolving door sends the zombies down the side corridor. */
  sendAway: 4.75,
  /** The player opens the glass, the people step into the revolving door and the glass closes behind them. */
  tap: 6.75, seated: 7.85, shut: 8.6,
  /** Then the revolving door takes them to the exit. */
  swing: 8.95, safe: 11.1, finale: 11.65, end: 12.8,
} as const;
const { run, trapped, bumps, sendAway, tap, seated, shut, swing, safe, finale, end } = glassDoorBeats;
const slideTime = .3, awayTime = .6, swingTime = .95, stagger = .07, hitstop = .08;
const stills = [1.45, 3.75, sendAway + 1.1, tap + .5, end];
const radius = 2.5, half = Math.sin(rescueMouthHalfAngle) * radius, mouth = Math.cos(rescueMouthHalfAngle) * radius;
export const glassDoorDemoZ = -4.5;
const back = -11.5, side = 9;
const lobby = { z: 4.75, radius: 1.45 };
const people = 4;
/** Where the people wait behind the glass, sit in the revolving door (across, out from the hub) and stand when safe. */
const waits = [[-.42, glassDoorDemoZ - .62], [.42, glassDoorDemoZ - .62], [-.42, glassDoorDemoZ - 1.5], [.42, glassDoorDemoZ - 1.5]] as const;
const seats = [[-.42, 1.02], [.42, 1.02], [-.42, 1.75], [.42, 1.75]] as const;
const spots = [[1.05, lobby.z], [-1.05, lobby.z], [.36, lobby.z + .25], [-.36, lobby.z + .25]] as const;
const pack = [{ x: 0, from: -8.6, seat: 1.05 }, { x: -.45, from: -9.4, seat: 1.8 }, { x: .45, from: -9.6, seat: 1.8 }] as const;
const packStep = .08;

/** When a zombie running at an even pace passes this depth. */
const passes = (index: number, z: number) => {
  const { from, seat } = pack[index], start = run + index * packStep;
  return start + (trapped - start) * (z - from) / (-seat - from);
};
/** The door senses the first zombie and closes behind the last one, as in the game. */
export const glassParts = Math.min(...pack.map((_, i) => passes(i, glassDoorDemoZ - rescueGlassSensor)));
const closes = Math.max(...pack.map((_, i) => passes(i, glassDoorDemoZ + rescueGlassSensor)));

interface CameraKey { at: number; x: number; z: number; zoom: number }
const cameraKeys: readonly CameraKey[] = [
  { at: 0, x: 0, z: -5.6, zoom: 1.2 }, { at: glassParts, x: 0, z: -4.4, zoom: 1.32 }, { at: trapped + .1, x: 0, z: -2.9, zoom: 1.25 },
  { at: bumps[0], x: 0, z: -4.6, zoom: 1.5 }, { at: bumps[1] + .4, x: 0, z: -4.6, zoom: 1.56 },
  { at: sendAway - .1, x: .3, z: -2.3, zoom: 1.2 }, { at: sendAway + 1.1, x: 1.6, z: -1.9, zoom: 1.2 },
  { at: tap - .15, x: 0, z: -3.9, zoom: 1.45 }, { at: seated, x: 0, z: -3, zoom: 1.3 }, { at: shut + .2, x: 0, z: -2.8, zoom: 1.28 },
  { at: swing + swingTime, x: 0, z: .3, zoom: 1.2 }, { at: safe, x: 0, z: 2.2, zoom: 1.24 }, { at: end, x: 0, z: 2.4, zoom: 1.3 },
];

/** Presentation only: glass parts for zombies and stops people; send the zombies away, then let the people through. */
export class RescueGlassDoorDemo {
  /** Four people, then three zombies. */
  readonly actors: RescueCrowdActor[] = Array.from({ length: people + pack.length }, (_, i) => ({
    x: 0, z: 0, yaw: Math.PI, zombie: i >= people, phase: i * .23, gaitSpeed: 0,
    state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
  }));
  /** `shake` rattles the panes, `glow` lights the lamp and `sensed` says a zombie set it off. */
  readonly door = { opened: false, slide: 0, shake: 0, glow: 0, sensed: false };
  readonly camera = { x: 0, z: 0, zoom: 1 };
  readonly finger = { shown: 0, pressed: false, x: 0, y: 0, z: 0 };
  time = 0;
  /** The story moment on screen; reduced motion holds a few still ones. */
  moment = 0;
  /** Turn of the revolving door. */
  angle = 0;
  /** Glow of the exit. */
  glow = 0;
  private hold = 0;
  get complete() { return this.time >= end; }

  constructor() { this.pose(); }
  reset() { this.time = 0; this.hold = 0; this.pose(); }

  update(dt: number, reduced = false) {
    let step = Math.max(0, Math.min(.08, dt));
    if (!reduced && this.hold > 0) {
      const wait = Math.min(this.hold, step);
      this.hold -= wait; step -= wait;
      if (this.hold > 1e-9) return;
    }
    const next = Math.min(end, this.time + step);
    // The tap holds for a moment, so it lands.
    const lands = !reduced && this.time < tap && next >= tap;
    if (lands) this.hold = hitstop;
    this.time = lands ? tap : next;
    this.pose(reduced);
  }

  /** When this person reaches the exit. */
  safeAt(person: number) { return safe + (person - people + 1) * stagger; }

  private pose(reduced = false) {
    const t = this.moment = !reduced ? this.time : this.time < 2.6 ? stills[0] : this.time < 4.7 ? stills[1]
      : this.time < 6.7 ? stills[2] : this.time < 8.7 ? stills[3] : stills[4];
    const { door } = this;
    door.opened = t >= tap && t < shut;
    door.sensed = t < closes;
    door.slide = t >= tap ? Math.min(fraction(t, tap, slideTime), 1 - fraction(t, shut, slideTime)) : Math.min(fraction(t, glassParts, slideTime), 1 - fraction(t, closes, slideTime));
    door.shake = 0;
    for (const at of bumps) if (t >= at && t < at + .4) door.shake = .05 * Math.exp(-(t - at) * 11) * Math.sin((t - at) * 46);
    door.glow = door.opened ? 1 - fraction(t, tap + .1, 1) : t >= shut ? 1 - fraction(t, shut, .7) : door.sensed ? pulse(t, glassParts, .7)
      : Math.max(...bumps.map(at => t >= at ? 1 - fraction(t, at, .42) : 0));
    // One quarter sends the zombies aside; a half turn back takes the people past the closed side to the exit.
    this.angle = quarter * ease(fraction(t, sendAway, awayTime)) - 2 * quarter * ease(fraction(t, swing, swingTime));
    this.poseFinger(t);
    this.glow = pulse(t, this.safeAt(0) - .1, 1);
    for (let i = 0; i < people; i++) this.posePerson(i, t);
    for (let i = 0; i < pack.length; i++) this.poseZombie(i, t);
    for (let i = 0; i < this.actors.length; i++) this.actors[i].phase = (t * 1.9 + i * .23) % (Math.PI * 2);
    this.poseCamera(t, reduced);
  }

  private poseFinger(t: number) {
    const { finger } = this;
    const touches = [[sendAway, awayTime], [tap, .1], [swing, swingTime]] as const;
    const current = touches.findIndex(([at, hold]) => t > at - .55 && t < at + hold + .3);
    finger.shown = 0; finger.pressed = false;
    if (current < 0) return;
    const [at, hold] = touches[current];
    finger.shown = ease(fraction(t, at - .55, .25)) * (1 - ease(fraction(t, at + hold + .05, .2)));
    finger.pressed = t >= at - .08 && t < at + hold + .04;
    if (current === 1) { finger.x = 0; finger.y = .7; finger.z = glassDoorDemoZ; return; }
    // It holds a blade: the right one first, then the left one on the way back.
    const blade = this.angle + (current ? -3 : 1) * Math.PI / 4;
    finger.x = Math.sin(blade) * radius * .72; finger.y = .9; finger.z = -Math.cos(blade) * radius * .72;
  }

  /** A place in the pocket that faced the glass when the door stood at `rest`. */
  private seat(actor: RescueCrowdActor, across: number, out: number, rest: number) {
    const cos = Math.cos(this.angle - rest), sin = Math.sin(this.angle - rest);
    actor.x = across * cos + out * sin; actor.z = across * sin - out * cos;
  }

  private posePerson(index: number, t: number) {
    const actor = this.actors[index], [waitX, waitZ] = waits[index], [across, out] = seats[index], [spotX, spotZ] = spots[index];
    const front = index < 2, come = trapped + .1 + index * .05, enter = fraction(t, come, bumps[0] - come);
    const start = tap + .24 + (front ? 0 : .1), board = fraction(t, start, seated - start - (front ? .1 : 0));
    const leave = swing + swingTime + (front ? .1 : 0), arrive = this.safeAt(index), walk = fraction(t, leave, arrive - leave);
    // The front two bounce back a little from every knock.
    const bounce = front ? bumps.reduce((most, at) => Math.max(most, .2 * pulse(t, at, .32)), 0) : 0;
    if (board < 1) {
      actor.x = mix(waitX, across, board);
      actor.z = board > 0 ? mix(waitZ, -out, board) : mix(front ? -10 : -10.9, waitZ, enter) - bounce;
    } else {
      this.seat(actor, across, out, quarter);
      actor.x = mix(actor.x, spotX, ease(fraction(walk, .5, .5))); actor.z = mix(actor.z, spotZ, walk);
    }
    // They watch the zombies leave down the side corridor.
    const look = ease(fraction(t, sendAway + .1, .3)) * (1 - ease(fraction(t, tap - .5, .3)));
    actor.yaw = Math.PI - look * (.7 + .12 * Math.sin(t * 5 + index));
    const knocking = front && t >= bumps[0] && t < bumps[1] + .45;
    actor.motion = knocking ? 'pounding' : 'walking';
    actor.encounterAge = knocking ? t - bumps[0] : 0;
    const moving = (share: number) => share > 0 && share < 1;
    actor.gaitSpeed = moving(enter) || moving(board) || moving(walk) ? 1.7 : moving(fraction(t, swing, swingTime)) ? .8 : 0;
    const hop = (at: number, duration: number) => t >= at && t < at + duration ? (t - at) / duration : 0;
    actor.celebration = hop(tap + .02, .16) || hop(arrive, .4) || hop(finale + index * .06, .45);
  }

  private poseZombie(index: number, t: number) {
    const actor = this.actors[people + index], { x, from, seat } = pack[index], start = run + index * packStep;
    const share = fraction(t, start, trapped - start), leave = sendAway + awayTime + (index ? .02 : .12);
    const away = fraction(t, leave, 1.6);
    if (share < 1) { actor.x = x; actor.z = mix(from, -seat, share); }
    else if (away > 0) { actor.x = mix(seat, side + 1.5, away); actor.z = x; }
    else this.seat(actor, x, seat, 0);
    // They turn towards the opening while the door carries them round.
    actor.yaw = Math.PI - quarter * ease(fraction(t, sendAway + .1, awayTime));
    const held = share === 1 && t < sendAway;
    actor.motion = held ? 'pounding' : 'walking';
    actor.encounterAge = held ? t - trapped + index * .17 : 0;
    actor.gaitSpeed = share > 0 && share < 1 || away > 0 && away < 1 ? 1.7 : t >= sendAway && away === 0 ? .8 : 0;
    actor.fade = 1 - fraction(away, .85, .15);
  }

  private poseCamera(t: number, reduced: boolean) {
    let next = cameraKeys.findIndex(key => key.at > t);
    if (next < 0) next = cameraKeys.length - 1;
    const a = cameraKeys[Math.max(0, next - 1)], b = cameraKeys[next], share = ease(fraction(t, a.at, Math.max(.001, b.at - a.at)));
    this.camera.x = mix(a.x, b.x, share); this.camera.z = mix(a.z, b.z, share); this.camera.zoom = mix(a.zoom, b.zoom, share);
    if (reduced) return;
    for (const [at, power] of [[bumps[0], .05], [bumps[1], .05], [tap, .11]] as const) {
      const age = t - at;
      if (age < 0 || age > .4) continue;
      const kick = power * (1 - age / .4) ** 2;
      this.camera.x += kick * Math.sin(age * 71); this.camera.z += kick * Math.cos(age * 58);
      this.camera.zoom *= 1 + kick * .4;
    }
  }
}

/** One corridor with a glass door, a revolving door with a side corridor, and the exit, from the game's own art. */
export function glassDoorDemoStage(art: SceneArt, settings: SceneSettings, demo: RescueGlassDoorDemo): RescueDemoStage {
  const root = new Group(), shapes = new ClayShapes(), { wallHeight: height, wallThickness: thickness } = settings;
  const glass = new RescueGlassDoorArt(art, settings, half * 2 - thickness);
  const wheel = new RescueGateArt(art, settings, { center: [0, 0], radius, ports: [0, 1, 2], nextRoom: -1 });
  const exit = new RescueFinishArt(art, settings, { safeRadius: lobby.radius }, { center: [0, lobby.z], room: -1 });
  for (const edge of [-1, 1]) {
    shapes.box(0xffffff, edge * half, height / 2, (back - mouth) / 2, thickness, height, -mouth - back, .1);
    shapes.box(0xffffff, (mouth + side) / 2, height / 2, edge * half, side - mouth, height, thickness, .1);
  }
  const walls = shapes.bake(), paint = art.clay.paint(settings.roughness);
  paint.color.set(settings.wallColor);
  root.add(glass.root, wheel.root, exit.root, art.clay.part(walls, paint));
  let baseZ: number | undefined;
  return {
    root, lookAt: [0, 0],
    pose() {
      glass.pose(demo.door); glass.root.position.z = glassDoorDemoZ + demo.door.shake;
      wheel.pose(demo.angle); wheel.press(demo.finger.pressed && demo.finger.z !== glassDoorDemoZ);
      exit.glow(demo.glow);
    },
    frame(camera: OrthographicCamera) {
      baseZ ??= camera.position.z;
      camera.position.x = demo.camera.x; camera.position.z = baseZ + demo.camera.z; camera.zoom = demo.camera.zoom;
    },
    destroy() { glass.destroy(); wheel.destroy(); exit.destroy(); walls.dispose(); },
  };
}
