import {
  BufferGeometry, CatmullRomCurve3, CylinderGeometry, DataTexture, DoubleSide, ExtrudeGeometry, Float32BufferAttribute,
  Group, LatheGeometry, LinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial,
  PlaneGeometry, Quaternion, Shape, SphereGeometry, TorusGeometry, TSL, TubeGeometry, Vector2, Vector3, type Node,
} from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Ivory is the shared body and orange the family colour. Each ride adds one soft accent of its own, taken from the
 * Harbor paints and lightened to clay: slide sage, trampoline teal, teacups rose, bumper sky, swings coral, stage plum.
 */
export const parkColors = { ivory: 0xfff0d9, cream: 0xf5dfbd, orange: 0xff8b12,
  bright: 0xffb338, dark: 0x484542, pink: 0xff5891, muted: 0xcbbb9f, steel: 0x85898a, dust: 0xdac7aa,
  butter: 0xffd36b, coral: 0xf5745a, rose: 0xf79a9c, blush: 0xf8d6c8, sage: 0xc2d596, fern: 0x98ba6a,
  teal: 0x6cc1b3, sky: 0x86bfdc, plum: 0xba9ccb };

/** Palette materials are shared. Opaque authored pieces merge by material inside each ride cell. */
export class ParkMaterials {
  private readonly colors = new Map<number, MeshStandardNodeMaterial>();
  private readonly waking = new Map<number, MeshStandardNodeMaterial>();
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
  /** Construction pieces fade from dust to their own colour; each mesh carries `userData.wake` (0..1). */
  wake(color: number) {
    let material = this.waking.get(color);
    if (!material) {
      material = new MeshStandardNodeMaterial({ color, roughness: .78, metalness: 0, vertexColors: true });
      const wake = TSL.uniform(0).onObjectUpdate(({ object }) => (object?.userData.wake as number | undefined) ?? 1);
      material.colorNode = TSL.mix(TSL.color(parkColors.dust), TSL.materialColor, wake);
      material.outputNode = this.output;
      this.waking.set(color, material);
    }
    return material;
  }
  dispose() {
    for (const m of this.colors.values()) m.dispose();
    for (const m of this.waking.values()) m.dispose();
  }
}

/** One solid inside a merged mesh. Construction replays these vertex ranges as loose pieces. */
export interface ParkPieceRange { piece: number; start: number; count: number }
interface Solid { geometry: BufferGeometry; piece: number }

export class ParkShapeBatch {
  private readonly parts = new Map<number, Solid[]>();
  private readonly transform = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private piece = 0;
  private joined = false;
  constructor(private readonly materials: ParkMaterials) {}

  /** Solids added inside `author` build themselves as one piece. */
  join(author: () => void) {
    this.piece++; this.joined = true;
    author();
    this.joined = false;
  }

  add(geometry: BufferGeometry, color: number, x = 0, y = 0, z = 0, rotation?: Quaternion, sx = 1, sy = sx, sz = sx, shade = .22) {
    if (!this.joined) this.piece++;
    this.position.set(x, y, z);
    if (rotation) this.rotation.copy(rotation); else this.rotation.identity();
    this.transform.compose(this.position, this.rotation, this.scale.set(sx, sy, sz));
    let baked = geometry;
    if (geometry.index) { baked = geometry.toNonIndexed(); geometry.dispose(); }
    for (const name of Object.keys(baked.attributes)) if (name !== 'position' && name !== 'normal') baked.deleteAttribute(name);
    baked.applyMatrix4(this.transform);
    // Mild baked contact shading belongs to each authored solid, so joints keep depth without an AO pass.
    baked.computeBoundingBox();
    const min = baked.boundingBox!.min.y, height = Math.max(.001, baked.boundingBox!.max.y - min);
    const positions = baked.getAttribute('position'), tones = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const t = (positions.getY(i) - min) / height;
      const tone = 1 - shade + shade * Math.sqrt(Math.max(0, t));
      tones[i * 3] = tones[i * 3 + 1] = tones[i * 3 + 2] = tone;
    }
    baked.setAttribute('color', new Float32BufferAttribute(tones, 3));
    let bucket = this.parts.get(color);
    if (!bucket) { bucket = []; this.parts.set(color, bucket); }
    bucket.push({ geometry: baked, piece: this.piece });
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, radius = .08, rotation?: Quaternion) {
    this.add(new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2)), color, x, y, z, rotation);
  }
  cylinder(r: number, h: number, color: number, x = 0, y = 0, z = 0, top = r) {
    this.add(new CylinderGeometry(top, r, h, 32, 1), color, x, y, z);
  }
  ball(r: number, color: number, x = 0, y = 0, z = 0, sy = 1, sz = 1, sx = 1) {
    this.add(new SphereGeometry(r, 24, 16), color, x, y, z, undefined, sx, sy, sz);
  }
  /** Rounded solid of revolution from [radius, height] pairs. */
  lathe(outline: readonly (readonly [number, number])[], color: number, x = 0, y = 0, z = 0, rotation?: Quaternion, slices = 36, from = 0, sweep = Math.PI * 2) {
    this.add(new LatheGeometry(outline.map(p => new Vector2(p[0], p[1])), slices, from, sweep), color, x, y, z, rotation);
  }
  /** Fat clay tube with round ends. */
  tube(points: readonly (readonly [number, number, number])[], radius: number, color: number, closed = false, segments = 28) {
    const path = points.map(p => new Vector3(...p)), curve = new CatmullRomCurve3(path, closed, 'centripetal');
    const pieces: BufferGeometry[] = [new TubeGeometry(curve, segments, radius, 14, closed).toNonIndexed()];
    if (!closed) for (const end of [path[0], path[path.length - 1]])
      pieces.push(new SphereGeometry(radius, 14, 10).translate(end.x, end.y, end.z).toNonIndexed());
    const merged = mergeGeometries(pieces, false)!;
    for (const piece of pieces) piece.dispose();
    this.add(merged, color);
  }
  bar(ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, color: number, end = radius) {
    const delta = new Vector3(bx - ax, by - ay, bz - az);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), delta.clone().normalize());
    this.add(new CylinderGeometry(end, radius, delta.length(), 14), color,
      (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, q);
  }
  ring(radius: number, tube: number, color: number, x: number, y: number, z: number, flat = false, rotation?: Quaternion) {
    const geometry = new TorusGeometry(radius, tube, 12, 56);
    if (flat) geometry.rotateX(Math.PI / 2);
    this.add(geometry, color, x, y, z, rotation);
  }
  finish() {
    const root = new Group();
    for (const [color, solids] of this.parts) {
      const merged = mergeGeometries(solids.map(s => s.geometry), false);
      if (!merged) throw Error('Incompatible park geometry');
      merged.computeBoundingSphere();
      const mesh = new Mesh(merged, this.materials.get(color)), pieces: ParkPieceRange[] = [];
      let start = 0;
      for (const { geometry, piece } of solids) {
        const count = geometry.getAttribute('position').count, last = pieces[pieces.length - 1];
        if (last?.piece === piece) last.count += count; else pieces.push({ piece, start, count });
        start += count; geometry.dispose();
      }
      mesh.userData.pieces = pieces; mesh.userData.color = color;
      root.add(mesh);
    }
    this.parts.clear();
    return root;
  }
}

/** Rounded slab with a soft pillow edge. `lobes` turns it into the scalloped tea tray. */
export function roundedPlatform(width: number, depth: number, height = .22, radius = .6, lobes = 0) {
  const w = width / 2 - .05, d = depth / 2 - .05, r = Math.min(radius, w, d), shape = new Shape();
  if (lobes) {
    for (let i = 0; i <= lobes * 14; i++) {
      const a = i / (lobes * 14) * Math.PI * 2, bump = .925 + .075 * Math.sqrt(Math.abs(Math.sin(a * lobes / 2)));
      const x = Math.sin(a) * w * bump, y = Math.cos(a) * d * bump;
      if (i) shape.lineTo(x, y); else shape.moveTo(x, y);
    }
  } else {
    shape.moveTo(-w + r, -d); shape.lineTo(w - r, -d);
    shape.quadraticCurveTo(w, -d, w, -d + r); shape.lineTo(w, d - r);
    shape.quadraticCurveTo(w, d, w - r, d); shape.lineTo(-w + r, d);
    shape.quadraticCurveTo(-w, d, -w, d - r); shape.lineTo(-w, -d + r);
    shape.quadraticCurveTo(-w, -d, -w + r, -d);
  }
  const geometry = new ExtrudeGeometry(shape, { depth: height, bevelEnabled: true,
    bevelThickness: .05, bevelSize: .05, bevelSegments: 3, steps: 1, curveSegments: 14 });
  geometry.rotateX(-Math.PI / 2); geometry.translate(0, .05, 0);
  return geometry;
}

/** Sweep a closed [across, up] outline along a level-banked path, with smooth sides and flat caps. */
export function sweepOutline(path: readonly Vector3[], outline: readonly (readonly [number, number])[], from = 0, to = path.length - 1) {
  const positions: number[] = [], indices: number[] = [], n = outline.length;
  const tangent = new Vector3(), side = new Vector3(), up = new Vector3(), world = new Vector3(0, 1, 0);
  // Sections of one path share its tangents, so their ends meet exactly.
  for (let i = from; i <= to; i++) {
    tangent.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]).normalize();
    side.crossVectors(world, tangent).normalize(); up.crossVectors(tangent, side);
    for (const [s, u] of outline) positions.push(path[i].x + side.x * s + up.x * u, path[i].y + side.y * s + up.y * u, path[i].z + side.z * s + up.z * u);
    const row = i - from;
    if (row) for (let k = 0; k < n; k++) {
      const a = (row - 1) * n + k, b = (row - 1) * n + (k + 1) % n, c = row * n + k, d = row * n + (k + 1) % n;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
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
  make(width: number, depth: number, x = 0, z = 0, y = .012) {
    const mesh = new Mesh(this.geometry, this.material);
    mesh.scale.set(width * 1.65, 1, depth * 1.65);
    mesh.position.set(x + .18, y, z + .16);
    return mesh;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); this.texture.dispose(); }
}

export function disposeParkGeometry(root: Group) {
  root.traverse(object => { if (object instanceof Mesh) object.geometry.dispose(); });
  root.clear();
}
