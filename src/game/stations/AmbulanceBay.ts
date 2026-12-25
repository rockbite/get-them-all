import { BufferAttribute, Group, type BufferGeometry } from 'three/webgpu';
import type { ClayPart } from '../batch/ClayBatch';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { ambulance } from './StationLayout';
import { ambulanceBody, ambulanceDoor, ambulanceLanding } from './AmbulanceGeometry';
import { footprint } from './stationFootprint';
import { TransportStop } from './TransportStop';

/** The same leaf for the other side. Baked, because a batch part's transform cannot flip its winding. */
function mirrorZ(geometry: BufferGeometry) {
  const mirrored = geometry.clone().scale(1, 1, -1);
  const source = mirrored.index, count = source?.count ?? mirrored.getAttribute('position').count;
  const flipped = new Uint32Array(count);
  for (let i = 0; i < count; i += 3) {
    flipped[i] = source ? source.getX(i) : i;
    flipped[i + 1] = source ? source.getX(i + 2) : i + 2;
    flipped[i + 2] = source ? source.getX(i + 1) : i + 1;
  }
  mirrored.setIndex(new BufferAttribute(flipped, 1));
  return mirrored;
}

export class AmbulanceBay extends TransportStop {
  readonly root = new Group();
  private readonly paint;
  readonly model;
  private readonly van;
  private readonly leaves = ambulanceDoor();
  private readonly mirroredLeaves = mirrorZ(this.leaves);
  private readonly doors: ClayPart[] = [];
  private readonly road;
  private readonly shadow;

  constructor(art: SceneArt) {
    super(0,-ambulance.travel,2);
    this.paint = art.clay.paint(.87, true);
    this.model = art.clay.part(ambulanceLanding(),this.paint);
    this.van = art.clay.part(ambulanceBody(),this.paint);
    this.road = footprint(art.ground,-ambulance.travel-2,0,ambulance.travel+3.10,2.17,.67);
    this.shadow = footprint(art.shadows,-1.18,.04,2.55,1.07,.33);
    this.model.name='Ambulance landing';
    this.model.geometry.computeBoundingBox();
    this.vehicle.name='Rescue ambulance';
    this.road.position.y=.003;
    this.road.color.setHex(0xa2988b);
    this.road.opacity=.23;
    this.shadow.position.y=.013;
    for (const side of [-1,1]) {
      const door=art.clay.part(side<0 ? this.mirroredLeaves : this.leaves,this.paint);
      door.userData.side=side;
      door.position.set(ambulance.rear+.016,0,side*.516);
      this.doors.push(door);
      this.vehicle.add(door);
    }
    this.vehicle.add(this.van,this.shadow);
    this.root.add(this.road,this.model,this.vehicle);
  }

  protected setBoarding(open: number) {
    for (const door of this.doors) door.rotation.y=-door.userData.side*open*Math.PI*.56;
  }

  apply(settings: SceneSettings) {
    this.paint.wall.set(settings.wallColor);
    this.shadow.opacity=.38*settings.shadowStrength;
  }

  dispose() {
    this.model.geometry.dispose();
    this.van.geometry.dispose();
    this.leaves.dispose();
    this.mirroredLeaves.dispose();
    this.road.dispose();
    this.shadow.dispose();
  }
}
