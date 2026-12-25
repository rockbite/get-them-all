import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';
import type { RescueWallPath } from './RescueWallPaths';

/** Static retained sweeps for the shared clay/decal batches: one height, continuous corners, no junction caps. */
export function rescueWallGeometry(paths: readonly RescueWallPath[], thickness: number, height: number) {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
  const shadowPoints: number[] = [], shadowColors: number[] = [], shadowIndices: number[] = [];
  const bevel = Math.min(.12, thickness * .46, height * .2), half = thickness / 2;
  const profile: { u: number; y: number; nu: number; ny: number }[] = [];
  for (let corner = 0; corner < 4; corner++) for (let j = 0; j <= 4; j++) {
    const angle = (corner + j / 4) * Math.PI / 2, nu = Math.cos(angle), ny = Math.sin(angle);
    profile.push({ u: (corner === 0 || corner === 3 ? 1 : -1) * (half - bevel) + nu * bevel,
      y: height / 2 + (corner < 2 ? 1 : -1) * (height / 2 - bevel) + ny * bevel, nu, ny });
  }
  const width = profile.length, feather = [-1, -.64, -.37, -.19, -.07, 0, 0, .07, .19, .37, .64, 1];
  const alpha = [0, .067, .20, .39, .70, 1, 1, .70, .39, .20, .067, 0];
  for (const path of paths) {
    const points = path.points, count = points.length, base = positions.length / 3, shadowBase = shadowPoints.length / 3;
    const rows = count + (path.closed ? 1 : 0);
    for (let i = 0; i < rows; i++) {
      const p = points[i % count];
      const a = points[path.closed ? (i + count - 1) % count : Math.max(0, i - 1)];
      const b = points[path.closed ? (i + 1) % count : Math.min(count - 1, i + 1)];
      // Unit-segment bisector preserves smooth normals even beside very long straight walls.
      const al = Math.hypot(p.x - a.x, p.z - a.z) || 1, bl = Math.hypot(b.x - p.x, b.z - p.z) || 1;
      const dx = (p.x - a.x) / al + (b.x - p.x) / bl, dz = (p.z - a.z) / al + (b.z - p.z) / bl;
      const length = Math.hypot(dx, dz), nx = dz / length, nz = -dx / length;
      for (const v of profile) {
        positions.push(p.x + nx * v.u, v.y, p.z + nz * v.u);
        normals.push(nx * v.nu, v.ny, nz * v.nu);
        const contact = .14 * Math.exp(-v.y / height * 6) + .035 * (1 - v.y / height), shade = 1 - contact;
        colors.push(shade, shade * (1 - .105 * contact), shade * (1 - .26 * contact));
      }
      if (i) for (let j = 0; j < width; j++) {
        const a = base + (i - 1) * width + j, b = base + (i - 1) * width + (j + 1) % width;
        indices.push(a, b, a + width, b, b + width, a + width);
      }
      for (let j = 0; j < feather.length; j++) {
        const u = (j < 6 ? -1 : 1) * thickness * .37 + feather[j] * .36;
        shadowPoints.push(p.x + nx * u, 0, p.z + nz * u); shadowColors.push(1, 1, 1, alpha[j]);
        if (i && j) {
          const a = shadowBase + (i - 1) * feather.length + j - 1, b = a + feather.length;
          shadowIndices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    if (!path.closed) for (let i = 1; i < width - 1; i++) {
      const end = base + (count - 1) * width;
      indices.push(base, base + i + 1, base + i, end, end + i, end + i + 1);
    }
  }
  const solid = new BufferGeometry(), shadow = new BufferGeometry();
  solid.setAttribute('position', new Float32BufferAttribute(positions, 3));
  solid.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  solid.setAttribute('color', new Float32BufferAttribute(colors, 3)); solid.setIndex(indices);
  shadow.setAttribute('position', new Float32BufferAttribute(shadowPoints, 3));
  shadow.setAttribute('color', new Float32BufferAttribute(shadowColors, 4)); shadow.setIndex(shadowIndices);
  solid.computeBoundingSphere(); shadow.computeBoundingSphere();
  return { solid, shadow };
}
