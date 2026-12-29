import { readFileSync, writeFileSync } from 'node:fs';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';
import { rescueFlowPaths } from '../../../src/game/minigame/RescueFlowPaths';

const layout: RescueLayout = JSON.parse(readFileSync(new URL('./candidate.json', import.meta.url), 'utf8'));
const previous = JSON.parse(readFileSync(new URL('../../counter-rotation-level/design-a/candidate.json', import.meta.url), 'utf8'));
const graph = (l: typeof layout) => l.wheels.flatMap((w, from) => w.outlets!.filter(o => o.room >= 0).map(o => [from, l.rooms[o.room].wheel]));
const permutations = (a: number[]): number[][] => a.length ? a.flatMap((v, i) => permutations(a.filter((_, j) => i !== j)).map(t => [v, ...t])) : [[]];
const oldEdges = graph(previous), newEdges = graph(layout);
const canonical = (edges: number[][]) => permutations([0, 1, 2, 3, 4]).map(p => edges.map(([a, b]) => `${p[a]}>${p[b]}`).sort().join(',')).sort()[0];
const oldKey = canonical(oldEdges), newKey = canonical(newEdges);
if (oldKey === newKey) throw Error('Topology duplicates Puzzle 13');
const overlap = (a: readonly number[], b: readonly number[]) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1e-6 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1e-6;
const overlaps: unknown[] = [];
for (let i = 0; i < layout.rooms.length; i++) for (let j = i + 1; j < layout.rooms.length; j++)
  for (const a of layout.rooms[i].floor) for (const b of layout.rooms[j].floor) if (overlap(a, b)) overlaps.push([i, j, a, b]);
if (overlaps.length) throw Error('Unmarked corridor crossings: ' + JSON.stringify(overlaps));
const collisions: unknown[] = [];
for (let room = 0; room < layout.rooms.length; room++) for (let wheel = 0; wheel < layout.wheels.length; wheel++) {
  const w = layout.wheels[wheel], incident = layout.rooms[room].wheel === wheel || w.outlets!.some(o => o.room === room);
  if (incident) continue;
  for (const r of layout.rooms[room].floor) {
    const dx = Math.max(r[0] - w.center[0], 0, w.center[0] - r[2]);
    const dz = Math.max(r[1] - w.center[1], 0, w.center[1] - r[3]);
    if (Math.hypot(dx, dz) < w.radius + .15) collisions.push([room, wheel]);
  }
}
if (collisions.length) throw Error('Corridor touches unrelated wheel');
const paths = rescueFlowPaths(layout);
for (const path of paths) for (let i = 1; i < path.points.length; i++) {
  const a = path.points[i - 1], b = path.points[i];
  if (Math.abs(a[0] - b[0]) > 1e-6 && Math.abs(a[1] - b[1]) > 1e-6) throw Error('Nonorthogonal flow path');
}
const report = { centers: layout.wheels.map(w => w.center), width: layout.bounds[2] - layout.bounds[0],
  height: layout.bounds[3] - layout.bounds[1], columns: [...new Set(layout.wheels.map(w => w.center[0]))].length,
  edges: newEdges, previousEdges: oldEdges, canonicalTopology: newKey, previousCanonicalTopology: oldKey,
  nonIsomorphicTo13: oldKey !== newKey, corridorOverlaps: overlaps, unrelatedWheelCollisions: collisions, orthogonalPaths: true };
writeFileSync(new URL('./geometry-audit.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
const scale = 20, ox = 250, oy = 360;
const line = (p: readonly number[]) => `${ox + p[0] * scale},${oy + p[1] * scale}`;
const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="540" viewBox="0 0 500 540"><rect width="500" height="540" fill="#f6e9d8"/><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8" fill="#8d816e"/></marker></defs>`];
for (const room of layout.rooms) for (const r of room.floor) parts.push(`<rect x="${ox+r[0]*scale}" y="${oy+r[1]*scale}" width="${(r[2]-r[0])*scale}" height="${(r[3]-r[1])*scale}" fill="#e0cbb0"/>`);
for (const path of paths) parts.push(`<polyline points="${path.points.map(line).join(' ')}" fill="none" stroke="#8d816e" stroke-width="3" marker-end="url(#arrow)"/>`);
for (let i = 0; i < layout.wheels.length; i++) { const w = layout.wheels[i], [x,y]=line(w.center).split(','); parts.push(`<circle cx="${x}" cy="${y}" r="${w.radius*scale}" fill="#fff3df" stroke="#d8b995" stroke-width="3"/><text x="${x}" y="${+y+8}" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="bold">${String.fromCharCode(65+i)}</text>`); }
const pairLabel = layout.counterRotationPairs!.map(pair => pair.map(i => String.fromCharCode(65+i)).join('/')).join(' and ');
parts.push(`<text x="250" y="525" font-family="sans-serif" font-size="18" text-anchor="middle">Puzzle 15 · Cross Circuit · ${pairLabel}</text></svg>`);
writeFileSync(new URL('./schematic.svg', import.meta.url), parts.join('\n'));
console.log(report);
