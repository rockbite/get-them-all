import { CatmullRomCurve3, Color, ExtrudeGeometry, Float32BufferAttribute, Shape, TubeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ClayShapes } from '../arrivals/ClayShapes';
import { helipad } from './StationLayout';
import { stationSurface } from './stationSurface';
import { stationColors } from './stationColors';

const ivory = 0xf0e4d0, trim = stationColors[4], glass = 0x45464b, graphite = 0x525053;
const doorLeft = helipad.doorX - .35, doorRight = helipad.doorX + .35;

// Longitudinal sections from the bubble nose through the elevated tail boom.
const sections = [
  [-1.46,.55,.63,.045], [-1.39,.41,.90,.23], [-1.26,.33,1.18,.39],
  [-1.05,.30,1.44,.475], [-.77,.30,1.59,.505], [-.70,.30,1.615,.51],
  [-.46,.30,1.66,.51], [doorLeft,.30,1.67,.51], [doorRight,.31,1.66,.51],
  [.38,.32,1.65,.50], [.59,.35,1.61,.465], [.72,.40,1.55,.422],
  [.95,.57,1.47,.33], [1.15,.83,1.39,.23], [1.35,1.00,1.35,.167],
  [2.22,1.17,1.42,.099], [2.84,1.30,1.50,.071], [2.92,1.36,1.48,.042],
];
// Width and height around one section, with stations at the window frames and paint line.
const perimeter = [
  [0,0],[-.72,.035],[-.94,.14],[-.99,.235],[-1,.34],[-.985,.75],[-.91,.87],
  [-.72,.95],[-.40,.99],[-.029,1],[.029,1],[.40,.99],[.72,.95],[.91,.87],
  [.985,.75],[1,.34],[.99,.235],[.94,.14],[.72,.035],[0,0],
];

function fuselage() {
  const rows = sections.map(([x, bottom, top, width]) =>
    perimeter.map(([z,h]) => [x, bottom + h * (top - bottom), z * width]));
  const surface = stationSurface(rows);
  const indices = Array.from(surface.index!.array), visible: number[] = [], colors: number[] = [];
  const pigment = new Color();
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < perimeter.length - 1; j++) {
      const x = sections[i][0], z = (perimeter[j][0] + perimeter[j+1][0]) / 2;
      const h = (perimeter[j][1] + perimeter[j+1][1]) / 2;
      if (x === doorLeft && z > 0 && h > .14 && h < .87) continue;
      const windshield = x >= -1.26 && x < -.77 && h > .34 && Math.abs(z) > .02;
      const sideWindow = ((x >= -.70 && x < -.46) || (x >= .38 && x < .59)) && h > .34 && h < .75;
      const belt = x > -1.39 && (x >= 1.15 ? h > .14 && h < .75 : h > .235 && h < .34);
      pigment.setHex(windshield || sideWindow ? glass : belt ? trim : ivory);
      const first = (i * (perimeter.length - 1) + j) * 6;
      for (const index of indices.slice(first, first + 6)) {
        visible.push(index);
        // Soft sky reflection across the curved glazing and a shaded belly below the stripe.
        const f = perimeter[index % perimeter.length][1];
        const light = windshield || sideWindow ? .62 + .61 * f : .83 + .17 * f;
        colors.push(pigment.r * light, pigment.g * light, pigment.b * light);
      }
    }
  }
  surface.setIndex(visible);
  const shell = surface.toNonIndexed();
  surface.dispose();
  shell.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return shell;
}

function pipe(s: ClayShapes, color: number, points: number[][], radius: number) {
  const curve = new CatmullRomCurve3(points.map(([x,y,z]) => new Vector3(x,y,z)));
  s.part(new TubeGeometry(curve, points.length * 3, radius, 8, false), color, 0, 0, 0);
}

export function helicopterGeometry() {
  const s = new ClayShapes();
  for (const side of [-1,1]) {
    const z = side * .54;
    pipe(s, graphite, [[-1.27,.15,z],[-1.12,.055,z],[-.86,.047,z],[.83,.047,z],[1.00,.072,z]], .044);
    for (const x of [-.73,.55]) {
      pipe(s, 0x66615a, [[x,.39,side*.32],[x,.29,side*.43],[x,.08,z]], .035);
    }
  }
  s.oval(ivory, -1.412, .611, 0, .13, .17, .234);
  // The rail for the sliding door sits above the opening; the sill meets the passenger path.
  s.box(0xcabeac, helipad.doorX, helipad.cabinFloor, .02, .75, .052, .99, .026);
  s.box(0x625347, helipad.doorX, .98, -.43, .76, 1.02, .09);
  s.box(0x89715e, .16, .69, -.16, .25, .22, .37, .04);
  s.box(0x96816d, .29, .88, -.16, .08, .42, .37, .033);
  s.box(0xcfc1af, .26, 1.51, .475, 1.30, .038, .04);
  s.oval(ivory, -.18, 1.65, 0, .98, .25, .52);
  s.box(0x706860, -.50, 1.728, 0, .16, .047, .23, .024);
  s.cylinder(0x55504d, -.08, 1.81, 0, .077, .12, .23);
  const fin = new Shape();
  fin.moveTo(2.46,1.32); fin.lineTo(2.69,2.06); fin.lineTo(2.97,2.17);
  fin.lineTo(2.89,1.44); fin.lineTo(2.76,.98); fin.lineTo(2.63,1.02); fin.closePath();
  s.part(new ExtrudeGeometry(fin,{depth:.064,bevelEnabled:true,bevelSize:.024,bevelThickness:.019,bevelSegments:2}),
    ivory, 0, 0, -.032);
  s.oval(ivory, 2.29, 1.32, 0, .31, .065, .90);
  const shell = fuselage(), hardware = s.bake();
  const body = mergeGeometries([shell,hardware])!;
  shell.dispose(); hardware.dispose();
  return body;
}

export function doorGeometry() {
  const s = new ClayShapes();
  s.box(ivory, 0, 1.00, 0, .722, .99, .043, .029);
  s.box(glass, 0, 1.18, .023, .625, .55, .026, .04);
  s.box(trim, 0, .678, .025, .721, .145, .02);
  s.box(0x6b6055, -.244, .835, .026, .096, .028, .027);
  return s.bake();
}

export function rotorGeometry(tail: boolean) {
  const s = new ClayShapes(), radius = tail ? .34 : 1.96;
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;
    const chord = tail ? .085 : .14;
    const outline = new Shape();
    outline.moveTo(.055, -.018); outline.lineTo(radius*.20, -.024);
    outline.lineTo(radius*.29, -chord*.53); outline.lineTo(radius*.97, -chord*.46);
    outline.quadraticCurveTo(radius, -chord*.42, radius, 0);
    outline.lineTo(radius, chord*.27); outline.lineTo(radius*.29, chord*.48);
    outline.lineTo(radius*.20, .024); outline.lineTo(.055,.018); outline.closePath();
    const blade = new ExtrudeGeometry(outline, {depth: tail ? .019 : .027, bevelEnabled: false,
      curveSegments: 3}).rotateX(-Math.PI / 2).rotateY(angle);
    s.part(blade, graphite, 0, 0, 0);
  }
  s.cylinder(tail ? trim : 0x817a70, 0, .018, 0, tail ? .06 : .116, tail ? .063 : .14, tail ? .06 : .094);
  return s.bake();
}
