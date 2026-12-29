import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, TSL, Vector3 } from 'three/webgpu';
import { disposeParkGeometry, ParkMaterials } from '../../src/ui/home/park/ParkGeometry';
import { ferrisModel, swingsModel } from '../../src/ui/home/park/ParkTallRides';
import { bumper, bumperCar, bumperHits, chairAnchor, chairPositions, chairs, chairSeat, slideChute, slideHillHeight, slideStairs, plotTop } from '../../src/game/park/ParkRideShapes';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';
import { ParkRideMotion } from '../../src/ui/home/park/ParkRideMotion';
import type { ParkPuffs } from '../../src/ui/home/park/ParkPuffs';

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

test('paired flying chairs start and finish below their hangers', () => {
  const capacity = parkAttractions.find(a => a.key === 'swings')!.capacity;
  for (let i = 0; i < capacity; i++) {
    const from = chairSeat(i, capacity, 0, spot()), to = chairSeat(i, capacity, 1, spot()), anchor = chairAnchor(i, capacity, 0, spot());
    assert.ok(Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) < .01);
    assert.ok(Math.hypot(from.x - anchor.x, from.z - anchor.z) < 1e-8);
    assert.ok(Math.abs(anchor.y - from.y - chairs.chain) < 1e-8);
  }
});

test('paired chairs, chains and rider sockets stay aligned throughout the swing cycle', () => {
  const a = parkAttractions.find(a => a.key === 'swings')!, materials = new ParkMaterials(TSL.output);
  const model = swingsModel(materials, a.capacity), sim = new ParkSimulation();
  const motion = new ParkRideMotion(a, model, {} as ParkPuffs), end = new Vector3(), seat = new Vector3();
  const ride = sim.rides[a.id - 1], pairs = chairPositions(a.capacity);
  try {
    for (let tick = 0; tick <= 120; tick++) {
      ride.progress = tick / 120;
      motion.update(ride, [], .01); model.root.updateMatrixWorld(true);
      for (let i = 0; i < a.capacity; i++) {
        const socket = chairSeat(i, a.capacity, ride.progress, spot());
        model.parts.seats[i].getWorldPosition(seat);
        end.set(0, -chairs.chain, 0).applyMatrix4(model.parts.chains[i].matrixWorld);
        assert.ok(end.distanceTo(seat) < 1e-8, 'chain reaches chair ' + i);
        assert.ok(seat.distanceTo(end.set(socket.x, socket.y, socket.z)) < 1e-8, 'rider socket follows chair ' + i);
        if (i < pairs) {
          const partner = chairSeat(i + pairs, a.capacity, ride.progress, spot());
          assert.equal(socket.yaw, partner.yaw, 'two chairs share a station and facing');
          assert.ok(Math.abs(Math.hypot(socket.x - partner.x, socket.z - partner.z) - chairs.pairSpacing) < 1e-8);
        }
      }
    }
  } finally { disposeParkGeometry(model.root); materials.dispose(); sim.destroy(); }
});

test('Ferris baskets hang clear of the rim and spokes', () => {
  const materials = new ParkMaterials(TSL.output), model = ferrisModel(materials, parkAttractions.find(a => a.key === 'ferris')!.capacity), at = new Vector3();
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
