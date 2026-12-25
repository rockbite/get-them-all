import { Box3, Group, Mesh, MeshStandardNodeMaterial, TSL, Vector3 } from 'three/webgpu';
import { ClayBatch } from '../batch/ClayBatch';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { platformGeometry, slidingLeafGeometry, trainGeometry } from './CommuterGeometry';
import { train } from './StationLayout';
import { footprint, footprintMesh } from './stationFootprint';
import { stationWallPaint } from './stationWallPaint';
import { TransportStop } from './TransportStop';

export class CommuterPlatform extends TransportStop {
  readonly root = new Group();
  private readonly wall = stationWallPaint();
  // The grained concrete and the car clipped at the portal each have their own shader.
  private readonly concrete = new MeshStandardNodeMaterial({ vertexColors: true, roughness: .96 });
  private readonly car: ClayBatch;
  private readonly paint;
  readonly model = new Mesh(platformGeometry(), this.concrete);
  // Anchor the upgrade badge over the fixed tunnel mouth at every stage of the outing.
  readonly markerBounds = new Box3(new Vector3(train.portalX - 1.03, 0, -1.19), new Vector3(train.portalX, 3.00, 1.19));
  private readonly body;
  private readonly leafGeometry = slidingLeafGeometry();
  private readonly leaves;
  private readonly carShadow = footprintMesh(-2.13, .02, 4.00, .88, .18);
  private readonly platformShadow;

  constructor(art: SceneArt) {
    super(train.parkedX, train.travel, train.doors.length);
    this.concrete.outputNode = this.carShadow.material.outputNode = art.output;
    // Clip every moving piece at the recessed portal, including the independently sliding leaves.
    const alongTrack = TSL.mat4(TSL.objectWorldMatrix(this.root)).mul(TSL.vec4(1, 0, 0, 0)).xyz;
    const trackX = TSL.positionWorld.sub(TSL.objectPosition(this.root)).dot(alongTrack);
    const pastPortal = trackX.greaterThan(train.portalX - .59);
    // The body and its four leaves are one draw.
    this.car = new ClayBatch(art.output, 1 + 2 * train.doors.length, (paint, { base, position, normal }) => {
      paint.maskNode = pastPortal;
      // Shade the length still under the arch. The band of shade stays at the portal as the car moves.
      const daylight = trackX.smoothstep(train.portalX - .28, train.portalX + .64);
      const groundLight = position.y.smoothstep(.16, .75).mul(.19).add(.81);
      const nearestDoor = position.x.sub(train.doors[0]).abs().min(position.x.sub(train.doors[1]).abs());
      const insideDoor = nearestDoor.smoothstep(.41, .54).oneMinus()
        .mul(position.z.smoothstep(-.35, .58).oneMinus())
        .mul(position.y.smoothstep(1.9, 2.14).oneMinus());
      paint.aoNode = daylight.mul(.68).add(.32).mul(groundLight).mul(insideDoor.mul(.66).oneMinus());
      // A soft sky reflection follows the charcoal glazing, including the panes in the moving doors.
      const glazing = TSL.vertexColor().r.smoothstep(.11, .21).oneMinus();
      const sky = position.y.mul(.7).add(position.z.mul(.32)).smoothstep(.42,1.30);
      const paintLight = normal.y.mul(.11).add(.92);
      paint.colorNode = base.mul(paintLight).mul(TSL.mix(1, sky.mul(.71).add(.68), glazing));
    });
    this.paint = this.car.paint(.90);
    this.body = this.car.part(trainGeometry(), this.paint);
    this.leaves = train.doors.flatMap(() => [this.car.part(this.leafGeometry, this.paint), this.car.part(this.leafGeometry, this.paint)]);
    this.car.build();
    this.platformShadow = footprint(art.shadows, -1.85, 1.02, 3.43, .68, .19);
    const concreteGrain = TSL.mx_noise_float(TSL.positionLocal.mul(25)).mul(.042).add(.995);
    this.concrete.colorNode = this.wall.node.mul(concreteGrain);
    this.model.name = 'Commuter platform and tunnel';
    this.model.geometry.computeBoundingBox();
    this.vehicle.name = 'Shinkansen';
    this.carShadow.position.y = .006;
    this.carShadow.material.color.setHex(0x605449);
    this.carShadow.material.maskNode = pastPortal;
    this.platformShadow.position.y = .009;
    for (const leaf of this.leaves) leaf.position.z = train.halfWidth - .104;
    this.setBoarding(0);
    this.vehicle.add(this.body, ...this.leaves, this.carShadow);
    this.root.add(this.platformShadow, this.model, this.vehicle, this.car.mesh);
  }

  protected setBoarding(open: number) {
    const distance = train.doorWidth * (.25 + .53 * open);
    for (const [i, x] of train.doors.entries()) {
      this.leaves[2*i].position.x = x - distance;
      this.leaves[2*i + 1].position.x = x + distance;
    }
  }

  apply(settings: SceneSettings) {
    this.wall.color.set(settings.wallColor);
    this.concrete.roughness = this.paint.roughness = Math.max(.90, settings.roughness);
    this.carShadow.material.opacity = .38 * settings.shadowStrength;
    this.platformShadow.opacity = .24 * settings.shadowStrength;
  }

  show(open: boolean) {
    super.show(open);
    this.concrete.color.setHex(open ? 0xffffff : 0xe3dfd9);
  }

  dispose() {
    this.concrete.dispose();
    this.car.dispose();
    this.model.geometry.dispose();
    this.body.geometry.dispose();
    this.leafGeometry.dispose();
    this.carShadow.dispose();
    this.platformShadow.dispose();
  }
}
