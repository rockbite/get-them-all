import { Color, InstancedMesh, MeshStandardNodeMaterial, Object3D, Vector3, type Node } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ease, impactTime } from '../../lte/eventClass/godzilla-evacuation/BreathEffects';

interface Piece {
  position: Vector3;
  size: Vector3;
  color: Color;
}
const pieces: Piece[] = [];
function block(x: number, y: number, z: number, w: number, h: number, d: number, tint: number) {
  pieces.push({ position: new Vector3(x, y, z), size: new Vector3(w, h, d), color: new Color(tint) });
}
// A small empty utility building like the ones behind the gate in the event header.
block(0, 0.08, 0, 0.85, 0.16, 0.66, 0x707f90);
for (let floor = 0; floor < 2; floor++) {
  const y = 0.27 + 0.29 * floor;
  for (const x of [-0.185, 0.185]) block(x, y, 0, 0.37, 0.29, 0.55, 0xb7c2cc);
  for (const x of [-0.24, 0, 0.24]) block(x, y, 0.283, 0.105, 0.15, 0.025, 0x526b82);
}
block(0, 0.78, 0, 0.86, 0.12, 0.68, 0xe0e7eb);
block(-0.14, 0.88, -0.04, 0.31, 0.12, 0.27, 0x8297ab);
const scratch = new Object3D();
const flash = new Color(0xd2ffff);

export class ImpactProp {
  readonly mesh: InstancedMesh<RoundedBoxGeometry, MeshStandardNodeMaterial>;
  constructor(output: Node) {
    const material = new MeshStandardNodeMaterial({ roughness: 0.88 });
    material.outputNode = output;
    this.mesh = new InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 1, 0.055), material, pieces.length);
    this.mesh.frustumCulled = false;
  }
  sample(t: number, hit: Vector3, rotation = 0) {
    const age = t - impactTime;
    this.mesh.visible = t >= 0 && age < 1.1;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(hit);
    this.mesh.rotation.y = rotation;
    const shrink = 1 - ease(0.22, 1.1, age);
    pieces.forEach((p, i) => {
      scratch.position.copy(p.position);
      scratch.scale.copy(p.size).multiplyScalar(shrink);
      scratch.rotation.set(0, 0, 0);
      if (age > 0) {
        const a = i * 2.39996 + 0.37,
          speed = 0.65 + (i % 4) * 0.32;
        scratch.position.x += Math.cos(a) * age * speed;
        scratch.position.z += Math.sin(a) * age * speed;
        scratch.position.y = Math.max(
          0.035,
          scratch.position.y + (1.5 + (i % 3) * 0.45) * age - 3.4 * age * age,
        );
        scratch.rotation.set(age * ((i % 4) - 2) * 2.2, age * 4.2, age * ((i % 3) - 1) * 3.3);
      }
      scratch.updateMatrix();
      this.mesh.setMatrixAt(i, scratch.matrix);
      this.mesh.setColorAt(i, age >= 0 && age < 0.09 ? flash : p.color);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose() {
    this.mesh.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
  }
}
