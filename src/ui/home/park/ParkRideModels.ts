import { CylinderGeometry, Group, Quaternion, Vector3 } from 'three/webgpu';
import { ParkMaterials, ParkShapeBatch, parkColors as C, roundedPlatform } from './ParkGeometry';

export interface RideModel { root: Group; moving: Group[]; }

function completed(batch: ParkShapeBatch, moving: Group[] = []): RideModel {
  const root = batch.finish();
  for (const part of moving) root.add(part);
  return { root, moving };
}

export function trampolineModel(materials: ParkMaterials): RideModel {
  const body = new ParkShapeBatch(materials), cushion = new ParkShapeBatch(materials);
  body.add(roundedPlatform(4.15, 3.55, .18, .7), C.ivory);
  for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++)
    cushion.box(1.27, .40, 1.04, C.orange, (x - 1) * 1.25, .41, (z - 1) * 1.02, .18);
  return completed(body, [cushion.finish()]);
}

export function slideModel(materials: ParkMaterials): RideModel {
  const b = new ParkShapeBatch(materials);
  // Two continuous rounded supports make the slide read as a toy, with clear left stair/right chute.
  for (const x of [-1.01, -.29, .25, .96]) b.bar(x, .36, 1.24, x, 1.77, -1.06, .075, C.ivory);
  for (let i = 0; i < 8; i++) {
    const z = 1.25 - i * .31, y = .25 + i * .20;
    b.box(.66, .18, .40, C.orange, -.65, y, z, .055);
  }
  b.box(1.90, .18, .48, C.ivory, 0, 1.79, -1.12);
  const chute = new ParkShapeBatch(materials);
  chute.box(.76, .10, 2.91, C.orange, 0, 0, 0, .045);
  const group = chute.finish();
  group.position.set(.60, 1.03, .15);
  group.rotation.x = Math.atan2(1.5, 2.4);
  b.bar(.22, 1.82, -1.07, .22, .32, 1.37, .055, C.bright);
  b.bar(.99, 1.82, -1.07, .99, .32, 1.37, .055, C.bright);
  for (const x of [-1.02, -.28]) {
    b.bar(x, .57, 1.24, x, 2.0, -1.05, .055, C.ivory);
    b.bar(x, 1.75, -1.12, x, 2.12, -1.12, .06, C.ivory);
  }
  const model = completed(b); model.root.add(group); return model;
}

export function teacupModel(materials: ParkMaterials): RideModel {
  const b = new ParkShapeBatch(materials);
  b.cylinder(1.95, .12, C.ivory, 0, .29);
  b.cylinder(.28, .24, C.orange, 0, .47);
  const turntable = new Group();
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;
    const cup = new ParkShapeBatch(materials);
    // Open-topped vessel: the interior floor stays below passengers, never across their torso.
    cup.add(new CylinderGeometry(.68, .57, .38, 32, 1, true), C.orange, 0, .57);
    cup.cylinder(.56, .035, C.cream, 0, .43);
    cup.box(.94, .09, .24, C.ivory, 0, .655, .10, .035);
    cup.ring(.61, .045, C.bright, 0, .78, 0, true);
    cup.ring(.22, .055, C.orange, .74, .60, 0);
    const part = cup.finish();
    part.position.set(Math.sin(angle) * 1.12, 0, Math.cos(angle) * 1.12);
    part.rotation.y = angle;
    turntable.add(part);
  }
  return completed(b, [turntable]);
}

export function bumperModel(materials: ParkMaterials): RideModel {
  const b = new ParkShapeBatch(materials);
  b.add(roundedPlatform(4.72, 4.28, .045, .75), 0xc5c2bd, 0, .25);
  const cars: Group[] = [];
  for (let i = 0; i < 4; i++) {
    const c = new ParkShapeBatch(materials);
    c.cylinder(.49, .15, C.dark, 0, .35, 0, .49);
    c.add(new CylinderGeometry(.37, .42, .30, 32, 1, true), C.orange, 0, .51);
    c.ring(.37, .035, C.orange, 0, .66, 0, true);
    c.box(.50, .29, .18, C.ivory, 0, .72, .18);
    c.cylinder(.26, .05, C.cream, 0, .555, -.03);
    c.ring(.12, .025, C.dark, 0, .90, -.20);
    cars.push(c.finish());
  }
  return completed(b, cars);
}

export function swingsModel(materials: ParkMaterials): RideModel {
  const b = new ParkShapeBatch(materials);
  for (const x of [-1.42, 1.42]) {
    b.bar(x, .27, -.94, x, 2.18, 0, .10, C.orange);
    b.bar(x, .27, .94, x, 2.18, 0, .10, C.orange);
  }
  b.bar(-1.48, 2.18, 0, 1.48, 2.18, 0, .12, C.orange);
  const swings: Group[] = [];
  for (let i = 0; i < 2; i++) {
    const seat = new ParkShapeBatch(materials);
    seat.bar(-.27, 0, 0, -.27, -1.5, 0, .026, C.ivory);
    seat.bar(.27, 0, 0, .27, -1.5, 0, .026, C.ivory);
    seat.box(.70, .13, .42, C.orange, 0, -1.5, 0, .06);
    const part = seat.finish(); part.position.set(i === 0 ? -.75 : .75, 2.0, 0);
    swings.push(part);
  }
  return completed(b, swings);
}

export function stageModel(materials: ParkMaterials): RideModel {
  const b = new ParkShapeBatch(materials);
  b.add(roundedPlatform(4.10, 2.75, .13, 1.0), C.ivory, 0, .12);
  b.box(3.08, 1.08, .25, C.orange, 0, .92, -.92, .5);
  // An inset ivory musical note is geometry, not text, so it is readable from the overhead camera.
  b.bar(.10, 1.11, -.73, .10, 1.53, -.73, .035, C.ivory);
  b.bar(.10, 1.53, -.73, .40, 1.47, -.73, .035, C.ivory);
  b.bar(.40, 1.47, -.73, .40, 1.12, -.73, .035, C.ivory);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(0, 0, 1));
  b.add(new CylinderGeometry(.11, .11, .04, 16), C.ivory, .02, 1.10, -.72, q);
  b.add(new CylinderGeometry(.11, .11, .04, 16), C.ivory, .32, 1.10, -.72, q);
  for (const x of [-1.75, 1.75]) {
    b.box(.48, .94, .38, C.orange, x, .79, -.57);
    for (const y of [.59, .98]) b.add(new CylinderGeometry(.12, .12, .025, 20), C.ivory, x, y, -.36, q);
  }
  return completed(b);
}

