import {
  BufferGeometry, CylinderGeometry, DataTexture, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group,
  LinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial,
  PlaneGeometry, Quaternion, Shape, TorusGeometry, Vector3, type Node,
} from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const parkColors = { ivory: 0xfff0d9, cream: 0xf5dfbd, orange: 0xff8b12,
  bright: 0xffb338, dark: 0x484542, pink: 0xff5891, muted: 0xcbbb9f, steel: 0x85898a };

/** Palette materials are shared. Opaque authored pieces merge by material inside each ride cell. */
export class ParkMaterials {
  private readonly colors = new Map<number, MeshStandardNodeMaterial>();
  constructor(readonly output: Node) {}
  get(color: number) {
    let material = this.colors.get(color);
    if (!material) {
      material = new MeshStandardNodeMaterial({ color, roughness: .78, metalness: 0, vertexColors: true });
      material.outputNode = this.output;
      this.colors.set(color, material);
    }
    return material;
  }
  dispose() { for (const m of this.colors.values()) m.dispose(); }
}

export class ParkShapeBatch {
  private readonly parts = new Map<number, BufferGeometry[]>();
  private readonly transform = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3(1, 1, 1);
  constructor(private readonly materials: ParkMaterials) {}

  add(geometry: BufferGeometry, color: number, x = 0, y = 0, z = 0, rotation?: Quaternion) {
    this.position.set(x, y, z);
    this.rotation.copy(rotation ?? new Quaternion());
    this.transform.compose(this.position, this.rotation, this.scale);
    let baked = geometry;
    if (geometry.index) { baked = geometry.toNonIndexed(); geometry.dispose(); }
    baked.applyMatrix4(this.transform);
    // Mild baked contact shading belongs to each authored solid, so joints keep depth without an AO pass.
    baked.computeBoundingBox();
    const min = baked.boundingBox!.min.y, height = Math.max(.001, baked.boundingBox!.max.y - min);
    const positions = baked.getAttribute('position'), tones = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const t = (positions.getY(i) - min) / height;
      const tone = .78 + .22 * Math.sqrt(t);
      tones[i * 3] = tones[i * 3 + 1] = tones[i * 3 + 2] = tone;
    }
    baked.setAttribute('color', new Float32BufferAttribute(tones, 3));
    let bucket = this.parts.get(color);
    if (!bucket) { bucket = []; this.parts.set(color, bucket); }
    bucket.push(baked);
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, radius = .08) {
    this.add(new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2)), color, x, y, z);
  }
  cylinder(r: number, h: number, color: number, x = 0, y = 0, z = 0, top = r) {
    this.add(new CylinderGeometry(top, r, h, 32, 1), color, x, y, z);
  }
  bar(ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, color: number) {
    const delta = new Vector3(bx - ax, by - ay, bz - az);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), delta.clone().normalize());
    this.add(new CylinderGeometry(radius, radius, delta.length(), 10), color,
      (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, q);
  }
  ring(radius: number, tube: number, color: number, x: number, y: number, z: number, flat = false) {
    const geometry = new TorusGeometry(radius, tube, 8, 64);
    if (flat) geometry.rotateX(Math.PI / 2);
    this.add(geometry, color, x, y, z);
  }
  finish() {
    const root = new Group();
    for (const [color, pieces] of this.parts) {
      const merged = mergeGeometries(pieces, false);
      if (!merged) throw Error('Incompatible park geometry');
      merged.computeBoundingSphere();
      root.add(new Mesh(merged, this.materials.get(color)));
      for (const piece of pieces) piece.dispose();
    }
    this.parts.clear();
    return root;
  }
}

export function roundedPlatform(width: number, depth: number, height = .22, radius = .6) {
  const w = width / 2, d = depth / 2, r = Math.min(radius, w, d), shape = new Shape();
  shape.moveTo(-w + r, -d); shape.lineTo(w - r, -d);
  shape.quadraticCurveTo(w, -d, w, -d + r); shape.lineTo(w, d - r);
  shape.quadraticCurveTo(w, d, w - r, d); shape.lineTo(-w + r, d);
  shape.quadraticCurveTo(-w, d, -w, d - r); shape.lineTo(-w, -d + r);
  shape.quadraticCurveTo(-w, -d, -w + r, -d);
  const geometry = new ExtrudeGeometry(shape, { depth: height, bevelEnabled: true,
    bevelThickness: .045, bevelSize: .045, bevelSegments: 2, steps: 1, curveSegments: 12 });
  geometry.rotateX(-Math.PI / 2); geometry.translate(0, .05, 0);
  return geometry;
}

/** A shared soft contact stamp adds grounding without a shadow render target or another scene pass. */
export class ParkContactShadows {
  readonly material: MeshBasicNodeMaterial;
  private readonly texture: DataTexture;
  private readonly geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  constructor(output: Node) {
    const size = 64, pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const radius = ((x + .5) / size * 2 - 1) ** 2 + ((y + .5) / size * 2 - 1) ** 2;
      const a = Math.exp(-3.2 * radius * radius);
      const offset = (y * size + x) * 4;
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 255;
      pixels[offset + 3] = Math.round(a * 112);
    }
    this.texture = new DataTexture(pixels, size, size);
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
    this.material = new MeshBasicNodeMaterial({ map: this.texture, color: 0x9d8062,
      transparent: true, depthWrite: false, side: DoubleSide });
    this.material.outputNode = output;
  }
  make(width: number, depth: number, x = 0, z = 0) {
    const mesh = new Mesh(this.geometry, this.material);
    mesh.scale.set(width * 1.65, 1, depth * 1.65);
    mesh.position.set(x + .18, .012, z + .16);
    return mesh;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); this.texture.dispose(); }
}

export function disposeParkGeometry(root: Group) {
  root.traverse(object => { if (object instanceof Mesh) object.geometry.dispose(); });
  root.clear();
}
