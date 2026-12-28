import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, TSL, Vector3 } from 'three/webgpu';
import { ParkMaterials } from '../../src/ui/home/park/ParkGeometry';
import { ferrisModel } from '../../src/ui/home/park/ParkTallRides';
import { bumper, bumperCar, bumperHits, chairs, chairSeat, slideChute, slideHillHeight, slideStairs, plotTop } from '../../src/game/park/ParkRideShapes';
import { parkAttractions } from '../../src/game/park/ParkCatalog';

const spot = () => ({ x: 0, y: 0, z: 0, yaw: 0 });

test('bumper cars never overlap or leave the arena, and loop back to their parking spots', () => {
  const cars = Array.from({ length: bumper.cars }, spot);
  for (let i = 0; i <= 600; i++) {
    cars.forEach((car, c) => bumperCar(c, i / 600, car));
    for (let a = 0; a < cars.length; a++) {
      assert.ok(Math.abs(cars[a].x) <= bumper.halfX && Math.abs(cars[a].z) <= bumper.halfZ, 'car inside the arena at ' + i / 600);
      for (let b = a + 1; b < cars.length; b++)
        assert.ok(Math.hypot(cars[a].x - cars[b].x, cars[a].z - cars[b].z) > bumper.car * 1.6, 'cars stay apart at ' + i / 600);
    }
  }
  assert.ok(bumperHits.some(hit => hit.power > .35), 'cars actually bump');
  for (let c = 0; c < bumper.cars; c++) {
    const from = bumperCar(c, 0, spot()), to = bumperCar(c, 1, spot());
    assert.ok(Math.hypot(from.x - to.x, from.z - to.z) < .02, 'no jump when the next batch boards');
  }
});

test('slide hill stays under the steps and the chute', () => {
  for (const track of [slideStairs, slideChute]) for (let i = 1; i < 20; i++) {
    const at = track.at(i / 20, spot());
    assert.ok(plotTop + slideHillHeight(at.x, at.z) <= at.y + .02, 'hill does not poke through at ' + i / 20);
  }
});

test('flying chairs start and finish on their boarding mats', () => {
  const capacity = parkAttractions.find(a => a.key === 'swings')!.capacity;
  for (let i = 0; i < capacity; i++) {
    const from = chairSeat(i, capacity, 0, spot()), to = chairSeat(i, capacity, 1, spot());
    assert.ok(Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) < .01);
    assert.ok(Math.abs(Math.hypot(from.x, from.z) - chairs.ring) < .01);
  }
});

test('Ferris baskets hang clear of the rim and spokes', () => {
  const materials = new ParkMaterials(TSL.output), model = ferrisModel(materials, 8), at = new Vector3();
  model.root.updateMatrixWorld(true);
  const rotor = model.parts.wheel[0].parent!;
  let closest = Infinity;
  for (const cabin of model.parts.cabins) cabin.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    // In wheel space the rim and spokes lie around z = 0, with the rim's .17 radius the thickest part.
    for (let i = 0; i < positions.count; i++)
      closest = Math.min(closest, rotor.worldToLocal(at.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld)).z);
  });
  assert.ok(closest > .19, 'nearest basket point is ' + closest.toFixed(3) + ' in front of the wheel');
  materials.dispose();
});
