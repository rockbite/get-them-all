import { ExtrudeGeometry, Group, Quaternion, Shape, SphereGeometry, Vector3 } from 'three/webgpu';
import { chairAnchor, chairPositions, chairs, chairSeat, ferris, ferrisPivot, plotTop } from '../../../game/park/ParkRideShapes';
import { ParkMaterials, ParkShapeBatch, parkColors as C } from './ParkGeometry';
import { rideModel, type RideModel } from './ParkRideModels';

/** Baskets, their pins and rim knobs share these in turn. */
const gondolas = [C.orange, C.teal, C.butter, C.coral];
const leaned = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -ferris.lean);

/** The rim and spokes turn inside one leaning group; baskets hang upright in front of it. */
export function ferrisModel(materials: ParkMaterials, capacity: number): RideModel {
  const legs = new ParkShapeBatch(materials), axle = new ParkShapeBatch(materials), wheel = new ParkShapeBatch(materials);
  const deck = new ParkShapeBatch(materials), hub = new Vector3(0, ferris.hubY, ferris.hubZ);
  const back = new Vector3(0, 0, -.34).applyQuaternion(leaned).add(hub);
  for (const side of [-1, 1]) legs.join(() => {
    legs.tube([[side * 2.3, plotTop + .12, -1.0], [side * .1, back.y, back.z]], .21, C.ivory);
    legs.box(1.0, .26, .9, C.cream, side * 2.3, plotTop + .1, -1.0, .12);
  });
  legs.tube([[0, plotTop + .12, -2.1], [0, back.y - .1, back.z - .12]], .19, C.ivory);
  legs.box(.95, .26, .72, C.cream, 0, plotTop + .1, -1.98, .12);
  const face = leaned.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2));
  const disc = (r: number, h: number, color: number, z: number) => {
    const p = new Vector3(0, 0, z).applyQuaternion(leaned).add(hub);
    axle.lathe([[0, -h / 2], [r * .86, -h / 2], [r, -h * .28], [r, h * .28], [r * .86, h / 2], [0, h / 2]], color, p.x, p.y, p.z, face);
  };
  axle.join(() => { disc(.5, .56, C.orange, 0); disc(.3, .16, C.ivory, .32); });

  const rotor = new Group(), spin = new Group();
  for (let i = 0; i < capacity; i++) {
    const a = i * Math.PI * 2 / capacity, half = Math.PI / capacity;
    // Every rim segment arrives with its own spoke and the axle pin that carries a basket clear of both.
    wheel.join(() => {
      wheel.tube(Array.from({ length: 6 }, (_, k) => { const b = a - half + k / 5 * half * 2;
        return [Math.sin(b) * ferris.radius, -Math.cos(b) * ferris.radius, 0] as const; }), .17, C.ivory, false, 12);
      wheel.bar(Math.sin(a) * .4, -Math.cos(a) * .4, 0, Math.sin(a) * ferris.radius, -Math.cos(a) * ferris.radius, 0, .11, C.ivory);
      wheel.ball(.2, gondolas[i % 4], Math.sin(a) * ferris.radius, -Math.cos(a) * ferris.radius, .1);
      wheel.bar(Math.sin(a) * ferris.radius, -Math.cos(a) * ferris.radius, 0, Math.sin(a) * ferris.radius, -Math.cos(a) * ferris.radius, ferris.front, .09, gondolas[i % 4]);
    });
  }
  spin.add(...wheel.finish().children); rotor.position.copy(hub); rotor.quaternion.copy(leaned); rotor.add(spin);
  const cabins: Group[] = [], spot = { x: 0, y: 0, z: 0, yaw: 0 };
  for (let i = 0; i < capacity; i++) {
    const basket = new ParkShapeBatch(materials), color = gondolas[i % 4], trim = C.ivory;
    basket.join(() => {
      basket.lathe([[0, -1.32], [.24, -1.31], [.45, -1.17], [.54, -.92], [.54, -.76], [.47, -.76], [.44, -.98], [.3, -1.12], [0, -1.12]], color);
      basket.ring(.51, .06, trim, 0, -.76, 0, true);
      // An arched handle frames the riders and leaves the view from above open.
      basket.tube(Array.from({ length: 9 }, (_, k) => { const a = Math.PI - k / 8 * Math.PI;
        return [Math.cos(a) * .52, -.76 + Math.sin(a) * .8, -.06] as const; }), .055, trim, false, 20);
      basket.ball(.13, trim, 0, .06, -.06);
    });
    const group = basket.finish(); ferrisPivot(i * Math.PI * 2 / capacity, spot);
    group.position.set(spot.x, spot.y, spot.z); cabins.push(group);
  }
  for (let i = 0; i < 2; i++) deck.box(1.7 - i * .2, .18, .5, i ? C.bright : C.orange, 0, plotTop + .08 + i * .13, 2.12 - i * .34, .09);
  deck.box(2.1, .3, .7, C.ivory, 0, plotTop + .15, 1.34, .14);
  return rideModel({ supports: [legs.finish()], axle: [axle.finish()], wheel: [spin], cabins, platform: [deck.finish()] },
    [spin, ...cabins], [rotor]);
}

/** One scalloped wedge of a soft striped canopy. */
function canopyWedge(from: number, to: number, radius: number, rise: number) {
  const geometry = new SphereGeometry(1, 8, 9, from, to - from, 0, Math.PI / 2).toNonIndexed();
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, -x);
    const local = ((a - from) / (to - from) % 1 + 1) % 1, puff = Math.sin(Math.min(1, Math.max(0, local)) * Math.PI);
    const scale = radius * (1 + .1 * puff * r) ;
    p.setXYZ(i, x * scale, y * rise + .1 * puff * r, z * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Chairs swing out from a striped carousel top. */
export function swingsModel(materials: ParkMaterials, capacity: number): RideModel {
  const mast = new ParkShapeBatch(materials), crown = new ParkShapeBatch(materials), pad = new ParkShapeBatch(materials);
  const positions = chairPositions(capacity), spot = { x: 0, y: 0, z: 0, yaw: 0 };
  mast.lathe([[0, 0], [.72, 0], [.78, .12], [.7, .26], [.44, .34], [0, .34]], C.orange, 0, plotTop - .02, 0);
  mast.lathe([[.5, 0], [.42, .4], [.37, 1.6], [.38, 2.6], [0, 2.62]], C.ivory, 0, plotTop + .24, 0);
  mast.ring(.41, .1, C.bright, 0, plotTop + 1.0, 0, true);
  const wedges = 10, radius = chairs.ring + .36;
  for (let i = 0; i < wedges; i++)
    crown.add(canopyWedge(i / wedges * Math.PI * 2, (i + 1) / wedges * Math.PI * 2, radius, 1.25), i % 2 ? C.ivory : C.coral, 0, .06, 0);
  crown.join(() => {
    crown.cylinder(radius - .08, .16, C.butter, 0, .02, 0, radius - .03); crown.cylinder(.46, .34, C.orange, 0, -.18, 0);
    crown.ball(.28, C.butter, 0, 1.46, 0);
    for (let i = 0; i < positions; i++) {
      const a = i * Math.PI * 2 / positions, s = Math.sin(a), c = Math.cos(a);
      const inner = chairs.ring - chairs.pairSpacing / 2, outer = chairs.ring + chairs.pairSpacing / 2;
      crown.bar(s * inner, 0, c * inner, s * outer, 0, c * outer, .06, C.cream);
    }
  });
  const crownGroup = crown.finish(); crownGroup.position.y = chairs.height;
  const chains: Group[] = [], seats: Group[] = [];
  for (let i = 0; i < capacity; i++) {
    const chain = new ParkShapeBatch(materials), seat = new ParkShapeBatch(materials);
    chain.join(() => { for (const z of [-.2, .2]) chain.bar(z, 0, 0, z, -chairs.chain, 0, .03, C.cream); });
    seat.join(() => {
      const color = i % positions % 2 ? C.butter : C.orange;
      seat.box(.54, .14, .46, color, 0, 0, 0, .07); seat.box(.14, .4, .46, color, -.24, .18, 0, .07);
    });
    const hanger = chain.finish(), chair = seat.finish();
    chairAnchor(i, capacity, 0, spot);
    hanger.position.set(spot.x, spot.y, spot.z); hanger.rotation.order = 'YXZ'; hanger.rotation.y = spot.yaw;
    chairSeat(i, capacity, 0, spot);
    chair.position.set(spot.x, spot.y, spot.z); chair.rotation.y = spot.yaw;
    chains.push(hanger); seats.push(chair);
  }
  for (let i = 0; i < positions; i++) {
    const a = i * Math.PI * 2 / positions;
    pad.add(new ExtrudeGeometry(new Shape().absellipse(0, 0, .34, .74, 0, Math.PI * 2, false, 0), { depth: .05, bevelEnabled: false, curveSegments: 14 })
      .rotateX(-Math.PI / 2).rotateY(a), i % 2 ? C.butter : C.rose, Math.sin(a) * chairs.ring, plotTop - .015, Math.cos(a) * chairs.ring);
  }
  return rideModel({ supports: [mast.finish()], beam: [crownGroup], chains, seats, mats: [pad.finish()] }, [crownGroup, ...chains, ...seats]);
}
