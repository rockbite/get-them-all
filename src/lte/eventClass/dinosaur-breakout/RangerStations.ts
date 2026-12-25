import { Matrix4, Vector3, type Box3, type BufferGeometry, type Mesh, type Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { EventClassContext, EventClassScene } from '../EventClass';
import { DinosaurStreets } from './DinosaurStreets';

const fleet = ['RangerJeep', 'FieldPickup', 'Medical4x4', 'SafariTransport', 'RecoveryWrecker'] as const;
// Commuter bus coordinates. Its nose points down local -X and its parked center is left of the stop origin.
const parkedX = -.72;
const parked = new Matrix4().makeTranslation(parkedX, 0, 0);

type Clay = ReturnType<EventClassScene['clay']>;
interface Bay {
  slot: number;
  vehicle: Clay;
  stop: Object3D;
  bus: Object3D;
  hiddenArt: Object3D[];
  markerGeometry: BufferGeometry;
  originalBounds: Box3 | null;
}

/** The bus service owns its doors, manifest, tap area, and trip. The skin replaces its painted art. */
export class RangerStations {
  readonly ready: Promise<void>;
  readonly streets = new DinosaurStreets();
  private readonly bays: Bay[] = [];
  private disposed = false;

  constructor(private readonly ctx: EventClassContext) {
    this.ready = this.load();
  }

  private async load() {
    const { scene } = this.ctx;
    const bytes = this.ctx.asset('ranger-vehicles');
    const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
    try {
      if (this.disposed) return;
      file.scene.updateMatrixWorld(true);
      const motionGroups: Object3D[] = [];
      scene.root.parent?.traverse(object => {
        if (object.name === 'City bus') motionGroups.push(object);
      });
      const center = new Vector3(), position = new Vector3();
      scene.buildParts(() => {
        for (const [slot, name] of fleet.entries()) {
          if (!scene.stationCenter(slot, center)) continue;
          // Match the stop origin: a bus can already be away when a saved event opens.
          const bus = motionGroups.find(group => group.parent!.getWorldPosition(position).distanceToSquared(center) < .0001);
          const stop = bus?.parent;
          const marker = stop?.getObjectByName('Bus stop sign and bench') as Clay | undefined;
          if (!bus || !stop || !marker?.geometry) continue;
          const source = file.scene.getObjectByName(name) as Mesh | undefined;
          if (!source?.isMesh || !source.geometry.hasAttribute('color') || !source.geometry.hasAttribute('normal'))
            throw Error('Dinosaur Breakout requires a painted vehicle: ' + name);

          const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld).rotateY(-Math.PI / 2);
          geometry.computeBoundingBox();
          this.streets.addStation(stop, geometry.boundingBox!, parkedX, 18);
          const vehicle = scene.clay(geometry, scene.paint(.70));
          vehicle.name = name;
          vehicle.matrixAutoUpdate = false;
          // BusStop puts its ground decal first. Leave it in the original ground batch
          // and let the service keep driving the bus transform used by the ranger vehicle.
          const [road] = stop.children;
          const hiddenArt = [...stop.children.filter(part => part !== road && part !== bus), ...bus.children]
            .filter(part => part.visible);
          for (const part of hiddenArt) part.visible = false;
          this.bays.push({ slot, vehicle, bus, stop, hiddenArt,
            markerGeometry: marker.geometry, originalBounds: marker.geometry.boundingBox });
          // The host projects this box for the station badge even while the vehicle is away.
          const badge = geometry.boundingBox!.clone().applyMatrix4(parked);
          // The HUD adds its own offset. Anchor it over the roof, close to the tap target.
          badge.getCenter(position);
          position.y = badge.max.y;
          marker.geometry.boundingBox = badge.set(position, position);
        }
      });
      this.update();
    } finally {
      file.scene.traverse(object => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
      });
    }
  }

  update() {
    this.streets.refresh();
    const { stations } = this.ctx.read;
    for (const { slot, vehicle, bus, stop } of this.bays) {
      const locked = stations[slot].state === 'locked';
      vehicle.visible = locked || bus.visible;
      if (!vehicle.visible) continue;
      const source = locked ? stop : bus;
      source.updateWorldMatrix(true, false);
      vehicle.matrix.copy(source.matrixWorld);
      if (locked) vehicle.matrix.multiply(parked);
      vehicle.matrixWorldNeedsUpdate = true;
      vehicle.paint.color.setHex(locked ? 0xdcd9d2 : 0xffffff);
    }
  }

  dispose() {
    this.disposed = true;
    for (const bay of this.bays) {
      bay.vehicle.visible = false;
      for (const part of bay.hiddenArt) part.visible = true;
      bay.markerGeometry.boundingBox = bay.originalBounds;
    }
    this.bays.length = 0;
  }
}
