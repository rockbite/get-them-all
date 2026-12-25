import { Color, DirectionalLight, HemisphereLight, Scene, SRGBColorSpace, TSL, type WebGPURenderer } from 'three/webgpu';
import { parkAttraction, parkAttractions, parkLayout } from '../../../game/park/ParkCatalog';
import type { ParkSimulation } from '../../../game/park/ParkSimulation';
import type { ParkGate } from '../../../game/park/ParkGate';
import type { SceneSettings } from '../../../game/settings';
import { ParkAttractions } from './ParkAttractions';
import { ParkCamera, type ParkGroundPoint, type ParkScreenPoint } from './ParkCamera';
import { ParkCrowd } from './ParkCrowd';
import { ParkContactShadows, ParkMaterials } from './ParkGeometry';
import { ParkGround } from './ParkGround';
import { ParkGateArt } from './ParkGateArt';
import { ParkHappinessFx } from './ParkHappinessFx';

export type ParkHit = { kind: 'gate' } | { kind: 'attraction'; id: number };

/** One retained Three scene. The existing application owns its frame and the single Pixi HUD pass. */
export class ParkWorld {
  readonly scene = new Scene();
  readonly view = new ParkCamera();
  private readonly materials = new ParkMaterials(TSL.workingToColorSpace(TSL.output, SRGBColorSpace));
  private readonly attractions: ParkAttractions;
  private readonly crowd: ParkCrowd;
  private readonly ground: ParkGround;
  private readonly gateArt: ParkGateArt;
  private readonly fx: ParkHappinessFx;
  private readonly shadows = new ParkContactShadows(this.materials.output);
  private readonly shadowMeshes;
  private readonly point = { x: 0, z: 0 };
  private frames = 0;
  private lastCalls = 0;

  constructor(settings: SceneSettings, private readonly gate: ParkGate) {
    this.scene.background = new Color(0xffffff);
    const fill = new HemisphereLight(0xfffdfa, 0xe5c7a4, 1.45);
    const key = new DirectionalLight(0xfffaf3, 1.65);
    key.position.set(-5, 9, 5);
    this.scene.add(fill, key);
    this.attractions = new ParkAttractions(this.materials);
    this.crowd = new ParkCrowd(settings, this.materials.output);
    this.ground = new ParkGround(this.materials);
    this.gateArt = new ParkGateArt(gate, this.materials.output);
    this.fx = new ParkHappinessFx(this.materials.output);
    this.shadowMeshes = parkAttractions.map(a => this.shadows.make(a.footprint.width, a.footprint.depth, a.position.x, a.position.z));
    for (const mesh of this.shadowMeshes) this.scene.add(mesh);
    this.scene.add(this.ground.root, this.gateArt.root, this.attractions.root, this.crowd.root, this.fx.mesh);
    this.view.resize(390, 844, 65, 680);
  }

  get camera() { return this.view.camera; }
  get busy() { return this.attractions.busy; }
  resize(width: number, height: number, contentTop: number, contentBottom: number) {
    this.view.resize(width, height, contentTop, contentBottom);
  }

  update(dt: number, sim: ParkSimulation) {
    this.view.update(dt);
    this.ground.update(sim);
    this.gateArt.update();
    this.attractions.update(dt, sim.rides, this.view);
    this.crowd.update(dt, sim.visitors, this.view);
    this.fx.update(dt, this.view);
    const b = this.view.bounds;
    for (let i = 0; i < this.shadowMeshes.length; i++) {
      const a = parkAttractions[i];
      this.shadowMeshes[i].visible = a.position.z + a.footprint.depth > b.minZ && a.position.z - a.footprint.depth < b.maxZ;
    }
  }

  render(renderer: WebGPURenderer) {
    renderer.render(this.scene, this.camera);
    if (import.meta.env.DEV) { this.frames++; this.lastCalls = renderer.info.render.drawCalls; }
    return true;
  }
  reward(id: number) { this.fx.emit(id); }
  animateUnlock(id: number) { this.attractions.animateUnlock(id); this.focusAttraction(id); }
  pan(dx: number, dy: number) { this.view.pan(dx, dy); }
  zoom(factor: number, x?: number, y?: number) { this.view.zoom(factor, x, y); }
  focusAttraction(id: number) { const a = parkAttraction(id); this.view.focus(id === 1 ? .3 : -.5, a.position.z); }
  focusGate() { this.view.focus(2.8, parkLayout.gate.z); }
  screenToGround(x: number, y: number, out: ParkGroundPoint) { return this.view.screenToGround(x, y, out); }
  project(x: number, y: number, z: number, out: ParkScreenPoint) { return this.view.project(x, y, z, out); }

  hit(x: number, y: number): ParkHit | null {
    if (this.view.screenToPlane(x, y, this.gate.door.height, this.point)
      && Math.hypot(this.point.x - parkLayout.gate.x, this.point.z - parkLayout.gate.z) <= this.gate.door.radius)
      return { kind: 'gate' };
    if (!this.screenToGround(x, y, this.point)) return null;
    for (let i = parkAttractions.length - 1; i >= 0; i--) {
      const a = parkAttractions[i];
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
    busy: this.busy, scenePasses: 1, lastSceneDraws: this.lastCalls, renderedFrames: this.frames }; }

  destroy() {
    this.crowd.destroy(); this.attractions.destroy(); this.ground.destroy(); this.gateArt.destroy();
    this.fx.destroy(); this.shadows.dispose(); this.materials.dispose(); this.scene.clear();
  }
}
