import { Group, type OrthographicCamera } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import type { RescueCrowdActor } from './RescueCrowd';
import type { RescueDemoStage } from './RescueDemoScene';
import { RescueFinishArt } from './RescueFinishArt';
import { RescueGateArt } from './RescueGateArt';
import { rescueMouthHalfAngle } from './RescueTraffic';
import { RescueWoodenDoorArt, type RescueWoodenDoorPose } from './RescueWoodenDoorArt';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Every beat of the story in seconds, shared by the people, the camera and the sounds. */
export const woodenDoorBeats = {
  /** The countdown starts, the revolving door swings in the last second, and the planks give way behind it. */
  countdown: .7, swing: 4.05, breaks: 4.7,
  /** The zombies reach the turned door; the people are outside. */
  trapped: 5.75, safe: 6.35,
  end: 8,
} as const;
const { countdown, swing, breaks, trapped, safe, end } = woodenDoorBeats;
const swingTime = .95, stagger = .07;
const stills = [2.9, 4.5, 5.9, end];
const gate = { x: 0, z: 0, radius: 2.5 };
/** The corridor runs from the revolving door up to the planks, with the zombies' den behind them. */
const corridor = { half: Math.sin(rescueMouthHalfAngle) * gate.radius, near: -Math.cos(rescueMouthHalfAngle) * gate.radius, door: -4.7, far: -7.6 };
/** Where the countdown stands. */
export const woodenDoorDemoZ = corridor.door;
const lobby = { z: 4.75, radius: 1.45 };
/** Two rows of two in one pocket of the revolving door, and the same four side by side in the exit. A half turn mirrors them. */
const seats = [[-.42, 1.75], [.42, 1.75], [-.42, 1.02], [.42, 1.02]] as const;
const spots = [[.36, lobby.z + .25], [-.36, lobby.z + .25], [1.05, lobby.z], [-1.05, lobby.z]] as const;
const people = seats.length;

interface CameraKey { at: number; z: number; zoom: number }
/** Close on the planks and the people below them, then down through the door with them to the exit. */
const cameraKeys: readonly CameraKey[] = [
  { at: 0, z: -3.7, zoom: 1.2 }, { at: 1, z: -3.7, zoom: 1.2 }, { at: swing - .1, z: -3.3, zoom: 1.32 },
  { at: breaks, z: -2.4, zoom: 1.2 }, { at: 5.2, z: -1, zoom: 1.14 }, { at: safe, z: 1.7, zoom: 1.12 }, { at: end, z: 1.9, zoom: 1.16 },
];

/** Presentation only: zombies pound a wooden door, and the revolving door swings the people out just before it breaks. */
export class RescueWoodenDoorDemo {
  /** Four people, then three zombies. */
  readonly actors: RescueCrowdActor[] = Array.from({ length: people + 3 }, (_, i) => ({
    x: 0, z: 0, yaw: Math.PI, zombie: i >= people, phase: i * .23, gaitSpeed: 0,
    state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
  }));
  readonly door: { -readonly [K in keyof RescueWoodenDoorPose]: RescueWoodenDoorPose[K] } = { age: 0, damage: 0, broken: false, brokenAge: 0 };
  readonly camera = { x: 0, z: 0, zoom: 1 };
  readonly finger = { shown: 0, pressed: false };
  time = 0;
  /** The story moment on screen; reduced motion holds a few still ones. */
  moment = 0;
  /** Turn of the revolving door. */
  angle = 0;
  /** Glow of the exit. */
  glow = 0;
  get complete() { return this.time >= end; }
  /** Seconds left on the planks, as shown over the real door. */
  get remaining() { return Math.max(0, breaks - Math.max(countdown, this.moment)); }

  constructor() { this.pose(); }
  reset() { this.time = 0; this.pose(); }
  update(dt: number, reduced = false) {
    this.time = Math.min(end, this.time + Math.max(0, Math.min(.08, dt))); this.pose(reduced);
  }

  /** When this person reaches the exit. */
  safeAt(person: number) { return safe + (person - people + 1) * stagger; }

  /** Where a finger holds the revolving door while it swings. */
  fingerPoint(out: { x: number; z: number }) {
    const angle = Math.PI / 4 + this.angle;
    out.x = gate.x + Math.sin(angle) * gate.radius * .8; out.z = gate.z - Math.cos(angle) * gate.radius * .8;
  }

  private pose(reduced = false) {
    const t = this.moment = !reduced ? this.time : this.time < 3.2 ? stills[0] : this.time < breaks ? stills[1]
      : this.time < safe ? stills[2] : stills[3];
    this.door.age = Math.max(0, Math.min(t, breaks) - countdown);
    this.door.damage = this.door.age / (breaks - countdown);
    this.door.broken = t >= breaks;
    this.door.brokenAge = Math.max(0, t - breaks);
    this.angle = Math.PI * ease(fraction(t, swing, swingTime));
    this.finger.shown = ease(fraction(t, swing - .6, .25)) * (1 - ease(fraction(t, swing + swingTime + .05, .2)));
    this.finger.pressed = t >= swing - .15 && t < swing + swingTime + .04;
    this.glow = Math.sin(Math.PI * fraction(t, this.safeAt(0) - .1, 1));
    for (let i = 0; i < people; i++) this.posePerson(i, t);
    for (let i = people; i < this.actors.length; i++) this.poseZombie(i, t);
    for (let i = 0; i < this.actors.length; i++) this.actors[i].phase = (t * 1.9 + i * .23) % (Math.PI * 2);
    this.poseCamera(t, reduced);
  }

  private posePerson(index: number, t: number) {
    const actor = this.actors[index], [side, radius] = seats[index], [spotX, spotZ] = spots[index];
    const out = swing + swingTime, start = out + (index < 2 ? 0 : .12), arrive = this.safeAt(index);
    const walk = fraction(t, start, arrive - start);
    // Seats turn with the door: they start under the corridor and end at the way out.
    const cos = Math.cos(this.angle), sin = Math.sin(this.angle);
    const x = gate.x + side * cos + radius * sin, z = gate.z + side * sin - radius * cos;
    actor.x = mix(x, spotX, ease(fraction(walk, .55, .45))); actor.z = mix(z, spotZ, walk);
    // They keep glancing back at the planks, more nervously towards the end.
    const fear = ease(fraction(t, 1.2, .3)) * (1 - ease(fraction(t, swing, .2)));
    actor.yaw = Math.PI + fear * (index % 2 ? -1 : 1) * (1.5 + (.35 + .3 * this.door.damage) * Math.sin(t * 7 + index));
    actor.gaitSpeed = walk > 0 && walk < 1 ? 1.7 : this.angle > 0 && this.angle < Math.PI ? .8 : 0;
    const hop = (at: number, duration: number) => t >= at && t < at + duration ? (t - at) / duration : 0;
    actor.celebration = hop(arrive, .4) || hop(arrive + .5, .4) || hop(arrive + 1, .4);
  }

  private poseZombie(index: number, t: number) {
    const actor = this.actors[index], place = index - people, leader = place === 0;
    const side = leader ? 0 : place === 1 ? -.5 : .5;
    const enter = ease(fraction(t, .05 + place * .1, 1)), run = fraction(t, breaks + .1 + place * .1, trapped - breaks - .1);
    const start = corridor.door - (leader ? 1.7 : 2.3), planks = corridor.door - (leader ? .62 : 1.15);
    // The pocket that turned into view is empty and closed: they can only pound on its blades.
    const goal = gate.z - (leader ? 1.15 : 1.95);
    actor.x = gate.x + side; actor.z = mix(mix(start, planks, enter), goal, run);
    actor.yaw = Math.PI;
    const knocking = enter === 1 && !this.door.broken, held = run === 1;
    actor.motion = knocking || held ? 'pounding' : 'walking';
    actor.encounterAge = knocking ? this.door.age + place * .17 : held ? t - trapped + place * .17 : 0;
    actor.gaitSpeed = enter > 0 && enter < 1 || run > 0 && run < 1 ? 1.7 : 0;
  }

  private poseCamera(t: number, reduced: boolean) {
    let next = cameraKeys.findIndex(key => key.at > t);
    if (next < 0) next = cameraKeys.length - 1;
    const a = cameraKeys[Math.max(0, next - 1)], b = cameraKeys[next], share = ease(fraction(t, a.at, Math.max(.001, b.at - a.at)));
    this.camera.x = 0; this.camera.z = mix(a.z, b.z, share); this.camera.zoom = mix(a.zoom, b.zoom, share);
    const age = t - breaks;
    if (reduced || age < 0 || age > .45) return;
    const kick = .14 * (1 - age / .45) ** 2;
    this.camera.x += kick * Math.sin(age * 71); this.camera.z += kick * Math.cos(age * 58);
  }
}

/** The den, the planks, the corridor, one revolving door and the exit, from the game's own art. */
export function woodenDoorDemoStage(art: SceneArt, settings: SceneSettings, demo: RescueWoodenDoorDemo): RescueDemoStage {
  const root = new Group(), shapes = new ClayShapes(), { wallHeight: height, wallThickness: thickness } = settings;
  const planks = new RescueWoodenDoorArt(art, settings, corridor.half * 2 - thickness);
  const wheel = new RescueGateArt(art, settings, { center: [gate.x, gate.z], radius: gate.radius, ports: [0, 2], nextRoom: -1 });
  const exit = new RescueFinishArt(art, settings, { safeRadius: lobby.radius }, { center: [gate.x, lobby.z], room: -1 });
  for (const side of [-1, 1]) {
    shapes.box(0xffffff, side * corridor.half, height / 2, (corridor.near + corridor.far) / 2, thickness, height, corridor.near - corridor.far, .1);
  }
  shapes.box(0xffffff, 0, height / 2, corridor.far, corridor.half * 2 + thickness, height, thickness, .1);
  const walls = shapes.bake(), paint = art.clay.paint(settings.roughness);
  paint.color.set(settings.wallColor);
  planks.root.position.set(gate.x, 0, corridor.door);
  root.add(planks.root, wheel.root, exit.root, art.clay.part(walls, paint));
  let baseZ: number | undefined;
  return {
    root, lookAt: [0, 0],
    pose() { planks.pose(demo.door); wheel.pose(demo.angle); wheel.press(demo.finger.pressed); exit.glow(demo.glow); },
    frame(camera: OrthographicCamera) {
      baseZ ??= camera.position.z;
      camera.position.x = demo.camera.x; camera.position.z = baseZ + demo.camera.z; camera.zoom = demo.camera.zoom;
    },
    destroy() { planks.destroy(); wheel.destroy(); exit.destroy(); walls.dispose(); },
  };
}
