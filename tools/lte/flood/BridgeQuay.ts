import { canalPaving } from './CanalPaving';
import { BufferGeometry, Color, Float32BufferAttribute } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ClayShapes } from '../../../src/game/arrivals/ClayShapes';
import type { StationPlace } from '../../../src/game/stations/StationLayout';
import type { HarborGround } from '../../../src/game/layouts/HarborGround';

/** One retained clay part for the carriageway, lower streets, stair landings and parapets. */
export function bridgeQuay(ground: HarborGround, places: readonly StationPlace[]) {
  const road = ground.spec.terraced!,
    roadProfile = road.profile;
  const middleRoad = roadProfile[2][0],
    upperRoad = roadProfile[4][0];
  const xyz: number[] = [],
    rgb: number[] = [];
  const groundColor = new Color(ground.spec.paving ?? '#f1e5d6');
  const limestone = groundColor.clone().lerp(new Color(0xfff7e9), 0.5);
  const upper = groundColor.clone(),
    middle = groundColor.clone().lerp(new Color(0xbfc1bc), 0.23);
  const lower = groundColor.clone().lerp(new Color(0x969f9e), 0.29);
  const cutStone = groundColor.clone().lerp(new Color(0x9d9a8d), 0.48);
  type Point = [number, number, number];
  const face = (a: Point, b: Point, c: Point, d: Point, color: Color) => {
    for (const p of [a, b, c, a, c, d]) {
      xyz.push(...p);
      rgb.push(color.r, color.g, color.b);
    }
  };
  const fittings = new ClayShapes();
  // Broad stairs turn the far ends into a stepped riverfront square.
  for (const t of [middleRoad, upperRoad]) {
    const front = ground.frontAt(t),
      d = front - 0.65;
    const center = (ground.contour(d, 'left', t) + ground.contour(d, 'right', t)) * 0.5;
    const y = t === upperRoad ? roadProfile[4][1] : roadProfile[2][1];
    for (let step = 0; step < 4; step++) {
      const top = y - 0.035 * step;
      fittings.box(0xeee2cf, center, top - 0.048, front - 0.29 + step * 0.27, 2.65, 0.1, 0.3, 0.025);
    }
    for (const sign of [-1, 1]) {
      fittings.box(0xe3d6c1, center + sign * 1.43, y - 0.05, front + 0.06, 0.2, 0.22, 1.23, 0.035);
      fittings.cylinder(0x8d9f9c, center + sign * 1.43, y + 0.08, d, 0.084, 0.1, 0.14, 0, 12);
    }
  }
  // A bench on the high, non-queue side of the seawall gives the paved apron a city scale.
  for (const x of [-8.4, 8.4]) {
    for (const dx of [-0.49, 0.49]) fittings.box(0x798784, x + dx, 0.14, -0.75, 0.14, 0.28, 0.33, 0.04);
    fittings.box(0x8fa1a0, x, 0.3, -0.75, 1.46, 0.14, 0.43, 0.055);
  }
  const levels = roadProfile.map(([level]) => level);
  // The last cross-section of each nested road has clipped corners and a flat front face.
  const depths = new Set<number>([
    -512,
    ...ground.spec.shore.map((p) => p.depth),
    road.dryApron,
    road.dryApron + road.transition,
  ]);
  for (const t of levels) {
    const end = ground.frontAt(t);
    depths.add(end);
    depths.add(end - 0.65);
  }
  const end = ground.frontAt(0);
  const rows = [...depths].filter((d) => d <= end).sort((a, b) => a - b);
  const deck = [lower, middle, middle, upper, upper];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i];
    for (const edge of ['left', 'right'] as const) {
      const sign = edge === 'left' ? -1 : 1;
      const point = (d: number, t: number, y: number, inset = 0): Point => [
        ground.contour(d, edge, t) - sign * inset,
        y,
        d,
      ];
      const strip = (a0: Point, b0: Point, b1: Point, a1: Point, paint: Color) => {
        if (sign > 0) face(a1, b1, b0, a0, paint);
        else face(a0, b0, b1, a1, paint);
      };

      for (let j = 1; j < levels.length; j++) {
        const [lo, h0] = roadProfile[j - 1],
          [hi, h1] = roadProfile[j];
        strip(point(a, lo, h0), point(b, lo, h0), point(b, hi, h1), point(a, hi, h1), deck[j - 1]);
      }
      // Exposed quay fascia and its narrow chamfer at the river edge.
      strip(
        point(a, 0, -0.72, -0.025),
        point(b, 0, -0.72, -0.025),
        point(b, 0, roadProfile[0][1] - 0.025, -0.025),
        point(a, 0, roadProfile[0][1] - 0.025, -0.025),
        cutStone,
      );
      strip(
        point(a, 0, roadProfile[0][1] - 0.025, -0.025),
        point(b, 0, roadProfile[0][1] - 0.025, -0.025),
        point(b, 0, roadProfile[0][1]),
        point(a, 0, roadProfile[0][1]),
        limestone,
      );
    }
    if (a < ground.frontAt(1)) {
      const x = (d: number, e: 'left' | 'right') => ground.contour(d, e, 1);
      face(
        [x(a, 'left'), 0.001, a],
        [x(b, 'left'), 0.001, b],
        [x(b, 'right'), 0.001, b],
        [x(a, 'right'), 0.001, a],
        upper,
      );
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3));
  geometry.computeVertexNormals();
  const furniture = fittings.bake();
  const paving = canalPaving(ground, places);
  for (const part of [geometry, furniture])
    part.setAttribute(
      '_slips',
      new Float32BufferAttribute(new Float32Array(part.getAttribute('position').count), 1),
    );
  const merged = mergeGeometries([geometry, furniture, paving])!;
  paving.dispose();
  geometry.dispose();
  furniture.dispose();
  return merged;
}

/** Bake the small lateral adjustment for wheel growth. The rest of the quay stays rigid. */
export function bakeBridge(ground: HarborGround, places: readonly StationPlace[]) {
  const previous = ground.radius;
  const build = (radius: number) => {
    for (const p of places) p.place(radius);
    ground.radius = radius;
    return bridgeQuay(ground, places);
  };
  const base = build(3),
    expanded = build(4);
  const a = base.getAttribute('position'),
    b = expanded.getAttribute('position');
  if (a.count !== b.count) throw Error('Bridge topology changed during wheel growth');
  const delta = new Float32Array(a.count);
  for (let i = 0; i < a.count; i++) delta[i] = b.getX(i) - a.getX(i);
  base.setAttribute('_apron', new Float32BufferAttribute(delta, 1));
  expanded.dispose();
  for (const p of places) p.place(previous);
  ground.radius = previous;
  return base;
}
