import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { validateRescueLayout, rescueSurvivorCount, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import { rescueFlowPaths } from '../../src/game/minigame/RescueFlowPaths';
import { rescueRoomMouths } from '../../src/game/minigame/RescueRoutes';

function graphKey(layout: RescueLayout) {
  let best = '';
  function visit(order: number[]) {
    if (order.length < layout.wheels.length) {
      for (let i = 0; i < layout.wheels.length; i++) if (!order.includes(i)) visit([...order, i]);
      return;
    }
    const rows = order.map(i => layout.wheels[i].outlets!.map(o => o.room === -1 ? order.length :
      order.indexOf(layout.rooms[o.room].wheel)).sort((a, b) => a - b).join(','));
    const key = `${order.length}|${rows.join(';')}`;
    if (!best || key < best) best = key;
  }
  visit([]);
  return best;
}

function audit(layout: RescueLayout) {
  validateRescueLayout(layout);
  const issues: string[] = [], paths = rescueFlowPaths(layout);
  const related = layout.rooms.map((_, i) => rescueRoomMouths(layout, i).map(m => m.wheel));
  for (const path of paths) for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1], b = path.points[i];
    if (Math.abs(a[0] - b[0]) > 1e-6 && Math.abs(a[1] - b[1]) > 1e-6)
      issues.push(`Diagonal segment in room ${path.room}`);
    if (path.room < 0) continue;
    for (let step = 0; step <= 40; step++) {
      const x = a[0] + (b[0] - a[0]) * step / 40, z = a[1] + (b[1] - a[1]) * step / 40;
      if (!layout.rooms[path.room].floor.some(r => x >= r[0] - 1e-6 && x <= r[2] + 1e-6 && z >= r[1] - 1e-6 && z <= r[3] + 1e-6))
        issues.push(`Arrow route leaves floor in room ${path.room}`);
    }
  }
  for (let a = 0; a < layout.rooms.length; a++) {
    for (const r of layout.rooms[a].floor) for (let w = 0; w < layout.wheels.length; w++) {
      if (related[a].includes(w)) continue;
      const wheel = layout.wheels[w], [x, z] = wheel.center;
      const dx = x - Math.max(r[0], Math.min(r[2], x)), dz = z - Math.max(r[1], Math.min(r[3], z));
      if (Math.hypot(dx, dz) < wheel.radius + .1) issues.push(`Room ${a} intersects unrelated wheel ${w}`);
    }
    for (let b = a + 1; b < layout.rooms.length; b++) for (const r of layout.rooms[a].floor) for (const s of layout.rooms[b].floor) {
      const x0 = Math.max(r[0], s[0]), x1 = Math.min(r[2], s[2]), z0 = Math.max(r[1], s[1]), z1 = Math.min(r[3], s[3]);
      if (x1 - x0 <= 1e-6 || z1 - z0 <= 1e-6) continue;
      const withinSharedWheel = related[a].filter(w => related[b].includes(w)).some(w => {
        const wheel = layout.wheels[w];
        return [[x0,z0],[x0,z1],[x1,z0],[x1,z1]].every(([x,z]) => Math.hypot(x-wheel.center[0],z-wheel.center[1]) <= wheel.radius);
      });
      if (!withinSharedWheel) issues.push(`Rooms ${a}/${b} form an unintended floor intersection`);
    }
  }
  const columns = new Set(layout.wheels.map(w => w.center[0])).size;
  assert.ok(columns <= 3, `Puzzle ${layout.id} has more than three wheel columns`);
  assert.equal(issues.length, 0, `Puzzle ${layout.id}: ${[...new Set(issues)].join('; ')}`);
  return { id: layout.id, graph: graphKey(layout), wheels: layout.wheels.length, columns,
    width: layout.bounds[2] - layout.bounds[0], height: layout.bounds[3] - layout.bounds[1],
    survivors: rescueSurvivorCount(layout), pairs: layout.counterRotationPairs, paths: paths.length, issues };
}

const before = JSON.parse(readFileSync(new URL('./catalog-before.json', import.meta.url), 'utf8')).rescue as RescueLayout[];
const layouts = [14, 15, 16].map(id => JSON.parse(readFileSync(new URL(`./level${id}/candidate.json`, import.meta.url), 'utf8')) as RescueLayout);
const results = layouts.map(audit), keys = [graphKey(before[12]), ...results.map(r => r.graph)];
assert.equal(new Set(keys).size, 4, 'New route graphs must differ from each other and Puzzle 13 under relabeling');
for (const layout of layouts) assert.equal(rescueSurvivorCount(layout), rescueSurvivorCount(before[layout.id - 1]));
writeFileSync(new URL('./layout-audit.json', import.meta.url), JSON.stringify({ original13: keys[0], distinctRouteGraphs: true, results }, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
