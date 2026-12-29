import { CylinderGeometry, ExtrudeGeometry, Group, Quaternion, Shape, Vector3 } from 'three/webgpu';
import { bumper, bumperCar, dance, danceSpot, plotTop } from '../../../game/park/ParkRideShapes';
import { ParkMaterials, ParkShapeBatch, parkColors as C, roundedPlatform } from './ParkGeometry';
import { rideModel, type RideModel } from './ParkRideModels';

/** Point on a rounded rectangle, by fraction of its perimeter. */
function roundedLoop(f: number, w: number, d: number, r: number): readonly [number, number] {
  const sx = 2 * (w - r), sz = 2 * (d - r), arc = Math.PI * r / 2;
  let at = ((f % 1) + 1) % 1 * 2 * (sx + sz + 2 * arc);
  const corner = (cx: number, cz: number, from: number) => [cx + Math.sin(from + at / r) * r, cz + Math.cos(from + at / r) * r] as const;
  if (at < sx) return [-w + r + at, d];
  at -= sx; if (at < arc) return [w - r + Math.sin(at / r) * r, d - r + Math.cos(at / r) * r];
  at -= arc; if (at < sz) return [w, d - r - at];
  at -= sz; if (at < arc) return corner(w - r, -d + r, Math.PI / 2);
  at -= arc; if (at < sx) return [w - r - at, -d];
  at -= sx; if (at < arc) return corner(-w + r, -d + r, Math.PI);
  at -= arc; if (at < sz) return [-w, -d + r + at];
  at -= sz; return corner(-w + r, d - r, Math.PI * 1.5);
}

export function bumperModel(materials: ParkMaterials): RideModel {
  const arena = new ParkShapeBatch(materials), cars: Group[] = [];
  arena.add(roundedPlatform(bumper.halfX * 2 + .3, bumper.halfZ * 2 + .3, .06, bumper.corner), C.cream, 0, plotTop - .05, 0);
  const segments = 28;
  for (let i = 0; i < segments; i++) arena.tube(Array.from({ length: 6 }, (_, k) => {
    const [x, z] = roundedLoop((i + .06 + k / 5 * .88) / segments, bumper.halfX + .18, bumper.halfZ + .18, bumper.corner);
    return [x, plotTop + .24, z] as const;
  }), .25, i % 2 ? C.ivory : C.sky, false, 12);
  const parts: RideModel['parts'] = { arena: [arena.finish()] };
  const spot = { x: 0, y: 0, z: 0, yaw: 0 };
  for (let i = 0; i < bumper.cars; i++) {
    const car = new ParkShapeBatch(materials), body = [C.orange, C.butter, C.coral, C.teal][i % 4], trim = C.ivory;
    car.join(() => {
      // A fat rubber ring, a round tub and one bold nose: readable as a car from high above.
      car.ring(.42, .19, C.dark, 0, plotTop + .2, 0, true);
      car.lathe([[0, .12], [.44, .12], [.58, .28], [.57, .46], [.47, .54], [.36, .46], [.32, .28], [0, .26]], body, 0, plotTop + .1, 0);
      car.ball(.2, trim, 0, plotTop + .5, .47, .72);
      car.tube([[-.34, .9, -.3], [-.2, 1.08, -.44], [.2, 1.08, -.44], [.34, .9, -.3]], .13, trim, false, 12);
    });
    const group = car.finish(); bumperCar(i, 0, spot);
    group.position.set(spot.x, 0, spot.z); group.rotation.y = spot.yaw;
    cars.push(group);
    // Keep the four existing paid stages and save identities; each delivers one row of five cars.
    const part = 'car' + (Math.floor(i / bumper.columns) + 1);
    (parts[part] ??= []).push(group);
  }
  return rideModel(parts, cars);
}

function archBand(inner: number, outer: number, depth: number) {
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI, false);
  if (inner > .01) { shape.lineTo(-inner, 0); shape.absarc(0, 0, inner, Math.PI, 0, true); }
  shape.closePath();
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .06, bevelSize: .06, bevelSegments: 3, curveSegments: 28 });
}

/** A sunrise shell over a floor of light tiles that press down on the beat. */
export function stageModel(materials: ParkMaterials): RideModel {
  const deck = new ParkShapeBatch(materials), shell = new ParkShapeBatch(materials), emblem = new ParkShapeBatch(materials);
  const tiles = [new ParkShapeBatch(materials), new ParkShapeBatch(materials)];
  const floor = roundedPlatform(dance.width, dance.depth, .16, .65);
  floor.computeBoundingBox();
  // Extruded platforms grow upward from their base; keep the pressed tiles above the deck's top face.
  deck.add(floor, C.plum, 0, dance.floor - .04 - floor.boundingBox!.max.y, dance.floorZ);
  const spot = { x: 0, z: 0 };
  for (let slot = 0; slot < dance.capacity; slot++) {
    const phase = (slot % dance.columns + Math.floor(slot / dance.columns)) % 2;
    danceSpot(slot, spot);
    tiles[phase].add(new CylinderGeometry(.33, .36, .1, 28), phase ? C.butter : C.ivory, spot.x, dance.floor - .04, spot.z);
  }
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -.5);
  const colors = [C.plum, C.rose, C.orange, C.butter, C.ivory];
  // Each band is an arch of its own, stepping forward like a sunrise.
  for (let i = 0; i < 5; i++) shell.add(archBand(1.9 - (i + 1) * .37, 1.9 - i * .37 - .02, .5 - i * .07), colors[i], 0, plotTop + .02, -2.25 + i * .02, tilt, 1.4, 1, 1);
  const parts: RideModel['parts'] = { deck: [deck.finish(), ...tiles.map(t => t.finish())], backdrop: [shell.finish()] };
  const moving = [parts.deck[1], parts.deck[2]], front = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  for (let i = 0; i < 2; i++) {
    const speaker = new ParkShapeBatch(materials), x = i ? dance.speakerX : -dance.speakerX, z = dance.speakerZ;
    speaker.join(() => {
      speaker.box(.72, 1.32, .6, C.ivory, x, .66, z, .2);
      for (const [y, r] of [[.42, .24], [.96, .19]]) {
        speaker.lathe([[0, .04], [r * .5, .05], [r, .12], [r, 0], [0, 0]], C.plum, x, y, z + .28, front);
        speaker.ball(r * .42, C.dark, x, y, z + .33);
      }
    });
    const group = speaker.finish();
    for (const child of group.children) child.position.set(-x, 0, -z);
    group.position.set(x, plotTop, z); parts['speaker' + (i + 1)] = [group]; moving.push(group);
  }
  emblem.join(() => {
    emblem.ball(.17, C.orange, -.2, 0, 0, .8); emblem.ball(.17, C.orange, .28, .1, 0, .8);
    emblem.bar(-.06, .02, 0, -.06, .62, 0, .055, C.orange); emblem.bar(.42, .1, 0, .42, .72, 0, .055, C.orange);
    emblem.tube([[-.06, .62, 0], [.42, .72, 0]], .085, C.orange, false, 6);
  });
  const note = emblem.finish(); note.position.set(0, plotTop + 1.95, -3.12); parts.emblem = [note]; moving.push(note);
  return rideModel(parts, moving);
}
