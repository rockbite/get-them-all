import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { CampaignService, campaignWorkerRole } from '../../src/game/economy/CampaignService';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { Gate } from '../../src/game/Gate';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { PlazaQueue } from '../../src/game/stations/PlazaQueue';
import { stationLayout } from '../../src/game/stations/StationLayout';
import type { ReferenceServiceDef, UpgradeDef } from '../../src/game/economy/types';

const counter: ReferenceServiceDef = {
  restaurant: 'MixedCounter', workerAreas: [0, 2], stationAreas: [0, 2, 2], stationSlots: [2, 2, 3],
  slotUnlockRanks: [1, 10, 50], customerSlots: 7, driveThru: false,
};
const row = (effect: Partial<UpgradeDef>): UpgradeDef => ({ id: 'test', price: new BigNumber(), ...effect });

test('separate front and preparation crews share their own staff across available native positions', () => {
  const service = new CampaignService(counter, [50, 50, 50]);
  service.reset();
  service.apply(row({ tableSeats: 4 }));
  service.apply(row({ crew: 3, workerArea: 0 }));
  service.refresh();
  assert.equal(service.party, 5);
  assert.equal(service.frontCrew, 4);
  assert.equal(service.slotsAt(1, 50), .5);
  assert.equal(service.slotsAt(2, 50), .5);
  service.apply(row({ crew: 3, workerArea: 2 }));
  service.refresh();
  assert.equal(service.slotsAt(1, 1), 1);
  assert.equal(service.slotsAt(1, 9), 1);
  assert.equal(service.slotsAt(1, 10), 1 + 1 / 3);
  assert.equal(service.slotsAt(2, 50), 1 + 1 / 3);
  service.apply(row({ customers: 8 }));
  assert.equal(service.party, 7);
  service.apply(row({ walkSpeedIncrease: .25, workerArea: 2 }));
  service.apply(row({ walkSpeedIncrease: .25, workerArea: 2 }));
  assert.equal(service.frontPace, 1);
  assert.deepEqual([0, 1, 2].map(i => service.routePace(i)), [1, 1.5, 1.5]);
  service.apply(row({ walkSpeedIncrease: .25, workerArea: 0 }));
  assert.equal(service.frontPace, 1.25);
  assert.equal(service.routePace(1), 1.5);
  assert.equal(campaignWorkerRole(counter, 0), 'front-and-route');
  assert.equal(campaignWorkerRole(counter, 2), 'route');
});

test('drive-through vehicles create multi-item orders and use their own vehicle count', () => {
  const def = { ...counter, driveThru: true, customerSlots: 0, stationAreas: [2, 2, 2] };
  assert.equal(campaignWorkerRole(def, 0), 'front');
  const service = new CampaignService(def, [10, 10, 10]);
  service.reset();
  service.apply(row({ crew: 8, workerArea: 0 }));
  service.apply(row({ crew: 8, workerArea: 2 }));
  service.refresh();
  assert.equal(service.party, 1);
  assert.equal(service.slotsAt(1, 10), 2.5 / 3);
  service.apply(row({ cars: 1 }));
  service.refresh();
  assert.equal(service.party, 2);
  assert.equal(service.slotsAt(1, 10), 1 + 2 / 3);
});

test('mixed drive-throughs serve cars and seated pedestrians concurrently', () => {
  const service = new CampaignService({ ...counter, driveThru: true, stationAreas: [2, 2, 2] }, [50, 50, 50]);
  service.reset();
  service.apply(row({ crew: 12, workerArea: 0 }));
  service.apply(row({ crew: 12, workerArea: 2 }));
  service.refresh();
  assert.equal(service.party, 1);
  assert.equal(service.slotsAt(1, 50), 1 / 3);
  service.apply(row({ tableSeats: 2 }));
  service.refresh();
  assert.equal(service.party, 3);
  assert.equal(service.slotsAt(1, 50), 1);
  service.apply(row({ cars: 1 }));
  service.refresh();
  assert.equal(service.party, 4);
  assert.equal(service.slotsAt(2, 50), 1 + 2.5 / 3);
});

test('gear and ballast purchases improve only the wheel and restore from existing receipt IDs', () => {
  const def = levels[2], state = new LevelRun(def).snapshot();
  state.stations.fill(10);
  const run = new LevelRun(def, state);
  const trips = () => def.stations.map((_, i) => [run.outingCount(i), run.outingSeconds(i), run.stationValue(i).toSaveString()]);
  const original = trips();
  const motor = run.motorMultiplier;
  assert(run.buyUpgrade('commuter-pairs'));
  assert(run.wheelParts.gear > 1);
  assert(run.buyUpgrade('motor-tune-up'));
  assert(run.wheelParts.coast > 0);
  assert.equal(run.motorMultiplier, motor);
  assert.deepEqual(trips(), original);
  assert.deepEqual(new LevelRun(def, run.snapshot()).wheelParts, run.wheelParts);
});

test('a front-area pace purchase leaves a rider on the kitchen-area stairs alone until that crew buys pace', () => {
  const run = new LevelRun(levels[4]);
  const service = run.def.referenceService!;
  const front = run.def.upgrades.find(u => u.walkSpeedIncrease && u.workerArea === service.workerAreas[0])!;
  const route = run.def.upgrades.find(u => u.walkSpeedIncrease && u.workerArea === service.stationAreas[0])!;
  assert.notEqual(front.id, route.id);
  const { places } = stationLayout(run.def);
  const plaza = new PlazaQueue(run, places);
  for (const place of places) place.place(plaza.radius);
  assert.equal(plaza.unload(0, 1), 1);
  const rider = plaza.people[0], dt = 1 / 60;
  plaza.advance(dt);
  const start = rider.walkTime;
  assert(run.buyUpgrade(front.id));
  plaza.advance(dt);
  assert(Math.abs(rider.walkTime - start - dt) < 1e-12);
  assert(run.buyUpgrade(route.id));
  const afterFrontPurchase = rider.walkTime;
  plaza.advance(dt);
  assert(Math.abs(rider.walkTime - afterFrontPurchase - dt * (1 + route.walkSpeedIncrease!)) < 1e-12);
});

test('direct regional and global fare increases compound for active, balloon and offline production after reload', () => {
  const def = levels[2];
  const local = def.upgrades.find(u => u.station === 'a' && u.value)!;
  const global = def.upgrades.find(u => !u.station && u.value)!;
  const cook = def.upgrades.find(u => u.station === 'a' && u.cookSpeedIncrease)!;
  const run = new LevelRun(def);
  const active = run.productionPerSecond(new BigNumber());
  const offline = run.offlineProductionPerSecond(new BigNumber());
  assert(run.buyUpgrade(local.id));
  assert(run.buyUpgrade(global.id));
  const multiplier = local.value! * global.value!;
  assert.equal(run.productionPerSecond(new BigNumber()).compareTo(active.mul(multiplier)), 0);
  assert.equal(run.offlineProductionPerSecond(new BigNumber()).compareTo(offline.mul(multiplier)), 0);
  assert(run.buyUpgrade(cook.id));
  const restored = new LevelRun(def, run.snapshot());
  assert.equal(restored.offlineProductionPerSecond(new BigNumber()).compareTo(offline), 0);
  assert.equal(restored.productionPerSecond(new BigNumber()).compareTo(run.productionPerSecond(new BigNumber())), 0);
  assert.equal(restored.outingSeconds(0), def.stations[0].interval / (1 + cook.cookSpeedIncrease!));
});

test('tutorial cook speed and locked-route shop purchases apply to the matching service', () => {
  const tutorial = new LevelRun(levels[0]);
  const cook = tutorial.def.upgrades.find(u => u.cookSpeedIncrease)!;
  const seconds = tutorial.outingSeconds(0);
  assert(tutorial.buyUpgrade(cook.id));
  assert.equal(tutorial.outingSeconds(0), seconds / (1 + cook.cookSpeedIncrease!));
  const run = new LevelRun(levels[2]);
  const later = run.def.upgrades.find(u => u.station === 'c' && u.value)!;
  assert(run.nextUpgrades(50).includes(later));
  assert(run.buyUpgrade(later.id));
  assert.equal(run.stationLevels[2], 0);
  run.upgradeStation(2);
  const other = new LevelRun(levels[2]);
  other.upgradeStation(2);
  assert.equal(run.stationValue(2).compareTo(new BigNumber().set(other.stationValue(2)).mul(later.value!)), 0);
});

test('one swipe turns farther with gearing, and ballast carries the hand-powered door after release', () => {
  const run = new LevelRun(levels[0]);
  const gate = new Gate();
  const settings = readSettings(preferred);
  const dt = 1 / 60;
  gate.apply(settings);
  function swipe() {
    gate.setUpgrades(run.door, settings, true, 1, undefined, run.wheelParts);
    gate.crank(.5, dt);
    gate.update(dt, 0);
    const turned = gate.angle - gate.previousAngle;
    gate.update(dt, 0);
    return { turned, released: gate.angularSpeed };
  }
  const stock = swipe();
  assert.equal(stock.released, 0);
  assert(run.buyUpgrade('bring-a-friend'));
  const geared = swipe();
  assert(Math.abs(geared.turned / stock.turned - 1.03) < 1e-10);
  assert.equal(geared.released, 0);
  assert(run.buyUpgrade('motor-tune-up'));
  const weighted = swipe();
  assert(Math.abs(weighted.turned - geared.turned) < 1e-10);
  assert(weighted.released > 0);
  assert.equal(run.door.flywheel, 0);
});

test('every campaign capacity receipt fits the venue hardware budget and retains the completed service budget', () => {
  const seen = new Set<string>();
  for (let city = 1; city <= 60; city++) for (const i of levels.keys()) {
    const venue = levelForCity(i, city);
    const layout = venue.referenceService!;
    if (seen.has(layout.restaurant)) continue;
    seen.add(layout.restaurant);
    const fresh = new LevelRun(venue), state = fresh.snapshot();
    state.stations.fill(venue.maxStationLevel);
    state.upgrades = venue.upgrades.map(row => row.id);
    const complete = new LevelRun(venue, state);
    const original = new CampaignService(layout, state.stations);
    for (const row of venue.upgrades) {
      original.apply(row);
      assert.equal(!!row.wheelPart, !!(row.customers || row.cars || row.tableSeats || row.crew));
    }
    original.refresh();
    assert(complete.wheelParts.width <= 1.01 ** 2 + 1e-12);
    assert(complete.wheelParts.gear <= 1.12 + 1e-12);
    assert(complete.wheelParts.coast <= 1 + 1e-12);
    assert.deepEqual(fresh.wheelParts, { width: 1, gear: 1, coast: 0 });
    const reference = CampaignService.forStations(venue, state.stations)!;
    for (const station of venue.stations.keys()) {
      assert.equal(reference.slotsAt(station, venue.maxStationLevel), original.slotsAt(station, venue.maxStationLevel));
    }
  }
  assert.equal(seen.size, 53);
});
