import { Group, InstancedBufferAttribute, Mesh, NodeMaterial, Points, TSL, type Node } from 'three/webgpu';
import { CrowdBatch } from '../../../game/crowd/CrowdBatch';
import { WalkAtlas } from '../../../game/crowd/WalkAtlas';
import { sampleWalk } from '../../../game/crowd/bakedWalk';
import type { ParkVisitor } from '../../../game/park/ParkTypes';
import type { SceneSettings } from '../../../game/settings';
import type { ParkCamera } from './ParkCamera';
import { ParkGateFalls } from './ParkGateFalls';

interface PoseBatch {
  batch: CrowdBatch; placement: InstancedBufferAttribute; gait: InstancedBufferAttribute;
  pose: InstancedBufferAttribute; count: number;
}

/** Original six-piece survivor model and gait shader, shared in standing/seated instance batches. */
export class ParkCrowd {
  readonly root = new Group();
  private readonly atlas = new WalkAtlas();
  private capacity = 512;
  private standing: PoseBatch;
  private seated: PoseBatch;
  private readonly falls: ParkGateFalls;
  private clock = 0;
  visibleCount = 0;

  constructor(private readonly settings: SceneSettings, private readonly output: Node) {
    this.standing = this.make(false); this.seated = this.make(true);
    this.falls = new ParkGateFalls(this.atlas, settings, output);
    this.root.add(this.falls.batch.root);
  }

  private make(sitting: boolean): PoseBatch {
    const placement = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    const gait = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    const pose = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    const p = TSL.attribute('personPlacement', 'vec4'), g = TSL.attribute('personGait', 'vec4');
    const r = TSL.attribute('parkPose', 'vec4');
    const batch = new CrowdBatch(this.atlas, 'game', TSL.vec4(p.xy, p.z.sin(), p.z.cos()), g.xyz,
      false, TSL.float(1), undefined, p.w, TSL.float(.012), undefined, undefined, undefined, r);
    batch.bindStreams(placement, gait); batch.bindAttribute('parkPose', pose); batch.apply(this.settings);
    if (sitting) {
      // Bend both original leg pieces at their authored hip; the original model/material remain shared per batch.
      const geometry = batch.geometry, positions = geometry.getAttribute('position');
      const normals = geometry.getAttribute('normal'), joints = geometry.getAttribute('limbJoint');
      const angle = 1.25, s = Math.sin(angle), c = Math.cos(angle);
      for (let i = 0; i < positions.count; i++) if (Math.abs(joints.getY(i)) > .4) {
        const y = positions.getY(i) - joints.getX(i), z = positions.getZ(i);
        positions.setXYZ(i, positions.getX(i), y * c - z * s + joints.getX(i), y * s + z * c);
        const ny = normals.getY(i), nz = normals.getZ(i);
        normals.setXYZ(i, normals.getX(i), ny * c - nz * s, ny * s + nz * c);
      }
      positions.needsUpdate = normals.needsUpdate = true;
    }
    batch.root.traverse(object => {
      if ((object instanceof Mesh || object instanceof Points) && object.material instanceof NodeMaterial)
        object.material.outputNode = this.output;
    });
    this.root.add(batch.root);
    return { batch, placement, gait, pose, count: 0 };
  }

  private grow(count: number) {
    if (count <= this.capacity) return;
    while (this.capacity < count) this.capacity *= 2;
    this.root.remove(this.standing.batch.root, this.seated.batch.root);
    this.standing.batch.dispose(); this.seated.batch.dispose();
    this.standing = this.make(false); this.seated = this.make(true);
  }

  update(dt: number, visitors: readonly ParkVisitor[], camera: ParkCamera) {
    this.grow(visitors.length);
    this.clock += dt;
    this.standing.count = this.seated.count = 0;
    const b = camera.bounds;
    for (let i = 0; i < visitors.length; i++) {
      const person = visitors[i];
      if (person.gateFall) continue;
      // Cull before sampling gaits, poses and writing/uploading instance streams. Offscreen simulation continues.
      if (person.x < b.minX || person.x > b.maxX || person.z < b.minZ || person.z > b.maxZ) continue;
      const seated = person.animation === 'sit' || person.animation === 'slide';
      const target = seated ? this.seated : this.standing, index = target.count++;
      let lift = person.y, pitch = 0, arms = seated ? -.7 : 0;
      const phase = person.phase === 'gate' ? person.animationTime : (this.clock * 6.1 + person.id * 1.73) % (Math.PI * 2);
      if (person.animation === 'jump') arms = -1.9 + Math.sin(person.animationTime * 4) * .35;
      else if (person.animation === 'cheer') arms = -2.4 + Math.sin(phase) * .35;
      else if (person.animation === 'slide') { pitch = -.18; arms = -.9; }
      else if (person.animation === 'idle' || person.phase === 'queue' || person.phase === 'gateQueue') {
        lift += Math.sin(this.clock * 2 + person.id * 1.1) * .009;
      }
      // Park motion stores +Z heading; the reused Rescue walker faces local -Z.
      target.placement.setXYZW(index, person.x, person.z, person.yaw + Math.PI, lift);
      sampleWalk(target.gait, index, phase, person.phase === 'gate' ? person.gateGaitSpeed ?? 0
        : person.walking || person.animation === 'walk' ? 1.05 : 0);
      target.gait.setW(index, 1);
      target.pose.setXYZW(index, pitch, arms, 1, 0);
    }
    this.submit(this.standing); this.submit(this.seated);
    this.visibleCount = this.standing.count + this.seated.count + this.falls.update(visitors, camera);
  }

  private submit(target: PoseBatch) {
    target.batch.count = target.count;
    target.batch.show('walker', target === this.seated ? .15 : 1);
    if (!target.count) return;
    target.placement.needsUpdate = target.gait.needsUpdate = target.pose.needsUpdate = true;
  }

  destroy() { this.standing.batch.dispose(); this.seated.batch.dispose(); this.falls.destroy(); this.atlas.dispose(); this.root.clear(); }
}
