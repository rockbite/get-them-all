import { Group, MathUtils, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, TSL } from 'three/webgpu';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { starship } from './StationLayout';
import { armGeometry, boosterGeometry, carriageGeometry, exhaustGeometry, liftDoor, transferPassage, towerAndMount, upperShipGeometry } from './StarshipGeometry';
import { footprint } from './stationFootprint';
import { TransportStop } from './TransportStop';

const mounted = .41 + starship.boosterHeight, caught = mounted+.35, docked = .42;
const contact = .52-.106;
const step = MathUtils.smoothstep;
const mix = MathUtils.lerp;

export class StarshipPad extends TransportStop {
  override get motionObject() { return this.ship; }
  readonly root = new Group();
  private readonly paint;
  // The booster is revealed from the ground up and the plume is unlit: each keeps its own shader.
  private readonly boosterPaint = new MeshStandardNodeMaterial({vertexColors:true,roughness:.62});
  private readonly plumePaint = new MeshBasicNodeMaterial({vertexColors:true});
  private readonly reveal = TSL.uniform(0);
  readonly model;
  private readonly carriage;
  private readonly arms;
  private readonly ship;
  private readonly booster = new Mesh(boosterGeometry(),this.boosterPaint);
  private readonly door;
  private readonly passage;
  private readonly plume = new Mesh(exhaustGeometry(),this.plumePaint);
  private readonly shadow;

  constructor(art: SceneArt) {
    super(0,0,1,{away:.085,arriving:.26,opening:.07,closing:.065,departing:.43});
    this.paint = art.clay.paint(.68,true);
    this.model = art.clay.part(towerAndMount(),this.paint);
    this.carriage = art.clay.part(carriageGeometry(),this.paint);
    this.arms = [-1,1].map(side=>art.clay.part(armGeometry(side),this.paint));
    this.ship = art.clay.part(upperShipGeometry(),this.paint);
    this.door = art.clay.part(liftDoor(),this.paint);
    this.passage = art.clay.part(transferPassage(),this.paint);
    this.shadow = footprint(art.shadows,starship.mastX-.1,.08,starship.shipX-starship.mastX+.3,1.02,.51);
    // Preserve the concept's tall stack in the game's elevated orthographic camera.
    this.root.scale.y=starship.heightScale;
    this.vehicle.name='Starship flight';
    this.ship.name='Returning Starship';
    this.booster.name='Super Heavy booster';
    this.plume.name='Engine plume';
    this.model.name='Stage 0 launch tower and mount';
    this.model.geometry.computeBoundingBox();
    this.boosterPaint.outputNode=this.plumePaint.outputNode=art.output;
    this.boosterPaint.maskNode=TSL.positionLocal.y.lessThanEqual(this.reveal);
    this.ship.position.x=this.booster.position.x=this.plume.position.x=starship.shipX;
    this.carriage.position.set(starship.mastX,caught+contact,0);
    this.arms.forEach((arm,i)=>arm.position.set(.30,0,(i*2-1)*.37));
    this.carriage.add(...this.arms);
    this.passage.position.x=starship.mastX+.31;
    this.door.position.z=.63;
    this.shadow.position.y=.012;
    this.vehicle.add(this.ship,this.booster,this.plume);
    this.root.add(this.model,this.shadow,this.vehicle,this.carriage,this.door,this.passage);
    this.grip(0);
    this.setBoarding(0);
  }

  private grip(closed:number) {
    this.arms.forEach((arm,i)=>{ arm.rotation.y=(1-i*2)*(1-closed)*.49; });
  }

  protected setBoarding(open:number) {
    this.passage.visible=open>0;
    this.passage.scale.x=step(open,0,.52);
    const doorOpen=step(open,.45,1);
    this.door.position.x=starship.mastX-.64*doorOpen;
    this.door.position.z=.63-.065*doorOpen;
  }

  private exhaust(base:number, strength:number) {
    this.plume.visible=strength>.015;
    this.plume.position.y=base-.018;
    this.plume.scale.set(.84*strength,.87*strength,.84*strength);
  }

  protected setTravel(distance:number) {
    // The parent clock supplies eased travel. The same phase joins cleanly at a catch or ignition.
    if(this.phase==='departing'){
      const raised=step(distance,0,.30);
      const appear=step(distance,.32,.49);
      const seated=step(distance,.51,.59);
      const clear=step(distance,.59,.71);
      const flight=step(distance,.73,1);
      const altitude=36*flight*flight;
      this.ship.position.y=mix(docked,mounted+.16,raised)-.16*seated+altitude;
      this.booster.visible=appear>0;
      this.booster.position.y=.41+altitude;
      this.reveal.value=appear*(starship.boosterHeight+.04);
      this.carriage.position.y=mix(this.ship.position.y-altitude+contact,caught+contact,clear);
      this.grip(1-clear);
      this.exhaust(this.booster.position.y,step(distance,.705,.80)*(1-.34*flight));
      return;
    }
    const arrival=1-distance;
    const descend=step(arrival,0,.49), capture=step(arrival,.46,.61), lower=step(arrival,.63,1);
    this.ship.position.y=mix(caught+32,caught,descend)-(caught-docked)*lower;
    this.booster.visible=false;
    this.carriage.position.y=caught+contact-(caught-docked)*lower;
    this.grip(capture);
    this.exhaust(this.ship.position.y,.54*(1-step(arrival,.40,.56)));
  }

  override parkForPreview() {
    super.parkForPreview();
    this.ship.position.y=mounted;
    this.booster.position.y=.41;
    this.booster.visible=true;
    this.reveal.value=starship.boosterHeight+.04;
    this.carriage.position.y=mounted+contact;
    this.grip(1);
    this.exhaust(0,0);
    this.setBoarding(0);
  }

  apply(settings:SceneSettings) {
    this.paint.wall.set(settings.wallColor);
    this.shadow.opacity=.24*settings.shadowStrength;
  }

  dispose() {
    for(const mesh of [this.model,this.carriage,...this.arms,this.ship,this.booster,this.door,this.passage,this.plume]) mesh.geometry.dispose();
    this.shadow.dispose();
    this.boosterPaint.dispose();
    this.plumePaint.dispose();
  }
}
