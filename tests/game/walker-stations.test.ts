import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, InstancedMesh, Mesh, Raycaster, Vector3 } from 'three/webgpu';
import type { BatchPart } from '../../src/game/batch/PartBatch';
import { ENTRY_ANGLE, EXIT_ANGLE } from '../../src/game/gate/GateContact';
import slots from '../../src/game/data/stations.json';
import { levelForCity, levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { bus, helipad, starship, stationLayout, subway, subwayTread, subwayWalkRisePerTread } from '../../src/game/stations/StationLayout';
import type { Crowd } from '../../src/game/Crowd';
import { DoorTraffic } from '../../src/game/crowd/DoorTraffic';
import { Visitor, visitorColors } from '../../src/game/arrivals/Visitors';
import { readLevel } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import {
  innerRadius, outerRadius, stationCenter, stationReach, stationSlots, WalkerStations,
} from '../../src/game/stations/WalkerStations';
import { PlazaQueue } from '../../src/game/stations/PlazaQueue';
import { stationColors } from '../../src/game/stations/stationColors';
import { radiusAt } from '../../src/game/UpgradeCatalog';
import { World, type WorldSession } from '../../src/game/World';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';

const tick = 1 / 60;
const crowdSeconds = 30;

/**
 * A level whose stations get slower and more valuable: station 0 sends 0.8 walkers a second
 * worth 2 rings, station 1 sends 0.4 worth 80, station 2 sends 0.267 worth 3200. Three stations
 * at max level hold 88 walkers between them, so the default target fits any of these levels.
 */
function level(stations: number, crowdTarget = 300) {
  return readLevel({
    id: 'test-level',
    maxStationLevel: 20,
    starLevels: [10],
    crowdSeconds,
    crowdTarget,
    stations: Array.from({ length: stations }, (_, i) => ({
      id: `s${i}`, firstCost: 10 * 50 ** i, value: 2 * 40 ** i, interval: 1.25 * (i + 1), stars: ['walkers'],
    })),
    upgrades: [
      { id: 'first-value', price: 1, station: 's0', value: 10000 },
      { id: 'walk', price: 1, walkSpeed: 1.5 },
    ],
    door: { gear: [5], flywheel: [], motor: [9], size: [200], blade: [] },
    finishPrice: 100,
    questsShown: 3,
  }, 'test level');
}

/** A run with its first `open` stations unlocked. */
function runOf(stations: number, open = 1) {
  const run = new LevelRun(level(stations));
  for (let i = 1; i < open; i++) run.upgradeStation(i);
  return run;
}

/** Counts the walkers each station sends, taking every figure offered. */
function counter(count: number) {
  const sent: number[] = new Array(count).fill(0);
  const spawn = (index: number, figures: number, weight: number) => {
    sent[index] += figures * weight;
    return figures;
  };
  return { sent, spawn };
}

const plenty = () => 1000;
const noRoom = () => 0;
/** A door that frees one place every `every` dispatches. */
function scarce(every: number) {
  let asked = 0;
  return () => ++asked % every === 0 ? 1 : 0;
}

function advance(stations: WalkerStations, seconds: number, room: () => number,
  spawn: (index: number, figures: number, weight: number) => number) {
  for (let i = 0; i < Math.round(seconds / tick); i++) stations.tick(tick, room, spawn);
}

function close(actual: number, expected: number, message?: string) {
  assert.ok(Math.abs(actual - expected) < 1e-6, message ?? `${actual} is not ${expected}`);
}

test('integer outings conserve completed manifests across purchases, blockage and save/reload', () => {
  const run = new LevelRun(levels[0]), stations = new WalkerStations(run);
  const count = counter(1), batch = run.outingCount(0);
  const period = run.outingSeconds(0);
  assert.ok(Number.isInteger(batch));
  for (let n = 0; n < 11; n++) stations.tick(period, plenty, count.spawn);
  stations.tick(1e-8, plenty, count.spawn);
  close(count.sent[0] + stations.snapshot()[0], 11 * batch);
  const before = stations.snapshot()[0], ready = stations.readyAt(0);
  run.upgradeStation(0);
  assert.equal(stations.snapshot()[0], before);
  assert.equal(stations.readyAt(0), ready);
  run.buyUpgrade('frequent-trains');
  const saved = stations.snapshot(), clock = stations.dispatchSnapshot();
  const reloaded = new WalkerStations(run, saved, [], clock);
  const trace = (station: WalkerStations) => {
    const released: number[] = [];
    for (let i = 0; i < 600; i++) {
      let sent = 0;
      station.tick(tick, i < 37 ? noRoom : plenty, (_i, n, weight) => {
        assert.equal(weight, 1);
        assert.ok(Number.isInteger(n));
        return sent = n;
      });
      released.push(sent);
    }
    return released;
  };
  assert.deepEqual(trace(stations), trace(reloaded));
  assert.deepEqual(stations.snapshot(), reloaded.snapshot());
});

test('a high-rate subway meters a completed outing across frames without losing passengers', () => {
  const airport = levels[6], state = new LevelRun(airport).snapshot();
  state.stations[0] = airport.maxStationLevel;
  const run = new LevelRun(airport, state);
  const subway = new WalkerStations(run, undefined, stationLayout(airport).places.map(place => place.type === 'subway'));
  const { sent, spawn } = counter(subway.count), rate = run.walkersPerSecond(0);
  const period = run.outingSeconds(0);
  advance(subway, period, plenty, spawn);
  assert.equal(sent[0], 0);
  advance(subway, 10, plenty, spawn);
  assert.ok(sent[0] >= Math.floor((10 - period) * rate));
  advance(subway, .5, noRoom, spawn);
  advance(subway, 2, plenty, spawn);
  close(sent[0] + subway.snapshot()[0], Math.floor((12.5 + Math.round(period / tick) * tick) / period + 1e-10) * run.outingCount(0));
});

test('a station earns walkers at the rate the run gives it, and a locked station sends nobody', () => {
  const run = runOf(2);
  const stations = new WalkerStations(run);
  const { sent, spawn } = counter(2);
  assert.equal(stations.count, 2);

  advance(stations, 60, plenty, spawn);
  close(sent[0] + stations.snapshot()[0], 60 * run.walkersPerSecond(0));
  assert.ok(sent[0] >= 47);
  assert.equal(sent[1], 0);
  assert.equal(stations.snapshot()[1], 0);

  // Unlocking starts the second station, and the first station's curve reaches two per outing.
  run.upgradeStation(1);
  while (run.outingCount(0) < 2) run.upgradeStation(0);
  assert.equal(run.walkersPerSecond(0), 1.6);
  const before = [sent[0] + stations.snapshot()[0], sent[1] + stations.snapshot()[1]];
  advance(stations, 30, plenty, spawn);
  close(sent[0] + stations.snapshot()[0] - before[0], 30 * 1.6);
  close(sent[1] + stations.snapshot()[1] - before[1], 30 * run.walkersPerSecond(1));
});

test('a locked station keeps the walkers it holds until it is unlocked', () => {
  const run = runOf(2);
  const stations = new WalkerStations(run, [0, 7]);
  const { sent, spawn } = counter(2);
  advance(stations, 5, plenty, spawn);
  assert.equal(sent[1], 0);
  assert.equal(stations.snapshot()[1], 7);
  run.upgradeStation(1);
  advance(stations, 1, plenty, spawn);
  assert.ok(sent[1] >= 7);
});

test('a station holds crowdSeconds of its own production and loses what it earns beyond that', () => {
  const run = runOf(1);
  const stations = new WalkerStations(run);
  const { sent, spawn } = counter(1);
  const cap = crowdSeconds * run.walkersPerSecond(0);

  advance(stations, 100, noRoom, spawn);
  assert.equal(sent[0], 0);
  assert.equal(stations.snapshot()[0], cap);
  assert.equal(stations.held, cap);

  // The door opens: what was held goes out, and the 56 walkers earned while full never appear.
  // The station stays full for the moment before its next dispatch, so a fraction more is lost.
  advance(stations, 10, plenty, spawn);
  const total = sent[0] + stations.snapshot()[0], most = cap + 10 * run.walkersPerSecond(0);
  assert.ok(total <= most + 1e-6 && total > most - .2, `${total} walkers where up to ${most} were due`);

  // The hold follows the station's current rate.
  while (run.outingCount(0) < 2) run.upgradeStation(0);
  advance(stations, 100, noRoom, spawn);
  assert.equal(stations.snapshot()[0], crowdSeconds * run.walkersPerSecond(0));
  assert.equal(stations.snapshot()[0], 2 * cap);
});

test("the waiting crowd counts people: each held walker stands for its station's group", () => {
  // Two stations at max level hold 72 walkers. A target of 144 people makes the final group 2.
  const run = new LevelRun(level(2, 144));
  // The locked station starts with walkers a save returned. They wait as one person each.
  const stations = new WalkerStations(run, [0, 7]);
  const { spawn } = counter(2);
  const fill = () => advance(stations, 100, noRoom, spawn);

  // At level 1 a walker is one person.
  fill();
  assert.deepEqual([stations.held, stations.heldPeople], [24 + 7, 24 + 7]);
  // At the first two-walker outing, the station holds 48 walkers with groups of 2^(14/19).
  while (run.outingCount(0) < 2) run.upgradeStation(0);
  fill();
  assert.deepEqual([stations.held, stations.heldPeople], [48 + 7, Math.round(48 * 2 ** ((run.stationLevels[0] - 1) / 19)) + 7]);
  // At max level every walker stands for 2.
  while (run.upgradeStation(0));
  fill();
  assert.deepEqual([stations.held, stations.heldPeople], [48 + 7, 96 + 7]);
  // With both stations at max level and full, the plaza holds the level's target.
  while (run.upgradeStation(1));
  fill();
  assert.deepEqual([stations.held, stations.heldPeople], [72, 144]);
  assert.equal(stations.heldPeople, run.def.crowdTarget);
  assert.equal(stations.heldPeople, Math.round(run.crowdCapacity));
});

test('a walker a station has just made is not in the waiting crowd; walkers the door has no room for are', () => {
  const stations = new WalkerStations(runOf(1));
  const { sent, spawn } = counter(1);
  // With room at the door every walker sets off at the next dispatch, so nobody waits by the door.
  for (let step = 0; step < 600; step++) {
    stations.tick(tick, () => 100, spawn);
    assert.equal(stations.heldPeople, 0);
  }
  assert.ok(sent[0] >= 7, `the station sent ${sent[0]} walkers`);
  // With no room they stay, and the waiting crowd shows them.
  advance(stations, 10, noRoom, spawn);
  // The count is taken at each dispatch, so it trails the walker being finished by at most one.
  assert.ok(stations.held - stations.heldPeople <= 1 && stations.heldPeople >= 7, `${stations.heldPeople} of ${stations.held} shown`);
});

test('stations take turns using scarce pavement regardless of their passenger fare', () => {
  const run = runOf(3, 3);
  const stations = new WalkerStations(run, [5, 5, 5]);
  const { sent, spawn } = counter(3);
  function contestedDispatches() {
    const before = sent.slice();
    advance(stations, 600, scarce(15), spawn);
    const gains = sent.map((count, i) => count - before[i]);
    assert.ok(gains.every(n => n >= 98 && n <= 101), `departures by station: ${gains}`);
  }
  contestedDispatches();
  assert.ok(run.buyUpgrade('first-value'));
  assert.ok(run.stationValue(2).lessThen(run.stationValue(0)));
  contestedDispatches();
});

test('with room for everyone, every station sends all it makes', () => {
  const run = runOf(3, 3);
  const stations = new WalkerStations(run);
  const { sent, spawn } = counter(3);
  advance(stations, 120, plenty, spawn);
  for (let i = 0; i < 3; i++) {
    close(sent[i] + stations.snapshot()[i], 120 * run.walkersPerSecond(i));
    // Nobody piles up: at most the walker that waits for the next dispatch.
    assert.ok(stations.snapshot()[i] < 2);
  }
});

test('a figure stands for several walkers when a save returned more than the station holds and the door has room for', () => {
  const run = runOf(1);
  const limit = crowdSeconds * run.walkersPerSecond(0);
  assert.equal(limit, 24);
  const calls: { figures: number; weight: number }[] = [];
  const record = (taken: (figures: number) => number) => (_index: number, figures: number, weight: number) => {
    calls.push({ figures, weight });
    return taken(figures);
  };

  // 476 walkers beyond the hold for 40 places: 12 to a figure, three figures a dispatch, and all 36 walkers leave.
  let stations = new WalkerStations(run, [500]);
  stations.tick(tick, () => 40, record(figures => figures));
  assert.deepEqual(calls, [{ figures: 3, weight: 12 }]);
  assert.equal(stations.snapshot()[0], 500 - 36);
  assert.equal(stations.held, 464);

  // The world placed one figure of the three: only its walkers leave.
  calls.length = 0;
  stations = new WalkerStations(run, [500]);
  stations.tick(tick, () => 40, record(() => 1));
  assert.equal(stations.snapshot()[0], 500 - 12);

  // Two places left: two figures, and the walkers are spread over no fewer figures than the station's own hold.
  calls.length = 0;
  stations = new WalkerStations(run, [500]);
  stations.tick(tick, () => 2, record(figures => figures));
  assert.deepEqual(calls, [{ figures: 2, weight: Math.ceil(476 / limit) }]);

  // Walkers that fit the room go one to a figure.
  calls.length = 0;
  stations = new WalkerStations(run, [100]);
  stations.tick(tick, () => 280, record(figures => figures));
  assert.deepEqual(calls, [{ figures: 3, weight: 1 }]);

  // A door with 40 places fills up with heavier figures. Every walker is in a figure or still held,
  // and a station above its limit makes no more.
  let free = 40, walkers = 0;
  stations = new WalkerStations(run, [500]);
  advance(stations, 10, () => free, (_index, figures, weight) => {
    free -= figures;
    walkers += figures * weight;
    return figures;
  });
  assert.equal(free, 0);
  assert.ok(walkers > 300, `${walkers} walkers left in 40 figures`);
  assert.equal(walkers + stations.snapshot()[0], 500);
});

test('a station holding no more than its limit sends one walker per door place, so a full door limits it', () => {
  const run = runOf(1);
  while (run.outingCount(0) < 2) run.upgradeStation(0);
  const stations = new WalkerStations(run);
  const { sent, spawn } = counter(1);
  advance(stations, 100, noRoom, spawn);
  assert.equal(stations.held, 48);

  // The door frees a place every two seconds and the station makes 1.6 walkers a second.
  let heaviest = 0;
  advance(stations, 600, scarce(15), (index, figures, weight) => {
    heaviest = Math.max(heaviest, weight);
    return spawn(index, figures, weight);
  });
  assert.equal(heaviest, 1);
  assert.equal(sent[0], 300);
  // It stays full, less the walker that just left.
  assert.ok(stations.held >= 47);
});

test('snapshot and returnWalkers conserve walkers across a save and a reload', () => {
  const run = runOf(2, 2);
  const stations = new WalkerStations(run);
  const onTheWay = counter(2);
  advance(stations, 20.5, plenty, onTheWay.spawn);

  // The save adds the walkers still on the way to what each station holds.
  const saved = stations.snapshot().map((held, i) => held + onTheWay.sent[i]);
  close(saved[0], 20.5 * run.walkersPerSecond(0));
  close(saved[1], 20.5 * run.walkersPerSecond(1));
  // A walker being made is saved as a fraction.
  assert.ok(saved[0] % 1 > .3 && saved[0] % 1 < .5);

  stations.returnWalkers(0, onTheWay.sent[0]);
  stations.returnWalkers(1, onTheWay.sent[1]);
  assert.deepEqual(stations.snapshot(), saved);
  assert.equal(stations.held, Math.floor(saved[0]) + Math.floor(saved[1]));

  // After a reload every saved walker sets out again, and production carries on from the fraction.
  const resumed = new WalkerStations(run, saved);
  const again = counter(2);
  advance(resumed, 10, plenty, again.spawn);
  for (let i = 0; i < 2; i++) {
    close(again.sent[i] + resumed.snapshot()[i], saved[i] + 10 * run.walkersPerSecond(i));
    assert.ok(again.sent[i] >= Math.floor(saved[i]));
  }
  // Taking a snapshot changes nothing.
  assert.deepEqual(resumed.snapshot(), resumed.snapshot());
});

test('station credit must fit the level, and the standard layout extends beyond the authored slots', () => {
  const run = runOf(2);
  assert.throws(() => new WalkerStations(run, [1]), /Station credit has 1 entries and test-level has 2 stations/);
  assert.throws(() => new WalkerStations(run, [1, 2, 3]), /has 3 entries/);
  assert.throws(() => new WalkerStations(run, [1, -1]), /Station 1 of test-level cannot hold -1 walkers/);
  assert.throws(() => new WalkerStations(run, [NaN, 0]), /cannot hold NaN walkers/);
  assert.equal(new WalkerStations(runOf(stationSlots)).count, stationSlots);
  assert.equal(new WalkerStations(runOf(12)).count, 12);
  assert.ok(Number.isFinite(stationCenter(11, 3).x));
});

test('station slots alternate sides along the gate openings and their walkers start outside an upgraded gate', () => {
  const traffic = new DoorTraffic();
  const dx = Math.cos(ENTRY_ANGLE) - Math.cos(EXIT_ANGLE);
  const dz = Math.sin(ENTRY_ANGLE) - Math.sin(EXIT_ANGLE);
  const length = Math.hypot(dx, dz), x = dx / length, z = dz / length;
  assert.equal(slots.length, stationSlots);
  for (const radius of [3, 22]) {
    for (let i = 0; i < stationSlots; i++) {
      const c = stationCenter(i, radius);
      const depth = radius + 4 + 6.5 * i;
      const side = slots[i].sideOffset * (i % 2 ? -1 : 1);
      assert.ok(Math.abs(c.x - (x * depth + z * side + slots[i].offsetX)) < 1e-8);
      assert.ok(Math.abs(c.z - (z * depth - x * side + slots[i].offsetZ)) < 1e-8);
      assert.equal(Math.sign(c.x * z - c.z * x), i % 2 ? -1 : 1);
      // A level's reach along the approach covers the spawn ring of its last station.
      assert.ok(stationReach(radius, i + 1) >= depth + outerRadius);
      traffic.resize(0, radius);
      traffic.addFromStation(i, c, 48, 2, radius);
      assert.equal(traffic.people.length, 48);
      for (const p of traffic.people) {
        assert.equal(p.station, i);
        assert.equal(p.weight, 2);
        assert.equal(p.kind, Visitor.Walker);
        const offset = Math.hypot(p.x - c.x, p.z - c.z);
        assert.ok(offset >= innerRadius && offset <= outerRadius);
        assert.ok(Math.hypot(p.x, p.z) > radius);
      }
    }
  }
  // A caller's point is filled in place of a new one.
  const out = { x: 0, z: 0 };
  assert.equal(stationCenter(1, 3, out), out);
  assert.deepEqual(out, stationCenter(1, 3));
});

test('the subway shares the ordinary walker colour and the other stations have distinct colours', () => {
  assert.ok(stationColors.length >= 10);
  assert.ok(stationColors.length >= stationSlots);
  assert.equal(new Set(stationColors).size, stationColors.length);
  // The first station keeps the ordinary dark walker colour; every other station has its own.
  assert.equal(stationColors[subway.palette], visitorColors[Visitor.Walker]);
  assert.equal(new Color(preferred.humanColor).getHex(), stationColors[subway.palette]);
  for (const color of stationColors.slice(1)) {
    assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff);
    assert.ok(!visitorColors.includes(color));
  }
  assert.equal(visitorColors.length, 12);

  // An ordinary walker keeps tint 0, and a visitor of another kind its own palette entry.
  const traffic = new DoorTraffic();
  traffic.resize(3, 3);
  assert.ok(traffic.people.every(p => p.kind === Visitor.Walker && p.station === -1));
  traffic.resize(5, 3, 8, Visitor.Fox);
  assert.equal(traffic.people[4].kind, Visitor.Fox);
});

test('the world runs its stations from the session and reports station credit without changing it', () => {
  const run = runOf(2);
  const base = readSettings(preferred);
  let paid = 0, ticks = 0, cranked = 0;
  const session: WorldSession = {
    run,
    data: { stationCredit: [6, 0] },
    away: { recordInput() { cranked++; } },
    balloonOfferAmount: undefined,
    balloonOfferUntil: 0,
    admit(_x, _z, _fling, person) {
      assert.equal(person.station, 0);
      assert.equal(person.kind, Visitor.Walker);
      paid += person.weight;
    },
    tick() { ticks++; },
  };
  const world = new World(base);
  world.startRun(session);
  const traffic = (world as unknown as { crowd: { traffic: DoorTraffic } }).crowd.traffic;

  // The walkers the save says the stations hold are all the world starts with.
  assert.equal(traffic.people.length, 0);
  assert.deepEqual(world.stationCredit(), [6, 0]);
  assert.equal(world.stations!.count, 2);

  // One marker per station of the level, the locked one dimmed.
  const markers = world.scene.getObjectByName('Station discs') as InstancedMesh;
  assert.equal(markers.count, 2);
  const shown = new Color();
  const colorOf = (index: number) => { markers.getColorAt(index, shown); return shown.getHex(); };
  assert.equal(colorOf(0), stationColors[0]);
  assert.notEqual(colorOf(1), stationColors[1]);

  for (let i = 0; i < 60 * 60; i++) {
    world.crank(1, tick);
    world.update(tick);
  }
  assert.equal(ticks, 3600);
  assert.equal(cranked, 3600);
  assert.ok(paid >= 40, `the door admitted ${paid} walkers in a minute`);

  // Held walkers, walkers on the way and admitted walkers add up to everything station 0 made.
  const credit = world.stationCredit();
  close(paid + credit[0], 6 + 60 * run.walkersPerSecond(0));
  assert.equal(credit[1], 0);
  const onTheWay = traffic.people.filter(p => p.state !== 'leaving' && !p.tumble).length;
  close(credit[0], world.stations!.snapshot()[0] + world.plaza!.held + onTheWay);
  assert.deepEqual(world.stationCredit(), credit);

  // A purchase reaches the door, the walking pace and the markers.
  assert.ok(run.upgradeStation(1));
  assert.ok(run.upgradeDoor('gear') && run.upgradeDoor('motor') && run.upgradeDoor('size'));
  assert.ok(run.buyUpgrade('walk'));
  world.updateUpgrades(true);
  world.update(tick);
  assert.equal(world.gate.radius, radiusAt(1, base.radius));
  assert.equal(traffic.walkMultiplier, 1.5);
  assert.equal(colorOf(1), stationColors[1]);
  world.dispose();
});

test('the world refuses to report station credit before a run starts', () => {
  const world = new World(readSettings(preferred));
  assert.throws(() => world.stationCredit(), /before startRun/);
  world.dispose();
});

test('level one has an open well and a full-size walker climbs the incline continuously to the plaza', () => {
  const [place] = stationLayout(levels[0]).places;
  const world = new World(readSettings(preferred));
  const run = new LevelRun(levels[0]);
  world.startRun({ run, data: { stationCredit: [1] }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, admit() {}, tick() {} });
  place.place(world.gate.radius);
  const traffic = (world as unknown as { crowd: { traffic: DoorTraffic } }).crowd.traffic;
  world.scene.updateMatrixWorld(true);
  const masonry = world.scene.getObjectByName('Subway masonry') as BatchPart;
  // The renderer applies this same retained part transform in the batch shader.
  const treads = new Mesh(masonry.geometry);
  treads.matrixWorld.copy(masonry.matrixWorld);
  const floor = world.scene.getObjectByName('Plaza floor')!;
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  let climbed = 0;
  for (let i = 0; i < 170; i++) {
    world.update(tick);
    const p = traffic.people[0];
    assert.equal(p.station, 0);
    assert.equal(p.appearance, 1);
    if (!i) assert.ok(p.floorY < -1 && p.stairs);
    const rise = p.floorY - p.previousFloorY;
    const travel = Math.hypot(p.x - p.previousX, p.z - p.previousZ);
    // A normal stride cannot pop a whole riser, even on the tick that reaches the plaza.
    assert.ok(rise >= -1e-9 && rise <= travel * .65 + 1e-9);
    climbed += rise;
    const along = (p.x - place.center.x) * Math.sin(place.angle) + (p.z - place.center.z) * Math.cos(place.angle);
    const step = (along + subway.halfLength) / subwayTread;
    // Check the actual meshed treads at their flat portions, clear of the rounded nosing.
    if (along < -subway.halfLength - .08 || (step % 1 > .22 && step % 1 < .78)) {
      ray.ray.origin.set(p.x, 2, p.z);
      const [surface] = ray.intersectObjects([treads, floor], false);
      assert.ok(surface, 'the walker is supported by a modeled tread or the plaza floor');
      const shadowY = Math.max(-subway.steps, Math.floor(p.floorY / subwayWalkRisePerTread)) * subway.rise;
      assert.ok(Math.abs(surface.point.y - shadowY) < .025);
      assert.ok(Math.abs(surface.point.y - p.floorY) < subway.rise);
    }
  }
  assert.ok(climbed > 1);
  assert.equal(traffic.people[0].stairs, undefined);
  treads.material.dispose();
  world.dispose();
});

test('each campaign layout resolves its physical stations and opens at its camera in the game and editor', () => {
  const six = levelForCity(4, 2);
  assert.deepEqual(stationLayout(six).places.map(p => p.type), ['subway', 'bus', 'ambulance', 'local-train', 'ferry', 'train']);
  for (const level of [...levels, six]) {
    const layout = stationLayout(level);
    assert.ok(layout.openingView);
    assert.equal(layout.places.length, level.stations.length);
    const world = new World(readSettings(preferred));
    world.resize(390, 844, 844);
    const run = new LevelRun(level);
    world.startRun({ run, data: { stationCredit: level.stations.map(() => 0) }, away: { recordInput() {} },
      balloonOfferAmount: undefined, balloonOfferUntil: 0, admit() {}, tick() {} });
    assert.equal(world.camera.zoom, layout.openingView.zoom);
    const opening = world.camera.position.clone();
    world.previewLayout(layout);
    assert.equal(world.camera.zoom, layout.openingView.zoom);
    assert.deepEqual(world.camera.position, opening);
    world.dispose();
  }
});

test('station bindings can swap physical slots without changing economy indices or legacy levels', () => {
  const slots = [{depth: 5, side: 3, yaw: -25}, {depth: 6, side: -2, yaw: 30}];
  const def = levels[1];
  const stations = { a: { type: 'subway', slot: 1 }, b: { type: 'disc', slot: 0 } };
  const [first, second] = stationLayout(def, { slots, stations }).places;
  first.place(3); second.place(3);
  assert.equal(first.index, 0); assert.equal(first.type, 'subway'); assert.equal(first.right, false);
  assert.equal(second.index, 1); assert.equal(second.type, 'disc'); assert.equal(second.right, true);
  assert.ok(first.hit(first.center.x, first.center.z, .8));
  const shared = stationLayout({ ...def, id: 'another-level' });
  assert.deepEqual(shared.openingView, stationLayout(def).openingView);
  assert.equal(shared.places[0].type, 'subway');
  assert.throws(() => stationLayout({ ...def, layoutId: 'missing' }), /Unknown layout/);
  const legacy = stationLayout({ ...def, layoutId: undefined }).places;
  for (const p of legacy) { p.place(3); assert.deepEqual(p.center, stationCenter(p.index, 3)); }
  assert.throws(() => stationLayout(def, {slots, stations: {...stations, b: {...stations.b, slot: 1}}}));
});

test('the bus unloads credited walkers at four doors only while stopped, then backs out and returns', () => {
  const run = new LevelRun(levels[1]);
  const world = new World(readSettings(preferred));
  let paid = 0;
  world.startRun({ run, data: { stationCredit: [0, 0] }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {},
    admit(_x, _z, _fling, p) { if (p.station === 1) paid += p.weight; } });
  try {
    const vehicle = world.scene.getObjectByName('City bus')!;
    const stop = stationLayout(run.def).places[1];
    stop.place(world.gate.radius);
    const plaza = world.plaza!;
    for (let i = 0; i < 12 * 60; i++) world.update(tick);
    assert.equal(vehicle.visible, false);
    assert.equal(world.stationCredit()[1], 0);
    assert.ok(run.upgradeStation(1));
    const exits = new Set<number>();
    let visits = 0, previousVisible = false, reversed = false, previousX = vehicle.position.x;
    let previousPeople = new Set<object>();
    for (let i = 0; i < 48 * 60; i++) {
      world.crank(.2, tick);
      world.update(tick);
      if (i === 1) {
        assert.equal(world.stationCredit()[1], run.outingCount(1));
        assert.ok(plaza.dense!.people.some(p => p.station === 1), 'the opening bus unloads immediately');
      }
      if (!previousVisible && vehicle.visible) visits++;
      if (previousVisible && vehicle.visible && vehicle.position.x < previousX) reversed = true;
      const passengers = plaza.dense!.people.filter(p => p.station === 1 && p.path);
      for (const p of passengers) {
        if (previousPeople.has(p)) continue;
        assert.ok(vehicle.visible && vehicle.position.x === previousX, 'the bus stands still while people exit its doors');
        assert.equal(p.startY, 0);
        const door = stop.boardingExits!.findIndex(d => Math.hypot(p.startX - d.x, p.startZ - d.z) <= bus.doorWidth / 2);
        assert.ok(door >= 0, 'walkers emerge at a door');
        exits.add(door);
      }
      previousPeople = new Set(passengers);
      previousVisible = vehicle.visible;
      previousX = vehicle.position.x;
    }
    assert.equal(exits.size, 4);
    assert.ok(visits >= 2 && reversed);
    assert.ok(paid > 0, 'bus passengers reach the wheel and pay');
    close(paid + world.stationCredit()[1], (1 + Math.floor(48 / run.outingSeconds(1))) * run.outingCount(1));
  } finally { world.dispose(); }
});

test('launch staggers open stations, uses saved riders first and resumes the normal timetable', t => {
  const def = levels[3], snap = new LevelRun(def).snapshot();
  snap.stations = [20, 38, 12, 0];
  for (const restored of [false, true]) {
    const run = new LevelRun(def, snap);
    const batches = snap.stations.map((_, i) => run.outingCount(i));
    const queued = restored ? [2, 7, 3, 0] : [0, 0, 0, 0];
    const world = new World(readSettings(preferred));
    world.startRun({ run, data: { stationCredit: queued, plaza: { queued, slotRemainders: [0,0,0,0] } },
      away: { recordInput() {} }, balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {}, admit() {} }, 'startup');
    try {
      const crowd = world.plaza!.dense!, unload = crowd.unload.bind(crowd);
      const times: number[][] = [[], [], [], []];
      let elapsed = 0;
      t.mock.method(crowd, 'unload', (...args: Parameters<typeof unload>) => {
        const sent = unload(...args);
        for (let n = 0; n < sent; n++) times[args[0]].push(elapsed);
        return sent;
      });
      for (let frame = 1; frame <= 3 * 60; frame++) {
        elapsed = frame * tick;
        world.update(tick);
      }
      for (const [i, expected] of [0, .4, .8].entries()) {
        assert.ok(Math.abs(times[i][0] - expected) <= .15, `station ${i} first released at ${times[i][0]}`);
        if (i > 0 || restored) assert.equal(times[i].length, restored ? queued[i] : batches[i]);
      }
      assert.equal(times[3].length, 0);
      const firstBus = times[1].length;
      const period = run.outingSeconds(1);
      for (let frame = 3 * 60 + 1; frame <= (period + 2) * 60; frame++) {
        elapsed = frame * tick;
        world.update(tick);
      }
      assert.ok(times[1][firstBus] >= period && times[1][firstBus] < period + 2, 'next bus follows its regular clock');
    } finally { world.dispose(); }
  }
});

test('the level 38 campaign bus releases all 85 passengers in one burst, including after restore', t => {
  const def = levels[2];
  const snapshot = new LevelRun(def).snapshot();
  snapshot.stations = [1, 38, 0];
  for (const restored of [false, true]) {
    const run = new LevelRun(def, snapshot);
    assert.equal(run.outingCount(1), 85);
    assert.equal(run.outingSeconds(1), 10);
    const world = new World(readSettings(preferred));
    const queued = [0, restored ? 85 : 0, 0];
    world.startRun({ run, data: { stationCredit: queued, plaza: { queued, slotRemainders: [0,0,0] } },
      away: { recordInput() {} }, balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {}, admit() {} });
    try {
      const crowd = world.plaza!.dense!;
      let released = 0;
      const unload = crowd.unload.bind(crowd);
      t.mock.method(crowd, 'unload', (...args: Parameters<typeof unload>) => {
        const sent = unload(...args);
        if (args[0] === 1) released += sent;
        return sent;
      });
      let first = -1, last = -1, clear = -1;
      for (let frame = 0; frame < (run.outingSeconds(1) + 5) * 60; frame++) {
        world.update(tick);
        if (released > 0 && first < 0) first = frame;
        if (released === 85 && last < 0) last = frame;
        if (last >= 0 && crowd.emerging[1].length === 0) { clear = frame; break; }
      }
      assert.ok(first >= 0 && last > first && clear >= last, 'the entire bus load reached the pavement');
      assert.ok(Math.abs((last - first) * tick - 1.15) <= tick, 'the bus uses the reference release window');
      assert.ok((clear - first) * tick < 2, 'the last passenger clears the vehicle within two seconds');
    } finally { world.dispose(); }
  }
});

test('a full legacy bus empties through four doors onto the plaza and around both ends', () => {
  const airport = preCampaignLevels[6];
  const snapshot = new LevelRun(airport).snapshot();
  snapshot.stations[1] = 223; // A 40-passenger bus exercises both exits.
  const run = new LevelRun(airport, snapshot);
  assert.equal(run.outingCount(1), 40);
  const world = new World(readSettings(preferred));
  world.startRun({ run, data: { stationCredit: airport.stations.map((_, i) => i === 1 ? 40 : 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {}, admit() {} });
  try {
    const plaza = world.plaza!;
    const stop = stationLayout(run.def).places[1];
    stop.place(world.gate.radius);
    const ends = new Set<number>();
    let first = -1, last = -1, cleared = 0;
    for (let i = 0; i < 16 * 60 && cleared < 40; i++) {
      world.update(tick);
      const riders = plaza.people.filter(p => p.station === 1);
      const released = plaza.releasedAt(1);
      if (!released) continue;
      if (first < 0) first = i;
      if (released === 40 && last < 0) last = i;
      cleared = released;
      for (const p of riders) {
        if (p.boardingPath) {
          const end = p.boardingPath.v3;
          const along = (end.x - stop.center.x) * Math.cos(stop.angle) - (end.z - stop.center.z) * Math.sin(stop.angle);
          const across = (end.x - stop.center.x) * Math.sin(stop.angle) + (end.z - stop.center.z) * Math.cos(stop.angle);
          if (Math.abs(along - bus.parkedX) > bus.length / 2) ends.add(Math.sign(along - bus.parkedX));
          else assert.ok(across < -bus.halfTrack);
          cleared--;
        }
      }
      if (cleared === 40) assert.ok((i - first) * tick < 1.95);
    }
    assert.equal(cleared, 40);
    assert.equal(ends.size, 2);
    assert.ok(last >= first && Math.abs((last - first) * tick - 1.15) <= tick);
  } finally { world.dispose(); }
});

test('buying Walking pace speeds up a passenger already climbing the subway stairs', () => {
  const run = new LevelRun(levels[6]), { places } = stationLayout(run.def);
  const plaza = new PlazaQueue(run, places);
  for (const place of places) place.place(plaza.radius);
  assert.equal(plaza.unload(0, 1), 1);
  const [person] = plaza.people;
  plaza.advance(tick);
  const before = person.speed, phase = person.phase;
  assert.ok(before > 0);
  assert.equal(run.upgradeStation(1), true);
  assert.equal(run.buyUpgrade('walk-1'), true);
  plaza.advance(tick);
  close(person.speed, before * run.walkSpeed);
  close((person.phase - phase + 2 * Math.PI) % (2 * Math.PI), person.speed * 4.8 * tick);
});

test('all ten Metro Airport stations share walkable standing room around both flanks of the wheel', () => {
  const airport = preCampaignLevels[6], state = new LevelRun(airport).snapshot();
  state.stations.fill(airport.maxStationLevel);
  state.upgrades = airport.upgrades.map(upgrade => upgrade.id);
  const run = new LevelRun(airport, state), { places } = stationLayout(airport);
  const queue = new PlazaQueue(run, places);
  queue.radius = radiusAt(airport.door.size.length, readSettings(preferred).radius);
  for (const place of places) place.place(queue.radius);
  const loads = places.map((_, i) => queue.unload(i, run.outingCount(i)));
  assert.ok(loads.every(n => n > 0));
  for (let frame = 0; queue.people.length && frame < 120 * 60; frame++) queue.advance(tick);
  assert.deepEqual(places.map((_, i) => queue.queuedAt(i)), loads);

  const { standing } = queue, point = new Vector3();
  const cos = Math.cos(standing.wallAngle), sin = Math.sin(standing.wallAngle);
  const left = new Set<number>(), right = new Set<number>();
  let leftCount = 0, rightCount = 0;
  for (const spot of standing.occupied) {
    standing.point(spot, queue.radius, point);
    const { x, z } = point, radius = Math.hypot(x, z);
    assert.ok(radius > queue.radius && z * cos - x * sin > standing.wallOffset * cos);
    assert.ok(!places.some(place => place.hit(x, z, .2)), 'waiting people stay clear of station footprints');
    const lateral = x * cos + z * sin;
    if (lateral < -.7 * radius) { leftCount++; left.add(spot.station); }
    if (lateral > .7 * radius) { rightCount++; right.add(spot.station); }
  }
  const total = standing.occupied.length;
  const near = standing.occupied.filter(spot => spot.distance - spot.radiusAtBirth < 4).length;
  assert.ok(near > 0 && near < total);
  assert.equal(queue.nearbyWalkers, near, 'only the nearby part of the standing crowd presses the entrance');
  assert.ok(leftCount > total * .1 && rightCount > total * .1, 'both sides fill beyond 45 degrees from the centre');
  assert.ok(left.size > 1 && right.size > 1, 'passengers from multiple stations mix along each flank');
});

test('the first Metro Airport passengers enter an available wheel directly from their stations', () => {
  const airport = preCampaignLevels[6], state = new LevelRun(airport).snapshot();
  state.stations.fill(airport.maxStationLevel);
  state.upgrades = airport.upgrades.map(upgrade => upgrade.id);
  state.door = { gear: 9, flywheel: 5, motor: 7, size: 6, blade: 4 };
  const run = new LevelRun(airport, state), world = new World(readSettings(preferred));
  world.startRun({ run, data: { stationCredit: state.stations.map(() => 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {}, admit() {} });
  try {
    const plaza = world.plaza!, { traffic } = (world as unknown as { crowd: Crowd }).crowd;
    const wheelOccupied = () => traffic.people.some(p => p.weight > 0 && p.station >= 0);
    let sawDirect = false;
    for (let frame = 0; !wheelOccupied() && frame < 15 * 60; frame++) {
      world.update(tick);
      if (plaza.people.some(p => p.headingToMouth)) sawDirect = true;
      assert.equal(plaza.standing.occupied.length, 0, 'the empty wheel receives people before an unrelated waiting crowd forms');
    }
    assert.ok(sawDirect && wheelOccupied(), 'the first stream reaches the wheel opening');
    for (let frame = 0; frame < 5 * 60 && !traffic.people.some(p => p.weight > 0 && p.state === 'drum'); frame++) world.update(tick);
    assert.ok(traffic.people.some(p => p.weight > 0 && p.state === 'drum'), 'the riders move inside the wheel');
  } finally { world.dispose(); }
});

test('a full plaza leaves excess passengers at the station and carries partial wheel slots across a reload', () => {
  const airport = preCampaignLevels[6], state = new LevelRun(airport).snapshot();
  state.stations[0] = 40; // Seven Subway passengers across 28 slots with both fare upgrades.
  state.upgrades = ['a-walkers-2-0', 'a-walkers-2-2'];
  const run = new LevelRun(airport, state), { places } = stationLayout(airport);
  for (const place of places) place.place(3);
  const limit = Math.floor(run.crowdSeconds * run.walkersPerSecond(0));
  const queue = new PlazaQueue(run, places);
  assert.equal(queue.unload(0, limit - 1), limit - 1);
  for (let frame = 0; frame < 60 * 60 && queue.people.length; frame++) queue.advance(tick);
  assert.equal(queue.queuedAt(0), limit - 1);
  assert.equal(queue.unload(0, 7), 1);
  assert.equal(queue.unload(0, 6), 0);
  assert.equal(queue.people.length, 1);
  assert.equal(queue.releasedAt(0), limit);
  assert.equal(queue.snapshot().queued[0], limit);
  for (let frame = 0; frame < 60 * 60 && queue.people.length; frame++) queue.advance(tick);
  assert.equal(queue.people.length, 0);
  assert.equal(queue.queuedAt(0), limit);

  assert.equal(run.passengersPerSlot(0), .25);
  const weights: number[] = [];
  const enter = (_i: number, weight: number) => { weights.push(weight); };
  queue.feedWheel(3, enter);
  assert.deepEqual(weights, [0, 0, 0]);
  const saved = queue.snapshot();
  assert.equal(saved.slotRemainders[0], .75);
  queue.feedWheel(0, enter);
  assert.ok(queue.people.some(p => p.headingToMouth && !p.atOpening), 'waiting people step forward while the slot is occupied');
  assert.deepEqual(weights, [0, 0, 0]);
  const midWalk = queue.snapshot();
  assert.deepEqual(midWalk, saved, 'all the heads and three spent spacer slots survive a save during the final walk');
  const restored = new PlazaQueue(run, places, midWalk);
  assert.deepEqual(restored.snapshot(), saved);
  assert.equal(restored.people.length, 0);
  assert.equal(restored.queuedAt(0), 0);
  restored.feedWheel(1, enter);
  assert.deepEqual(weights, [0, 0, 0]);

  let sawReturn = false;
  for (let frame = 0; frame < 120 * 60 && !restored.people.some(p => p.atOpening); frame++) {
    restored.advance(tick);
    if (!sawReturn && restored.travellingAt(0) > 0) {
      assert.ok(restored.travellingAt(0) < limit, 'saved people walk in gradually');
      sawReturn = true;
    }
  }
  assert.ok(sawReturn && restored.people.some(p => p.atOpening), 'the first returning passenger reaches the clear opening');
  assert.deepEqual(restored.snapshot(), saved);
  for (let frame = 0; frame < 30 * 60 && !weights.includes(1); frame++) {
    restored.advance(tick);
    restored.feedWheel(1, enter);
  }
  assert.deepEqual(weights, [0, 0, 0, 1]);
  assert.equal(restored.snapshot().queued[0], limit - 1);
  assert.equal(restored.snapshot().slotRemainders[0], 0);
});

test('a wheel slot takes the first complete group at its mouth while more people walk from their waiting spots', () => {
  const airport = preCampaignLevels[6], jet = 8, state = new LevelRun(airport).snapshot();
  state.stations[jet] = airport.maxStationLevel;
  state.upgrades = airport.upgrades.map(upgrade => upgrade.id);
  const run = new LevelRun(airport, state), { places } = stationLayout(airport);
  const queue = new PlazaQueue(run, places);
  for (const place of places) place.place(queue.radius);
  const group = Math.floor(run.passengersPerSlot(jet));
  assert.equal(group, 10);
  assert.equal(queue.unload(jet, group * 2), group * 2);
  for (let frame = 0; queue.people.length && frame < 120 * 60; frame++) queue.advance(tick);
  assert.equal(queue.queuedAt(jet), group * 2);
  const spots = queue.standing.occupied.map(spot => queue.standing.point(spot, queue.radius, new Vector3()));
  const arrivals: number[] = [];
  const enter = (station: number, heads: number, _x: number, _z: number, members: readonly { x: number; z: number }[]) => {
    assert.equal(station, jet);
    assert.equal(members.length, heads);
    for (const { x, z } of members) {
      assert.ok(Math.abs(Math.atan2(z, x) - ENTRY_ANGLE) < queue.entryHalfGap, 'each person enters through the opening');
      assert.ok(Math.abs(Math.hypot(x, z) - queue.radius) < .5, 'each handoff starts at the rim');
    }
    arrivals.push(heads);
  };
  const started = new Set<object>();
  for (let frame = 0; queue.queuedAt(jet) && frame < 60; frame++) {
    queue.advance(tick);
    queue.feedWheel(0, enter);
    for (const p of queue.people) {
      if (started.has(p)) continue;
      assert.ok(spots.some(s => s.x === p.x && s.z === p.z), 'the final walk starts at the actual waiting spot');
      started.add(p);
    }
  }
  assert.deepEqual(arrivals, []);
  assert.equal(started.size, group * 2);
  for (let frame = 0; queue.people.filter(p => p.atOpening).length < group && frame < 60 * 60; frame++) {
    queue.advance(tick);
    for (const person of queue.people) {
      assert.ok(Math.hypot(person.x - person.previousX, person.z - person.previousZ) < .25, 'the final walk has no visible jump');
    }
    queue.feedWheel(0, enter);
  }
  assert.ok(queue.people.some(p => !p.atOpening), 'the next compartment opens while other people are still walking');
  queue.feedWheel(1, enter);
  assert.deepEqual(arrivals, [group]);
  assert.equal(queue.held, group);
  for (let frame = 0; queue.held && frame < 60 * 60; frame++) {
    queue.advance(tick);
    queue.feedWheel(1, enter);
  }
  assert.equal(arrivals.reduce((total, n) => total + n, 0), group * 2);
  assert.ok(arrivals.every(n => n > 0 && n <= group));
  assert.equal(queue.held, 0);
});

test('the full Jumbo unloads into the plaza when the wheel has no room, and a reload conserves its passengers', t => {
  const def = preCampaignLevels[6], jet = 8;
  const state = new LevelRun(def).snapshot();
  state.stations[jet] = def.maxStationLevel;
  state.upgrades = def.upgrades.map(upgrade => upgrade.id);
  state.door = { gear: 9, flywheel: 5, motor: 7, size: 6, blade: 4 };
  const run = new LevelRun(def, state);
  const empty = def.stations.map(() => 0);
  const weights: number[] = [];
  function start(data: WorldSession['data']) {
    const world = new World(readSettings(preferred));
    world.startRun({ run, data, away: { recordInput() {} }, balloonOfferAmount: undefined,
      balloonOfferUntil: 0, tick() {}, admit(_x, _z, _fling, p) { if (p.station === jet) weights.push(p.weight); } });
    return world;
  }
  const world = start({ stationCredit: empty });
  let restored: World | undefined;
  try {
    t.mock.method((world as unknown as { crowd: Crowd }).crowd, 'room', () => 0);
    const departures = world.plaza!;
    let frames = 0;
    const load = run.outingCount(jet);
    // Allow a full trip to arrive and unload before the following trip finishes.
    const unloadDeadline = Math.ceil(2 * run.outingSeconds(jet) / tick);
    while (frames < unloadDeadline && departures.releasedAt(jet) < load) { world.update(tick); frames++; }
    assert.equal(departures.releasedAt(jet), load);
    assert.equal(departures.travellingAt(jet), load);
    assert.equal(weights.length, 0);
    const plane = departures.places[jet], used = new Set<number>();
    for (const p of departures.people) {
      if (p.station !== jet || !p.boardingPath) continue;
      // The eleven lane offsets at a single door still count as one exit.
      const start = p.boardingPath.v0;
      const door = plane.boardingExits!.findIndex(exit => Math.hypot(start.x - exit.x, start.z - exit.z) < .4);
      assert.ok(door >= 0);
      used.add(door);
    }
    assert.ok(used.size >= 2, 'the full Jumbo uses multiple exits');

    // Save while people are still visibly leaving the plane. Every unpaid traveller must survive exactly once.
    const credit = world.stationCredit(), plaza = world.plazaSnapshot();
    close(credit[jet], frames * tick * run.walkersPerSecond(jet));
    restored = start({ stationCredit: credit, plaza });
    assert.deepEqual(restored.plazaSnapshot(), plaza);
    close(restored.stationCredit()[jet], credit[jet]);
    assert.equal(restored.plaza!.people.length, 0);
    assert.deepEqual(def.stations.map((_, i) => restored!.plaza!.queuedAt(i)), empty);
    // Follow just the saved load through the wheel so new trips cannot mask lost passengers.
    t.mock.method(restored.stations!, 'tick', () => {});
    restored.update(tick);
    assert.equal(restored.plaza!.travellingAt(jet), 0);
    assert.equal(restored.plaza!.queuedAt(jet), 0);
    for (let frame = 1; frame < 120 / tick; frame++) restored.update(tick);
    const paid = weights.reduce((n, group) => n + group, 0);
    assert.equal(paid, load, 'every passenger from the saved plane was paid exactly once');
    const maxParty = Math.ceil(run.passengersPerSlot(jet));
    assert.ok(weights.every(group => Number.isInteger(group) && group > 0 && group <= maxParty));
    close(paid + restored.stationCredit()[jet], credit[jet]);
  } finally { restored?.dispose(); world.dispose(); }
});

test('saving a partly boarded Jumbo group preserves all unpaid heads until the last passenger exits', t => {
  const airport = preCampaignLevels[6], jet = 8, state = new LevelRun(airport).snapshot();
  state.stations[jet] = airport.maxStationLevel;
  state.upgrades = airport.upgrades.map(upgrade => upgrade.id);
  state.door = { gear: 9, flywheel: 5, motor: 7, size: 6, blade: 4 };
  const run = new LevelRun(airport, state);
  const group = Math.floor(run.passengersPerSlot(jet));
  const empty = state.stations.map(() => 0), queued = [...empty], slotRemainders = [...empty];
  queued[jet] = group;
  slotRemainders[jet] = .75; // Spending 10.125 again on restore would demand an eleventh passenger.
  function start(data: WorldSession['data']) {
    const world = new World(readSettings(preferred)), payments: number[] = [];
    const { traffic } = (world as unknown as { crowd: Crowd }).crowd;
    world.startRun({ run, data, away: { recordInput() {} }, balloonOfferAmount: undefined, balloonOfferUntil: 0,
      tick() {}, admit(_x, _z, _fling, p) {
        assert.equal(p.station, jet);
        assert.ok(!traffic.wheelPassengers.people.some(rider => rider.state === 'riding' || rider.state === 'mouth'),
          'the group is paid after its last person has crossed the wheel');
        payments.push(p.weight);
      } });
    t.mock.method(world.stations!, 'tick', () => {}); // Isolate this one party from new station production.
    return { world, payments, traffic };
  }
  const original = start({ stationCredit: queued, plaza: { queued, slotRemainders } });
  let restored: ReturnType<typeof start> | undefined;
  try {
    // Close the door until this whole party is present. On a clear approach
    // separated arrivals are now free to board in smaller groups.
    const crowd = (original.world as unknown as { crowd: Crowd }).crowd;
    const closed = t.mock.method(crowd, 'room', () => 0);
    for (let frame = 0; frame < 60 * 60 && original.world.plaza!.people.filter(p => p.atOpening).length < group; frame++) {
      original.world.update(tick);
    }
    assert.equal(original.world.plaza!.people.filter(p => p.atOpening).length, group);
    closed.mock.restore();
    for (let frame = 0; frame < 60 * 60 && !original.traffic.wheelPassengers.people.some(p => p.state === 'riding'); frame++) {
      original.world.update(tick);
    }
    assert.ok(original.traffic.wheelPassengers.people.some(p => p.state === 'riding'), 'the snapshot catches real people in the drum');
    assert.deepEqual(original.payments, []);
    const credit = original.world.stationCredit(), plaza = original.world.plazaSnapshot();
    assert.deepEqual(credit, queued);
    assert.deepEqual(plaza.queued, queued);
    restored = start({ stationCredit: credit, plaza });
    assert.deepEqual(restored.world.plazaSnapshot(), plaza);
    for (const game of [original, restored]) {
      for (let frame = 0; !game.payments.length && frame < 120 * 60; frame++) game.world.update(tick);
      assert.deepEqual(game.payments, [group]);
      assert.deepEqual(game.world.stationCredit(), empty);
    }
  } finally { restored?.world.dispose(); original.world.dispose(); }
});

test('campaign layouts unlock the approved transports in order with their own station colours', () => {
  const types = ['subway', 'bus', 'ambulance', 'local-train', 'ferry', 'train', 'helipad', 'twin-prop', 'jumbo', 'zeppelin'];
  const palettes = [0, 1, 7, 8, 2, 3, 4, 5, 6, 9];
  const counts = [1, 2, 3, 4, 5, 7, 10];
  assert.deepEqual(levels.slice(0, 7).map(level => level.stations.length), counts);
  counts.forEach((count, i) => {
    const { places } = stationLayout(levels[i]);
    assert.deepEqual(places.map(place => place.type), types.slice(0, count));
    assert.deepEqual(places.map(place => place.palette), palettes.slice(0, count));
  });
});

test('the ferry docks from the right, disembarks onto the quay and returns on a near-horizontal canal', () => {
  const run = new LevelRun(preCampaignLevels[4]);
  const station = stationLayout(run.def).places.find(p => p.type === 'ferry')!;
  const index = station.index;
  const world = new World(readSettings(preferred));
  let admitted = 0;
  world.startRun({ run, data: { stationCredit: run.def.stations.map(() => 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {},
    admit(_x, _z, _fling, p) { if (p.station === index) admitted += p.weight; } });
  try {
    const boat = world.scene.getObjectByName('Passenger ferry')!;
    const plaza = world.plaza!;
    const slip = station;
    const heading = new Vector3(Math.cos(slip.angle), 0, -Math.sin(slip.angle))
      .transformDirection(world.camera.matrixWorldInverse);
    assert.ok(heading.x > 0 && heading.y > 0 && heading.y < heading.x * .30);
    assert.equal(slip.type, 'ferry');
    for (let i = 0; i < 6 * 60; i++) world.update(tick);
    assert.equal(boat.visible, false);
    for (let i = 1; i <= index; i++) run.upgradeStation(i);
    let arrivals = 0, approachedFromRight = false, departedRight = false, crossedPlank = false;
    const rate = run.walkersPerSecond(index);
    const platformLimit = Math.max(run.outingCount(index), run.crowdSeconds * rate);
    let blockedProduction = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const x = boat.position.x, visible = boat.visible;
      world.crank(.2, tick);
      const held = world.stations!.heldAt(index);
      world.update(tick);
      if (world.stations!.heldAt(index) === platformLimit) {
        blockedProduction += Math.max(0, rate * tick - (platformLimit - held));
      }
      if (!visible && boat.visible) arrivals++;
      if (visible && boat.visible) {
        if (boat.position.x < x) approachedFromRight = true;
        if (boat.position.x > x) departedRight = true;
      }
      for (const p of plaza.people) {
        if (p.station !== index) continue;
        if (p.boardingPath) {
          assert.ok(p.floorY <= p.previousFloorY && p.floorY >= 0);
          if (p.floorY > .20 && p.floorY < .37) crossedPlank = true;
        } else assert.equal(p.floorY, 0);
      }
    }
    assert.ok(arrivals >= 2 && approachedFromRight && departedRight && crossedPlank);
    assert.ok(admitted > 0);
    assert.ok(blockedProduction > 0);
    close(admitted + world.stationCredit()[index], 60 * rate - blockedProduction);
  } finally { world.dispose(); }
});

test('commuter service releases passengers through the open sliding doors and returns to the tunnel', () => {
  const run = new LevelRun(preCampaignLevels[5]);
  const station = stationLayout(run.def).places.find(p => p.type === 'train')!;
  const index = station.index;
  const world = new World(readSettings(preferred));
  let admitted = 0;
  world.startRun({ run, data: { stationCredit: run.def.stations.map((_, i) => i === index ? 20 : 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {},
    admit(_x, _z, _fling, p) { if (p.station === index) admitted += p.weight; } });
  try {
    const car = world.scene.getObjectByName('Shinkansen')!;
    const plaza = world.plaza!;
    assert.equal(car.visible, false);
    for (let i = 1; i <= index; i++) run.upgradeStation(i);
    let emerged = false, returned = false, released = 0;
    const riders = new Set<object>();
    for (let i = 0; i < 30 * 60; i++) {
      const oldX = car.position.x, wasVisible = car.visible;
      world.crank(.2, tick);
      world.update(tick);
      if (wasVisible && car.visible && car.position.x > oldX) emerged = true;
      if (wasVisible && !car.visible && emerged) returned = true;
      for (const p of plaza.people) {
        if (p.station !== index || !p.boardingPath || riders.has(p)) continue;
        riders.add(p);
        released++;
        assert.equal(car.position.x, 0);
        assert.ok(car.children[2].position.x - car.children[1].position.x > 1);
      }
    }
    assert.ok(emerged && returned && released >= 4 && admitted > 0);
    close(admitted + world.stationCredit()[index], 20 + 30 * run.walkersPerSecond(index));
  } finally { world.dispose(); }
});

test('helipad waits for touchdown to release its saved passengers and lifts off after unloading', () => {
  const run = new LevelRun(preCampaignLevels[5]);
  const station = stationLayout(run.def).places.find(p => p.type === 'helipad')!;
  const index = station.index;
  const world = new World(readSettings(preferred));
  let admitted = 0;
  world.startRun({ run, data: { stationCredit: run.def.stations.map((_, i) => i === index ? 12 : 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {},
    admit(_x, _z, _fling, p) { if (p.station === index) admitted += p.weight; } });
  try {
    const aircraft = world.scene.getObjectByName('Rescue helicopter')!;
    const plaza = world.plaza!;
    const pad = station;
    pad.place(world.gate.radius);
    assert.equal(aircraft.visible, false);
    for (let i = 1; i <= index; i++) run.upgradeStation(i);
    let airborne = false, crossedPad = false, departed = false;
    const rate = run.walkersPerSecond(index);
    const platformLimit = Math.max(run.outingCount(index), run.crowdSeconds * rate);
    let blockedProduction = 0;
    for (let i = 0; i < 60 * 60; i++) {
      world.crank(.2, tick);
      const held = world.stations!.heldAt(index);
      world.update(tick);
      if (world.stations!.heldAt(index) === platformLimit) {
        blockedProduction += Math.max(0, rate * tick - (platformLimit - held));
      }
      if (aircraft.visible && aircraft.position.y > helipad.height + 1) {
        airborne = true;
        if (crossedPad) departed = true;
      }
      for (const p of plaza.people) {
        if (p.station !== index || !p.boardingPath) continue;
        assert.equal(aircraft.position.y, helipad.height);
        const across = (p.x - pad.center.x) * Math.cos(pad.angle) - (p.z - pad.center.z) * Math.sin(pad.angle);
        if (across < -.86 && Math.hypot(p.x-pad.center.x, p.z-pad.center.z) < helipad.radius - .10) {
          close(p.floorY, helipad.height);
          crossedPad = true;
        }
      }
    }
    assert.ok(airborne && crossedPad && departed && admitted > 0);
    assert.ok(blockedProduction > 0);
    close(admitted + world.stationCredit()[index], 12 + 60 * rate - blockedProduction);
  } finally { world.dispose(); }
});

test('Stage 0 unloads the caught ship before launching it on a booster on successive flights', () => {
  const layout = stationLayout({ id:'flight-preview', layoutId:'stage-zero', stations:[{id:'a'}] });
  const world = new World(readSettings(preferred));
  try {
    world.previewLayout(layout,true);
    const flight = world.scene.getObjectByName('Starship flight')!;
    const ship = flight.getObjectByName('Returning Starship')!;
    const booster = flight.getObjectByName('Super Heavy booster')!;
    const exhaust = flight.getObjectByName('Engine plume')!;
    const traffic = (world as unknown as { crowd: { traffic: DoorTraffic } }).crowd.traffic;
    let flights = 0, passengers = 0, launched = false;
    for (let frame = 0; frame < 40 * 60 && flights < 2; frame++) {
      const previousCount = traffic.people.length, wasVisible = flight.visible;
      world.update(tick);
      world.tickLayoutPreview(tick);
      if (!wasVisible && flight.visible) {
        assert.equal(booster.visible,false);
        assert.equal(exhaust.visible,true);
      }
      if (traffic.people.length > previousCount) {
        assert.equal(booster.visible,false);
        assert.equal(exhaust.visible,false);
        assert.ok(ship.position.y < 1);
        passengers += traffic.people.length - previousCount;
      }
      if (flight.visible && booster.visible && booster.position.y > 3) {
        assert.equal(exhaust.visible,true);
        assert.equal(passengers,6);
        close(ship.position.y - booster.position.y,starship.boosterHeight);
        launched = true;
      }
      if (wasVisible && !flight.visible) {
        assert.ok(launched);
        flights++;
        passengers = 0;
        launched = false;
      }
    }
    assert.equal(flights,2);
  } finally { world.dispose(); }
});
