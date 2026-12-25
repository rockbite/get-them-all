import { BoxGeometry, Color, ExtrudeGeometry, LatheGeometry, Quaternion, Shape, Vector2, Vector3 } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import { starship } from './StationLayout';
import { stationColors } from './stationColors';
import { wallPaint } from './stationWallPaint';

const steel = 0xc2beb5, trim = 0x87857e, shield = 0x565653, iron = 0x6a6962;
const frame = 0x898b84, carriage = 0x6d8082;
const up = new Vector3(0,1,0);

function beam(s: ClayShapes, color: number, a: number[], b: number[], width: number) {
  const start = new Vector3(...a), end = new Vector3(...b);
  const axis = end.clone().sub(start);
  const shape = new BoxGeometry(width,axis.length(),width);
  shape.applyQuaternion(new Quaternion().setFromUnitVectors(up,axis.normalize()));
  const middle = start.lerp(end,.5);
  s.part(shape,color,middle.x,middle.y,middle.z);
}

export function towerAndMount() {
  const s = new ClayShapes(), { mastX, shipX, towerHeight } = starship, half = .33;
  s.box(wallPaint,mastX,.095,0,1.03,.19,1.12,.075);
  for (const dx of [-half,half]) for (const z of [-half,half]) {
    s.box(frame,mastX+dx,towerHeight/2,z,.096,towerHeight,.096,.015);
  }
  const bays=6;
  for(let i=0;i<bays;i++){
    const y=.14+i*(towerHeight-.14)/bays, top=.14+(i+1)*(towerHeight-.14)/bays;
    for(const side of [-1,1]){
      const lo=mastX-half, hi=mastX+half;
      s.box(frame,mastX,top,side*half,.76,.074,.074,.01);
      s.box(frame,mastX+side*half,top,0,.074,.074,.76,.01);
      beam(s,frame,[lo,y,side*half],[hi,top,side*half],.060);
      if(side>0) beam(s,frame,[hi,y,side*half],[lo,top,side*half],.060);
      beam(s,frame,[mastX+side*half,y,-half],[mastX+side*half,top,half],.060);
    }
  }
  // The public lift at the foot of the tower is the passenger exit.
  s.box(carriage,mastX,.98,.35,.84,.13,.62,.035);
  s.box(0x4b4c47,mastX,.54,.34,.69,.80,.08,.016);
  for(const sign of [-1,1]) s.box(frame,mastX+sign*.375,.55,.39,.086,.84,.57,.028);
  s.box(wallPaint,mastX,.064,.81,.94,.128,.70,.052);
  s.cylinder(iron,shipX,.078,0,.69,.73,.156,0,24);
  for(let i=0;i<6;i++){
    const a=2*Math.PI*i/6;
    s.box(trim,shipX+.50*Math.cos(a),.23,.5*Math.sin(a),.14,.23,.15,.021);
  }
  s.cylinder(trim,shipX,.354,0,.64,.65,.106,0,28);
  return s.bake();
}

function turned(s: ClayShapes, profile: number[][], color: number, inset=0, angle=0, sweep=2*Math.PI) {
  const rings=profile.map(([y,r])=>new Vector2(r+inset,y));
  s.part(new LatheGeometry(rings,32,angle,sweep),color,0,0,0);
}

function flap(s: ClayShapes, sign: number, upper: boolean) {
  const bottom=upper ? 2.17 : .09;
  const shape=new Shape();
  shape.moveTo(sign*.34,bottom);
  shape.lineTo(sign*(upper?.69:.77),bottom+.025);
  shape.lineTo(sign*(upper?.66:.75),bottom+(upper?.30:.45));
  shape.lineTo(sign*.33,bottom+(upper?.82:.96));
  shape.closePath();
  const g=new ExtrudeGeometry(shape,{depth:.061,bevelEnabled:true,bevelSegments:2,bevelSize:.026,bevelThickness:.019});
  s.part(g,shield,0,0,-.04);
}

// Broad brushed-steel highlights follow the cylinder normals, using the game's vertex-color material.
function finishSteel(shapes: ClayShapes) {
  const geometry=shapes.bake(), normal=geometry.getAttribute('normal'), color=geometry.getAttribute('color');
  const metal=new Color(steel);
  for(let i=0;i<color.count;i++){
    if(Math.abs(color.getX(i)-metal.r)>.001 || Math.abs(color.getY(i)-metal.g)>.001) continue;
    const facing=.88*normal.getZ(i)-.48*normal.getX(i);
    const band=Math.exp(-(((facing-.91)/.145)**2));
    const light=.76+.21*Math.max(0,facing)+.31*band;
    color.setXYZ(i,metal.r*light,metal.g*light,metal.b*(light+.025));
  }
  return geometry;
}

export function upperShipGeometry() {
  const s=new ClayShapes();
  const profile=[[0,.36],[.05,.40],[.17,.43],[1.94,.43],[2.17,.424],
    [2.38,.40],[2.60,.35],[2.82,.27],[3.03,.17],[3.22,.057],[3.29,.008],[3.295,0]];
  turned(s,profile,steel);
  turned(s,profile.slice(1,-1),0x676867,.003,1.18,1.65);
  s.cylinder(stationColors[starship.palette],0,.052,0,.415,.398,.103,0,32);
  for(const sign of [-1,1]){
    flap(s,sign,false); flap(s,sign,true);
    // Catch pins sit on the two padded arms.
    s.box(trim,0,.52,sign*.421,.21,.105,.15,.022);
  }
  return finishSteel(s);
}

export function boosterGeometry() {
  const s=new ClayShapes(), h=starship.boosterHeight;
  turned(s,[[0,.38],[.08,.428],[.20,.442],[h-.21,.442],[h-.12,.436],[h,.406]],steel);
  s.cylinder(iron,0,h-.084,0,.436,.438,.16,0,32);
  s.cylinder(stationColors[starship.palette],0,.14,0,.441,.452,.13,0,32);
  for(let k=0;k<4;k++){
    const a=k*Math.PI/2+.47;
    // Short perforated fins below the interstage. Openings stay visible at play scale.
    const rail=(u:number,y:number,w:number,height:number) => {
      const g=new BoxGeometry(w,height,.065);
      g.rotateY(-a);
      s.part(g,shield,Math.cos(a)*(.43+u),y,Math.sin(a)*(.43+u));
    };
    for (const y of [h-.54,h-.43,h-.32]) rail(.147,y,.292,.035);
    for (const u of [.017,.106,.198,.279]) rail(u,h-.43,.026,.23);
  }
  return finishSteel(s);
}

export function carriageGeometry() {
  const s=new ClayShapes();
  s.box(carriage,0,0,0,.89,.43,.91,.044);
  for(const z of [-.48,.48]) s.box(trim,0,0,z,.53,.28,.057,.028);
  return s.bake();
}

// The fork opens about its own pivot on the carriage. Its padded tip sits under a catch pin.
export function armGeometry(side: number) {
  const s=new ClayShapes();
  const reach=starship.shipX-starship.mastX-.30;
  beam(s,carriage,[0,0,0],[reach*.62,.035,side*.14],.128);
  beam(s,frame,[reach*.62,.035,side*.14],[reach+.14,.035,side*.10],.105);
  beam(s,carriage,[.06,-.16,0],[reach*.61,-.01,side*.14],.077);
  s.box(iron,reach,.084,side*.10,.37,.048,.16,.014);
  return s.bake();
}

export function transferPassage() {
  const s=new ClayShapes(), length=starship.shipX-starship.mastX-.69;
  s.box(trim,length/2,.51,0,length,.12,.42,.025);
  s.box(frame,length/2,.89,0,length,.65,.38,.045);
  s.box(shield,length/2,1.01,.193,length-.08,.19,.012,.016);
  return s.bake();
}

export function liftDoor() {
  const s=new ClayShapes();
  s.box(trim,0,.54,0,.64,.77,.050,.023);
  s.box(shield,0,.72,.028,.47,.19,.013,.013);
  return s.bake();
}

export function exhaustGeometry() {
  const s=new ClayShapes();
  turned(s,[[-1,0],[-.68,.073],[-.28,.135],[-.08,.148],[0,.105]],0xeeb480);
  turned(s,[[-.52,.007],[-.28,.105],[-.10,.16],[0,.116]],0xffebc8);
  return s.bake();
}
