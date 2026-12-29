import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { validateRescueLayout, type RescueLayout } from '../../../src/game/minigame/RescueLayout';
import { rescueFlowPaths } from '../../../src/game/minigame/RescueFlowPaths';
import { rescueRoomMouths } from '../../../src/game/minigame/RescueRoutes';
import { Model, solve, type Move } from './model';
import { replay } from './replay';

const layout: RescueLayout = JSON.parse(readFileSync(new URL('../level16/candidate.json', import.meta.url), 'utf8'));
const proof = JSON.parse(readFileSync(new URL('../level16/proof.json', import.meta.url), 'utf8'));
validateRescueLayout(layout);
const full = solve(layout, 400000, 40);
assert.ok(full && 'solution' in full);
assert.equal(full.solution.length, proof.proof.solution.length);
const production = replay(layout, full.solution, 1 / 60, 6, 1.2, 120);
assert.ok(production.passed);
function restricted(blocked: number | undefined, signs?: [number, number], first = false) {
  const m = new Model(layout), initial = m.initial()!, states = [initial], depths = [0], seen = new Set([m.key(initial)]);
  for (let at = 0; at < states.length && states.length < 400000; at++) {
    const state = states[at];
    if (first ? state[m.exit] > 0 : m.won(state)) return { won: m.won(state), depth: depths[at], states: states.length, capped: false };
    for (const w of [0, 1, 4]) if (w !== blocked) for (const d of [-1, 1]) {
      if (signs && w < 2 && signs[w] !== d) continue;
      const n = m.move(state, [w,d] as Move); if (!n) continue;
      const key = m.key(n); if (seen.has(key)) continue;
      seen.add(key); states.push(n); depths.push(depths[at] + 1);
    }
  }
  return { won: false, states: states.length, capped: states.length >= 400000 };
}
const without = [0,1,4].map(control => ({ control, ...restricted(control) }));
assert.ok(without.every(r => !r.won && !r.capped));
const first = restricted(undefined, undefined, true);
const fixedPairs = [];
for (const a of [-1,1]) for (const b of [-1,1]) fixedPairs.push({ signs: [a,b], ...restricted(undefined, [a,b]) });
const paths = rescueFlowPaths(layout);
const orthogonal = paths.every(path => path.points.slice(1).every((b,i) => {
  const a = path.points[i]; return Math.abs(a[0]-b[0]) < 1e-6 || Math.abs(a[1]-b[1]) < 1e-6;
}));
assert.ok(orthogonal);
const geometricIssues: string[] = [];
for (let i = 0; i < layout.rooms.length; i++) {
  const incident = rescueRoomMouths(layout, i).map(m => m.wheel);
  for (const r of layout.rooms[i].floor) {
    for (let j = i + 1; j < layout.rooms.length; j++) for (const s of layout.rooms[j].floor)
      if (Math.min(r[2],s[2])-Math.max(r[0],s[0])>1e-6 && Math.min(r[3],s[3])-Math.max(r[1],s[1])>1e-6)
        geometricIssues.push(`Rooms ${i}/${j} overlap`);
    for (let j = 0; j < layout.wheels.length; j++) if (!incident.includes(j)) {
      const w = layout.wheels[j], dx = Math.max(r[0]-w.center[0],0,w.center[0]-r[2]);
      const dz = Math.max(r[1]-w.center[1],0,w.center[1]-r[3]);
      if (Math.hypot(dx,dz)<w.radius+.1) geometricIssues.push(`Room ${i} intersects wheel ${j}`);
    }
  }
}
assert.deepEqual(geometricIssues, []);
const report = { id: 16, independentShortestTurns: full.solution.length, explored: full.explored,
  production: { rescued: production.rescued, lost: production.lost, passed: production.passed },
  firstRescue: first, omittedControls: without, fixedPairDirectionSearches: fixedPairs,
  geometry: { centers: layout.wheels.map(w => w.center), columns: new Set(layout.wheels.map(w => w.center[0])).size,
    width: layout.bounds[2]-layout.bounds[0], orthogonalPaths: orthogonal, geometricIssues,
    graph: layout.wheels.flatMap((w,i) => w.outlets!.filter(o=>o.room>=0).map(o => [i,layout.rooms[o.room].wheel])) } };
writeFileSync(new URL('./level16-independent-review.json', import.meta.url), JSON.stringify(report,null,2)+'\n');
console.log(report);
