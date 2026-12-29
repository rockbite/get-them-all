import { type BufferGeometry, Color, Group, IcosahedronGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SceneArt } from '../batch/SceneArt';
import { BarrierGeometry, BarrierRun } from '../gate/BarrierGeometry';
import { ContactShadowGeometry } from '../gate/ContactShadow';
import type { SceneSettings } from '../settings';
import type { RescueWheelLayout } from './RescuePuzzle';
import { rescueMouthHalfAngle } from './RescueTraffic';

const unpowered = new Color(0xa9a29a);
const rustColor = new Color(0xb05a30);
/** What a rusty door fades to with each turn; a jammed one is all the way there. */
const seizedColor = new Color(0x67473a);
const rustSpots = { dark: new Color(0x6f3822), light: new Color(0xd9873f) };

/** Flat crusts of rust along the top edge and the faces of the four blades. */
function rustCrust(length: number, start: number, height: number, thickness: number, light: boolean) {
  const spots: BufferGeometry[] = [];
  for (let blade = 0; blade < 4; blade++) for (let i = 0; i < 4; i++) {
    // Scattered by hand-picked fractions, so every rusty door looks alike and none looks regular.
    const seed = blade * 4 + i + (light ? 7 : 0), scatter = (n: number) => seed * n % 1;
    const along = start + length * (.16 + (i + scatter(.618)) * .2), size = (light ? .1 : .15) + .07 * scatter(.381);
    const spot = new IcosahedronGeometry(1, 1), face = i % 2 === 1;
    spot.deleteAttribute('uv');
    if (face) {
      const side = (blade + i) % 4 < 2 ? 1 : -1;
      spot.scale(size * 1.2, size * 1.5, .035).translate(along, height * (.45 + .35 * scatter(.755)), side * thickness / 2);
    } else spot.scale(size * 1.3, .035, Math.min(size, thickness * .42)).translate(along, height, thickness * .12 * (scatter(.271) - .5));
    spot.rotateY(Math.PI / 4 - blade * Math.PI / 2);
    spots.push(spot);
  }
  const crust = mergeGeometries(spots, false)!;
  for (const spot of spots) spot.dispose();
  return crust;
}

/** Stock revolving-door geometry and paint, with room-specific openings in its white surround. */
export class RescueGateArt {
  readonly root = new Group();
  private readonly rotor;
  private readonly rotorShadow;
  private readonly paint;
  private readonly base: Color;
  private readonly pressedColor: Color;
  private pressed = false;
  private charge = 1;
  private wear = 0;
  private readonly geometries: { dispose(): void }[] = [];

  constructor(art: SceneArt, settings: SceneSettings, layout: RescueWheelLayout, drawSurround = true) {
    this.root.position.set(layout.center[0], 0, layout.center[1]);
    const walls: BarrierRun[] = [], blades: BarrierRun[] = [];
    const radius = layout.radius, height = settings.wallHeight, thickness = settings.wallThickness;
    for (let i = 0; i < layout.ports.length; i++) {
      const angle = layout.ports[i] * Math.PI / 2 - Math.PI / 2;
      const next = layout.ports[(i + 1) % layout.ports.length] * Math.PI / 2 - Math.PI / 2
        + (i === layout.ports.length - 1 ? 2 * Math.PI : 0);
      const arc = new BarrierRun(32, true);
      arc.radius = radius; arc.angle = angle + rescueMouthHalfAngle;
      arc.length = radius * (next - angle - 2 * rescueMouthHalfAngle);
      arc.height = height; arc.thickness = thickness; arc.bevel = .056;
      walls.push(arc);
    }
    const hubRadius = Math.max(.36, .085 * radius), start = hubRadius * .74;
    for (let i = 0; i < 4; i++) {
      const blade = new BarrierRun(1);
      // The four mouths face the middle of each pocket while a turn is at rest.
      blade.angle = -Math.PI / 4 + i * Math.PI / 2;
      blade.x = Math.cos(blade.angle) * start; blade.z = Math.sin(blade.angle) * start;
      blade.length = radius - thickness * .5 - start - .055;
      blade.height = height * .99; blade.thickness = settings.wingThickness;
      blade.bevel = .091; blade.lift = .024;
      blades.push(blade);
    }
    const rotor = new BarrierGeometry(blades, true), rotorShade = new ContactShadowGeometry(blades);
    rotor.reshape(radius + height + 1, hubRadius, height * 1.15);
    rotorShade.reshape(radius + height + 1, height * .38);
    this.paint = art.clay.paint(settings.roughness);
    this.paint.color.set(layout.rust ? rustColor : settings.doorColor);
    this.base = this.paint.color.clone();
    this.pressedColor = this.base.clone().lerp(new Color(0xffffff), .22);
    this.rotor = art.clay.part(rotor, this.paint);
    this.rotor.name = 'Rescue revolving blades';
    this.rotorShadow = art.shadows.part(rotorShade);
    this.rotorShadow.opacity = .34 * settings.shadowStrength;
    this.rotorShadow.position.y = .015;
    this.root.add(this.rotor, this.rotorShadow);
    if (layout.rust) for (const light of [false, true]) {
      const crust = rustCrust(radius - thickness * .5 - start - .055, start, height * .99 + blades[0].lift, settings.wingThickness, light);
      const paint = art.clay.paint(1); paint.color.copy(light ? rustSpots.light : rustSpots.dark);
      this.rotor.add(art.clay.part(crust, paint));
      this.geometries.push(crust);
    }
    this.geometries.push(rotor, rotorShade);
    // Standalone teaching/offer previews still own their ring; gameplay uses the joined room outline.
    if (drawSurround) {
      const surround = new BarrierGeometry(walls), wallShade = new ContactShadowGeometry(walls);
      surround.reshape(radius + height + 1); wallShade.reshape(radius + height + 1, height * .47);
      const wallPaint = art.clay.paint(settings.roughness); wallPaint.color.set(settings.wallColor);
      const wallShadow = art.shadows.part(wallShade);
      wallShadow.opacity = .34 * settings.shadowStrength; wallShadow.position.y = .012;
      this.root.add(art.clay.part(surround, wallPaint), wallShadow);
      this.geometries.push(surround, wallShade);
    }
  }

  pose(angle: number) { this.rotor.rotation.y = this.rotorShadow.rotation.y = -angle; }
  press(down: boolean) { this.pressed = down; this.repaint(); }
  /** 1 is the ordinary door; at 0 it has lost its power and its colour. */
  power(charge: number) {
    if (charge === this.charge) return;
    this.charge = charge; this.repaint();
  }
  /** 0 is a rusty door that still has all its turns, 1 a jammed one. */
  rust(wear: number) {
    if (wear === this.wear) return;
    this.wear = wear; this.repaint();
  }
  private repaint() {
    this.paint.color.copy(this.pressed ? this.pressedColor : this.base).lerp(seizedColor, this.wear).lerp(unpowered, 1 - this.charge);
  }
  destroy() { for (const geometry of this.geometries) geometry.dispose(); this.root.clear(); }
}
