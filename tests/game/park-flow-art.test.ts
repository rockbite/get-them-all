import assert from 'node:assert/strict';
import test from 'node:test';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
import { parkFlowPaths } from '../../src/game/park/ParkFlowPaths';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';
import { parkQueuePoint } from '../../src/game/park/ParkQueueLayout';
import { parkFlowArrows } from '../../src/ui/home/park/ParkFlowArt';

test('park signs cannot overlap at route joins, crossings or partially unlocked layouts', () => {
  const layouts = [[], [1, 3], ...parkAttractions.map((_, i) => parkAttractions.slice(0, i + 1).map(a => a.id))];
  for (const ids of layouts) {
    const sim = new ParkSimulation(); sim.setOperational(ids);
    const geometry = parkFlowArrows(parkFlowPaths(ids, sim.navigation));
    const vertices = geometry.getAttribute('position'), boxes = [];
    for (let i = 0; i < (vertices?.count ?? 0); i += 7) {
      const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      for (let j = i; j < i + 7; j++) {
        box.x0 = Math.min(box.x0, vertices.getX(j)); box.x1 = Math.max(box.x1, vertices.getX(j));
        box.z0 = Math.min(box.z0, vertices.getZ(j)); box.z1 = Math.max(box.z1, vertices.getZ(j));
      }
      for (const other of boxes) assert.ok(box.x1 < other.x0 || other.x1 < box.x0
        || box.z1 < other.z0 || other.z1 < box.z0, 'overlapping signs with operational rides ' + ids);
      boxes.push(box);
    }
    assert.equal(boxes.length > 0, ids.length > 0);
    geometry.dispose(); sim.destroy();
  }
});

test('coincident park routes share their signs', () => {
  const path = [[0, 0], [0, -12]] as const;
  const single = parkFlowArrows([path]), repeated = parkFlowArrows([path, path]);
  assert.deepEqual(repeated.getAttribute('position').array, single.getAttribute('position').array);
  single.dispose(); repeated.dispose();
});

test('ride-to-ride signs follow the visitor path to the next queue without a park-wide detour', () => {
  const layouts = [[1, 3], ...parkAttractions.slice(1).map((_, i) => parkAttractions.slice(0, i + 2).map(a => a.id))];
  for (const ids of layouts) {
    const sim = new ParkSimulation(), path = new Float64Array(128), head = { x: 0, z: 0 };
    try {
      sim.setOperational(ids);
      const signs = parkFlowPaths(ids, sim.navigation);
      for (let i = 1; i < ids.length; i++) {
        const previous = parkAttractions[ids[i - 1] - 1], next = parkAttractions[ids[i] - 1];
        const x = previous.position.x + previous.exit.x, z = previous.position.z + previous.exit.z;
        parkQueuePoint(next, 0, head);
        const count = sim.navigation.plan(x, z, head.x, head.z, path);
        const connector = signs.find(points => points[0][0] === x && points[0][1] === z)!;
        assert.ok(connector, previous.key + ' has signs towards ' + next.key);
        assert.deepEqual(connector.slice(1).flat(), Array.from(path.subarray(0, count * 2)), 'signs use the real queue-bound waypoints');
        for (let j = 1; j < connector.length; j++)
          assert.ok(sim.navigation.canConnect(...connector[j - 1], ...connector[j]), 'arrows clear attraction plots and walls');
      }
    } finally { sim.destroy(); }
  }
});

test('the first Slide visitor follows the signs around the right side to Teacups', () => {
  const sim = new ParkSimulation();
  try {
    sim.setOperational([1, 2]); sim.setPopulation(1);
    const slide = parkAttractions[0], x = slide.position.x + slide.exit.x, z = slide.position.z + slide.exit.z;
    const signs = parkFlowPaths([1, 2], sim.navigation).find(points => points[0][0] === x && points[0][1] === z)!;
    const right = slide.position.x + slide.footprint.width / 2, back = slide.position.z - slide.footprint.depth / 2;
    assert.ok(x > right, 'Slide unloads on the right side of its platform');
    for (const [px, pz] of signs) if (pz >= back)
      assert.ok(px > right, 'signs stay on the right until they clear the back of Slide');
    let checked = false;
    for (let tick = 0; tick < 1800 && !checked; tick++) {
      sim.update(1 / 30);
      const visitor = sim.visitors[0];
      if (visitor.rideId !== 2 || visitor.phase !== 'queue' || visitor.queueIndex !== 0) continue;
      assert.deepEqual(Array.from(visitor.path.subarray(0, visitor.pathCount * 2)), signs.slice(1).flat());
      checked = true;
    }
    assert.ok(checked, 'a real visitor leaves Slide and joins the Teacups queue');
  } finally { sim.destroy(); }
});

test('departing Slide visitors walk past its right edge before joining the next queue', () => {
  const sim = new ParkSimulation(), slide = parkAttractions[0], passed = new Set<number>();
  const right = slide.position.x + slide.footprint.width / 2, back = slide.position.z - slide.footprint.depth / 2;
  try {
    sim.setOperational([1, 2]); sim.setPopulation(12);
    for (let tick = 0; tick < 3600 && passed.size < sim.visitors.length; tick++) {
      sim.update(1 / 30);
      for (const v of sim.visitors) {
        if (v.rideId !== 2 || v.phase !== 'queue' || passed.has(v.id)) continue;
        if (v.z < back) passed.add(v.id);
        else assert.ok(v.x > right, 'visitor ' + v.id + ' walks on the right side of Slide');
      }
    }
    assert.equal(passed.size, sim.visitors.length, 'all visitors clear the right-hand route');
  } finally { sim.destroy(); }
});
