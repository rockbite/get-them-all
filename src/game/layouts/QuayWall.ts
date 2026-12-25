import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';
import type { HarborGround } from './HarborGround';
import type { StationPlace } from '../stations/StationLayout';
import { gateAxis } from '../gate/GateContact';

/** One low, continuous coping along each bank, interrupted at the actual berth landings. */
export function quayWall(ground: HarborGround, places: readonly StationPlace[]) {
  const vertices: number[] = [];
  const shore = ground.spec.shore;
  const quad = (a: number[], b: number[], c: number[], d: number[]) =>
    vertices.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (const edge of ['left', 'right'] as const) {
    const gaps: [number, number][] = [];
    for (const p of places) {
      const side = p.center.x * gateAxis.z - p.center.z * gateAxis.x;
      if ((edge === 'left') !== side < 0) continue;
      const depth = p.center.x * gateAxis.x + p.center.z * gateAxis.z - ground.radius;
      gaps.push([depth - 2.05, depth + 2.05]);
    }
    for (let i = 1; i < shore.length; i++) {
      const a = shore[i - 1],
        b = shore[i];
      const cuts = [a.depth, b.depth, ...gaps.flat().filter((d) => d > a.depth && d < b.depth)].sort(
        (x, y) => x - y,
      );
      const at = (d: number) =>
        ground.bank(a, edge) +
        ((ground.bank(b, edge) - ground.bank(a, edge)) * (d - a.depth)) / (b.depth - a.depth);
      for (let j = 1; j < cuts.length; j++) {
        const lo = cuts[j - 1],
          hi = cuts[j],
          mid = (lo + hi) / 2;
        if (lo === hi || gaps.some(([l, h]) => l < mid && mid < h)) continue;
        const sign = edge === 'left' ? -1 : 1;
        const points = [
          [at(lo), lo],
          [at(hi), hi],
          [at(hi) - sign * 0.14, hi],
          [at(lo) - sign * 0.14, lo],
        ];
        if (edge === 'right') points.reverse();
        const low = points.map(([x, z]) => [x, 0.003, z]),
          high = points.map(([x, z]) => [x, 0.215, z]);
        quad(high[0], high[1], high[2], high[3]);
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          quad(low[k], low[n], high[n], high[k]);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}
