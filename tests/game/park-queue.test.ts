import assert from 'node:assert/strict';
import test from 'node:test';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
import { parkQueueApproach, parkQueuePoint } from '../../src/game/park/ParkQueueLayout';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';

test('the first queue grows downward in rows of five without horizontal overflow', () => {
  const first = parkAttractions[0], point = { x: 0, z: 0 };
  assert.equal(first.queue.columns, 5);
  const rows = new Map<number, Set<number>>();
  const columns = new Set<number>();
  for (let index = 0; index < 503; index++) {
    parkQueuePoint(first, index, point);
    const row = Math.round((point.z - first.position.z - first.queue.origin.z) / first.queue.spacing);
    const column = Math.round((first.position.x + first.queue.origin.x - point.x) / first.queue.spacing);
    const occupants = rows.get(row) ?? new Set<number>();
    assert.ok(!occupants.has(column), 'every waiting position is unique');
    occupants.add(column); rows.set(row, occupants); columns.add(column);
  }
  assert.equal(columns.size, 5);
  assert.equal(rows.size, 101);
  for (let row = 0; row < 100; row++) assert.equal(rows.get(row)?.size, 5);
  assert.equal(rows.get(100)?.size, 3);
});

test('people exiting the physical wheel reach the moving queue rear and join behind existing visitors', () => {
  const sim = new ParkSimulation(), first = parkAttractions[0], point = { x: 0, z: 0 };
  try {
    sim.setOperational([1]); sim.setPopulation(12);
    for (let i = 0; i < 1200; i++) sim.update(.25);
    assert.ok(sim.gate.inFlight > 0);
    sim.setPopulation(84);
    let rejoined = 0;
    for (let tick = 0; tick < 6000 && rejoined < 6; tick++) {
      const loops = sim.visitors.map(v => v.loopCount);
      const ride = sim.rides[0], waiting = Array.from(ride.queue.subarray(0, ride.queueCount));
      sim.rotateGate(.07, 1 / 30); sim.update(1 / 30);
      for (const v of sim.visitors) if (v.loopCount > loops[v.id]) {
        assert.equal(v.phase, 'queue');
        const index = ride.queue.subarray(0, ride.queueCount).indexOf(v.id);
        assert.ok(index >= 0);
        parkQueueApproach(first, index, point);
        assert.ok(v.x >= point.x - .15, 'returning visitor reaches the side aisle');
        assert.ok(v.z >= point.z - .15, 'returning visitor walks behind the current last row');
        for (const id of waiting) {
          const earlier = ride.queue.subarray(0, ride.queueCount).indexOf(id);
          assert.ok(earlier < 0 || earlier < index, 'nobody already waiting is skipped');
        }
        rejoined++;
      }
    }
    assert.ok(rejoined >= 6, 'the longer return route remains walkable');
  } finally { sim.destroy(); }
});
