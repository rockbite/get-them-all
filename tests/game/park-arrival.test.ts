import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';
import { ParkArrivalIntro } from '../../src/tutorial/ParkArrivalIntro';

test('the arrival waits for real rescued visitors to reach the park before revealing the build target', () => {
  const simulation = new ParkSimulation();
  const focuses: string[] = [];
  const intro = new ParkArrivalIntro(simulation, {
    focusArrivals: () => focuses.push('arrivals'), focusAttraction: id => focuses.push('plot-' + id),
  });
  try {
    simulation.setPopulation(12);
    const destinations = simulation.visitors.map(v => ({ x: v.x, z: v.z }));
    intro.update(0);
    assert.deepEqual(focuses, [], 'hidden or paused presentation does not start');
    intro.update(1 / 60);
    assert.equal(simulation.visitors.length, 12, 'arrival uses the saved population without synthetic visitors');
    assert.equal(simulation.arrivalsPending, true);
    assert.equal(intro.ready, false);
    assert.deepEqual(focuses, ['arrivals']);
    // Waiting alone must never substitute for actual movement.
    intro.update(30);
    assert.equal(intro.ready, false);
    for (let i = 0; i < 1200 && simulation.arrivalsPending; i++) {
      simulation.update(1 / 60); intro.update(1 / 60);
    }
    assert.equal(simulation.arrivalsPending, false, 'every rescued character finishes arriving');
    assert.equal(intro.ready, false, 'the camera settles before the hand appears');
    intro.update(0);
    assert.equal(intro.ready, false);
    for (let i = 0; i < 60; i++) intro.update(1 / 60);
    assert.equal(intro.ready, true);
    assert.deepEqual(focuses, ['arrivals', 'plot-1']);
    for (const v of simulation.visitors) {
      assert.ok(Math.hypot(v.x - destinations[v.id].x, v.z - destinations[v.id].z) < .13);
      assert.equal(v.phase, 'idle');
      assert.equal(v.loopCount, 0);
      assert.equal(v.interactions, 0);
    }
    assert.equal(simulation.consumeHappiness(new BigNumber()).toSaveString(), '0');
    assert.equal(simulation.gateAngle, .12, 'the first-arrival presentation does not auto-turn the manual gate');
  } finally { simulation.destroy(); }
});

test('newly operational attractions take over arriving visitors without losing or duplicating them', () => {
  const simulation = new ParkSimulation();
  try {
    simulation.setPopulation(6); simulation.welcomeVisitors(); simulation.setOperational([1]);
    for (let i = 0; i < 1200 && simulation.arrivalsPending; i++) simulation.update(1 / 60);
    assert.equal(simulation.arrivalsPending, false);
    assert.equal(simulation.visitors.length, 6);
    assert.ok(simulation.visitors.every(v => v.phase !== 'idle'));
    assert.equal(new Set(simulation.visitors.map(v => v.id)).size, 6);
  } finally { simulation.destroy(); }
});
