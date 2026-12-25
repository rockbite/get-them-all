import { InstancedBufferAttribute, Mesh, NodeMaterial, Points, Quaternion, Vector3, type Node } from 'three/webgpu';
import { CrowdBatch } from '../../../game/crowd/CrowdBatch';
import type { WalkAtlas } from '../../../game/crowd/WalkAtlas';
import { parkGateYaw } from '../../../game/park/ParkGate';
import type { ParkVisitor } from '../../../game/park/ParkTypes';
import type { SceneSettings } from '../../../game/settings';
import type { ParkCamera } from './ParkCamera';

/** Original fast-wheel tumble, flail and recovery poses, using the original instanced fall shader. */
export class ParkGateFalls {
  readonly batch: CrowdBatch;
  private capacity = 32;
  private placement = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
  private gait = new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
  private tilt = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
  private readonly orientation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), parkGateYaw);
  private readonly rotation = new Quaternion();

  constructor(atlas: WalkAtlas, settings: SceneSettings, output: Node) {
    this.batch = new CrowdBatch(atlas, 'game', undefined, undefined, true);
    this.batch.bindStreams(this.placement, this.gait, this.tilt);
    this.batch.apply(settings);
    this.batch.root.traverse(object => {
      if ((object instanceof Mesh || object instanceof Points) && object.material instanceof NodeMaterial)
        object.material.outputNode = output;
    });
  }

  update(visitors: readonly ParkVisitor[], camera: ParkCamera) {
    let count = 0;
    const b = camera.bounds;
    for (const v of visitors) {
      const fall = v.gateFall;
      if (!fall || v.x < b.minX || v.x > b.maxX || v.z < b.minZ || v.z > b.maxZ) continue;
      if (count === this.capacity) this.grow();
      const q = this.rotation.multiplyQuaternions(this.orientation, fall.rotation);
      this.placement.setXYZW(count, v.x, v.z, v.y, 0);
      this.gait.setXYZ(count, fall.phase, fall.flail, fall.pose);
      this.tilt.setXYZW(count++, q.x, q.y, q.z, q.w);
    }
    this.batch.count = count;
    this.batch.show('walker');
    if (count) this.placement.needsUpdate = this.gait.needsUpdate = this.tilt.needsUpdate = true;
    return count;
  }

  private grow() {
    this.capacity *= 2;
    const place = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    const gait = new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    const tilt = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    place.array.set(this.placement.array); gait.array.set(this.gait.array); tilt.array.set(this.tilt.array);
    this.placement = place; this.gait = gait; this.tilt = tilt;
    this.batch.bindStreams(place, gait, tilt);
  }

  destroy() { this.batch.dispose(); }
}
