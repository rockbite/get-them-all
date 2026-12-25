import { ExtrudeGeometry, LatheGeometry, Shape, Vector2 } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import { zeppelin } from './StationLayout';
import { stationColors } from './stationColors';
import { wallPaint } from './stationWallPaint';

const cream = 0xf3e6d2, trim = stationColors[zeppelin.palette], glass = 0x536065;
const metal = 0x96968b, cabin = 0x504b40;
const doorWidth = .57;

function tailFin(shapes: ClayShapes, rotation: number) {
  // Swept leading edge, clipped trailing edge, rounded perimeter.
  const outline = new Shape();
  outline.moveTo(-2.15,.33);
  outline.lineTo(-3.21,1.14);
  outline.quadraticCurveTo(-3.25,1.18,-3.32,1.18);
  outline.lineTo(-3.55,1.18);
  outline.quadraticCurveTo(-3.61,1.18,-3.60,1.10);
  outline.lineTo(-3.45,.11);
  outline.lineTo(-2.15,.11);
  outline.closePath();
  const fin = new ExtrudeGeometry(outline,{depth:.07,bevelEnabled:true,bevelSize:.026,bevelThickness:.021,bevelSegments:2,curveSegments:4});
  fin.translate(0,0,-.035);
  fin.scale(.98,.91,1);
  shapes.part(fin,trim,0,zeppelin.axisY,0,1,1,1,rotation);
}

export function zeppelinGeometry() {
  const s=new ClayShapes();
  // Longitudinal gores give the ivory envelope its quiet bands of light.
  const profile: Vector2[]=[];
  for(let i=0;i<=36;i++){
    const u=i*Math.PI/36;
    profile.push(new Vector2(Math.sin(u)*(.95-.12*Math.cos(u)), -3.24*Math.cos(u)));
  }
  const hull=new LatheGeometry(profile,16);
  const smooth=hull.toNonIndexed(), normal=smooth.getAttribute('normal').clone();
  hull.dispose();
  smooth.computeVertexNormals();
  const facet=smooth.getAttribute('normal');
  for(let i=0;i<facet.count;i++) facet.setXYZ(i,.42*facet.getX(i)+.58*normal.getX(i),
    .42*facet.getY(i)+.58*normal.getY(i),.42*facet.getZ(i)+.58*normal.getZ(i));
  smooth.normalizeNormals();
  s.part(smooth,cream,0,zeppelin.axisY,0,1.14,.99,1.04,0,0,-Math.PI/2);
  for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2]) tailFin(s,angle);
  s.oval(trim,3.12,zeppelin.axisY,0,.31,.57,.57);
  for(const x of [-1.98,1.74]) for(const side of [-1,1]){
    s.oval(cream,x,zeppelin.axisY-.29,side*.80,.33,.29,.43);
    s.cylinder(metal,x,zeppelin.axisY-.29,side*.97,.082,.082,.20,Math.PI/2);
  }

  const {doorX, floorY, thresholdZ}=zeppelin, center=.33, width=1.03;
  const z=thresholdZ-width/2;
  s.box(cream,center,1.62,z,2.62,.24,width,.115);
  s.box(cream,center,floorY-.068,z,2.56,.14,width,.068);
  for(const x of [-.915,1.575]) s.box(cream,x,1.18,z,.13,.90,width-.06,.062);
  s.box(cream,center,1.16,z-width/2+.033,2.5,.9,.067,.03);
  // Set the cabin bulkhead just inside the jamb so the opening reads from the steep game camera.
  s.box(cabin,doorX,1.17,thresholdZ-.113,doorWidth+.034,.86,.048,.026);
  for (const side of [-1,1]) {
    s.box(0xb5a997,doorX+side*doorWidth/2,1.15,thresholdZ-.057,.023,.81,.10,.01);
  }
  const panels=[[-.94,doorX-doorWidth/2],[doorX+doorWidth/2,1.60]];
  for(const [start,end] of panels){
    s.box(cream,(start+end)/2,1.14,thresholdZ-.032,end-start,.86,.064,.032);
    const count=Math.max(1,Math.round((end-start)/.30));
    for(let i=0;i<count;i++) {
      const x=start+(i+.5)*(end-start)/count;
      s.box(glass,x,1.30,thresholdZ+.006,(end-start)/count-.043,.35,.016,.017);
    }
  }
  s.box(metal,doorX,floorY-.022,thresholdZ,doorWidth,.044,.13,.014);
  return s.bake();
}

export function gondolaDoor() {
  const s=new ClayShapes();
  s.box(cream,0,1.14,0,doorWidth,.85,.041,.029);
  s.box(glass,0,1.30,.025,doorWidth-.14,.35,.015,.016);
  return s.bake();
}

export function propeller() {
  const s=new ClayShapes();
  for(const sign of [-1,1]) s.oval(trim,0,sign*.145,0,.127,.30,.064);
  s.oval(metal,0,0,0,.14,.14,.095);
  return s.bake();
}

export function gangwayGeometry() {
  const s=new ClayShapes(), length=zeppelin.gangwayLength;
  s.box(0xd0c5ae,0,-.040,length/2,.61,.079,length,.031);
  for(const side of [-1,1]){
    const x=.307*side;
    s.box(metal,x,.15,length/2,.027,.026,length,.008);
    for(const z of [.06,length*.53,length-.06]) s.cylinder(metal,x,.071,z,.012,.012,.16,0,6);
  }
  return s.bake();
}

export function mooringGeometry() {
  const s=new ClayShapes(), x=zeppelin.mastX;
  s.cylinder(wallPaint,x,.064,0,.19,.25,.128,0,20);
  s.cylinder(wallPaint,x,.33,0,.112,.145,.49,0,20);
  s.cylinder(wallPaint,x,.61,0,.135,.135,.09,0,20);
  s.box(wallPaint,zeppelin.doorX,.059,zeppelin.landingZ,.85,.118,1.13,.057);
  return s.bake();
}
