import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { referenceSettings } from '../../src/game/settings';
import { parkLayout } from '../../src/game/park/ParkCatalog';
import { ParkGate, parkGateYaw } from '../../src/game/park/ParkGate';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';

test('park wheel matches the original stock door for sampled drags, reversals and release', () => {
  const park = new ParkGate(), original = new Gate();
  const base = { ...referenceSettings, radius: parkLayout.gateRadius, wallLength: .25 };
  original.apply(base);
  original.setUpgrades({ gear: 0, motor: 0, blade: 0, size: 0, flywheel: 0 }, base, true);
  const input = [0, .04, .08, -.2, .3, 0, 0, 0, 4, 0, -.1, 0];
  for (let i = 0; i < 360; i++) {
    const delta = input[i % input.length];
    park.crank(delta, 1 / 60); original.crank(delta, 1 / 60);
    park.update(1 / 60, [], () => {}); original.update(1 / 60, 0);
    assert.equal(park.door.angle, original.angle);
    assert.equal(park.door.angularSpeed, original.angularSpeed);
  }
  park.destroy(); original.dispose();
});

test('small drags move immediately; release stops and reverse travel cannot drive the stock door', () => {
  const gate = new ParkGate(), before = gate.door.angle;
  gate.crank(.08, 1 / 60); gate.update(1 / 60, [], () => {});
  assert.ok(gate.door.angle > before, 'no quarter-turn threshold');
  gate.update(.1, [], () => {});
  const stopped = gate.door.angle;
  gate.crank(-Math.PI, 1 / 60); gate.update(.5, [], () => {});
  assert.equal(gate.door.angle, stopped);
  assert.equal(gate.door.angularSpeed, 0);
  assert.equal(gate.passes, 0);
  gate.destroy();
});

test('admission is a physical crossing, with no paid batches or future turn credits', () => {
  const sim = new ParkSimulation(); sim.setPopulation(12); sim.setOperational([1]);
  for (let i = 0; i < 600; i++) sim.update(.25);
  assert.equal(sim.gate.passes, 0);
  assert.ok(sim.gate.inFlight > 2, 'people enter available space rather than a two-person script');
  const before = sim.gateAngle;
  sim.rotateGate(.1, 1 / 60);
  sim.update(1 / 60);
  assert.ok(sim.gateAngle > before);
  assert.equal(sim.gate.passes, 0, 'a gesture is not itself an admission');
  const c = Math.cos(parkGateYaw), s = Math.sin(parkGateYaw);
  let closest = Infinity;
  for (let i = 0; i < 1800; i++) {
    sim.rotateGate(.07, 1 / 30); sim.update(1 / 30);
    for (const p of sim.gate.traffic.people) if (!p.retired && !p.tumble) {
      closest = Math.min(closest, Math.hypot(p.x, p.z));
      const v = sim.visitors[p.station];
      assert.ok(Math.abs(v.x - (parkLayout.gate.x + c * p.x + s * p.z)) < 1e-8);
      assert.ok(Math.abs(v.z - (parkLayout.gate.z - s * p.x + c * p.z)) < 1e-8);
    }
  }
  assert.ok(closest >= sim.gate.door.contact.hubRadius + .219, 'native contacts keep bodies outside the hub');
  assert.ok(sim.visitors.every(v => v.loopCount > 0), 'every visitor exits and rejoins the park');
  for (let i = 0; i < 600; i++) sim.update(.25);
  const passes = sim.gate.passes, loops = sim.inspect().loops;
  for (let i = 0; i < 240; i++) sim.update(.25);
  assert.equal(sim.gate.passes, passes);
  assert.equal(sim.inspect().loops, loops, 'a released wheel cannot keep servicing future visitors');
  sim.destroy();
});

test('exit walking routes around the original ring instead of cutting through its walls', () => {
  const sim = new ParkSimulation(); sim.setPopulation(12); sim.setOperational([1]);
  let exits = 0;
  for (let i = 0; i < 6000; i++) {
    sim.rotateGate(.07, 1 / 30); sim.update(1 / 30);
    for (const v of sim.visitors) if (v.phase === 'gateExit') {
      exits++;
      assert.ok(Math.hypot(v.x - parkLayout.gate.x, v.z - parkLayout.gate.z) >= parkLayout.gateRadius + .35);
    }
  }
  assert.ok(exits > 0);
  sim.setPopulation(0); sim.update(.25);
  assert.equal(sim.gate.inFlight, 0);
  assert.equal(sim.gate.traffic.people.length, 0);
  sim.destroy();
});
