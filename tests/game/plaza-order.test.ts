import assert from 'node:assert/strict';
import test from 'node:test';
import { levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';
import { PlazaQueue } from '../../src/game/stations/PlazaQueue';
import { StandingPlaza, type PlazaSpot } from '../../src/game/stations/StandingPlaza';
import { StationPlace, stationLayout } from '../../src/game/stations/StationLayout';

function pavement(radius: number, angle = ENTRY_ANGLE): PlazaSpot {
  const x = radius * Math.cos(angle), z = radius * Math.sin(angle);
  return { x, z, distance: radius, sector: 0, radiusAtBirth: 3, station: -1, toOpening: 0,
    arrived: 0, heapIndex: -1, cellX: 0, cellZ: 0, worldX: x, worldZ: z };
}

function walk(queue: PlazaQueue, seconds: number) {
  for (let f = 0; f < seconds * 60; f++) queue.advance(1 / 60);
}

test('a busy opening boards the actual arrival order across station fares', () => {
  const airport = levels[6], state = new LevelRun(airport).snapshot();
  state.stations.fill(1);
  const run = new LevelRun(airport, state), { places } = stationLayout(airport);
  for (const place of places) place.place(3);
  const queue = new PlazaQueue(run, places);
  const boarded: object[] = [];
  queue.feedWheel(0, () => {});
  assert.equal(queue.unload(0, 6), 6);
  walk(queue, 15);
  assert.equal(queue.people.filter(p => p.atOpening).length, 6);
  assert.equal(queue.unload(1, 11), 11);
  assert.equal(queue.unload(3, 15), 15);
  walk(queue, 30);
  const arrived = queue.people.filter(p => p.atOpening).sort((a,b) => a.reachedAt - b.reachedAt);
  assert.equal(arrived.length, 32);
  assert.ok(run.stationValue(0).lessThen(run.stationValue(3)));
  queue.feedWheel(100, (_i, _heads, _x, _z, members) => boarded.push(...members));
  assert.equal(boarded.length, arrived.length);
  arrived.forEach((person, i) => assert.equal(boarded[i], person));
  assert.equal(queue.held, 0);
});

test('the closest walkable route beats an earlier arrival at the closed flank; the next row takes its gap', () => {
  const plaza = new StandingPlaza([]);
  const flank = pavement(3.8, ENTRY_ANGLE + 1.4);
  const front = pavement(4.25), behind = pavement(4.95), back = pavement(5.65);
  plaza.enter(9, flank);
  plaza.enter(2, behind);
  plaza.enter(0, front);
  plaza.enter(3, back);
  assert.equal(plaza.leaveNearest(), front);
  const steps: [PlazaSpot, PlazaSpot][] = [];
  const takeStep = (from: PlazaSpot, to: PlazaSpot) => steps.push([from,to]);
  plaza.fillGaps(takeStep);
  assert.deepEqual(steps, [[behind, front]]);
  plaza.fillGaps(takeStep);
  assert.deepEqual(steps, [[behind, front], [back, behind]]);
  assert.deepEqual(plaza.occupied, [flank]);
});

test('passengers still far from the rim leave room for the rest of the queue to advance', t => {
  const airport = levels[6], state = new LevelRun(airport).snapshot();
  state.stations[0] = airport.maxStationLevel;
  const queue = new PlazaQueue(new LevelRun(airport, state), stationLayout(airport).places);
  let spot = 0;
  t.mock.method(queue.standing, 'reserve', () => {
    const i = spot++;
    return pavement(20 + Math.floor(i / 10), ENTRY_ANGLE + ((i % 10) - 4.5) * .05);
  });
  assert.equal(queue.unload(0, 100), 100);
  walk(queue, 40);
  assert.equal(queue.standing.occupied.length, 100);
  for (let tick = 0; tick < 60; tick++) {
    queue.advance(1 / 60);
    queue.feedWheel(100, () => assert.fail('these passengers are still walking across the plaza'));
  }
  assert.equal(queue.people.filter(p => p.headingToMouth).length, 100);
  assert.equal(queue.held, 100);
});

test('a later arrival meeting a standing passenger yields the forward place to them', t => {
  const airport = levels[6], state = new LevelRun(airport).snapshot();
  state.stations.fill(1);
  const run = new LevelRun(airport, state);
  const places = state.stations.map((_,i) => new StationPlace(i, 'disc'));
  for (const place of places) {
    place.center.x = Math.cos(ENTRY_ANGLE) * 20;
    place.center.z = Math.sin(ENTRY_ANGLE) * 20;
  }
  const queue = new PlazaQueue(run, places), frontRow = pavement(8), forwardGap = pavement(5);
  const targets = [frontRow, forwardGap];
  t.mock.method(queue.standing, 'reserve', () => targets.shift());
  queue.unload(0, 1);
  walk(queue, 12);
  assert.equal(queue.standing.occupied[0], frontRow);
  queue.unload(3, 1);
  walk(queue, 12);
  assert.deepEqual(queue.snapshot().queued.slice(0,4), [1,0,0,1]);
  assert.equal(queue.standing.leaveNearest().station, 0);
  assert.equal(frontRow.station, 3);
  assert.equal(forwardGap.station, 0);
});

test('one passenger at a clear door boards while the next passenger is still at the aircraft', () => {
  const airport = preCampaignLevels[6], jet = 8, state = new LevelRun(airport).snapshot();
  state.stations[jet] = airport.maxStationLevel;
  const run = new LevelRun(airport, state), { places } = stationLayout(airport);
  assert.ok(run.passengersPerSlot(jet) > 1);
  for (const place of places) place.place(3);
  const queue = new PlazaQueue(run, places);
  queue.feedWheel(0, () => {});
  queue.unload(jet, 1);
  walk(queue, 60);
  assert.equal(queue.people[0].atOpening, true);
  queue.unload(jet, 1);
  const boarded: number[] = [];
  queue.feedWheel(1, (station, heads) => {
    assert.equal(station, jet);
    boarded.push(heads);
  });
  assert.deepEqual(boarded, [1]);
  assert.equal(queue.held, 1);
});
