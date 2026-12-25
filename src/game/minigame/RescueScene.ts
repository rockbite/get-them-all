import {
  Color, Group, Light, Plane, Raycaster, Scene, Vector2, Vector3, type WebGPURenderer,
} from 'three/webgpu';
import { createSceneArt, artBatches } from '../batch/SceneArt';
import { createFloor } from '../Floor';
import { RescueCrowd } from './RescueCrowd';
import { RescueFinishArt } from './RescueFinishArt';
import type { SceneSettings } from '../settings';
import type { RescueContext } from './RescueContext';
import type { RescuePuzzle } from './RescuePuzzle';
import { RescueGateArt } from './RescueGateArt';
import { rescueWallPaths } from './RescueWallPaths';
import { rescueWallGeometry } from './RescueWallGeometry';
import { RescueFlowArt } from './RescueFlowArt';
import { RescueWoodenDoorArt } from './RescueWoodenDoorArt';
import { RescueGlassDoorArt } from './RescueGlassDoorArt';
import { rescueGlassCorridor } from './RescueLayout';
import { RescueHatArt } from './RescueHatArt';
import { rescueExits } from './RescueRoutes';

export interface RescueWheelRegion { x: number; y: number; rx: number; ry: number; }

/** Uses the campaign camera, floor, lighting, retained art batches and instanced walker geometry. */
export class RescueScene {
  readonly scene = new Scene();
  readonly wheels: RescueGateArt[] = [];
  readonly regions: RescueWheelRegion[] = [];
  private readonly woodenDoors: RescueWoodenDoorArt[] = [];
  private readonly glassDoors: RescueGlassDoorArt[] = [];
  private readonly root = new Group();
  private readonly board = new Group();
  private readonly floor = createFloor();
  private readonly art;
  private readonly batches;
  private readonly crowd: RescueCrowd;
  private readonly finishes: RescueFinishArt[];
  private readonly hats: RescueHatArt;
  private readonly flow: RescueFlowArt;
  private readonly ray = new Raycaster();
  private readonly ground = new Plane(new Vector3(0, 1, 0));
  private readonly pointerPlane = new Plane(new Vector3(0, 1, 0));
  private readonly pointer = new Vector3();
  private readonly center = new Vector3();
  private readonly projected = new Vector3();
  private readonly screenCenter = new Vector2();
  private readonly geometries: { dispose(): void }[] = [];
  private width = 0;
  private height = 0;

  constructor(private readonly world: RescueContext, settings: SceneSettings, puzzle: RescuePuzzle) {
    this.art = createSceneArt(world.art.output);
    this.batches = artBatches(this.art);
    this.scene.background = new Color(settings.floorColor);
    this.floor.material.color.set(settings.floorColor);
    this.floor.material.outputNode = world.art.output;
    this.floor.scale.setScalar(20);
    this.scene.add(this.floor, this.root);
    this.root.add(this.board);
    const bounds = puzzle.layout.bounds;
    this.board.position.set(-(bounds[0] + bounds[2]) / 2, 0, -(bounds[1] + bounds[3]) / 2);
    for (const child of world.scene.children) if (child instanceof Light) this.scene.add(child.clone());
    this.buildRooms(puzzle, settings);
    this.flow = new RescueFlowArt(this.art, puzzle);
    this.board.add(this.flow.root);
    this.finishes = rescueExits(puzzle.layout).map(exit => new RescueFinishArt(this.art, settings, puzzle.layout, exit));
    for (const finish of this.finishes) this.board.add(finish.root);
    this.hats = new RescueHatArt(this.art, settings, puzzle.actors);
    this.board.add(this.hats.root);
    for (const batch of this.batches) { batch.build(); this.scene.add(batch.mesh); }
    this.crowd = new RescueCrowd(settings, world.art.output, puzzle.actors);
    this.board.add(this.crowd.batch.root);
    this.pose(puzzle);
  }

  private buildRooms(puzzle: RescuePuzzle, settings: SceneSettings) {
    const d = puzzle.layout;
    const { solid: walls, shadow: shade } = rescueWallGeometry(rescueWallPaths(d, settings), settings.wallThickness, settings.wallHeight);
    const paint = this.art.clay.paint(settings.roughness);
    paint.color.set(settings.wallColor);
    this.board.add(this.art.clay.part(walls, paint));
    const shadows = this.art.shadows.part(shade);
    shadows.opacity = .3 * settings.shadowStrength; shadows.position.y = .01;
    this.board.add(shadows); this.geometries.push(walls, shade);
    for (const layout of d.wheels) {
      const gate = new RescueGateArt(this.art, settings, layout, false);
      this.wheels.push(gate); this.regions.push({ x: 0, y: 0, rx: 0, ry: 0 });
      this.board.add(gate.root);
    }
    for (const { room } of puzzle.woodenDoors) {
      const { passage, den } = d.rooms[room].woodenDoor!;
      const art = new RescueWoodenDoorArt(this.art, settings, passage[2] - passage[0] - settings.wallThickness);
      art.root.position.set((passage[0] + passage[2]) / 2, 0, den[3] + settings.wallThickness / 2 + .1);
      this.woodenDoors.push(art); this.board.add(art.root);
    }
    for (const door of puzzle.glassDoors) {
      const corridor = rescueGlassCorridor(d, d.rooms[door.room])!, across = door.ux ? 1 : 0;
      const art = new RescueGlassDoorArt(this.art, settings, corridor[across + 2] - corridor[across] - settings.wallThickness);
      art.root.position.set(door.ux ? door.x : (corridor[0] + corridor[2]) / 2, 0, door.ux ? (corridor[1] + corridor[3]) / 2 : door.z);
      if (door.ux) art.root.rotation.y = Math.PI / 2;
      this.glassDoors.push(art); this.board.add(art.root);
    }
  }

  frame(width: number, height: number, top: number, bottom: number, puzzle: RescuePuzzle) {
    this.width = width; this.height = height;
    const camera = this.world.camera;
    camera.updateMatrixWorld();
    const usable = Math.max(100, height - top - bottom);
    this.screenCenter.set(0, 1 - (top + usable / 2) / height * 2);
    this.ray.setFromCamera(this.screenCenter, camera);
    this.ray.ray.intersectPlane(this.ground, this.center);
    this.root.position.copy(this.center);
    const e = camera.matrixWorld.elements;
    this.root.rotation.y = Math.atan2(e[8], e[10]);
    const viewWidth = (camera.right - camera.left) / camera.zoom;
    const viewHeight = (camera.top - camera.bottom) / camera.zoom;
    const elevation = Math.max(.1, Math.abs(e[9]));
    const bounds = puzzle.layout.bounds;
    this.root.scale.setScalar(Math.min(viewWidth * .94 / (bounds[2] - bounds[0]),
      viewHeight * usable / height / ((bounds[3] - bounds[1]) * elevation + 1.2)));
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < this.wheels.length; i++) {
      const layout = puzzle.layout.wheels[i], region = this.regions[i];
      this.project(layout.center[0], layout.center[1]);
      region.x = this.projected.x; region.y = this.projected.y;
      this.project(layout.center[0] + layout.radius, layout.center[1]);
      region.rx = Math.abs(this.projected.x - region.x);
      this.project(layout.center[0], layout.center[1] + layout.radius);
      region.ry = Math.abs(this.projected.y - region.y) + region.rx * .13;
    }
  }

  private project(x: number, z: number) {
    this.projected.set(x, .45, z).applyMatrix4(this.board.matrixWorld).project(this.world.camera);
    this.projected.set((this.projected.x + 1) * this.width / 2, (1 - this.projected.y) * this.height / 2, 0);
  }

  /** The middle of the planks, for the countdown. */
  projectWoodenDoor(index: number, target: { x: number; y: number }) {
    const { x, z } = this.woodenDoors[index].root.position;
    this.projectPerson(x, z + .1, target, .74);
  }

  /** Screen box of a glass door, for tapping it. */
  glassRegion(index: number) {
    const { root, width } = this.glassDoors[index], { x, z } = root.position, a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    const dx = Math.cos(root.rotation.y) * width / 2, dz = Math.sin(root.rotation.y) * width / 2;
    this.projectPerson(x - dx, z - dz, a, 1.1); this.projectPerson(x + dx, z + dz, b, 0);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
  }

  projectPerson(x: number, z: number, target: { x: number; y: number }, height = 1.05) {
    this.projected.set(x, height, z).applyMatrix4(this.board.matrixWorld).project(this.world.camera);
    target.x = (this.projected.x + 1) * this.width / 2;
    target.y = (1 - this.projected.y) * this.height / 2;
  }

  /** The same plane-projected angle used by the campaign crank, in this board's coordinates. */
  pointerAngle(wheel: number, x: number, y: number) {
    this.pointer.set(0, .45, 0).applyMatrix4(this.board.matrixWorld);
    this.pointerPlane.constant = -this.pointer.y;
    this.screenCenter.set(x / this.width * 2 - 1, 1 - y / this.height * 2);
    this.ray.setFromCamera(this.screenCenter, this.world.camera);
    if (!this.ray.ray.intersectPlane(this.pointerPlane, this.pointer)) return undefined;
    this.board.worldToLocal(this.pointer);
    this.pointer.sub(this.wheels[wheel].root.position);
    if (Math.hypot(this.pointer.x, this.pointer.z) < .15) return undefined;
    return Math.atan2(this.pointer.x, -this.pointer.z);
  }

  pose(puzzle: RescuePuzzle) {
    for (let i = 0; i < this.wheels.length; i++) this.wheels[i].pose(puzzle.wheels[i].angle);
    this.crowd.pose(puzzle.actors);
    this.hats.pose(puzzle.actors);
    for (const finish of this.finishes) finish.pose(puzzle);
    for (let i = 0; i < this.woodenDoors.length; i++) this.woodenDoors[i].pose(puzzle.woodenDoors[i]);
    for (let i = 0; i < this.glassDoors.length; i++) this.glassDoors[i].pose(puzzle.glassDoors[i]);
    this.flow.pose(puzzle);
  }

  selectDoor(wheel: number) { this.flow.select(wheel); }

  render(renderer: WebGPURenderer) { renderer.render(this.scene, this.world.camera); }

  destroy() {
    this.crowd.destroy(); this.hats.destroy(); this.flow.destroy();
    for (const finish of this.finishes) finish.destroy();
    for (const wheel of this.wheels) wheel.destroy();
    for (const door of this.woodenDoors) door.destroy();
    for (const door of this.glassDoors) door.destroy();
    for (const geometry of this.geometries) geometry.dispose();
    for (const batch of this.batches) batch.dispose();
    this.floor.geometry.dispose(); this.floor.material.dispose();
    this.scene.clear();
  }
}
