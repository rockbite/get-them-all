import { CatmullRomCurve3, Shape, ShapeGeometry, Vector2, Vector3 } from 'three/webgpu';
import { stationColors } from './stationColors';
import { wallPaint } from './stationWallPaint';
import { ClayShapes } from '../arrivals/ClayShapes';
import { ferry } from './StationLayout';
import { stationSurface } from './stationSurface';

// From the rounded stem along the near side and around the transom.
const rim = new CatmullRomCurve3([
  [-1.77,.01],[-1.66,.25],[-1.24,.47],[-.69,.52],[.94,.52],[1.39,.47],[1.57,.31],
  [1.61,0],[1.57,-.31],[1.39,-.47],[.94,-.52],[-.69,-.52],[-1.24,-.47],[-1.66,-.25],
].map(([x,z]) => new Vector3(x,0,z)), true).getPoints(64);
const hullHeight = 1.23;
const cream = 0xf0e6d4, deck = ferry.deckY / hullHeight;
const aperture = (x: number, z: number) =>
  z < 0 && Math.abs(x - ferry.gangwayX) <= ferry.plankWidth / 2;

function hull(s: ClayShapes) {
  type Course = [lengthScale: number, beamScale: number, y: number];
  // Continuous curved side, painted belt, rolled gunwale and shaded inner face of the passenger well.
  const courses: [number, Course, Course][] = [
    [0xb8ad9a,[.955,.83,.024],[.992,.977,.19]],
    [cream,[.992,.977,.19],[1,1,.397]],
    [stationColors[ferry.palette],[1,1,.397],[1.008,1.023,.436]],
    [stationColors[ferry.palette],[1.008,1.023,.436],[1.008,1.023,.53]],
    [cream,[1.008,1.023,.53],[1,1,.593]],
    [cream,[1,1,.593],[.994,.99,.63]],
    [0xf3eadb,[.994,.99,.63],[.96,.87,.63]],
    [0xb6a996,[.96,.87,.63],[.947,.835,.264]],
  ];
  for (const [color, low, high] of courses) {
    function loop([length, beam, y]: Course) {
      return rim.map(({x,z}) => {
        const sheer = .04 * Math.max(0, (-x - .76)) ** 2;
        const h = aperture(x,z) ? Math.min(y,deck) : y;
        return [x * length, h + sheer, z * beam];
      });
    }
    s.part(stationSurface([loop(low), loop(high)]), color, 0, 0, 0);
  }
  const floor = new Shape(rim.map(p => new Vector2(p.x * .957, -p.z * .89)));
  s.part(new ShapeGeometry(floor), 0x9c8e7b, 0, .276, 0, 1, 1, 1, -Math.PI / 2);
  // The foredeck follows the same rounded stem as the painted hull.
  const fore = new Shape();
  fore.moveTo(-.09,-.49); fore.lineTo(-.77,-.49);
  fore.bezierCurveTo(-1.26,-.49,-1.70,-.25,-1.743,0);
  fore.bezierCurveTo(-1.70,.25,-1.26,.49,-.77,.49);
  fore.lineTo(-.09,.49); fore.closePath();
  s.part(new ShapeGeometry(fore, 12), cream, 0, .607, 0, 1, 1, 1, -Math.PI / 2);
}

export function ferryGeometry() {
  const s = new ClayShapes();
  hull(s);
  // Four corners per course. The windshield and wraparound side panes follow the raked wheelhouse.
  function cabin(y: number) {
    const t = (y - .50) / .67;
    const front = -1.22 + .23 * t, back = -.045 - .035 * t, w = .402 - .065 * t;
    return [[front,y,w],[back,y,w],[back,y,-w],[front,y,-w],[front,y,w]];
  }
  const cabinBase = .102;
  for (const [bottom, top, color] of [[.50,.596,cream],[.596,1.076,0x454e49],[1.076,1.17,cream]]) {
    const a = cabin(bottom), b = cabin(top);
    for (let side = 0; side < 4; side++) {
      s.part(stationSurface([a.slice(side,side+2), b.slice(side,side+2)]),
        side === 1 ? cream : color, 0, cabinBase, 0);
    }
  }
  // Narrow ivory pillars separate three tall panes on each side.
  for (const side of [-1,1]) {
    function sidePoint(y: number, t: number, offset = .004) {
      const [front,back] = cabin(y);
      return [front[0] + (back[0]-front[0]) * t, y, side * (front[2]+offset)];
    }
    for (const [start,end] of [[0,.052],[.39,.428],[.675,.714],[.949,1]]) {
      const rows = [.594,1.079].map(y => [sidePoint(y,start), sidePoint(y,end)]);
      s.part(stationSurface(side > 0 ? rows : rows.reverse()), cream, 0, cabinBase, 0);
    }
  }
  s.box(0xf4ebdc, -.53, 1.178 + cabinBase, 0, .99, .057, .72, .028);
  s.cylinder(cream, -.68, 1.37 + cabinBase, 0, .021, .032, .34);
  s.box(cream, -.72, 1.37 + cabinBase, 0, .10, .042, .043);
  // Recessed seats sit against the gunwales, with a clear aisle to the gangplank.
  for (const side of [-1,1]) {
    for (const x of [.20,.61,1.02,1.34]) {
      if (side < 0 && aperture(x,side)) continue;
      s.box(wallPaint, x, .355, side * .269, .28, .108, .268, .039);
      s.box(wallPaint, x, .469, side * .387, .28, .235, .068, .031);
    }
  }
  s.box(0xc9bcaa, ferry.gangwayX, .337, -.34, ferry.plankWidth, .123, .31, .025);
  return s.bake().scale(1, hullHeight, 1);
}
