import { Group } from 'three/webgpu';
import type { SceneArt } from '../../../game/batch/SceneArt';
import { parkLayout } from '../../../game/park/ParkCatalog';
import { parkGateYaw, type ParkGate } from '../../../game/park/ParkGate';

/** The source Gate supplies every visible wall, blade, hub and contact shadow. */
export class ParkGateArt {
  readonly root = new Group();

  constructor(private readonly gate: ParkGate, art: SceneArt) {
    const placement = new Group();
    placement.position.set(parkLayout.gate.x, 0, parkLayout.gate.z);
    placement.rotation.y = parkGateYaw;
    placement.add(gate.door.root);
    gate.door.join(art);
    this.root.add(placement);
    this.update();
  }

  update() { this.gate.door.present(1); }
  destroy() { this.root.clear(); }
}
