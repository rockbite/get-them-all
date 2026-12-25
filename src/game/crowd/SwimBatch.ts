import {
  type Camera,
  Color,
  DynamicDrawUsage,
  PlaneGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  TSL,
  ImageLoader,
  Texture,
  SRGBColorSpace,
} from 'three/webgpu';
import { swimCenterY, swimTile, swimHeadings, swimFrames } from './swimSprite';
import type { SceneSettings } from '../settings';
import type { Passenger } from './StationPassenger';
import { contactTone } from './CrowdDiversion';
import { vipWalkerScale } from './vipAppearance';

const spriteUrl = new URL('../../../assets/runtime/crowd/swim.png', import.meta.url).href;
const stream = (count: number) =>
  new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage);

interface SwimInstance {
  x: number;
  z: number;
  yaw: number;
  height: number;
  r: number;
  g: number;
  b: number;
  pose: number;
  serial: number;
  depth: number;
}

function farToNear(a: SwimInstance, b: SwimInstance) {
  return a.depth - b.depth || a.serial - b.serial;
}

/** All swimmer poses and pigments share one instanced quad draw. */
export class SwimBatch {
  readonly mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly material = new MeshBasicNodeMaterial();
  private readonly sheet = new Texture();
  private loading = false;
  private positions = stream(64);
  private paints = stream(64);
  private readonly clock = TSL.uniform(0);
  private readonly active = new Color();
  private readonly resting = new Color();
  private readonly white = new Color(0xffffff);
  private readonly ink = new Color();
  private readonly instances: SwimInstance[] = [];
  private readonly ordered: SwimInstance[] = [];
  private count = 0;
  private dirty = false;
  private disposed = false;
  get ready() {
    return !!this.sheet.image;
  }
  get visibleCount() {
    return this.count;
  }

  constructor() {
    const quad = new PlaneGeometry(swimTile, swimTile);
    this.geometry.setIndex(quad.index);
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('uv', quad.getAttribute('uv'));
    this.bind();
    const pose = TSL.attribute('swimPlace', 'vec4'),
      paint = TSL.attribute('swimPaint', 'vec4');
    const band = paint.w.div(4).floor();
    const active = band.mod(2);
    const scale = paint.w.sub(band.mul(4));
    const forward = TSL.cameraWorldMatrix.mul(TSL.vec4(0, 0, 1, 0));
    const cameraYaw = TSL.atan(forward.x, forward.z);
    const heading = pose.z
      .sub(cameraYaw)
      .mul(swimHeadings / (2 * Math.PI))
      .add(0.5)
      .floor()
      .mod(swimHeadings);
    const row = heading.add(active.mul(swimHeadings));
    const phase = this.clock
      .mul(TSL.mix(0.73, 1.05, active))
      .mul(swimFrames)
      .add(band.div(2).floor());
    const col = phase.floor().mod(swimFrames);
    const uv = TSL.uv()
      .add(TSL.varying(TSL.vec2(col, row)))
      .div(TSL.vec2(swimFrames, 2 * swimHeadings));
    const pixel = TSL.texture(this.sheet, uv);
    this.material.colorNode = paint.rgb.mul(pixel.r.sub(pixel.g)).add(pixel.g);
    // Event batches attach after the world configures the original scene materials.
    this.material.outputNode = TSL.workingToColorSpace(TSL.output, SRGBColorSpace);
    // Test against water, boats and other opaque scenery. Overlapping waterline
    // quads share depth, so paint their cutouts back to front in the transparent pass.
    this.material.maskNode = pixel.a.greaterThanEqual(0.24);
    this.material.transparent = true;
    this.material.depthWrite = false;
    // Project the billboard onto a horizontal plane through its center. The silhouette
    // stays above the water depth buffer while the image keeps the walker's screen proportions.
    const corner = TSL.cameraWorldMatrix.mul(TSL.vec4(TSL.positionGeometry.xy.mul(scale), 0, 0)).xyz;
    const flat = corner.sub(forward.xyz.mul(corner.y.div(forward.y.max(0.01))));
    this.material.positionNode = TSL.vec3(pose.x, pose.w.add(0.42 + swimCenterY), pose.y).add(flat);
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.name = 'Visible harbor swimmers';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  private bind() {
    this.geometry.setAttribute('swimPlace', this.positions);
    this.geometry.setAttribute('swimPaint', this.paints);
  }

  apply(settings: SceneSettings) {
    this.active.set(settings.humanColor);
    this.resting.set(settings.sleepingHumanColor);
  }

  begin(time: number) {
    this.count = 0;
    this.clock.value = time;
    this.dirty = true;
  }

  add(p: Passenger, diversion: Color, contact: Color, release: Color, recovery: number, height = p.y) {
    this.ink.copy(p.fare?.role ? this.white : p.restSpot ? this.resting : this.active);
    if (p.diversionTone) this.ink.copy(p.diversionTone === contactTone ? contact : diversion);
    else if (p.recovering) this.ink.lerp(release, recovery);
    this.write(
      p.x,
      p.z,
      p.yaw,
      height,
      p.scale * (p.fare?.role ? vipWalkerScale : 1),
      p.gaitSpeed > 0.12,
      p.serial,
    );
  }

  surface(
    x: number,
    z: number,
    yaw: number,
    height: number,
    resting: boolean,
    vip: boolean,
    scale: number,
    serial: number,
    moving: boolean,
  ) {
    this.ink.copy(vip ? this.white : resting ? this.resting : this.active);
    this.write(x, z, yaw, height, scale * (vip ? vipWalkerScale : 1), moving, serial);
  }

  private write(
    x: number,
    z: number,
    yaw: number,
    height: number,
    scale: number,
    moving: boolean,
    serial: number,
  ) {
    if (this.count === this.positions.count) {
      const next = stream(this.count * 2),
        colors = stream(this.count * 2);
      this.positions.dispose();
      this.paints.dispose();
      this.positions = next;
      this.paints = colors;
      this.bind();
    }
    const i = this.count++;
    const row = this.instances[i] ??= {
      x: 0, z: 0, yaw: 0, height: 0, r: 0, g: 0, b: 0, pose: 0, serial: 0, depth: 0,
    };
    row.x = x; row.z = z; row.yaw = yaw; row.height = height;
    row.r = this.ink.r; row.g = this.ink.g; row.b = this.ink.b;
    row.serial = serial;
    row.pose = scale + 4 * (2 * ((serial * 13) & (swimFrames - 1)) + (moving ? 1 : 0));
  }

  show(submit: boolean, camera?: Camera) {
    this.mesh.visible = submit && this.count > 0 && !!this.sheet.image;
    this.geometry.instanceCount = this.count;
    if (!this.mesh.visible || !this.dirty) return;
    this.dirty = false;
    const view = camera?.matrixWorldInverse.elements;
    this.ordered.length = this.count;
    for (let i = 0; i < this.count; i++) {
      const row = this.instances[i];
      row.depth = view ? view[2] * row.x + view[6] * row.height + view[10] * row.z : row.z;
      this.ordered[i] = row;
    }
    this.ordered.sort(farToNear);
    for (let i = 0; i < this.count; i++) {
      const row = this.ordered[i];
      this.positions.setXYZW(i, row.x, row.z, row.yaw, row.height);
      this.paints.setXYZW(i, row.r, row.g, row.b, row.pose);
    }
    for (const attr of [this.positions, this.paints]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * 4);
      attr.needsUpdate = true;
    }
  }

  load() {
    if (this.loading || typeof document === 'undefined') return;
    this.loading = true;
    new ImageLoader().load(
      spriteUrl,
      (image) => {
        if (this.disposed) return;
        this.sheet.image = image;
        this.sheet.needsUpdate = true;
      },
      undefined,
      (error) => {
        console.error('Failed to load swimming sprites', error);
      },
    );
  }

  dispose() {
    this.disposed = true;
    this.sheet.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
