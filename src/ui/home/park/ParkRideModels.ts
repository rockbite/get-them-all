import { BufferGeometry, Float32BufferAttribute, Group, Quaternion, Vector3 } from 'three/webgpu';
import { ferrisModel, swingsModel } from './ParkTallRides';
import { bumperModel, stageModel } from './ParkArenaRides';
import { bounce, bounceSpot, plotTop, slideChute, slideCushion, slideHill, slideHillHeight, slideStairs, teacups, type Spot } from '../../../game/park/ParkRideShapes';
import type { ParkAttraction, ParkAttractionKey } from '../../../game/park/ParkCatalog';
import { ParkMaterials, ParkShapeBatch, parkColors as C, sweepOutline } from './ParkGeometry';

/** `parts` are the paid stages; `moving` groups are driven by ParkRideMotion. */
export interface RideModel { root: Group; moving: Group[]; parts: Record<string, Group[]> }

export function rideModel(parts: Record<string, Group[]>, moving: Group[] = [], parents: Group[] = []): RideModel {
  const root = new Group();
  for (const groups of Object.values(parts)) for (const group of groups) if (!group.parent) root.add(group);
  for (const parent of parents) root.add(parent);
  return { root, moving, parts };
}

/** Pivot a finished part in place, so it can squash or spin around its own centre. */
export function pivoted(group: Group, x: number, y: number, z: number) {
  for (const child of group.children) child.position.set(-x, -y, -z);
  group.position.set(x, y, z);
  return group;
}

function hillGeometry() {
  const rings = 26, slices = 64, positions: number[] = [], indices: number[] = [], h = slideHill;
  for (let r = 0; r <= rings; r++) for (let s = 0; s < slices; s++) {
    const a = s / slices * Math.PI * 2, u = r / rings;
    const x = h.x + Math.sin(a) * h.rx * u, z = h.z + Math.cos(a) * h.rz * u;
    positions.push(x, plotTop - .04 + slideHillHeight(x, z), z);
    if (r) {
      const a0 = (r - 1) * slices + s, a1 = (r - 1) * slices + (s + 1) % slices, b0 = r * slices + s, b1 = r * slices + (s + 1) % slices;
      indices.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

/** A shallow half-pipe: round lips, a wide floor and a visible outer skin. */
function chuteOutline() {
  const outline: [number, number][] = [], inner = .42, outer = .56, depth = .3;
  for (let i = 0; i <= 12; i++) { const a = Math.PI + i / 12 * Math.PI; outline.push([Math.cos(a) * inner, Math.sin(a) * depth + .22]); }
  for (let i = 0; i <= 4; i++) { const a = Math.PI - i / 4 * Math.PI; outline.push([(inner + outer) / 2 + Math.cos(a) * .07, .22 + Math.sin(a) * .07]); }
  for (let i = 0; i <= 12; i++) { const a = -i / 12 * Math.PI; outline.push([Math.cos(a) * outer, Math.sin(a) * (depth + .13) + .22]); }
  for (let i = 0; i <= 4; i++) { const a = Math.PI - i / 4 * Math.PI; outline.push([-(inner + outer) / 2 + Math.cos(a) * .07, .22 + Math.sin(a) * .07]); }
  return outline;
}

function slideModel(materials: ParkMaterials): RideModel {
  const hill = new ParkShapeBatch(materials), ramp = new ParkShapeBatch(materials), cushion = new ParkShapeBatch(materials);
  const at: Spot = { x: 0, y: 0, z: 0, yaw: 0 }, q = new Quaternion(), up = new Vector3(0, 1, 0);
  // Broad soft shapes need far less contact shading than small parts, or they turn grey.
  hill.add(hillGeometry(), C.sage, 0, 0, 0, undefined, 1, 1, 1, .07);
  for (const [x, z, r] of [[2.0, -.5, .34], [1.86, -1.0, .46], [-2.06, -1.3, .4]]) hill.ball(r, C.fern, x, plotTop + r * .5, z);
  // A few tiny flowers, sitting on the grass wherever the hill happens to be.
  for (const [x, z, color] of [[-.62, .5, C.ivory], [-.2, .98, C.rose], [.12, .28, C.butter], [-.95, .98, C.butter]])
    hill.ball(.1, color, x, plotTop + slideHillHeight(x, z) + .02, z, .7);

  for (let i = 0; i < slideHill.steps; i++) {
    slideStairs.at((i + .5) / slideHill.steps, at);
    hill.box(.92, .36, .46, i % 2 ? C.bright : C.orange, at.x, at.y - .2, at.z, .13, q.setFromAxisAngle(up, at.yaw));
  }
  const path = Array.from({ length: 41 }, (_, i) => { slideChute.at(i / 40, at); return new Vector3(at.x, at.y, at.z); });
  const outline = chuteOutline();
  // Three chute sections clip together one after another.
  for (let i = 0; i < 3; i++) ramp.add(sweepOutline(path, outline, i * 13, i === 2 ? 40 : i * 13 + 13), i === 1 ? C.bright : C.orange);
  slideChute.at(.02, at);
  const cos = Math.cos(at.yaw), sin = Math.sin(at.yaw);
  const arch = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI - i / 12 * Math.PI, across = Math.cos(a) * .68, rise = Math.sin(a) * .7;
    return [at.x + across * cos, at.y + (i === 0 || i === 12 ? -.1 : .95) + rise, at.z - across * sin] as const;
  });
  ramp.tube(arch, .15, C.orange);
  ramp.ball(.2, C.butter, at.x, at.y + 1.75, at.z);
  const c = slideCushion;
  cushion.ring(c.radius - .2, .28, C.coral, c.x, .56, c.z, true);
  cushion.ball(c.radius - .24, C.ivory, c.x, .5, c.z, .3);
  const landing = pivoted(cushion.finish(), c.x, plotTop, c.z);
  return rideModel({ supports: [hill.finish()], ramp: [ramp.finish(), landing] }, [landing]);
}

function trampolineModel(materials: ParkMaterials): RideModel {
  const base = new ParkShapeBatch(materials), rim = new ParkShapeBatch(materials), domes: Group[] = [];
  base.box(bounce.width, .5, 4.1, C.ivory, 0, .5, 0, .25);
  const spot = { x: 0, z: 0 }, extra = bounce.halfX - 2.02;
  for (let slot = 0; slot < bounce.capacity; slot++) {
    bounceSpot(slot, spot);
    const dome = new ParkShapeBatch(materials);
    dome.ball(.72, (slot + Math.floor(slot / bounce.columns)) % 2 ? C.butter : C.orange, spot.x, .62, spot.z, .5, 1.04, .92);
    domes.push(pivoted(dome.finish(), spot.x, bounce.bottom + .1, spot.z));
  }
  const x = bounce.halfX, z = 1.82;
  // Two stacked inflatable tubes per wall. The front stays low, so nothing hides the jumpers.
  for (const side of [-1, 1]) {
    rim.tube([[side * x, .92, -z], [side * x, .92, z]], .25, C.orange);
    rim.tube([[side * x, 1.3, -z], [side * x, 1.3, z * .55]], .24, C.ivory);
  }
  rim.tube([[-x, .92, -z], [x, .92, -z]], .25, C.orange);
  rim.tube([[-x, 1.34, -z], [x, 1.34, -z]], .26, C.ivory);
  rim.tube([[-x, .84, z], [-1.919 - extra, .84, z]], .24, C.orange);
  rim.tube([[-.18 - extra, .84, z], [x, .84, z]], .24, C.ivory);
  for (const [tx, tz, h] of [[-x, -z, 1.62], [x, -z, 1.62], [-x, z, 1.02], [x, z, 1.02]] as const) rim.join(() => {
    rim.cylinder(.42, h, C.orange, tx, .28 + h / 2, tz, .37);
    rim.ring(.33, .13, C.ivory, tx, .3 + h, tz, true);
    rim.ball(.38, C.butter, tx, .54 + h, tz);
  });
  for (let i = 0; i < 2; i++) rim.box(.86, .22, .34, i ? C.orange : C.bright, -1.12 - extra, .4 + i * .14, z + .36 - i * .2, .1);
  return rideModel({ base: [base.finish()], cushions: domes, rim: [rim.finish()] }, domes);
}

function teacupModel(materials: ParkMaterials): RideModel {
  const tray = new ParkShapeBatch(materials), lid = new ParkShapeBatch(materials);
  tray.cylinder(2.16, .14, C.blush, 0, .34, 0, 2.12);
  tray.join(() => {
    tray.lathe([[0, .02], [.36, .02], [.6, .2], [.72, .52], [.66, .86], [.46, 1.08], [.36, 1.12], [0, 1.12]], C.orange, 0, .42, 0);
    tray.tube([[.55, 1.0, 0], [.86, 1.06, 0], [1.0, 1.3, 0], [1.16, 1.5, 0]], .12, C.orange);
    tray.tube([[-.5, 1.28, 0], [-.92, 1.3, 0], [-1.0, .98, 0], [-.62, .74, 0]], .1, C.bright);
    tray.ring(.44, .07, C.bright, 0, 1.5, 0, true);
  });
  lid.join(() => {
    lid.lathe([[.44, 0], [.42, .1], [.26, .22], [0, .27]], C.ivory, 0, 1.52, 0);
    lid.ball(.15, C.coral, 0, 1.88, 0);
  });
  const lidGroup = pivoted(lid.finish(), 0, 1.54, 0);
  const turntable = new Group(), cups: Group[] = [];
  const parts: RideModel['parts'] = { base: [tray.finish(), lidGroup] };
  for (let i = 0; i < 3; i++) {
    const cup = new ParkShapeBatch(materials), color = [C.rose, C.teal, C.butter][i], accent = C.ivory;
    cup.join(() => {
      cup.lathe([[0, .42], [.62, .42], [.9, .54], [.88, .6], [.55, .52], [0, .52]], accent);
      cup.lathe([[.3, .5], [.42, .56], [.62, .76], [.72, 1.02], [.74, 1.22], [.68, 1.24], [.62, 1.04], [.5, .82], [0, .74]], color);
      cup.ring(.71, .055, accent, 0, 1.24, 0, true);
      cup.tube([[.62, 1.12, 0], [.98, 1.14, 0], [1.02, .88, 0], [.62, .78, 0]], .085, accent);
    });
    const group = cup.finish(); cups.push(group); turntable.add(group);
    parts['cup' + (i + 1)] = [group];
  }
  for (let i = 0; i < 3; i++) cups[i].position.set(Math.sin(i * Math.PI * 2 / 3) * teacups.orbit, 0, Math.cos(i * Math.PI * 2 / 3) * teacups.orbit);
  return rideModel(parts, [...cups, lidGroup], [turntable]);
}

const builders: Record<ParkAttractionKey, (materials: ParkMaterials, capacity: number) => RideModel> = {
  slide: slideModel, trampoline: trampolineModel, teacups: teacupModel, ferris: ferrisModel,
  bumper: bumperModel, swings: swingsModel, stage: stageModel,
};

export function buildRide(materials: ParkMaterials, ride: ParkAttraction) {
  const model = builders[ride.key](materials, ride.capacity);
  model.root.rotation.y = ride.facing;
  return model;
}
