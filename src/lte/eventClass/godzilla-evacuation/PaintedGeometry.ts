import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, SphereGeometry } from 'three/webgpu';

export type Solid = { geometry: BufferGeometry; color: number };
export function block(x: number, y: number, z: number, w: number, h: number, d: number, color: number): Solid {
  return { geometry: new BoxGeometry(w, h, d).translate(x, y, z), color };
}
export function combine(solids: Solid[]) {
  const positions: number[] = [],
    colors: number[] = [];
  for (const { geometry, color } of solids) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.getAttribute('position'),
      tint = new Color(color);
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      colors.push(tint.r, tint.g, tint.b);
    }
    if (g !== geometry) g.dispose();
    geometry.dispose();
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

export function oval(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number): Solid {
  return { geometry: new SphereGeometry(1, 10, 6).scale(rx, ry, rz).translate(x, y, z), color };
}
