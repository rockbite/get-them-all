import { Group, Quaternion, Vector3, CylinderGeometry } from 'three/webgpu';
import { ParkMaterials, ParkShapeBatch, parkColors as C } from './ParkGeometry';
import type { RideModel } from './ParkRideModels';

/** Observation cabins stay upright; the rim and spokes rotate behind them in their own hierarchy. */
export function ferrisModel(materials: ParkMaterials, capacity: number): RideModel {
  const b = new ParkShapeBatch(materials);
  for (const z of [-.60, .52]) {
    b.bar(-1.62, .33, z, 0, 3.80, z, .16, C.ivory);
    b.bar(1.62, .33, z, 0, 3.80, z, .16, C.ivory);
    b.box(.72, .16, .74, C.ivory, -1.62, .31, z);
    b.box(.72, .16, .74, C.ivory, 1.62, .31, z);
  }
  const root = new Group(), supports = b.finish(), axle = new ParkShapeBatch(materials);
  root.add(supports);
  axle.bar(0, 3.8, -.72, 0, 3.8, .68, .23, C.orange);
  const axleRoot = axle.finish(); root.add(axleRoot);
  const platform = new ParkShapeBatch(materials);
  for (let i = 0; i < 5; i++) platform.box(1.04, .14, .32, C.orange, 0, .30 + i * .15, 2.35 - i * .31);
  platform.box(1.12, .16, .75, C.ivory, 0, .98, .87);
  const platformRoot = platform.finish(); root.add(platformRoot);
  const wheel = new ParkShapeBatch(materials);
  wheel.ring(2.8, .09, C.ivory, 0, 0, -.10);
  wheel.ring(2.64, .035, C.cream, 0, 0, -.10);
  for (let i = 0; i < 18; i++) {
    const a = i * Math.PI * 2 / 18;
    wheel.bar(0, 0, -.10, Math.sin(a) * 2.75, -Math.cos(a) * 2.75, -.10, .035, C.ivory);
  }
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(0, 0, 1));
  wheel.add(new CylinderGeometry(.28, .28, .20, 24), C.orange, 0, 0, .03, q);
  const rotor = wheel.finish(); rotor.position.y = 3.8; root.add(rotor);
  const moving = [rotor];
  for (let i = 0; i < capacity; i++) {
    const cabin = new ParkShapeBatch(materials);
    cabin.box(.75, .25, .75, C.orange, 0, -.10, 0, .12);
    // Open skylight preserves the capsule roof silhouette while keeping riders visible from 66° above.
    cabin.box(.84, .16, .14, C.orange, 0, 1.15, -.335, .065);
    cabin.box(.84, .16, .14, C.orange, 0, 1.15, .335, .065);
    cabin.box(.14, .16, .55, C.orange, -.35, 1.15, 0, .065);
    cabin.box(.14, .16, .55, C.orange, .35, 1.15, 0, .065);
    for (const x of [-.31, .31]) for (const z of [-.31, .31])
      cabin.bar(x, .02, z, x, 1.10, z, .035, C.ivory);
    cabin.box(.56, .08, .32, C.cream, 0, .13, .12, .03);
    cabin.bar(-.31, .26, .33, .31, .26, .33, .026, C.ivory);
    const part = cabin.finish(); root.add(part); moving.push(part);
  }
  const model = { root, moving, parts: { supports: [supports], axle: [axleRoot], wheel: [rotor], cabins: moving.slice(1), platform: [platformRoot] } };
  poseFerris(model, 0, capacity);
  return model;
}

export function poseFerris(model: RideModel, angle: number, capacity: number) {
  model.moving[0].rotation.z = angle;
  for (let i = 0; i < capacity; i++) {
    const a = angle + i * Math.PI * 2 / capacity;
    model.moving[i + 1].position.set(Math.sin(a) * 2.8, 3.8 - Math.cos(a) * 2.8, 0);
  }
}
