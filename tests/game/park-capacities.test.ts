import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, TSL } from 'three/webgpu';
import { parkAttractions, parkLayout } from '../../src/game/park/ParkCatalog';
import { bounce, bounceSpot, chairPositions, dance, danceSpot, ferrisPivot } from '../../src/game/park/ParkRideShapes';
import { canBoardRide, sampleParkRidePose } from '../../src/game/park/ParkRideBehaviors';
import { parkQueuePoint } from '../../src/game/park/ParkQueueLayout';
import { ParkSimulation } from '../../src/game/park/ParkSimulation';
import { buildRide } from '../../src/ui/home/park/ParkRideModels';
import { disposeParkGeometry, ParkMaterials } from '../../src/ui/home/park/ParkGeometry';
import type { ParkPose } from '../../src/game/park/ParkTypes';

const pose = (): ParkPose => ({ x: 0, y: 0, z: 0, yaw: 0, animation: 'idle', animationTime: 0, pitch: 0, arms: 0, floor: 0 });

test('a waiting crowd can actually fill every enlarged attraction', () => {
  for (const a of parkAttractions.slice(2)) {
    const sim = new ParkSimulation();
    try {
      sim.setOperational([a.id]); sim.setPopulation(100);
      const ride = sim.rides[a.id - 1];
      let fullest = 0;
      for (let tick = 0; tick < 4800 && fullest < a.capacity; tick++) {
        sim.update(.1); fullest = Math.max(fullest, ride.occupied);
        assert.equal(ride.occupied, Array.from(ride.slots).filter(id => id >= 0).length);
        if (a.key === 'swings' && ride.phase !== 'unloading') {
          const pairs = chairPositions(a.capacity);
          if (ride.slots.subarray(pairs).some(id => id >= 0))
            assert.ok(ride.slots.subarray(0, pairs).every(id => id >= 0), 'fill every first chair before a second chair');
        }
      }
      assert.equal(fullest, a.capacity, a.key + ' can serve its full advertised capacity');
    } finally { sim.destroy(); }
  }
});

test('second swing chairs wait for every first chair, including a newly vacated first chair', () => {
  const a = parkAttractions.find(a => a.key === 'swings')!, sim = new ParkSimulation();
  try {
    sim.setOperational([a.id]);
    const ride = sim.rides[a.id - 1], pairs = chairPositions(a.capacity);
    assert.equal(pairs, 12);
    assert.equal(a.capacity, pairs * 2);
    assert.ok(canBoardRide(ride, 0));
    for (let i = pairs; i < a.capacity; i++) assert.equal(canBoardRide(ride, i), false);
    ride.slots.fill(0, 0, pairs);
    for (let i = pairs; i < a.capacity; i++) assert.ok(canBoardRide(ride, i));
    ride.slots[5] = -1;
    for (let i = pairs; i < a.capacity; i++) assert.equal(canBoardRide(ride, i), false);
    assert.ok(canBoardRide(ride, 5));
  } finally { sim.destroy(); }
});

test('the approved order has real matching hardware for every capacity slot', () => {
  assert.deepEqual(parkAttractions.map(a => [a.key, a.capacity]), [
    ['slide', 4], ['teacups', 6], ['trampoline', 10], ['ferris', 15], ['bumper', 20], ['swings', 24], ['stage', 35],
  ]);
  const materials = new ParkMaterials(TSL.output);
  try {
    for (const a of parkAttractions) {
      const model = buildRide(materials, a);
      try {
        if (a.key === 'trampoline') assert.equal(model.parts.cushions.length, a.capacity);
        if (a.key === 'ferris') assert.equal(model.parts.cabins.length, a.capacity);
        if (a.key === 'bumper') {
          assert.equal(model.moving.length, a.capacity);
          assert.equal(a.parts.slice(1).reduce((n, p) => n + model.parts[p.id].length, 0), a.capacity);
        }
        if (a.key === 'swings') {
          assert.equal(model.parts.seats.length, a.capacity);
          assert.equal(model.parts.chains.length, a.capacity);
        }
        if (a.key === 'stage') {
          assert.equal(dance.columns * dance.rows, a.capacity);
          const deckTop = new Box3().setFromObject(model.parts.deck[0]).max.y;
          for (const tiles of model.parts.deck.slice(1))
            assert.ok(new Box3().setFromObject(tiles).max.y - .035 > deckTop, 'pressed dance pads remain above the deck');
        }
      } finally { disposeParkGeometry(model.root); }
    }
  } finally { materials.dispose(); }
});

test('expanding the trampoline keeps its physical right edge and separator clearance', () => {
  const a = parkAttractions.find(a => a.key === 'trampoline')!, materials = new ParkMaterials(TSL.output);
  const model = buildRide(materials, a), sim = new ParkSimulation();
  try {
    const rightEdge = new Box3().setFromObject(model.root).max.x + a.position.x;
    const previousRightEdge = -2.87 + 2.02 + .33 + .13; // The post's ivory ring is its widest solid.
    const wallFace = sim.gate.divider.x - sim.gate.divider.thickness / 2;
    assert.ok(Math.abs((wallFace - rightEdge) - (wallFace - previousRightEdge)) < 1e-5);
    assert.ok(Math.abs(a.position.x + a.footprint.width / 2 - (parkAttractions[0].position.x + parkAttractions[0].footprint.width / 2)) < 1e-8);
    const points = Array.from({ length: a.capacity }, (_, i) => bounceSpot(i, { x: 0, z: 0 }));
    assert.equal(new Set(points.map(p => p.x)).size, 5);
    assert.equal(new Set(points.map(p => p.z)).size, 2);
    assert.equal(bounce.capacity, a.capacity);
  } finally { disposeParkGeometry(model.root); materials.dispose(); sim.destroy(); }
});

test('every new rider pose stays distinct and finite throughout its ride', () => {
  for (const a of parkAttractions) {
    if (a.key === 'slide') continue; // Slide dispatches riders along one shared track at safe headways.
    const poses = Array.from({ length: a.capacity }, pose);
    for (let tick = 0; tick <= 120; tick++) {
      const t = tick / 120, angle = a.key === 'stage' ? t * 32 : t * Math.PI * 2;
      poses.forEach((p, slot) => sampleParkRidePose(a, slot, t, p, angle));
      for (let i = 0; i < poses.length; i++) {
        const p = poses[i];
        assert.ok([p.x, p.y, p.z, p.yaw].every(Number.isFinite), a.key + ' slot ' + i);
        for (let j = 0; j < i; j++) assert.ok(Math.hypot(p.x - poses[j].x, p.y - poses[j].y, p.z - poses[j].z) > parkLayout.visitorRadius * 2,
          a.key + ' has overlapping riders ' + i + '/' + j + ' at ' + t);
      }
    }
  }
  const pads = Array.from({ length: dance.capacity }, (_, i) => danceSpot(i, { x: 0, z: 0 }));
  assert.equal(new Set(pads.map(p => p.x)).size, 7);
  assert.equal(new Set(pads.map(p => p.z)).size, 5);
  const baskets = Array.from({ length: 15 }, (_, i) => ferrisPivot(i * Math.PI * 2 / 15, pose()));
  for (let i = 0; i < baskets.length; i++) {
    const a = baskets[i], b = baskets[(i + 1) % baskets.length];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1.4, 'full-size baskets have clearance');
  }
});

test('expanded plots, queue overflow and partial-route crossovers remain clear', () => {
  const sim = new ParkSimulation(), point = { x: 0, z: 0 };
  try {
    for (const a of parkAttractions) {
      const previous = parkAttractions[a.id - 2];
      if (previous) assert.ok(a.position.z + a.footprint.depth / 2 < previous.position.z - previous.footprint.depth / 2);
      for (let q = 0; q < 120; q++) {
        parkQueuePoint(a, q, point);
        for (const other of parkAttractions) assert.ok(
          Math.abs(point.x - other.position.x) > other.footprint.width / 2 + parkLayout.visitorRadius
          || Math.abs(point.z - other.position.z) > other.footprint.depth / 2 + parkLayout.visitorRadius,
          a.key + ' queue ' + q + ' overlaps ' + other.key);
      }
      sim.setOperational(parkAttractions.slice(0, a.id).map(r => r.id));
      const next = parkAttractions[a.id];
      assert.ok(sim.navigation.returnZ < a.position.z - a.footprint.depth / 2);
      if (next) assert.ok(sim.navigation.returnZ > next.position.z + next.footprint.depth / 2);
    }
  } finally { sim.destroy(); }
});
