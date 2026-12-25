import { Group, LatheGeometry, MathUtils, Vector2 } from 'three/webgpu';
import { radialDecal } from '../batch/DecalBatch';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { doorGeometry, helicopterGeometry, rotorGeometry } from './HelicopterGeometry';
import { addTransferShelter } from './TransferShelter';
import { helipad } from './StationLayout';
import { stationColors } from './stationColors';
import { footprint } from './stationFootprint';
import { wallPaint } from './stationWallPaint';
import { TransportStop } from './TransportStop';

function padGeometry() {
  const s = new ClayShapes(), r = helipad.radius, h = helipad.height;
  const rim = [[0,0], [r-.07,0], [r-.02,.018], [r,.052], [r,h-.043],
    [r-.018,h-.013], [r-.054,h], [r-.12,h], [0,h]].map(([x,y]) => new Vector2(x,y));
  s.part(new LatheGeometry(rim, 64), wallPaint, 0, 0, 0);
  const paintY = helipad.height + .003, trim = stationColors[4];
  for (const x of [-.69,.69]) s.box(trim, x, paintY, 0, .245, .004, 2.33);
  s.box(trim, 0, paintY, 0, 1.14, .004, .255);
  addTransferShelter(s, helipad.transfer, trim);
  return s.bake();
}

export class RooftopHelipad extends TransportStop {
  readonly root = new Group();
  private readonly padPaint;
  readonly model;
  private readonly airframe = new Group();
  private readonly body;
  private readonly door;
  private readonly rotor;
  private readonly tailRotor;
  private readonly shadow;
  private readonly padShadow;
  private shadowStrength = 1;
  private spin = 0;

  constructor(art: SceneArt) {
    super(0, 8, 1);
    this.padPaint = art.clay.paint(1, true);
    this.model = art.clay.part(padGeometry(), this.padPaint);
    const paint = art.clay.paint(.85);
    this.body = art.clay.part(helicopterGeometry(), paint);
    this.door = art.clay.part(doorGeometry(), paint);
    this.rotor = art.clay.part(rotorGeometry(false), paint);
    this.tailRotor = art.clay.part(rotorGeometry(true), paint);
    this.shadow = footprint(art.shadows, -.78, .07, 1.56, 1.00, .31);
    // A disc of even shade under the pad, with a soft edge just outside its rim.
    const inner = helipad.radius - .03, outer = helipad.radius + .14;
    this.padShadow = art.shadows.part(radialDecal(outer, outer,
      [inner / outer, ...Array.from({ length: 10 }, (_, i) => MathUtils.lerp(inner / outer, 1, (i + 1) / 10))],
      t => 1 - MathUtils.smoothstep(t * outer - (helipad.radius - .085), .055, .225)));
    this.padShadow.color.setHex(0x695543);
    this.model.geometry.computeBoundingBox();
    this.model.name = 'Raised helipad';
    this.vehicle.name = 'Rescue helicopter';
    this.door.position.set(helipad.doorX, 0, .526);
    this.rotor.position.set(-.08, 1.93, 0);
    this.rotor.rotation.y = .31;
    this.tailRotor.position.set(2.82, 1.52, .103);
    this.tailRotor.rotation.x = Math.PI / 2;
    this.shadow.position.y = helipad.height + .007;
    this.padShadow.position.set(.034, .005, .055);
    this.airframe.add(this.body, this.door, this.rotor, this.tailRotor);
    this.vehicle.add(this.airframe);
    this.root.add(this.padShadow, this.model, this.shadow, this.vehicle);
    this.shadow.visible = false;
  }

  apply(settings: SceneSettings) {
    this.padPaint.wall.set(settings.wallColor);
    this.padPaint.roughness = settings.roughness;
    this.shadowStrength = settings.shadowStrength;
    this.padShadow.opacity = .20 * this.shadowStrength;
  }

  protected setBoarding(open: number) {
    this.door.position.x = helipad.doorX + .76 * open;
    this.door.position.z = .526 - .092 * open;
    this.door.rotation.y = .25 * open;
  }

  override parkForPreview() {
    super.parkForPreview();
    this.shadow.visible = true;
  }

  protected setTravel(distance: number) {
    super.setTravel(distance);
    // Lose horizontal speed on final approach, then settle vertically onto the skids.
    this.vehicle.position.x *= distance;
    this.vehicle.position.y = helipad.height + 8 * distance;
    this.airframe.rotation.z = .105 * Math.sin(distance * Math.PI);
    const contact = Math.max(0, 1 - 4 * distance);
    this.shadow.opacity = .32 * contact * this.shadowStrength;
    this.shadow.position.x = this.vehicle.position.x;
    this.shadow.scale.setScalar(1 + .26 * (1 - contact));
  }

  tick(dt: number, waiting: number, interval: number) {
    super.tick(dt, waiting, interval);
    this.shadow.visible = this.vehicle.visible;
    if (!this.vehicle.visible) return;
    const airborne = this.phase === 'arriving' || this.phase === 'departing';
    const target = airborne || this.phase === 'closing' ? 18 : 0;
    this.spin += (target - this.spin) * (1 - Math.exp(-dt * (airborne ? 8 : 5)));
    this.rotor.rotation.y += this.spin * dt;
    this.tailRotor.rotateY(this.spin * dt * 2.8);
  }

  dispose() {
    for (const mesh of [this.model, this.body, this.door, this.rotor, this.tailRotor]) mesh.geometry.dispose();
    this.padShadow.dispose();
    this.shadow.dispose();
  }
}
