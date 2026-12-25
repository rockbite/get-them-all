import { CylinderGeometry, Group, Vector3 } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { ClayPart } from '../batch/ClayBatch';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { gangwayGeometry, gondolaDoor, mooringGeometry, propeller, zeppelinGeometry } from './ZeppelinGeometry';
import { zeppelin } from './StationLayout';
import { footprint } from './stationFootprint';
import { TransportStop } from './TransportStop';

export class ZeppelinDock extends TransportStop {
  readonly root=new Group();
  private readonly paint;
  readonly model;
  private readonly craft=new Group();
  private readonly body;
  private readonly door;
  private readonly ramp;
  private readonly blades=propeller();
  private readonly props: ClayPart[]=[];
  private readonly tether;
  private readonly nose=new Vector3(3.26,zeppelin.axisY,0);
  private readonly toMast=new Vector3(zeppelin.mastX,.60,0).sub(this.nose);
  private readonly shadow;
  private shadowStrength=1;

  constructor(art: SceneArt) {
    super(0,-13,1);
    this.paint=art.clay.paint(.86,true);
    this.model=art.clay.part(mooringGeometry(),this.paint);
    this.body=art.clay.part(zeppelinGeometry(),this.paint);
    this.door=art.clay.part(gondolaDoor(),this.paint);
    this.ramp=art.clay.part(gangwayGeometry(),this.paint);
    const rope=new ClayShapes();
    rope.part(new CylinderGeometry(.014,.014,1,6),0x655f53,0,0,0);
    this.tether=art.clay.part(rope.bake(),art.clay.paint(.96));
    this.shadow=footprint(art.shadows,-2.14,.13,4.54,1.08,1.32);
    this.model.geometry.computeBoundingBox();
    this.model.name='Zeppelin landing and mooring post';
    this.vehicle.name='Rescue Zeppelin';
    this.ramp.position.set(zeppelin.doorX,zeppelin.floorY,zeppelin.thresholdZ);
    this.tether.quaternion.setFromUnitVectors(new Vector3(0,1,0),this.toMast.clone().normalize());
    this.shadow.position.y=.012;
    for(const x of [-1.98,1.74]) for(const side of [-1,1]){
      const prop=art.clay.part(this.blades,this.paint);
      prop.position.set(x,zeppelin.axisY-.29,side*1.075);
      this.props.push(prop);
      this.craft.add(prop);
    }
    this.craft.add(this.body,this.door,this.ramp,this.tether);
    this.vehicle.add(this.craft,this.shadow);
    this.root.add(this.model,this.vehicle);
    this.setBoarding(0);
  }

  protected setTravel(distance: number) {
    super.setTravel(distance);
    this.craft.position.y=3.4*distance;
    this.craft.rotation.z=.046*Math.sin(Math.PI*distance);
    this.shadow.opacity= .21*this.shadowStrength*(1-.75*distance);
  }

  protected setBoarding(open: number) {
    // Secure the nose first. Then open the door and telescope the gangway out of the sill.
    const tied=Math.min(1,open/.28), boarded=Math.max(0,(open-.28)/.72);
    this.tether.visible=tied>0;
    this.tether.scale.y=this.toMast.length()*tied;
    this.tether.position.copy(this.nose).addScaledVector(this.toMast,tied/2);
    this.door.position.set(zeppelin.doorX-.63*boarded,0,zeppelin.thresholdZ-.015-.06*boarded);
    this.ramp.visible=boarded>0;
    this.ramp.scale.z=boarded;
    this.ramp.rotation.x=zeppelin.gangwayAngle*boarded;
  }

  override tick(dt:number, waiting:number, interval:number) {
    super.tick(dt,waiting,interval);
    if(!this.vehicle.visible) return;
    const speed=this.phase==='arriving'||this.phase==='departing' ? 17 : 2.3;
    for(const prop of this.props) prop.rotation.z+=dt*speed;
  }

  apply(settings:SceneSettings) {
    this.paint.wall.set(settings.wallColor);
    this.shadowStrength=settings.shadowStrength;
    this.shadow.opacity= .21*this.shadowStrength;
  }

  dispose() {
    for(const mesh of [this.model,this.body,this.door,this.ramp,this.tether]) mesh.geometry.dispose();
    this.blades.dispose();
    this.shadow.dispose();
  }
}
