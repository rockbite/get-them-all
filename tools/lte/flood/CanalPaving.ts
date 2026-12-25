import { BufferGeometry, Float32BufferAttribute, Color } from 'three/webgpu';
import { CanalFootprint } from '../../../src/game/layouts/CanalFootprint';
import type { HarborGround } from '../../../src/game/layouts/HarborGround';
import type { StationPlace } from '../../../src/game/stations/StationLayout';

type Point = [number, number];
interface Block {
  polygon: Point[];
  mask: number;
}

/** Partition the low pavement once for all possible berth unlocks. Overlapping cuts carry both bits. */
function cut(block: Block, canal: CanalFootprint): Block[] {
  for (let edge = 0; edge < 6; edge++) {
    if (block.polygon.every(([x, z]) => canal.boundary(edge, x, z) <= 1e-7)) return [block];
  }
  const pieces: Block[] = [];
  let inside = block.polygon;
  for (let edge = 0; edge < 6 && inside.length; edge++) {
    const keep: Point[] = [],
      out: Point[] = [];
    for (let i = 0; i < inside.length; i++) {
      const a = inside[i],
        b = inside[(i + 1) % inside.length];
      const da = canal.boundary(edge, ...a),
        db = canal.boundary(edge, ...b);
      if (da >= -1e-7) keep.push(a);
      if (da <= 1e-7) out.push(a);
      if ((da > 1e-7 && db < -1e-7) || (db > 1e-7 && da < -1e-7)) {
        const t = da / (da - db);
        const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        keep.push(p);
        out.push(p);
      }
    }
    if (out.length >= 3) pieces.push({ polygon: out, mask: block.mask });
    inside = keep;
  }
  if (inside.length >= 3) pieces.push({ polygon: inside, mask: block.mask | canal.mask });
  return pieces;
}

export function canalPaving(ground: HarborGround, places: readonly StationPlace[]) {
  const divisions = [-512, -20, 0, 20, 512];
  let blocks: Block[] = divisions.slice(1).map((right, i) => ({
    polygon: [
      [divisions[i], -512],
      [divisions[i], 512],
      [right, 512],
      [right, -512],
    ],
    mask: 0,
  }));
  for (const place of places) {
    if (place.appearance?.model !== 'rescue-boat') continue;
    const canal = new CanalFootprint(place, ground.radius);
    blocks = blocks.flatMap((block) => cut(block, canal));
  }
  const positions: number[] = [],
    colors: number[] = [],
    masks: number[] = [];
  const paving = new Color(ground.spec.paving ?? '#f1e5d6').lerp(new Color(0xafbab6), 0.27);
  for (const { polygon, mask } of blocks)
    for (let i = 2; i < polygon.length; i++) {
      for (const [x, z] of [polygon[0], polygon[i - 1], polygon[i]]) {
        positions.push(x, ground.floodplainHeight(x), z);
        colors.push(paving.r, paving.g, paving.b);
        masks.push(mask);
      }
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('_slips', new Float32BufferAttribute(masks, 1));
  geometry.computeVertexNormals();
  return geometry;
}
