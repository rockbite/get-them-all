import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  TSL,
  Vector3,
  type Group,
  type Object3D,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { bladeRadius } from './AirliftModel';
import { clamp } from './Timing';

const vents = 14,
  clouds = 36;
const quads = 1 + vents + clouds;
const blades = 3,
  segments = 8;
const vertices = 4 * quads + blades * (segments + 1) * 3;

/** Vapor, the downwash shadow and the rotor trails need soft translucent edges.
 * They share a single vertex-alpha draw that is hidden outside the airlift. */
export class AirliftMist {
  private readonly positions = new Float32BufferAttribute(new Float32Array(vertices * 3), 3);
  private readonly colors = new Float32BufferAttribute(new Float32Array(vertices * 4), 4);
  private readonly local = new Matrix4();
  private readonly blades = new Matrix4();
  private readonly p = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private cursor = 0;

  constructor(
    private readonly scene: EventClassScene,
    parent: Group
  ) {
    const g = new BufferGeometry(),
      indices: number[] = [];
    const uv = new Float32BufferAttribute(new Float32Array(vertices * 2), 2);
    for (let i = 0; i < quads; i++) {
      const j = 4 * i;
      indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
      uv.setXY(j, -1, -1)
        .setXY(j + 1, 1, -1)
        .setXY(j + 2, 1, 1)
        .setXY(j + 3, -1, 1);
    }
    // Leave UV at the opacity peak for trails. Their fade follows the blade arc.
    for (let i = 0; i < blades; i++) {
      for (let j = 0; j < segments; j++) {
        const v = 4 * quads + 3 * (i * (segments + 1) + j);
        indices.push(v, v + 1, v + 3, v + 1, v + 4, v + 3, v + 1, v + 2, v + 4, v + 2, v + 5, v + 4);
      }
    }
    g.setIndex(indices);
    g.setAttribute('position', this.positions);
    g.setAttribute('color', this.colors);
    g.setAttribute('uv', uv);
    const mat = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      side: DoubleSide,
      forceSinglePass: true,
    });
    mat.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(0.85);
    mat.outputNode = scene.output;
    const mesh = new Mesh(g, mat);
    mesh.name = 'Cooling mist';
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    parent.add(mesh);
    this.local.makeRotationY(-parent.rotation.y);
  }

  private puff(x: number, y: number, z: number, r: number, opacity: number) {
    const { right, up } = this;
    for (let i = 0; i < 4; i++) {
      const u = i === 0 || i === 3 ? -r : r,
        v = i < 2 ? -r : r;
      this.positions.setXYZ(
        this.cursor,
        x + right.x * u + up.x * v,
        y + right.y * u + up.y * v,
        z + right.z * u + up.z * v
      );
      if (i < 2) this.colors.setXYZW(this.cursor++, 0.46, 0.68, 0.96, opacity);
      else this.colors.setXYZW(this.cursor++, 1.23, 1.26, 1.32, opacity);
    }
  }

  private trails(body: Object3D, rotor: Object3D) {
    this.blades.multiplyMatrices(body.matrix, rotor.matrix);
    for (let i = 0; i < blades; i++) {
      for (let j = 0; j <= segments; j++) {
        const f = j / segments,
          a = f * 0.94 - (i * 2 * Math.PI) / blades;
        const alpha = (1 - f) ** 2;
        for (let k = 0; k < 3; k++) {
          const r = k === 0 ? 0.29 : k === 1 ? 2.077 : bladeRadius;
          const p = this.p.set(r * Math.cos(a), 0.02, r * Math.sin(a)).applyMatrix4(this.blades);
          this.positions.setXYZ(this.cursor, p.x, p.y, p.z);
          if (k === 2) this.colors.setXYZW(this.cursor++, 1, 0.84, 0.15, alpha * 0.58);
          else this.colors.setXYZW(this.cursor++, 0.022, 0.043, 0.087, alpha * 0.37);
        }
      }
    }
  }

  update(t: number, body: Object3D, rotor: Object3D) {
    this.cursor = 0;
    for (let i = 0; i < 4; i++) {
      this.positions.setXYZ(
        this.cursor,
        body.position.x + (i === 0 || i === 3 ? -2.15 : 2.15),
        0.048,
        body.position.z + (i < 2 ? -1.44 : 1.44)
      );
      this.colors.setXYZW(this.cursor++, 0.041, 0.025, 0.09, 0.29);
    }
    this.right.set(1, 0, 0).applyQuaternion(this.scene.camera.quaternion).transformDirection(this.local);
    this.up.set(0, 1, 0).applyQuaternion(this.scene.camera.quaternion).transformDirection(this.local);
    // Escaping jets at the crater. Rotor wash blows them out of the way of the stream.
    for (let i = 0; i < vents; i++) {
      const u = clamp((t - 2.036 - i * 0.122) / 0.856);
      const angle = 2.4 * i + 0.47 * u,
        r = 0.69 + u * (1.1 + 0.34 * (i % 3));
      const alpha = Math.sin(Math.PI * u);
      this.puff(r * Math.cos(angle), 4 + 1.21 * u, r * Math.sin(angle), 0.29 + u * 0.89, alpha * 0.88);
    }
    // A second release boils up from the cooling seams and carries the dust
    // upwards. Clear the steam just as the fault starts to open.
    for (let i = 0; i < clouds; i++) {
      const u = clamp((t - 3.028 - 0.024 * i) / (1.29 - 0.012 * i));
      const angle = 2.4 * i + 0.59 * u;
      const r = 0.89 + 0.17 * (i % 4) + (0.55 + 0.6 * (i % 2)) * u;
      const y = 0.46 + 0.63 * (i % 5) + u * (1.68 + 0.24 * (i % 3)) + u * u * 1.87;
      const size = 0.54 + 0.96 * Math.sin(u * Math.PI) + 0.19 * (i % 3);
      const opacity = clamp(u * 4.3) * clamp((1 - u) * 2.1);
      this.puff(r * Math.cos(angle), y, r * Math.sin(angle), size, opacity * 0.86);
    }
    this.trails(body, rotor);
    this.colors.needsUpdate = this.positions.needsUpdate = true;
  }
}
