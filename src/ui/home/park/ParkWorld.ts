import { Color, DirectionalLight, HemisphereLight, Scene, SRGBColorSpace, TSL, type WebGPURenderer } from 'three/webgpu';
import { artBatches, createSceneArt } from '../../../game/batch/SceneArt';
import { parkAttraction, parkAttractions, parkLayout } from '../../../game/park/ParkCatalog';
import { parkQueuePoint } from '../../../game/park/ParkQueueLayout';
import type { ParkSimulation } from '../../../game/park/ParkSimulation';
import type { ParkGate } from '../../../game/park/ParkGate';
import type { SceneSettings } from '../../../game/settings';
import { ParkAttractions } from './ParkAttractions';
import { ParkCamera, type ParkGroundPoint, type ParkScreenPoint } from './ParkCamera';
import { ParkCrowd } from './ParkCrowd';
import { ParkContactShadows, ParkMaterials } from './ParkGeometry';
import { ParkGround } from './ParkGround';
import { ParkGateArt } from './ParkGateArt';

export type ParkHit = { kind: 'gate' } | { kind: 'attraction'; id: number };

/** One retained Three scene. The existing application owns its frame and the single Pixi HUD pass. */
export class ParkWorld {
  readonly scene = new Scene();
  /** Construction beats for sound and haptics. */
  onLand?: (index: number, total: number, radius: number) => void;
  onUnlock?: () => void;
  onFinish?: (id: number) => void;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  readonly view = new ParkCamera();
  private readonly materials = new ParkMaterials(TSL.workingToColorSpace(TSL.output, SRGBColorSpace));
  private readonly art = createSceneArt(this.materials.output);
  private readonly batches = artBatches(this.art);
  private readonly attractions: ParkAttractions;
  private readonly crowd: ParkCrowd;
  private readonly ground: ParkGround;
  private readonly gateArt: ParkGateArt;
  private readonly shadows = new ParkContactShadows(this.materials.output);
  private readonly shadowMeshes;
  private readonly point = { x: 0, z: 0 };
  private frames = 0;
  private lastCalls = 0;
  private population = -1;

  constructor(settings: SceneSettings, private readonly gate: ParkGate) {
    this.scene.background = new Color(settings.floorColor);
    const fill = new HemisphereLight(0xfffdfa, 0xfff7f0, 3.23 - .58 * settings.contrast);
    const key = new DirectionalLight(0xfffaf3, .78 * settings.contrast);
    const azimuth = settings.lightAngle * Math.PI / 180;
    key.position.set(-Math.cos(azimuth), 1.55, -Math.sin(azimuth));
    this.scene.add(fill, key);
    this.attractions = new ParkAttractions(this.materials);
    this.attractions.onLand = landing => {
      if (!this.calm.matches) this.view.bump(.006 + Math.min(.02, landing.radius * .009));
      this.onLand?.(landing.index, landing.total, landing.radius);
    };
    this.attractions.onUnlock = () => { if (!this.calm.matches) this.view.bump(.02); this.onUnlock?.(); };
    this.attractions.onFinish = id => { if (!this.calm.matches) this.view.bump(.035); this.onFinish?.(id); };
    this.crowd = new ParkCrowd(settings, this.materials.output);
    this.ground = new ParkGround(this.art, settings);
    this.gateArt = new ParkGateArt(gate, this.art);
    this.shadowMeshes = parkAttractions.map(a => this.shadows.make(a.footprint.width, a.footprint.depth, a.position.x, a.position.z));
    for (const mesh of this.shadowMeshes) this.scene.add(mesh);
    this.scene.add(this.ground.root, this.gateArt.root, this.attractions.root, this.crowd.root);
    for (const batch of this.batches) { batch.build(); this.scene.add(batch.mesh); }
    this.view.resize(390, 844, 65, 680);
  }

  get camera() { return this.view.camera; }
  get busy() { return this.attractions.busy; }
  get lockFalling() { return this.attractions.lockFalling; }
  resize(width: number, height: number, contentTop: number, contentBottom: number) {
    this.view.resize(width, height, contentTop, contentBottom);
  }

  update(dt: number, sim: ParkSimulation) {
    if (this.population !== sim.visitors.length) {
      this.population = sim.visitors.length;
      parkQueuePoint(parkAttractions[0], Math.max(0, this.population - 1), this.point);
      this.view.setQueueEnd(this.point.z + 2);
    }
    this.view.update(dt);
    this.ground.update(sim);
    this.gateArt.update();
    this.attractions.update(dt, sim.rides, this.view, sim.visitors);
    this.crowd.update(dt, sim.visitors, this.view);
    const b = this.view.bounds;
    for (let i = 0; i < this.shadowMeshes.length; i++) {
      const a = parkAttractions[i];
      this.shadowMeshes[i].visible = this.attractions.available(a.id) && a.position.z + a.footprint.depth > b.minZ && a.position.z - a.footprint.depth < b.maxZ;
    }
  }

  render(renderer: WebGPURenderer) {
    renderer.render(this.scene, this.camera);
    if (import.meta.env.DEV) { this.frames++; this.lastCalls = renderer.info.render.drawCalls; }
    return true;
  }
  setProgress(counts: readonly number[], revealNext = false) {
    this.attractions.setProgress(counts, revealNext);
    let end = 0;
    for (const a of parkAttractions) if (this.attractions.available(a.id)) end = Math.min(end, a.position.z - a.footprint.depth / 2);
    this.view.setParkEnd(end - 2);
  }
  /** Returns how long the part takes to build itself. */
  animatePart(id: number, completed: number) {
    this.closeUp(id);
    return this.attractions.animatePart(id, completed);
  }
  closeUp(id: number) {
    const a = parkAttraction(id);
    this.view.closeUp(a.position.x, a.position.z, a.footprint.width, a.footprint.depth, this.attractions.height(id));
  }
  endCloseUp() { this.view.release(); }
  confetti(x: number, y: number, z: number, count: number, power: number) { this.attractions.puffs.confetti(x, y, z, count, power); }
  pan(dx: number, dy: number) { this.view.pan(dx, dy); }
  zoom(factor: number, x?: number, y?: number) { this.view.zoom(factor, x, y); }
  focusAttraction(id: number) { this.closeUp(id); }
  focusGate() { this.view.focus(2.8, parkLayout.gate.z); }
  focusArrivals() { this.view.focus(parkLayout.start.x, parkLayout.start.z + 1.5); }
  screenToGround(x: number, y: number, out: ParkGroundPoint) { return this.view.screenToGround(x, y, out); }
  project(x: number, y: number, z: number, out: ParkScreenPoint) { return this.view.project(x, y, z, out); }

  hit(x: number, y: number): ParkHit | null {
    if (this.view.screenToPlane(x, y, this.gate.door.height, this.point)
      && Math.hypot(this.point.x - parkLayout.gate.x, this.point.z - parkLayout.gate.z) <= this.gate.door.radius)
      return { kind: 'gate' };
    if (!this.screenToGround(x, y, this.point)) return null;
    for (let i = parkAttractions.length - 1; i >= 0; i--) {
      const a = parkAttractions[i];
      if (!this.attractions.available(a.id)) continue;
      if (Math.abs(this.point.x - a.position.x) < a.footprint.width / 2 + .25
        && Math.abs(this.point.z - a.position.z) < a.footprint.depth / 2 + .25) return { kind: 'attraction', id: a.id };
    }
    return null;
  }

  /** Match the original crank's top-plane picking, angular sign and hub dead zone. */
  gatePointerAngle(x: number, y: number) {
    if (!this.view.screenToPlane(x, y, this.gate.door.height, this.point)) return undefined;
    const dx = this.point.x - parkLayout.gate.x, dz = this.point.z - parkLayout.gate.z;
    return Math.hypot(dx, dz) < .15 ? undefined : Math.atan2(dx, dz);
  }

  inspect() { return { camera: this.view.inspect(), visiblePeople: this.crowd.visibleCount,
    busy: this.busy, attractions: this.attractions.inspect(), scenePasses: 1, lastSceneDraws: this.lastCalls, renderedFrames: this.frames }; }

  destroy() {
    this.crowd.destroy(); this.attractions.destroy(); this.ground.destroy(); this.gateArt.destroy();
    this.shadows.dispose(); this.materials.dispose();
    for (const batch of this.batches) batch.dispose();
    this.scene.clear();
  }
}
