import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardNodeMaterial, TSL } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneSettings } from '../settings';
import type { SceneArt } from '../batch/SceneArt';
import { ferryGeometry } from './FerryGeometry';
import { ferry } from './StationLayout';
import { stationColors } from './stationColors';
import { footprint, footprintMesh } from './stationFootprint';
import { stationWallPaint, wallPaint } from './stationWallPaint';
import { TransportStop } from './TransportStop';

const ivory = 0xf0e9da, trim = stationColors[2];
const plankLength = 1.02, deck = ferry.deckY;

function landingGeometry() {
  const s = new ClayShapes();
  s.box(wallPaint, .49, .124, -1.41, 2.92, .248, .67, .048);
  for (const x of [-.67, 1.63]) {
    s.cylinder(trim, x, .394, -1.40, .076, .092, .30);
    s.cylinder(0x60695c, x, .552, -1.40, .105, .105, .049);
  }
  return s.bake();
}

function gangplankGeometry() {
  const s = new ClayShapes();
  s.box(0xbfb5a5, 0, -.026, -plankLength / 2, ferry.plankWidth, .052, plankLength, .018);
  for (let i = 1; i < 8; i++) s.box(0xb3a897, 0, .003, -i * plankLength / 8, ferry.plankWidth - .055, .009, .012);
  for (const side of [-1, 1]) {
    s.box(ivory, side * ferry.plankWidth * .48, .007, -plankLength / 2, .035, .038, plankLength);
  }
  return s.bake();
}

// Two fine ribbons taper into the canal behind the moving hull.
function wakeGeometry() {
  const positions: number[] = [], colors: number[] = [], triangles: number[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, width = .009 + .038 * Math.sin(t * Math.PI);
      const z = side * (.32 + .50 * t);
      const start = positions.length / 3;
      for (const edge of [-1, 1]) {
        positions.push(t * 1.8, .018, z + edge * width);
        colors.push(1, 1, 1, (1 - t) ** 1.5);
      }
      if (i) triangles.push(start - 2, start - 1, start, start, start - 1, start + 1);
    }
  }
  // Broken patches of prop wash between the diverging ribbons.
  for (let i = 0; i < 15; i++) {
    const start = positions.length / 3, distance = (i + .5) / 15;
    const x = .08 + 1.5 * distance, z = Math.sin(i * 2.4) * (.12 + .30 * distance);
    const radius = .052 + .037 * Math.cos(i * 1.73);
    positions.push(x,.022,z);
    colors.push(1,1,1,.73 * (1 - distance));
    for (let k = 0; k <= 8; k++) {
      const angle = k * Math.PI / 4;
      positions.push(x + Math.cos(angle) * radius * 2.4, .022, z + Math.sin(angle) * radius);
      colors.push(1,1,1,0);
      if (k) triangles.push(start, start + k, start + k + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4));
  geometry.setIndex(triangles);
  return geometry;
}

export class FerrySlip extends TransportStop {
  readonly root = new Group();
  private readonly wall = stationWallPaint();
  private readonly paint;
  readonly model;
  // The hull and the canal keep their own shaders, so each stays a mesh of its own.
  private readonly hullMaterial = new MeshStandardNodeMaterial({ vertexColors: true, roughness: .86 });
  private readonly boat = new Mesh(ferryGeometry(), this.hullMaterial);
  private readonly plank;
  private readonly water = footprintMesh(-1.24, .035, ferry.travel + 6, 2.91, .085);
  private readonly bank;
  private readonly reflection;
  private readonly quayShadow;
  private readonly rippleTime = TSL.uniform(0);
  private readonly wake;

  constructor(art: SceneArt) {
    super(ferry.parkedX, ferry.travel, 2);
    this.paint = art.clay.paint(.94, true);
    this.model = art.clay.part(landingGeometry(), this.paint);
    this.plank = art.clay.part(gangplankGeometry(), this.paint);
    this.bank = footprint(art.ground, -1.26, -.033, ferry.travel + 6, 3.00, .12, -1);
    this.reflection = footprint(art.shadows, -1.06, .06, 2.22, 1.21, .23);
    this.quayShadow = footprint(art.shadows, -.63, -1.37, 2.16, .60, .17);
    this.wake = art.shadows.part(wakeGeometry());
    this.wake.color.setHex(0xe9efdd);
    this.hullMaterial.outputNode = this.water.material.outputNode = art.output;
    // The passenger well receives less sky light near its floor and below the wheelhouse.
    const local = TSL.positionLocal;
    const well = local.x.smoothstep(-.14, .02).mul(local.z.abs().smoothstep(.39, .48).oneMinus());
    const enclosure = local.y.smoothstep(.265, .65).oneMinus().mul(well).mul(.48);
    const waterline = local.y.smoothstep(.01,.21).mul(.20).add(.80);
    this.hullMaterial.aoNode = enclosure.oneMinus().mul(waterline);
    const glass = TSL.vertexColor().g.smoothstep(.10, .17).oneMinus();
    const reflection = local.y.smoothstep(.76, 1.42).mul(.57).add(.75);
    this.hullMaterial.colorNode = this.wall.node.mul(TSL.mix(1, reflection, glass))
      .mul(TSL.normalLocal.y.mul(.11).add(.93));
    this.water.name = 'Ferry canal';
    this.water.position.y = .005;
    this.water.renderOrder = 0;
    this.water.material.color.setHex(0x95b9b5);
    this.water.material.opacity = .96;
    this.bank.color.setHex(0xa6a798);
    this.bank.opacity = .49;
    this.bank.position.y = .003;
    const { x, z } = TSL.positionLocal, t = this.rippleTime;
    const swell = TSL.mx_noise_float(TSL.vec2(x.mul(2.2).sub(t.mul(.18)), z.mul(3.8)));
    const ripple = TSL.mx_noise_float(TSL.vec2(x.mul(6.8).add(t.mul(.25)), z.mul(13).add(swell)));
    const shimmer = swell.mul(.27).add(ripple.mul(.12)).add(.51).clamp(0, 1);
    this.water.material.colorNode = TSL.mix(TSL.color(0x81aaa8), TSL.color(0xa4c1ba), shimmer);
    this.wake.visible = false;
    this.reflection.position.y = this.quayShadow.position.y = .011;
    this.reflection.color.setHex(0x667e76);
    this.plank.position.set(ferry.gangwayX, deck, ferry.hingeZ);
    this.setBoarding(0);
    this.model.geometry.computeBoundingBox();
    this.model.name = 'Ferry landing';
    this.vehicle.name = 'Passenger ferry';
    this.boat.add(this.plank);
    this.vehicle.add(this.reflection, this.boat, this.wake);
    this.root.add(this.bank, this.water, this.quayShadow, this.model, this.vehicle);
  }

  apply(settings: SceneSettings) {
    this.wall.color.set(settings.wallColor);
    this.paint.wall.set(settings.wallColor);
    this.paint.roughness = Math.max(.88, settings.roughness);
    this.reflection.opacity = .29 * settings.shadowStrength;
    this.quayShadow.opacity = .25 * settings.shadowStrength;
  }

  show(open: boolean) {
    super.show(open);
    this.paint.color.setHex(open ? 0xffffff : 0xdcd9d2);
  }

  protected setBoarding(open: number) {
    const lowered = Math.asin((.253 - deck) / plankLength);
    this.plank.rotation.x = (1 - open) * 1.45 + open * lowered;
  }

  tick(dt: number, waiting: number, interval: number) {
    const wasVisible = this.vehicle.visible, oldX = this.vehicle.position.x;
    super.tick(dt, waiting, interval);
    const t = this.rippleTime.value += dt;
    if (!this.vehicle.visible) return;
    this.boat.position.y = .012 * Math.sin(t * 2.1);
    this.boat.rotation.x = .012 * Math.sin(t * 1.7);
    const dx = this.vehicle.position.x - oldX;
    this.wake.visible = wasVisible;
    if (this.wake.visible) {
      const aft = dx <= 0;
      this.wake.position.x = aft ? 1.40 : -1.42;
      this.wake.scale.x = aft ? 1 : -1;
      this.wake.opacity = .19 + .06 * Math.sin(t * 3.1) + .31 * Math.min(1, Math.abs(dx) / Math.max(.001, dt * 4));
    }
  }

  dispose() {
    this.hullMaterial.dispose();
    this.boat.geometry.dispose();
    this.plank.geometry.dispose();
    this.model.geometry.dispose();
    this.bank.dispose();
    this.water.dispose();
    this.quayShadow.dispose();
    this.reflection.dispose();
    this.wake.dispose();
  }
}
