import { Box3, BufferAttribute, BufferGeometry, Group, MathUtils, Vector3, type Mesh } from 'three/webgpu';
import type { ClayPart } from '../batch/ClayBatch';
import { radialDecal } from '../batch/DecalBatch';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { ClayShapes } from '../arrivals/ClayShapes';
import { addTransferShelter } from './TransferShelter';
import { stationColors } from './stationColors';
import { jumbo, twinProp, type AircraftSpec } from './AircraftTypes';
import { aircraftShadow } from './AircraftShadow';
import { footprint } from './stationFootprint';
import { TransportStop } from './TransportStop';

const models = {
  Jumbo: new URL('../models/jumbo.glb', import.meta.url),
  TwinProp: new URL('../models/twin-prop.glb', import.meta.url),
};

export class AircraftStand extends TransportStop {
  readonly root = new Group();
  readonly ready: Promise<void>;
  readonly model;
  readonly markerBounds: Box3;
  private readonly body;
  private readonly doors: ClayPart[];
  private readonly stairs: ClayPart[];
  private readonly props: ClayPart[] = [];
  private readonly shelter?: ClayPart;
  private readonly taxiway;
  private readonly shadow;
  private disposed = false;

  constructor(private readonly art: SceneArt, private readonly spec: AircraftSpec) {
    super(0,-(spec.length+7),spec.exits.length);
    this.root.scale.setScalar(spec.scale);
    const paint = art.clay.paint(.34);
    // A faint stain on the apron that fades out towards the edge of the stand.
    const fade = Array.from({ length: 12 }, (_, i) => MathUtils.lerp(.32, 1, i / 11));
    this.model = art.shadows.part(radialDecal((spec.length+1.6)/2,(spec.span+1.0)/2,fade,t => 1-MathUtils.smoothstep(t,.32,1)));
    this.model.color.setHex(0x9d8569);
    this.model.opacity = .093;
    this.model.geometry.computeBoundingBox();
    this.markerBounds = new Box3(new Vector3(-.3,0,-.26),new Vector3(spec.doorX+.26,spec.sill+.52,.35));
    this.model.position.y = .008;
    this.model.name = spec.name;
    this.vehicle.name = spec === jumbo ? 'Double-deck jumbo' : 'Twin-prop commuter';
    // Every part is empty until the model arrives.
    this.body = art.clay.part(new BufferGeometry(),paint);
    this.doors = spec.exits.map(() => art.clay.part(new BufferGeometry(), paint));
    this.stairs = spec.exits.map(() => art.clay.part(new BufferGeometry(), paint));
    for (const [x,y,z] of spec.propellers) {
      const prop = art.clay.part(new BufferGeometry(),paint);
      prop.position.set(x,y,z);
      this.props.push(prop);
      this.vehicle.add(prop);
    }
    // A feathered taxiway, like the bus road: it runs in from behind the tail and ends just past the nose.
    const reach = spec.length*1.5+8;
    this.taxiway = footprint(art.ground,-reach,0,reach+spec.length/2+.9,spec.taxiway,.5);
    this.taxiway.color.setHex(0x9d9892);
    this.taxiway.opacity = .26;
    this.taxiway.position.y = .003;
    // Empty until the airframe arrives, like the parts it is baked from.
    this.shadow = art.shadows.part(new BufferGeometry(),2);
    this.shadow.color.setHex(0x715c47);
    this.shadow.position.y = .016;
    this.vehicle.add(this.body,...this.doors,...this.stairs,this.shadow);
    this.root.add(this.taxiway,this.model,this.vehicle);
    if (spec === twinProp) {
      const shapes = new ClayShapes();
      addTransferShelter(shapes, twinProp.transfer, stationColors[twinProp.palette]);
      this.shelter = art.clay.part(shapes.bake(), paint);
      this.root.add(this.shelter);
    }
    this.setBoarding(0);
    this.ready = typeof window !== 'undefined' ? this.loadModel() : Promise.resolve();
  }

  /** The airframe, cabin door and propeller are modelled in Blender. See assets/source/aircraft. */
  private async loadModel() {
    const model = this.spec.model as keyof typeof models;
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const { scene } = await new GLTFLoader().loadAsync(models[model].href);
      const parts: [string, ClayPart[]][] = [['Airframe',[this.body]],['Door',[this.doors[0]]],['Stairs',[this.stairs[0]]],['Propeller',this.props]];
      if (this.spec === jumbo) parts.push(['AftDoor', [this.doors[1]]], ['AftStairs', [this.stairs[1]]]);
      for (const [suffix, users] of parts) {
        if (!users.length) continue;
        const name = model+suffix;
        const source = scene.getObjectByName(name) as Mesh;
        const geometry = source.geometry;
        for (const material of new Set([source.material].flat())) material.dispose();
        if (this.disposed) { geometry.dispose(); continue; }
        // The GLB stores normalized 16-bit positions. Convert once to the units used by the stairs and shadow.
        const pos = geometry.getAttribute('position');
        const decoded = new BufferAttribute(new Float32Array(pos.count * 3), 3);
        for (let i = 0; i < pos.count; i++) decoded.setXYZ(i,
          pos.getX(i)*source.scale.x, pos.getY(i)*source.scale.y, pos.getZ(i)*source.scale.z);
        geometry.setAttribute('position',decoded);
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        users[0].geometry.dispose();
        for (const user of users) {
          user.geometry = geometry;
          user.name = name;
        }
      }
    } catch (error) {
      if (!this.disposed) console.warn(`The ${this.spec.name} model did not load.`,error);
      return;
    }
    if (this.disposed) return;
    // The airframe and its shadow join the shared draws now that they have arrived.
    const { shade, extent } = aircraftShadow(this.body.geometry,this.spec);
    this.art.shadows.map(this.shadow,shade,extent);
    this.art.clay.build();
    this.art.shadows.build();
  }

  protected setBoarding(open: number) {
    const spec = this.spec;
    const hinge = spec.doorWidth*.5, angle=open*Math.PI*.87;
    for (const [i, exit] of spec.exits.entries()) {
      const door = this.doors[i], stair = this.stairs[i];
      door.rotation.y = angle;
      door.position.set(exit.doorX + hinge * (1 - Math.cos(angle)), exit.sill, exit.halfWidth + .025 + hinge * Math.sin(angle));
      stair.position.set(exit.doorX, 0, exit.halfWidth);
      if (spec === jumbo) {
        stair.visible = open > 0;
        stair.position.z += (1 - open) * 1.65;
      } else {
        // The commuter carries its own folding stairs, hinged at the threshold.
        stair.rotation.x = -(1 - open) * Math.PI * .77;
        stair.position.y = exit.sill * (1 - Math.cos(stair.rotation.x));
        stair.position.z -= exit.sill * Math.sin(stair.rotation.x);
        stair.visible = open > .18;
      }
    }
  }

  override tick(dt: number, waiting: number, interval: number) {
    super.tick(dt,waiting,interval);
    if (!this.vehicle.visible) return;
    const rolling = this.phase === 'arriving' || this.phase === 'departing';
    for (const prop of this.props) prop.rotation.x += dt*(rolling ? 31 : 8);
  }

  apply(settings: SceneSettings) {
    this.shadow.opacity = .68*settings.shadowStrength;
  }

  dispose() {
    this.disposed = true;
    for (const mesh of [this.model,this.body,...this.doors,...this.stairs]) mesh.geometry.dispose();
    this.props[0]?.geometry.dispose();
    this.shelter?.geometry.dispose();
    this.shadow.dispose();
    this.taxiway.dispose();
  }
}
