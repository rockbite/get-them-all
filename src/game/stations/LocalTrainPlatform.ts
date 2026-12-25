import { Box3, Group, Vector3 } from 'three/webgpu';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { coachDoorGeometry, localPlatformGeometry, localTrainGeometry } from './LocalTrainGeometry';
import { localTrain } from './StationLayout';
import { footprint } from './stationFootprint';
import { TransportStop } from './TransportStop';

export class LocalTrainPlatform extends TransportStop {
  readonly root = new Group();
  private readonly paint;
  readonly model;
  readonly markerBounds = new Box3(new Vector3(localTrain.bufferX-.12,0,-.7),new Vector3(localTrain.bufferX+.21,.55,.7));
  private readonly train;
  private readonly doorGeometry = coachDoorGeometry();
  private readonly doors;
  private readonly shadow;
  private readonly platformShadow;

  constructor(art: SceneArt) {
    super(0,localTrain.approach,localTrain.doors.length);
    this.paint = art.clay.paint(.90, true);
    this.model = art.clay.part(localPlatformGeometry(),this.paint);
    this.train = art.clay.part(localTrainGeometry(),this.paint);
    this.doors = localTrain.doors.map(() => art.clay.part(this.doorGeometry,this.paint));
    this.shadow = footprint(art.shadows,-4.82,0,7.15,1.07,.27);
    this.platformShadow = footprint(art.shadows,-4.85,1.18,4.05,1.10,.20);
    this.vehicle.name='Local locomotive and coach';
    this.model.name='Local train platform';
    this.model.geometry.computeBoundingBox();
    this.shadow.position.y=this.platformShadow.position.y=.012;
    // The leaf and its glazing slide inboard of the coach wall (inner face at .511).
    for (const door of this.doors) door.position.z = .466;
    this.setBoarding(0);
    this.vehicle.add(this.train,...this.doors,this.shadow);
    this.root.add(this.model,this.platformShadow,this.vehicle);
  }

  protected setBoarding(open: number) {
    for (const [i, x] of localTrain.doors.entries()) {
      this.doors[i].position.x = x + (i === 0 ? 1 : -1) * open * (localTrain.doorWidth + .025);
    }
  }

  apply(settings: SceneSettings) {
    this.paint.wall.set(settings.wallColor);
    this.shadow.opacity=.38*settings.shadowStrength;
    this.platformShadow.opacity=.22*settings.shadowStrength;
  }

  dispose() {
    this.model.geometry.dispose();
    this.train.geometry.dispose();
    this.doorGeometry.dispose();
    this.shadow.dispose();
    this.platformShadow.dispose();
  }
}
