import {
  Mesh,
  MeshBasicNodeMaterial,
  TSL,
  type InstancedBufferGeometry,
  type BufferAttribute,
  type Node,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { ease } from './Timing';

type Batch = Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>;
export type Pose = { x: number; z: number; yaw: number; phase: number };

// Bound the extra geometry on screen, independently of the unpaid trip counts.
export const visibleLimit = 512;

// Zombie Outbreak's passenger diversion also sends the rider wandering. Here
// we need the same instanced walker shader (including its billboard head and
// depth mask), with both animation samples held still. Only clone the scene
// templates. The host owns every live instance, its palette and its clock.
function templates(scene: EventClassScene) {
  const live: { batch: Batch; arrivals: Uint32Array; count: number }[] = [];
  let walker: Batch | undefined, shadow: Batch | undefined;
  scene.root.parent!.traverse((node) => {
    if (!(node instanceof Mesh) || !(node.material instanceof MeshBasicNodeMaterial)) return;
    const batch = node as Batch;
    const g = batch.geometry;
    if (!g.isInstancedBufferGeometry || !g.hasAttribute('personPlacement')) return;
    const street = g.hasAttribute('streetStride');
    if (g.hasAttribute('headCorner') && !g.hasAttribute('personTilt')) {
      live.push({ batch, arrivals: new Uint32Array(0), count: 0 });
      if (street) walker = batch;
    } else if (street && batch.material.map && batch.material.transparent) shadow = batch;
  });
  if (!walker || !shadow) throw Error('Volcano requires the street walker and contact shadow');
  return { walker, shadow, live };
}

function copyBatch(scene: EventClassScene, template: Batch, name: string) {
  const mesh = new Mesh(template.geometry.clone(), template.material.clone());
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.geometry.instanceCount = 0;
  scene.root.add(mesh);
  return mesh;
}

export class Petrified {
  private readonly body;
  private readonly shadow;
  private readonly live;
  private readonly placement;
  private readonly motion;
  private readonly stride;

  constructor(private readonly scene: EventClassScene) {
    const { walker, shadow, live } = templates(scene);
    this.live = live;
    this.body = copyBatch(scene, walker, 'Petrified walkers');
    this.shadow = copyBatch(scene, shadow, 'Petrified shadows');
    const material = this.body.material;
    // The street shader grows new arrivals over 0.6s. Negative birth times
    // between -1 and -.75 are already full size, so use this range to blend
    // the ash back to the game's walker pigment while the trip starts.
    const returning = TSL.varying(TSL.attribute('streetStride', 'vec4').z.add(0.75).mul(-4));
    const tint = TSL.mix(TSL.color(0xc7c9cd), TSL.color(material.color.clone()), returning);
    material.color.setHex(0xffffff);
    material.colorNode = (material.colorNode as Node<'vec3'>).mul(tint);
    // The moving crowd cannot steer around held passengers. At equal ground
    // positions, give the stationary silhouette one head diameter of depth priority.
    if (material.depthNode)
      material.depthNode = (material.depthNode as Node<'float'>).sub(
        TSL.float(0.42).div(TSL.cameraFar.sub(TSL.cameraNear))
      );
    const stream = (key: string) => {
      const attr = this.body.geometry.getAttribute(key) as BufferAttribute;
      // Preserve the cloned instance divisor. Both draws read the same rows.
      Object.assign(attr, { array: new Float32Array(visibleLimit * 4), count: visibleLimit });
      this.shadow.geometry.setAttribute(key, attr);
      return attr;
    };
    this.placement = stream('personPlacement');
    this.motion = stream('personGait');
    this.stride = stream('streetStride');
  }

  // The hit API gives us a point. On impact,
  // sample the closest drawn stride from either pavement representation.
  // Offscreen riders have no rendered sample, so give them a stride toward the door.
  snapshot(x: number, z: number, seed: number): Pose {
    const { approachAxis } = this.scene;
    const pose = { x, z, yaw: Math.atan2(approachAxis.x, approachAxis.z), phase: seed * 2.4 + 1.25 };
    this.sample(pose);
    return pose;
  }

  // All thawing figures match against the same live frame. Keep eligible
  // rows in draw order so equal-distance matches still use the first walker.
  prepareReturns() {
    for (const source of this.live) {
      const g = source.batch.geometry;
      const packed = g.getAttribute('streetStride');
      const gait = g.getAttribute('personGait');
      if (source.arrivals.length < g.instanceCount) source.arrivals = new Uint32Array(gait.count);
      let count = 0;
      for (let i = 0; i < g.instanceCount; i++) {
        if (packed ? packed.getZ(i) < 0 : gait.getW(i) >= 1) continue;
        source.arrivals[count++] = i;
      }
      source.count = count;
    }
  }

  private sample(pose: Pose, returning = false) {
    const { gate } = this.scene,
      { x, z } = pose;
    const px = x - gate.offsetX,
      pz = z - gate.offsetZ;
    let best = 0.24 ** 2;
    for (const { batch, arrivals, count } of this.live) {
      const g = batch.geometry;
      const path = g.getAttribute('personPlacement'),
        gait = g.getAttribute('personGait');
      const packed = g.getAttribute('streetStride');
      const length = returning ? count : g.instanceCount;
      for (let row = 0; row < length; row++) {
        const i = returning ? arrivals[row] : row;
        const dx = path.getX(i) - px,
          dz = path.getY(i) - pz;
        const d = dx * dx + dz * dz;
        if (d >= best) continue;
        if (returning) {
          pose.x = path.getX(i) + gate.offsetX;
          pose.z = path.getY(i) + gate.offsetZ;
        }
        best = d;
        pose.yaw = packed ? gait.getX(i) : path.getZ(i);
        pose.phase = packed ? gait.getZ(i) : Math.asin(Math.max(-1, Math.min(1, gait.getX(i))));
      }
    }
  }

  write(index: number, pose: Pose, age = 0) {
    if (age > 0) this.sample(pose, true);
    const { x, z, yaw, phase } = pose;
    this.placement.setXYZW(index, x, z, x, z);
    this.motion.setXYZW(index, yaw, 0, phase, 0);
    // Full-sized at both samples, already standing on dry ground.
    this.stride.setXYZW(index, 1, 1, -0.75 - 0.25 * ease(age / 0.4), 0);
  }

  show(count: number) {
    this.body.visible = this.shadow.visible = count > 0;
    this.body.geometry.instanceCount = this.shadow.geometry.instanceCount = count;
    if (!count) return;
    for (const attr of [this.placement, this.motion, this.stride]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, 4 * count);
      attr.needsUpdate = true;
    }
  }
}
