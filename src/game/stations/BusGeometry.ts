import { CylinderGeometry } from 'three/webgpu';
import { wallPaint } from './stationWallPaint';
import { ClayShapes } from '../arrivals/ClayShapes';
import { busPalette } from './stationColors';

import { bus } from './StationLayout';

const { ivory, trim, metal, tire } = busPalette;
const glass = 0x84949b;

export function stopGeometry() {
  const s = new ClayShapes();
  const signX = 1.35, signZ = 1.62;
  s.cylinder(metal, signX, .69, signZ, .035, .042, 1.38);
  s.box(ivory, signX, 1.48, signZ, .48, .48, .074, .027);
  for (const face of [-1, 1]) {
    const z = signZ + face * .043;
    s.box(trim, signX, 1.50, z, .31, .24, .015, .023);
    s.box(ivory, signX, 1.54, z + face * .011, .23, .085, .015);
    for (const side of [-1, 1]) s.box(trim, signX + side * .105, 1.365, z, .056, .073, .014);
  }
  s.box(wallPaint, -.07, .37, 1.85, 1.32, .095, .39, .024);
  for (const x of [-.55, .40]) s.box(wallPaint, x, .17, 1.85, .069, .34, .29);
  return s.bake();
}

export function vehicleGeometry() {
  const s = new ClayShapes(), h = bus.length / 2, z = bus.halfTrack;
  s.box(ivory, 0, .25, 0, bus.length, .16, z * 2, .035);
  s.box(ivory, 0, 1.50, 0, bus.length, .115, z * 2 + .035, .04);
  s.box(0x77756e, 0, .345, 0, bus.length - .1, .04, z * 2 - .1);

  for (const side of [-1, 1]) {
    s.box(ivory, side * (h - .045), .88, 0, .09, 1.21, z * 2, .026);
    s.box(glass, side * h, 1.05, 0, .022, .64, 1.14, .024);
  }
  function panels(a: number, b: number, side: number) {
    const width = b - a, center = (a + b) / 2;
    s.box(ivory, center, .87, side * z, width, 1.19, .066);
    s.box(trim, center, .72, side * (z + .035), width, .038, .014);
    const panes = Math.max(1, Math.round(width / .65));
    for (let i = 0; i < panes; i++) {
      s.box(glass, a + (i + .5) * width / panes, 1.10, side * (z + .037),
        width / panes - .052, .61, .022, .024);
    }
  }
  for (const side of bus.doorSides) {
    let start = -h;
    for (const x of bus.doorXs) {
      panels(start, x - bus.doorWidth / 2, side);
      start = x + bus.doorWidth / 2;
    }
    panels(start, h, side);
  }
  for (const x of [-1.68, .79]) for (const side of [-1, 1]) {
    s.part(new CylinderGeometry(.275, .275, .108, 16), tire, x, .275, side * z, 1,1,1, Math.PI / 2);
    s.part(new CylinderGeometry(.147, .147, .015, 16), metal, x, .275, side * (z + .06), 1,1,1, Math.PI / 2);
  }
  return s.bake();
}

// Two hinged leaves fold inward against one jamb at each doorway.
export function doorLeafGeometry() {
  const s = new ClayShapes(), width = bus.doorWidth / 2;
  s.box(0xc3c8c7, 0, .88, 0, width, 1.12, .047);
  s.box(glass, 0, 1.07, .026, width - .041, .64, .012);
  return s.bake();
}
