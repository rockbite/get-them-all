import assert from 'node:assert/strict';
import test from 'node:test';
import { ArrivalService } from '../../src/game/arrivals/ArrivalService';
import { branchReward, newPass } from '../../src/game/arrivals/GatePass';
import { readTraffic } from '../../src/game/arrivals/TrafficSave';
import { periodFor, routes } from '../../src/game/arrivals/Routes';
import { Visitor } from '../../src/game/arrivals/Visitors';
import { upgradeIds, type Levels } from '../../src/game/UpgradeCatalog';

const levels = (): Levels => Object.fromEntries(upgradeIds.map(id => [id, 0])) as Levels;
function tick(service: ArrivalService, ticks: number) {
  for (let i = 0; i < ticks; i++) service.tick(1 / 60);
}

test('reloading a full terminal mid-unload conserves the remaining manifest', () => {
  const run = { levels: { ...levels(), promo: 6 }, pass: newPass(), partner: '' as const, rushLeft: 0 };
  const closed = new ArrivalService(() => 0, run);
  tick(closed, 600 + 150);
  assert.equal(closed.route, 0);
  assert(closed.unloaded > 0 && closed.unloaded < closed.load);
  const saved = readTraffic(JSON.parse(JSON.stringify(closed.snapshot())))!;
  assert.equal(saved.passengers, closed.unloaded);
  let passengers = 0;
  const resumed = new ArrivalService((figures, _kind, weight, entrance) => {
    const accepted = Math.min(figures, 2);
    if (entrance === 'platform') passengers += accepted * weight;
    return accepted;
  }, run);
  resumed.restore(saved);
  tick(resumed, 300);
  assert.equal(passengers + resumed.snapshot().passengers, closed.load);
  assert.equal(resumed.route, -1);
  assert.equal(readTraffic({ ...saved, passengers: -1 }), undefined);
});

test('guest rotations include all eleven visitors and a full parade', () => {
  const arrivals = new Map<Visitor, number>();
  const service = new ArrivalService((figures, kind, weight) => {
    arrivals.set(kind, (arrivals.get(kind) ?? 0) + figures * weight);
    return figures;
  }, { levels: { ...levels(), guests: 9 }, pass: newPass(), partner: 'events', rushLeft: 0 });
  tick(service, 60 * 105);
  for (let i = Visitor.Cat; i <= Visitor.Marcher; i++) assert((arrivals.get(i) ?? 0) > 0, 'missing visitor kind ' + i);
  assert((arrivals.get(Visitor.Marcher) ?? 0) >= 36);
  assert.equal(branchReward(999), 0);
  assert.equal(branchReward(1000), 0);
  assert.equal(branchReward(100000), 11);
});

test('services start on their timetables, respect promotion thresholds and resume their clocks', () => {
  for (const [index, level] of [6, 8, 10, 13, 16].entries()) {
    assert.equal(routes[index].level, level);
    const run = { levels: { ...levels(), promo: level - 1 }, pass: newPass(), partner: '' as const, rushLeft: 0 };
    const service = new ArrivalService(() => 0, run);
    for (let i = 0; i < 60 * 70; i++) { service.tick(1 / 60); assert.notEqual(service.route, index); }
    run.levels.promo = level;
    const period = periodFor(index, level);
    tick(service, period * 60 - 1);
    assert.notEqual(service.route, index);
    const saved = readTraffic(JSON.parse(JSON.stringify(service.snapshot())))!;
    const resumed = new ArrivalService(() => 0, run);
    resumed.restore(saved);
    let arrived = false;
    for (let i = 0; i < 60 * 16; i++) {
      resumed.tick(1 / 60); service.tick(1 / 60);
      assert.equal(resumed.route, service.route);
      arrived ||= resumed.route === index;
    }
    assert(arrived, routes[index].name);
  }
});

test('legacy early bus resumes its remaining passengers once without exposing a terminal', () => {
  const run = { levels: { ...levels(), promo: 2 }, pass: newPass(), partner: '' as const, rushLeft: 0 };
  const service = new ArrivalService(() => 0, run);
  const old = service.snapshot();
  old.route = old.nextRoute = 0;
  old.elapsed = 3;
  old.load = 6;
  old.passengers = 2; // Three unloaded, one of those already at the door.
  old.returning[0] = 1;
  delete old.due;
  service.restore(old);
  assert.equal(service.route, -1);
  assert.equal(service.waiting, 6);
  const again = new ArrivalService(() => 0, run);
  again.restore(service.snapshot());
  assert.equal(again.waiting, 6);
  tick(again, 1200);
  assert.equal(again.route, -1);
});

test('a newly invited rider waits the full event delay across reloads', () => {
  const run = { levels: { ...levels(), promo: 4, guests: 2 }, pass: newPass(), partner: '' as const, rushLeft: 0 };
  const service = new ArrivalService(() => 0, run);
  tick(service, 25 * 60 - 1);
  const saved = service.snapshot();
  assert.equal(saved.pending[Visitor.Rider], 0);
  const resumed = new ArrivalService(() => 0, run);
  resumed.restore(saved);
  resumed.tick(1 / 60);
  assert.equal(resumed.snapshot().pending[Visitor.Rider], 1);
});
