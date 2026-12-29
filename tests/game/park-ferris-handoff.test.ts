import assert from 'node:assert/strict';
import test from 'node:test';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';

test('Ferris visitors exchange a basket together without releasing the replacement rider', () => {
  const sim = new ParkSimulation(); sim.setOperational([4]); sim.setPopulation(20);
  const wheel = sim.rides[3], dt = 1 / 60;
  let departing = -1, slot = -1;
  for (let frame = 0; frame < 180 * 60 && departing < 0; frame++) {
    const before = Array.from(wheel.slots);
    sim.update(dt);
    for (let s = 0; s < before.length; s++) {
      const id = before[s];
      if (id < 0 || sim.visitors[id].phase !== 'exiting' || !wheel.queueCount) continue;
      const next = sim.visitors[wheel.queue[0]];
      if (next.pathIndex < next.pathCount) continue;
      departing = id; slot = s; break;
    }
  }
  assert.ok(departing >= 0, 'a completed lap meets a waiting visitor');
  const outgoing = sim.visitors[departing], angle = wheel.angle;
  assert.equal(wheel.slots[slot], -1, 'the basket becomes available as its rider leaves');
  sim.update(dt);
  const incomingId = wheel.slots[slot], incoming = sim.visitors[incomingId];
  assert.ok(incomingId >= 0 && incomingId !== departing);
  assert.equal(outgoing.phase, 'exiting');
  assert.equal(incoming.phase, 'boarding', 'the next visitor boards during the exit hop');
  assert.ok(incoming.hop > 0, 'boarding starts with the hop, without another walk to the entry');

  let elapsed = dt;
  while ((incoming.phase === 'boarding' || outgoing.phase === 'exiting') && elapsed < 2) {
    sim.update(dt); elapsed += dt;
    assert.ok(Math.hypot(incoming.x - outgoing.x, incoming.y - outgoing.y, incoming.z - outgoing.z) > .42,
      'the incoming and outgoing visitors keep clear of each other');
    if (incoming.phase === 'boarding') assert.ok(Math.abs(wheel.angle - angle) < 1e-7, 'the basket waits for boarding');
    assert.equal(wheel.slots[slot], incomingId, 'the old rider cannot clear the replacement from the basket');
    assert.equal(wheel.occupied, Array.from(wheel.slots).filter(id => id >= 0).length);
  }
  assert.ok(elapsed < .6, 'both halves of the handoff finish in one short hop');
  assert.equal(incoming.phase, 'riding');
  assert.equal(outgoing.interactions, 1);
  assert.equal(incoming.interactions, 0, 'boarding alone does not earn Happiness');
  for (let i = 0; i < 6; i++) sim.update(dt);
  assert.ok(wheel.angle > angle + .001, 'the wheel resumes without another full station pause');

  for (let frame = 0; frame < 180 * 30 && sim.visitors.some(v => v.interactions === 0); frame++) sim.update(1 / 30);
  assert.ok(sim.visitors.every(v => v.interactions === 1), 'every visitor still earns exactly one completed ride');
  sim.destroy();
});
