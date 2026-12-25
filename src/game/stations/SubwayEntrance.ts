import { Color, CurvePath, Group, LineCurve3, QuadraticBezierCurve3, TubeGeometry, Vector3 } from 'three/webgpu';
import { stationColors } from './stationColors';
import { ClayShapes } from '../arrivals/ClayShapes';
import { BarrierRun } from '../gate/BarrierGeometry';
import { ContactShadowGeometry } from '../gate/ContactShadow';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { subway, subwayFloor, subwayTread } from './StationLayout';

function stairwellGeometry() {
  const shapes = new ClayShapes(), ivory = 0xffffff, blue = 0x385f82;
  const { halfWidth: w, halfLength: l } = subway;
  const rim = subway.rim, inside = w - rim, front = -l, back = l - rim;
  const stepCount = subway.steps, tread = subwayTread;
  // Each lower tread sits deeper in the shade of the well.
  for (let i = 0; i < stepCount; i++) {
    const top = subwayFloor(front + (i + .5) * tread);
    shapes.box(new Color(ivory).multiplyScalar(.90 - i * .102).getHex(), 0, top - .15,
      front + (i + .5) * tread, inside * 2 + .04, .30, tread + .012, .024);
  }
  // The visible face of the plaza at the open end meets the top tread.
  shapes.box(ivory, 0, -.12, front - .035, 2 * inside + .02, .24, .082, .016);
  for (const side of [-1, 1]) {
    const x = (w - rim / 2) * side;
    shapes.box(ivory, x, -.66, 0, rim, 1.65, 2 * l, .045);
    // Two short rounded returns leave the landing open.
    const rail = new CurvePath<Vector3>();
    const pt = (y: number, z: number) => new Vector3(x, y, z);
    rail.add(new LineCurve3(pt(.14,-.94),pt(.41,-.94)));
    rail.add(new QuadraticBezierCurve3(pt(.41,-.94),pt(.52,-.94),pt(.52,-.83)));
    rail.add(new LineCurve3(pt(.52,-.83),pt(.52,.44)));
    rail.add(new QuadraticBezierCurve3(pt(.52,.44),pt(.52,.55),pt(.41,.55)));
    rail.add(new LineCurve3(pt(.41,.55),pt(.14,.55)));
    shapes.part(new TubeGeometry(rail, 36, .065, 10, false), stationColors[0], 0, 0, 0);
  }
  shapes.box(ivory, 0, -.55, back + rim / 2, 2*w, 1.85, rim, .045);
  // The enamel M sits on a small upright panel at the rear of the stairwell.
  shapes.box(ivory, .32, .29, back, .10, .58, .09);
  shapes.box(blue, .32, .66, back+.045, .53, .45, .095, .038);
  for (const face of [-1, 1]) {
    const z = back + .045 + face * .051;
    for (const side of [-1, 1]) {
      shapes.box(0xfff9e9, .32 + side * .116, .66, z, .045, .238, .014, .006);
      shapes.box(0xfff9e9, .32 + side * .053, .693, z, .045, .165, .014, .006, -side * .58);
    }
  }

  const geometry = shapes.bake();
  const position = geometry.getAttribute('position'), color = geometry.getAttribute('color');
  // Roll the wall pigment into shadow as the well gets deeper, much like the door's foot shading.
  for (let i = 0; i < position.count; i++) {
    const shade = 1 - .35 * Math.min(1, Math.max(0, -position.getY(i)) / (stepCount * subway.rise));
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
  }
  return geometry;
}

/** The masonry, steps, handrails and sign as one painted part, plus the well's contact shadow. */
export class SubwayEntrance {
  readonly root = new Group();
  private readonly paint;
  readonly model;
  private readonly shadow;
  private readonly wall = new Color();
  private open = true;

  constructor(art: SceneArt) {
    const { halfWidth: w, halfLength: l } = subway;
    const stroke = (x: number, z: number, angle: number, length: number) =>
      Object.assign(new BarrierRun(1), { x, z, angle, length, thickness: subway.rim });
    const lobe = new ContactShadowGeometry([stroke(-w+.08,-l+.06,Math.PI/2,2*l-.12),
      stroke(w-.08,-l+.06,Math.PI/2,2*l-.12), stroke(-w+.05,l-.08,0,2*w-.1)]);
    lobe.reshape(2.4, .24);
    this.shadow = art.shadows.part(lobe);
    this.paint = art.clay.paint(1);
    this.model = art.clay.part(stairwellGeometry(), this.paint);
    this.model.geometry.computeBoundingBox();
    this.model.name = 'Subway masonry';
    this.root.add(this.shadow, this.model);
  }

  apply(settings: SceneSettings) {
    this.wall.set(settings.wallColor);
    this.show(this.open);
    this.paint.roughness = settings.roughness;
    this.shadow.opacity = .34 * settings.shadowStrength;
    const angle = settings.lightAngle * Math.PI / 180 + this.root.rotation.y;
    this.shadow.position.set(.025 * Math.cos(angle), .005, .025 * Math.sin(angle));
  }

  show(open: boolean) {
    this.open = open;
    this.paint.color.copy(this.wall).multiplyScalar(open ? 1 : .64);
  }

  dispose() {
    this.model.geometry.dispose();
    this.shadow.dispose();
  }
}
