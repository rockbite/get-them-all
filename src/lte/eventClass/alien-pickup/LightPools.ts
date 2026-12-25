import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  TSL,
  Vector3,
  type Object3D,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';

/** Screen-facing lamp halos and soft pools on the pavement need translucent radial falloff.
 * All of them use one retained draw with no lights, offscreen targets or bloom pass. */
export class LightPools {
  private readonly parents = new Set<Object3D>();
  private readonly spots: { parent: Object3D; center: Vector3; width: number; height: number }[] = [];
  private readonly colors: number[] = [];
  private readonly layers: { parent: Object3D; g: BufferGeometry; tint: Color; opacity: number; start: number }[] = [];
  private rgba!: Float32BufferAttribute;
  layer(parent: Object3D, g: BufferGeometry) {
    const layer = { parent, g, start: 0, tint: new Color(), opacity: 1 };
    this.parents.add(parent);
    this.layers.push(layer);
    return layer;
  }
  private positions!: Float32BufferAttribute;
  private readonly p = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  constructor(private readonly scene: EventClassScene) {}
  add(parent: Object3D, x: number, y: number, z: number, size: number, tint = 0xffaa4f, opacity = 0.68, depth = 0) {
    this.parents.add(parent);
    this.spots.push({ parent, center: new Vector3(x, y, z), width: size, height: depth });
    const color = new Color(tint);
    for (let i = 0; i < 4; i++) this.colors.push(color.r, color.g, color.b, opacity);
    return this.spots[this.spots.length - 1];
  }
  build() {
    const g = new BufferGeometry(),
      uv: number[] = [],
      indices: number[] = [];

    for (let i = 0; i < this.spots.length; i++) {
      const j = i * 4;
      indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
      uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
    }
    for (const layer of this.layers) {
      layer.start = this.colors.length / 4;
      const n = layer.g.getAttribute('position').count;
      for (let i = 0; i < n; i++) {
        this.colors.push(0, 0, 0, 0);
        uv.push(0, 0);
      }
      for (const k of layer.g.index!.array) indices.push(k + layer.start);
      layer.g.dispose(); // Source attributes remain CPU-only.
    }
    this.positions = new Float32BufferAttribute(new Float32Array((this.colors.length / 4) * 3), 3);
    g.setAttribute('position', this.positions);
    this.rgba = new Float32BufferAttribute(this.colors, 4);
    g.setAttribute('color', this.rgba);
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    const material = new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
    });
    material.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(3);
    material.outputNode = this.scene.output;
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.scene.root.add(mesh);
  }
  update() {
    const { p, up, right, positions } = this;
    // Resolve each source once, including the single transform shared by every dust mote.
    for (const parent of this.parents) if (parent.visible) parent.updateWorldMatrix(true, false);
    for (let i = 0; i < this.spots.length; i++) {
      const { parent, center, width, height } = this.spots[i];
      if (!parent.visible) {
        positions.array.fill(0, i * 12, i * 12 + 12);
        continue;
      }
      p.copy(center).applyMatrix4(parent.matrixWorld);
      if (height) {
        right.setFromMatrixColumn(parent.matrixWorld, 0).multiplyScalar(width);
        up.setFromMatrixColumn(parent.matrixWorld, 2).multiplyScalar(-height);
      } else {
        right.setFromMatrixColumn(this.scene.camera.matrixWorld, 0).multiplyScalar(width);
        up.setFromMatrixColumn(this.scene.camera.matrixWorld, 1).multiplyScalar(width);
      }
      for (let j = 0; j < 4; j++) {
        const a = j === 0 || j === 3 ? -1 : 1,
          b = j < 2 ? -1 : 1;
        positions.setXYZ(
          i * 4 + j,
          p.x + a * right.x + b * up.x,
          p.y + a * right.y + b * up.y,
          p.z + a * right.z + b * up.z
        );
      }
    }
    for (const layer of this.layers) {
      const { parent, g, start, tint, opacity } = layer;
      const pos = g.getAttribute('position'),
        color = g.getAttribute('color');
      if (!parent.visible) {
        positions.array.fill(0, start * 3, (start + pos.count) * 3);
        continue;
      }
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(parent.matrixWorld);
        positions.setXYZ(start + i, p.x, p.y, p.z);
        this.rgba.setXYZW(
          start + i,
          color.getX(i) * tint.r,
          color.getY(i) * tint.g,
          color.getZ(i) * tint.b,
          color.getW(i) * opacity
        );
      }
      this.rgba.addUpdateRange(start * 4, pos.count * 4);
    }
    this.rgba.needsUpdate = true;
    positions.needsUpdate = true;
  }
}
