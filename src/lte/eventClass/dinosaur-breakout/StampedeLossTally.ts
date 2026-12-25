import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial, type Texture } from 'three/webgpu';
import type { EventClassContext } from '../EventClass';

const life = 1.4;
// Each 32-unit square has a transparent gutter. The sheet contains a ticket, a minus, then 0–9.
const cell = 32, columns = 6, rows = 2;
const ticketAdvance = 26, minusAdvance = 14, digitAdvance = 14;
const maxGlyphs = 2 + String(Number.MAX_SAFE_INTEGER).length;

export class StampedeLossTally {
  readonly ready: Promise<void>;
  private readonly geometry = new BufferGeometry();
  private readonly positions = new BufferAttribute(new Float32Array(maxGlyphs * 4 * 3), 3).setUsage(DynamicDrawUsage);
  private readonly uvs = new BufferAttribute(new Float32Array(maxGlyphs * 4 * 2), 2).setUsage(DynamicDrawUsage);
  // World-space hit feedback needs an unlit, alpha-blended surface above the moving crowd.
  private readonly material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false });
  private readonly mesh = new Mesh(this.geometry, this.material);
  private disposed = false;
  private age = Infinity;
  private x = 0;
  private z = 0;

  constructor(private readonly ctx: EventClassContext) {
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('uv', this.uvs);
    const indices: number[] = [];
    for (let i = 0; i < maxGlyphs * 4; i += 4) indices.push(i, i+1, i+2, i, i+2, i+3);
    this.geometry.setIndex(indices);
    this.geometry.setDrawRange(0, 0);
    this.material.outputNode = ctx.scene.output;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.name = 'Stampede passenger losses';
    ctx.scene.root.add(this.mesh);
    this.ready = this.load();
  }

  private async load() {
    const bytes = this.ctx.asset('loss-glyphs');
    const file = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
    const atlas: Texture = await file.parser.getDependency('texture', 0);
    if (this.disposed) { this.releaseAtlas(atlas); return; }
    atlas.colorSpace = 'srgb';
    this.material.map = atlas;
    this.material.needsUpdate = true;
  }

  reset() {
    this.ctx.gameplay.state.rageLossCount = 0;
    this.mesh.visible = false;
    this.age = Infinity;
  }

  hit(x: number, z: number, hits: number, age: number) {
    if (hits <= 0) return;
    const state = this.ctx.gameplay.state;
    state.rageLossCount = (state.rageLossCount ?? 0) + hits;
    if (age >= life) return;
    this.x = x;
    this.z = z;
    this.age = age;
    this.build(state.rageLossCount);
    this.update(0);
  }

  update(dt: number) {
    this.age += dt;
    this.mesh.visible = this.age < life;
    if (!this.mesh.visible) return;
    const camera = this.ctx.scene.camera, pixel = 2 / (390 * camera.projectionMatrix.elements[0]);
    this.mesh.quaternion.copy(camera.quaternion);
    this.mesh.position.set(this.x, 2.65, this.z);
    const rise = 1 - Math.max(0, 1 - this.age / life) ** 2;
    this.mesh.translateY((16 + 10 * rise) * pixel);
    const pulse = Math.max(0, 1 - this.age / .18);
    this.mesh.scale.setScalar(pixel * (1 + .12 * pulse * pulse));
    this.material.opacity = Math.min(1, (life - this.age) / .3);
  }

  private build(total: number) {
    const digits = String(total), width = ticketAdvance + minusAdvance + digitAdvance * digits.length;
    let x = -width / 2;
    this.glyph(0, 0, x + ticketAdvance / 2);
    x += ticketAdvance;
    this.glyph(1, 1, x + minusAdvance / 2);
    x += minusAdvance;
    for (let i = 0; i < digits.length; i++, x += digitAdvance)
      this.glyph(i + 2, digits.charCodeAt(i) - 48 + 2, x + digitAdvance / 2);

    const count = digits.length + 2;
    this.geometry.setDrawRange(0, count * 6);
    for (const attribute of [this.positions, this.uvs]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * 4 * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  private glyph(slot: number, index: number, center: number) {
    const i = slot * 4, left = center - cell / 2, right = center + cell / 2;
    this.positions.setXYZ(i, left, -cell/2, 0); this.positions.setXYZ(i+1, right, -cell/2, 0);
    this.positions.setXYZ(i+2, right, cell/2, 0); this.positions.setXYZ(i+3, left, cell/2, 0);
    const u = (index % columns) / columns, v = Math.floor(index / columns) / rows;
    this.uvs.setXY(i, u, v+1/rows); this.uvs.setXY(i+1, u+1/columns, v+1/rows);
    this.uvs.setXY(i+2, u+1/columns, v); this.uvs.setXY(i+3, u, v);
  }

  private releaseAtlas(texture: Texture) {
    texture.dispose();
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
  }

  dispose() {
    this.disposed = true;
    this.mesh.removeFromParent();
    this.geometry.dispose();
    if (this.material.map) this.releaseAtlas(this.material.map);
    this.material.dispose();
  }
}
