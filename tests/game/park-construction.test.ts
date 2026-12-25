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
        scene.animatePart(ride.id, part + 1);
        assert.equal(scene.busy, true);
        scene.update(2, simulation.rides, camera);
        assert.equal(scene.busy, false);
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
