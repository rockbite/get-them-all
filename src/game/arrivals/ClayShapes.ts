import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion,
  SphereGeometry, Vector3 } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Bake the painted pieces of a toy into one lit surface at construction time. */
export class ClayShapes {
  private readonly pieces: BufferGeometry[] = [];
  part(geometry: BufferGeometry, color: number, x: number, y: number, z: number,
    sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute('uv');
    const shade = new Color(color), count = g.getAttribute('position').count;
    const rgb = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) shade.toArray(rgb, i * 3);
    g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z),
      new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz)));
    this.pieces.push(g);
  }
  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, bevel = .035, rz = 0) {
    const shape = bevel <= .02 ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, bevel);
    this.part(shape, color, x, y, z, 1, 1, 1, 0, 0, rz);
  }
  oval(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.part(new SphereGeometry(1, 12, 7), color, x, y, z, w / 2, h / 2, d / 2);
  }
  cylinder(color: number, x: number, y: number, z: number, top: number, base: number, h: number, tilt = 0, sides = 12) {
    this.part(new CylinderGeometry(top, base, h, sides), color, x, y, z, 1, 1, 1, tilt);
  }
  // Extrude a footprint. Use a convex perimeter ordered counter-clockwise in x/z.
  hull(color: number, y: number, h: number, points: number[][], bottomScale = 1) {
    const vertices: number[] = [];
    const ring = (i: number, top: boolean) => [points[i][0] * (top ? 1 : bottomScale),
      y + (top ? h : 0), points[i][1] * (top ? 1 : bottomScale)];
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      vertices.push(...ring(i, true), 0, y + h, 0, ...ring(j, true),
        ...ring(i, false), ...ring(j, false), 0, y, 0,
        ...ring(i, false), ...ring(i, true), ...ring(j, true),
        ...ring(i, false), ...ring(j, true), ...ring(j, false));
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    g.computeVertexNormals();
    this.part(g, color, 0, 0, 0);
  }
  bake() {
    const geometry = mergeGeometries(this.pieces)!;
    for (const piece of this.pieces) piece.dispose();
    this.pieces.length = 0;
    geometry.computeBoundingSphere();
    return geometry;
  }
}
