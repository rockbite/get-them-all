import { Group } from 'three/webgpu';
import { footprint } from './stationFootprint';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { bus } from './StationLayout';
import { doorLeafGeometry, stopGeometry, vehicleGeometry } from './BusGeometry';

import { TransportStop } from './TransportStop';
export class BusStop extends TransportStop {
  readonly root = new Group();
  private readonly paint;
  readonly model;
  private readonly body;
  private readonly hinges: Group[] = [];
  private readonly leafGeometry = doorLeafGeometry();
  private readonly road;
  private readonly shadow;
  private readonly benchShadow;
  constructor(art: SceneArt) {
    super(bus.parkedX, -bus.travel, bus.doorXs.length * bus.doorSides.length);
    this.paint = art.clay.paint(.96, true);
    this.model = art.clay.part(stopGeometry(), this.paint);
    this.body = art.clay.part(vehicleGeometry(), this.paint);
    // A flat feathered strip with a rounded end. It never continues across the plaza.
    this.road = footprint(art.ground, -bus.travel - 3, 0, bus.travel + 4.1, 2.75, .56);
    this.shadow = footprint(art.shadows, -1.66, .08, 3.34, 1.39, .30);
    this.benchShadow = footprint(art.shadows, -.62, 1.85, 1.08, .30, .15);
    this.road.color.setHex(0x9d9892);
    this.road.opacity = .26;
    this.road.position.y = .003;
    this.shadow.position.y = this.benchShadow.position.y = .012;
    this.vehicle.add(this.body, this.shadow);
    for (const side of bus.doorSides) for (const x of bus.doorXs) {
      const outer = new Group(), inner = new Group();
      this.hinges.push(outer, inner);
      outer.position.set(x - bus.doorWidth / 2, 0, side * (bus.halfTrack - .038));
      inner.position.x = bus.doorWidth / 2;
      for (const hinge of [outer, inner]) {
        const leaf = art.clay.part(this.leafGeometry, this.paint);
        leaf.position.x = bus.doorWidth / 4;
        if (side < 0) leaf.rotation.y = Math.PI;
        hinge.add(leaf);
      }
      outer.add(inner);
      this.vehicle.add(outer);
    }
    this.model.geometry.computeBoundingBox();
    this.model.name = 'Bus stop sign and bench';
    this.vehicle.name = 'City bus';
    this.root.add(this.road, this.benchShadow, this.model, this.vehicle);
  }

  apply(settings: SceneSettings) {
    this.paint.wall.set(settings.wallColor);
    this.paint.roughness = Math.max(.88, settings.roughness);
    this.shadow.opacity = .35 * settings.shadowStrength;
    this.benchShadow.opacity = .28 * settings.shadowStrength;
  }

  show(open: boolean) {
    super.show(open);
    this.paint.color.setHex(open ? 0xffffff : 0xdcd9d2);
  }

  protected override get unloadSeconds() { return 1.15; }
  protected override get waitForEmpty() { return true; }

  protected setBoarding(open: number) {
    const angle = open * Math.PI * .47;
    for (let i = 0; i < this.hinges.length; i += 2) {
      const direction = this.hinges[i].position.z > 0 ? 1 : -1;
      this.hinges[i].rotation.y = direction * angle;
      this.hinges[i + 1].rotation.y = -2 * direction * angle;
    }
  }

  dispose() {
    this.model.geometry.dispose();
    this.body.geometry.dispose();
    this.leafGeometry.dispose();
    this.road.dispose();
    this.shadow.dispose();
    this.benchShadow.dispose();
  }
}
