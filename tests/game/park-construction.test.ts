import assert from 'node:assert/strict';
import test from 'node:test';
import { TSL } from 'three/webgpu';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';
import { ParkAttractions } from '../../src/ui/home/park/ParkAttractions';
import { ParkCamera } from '../../src/ui/home/park/ParkCamera';
import { ParkMaterials } from '../../src/ui/home/park/ParkGeometry';

test('every configured stage has actual geometry, restores partially, and reveals only the next plot', () => {
  const materials = new ParkMaterials(TSL.output), scene = new ParkAttractions(materials);
  const simulation = new ParkSimulation(), camera = new ParkCamera(), counts = parkAttractions.map(() => 0);
  camera.resize(390, 844, 56, 740);
  try {
    for (let i = 0; i < parkAttractions.length; i++) {
      const ride = parkAttractions[i];
      for (let part = 0; part < ride.parts.length; part++) {
        counts[i] = part;
        scene.setProgress(counts);
        scene.update(0, simulation.rides, camera);
        const state = scene.inspect();
        assert.deepEqual(state.filter(a => a.available).map(a => a.id), parkAttractions.slice(0, i + 1).map(a => a.id));
        assert.equal(state[i].completed, part);
        let landings = 0, finished = 0;
        scene.onLand = () => { landings++; };
        scene.onFinish = id => { assert.equal(id, ride.id); finished++; };
        const duration = scene.animatePart(ride.id, part + 1);
        assert.ok(duration > 1 && duration < 5, ride.key + ' reveal takes ' + duration + 's');
        for (let time = 0; time < duration - .1; time += 1 / 30) scene.update(1 / 30, simulation.rides, camera);
        assert.equal(scene.busy, true, 'the reported duration covers the whole reveal');
        for (let i = 0; i < 6; i++) scene.update(1 / 30, simulation.rides, camera);
        assert.equal(scene.busy, false);
        assert.ok(landings > 0, 'every paid part visibly lands');
        assert.equal(finished, part === ride.parts.length - 1 ? 1 : 0);
      }
      counts[i] = ride.parts.length;
      scene.setProgress(counts, true);
      assert.equal(scene.inspect().filter(a => a.available).length, Math.min(i + 2, 7));
    }
    // An original trampoline-only save keeps that paid attraction and offers Slide first.
    scene.setProgress([0, 3, 0, 0, 0, 0, 0]);
    assert.deepEqual(scene.inspect().filter(a => a.available).map(a => a.id), [1, 2]);
  } finally { scene.destroy(); materials.dispose(); simulation.destroy(); }
});
