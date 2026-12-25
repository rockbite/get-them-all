import { Group, type Node } from 'three/webgpu';
import { artBatches, createSceneArt } from '../../../game/batch/SceneArt';
import { parkLayout } from '../../../game/park/ParkCatalog';
import { parkGateYaw, type ParkGate } from '../../../game/park/ParkGate';

/** The source Gate supplies every visible wall, blade, hub and contact shadow. */
export class ParkGateArt {
  readonly root = new Group();
  private readonly batches;

  constructor(private readonly gate: ParkGate, output: Node) {
    const art = createSceneArt(output);
    this.batches = artBatches(art);
    const placement = new Group();
    placement.position.set(parkLayout.gate.x, 0, parkLayout.gate.z);
    placement.rotation.y = parkGateYaw;
    placement.add(gate.door.root);
    gate.door.join(art);
    this.root.add(placement);
    for (const batch of this.batches) { batch.build(); this.root.add(batch.mesh); }
    this.update();
  }

  update() { this.gate.door.present(1); }
  destroy() { for (const batch of this.batches) batch.dispose(); this.root.clear(); }
}
