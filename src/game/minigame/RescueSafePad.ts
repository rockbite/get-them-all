import { BufferGeometry, Float32BufferAttribute, Shape, ShapeGeometry } from 'three/webgpu';

/** Presentation only: rescue detection and the crowd's existing gathering slots stay in the simulator. */
export function rescueSafePad(radius: number) {
  const halfWidth = radius * 1.16, corner = radius * .42, stroke = .12;
  const outline = (inset: number) => {
    const x = halfWidth - inset, top = -radius + inset, bottom = radius * 1.2 - inset, r = corner - inset;
    const shape = new Shape();
    shape.moveTo(-x + r, top);
    shape.lineTo(x - r, top);
    shape.absarc(x - r, top + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(x, bottom - r);
    shape.absarc(x - r, bottom - r, r, 0, Math.PI / 2, false);
    shape.lineTo(-x + r, bottom);
    shape.absarc(-x + r, bottom - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-x, top + r);
    shape.absarc(-x + r, top + r, r, Math.PI, Math.PI * 1.5, false);
    return shape;
  };
  const fill = new ShapeGeometry(outline(0), 12).rotateX(Math.PI / 2);
  fill.deleteAttribute('uv');
  // Matching corner samples form a continuous stroke; the top segment leaves the gate mouth open.
  const outer = outline(0).getPoints(12), inner = outline(stroke).getPoints(12);
  const positions: number[] = [], indices: number[] = [];
  const quad = (ax: number, az: number, bx: number, bz: number,
    cx: number, cz: number, dx: number, dz: number) => {
    const at = positions.length / 3;
    positions.push(ax, 0, az, bx, 0, bz, cx, 0, cz, dx, 0, dz);
    indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  for (let i = 1; i < outer.length; i++) {
    const a = outer[i - 1], b = outer[i], c = inner[i], d = inner[i - 1];
    if (i === 1) {
      const gap = .87;
      quad(a.x, a.y, -gap, a.y, -gap, d.y, d.x, d.y);
      quad(gap, b.y, b.x, b.y, c.x, c.y, gap, c.y);
    } else quad(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y);
  }
  const border = new BufferGeometry();
  border.setAttribute('position', new Float32BufferAttribute(positions, 3));
  border.setIndex(indices);
  return { fill, border };
}
