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
  private readonly centre: number;

  constructor(private readonly settings: SceneSettings, private readonly output: Node) {
    this.centre = (.335 * settings.legLength + .565 * settings.bodyHeight + .45 * settings.headSize - .104) / 2;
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
      false, TSL.float(1), undefined, p.w, g.w.add(.012), undefined, undefined, undefined, r);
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
      const riding = person.phase === 'riding', onGround = !riding && person.phase !== 'gate' && person.y < .02;
      let lift = person.y, pitch = person.pitch, arms = person.arms, yaw = person.yaw;
      const phase = person.phase === 'gate' ? person.animationTime : (this.clock * 8.2 + person.id * 1.73) % (Math.PI * 2);
      if (onGround && person.joy > 0) {
        // Fresh off a ride: skip along with both hands in the air.
        const glee = Math.min(1, person.joy * 1.4), beat = this.clock * 7.4 + person.id * 1.9;
        lift += Math.abs(Math.sin(beat)) * (person.walking ? .17 : .3) * glee;
        arms = (-2.45 + Math.sin(beat * 2) * .35) * glee;
      } else if (onGround && !person.walking) {
        lift += Math.sin(this.clock * 2 + person.id * 1.1) * .009;
        // Waiting is lively too: people look around, and now and then somebody hops to see the ride.
        yaw += Math.sin(this.clock * .7 + person.id * 2.3) * .32;
        const mood = (this.clock * .23 + person.id * .619) % 1;
        if (mood < .11) { const t = mood / .11; lift += Math.abs(Math.sin(t * Math.PI * 2)) * .24; arms = -2.5 * Math.sin(t * Math.PI); }
      }
      let x = person.x, z = person.z;
      if (pitch) {
        // The shader leans around the feet. Shift the person so flips and leans turn around the body instead.
        const h = this.centre, s = Math.sin(pitch) * h;
        lift += h * (1 - Math.cos(pitch)); x += s * Math.sin(yaw); z += s * Math.cos(yaw);
      }
      // Park motion stores +Z heading; the reused Rescue walker faces local -Z.
      target.placement.setXYZW(index, x, z, yaw + Math.PI, lift);
      sampleWalk(target.gait, index, phase, person.phase === 'gate' ? person.gateGaitSpeed ?? 0
        : person.walking || person.animation === 'walk' ? 1.25 : 0);
      target.gait.setW(index, person.floor);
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
