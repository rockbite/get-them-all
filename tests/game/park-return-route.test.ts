import assert from 'node:assert/strict';
import test from 'node:test';
import { parkAttractions, parkLayout } from '../../src/game/park/ParkCatalog';
import { parkFlowPaths } from '../../src/game/park/ParkFlowPaths';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';

test('return routes and signs use the clear aisle between rides and the divider', () => {
  for (let count = 1; count <= parkAttractions.length; count++) {
    const sim = new ParkSimulation(), ids = parkAttractions.slice(0, count).map(a => a.id);
    sim.setOperational(ids);
    const ride = parkAttractions[count - 1], navigation = sim.navigation;
    let x = ride.position.x + ride.exit.x, z = ride.position.z + ride.exit.z;
    const path = new Float64Array(128), length = navigation.planReturn(x, z, path);
    const signs = parkFlowPaths(ids, navigation).find(points => points[0][0] === x && points[0][1] === z)!;
    assert.ok(signs, 'the last attraction has exit signs');
    assert.deepEqual(Array.from(path.slice(0, length * 2)), signs.slice(1).flat());
    for (let i = 0; i < length; i++) {
      const tx = path[i * 2], tz = path[i * 2 + 1];
      assert.ok(navigation.canConnect(x, z, tx, tz), `ride ${ride.id} route clears plots and walls`);
      assert.ok(x === tx || z === tz, 'return lanes are orthogonal');
      if (x < sim.gate.divider.x && tx >= sim.gate.divider.x) {
        assert.ok(z <= navigation.returnZ && tz <= navigation.returnZ, 'cross only at the far end');
      }
      x = tx; z = tz;
    }
    assert.equal(x, parkLayout.returnX);
    assert.equal(z, navigation.returnZ);
    sim.destroy();
  }
});

test('navigation never treats the divider facade junction as an attraction exit', () => {
  const sim = new ParkSimulation(); sim.setOperational([1]);
  const ride = parkAttractions[0], path = new Float64Array(128);
  let x = ride.position.x + ride.exit.x, z = ride.position.z + ride.exit.z;
  const length = sim.navigation.plan(x, z, parkLayout.returnX, sim.navigation.returnZ, path);
  for (let i = 0; i < length; i++) {
    const tx = path[i * 2], tz = path[i * 2 + 1];
    assert.ok(sim.navigation.canConnect(x, z, tx, tz), 'every planned segment clears the facade');
    x = tx; z = tz;
  }
  sim.destroy();
});

test('Slide visitors walk up beside the divider before crossing and reaching the gate', () => {
  const sim = new ParkSimulation(); sim.setOperational([1]); sim.setPopulation(12);
  const crossed = new Set<number>();
  for (let tick = 0; tick < 3600; tick++) {
    sim.update(1 / 30);
    for (const v of sim.visitors) {
      if (v.phase !== 'returning' || crossed.has(v.id)) continue;
      if (v.x >= sim.gate.divider.x) {
        assert.ok(v.z < sim.navigation.returnZ + .7 - parkLayout.visitorRadius, 'walk around the far end of the wall');
        crossed.add(v.id);
      }
    }
  }
  assert.equal(crossed.size, sim.visitors.length, 'every rescued visitor takes the return route');
  assert.ok(sim.visitors.every(v => v.phase === 'gate' || v.phase === 'gateQueue'));
  assert.ok(sim.visitors.every(v => v.interactions === 1 && v.loopCount === 0));
  sim.destroy();
});
