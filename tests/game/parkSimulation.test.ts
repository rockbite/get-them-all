import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';

function advance(sim: ParkSimulation, seconds: number, rotate = false) {
  const dt = rotate ? 1 / 30 : .25;
  for (let i = 0; i < Math.ceil(seconds / dt); i++) {
    if (rotate) sim.rotateGate(.07, dt);
    sim.update(dt);
  }
}

function waitingAtGate(sim: ParkSimulation, index = 0) {
  return sim.visitors[index].phase === 'gate' || sim.visitors[index].phase === 'gateQueue';
}

test('population and unbuilt park do not invent rewards or visitors', () => {
  const sim = new ParkSimulation(); sim.setPopulation(12); advance(sim, 20);
  assert.equal(sim.visitors.length, 12);
  assert.ok(sim.visitors.every(v => v.phase === 'idle'));
  const reward = new BigNumber(); sim.consumeHappiness(reward);
  assert.equal(reward.toSaveString(), '0');
});

test('one attraction pays once per visit and the manual gate stops the next loop', () => {
  const sim = new ParkSimulation(); sim.setPopulation(1); sim.setOperational([1]);
  advance(sim, 80);
  assert.ok(waitingAtGate(sim));
  assert.equal(sim.visitors[0].interactions, 1);
  assert.equal(sim.visitors[0].loopCount, 0);
  const reward = new BigNumber(); sim.consumeHappiness(reward);
  assert.equal(reward.compareTo(parkAttractions[0].reward), 0);
  advance(sim, 40); sim.consumeHappiness(reward);
  assert.equal(reward.toNativeInt(), 0);
  for (let i = 0; i < 3000 && sim.visitors[0].loopCount === 0; i++) {
    sim.rotateGate(.07, 1 / 30); sim.update(1 / 30);
  }
  advance(sim, 80);
  assert.equal(sim.visitors[0].loopCount, 1);
  assert.equal(sim.visitors[0].interactions, 2);
});

test('turning an empty gate cannot prepay later passage', () => {
  const sim = new ParkSimulation();
  for (let i = 0; i < 20; i++) sim.rotateGate(Math.PI / 2);
  sim.setPopulation(1); sim.setOperational([1]); advance(sim, 100);
  assert.ok(waitingAtGate(sim));
  assert.equal(sim.visitors[0].loopCount, 0);
});

test('three attractions are visited in sequence and each rewards independently', () => {
  const order: number[] = [];
  const sim = new ParkSimulation({ onInteraction: id => order.push(id) });
  sim.setPopulation(1); sim.setOperational([1, 2, 3]); advance(sim, 200);
  assert.deepEqual(order, [1, 2, 3]);
  assert.ok(waitingAtGate(sim));
  const reward = new BigNumber(); sim.consumeHappiness(reward);
  assert.equal(reward.toNativeInt(), 6);
});

test('opening an attraction extends the active route without relocating visitors', () => {
  const sim = new ParkSimulation(); sim.setPopulation(1); sim.setOperational([1]); advance(sim, 4);
  const v = sim.visitors[0], before = [v.x, v.y, v.z];
  const oldReturn = sim.navigation.returnZ;
  sim.setOperational([1, 2, 3]);
  assert.deepEqual([v.x, v.y, v.z], before);
  assert.ok(sim.navigation.returnZ < oldReturn);
  advance(sim, 200);
  assert.equal(v.interactions, 3);
});

test('unavailable attractions are skipped in both route and rewards', () => {
  const order: number[] = [];
  const sim = new ParkSimulation({ onInteraction: id => order.push(id) });
  sim.setPopulation(1); sim.setOperational([1, 3]); advance(sim, 200);
  assert.deepEqual(order, [1, 3]);
});

test('all seven ride behaviors complete, including a full Ferris revolution', () => {
  const order: number[] = [];
  const sim = new ParkSimulation({ onInteraction: id => order.push(id) });
  sim.setPopulation(1); sim.setOperational(parkAttractions.map(a => a.id)); advance(sim, 500);
  assert.deepEqual(order, [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(waitingAtGate(sim));
  const reward = new BigNumber(); sim.consumeHappiness(reward);
  assert.equal(reward.toNativeInt(), 39);
});

for (const count of [12, 124, 500]) test(`queues preserve ${count} visitors and ride capacity`, () => {
  const sim = new ParkSimulation(); sim.setOperational([1, 2, 3]); sim.setPopulation(count);
  for (let tick = 0; tick < 480; tick++) {
    sim.update(.25);
    if (tick % 20 === 0) sim.rotateGate(Math.PI / 2);
    for (const ride of sim.rides) {
      assert.ok(ride.occupied <= ride.definition.capacity);
      assert.equal(ride.occupied, Array.from(ride.slots).filter(id => id >= 0).length);
    }
  }
  assert.equal(sim.visitors.length, count);
  assert.ok(sim.visitors.every(v => Number.isFinite(v.x) && Number.isFinite(v.z)));
  assert.ok(sim.inspect().interactions > 0);
});

test('shared exits continue flowing after repeated crowded ride batches', () => {
  const sim = new ParkSimulation(); sim.setOperational(parkAttractions.map(a => a.id)); sim.setPopulation(12);
  advance(sim, 300, true);
  const first = sim.inspect().interactions;
  advance(sim, 300, true);
  assert.ok(sim.inspect().interactions > first + 35, 'a crowd must not deadlock around a shared exit');
  assert.ok(sim.visitors.every(v => v.interactions >= 7), 'each of the original visitors completes every ride');
});

test('new attractions intercept a returning visitor before the gate without teleporting', () => {
  const visited: number[] = [];
  const sim = new ParkSimulation({ onInteraction: id => visited.push(id) });
  sim.setPopulation(1); sim.setOperational([1]);
  while (sim.visitors[0].phase !== 'returning') sim.update(.1);
  const before = [sim.visitors[0].x, sim.visitors[0].y, sim.visitors[0].z];
  sim.setOperational([1, 2, 3]);
  assert.deepEqual([sim.visitors[0].x, sim.visitors[0].y, sim.visitors[0].z], before);
  advance(sim, 200);
  assert.deepEqual(visited, [1, 2, 3]);
  assert.ok(waitingAtGate(sim));
});

test('a populated park grows from12 to124 and every visitor physically finishes all seven rides', () => {
  const sim = new ParkSimulation(); sim.setOperational(parkAttractions.map(a => a.id)); sim.setPopulation(12);
  advance(sim, 400);
  sim.setPopulation(124);
  let arrived = false;
  for (let tick = 0; tick < 9000; tick++) {
    sim.update(.25);
    arrived = sim.visitors.every(v => v.phase === 'gate' || v.phase === 'gateQueue' && v.pathIndex === v.pathCount
      && Math.hypot(v.x - v.targetX, v.z - v.targetZ) < .12);
    if (arrived) break;
  }
  assert.ok(arrived, 'all 124 visitors must reach the physical door or a real waiting position');
  assert.ok(sim.visitors.every(v => v.interactions === 7 && v.loopCount === 0));
  assert.equal(sim.inspect().interactions, 124 * 7);
  const reward = new BigNumber(); sim.consumeHappiness(reward);
  assert.equal(reward.toNativeInt(), 124 * 39);
  advance(sim, 30); sim.consumeHappiness(reward);
  assert.equal(reward.toNativeInt(), 0, 'waiting at the closed gate cannot produce more Happiness');
  advance(sim, 300, true);
  assert.ok(sim.inspect().loops > 20, 'the settled crowd must continue moving after manual gate rotations');
  assert.ok(sim.inspect().interactions > 124 * 7);
});

test('nobody walks on the spot forever behind a standing visitor in the gate queue', () => {
  // These crowds used to leave a straggler pressed against somebody already waiting in the row ahead.
  for (const [population, rides, lead] of [[60, 7, 170], [30, 7, 170], [60, 5, 0]]) {
    const sim = new ParkSimulation();
    sim.setOperational(parkAttractions.slice(0, rides).map(a => a.id)); sim.setPopulation(12);
    for (let time = 0; time < lead; time += .1) sim.update(.1);
    sim.setPopulation(population);
    const waiting = () => sim.visitors.every(v => v.phase === 'gate' || v.phase === 'gateQueue' && v.pathIndex === v.pathCount);
    let time = 0;
    for (; time < 1500 && !waiting(); time += .1) sim.update(.1);
    assert.ok(waiting(), population + ' visitors on ' + rides + ' rides settle at the closed gate');
    sim.destroy();
  }
});
