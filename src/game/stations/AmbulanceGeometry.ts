import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferAttribute, Color, CylinderGeometry } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import { addTransferShelter } from './TransferShelter';
import { ambulance } from './StationLayout';
import { stationColors } from './stationColors';
import { stationSurface } from './stationSurface';
import { wallPaint } from './stationWallPaint';

const ivory = 0xf4e9da, trim = stationColors[ambulance.palette], glass = 0x505252;
const rubber = 0x46433e, alloy = 0xaba59b, cabin = 0x665d53;
const wheels = [-1.04, .97];

export function ambulanceBody() {
  const s = new ClayShapes();
  // Each section carries the sill, painted belt, shoulder and rounded roof around the van.
  const profile = [
    [-1.65,.58,.45], [-1.59,.72,.51], [-1.40,.83,.55], [-1.34,.86,.56],
    [-.88,1.45,.59], [-.77,1.52,.60], [-.54,1.56,.61],
    [1.28,1.56,.61], [1.43,1.53,.60], [ambulance.rear,1.46,.57],
  ];
  const stations = new Set(profile.map(([x]) => x));
  for (const axle of wheels) {
    for (let i = 0; i <= 12; i++) stations.add(axle + .29 * Math.cos(i*Math.PI/12));
  }
  const xs = [...stations].sort((a,b) => a-b);
  const rows = xs.map(x => {
    const end = profile.findIndex(([px]) => px >= x);
    const a = profile[Math.max(0,end-1)], b = profile[end];
    const t = (x-a[0])/(b[0]-a[0] || 1);
    const height = a[1]+(b[1]-a[1])*t, width = a[2]+(b[2]-a[2])*t;
    const distance = Math.min(...wheels.map(axle => Math.abs(x-axle)));
    const sill = .27 + Math.sqrt(Math.max(0,.29**2-distance**2));
    const belt = Math.min(.64, height-.14);
    const half = [[sill,width-.013],[Math.max(sill+.003,belt-.115),width],
      [Math.max(sill+.006,belt),width],[height-.15,width],
      [height-.075,width-.021],[height-.027,width-.070],[height,width-.143]];
    return [...half.map(([y,z])=>[x,y,-z]), ...half.slice().reverse().map(([y,z])=>[x,y,z])];
  });
  const surface = stationSurface(rows);
  const shell = surface.toNonIndexed();
  surface.dispose();
  const colors = new Float32Array(shell.getAttribute('position').count*3), shade = new Color();
  for (let i=0; i<xs.length-1; i++) {
    for (let j=0; j<13; j++) {
      const windshield = xs[i] >= -1.34 && xs[i+1] <= -.88 && j>=5 && j<=7;
      shade.setHex(windshield ? glass : j===1 || j===11 ? trim : ivory);
      const start=(i*13+j)*6;
      for (let k=start; k<start+6; k++) shade.toArray(colors,k*3);
    }
  }
  s.box(ivory,-1.62,.446,0,.10,.31,.87,.048);
  s.box(rubber,-1.65,.32,0,.095,.089,.85,.029);
  // An open rear shell with a bulkhead forward of the doorway gives the cabin real depth.
  s.box(cabin,1.02,.79,0,.09,.91,1.11,.025);
  s.box(cabin,.37,.31,0,2.42,.095,1.12,.028);
  s.box(rubber,ambulance.rear+.025,.235,0,.20,.074,1.10,.026);
  for (const side of [-1,1]) {
    // Side glass follows the swept A-pillar, leaving an ivory frame up to the roof.
    const glassRows = [
      [[-1.26,.862,side*.578],[-.68,.862,side*.616]],
      [[-.867,1.365,side*.601],[-.68,1.365,side*.616]],
    ];
    if (side<0) glassRows.reverse();
    s.part(stationSurface(glassRows),glass,0,0,0);
    s.box(rubber,-1.22,.89,side*.59,.118,.15,.077,.034);
    s.box(cabin,-.64,.73,side*.61,.08,.035,.022,.009);
    s.box(0xece0c5,-1.65,.525,side*.35,.025,.071,.12,.012);
    s.box(trim,ambulance.rear-.04,1.43,side*.48,.10,.083,.13,.027);
    s.box(ivory,ambulance.rear-.014,.88,side*.553,.064,1.05,.065,.025);
    s.box(trim,ambulance.rear+.014,.56,side*.545,.045,.175,.067,.018);
    for (const x of wheels) {
      s.part(new CylinderGeometry(.258,.258,.125,20),rubber,x,.258,side*.53,1,1,1,Math.PI/2);
      s.part(new CylinderGeometry(.145,.145,.020,16),alloy,x,.258,side*.600,1,1,1,Math.PI/2);
    }
  }
  s.box(ivory,-.54,1.595,0,.156,.086,.86,.036);
  for (const side of [-1,1]) s.box(trim,-.54,1.605,side*.326,.161,.088,.246,.033);
  shell.setAttribute('color',new BufferAttribute(colors,3));
  const extra=s.bake(), result=mergeGeometries([shell,extra])!;
  shell.dispose(); extra.dispose();
  return result;
}

// The origin is the hinge. Mirroring the mesh makes a matched pair of rear doors.
export function ambulanceDoor() {
  const s=new ClayShapes();
  s.box(ivory,0,.898,-.252,.07,1.054,.50,.045);
  for (const x of [-.039,.039]) {
    s.box(glass,x,1.095,-.25,.022,.39,.34,.03);
    s.box(trim,x,.598,-.252,.014,.089,.48,.009);
    s.box(rubber,x,.796,-.398,.017,.076,.028,.009);
  }
  return s.bake();
}

export function ambulanceLanding() {
  const s=new ClayShapes();
  s.box(wallPaint,ambulance.rear+.58,.065,0,1.03,.13,1.47,.064);
  // A low call point stands to one side of the landing, clear of both open doors.
  addTransferShelter(s, ambulance.transfer, trim);
  const postX=ambulance.rear+.75;
  s.box(wallPaint,postX,.32,-.91,.34,.64,.22,.065);
  s.box(trim,postX,.48,-.795,.225,.21,.021,.026);
  s.box(ivory,postX,.48,-.780,.130,.043,.010,.006);
  s.box(ivory,postX,.48,-.778,.043,.130,.010,.006);
  return s.bake();
}
