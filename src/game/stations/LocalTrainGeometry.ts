import { CylinderGeometry, PlaneGeometry } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import { localTrain } from './StationLayout';
import { stationColors } from './stationColors';
import { wallPaint } from './stationWallPaint';

const olive = stationColors[localTrain.palette], cream = 0xf1e5d2;
const frame = 0x4c4943, wheel = 0x393937, glass = 0x585854, vent = 0x65664d;
const rear = -5.06, coachEnd = -.73;

function bogie(shapes: ClayShapes, x: number) {
  shapes.box(frame, x, .24, 0, .72, .22, .91, .045);
  for (const axle of [x-.22, x+.22]) {
    for (const side of [-1, 1]) {
      shapes.part(new CylinderGeometry(.185,.185,.105,16), wheel, axle, .235, side*.45, 1,1,1, Math.PI/2);
      shapes.part(new CylinderGeometry(.10,.10,.018,12), frame, axle, .235, side*.512, 1,1,1, Math.PI/2);
    }
  }
}

export function localTrainGeometry() {
  const s = new ClayShapes();
  // A short hood at the head and a longer hood behind the central cream cab.
  s.box(frame,1.04,.415,0,3.05,.22,1.04,.070);
  for (const x of [.00,2.04]) bogie(s,x);
  s.box(olive,1.04,.67,0,2.92,.43,1.00,.060);
  s.box(olive,.14,1.15,0,1.06,1.01,.98,.09);
  s.box(olive,1.98,1.12,0,.95,.95,.98,.09);
  s.box(olive,1.10,1.13,0,.89,1.08,1.06,.049);
  s.box(cream,1.10,1.76,0,.89,.66,1.07,.048);
  s.box(cream,1.10,2.10,0,.95,.087,1.13,.043);
  for (const side of [-1,1]) {
    for (const x of [.895,1.31]) s.box(glass,x,1.76,side*.538,.337,.455,.018,.030);
    for (const end of [.647,1.553]) {
      s.box(glass,end,1.76,side*.238,.018,.45,.383,.025);
    }
    for (const center of [-.15,.15,.45,1.79,2.10]) {
      s.box(vent,center,1.15,side*.493,.193,.34,.014,.012);
      for (const y of [1.055,1.15,1.245]) s.box(olive,center,y,side*.503,.171,.018,.010,.005);
    }
    s.box(frame,2.58,.43,side*.32,.13,.10,.14,.034);
  }
  s.part(new CylinderGeometry(.114,.114,.087,16), olive,2.46,1.39,0,1,1,1,0,0,Math.PI/2);
  s.part(new CylinderGeometry(.080,.080,.018,16),0xf7dfac,2.512,1.39,0,1,1,1,0,0,Math.PI/2);
  // The coupler and narrow vestibule leave daylight between the two silhouettes.
  s.box(frame,-.596,.42,0,.42,.12,.22,.028);
  const center = (rear+coachEnd)/2, length = coachEnd-rear;
  // Stack the frame below the deck so only the floor is visible through the open doors.
  s.box(frame,center,localTrain.deckY-.12,0,length,.08,.91,.055);
  for (const x of [rear+.52,coachEnd-.50]) bogie(s,x);
  s.box(0x857969,center,localTrain.deckY-.04,0,length,.08,1.10,.025);
  s.box(cream,center,1.88,0,length+.045,.22,1.19,.105);
  for (const x of [rear+.052,coachEnd-.052]) {
    s.box(cream,x,1.11,0,.104,1.35,1.12,.040);
    s.box(frame,x + (x<center ? -.065 : .065),1.02,0,.095,.89,.70,.066);
  }
  function sidePanel(left: number, right: number, side: number) {
    const width = right-left, x = (left+right)/2;
    s.box(cream,x,1.11,side*.548,width,1.35,.074,.030);
    s.box(olive,x,.59,side*.588,width,.109,.014,.006);
  }
  sidePanel(rear,coachEnd,-1);
  let left = rear;
  for (const x of localTrain.doors) {
    sidePanel(left, x - localTrain.doorWidth / 2, 1);
    left = x + localTrain.doorWidth / 2;
    s.box(0x635e51,x,1.12,-.27,localTrain.doorWidth+.06,1.39,.07,.018);
    s.box(cream,x,1.77,.55,localTrain.doorWidth,.11,.07,.023);
    s.box(frame,x,localTrain.deckY-.03,.58,localTrain.doorWidth,.07,.13,.014);
  }
  sidePanel(left,coachEnd,1);
  for (const side of [-1,1]) {
    const windows = side > 0 ? [-3.64,-3.03,-2.42] : [-4.61,-3.86,-3.11,-2.36];
    for (const x of windows) s.box(glass,x,1.30,side*.59,.50,.52,.022,.036);
  }
  return s.bake();
}

export function coachDoorGeometry() {
  const s=new ClayShapes(), width=localTrain.doorWidth;
  s.box(cream,0,1.095,0,width,1.32,.047,.029);
  s.box(glass,0,1.30,.027,width-.18,.48,.014,.031);
  s.part(new PlaneGeometry(width - .012, .109), olive, 0, .59, .030);
  return s.bake();
}

export function localPlatformGeometry() {
  const s=new ClayShapes(), { trackStart, bufferX, platformEnd, platformHeight }=localTrain;
  // Stop the rails at the buffer. A thin flange gives each rail a readable steel head.
  const length=bufferX-trackStart, center=(trackStart+bufferX)/2;
  for (const side of [-1,1]) {
    s.box(0x777670,center,.042,side*.45,length,.074,.080,.01);
    s.box(0x938e82,center,.089,side*.45,length,.023,.102,.008);
    s.box(wallPaint,bufferX,.234,side*.58,.19,.46,.21,.041);
    s.box(wallPaint,bufferX+.17,.175,side*.58,.40,.105,.15,.028,-.85);
  }
  s.box(wallPaint,bufferX,.427,0,.23,.19,1.40,.046);
  s.box(wallPaint,(rear+platformEnd)/2,platformHeight/2,1.17,platformEnd-rear,platformHeight,1.14,.092);
  return s.bake();
}
