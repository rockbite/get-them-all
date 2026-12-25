import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardNodeMaterial,
  Quaternion, Vector3, type Node } from 'three/webgpu';
import { ClayShapes } from './ClayShapes';
import { isFriend, Visitor, visitorColors } from '#rules/arrivals/Visitors';

const cream = 0xffe1b6, dark = 0x574b43, gold = 0xeeb240;
function costume(kind: Visitor) {
  const m = new ClayShapes(), color = visitorColors[kind];
  if (isFriend(kind)) {
    for (const s of [-1,1]) {
      m.cylinder(color, .13*s, .15, 0, 0, kind === Visitor.Wolf ? .123 : .094, kind === Visitor.Fox ? .25 : .19, 0, 3);
      m.cylinder(cream, .13*s, .15, -.034, 0, .056, .12, 0, 3);
    }
  } else if (kind === Visitor.Robot) {
    m.box(color, 0,.02,0,.47,.34,.39,.065);
    m.box(dark, 0,.02,-.20,.37,.12,.045);
    for (const s of [-1,1]) m.oval(0xbdeee3, s*.10,.025,-.224,.063,.055,.022);
    m.cylinder(dark,.11,.23,0,.018,.018,.14);
    m.oval(gold,.11,.32,0,.09,.09,.09);
  } else if (kind === Visitor.Idol || kind === Visitor.Fan) {
    for (const s of [-1,1]) m.oval(color, s*.196,.11,.05,.18,.19,.17);
    m.box(gold, 0,.17,-.065,.28,.045,.12);
    if (kind === Visitor.Idol) for (const s of [-1,0,1]) m.cylinder(gold, s*.082,.235,-.06,0,.053,.14,0,4);
  } else if (kind === Visitor.DrumMajor || kind === Visitor.Marcher) {
    m.cylinder(color,0,.19,0,.18,.20,kind === Visitor.DrumMajor ? .31 : .18);
    m.cylinder(gold,0,.13,0,.203,.203,.045);
    m.oval(cream,.038,.39,0,.085,.24,.09);
  } else if (kind === Visitor.Rider) {
    m.oval(color,0,.087,0,.45,.34,.45);
    m.box(gold,0,.068,-.197,.34,.075,.054);
    m.box(color,0,-.84,0,.27,.063,.61);
    for (const z of [-.18,.18]) m.cylinder(dark,0,-.88,z,.055,.055,.29,0,8);
  } else {
    m.cylinder(color,0,.105,0,.23,.285,.06);
    m.cylinder(cream,0,.18,0,.16,.191,.14);
    if (kind === Visitor.Guide) {
      m.cylinder(dark,.32,0,0,.018,.018,.99);
      m.box(color,.41,.43,0,.19,.135,.03);
    } else m.box(color,0,-.37,.17,.28,.32,.19);
  }
  return m.bake();
}

/** Only visible, close-up guests submit accessories. Each silhouette is instanced. */
export class GuestCostumes {
  readonly root = new Group();
  private readonly material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: .85 });
  private readonly batches = new Map<Visitor, InstancedMesh>();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly axis = new Vector3(0,1,0);
  private readonly rotation = new Quaternion();
  private readonly matrix = new Matrix4();
  constructor(private readonly capacity: number, output: Node) {
    this.material.outputNode = output;
  }
  begin() { for (const batch of this.batches.values()) batch.count = 0; }
  add(kind: Visitor, x: number, z: number, headY: number, yaw: number, size: number, lift = 0, tilt?: Quaternion, altitude = 0) {
    let batch = this.batches.get(kind);
    if (!batch) {
      batch = new InstancedMesh(costume(kind), this.material, this.capacity);
      batch.count = 0;
      batch.instanceMatrix.setUsage(DynamicDrawUsage);
      batch.frustumCulled = false;
      this.batches.set(kind, batch);
      this.root.add(batch);
    }
    if (tilt) this.rotation.copy(tilt);
    else this.rotation.setFromAxisAngle(this.axis,yaw);
    this.position.set(0, headY * size - lift, 0).applyQuaternion(this.rotation);
    this.position.x += x; this.position.y += lift + altitude; this.position.z += z;
    this.matrix.compose(this.position,this.rotation,this.scale.setScalar(size));
    batch.setMatrixAt(batch.count++,this.matrix);
  }
  end(submit = true) {
    for (const batch of this.batches.values()) {
      batch.visible = batch.count > 0;
      if (!batch.visible) continue;
      batch.instanceMatrix.clearUpdateRanges();
      batch.instanceMatrix.addUpdateRange(0, batch.count * 16);
      batch.instanceMatrix.needsUpdate = true;
      if (!submit) batch.count = 0;
    }
  }
  dispose() {
    for (const batch of this.batches.values()) { batch.geometry.dispose(); batch.dispose(); }
    this.material.dispose();
    this.root.removeFromParent();
  }
}
