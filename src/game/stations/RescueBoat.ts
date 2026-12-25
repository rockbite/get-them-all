import { BufferGeometry, Group, Object3D, type Mesh } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import { ferry } from './StationLayout';
import { footprint } from './stationFootprint';
import { TransportStop } from './TransportStop';

const modelUrl = new URL('../models/rescue-boat.glb', import.meta.url);
let sharedHull: Promise<BufferGeometry> | undefined;
async function loadHull() {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { scene } = await new GLTFLoader().loadAsync(modelUrl.href);
  const mesh = scene.getObjectByName('RescueBoat') as Mesh;
  for (const material of [mesh.material].flat()) material.dispose();
  return mesh.geometry;
}

const landingDeckY = -.205;

function pontoon() {
  const s = new ClayShapes();
  const x = ferry.parkedX + ferry.gangwayX;
  // The deck and its mooring posts stay together when the pontoon lifts off its supports.
  s.box(0xe4d7c2, x,-.53,-1.59,1.63,.52,1.4,.07);
  s.box(0xf2e7d7, x,landingDeckY - .045,-1.59,1.67,.09,1.43,.045);
  for (const side of [-1,1]) {
    s.cylinder(0x737e79,x+side*.68,-.121,-1.25,.072,.095,.15,0,10);
    s.cylinder(0x99aaa7,x+side*.68,-.039,-1.25,.106,.106,.038,0,10);
  }
  return s.bake();
}
function ramp() {
  const s = new ClayShapes();
  s.box(0xf5e8d6, 0, -0.025, -0.54, ferry.plankWidth, 0.075, 1.08, 0.032);
  return s.bake();
}

export class RescueBoat extends TransportStop {
  readonly root = new Group();
  // The rescue crew rides with the boat through unloading and the return trip.
  readonly seats = [[-.05, .10, .09], [.055, .88, -.12], [-.025, 1.65, .16]].map(([x,z,yaw]) => {
    const seat = new Object3D();
    seat.position.set(ferry.gangwayX + x, .216, z);
    seat.rotation.y = yaw;
    seat.scale.setScalar(1.08);
    return seat;
  });
  readonly model;
  readonly ready: Promise<void>;
  private readonly hull;
  private readonly ramp;
  private readonly paint;
  private readonly wash;
  private readonly hullShadow;
  private disposed = false;

  constructor(art: SceneArt, paint: string) {
    super(ferry.parkedX, 0, 1);
    this.paint = art.clay.paint(0.64, true);
    this.paint.wall.set(paint);
    this.model = art.clay.part(pontoon(), this.paint);
    this.model.geometry.computeBoundingBox();
    this.hull = art.clay.part(new BufferGeometry(), this.paint);
    this.hull.position.x = ferry.gangwayX;
    this.ramp = art.clay.part(ramp(), this.paint);
    this.ramp.position.set(ferry.gangwayX, ferry.deckY, ferry.hingeZ);
    this.wash = footprint(art.shadows, 0, 0, 1.65, 0.72, 0.38);
    this.wash.rotation.y = Math.PI / 2;
    this.wash.position.set(ferry.gangwayX, 0, -.72);
    this.wash.position.y = 0.013;
    this.wash.color.setHex(0xddffff);
    this.hullShadow = footprint(art.shadows, 0, 0, 1.65, 1.52, .40);
    this.hullShadow.position.set(ferry.gangwayX + .12, .012, .10);
    this.hullShadow.rotation.y = -Math.PI / 2;
    this.hullShadow.color.setHex(0x174865);
    this.vehicle.add(this.hullShadow, this.wash, this.hull, this.ramp, ...this.seats);
    this.root.add(this.model, this.vehicle);
    this.setBoarding(0);
    this.ready = typeof window === 'undefined' ? Promise.resolve() : this.attachHull();
  }

  private async attachHull() {
    const geometry = await (sharedHull ??= loadHull().catch((error) => {
      sharedHull = undefined;
      throw error;
    }));
    if (this.disposed) return;
    this.hull.geometry.dispose();
    this.hull.geometry = geometry;
  }

  protected setTravel(distance: number) {
    super.setTravel(distance);
    this.vehicle.position.z = 9 * distance;
    this.wash.opacity = 0.28 * Math.sin(distance * Math.PI);
  }
  setWaterHeight(y: number, landingFreeboard = .25) {
    this.vehicle.position.y = y;
    // Rest on the quay at low tide, then float at the height of the open gangway's tip.
    this.model.position.y = Math.max(0, y + landingFreeboard - landingDeckY);
  }
  protected setBoarding(open: number) {
    this.ramp.rotation.x = 1.42 * (1 - open) - 0.222 * open;
  }
  apply(settings: SceneSettings) {
    this.paint.roughness = settings.roughness;
    this.hullShadow.opacity = .38 * settings.shadowStrength;
  }
  show(open: boolean) {
    super.show(open);
    this.paint.color.setHex(open ? 0xffffff : 0xc5c4be);
  }
  dispose() {
    this.disposed = true;
    this.model.geometry.dispose();
    this.ramp.geometry.dispose();
    this.wash.dispose();
    this.hullShadow.dispose();
    if (!this.hull.geometry.hasAttribute('position')) this.hull.geometry.dispose();
  }
}
