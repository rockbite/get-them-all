import { Group, type OrthographicCamera } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import type { RescueCrowdActor } from './RescueCrowd';
import type { RescueDemoStage } from './RescueDemoScene';
import { rescueGoneAt } from './RescueEncounters';
import { RescueWoodenDoorArt, type RescueWoodenDoorPose } from './RescueWoodenDoorArt';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const ease = (t: number) => t * t * (3 - 2 * t);
export const woodenDoorDemoBreak = 3.6;
const contact = 4.9, end = contact + rescueGoneAt + .25;

/** Presentation only: zombies pound a wooden door, break it and catch the survivor waiting behind it. */
export class RescueWoodenDoorDemo {
  readonly actors: RescueCrowdActor[] = Array.from({ length: 4 }, (_, i) => ({
    x: 0, z: 0, yaw: Math.PI, zombie: i > 0, phase: i * .23, gaitSpeed: 0,
    state: 'walking', motion: 'walking', encounterAge: 0, celebration: 0, fade: 1,
  }));
  readonly door: { -readonly [K in keyof RescueWoodenDoorPose]: RescueWoodenDoorPose[K] } = { age: 0, damage: 0, broken: false, brokenAge: 0 };
  time = 0;
  get complete() { return this.time >= end; }
  /** The same whole-second countdown shown over the real door. */
  get countdown() { return Math.max(0, Math.ceil(woodenDoorDemoBreak - .6 - Math.max(0, this.time - .6))); }

  constructor() { this.pose(); }
  reset() { this.time = 0; this.pose(); }
  update(dt: number, reduced = false) {
    this.time = Math.min(end, this.time + Math.max(0, Math.min(.08, dt))); this.pose(reduced);
  }

  private pose(reduced = false) {
    // Reduced motion shows still pictures of the same story: weakening, broken, caught.
    const t = !reduced ? this.time : this.time < 1.8 ? .7 : this.time < woodenDoorDemoBreak ? 3
      : this.time < contact ? woodenDoorDemoBreak + .5 : end;
    this.door.age = Math.max(0, Math.min(t, woodenDoorDemoBreak) - .6);
    this.door.damage = this.door.age / (woodenDoorDemoBreak - .6);
    this.door.broken = t >= woodenDoorDemoBreak;
    this.door.brokenAge = Math.max(0, t - woodenDoorDemoBreak);
    const [person, ...zombies] = this.actors;
    person.x = 0; person.z = 2.5; person.yaw = 0;
    person.motion = t >= contact ? 'bitten' : 'walking';
    person.encounterAge = Math.max(0, Math.min(rescueGoneAt, t - contact));
    person.fade = 1 - fraction(t, contact + rescueGoneAt - .6, .6);
    zombies.forEach((zombie, i) => {
      const side = i === 0 ? 0 : i === 1 ? -.62 : .62, leader = i === 0;
      const arrive = ease(fraction(t, .1 + i * .1, 1)), run = fraction(t, woodenDoorDemoBreak + .12 + i * .16, contact - woodenDoorDemoBreak - .12);
      const startZ = leader ? -1.5 : -1.8, doorZ = leader ? -.62 : -.75, goalZ = leader ? 1.88 : 1.15;
      zombie.x = side * (1 - .25 * Math.sin(Math.PI * run));
      zombie.z = startZ + (doorZ - startZ) * arrive + (goalZ - doorZ) * run;
      zombie.yaw = Math.PI;
      const pounding = arrive === 1 && !this.door.broken;
      zombie.motion = leader && t >= contact && t < contact + .7 ? 'attacking' : pounding ? 'pounding' : 'walking';
      zombie.encounterAge = zombie.motion === 'attacking' ? t - contact : pounding ? this.door.age + i * .17 : 0;
      zombie.gaitSpeed = arrive > 0 && arrive < 1 || run > 0 && run < 1 ? 1.7 : 0;
      zombie.phase = (t * 1.9 + i * .23) % (Math.PI * 2);
    });
  }
}

/** Wall, doorway and planks seen from the survivor's side, through the shared demo renderer. */
export function woodenDoorDemoStage(art: SceneArt, settings: SceneSettings, demo: RescueWoodenDoorDemo): RescueDemoStage {
  const root = new Group(), door = new RescueWoodenDoorArt(art, settings, 1.72), shapes = new ClayShapes();
  for (const side of [-1, 1]) {
    shapes.box(0xffffff, side * 3.95, settings.wallHeight / 2, 0, 6, settings.wallHeight, settings.wallThickness, .1);
  }
  const walls = shapes.bake(), paint = art.clay.paint(settings.roughness);
  paint.color.set(settings.wallColor);
  root.add(door.root, art.clay.part(walls, paint));
  return {
    root, lookAt: [0, .45],
    pose: () => door.pose(demo.door),
    frame: (camera: OrthographicCamera) => { camera.zoom = 1.75 + .15 * ease(fraction(demo.time, woodenDoorDemoBreak, 1)); },
    destroy: () => { door.destroy(); walls.dispose(); },
  };
}
