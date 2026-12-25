import { ExtrudeGeometry, PlaneGeometry, Shape, ShapeGeometry } from 'three/webgpu';
import { stationColors } from './stationColors';
import { wallPaint } from './stationWallPaint';
import { ClayShapes } from '../arrivals/ClayShapes';
import { train } from './StationLayout';
import { stationSurface } from './stationSurface';

const ivory = 0xf5ede2, blue = stationColors[train.palette], windowFrame = 0x857c72;
const doorEdges = train.doors.flatMap(x => [x - train.doorWidth / 2, x + train.doorWidth / 2]);

// X, roof height, half beam. The body keeps its full beam into the cab.
// The near-vertical rounded front below the glass is prominent in the approved study.
const sections = [
  [-2.56, 1.90, .61], ...doorEdges.map(x => [x, 1.90, .61]),
  [.99, 1.88, .61], [1.17, 1.80, .608], [1.29, 1.71, .606],
  [1.55, 1.48, .601], [1.80, 1.18, .597], [1.96, .96, .585],
  [2.10, .76, .565], [2.21, .58, .526], [2.26, .44, .45], [2.27, .33, .35],
];

function roofPoint([x, top, w]: number[], t: number) {
  const crown = Math.max(0, (Math.abs(t) - .72) / .28);
  return [x, top - (top - .18) * .094 * crown * crown, w * t];
}

function windowPane(width: number, height: number) {
  const outline = new Shape(), w = width / 2, h = height / 2, r = .066;
  outline.moveTo(-w + r, -h); outline.lineTo(w - r, -h);
  outline.quadraticCurveTo(w,-h,w,-h+r); outline.lineTo(w,h-r);
  outline.quadraticCurveTo(w,h,w-r,h); outline.lineTo(-w+r,h);
  outline.quadraticCurveTo(-w,h,-w,h-r); outline.lineTo(-w,-h+r);
  outline.quadraticCurveTo(-w,-h,-w+r,-h);
  return new ShapeGeometry(outline, 4);
}

// Compensate for the steep play camera so the reference’s tall side windows and short roof read in portrait.
const carriageHeight = 1.30;
function carriageGeometry(shapes: ClayShapes) {
  return shapes.bake().scale(1, carriageHeight, 1).translate(0, train.deckY * (1 - carriageHeight), 0);
}

export function trainGeometry() {
  const s = new ClayShapes();
  const across = [-1,-.96,-.88,-.72,0,.72,.88,.96,1];
  s.part(stationSurface(sections.map(section => across.map(t => roofPoint(section, t)))), ivory, 0, 0, 0);

  for (const side of [-1, 1]) {
    for (let i = 1; i < sections.length; i++) {
      const rows = sections.slice(i - 1, i + 1);
      const wall = (section: number[], h: number, inset = 0) =>
        [section[0], h, side * (section[2] - inset)];
      function panel(color: number, edge: (section: number[]) => number[][]) {
        s.part(stationSurface(rows.map(section => {
          const points = edge(section);
          return side > 0 ? points.reverse() : points;
        })), color, 0, 0, 0);
      }
      const eave = (r: number[]) => roofPoint(r, side)[1];
      // The lintel and sill continue over the real opening. Sliding leaves retract inside the wall.
      if (side > 0 && train.doors.some(x => rows[0][0] === x - train.doorWidth / 2)) {
        panel(ivory, r => [wall(r, 1.58), wall(r, eave(r))]);
        continue;
      }
      const stripeTop = (r: number[]) => Math.min(.64, eave(r));
      const stripeBase = (r: number[]) => Math.min(.52, stripeTop(r));
      panel(ivory, r => [wall(r, .18, .095), wall(r, .24, .035), wall(r, .32), wall(r, stripeBase(r))]);
      panel(rows[1][0] <= 2.10 ? blue : ivory, r => [wall(r, stripeBase(r)), wall(r, stripeTop(r))]);
      panel(ivory, r => [wall(r, stripeTop(r)), wall(r, eave(r))]);
    }
    const windows = side > 0 ? [[-1.64,.69],[1.01,.29]] : [[-1.64,.69],[.18,.51],[.86,.54]];
    for (const [x, width] of windows) {
      const z = side * train.halfWidth;
      s.part(windowPane(width,.64), windowFrame, x, 1.14, z + side * .006, 1, 1, 1, 0, side > 0 ? 0 : Math.PI);
      s.part(windowPane(width-.036,.598), 0x605855, x, 1.14, z + side * .013, 1, 1, 1, 0, side > 0 ? 0 : Math.PI);
    }
    const glassRows = sections.filter(r => r[0] >= 1.29 && r[0] <= 1.96);
    const glazing = (r: number[], t: number) => {
      const p = roofPoint(r, t);
      p[1] += .013;
      return p;
    };
    const band = side < 0 ? [-.84,-.72,-.024] : [.024,.72,.84];
    s.part(stationSurface(glassRows.map(r => band.map(t => glazing(r,t)))), side < 0 ? 0x534e4d : 0x605958, 0, 0, 0);
    const lightBand = side < 0 ? [-.71,-.45] : [.45,.71];
    const lamps = sections.filter(r => r[0] >= 2.10 && r[0] <= 2.21).map(r => lightBand.map(t => glazing(r,t)));
    s.part(stationSurface(lamps), 0xae9880, 0, 0, 0);
    const cx = (lamps[0][0][0] + lamps[1][1][0]) / 2;
    const cy = (lamps[0][0][1] + lamps[1][1][1]) / 2;
    const cz = (lamps[0][0][2] + lamps[1][1][2]) / 2;
    const lens = lamps.map(row => row.map(([x,y,z]) =>
      [cx + (x-cx)*.73, cy + (y-cy)*.73 + .012, cz + (z-cz)*.76]));
    s.part(stationSurface(lens), 0xffeed7, 0, 0, 0);
  }
  const tip = sections[sections.length - 1];
  s.part(stationSurface([across.map(t => roofPoint(tip,t)),
    across.map(t => [tip[0] - .06, .20, t * (tip[2] - .07)])]), ivory, 0, 0, 0);
  s.box(0x68625a, -.10, .14, 0, 4.15, .16, .97, .07);
  for (const center of train.doors) {
    const doorLeft = center - train.doorWidth / 2, doorRight = center + train.doorWidth / 2;
    s.box(0x79664e, center, train.deckY - .034, 0, train.doorWidth, .068, 1.17);
    s.box(0xc6b79f, center, train.deckY - .012, .56, train.doorWidth, .031, .10);
    s.box(0x5c5145, doorLeft + .16, .47, -.20, .24, .22, .37, .045);
    s.box(0x9f8766, doorLeft + .07, .78, -.20, .08, .50, .37, .033);
    s.box(0x584c40, center, .97, -.44, train.doorWidth, 1.45, .08);
    for (const x of [doorLeft,doorRight]) {
      // Leave a pocket between the cabin liner and the outer jamb for the sliding leaf.
      s.box(0x967f62, x, .93, .025, .055, 1.35, .86);
      s.box(0x958878, x, .92, .586, .030, 1.33, .045);
    }
  }
  return carriageGeometry(s);
}

export function slidingLeafGeometry() {
  const s = new ClayShapes(), width = train.doorWidth / 2;
  s.box(0xe2d7c7, 0, .93, 0, width - .007, 1.36, .046, .027);
  s.part(windowPane(width - .071, .63), windowFrame, 0, 1.19, .030);
  s.part(windowPane(width - .102, .59), 0x60574d, 0, 1.19, .037);
  s.part(new PlaneGeometry(width - .015, .12), blue, 0, .58, .030);
  return carriageGeometry(s);
}

export function platformGeometry() {
  const s = new ClayShapes();
  // The arched concrete shell has a recessed dark back; the train disappears there.
  const outer = 1.19, inner = .98, spring = 1.81, front = train.portalX;
  const depth = 32; // Carry the tunnel past the left edge even in the wide plaza view.
  const shell = new Shape();
  shell.moveTo(-outer, 0); shell.lineTo(-outer, spring);
  shell.absarc(0, spring, outer, Math.PI, 0, true);
  shell.lineTo(outer, 0); shell.lineTo(inner, 0); shell.lineTo(inner, spring);
  shell.absarc(0, spring, inner, 0, Math.PI, false);
  shell.lineTo(-inner, 0); shell.closePath();
  s.part(new ExtrudeGeometry(shell, { depth, bevelEnabled: true, bevelSize: .031, bevelThickness: .036, bevelSegments: 2, curveSegments: 16 }),
    wallPaint, front - depth, 0, 0, 1, 1, 1, 0, Math.PI / 2);
  // A warm concrete rim and a darker soffit give the portal thickness at game scale.
  s.part(new ExtrudeGeometry(shell, { depth: .097, bevelEnabled: true, bevelSize: .025,
    bevelThickness: .025, bevelSegments: 2, curveSegments: 16 }), wallPaint,
    front - .04, 0, 0, 1, 1, 1, 0, Math.PI / 2);
  // The inner arch is in shade even under the plaza’s broad fill light.
  const soffit = (x: number) => Array.from({length: 33}, (_, i) => {
    const a = i / 32 * Math.PI;
    return [x, spring + (inner - .005) * Math.sin(a), (inner - .005) * Math.cos(a)];
  });
  s.part(stationSurface([soffit(front - .61), soffit(front + .037)]), wallPaint, 0, 0, 0);
  const recess = new Shape();
  recess.moveTo(-inner, 0); recess.lineTo(-inner, spring);
  recess.absarc(0, spring, inner, Math.PI, 0, true);
  recess.lineTo(inner, 0); recess.closePath();
  s.part(new ShapeGeometry(recess, 10), 0x453f36, front - .60, 0, 0, 1, 1, 1, 0, Math.PI / 2);
  for (let x = front; x <= 3.19; x += .40) {
    s.box(0xeadecd, x, .013, 0, .074, .021, .90);
  }
  for (const z of [-.41, .41]) {
    s.box(0x918b82, .61, .041, z, 5.65, .047, .072);
    s.box(0xc2beb6, .61, .074, z, 5.65, .025, .054);
  }
  const platform = new Shape();
  platform.moveTo(front, 0); platform.lineTo(1.54, 0); platform.lineTo(1.33, train.deckY);
  platform.lineTo(front, train.deckY); platform.closePath();
  s.part(new ExtrudeGeometry(platform, {depth: .66, bevelEnabled: true, bevelSize: .022,
    bevelThickness: .022, bevelSegments: 2}), wallPaint, 0, 0, train.halfWidth + .07);
  return s.bake();
}
