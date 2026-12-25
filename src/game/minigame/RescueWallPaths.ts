import type { SceneSettings } from '../settings';
import type { RescueLayout } from './RescueLayout';
import { rescueRoomWalls } from './RescueRoomWalls';
import { rescueMouthHalfAngle } from './RescueTraffic';

export type WallPoint = { x: number; z: number };
export interface RescueWallPath { points: WallPoint[]; closed: boolean }
const distance = (a: WallPoint, b: WallPoint) => Math.hypot(b.x - a.x, b.z - a.z);

/** Stitch the room outline and circular surrounds before rounding, so no internal end caps remain. */
export function rescueWallPaths(layout: RescueLayout, settings: SceneSettings): RescueWallPath[] {
  const nodes: { point: WallPoint; edges: number[] }[] = [], edges: { a: number; b: number; used: boolean }[] = [];
  const byPoint = new Map<string, number>();
  const node = (x: number, z: number) => {
    const key = `${Math.round(x * 1e5)},${Math.round(z * 1e5)}`;
    let id = byPoint.get(key);
    if (id === undefined) { id = nodes.length; byPoint.set(key, id); nodes.push({ point: { x, z }, edges: [] }); }
    return id;
  };
  const edge = (a: number, b: number) => {
    if (a === b) return;
    const id = edges.length;
    edges.push({ a, b, used: false }); nodes[a].edges.push(id); nodes[b].edges.push(id);
  };
  for (const run of rescueRoomWalls(layout, settings)) edge(node(run.x, run.z),
    node(run.x + Math.cos(run.angle) * run.length, run.z + Math.sin(run.angle) * run.length));
  for (const wheel of layout.wheels) for (let i = 0; i < wheel.ports.length; i++) {
    const start = wheel.ports[i] * Math.PI / 2 - Math.PI / 2 + rescueMouthHalfAngle;
    const end = wheel.ports[(i + 1) % wheel.ports.length] * Math.PI / 2 - Math.PI / 2 - rescueMouthHalfAngle
      + (i === wheel.ports.length - 1 ? Math.PI * 2 : 0);
    const steps = Math.ceil((end - start) / .06);
    let previous = -1;
    for (let j = 0; j <= steps; j++) {
      const angle = start + (end - start) * j / steps;
      const next = node(wheel.center[0] + Math.cos(angle) * wheel.radius, wheel.center[1] + Math.sin(angle) * wheel.radius);
      if (previous !== -1) edge(previous, next);
      previous = next;
    }
  }
  if (nodes.some(n => n.edges.length > 2)) throw Error('Branched rescue wall outline');
  const paths: RescueWallPath[] = [];
  const trace = (start: number) => {
    const points: WallPoint[] = [];
    let current = start;
    do {
      points.push(nodes[current].point);
      const nextEdge = nodes[current].edges.find(id => !edges[id].used);
      if (nextEdge === undefined) break;
      const next = edges[nextEdge]; next.used = true;
      current = next.a === current ? next.b : next.a;
    } while (current !== start);
    if (points.length > 1) paths.push({ points: roundCorners(points, current === start), closed: current === start });
  };
  for (let i = 0; i < nodes.length; i++) if (nodes[i].edges.length === 1 && !edges[nodes[i].edges[0]].used) trace(i);
  for (const item of edges) if (!item.used) trace(item.a);
  return paths;
}

function roundCorners(points: WallPoint[], closed: boolean) {
  if (!closed) return blendCorners(points);
  const rounded: WallPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const b = points[i];
    if (!closed && (i === 0 || i === points.length - 1)) { rounded.push(b); continue; }
    const a = points[(i + points.length - 1) % points.length], c = points[(i + 1) % points.length];
    const before = distance(a, b), after = distance(b, c);
    const dx = (b.x - a.x) / before, dz = (b.z - a.z) / before;
    const ex = (c.x - b.x) / after, ez = (c.z - b.z) / after;
    // Keep already smooth circle samples; fillet room corners and circle/room transitions.
    if (dx * ex + dz * ez > .985) { rounded.push(b); continue; }
    const trim = Math.min(.42, before * .45, after * .45);
    const start = { x: b.x - dx * trim, z: b.z - dz * trim };
    const end = { x: b.x + ex * trim, z: b.z + ez * trim };
    for (let step = 0; step <= 8; step++) {
      const t = step / 8, s = 1 - t;
      rounded.push({ x: s * s * start.x + 2 * s * t * b.x + t * t * end.x,
        z: s * s * start.z + 2 * s * t * b.z + t * t * end.z });
    }
  }
  return rounded;
}

/** Blend a whole mouth shoulder in one curve, including adjacent circle samples.
 * Rounding each tiny segment separately would leave a visible knuckle at the ring. */
function blendCorners(points: WallPoint[]) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  const total = lengths.at(-1)!, intervals: { start: number; end: number }[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const before = distance(a, b), after = distance(b, c);
    const cosine = ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (before * after);
    if (cosine > .985) continue;
    const start = Math.max(0, lengths[i] - .55), end = Math.min(total, lengths[i] + .55);
    const previous = intervals.at(-1);
    if (previous && start <= previous.end) previous.end = end;
    else intervals.push({ start, end });
  }
  const sample = (at: number) => {
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < at) i++;
    const a = points[i - 1], b = points[i], length = lengths[i] - lengths[i - 1], t = (at - lengths[i - 1]) / length;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
  };
  const rounded: WallPoint[] = [];
  let cursor = 0;
  for (const interval of intervals) {
    while (cursor < points.length && lengths[cursor] < interval.start - 1e-6) rounded.push(points[cursor++]);
    const a = sample(interval.start), b = sample(interval.end);
    const handle = Math.min((interval.end - interval.start) * .32, distance(a, b) * .6);
    const c = { x: a.x + a.dx * handle, z: a.z + a.dz * handle };
    const d = { x: b.x - b.dx * handle, z: b.z - b.dz * handle };
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, s = 1 - t;
      rounded.push({ x: s ** 3 * a.x + 3 * s * s * t * c.x + 3 * s * t * t * d.x + t ** 3 * b.x,
        z: s ** 3 * a.z + 3 * s * s * t * c.z + 3 * s * t * t * d.z + t ** 3 * b.z });
    }
    while (cursor < points.length && lengths[cursor] <= interval.end + 1e-6) cursor++;
  }
  while (cursor < points.length) rounded.push(points[cursor++]);
  return rounded;
}
