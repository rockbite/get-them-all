import { eventDispatchWheel } from '../../src/lte/economy/EventRun';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import { gateAxis } from '../../src/game/gate/GateContact';
import { fieldCenterY } from '../../src/game/managers/FieldManagers';
import { eventFieldManagers, eventManagerDialog } from '../../src/ui/lte/eventFieldManagers';

import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three/webgpu';
import { Crowd } from '../../src/game/Crowd';
import { levels } from '../../src/game/economy/Balance';
import { listedDoorCapacity } from '../../src/game/economy/DoorCapacity';
import { listedSuppliedWheelCapacity } from '../../src/game/economy/SuppliedWheelCapacity';
import eventTuning from '../../src/game/data/event-evacuation.json';
import { LevelRun } from '../../src/game/economy/LevelRun';
import type { SceneRun } from '../../src/game/economy/SceneRun';
import { World } from '../../src/game/World';
import { Walker } from '../../src/game/crowd/DoorTraffic';
import type { EventWorldSession } from '../../src/game/WorldSession';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';

import { readFileSync } from 'node:fs';
import { BigNumber } from '../../src/game-data/BigNumber';
import { EventSession } from '../../src/lte/EventSession';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { readSkin } from '../../src/lte/content/readSkin';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';
import published from '../../backend/lte/published.json';

test('published event venues can open without measuring wheel physics on the game thread', () => {
  const layoutIds = new Set<string>();
  const paces = new Set([1.15 ** eventTuning.walkers.walkPacePurchases]);
  for (const entry of published.entries) {
    if (entry.kind !== 'skin' && entry.kind !== 'balance') continue;
    const doc = JSON.parse(readFileSync(new URL('../../backend/lte/' + entry.file, import.meta.url), 'utf8'));
    if (entry.kind === 'skin') for (const venue of doc.venues) layoutIds.add(venue.layoutId);
    if (doc.evacuation) paces.add(1.15 ** doc.evacuation.walkers.walkPacePurchases);
  }
  for (const id of layoutIds) {
    const wheel = eventDispatchWheel(id);
    assert.ok(listedDoorCapacity(wheel), 'Missing sparse wheel measurement for ' + id);
    for (const pace of paces) {
      assert.ok(listedSuppliedWheelCapacity(wheel, 0, 1, pace), 'Missing packed wheel measurement for ' + id + ' at pace ' + pace);
    }
  }
});

test('external stations only release ledger walkers, and unpaid walkers survive a world rebind', () => {
  const def = levels[4];
  const door = { gear: def.door.gear.length, blade: def.door.blade.length, flywheel: def.door.flywheel.length,
    size: def.door.size.length, motor: def.door.motor.length };
  const levelsBySlot = def.stations.map((_, i) => i === 0 ? 1 : 0);
  const run: SceneRun = Object.assign(Object.create(new LevelRun(def, { stations: levelsBySlot, door, upgrades: [] })), {
    dispatch: 'external', outingCount: () => 10, outingSeconds: () => 4, walkersPerSecond: (i: number) => i ? 0 : 2.5,
  });
  const world = new World(readSettings(preferred));
  const empty = def.stations.map(() => 0);
  let paid = 0;
  const event: EventWorldSession = { ownsFares: true, run, venue: def, economy: { manualTripProgress: () => undefined, cycleSeconds: () => 4 }, data: { stationCredit: [] },
    away: { recordInput() {} }, balloonOfferUntil: 0, balloonOfferAmount: undefined,
    tick() {}, admit(_x, _z, _fling, person) { assert.equal(person.station, 0); paid += person.weight; } };
  world.restoreUnpaid(empty);
  world.startRun(event);
  for (let frame = 0; frame < 600; frame++) world.update(1 / 60);
  assert.deepEqual(world.unpaidWalkers([]), empty);
  assert.equal(paid, 0);
  world.releaseWalkers(0, 10);
  for (let frame = 0; frame < 3600 && paid < 4; frame++) {
    world.update(1 / 60);
    assert.equal(paid + world.unpaidWalkers([])[0], 10);
  }
  assert.ok(paid >= 4 && paid < 10);
  const saved = world.unpaidWalkers([]);
  for (let i = 0; i < 2; i++) {
    world.restoreUnpaid(saved);
    world.startRun(event);
    assert.deepEqual(world.unpaidWalkers([]), saved);
  }
  for (let frame = 0; frame < 7200 && paid < 10; frame++) world.update(1 / 60);
  assert.equal(paid, 10);
  assert.deepEqual(world.unpaidWalkers([]), empty);
  world.dispose();
});

function publishedContent(balanceId = 'tpb-b2', packId = 'main-managers-a') {
  function doc(id: string) {
    const entry = published.entries.find(row => row.id === id)!;
    return { ref: entry, body: JSON.parse(readFileSync(new URL('../../backend/lte/' + entry.file, import.meta.url), 'utf8')) };
  }
  const skin = doc('godzilla-evacuation'), balance = doc(balanceId), rewardPack = doc(packId);
  const pack = readRewardPack(rewardPack.body);
  return resolveEventContent({ skin: skin.ref, balance: balance.ref, rewardPack: rewardPack.ref },
    readSkin(skin.body), loadLteBalance(balance.body), pack, () => clientCatalog, pack.ranks.at(-1)!.to);
}

test('owned event globals and collectors use their skin art on the wall and their event IDs for taps', t => {
  const content = publishedContent('tpb-b1', 'the-great-flood-managers');
  const economy = new EventEconomy({ content, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  const world = new World(readSettings(preferred));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } } });
  const field = eventFieldManagers(world, economy);
  t.after(() => { session.dispose(); economy.dispose(); world.dispose(); });
  const members = [...content.managers.values()];
  const owned = (['lead', 'support', 'global', 'collector'] as const).map(role => members.find(m => m.role === role)!);
  for (const member of members) {
    const recruited = owned.includes(member);
    economy.runtime.setCharacter(member.characterId, recruited, recruited ? 1 : 0);
  }
  world.startRun(session);
  world.resize(390, 690, 690);
  world.camera.updateMatrixWorld();
  const draw = t.mock.method(world.fieldManagers, 'set');
  const placeWall = t.mock.method(world.gate, 'setWallManagerCount');
  field.refresh();
  const cards = draw.mock.calls[0].arguments[0];
  const [lead, , global, collector] = owned;
  assert.deepEqual(cards.map(card => card.id).sort(), [lead.art, global.art, collector.art].sort());
  const spots = placeWall.mock.calls[0].result!;
  assert.equal(spots.length, 2);
  assert.deepEqual(cards.slice(1).map(card => [card.position.x, card.position.z]),
    spots.map(spot => [world.gate.offsetX + spot.x, world.gate.offsetZ + spot.z]));
  for (const member of [lead, global, collector]) {
    const card = cards.find(c => c.id === member.art)!;
    const point = card.position.clone();
    point.y += fieldCenterY;
    point.project(world.camera);
    const hit = field.at(point.x / 2, -point.y / 2, 690);
    assert.deepEqual(hit, member === lead
      ? { location: 'station', id: economy.model.stations[lead.stationSlot!].id }
      : { location: 'wall', id: member.characterId });
    assert.deepEqual(eventManagerDialog(hit!, economy.model.stations), member === lead
      ? { page: 'automation', id: economy.model.stations[lead.stationSlot!].id }
      : { page: 'manager', id: member.characterId });
  }
  field.destroy();
  assert.equal(world.gate.lastWallManagerSpot, undefined);
});

test('a station can wait past the gate warning and still pay its fare once', t => {
  const content = publishedContent();
  const economy = new EventEconomy({ content, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  economy.transit.addWalkers(0, 1, new BigNumber('7'));
  economy.transit.addWalkers(1, 1, new BigNumber('3'));
  let waiting: number[] = [];
  const session = new EventSession({ content, economy, scene: {
    restoreUnpaid(counts) { waiting = [...counts]; },
    unpaidWalkers(out) { return Object.assign(out, waiting); },
    updateUpgrades() {}, releaseWalkers() {},
  }, timekeeper: { simulationPaused: false, step: () => 1, away: { recordInput() {} } } });
  const warning = t.mock.method(console, 'warn', () => {});
  const admit = (station: number) => {
    const rider = new Walker(0, 1);
    rider.station = station;
    rider.weight = 1;
    waiting[station]--;
    session.admit(0, 0, false, rider);
  };
  try {
    session.tick();
    admit(1);
    for (let second = 0; second < 65; second++) session.tick();
    assert.equal(warning.mock.callCount(), 1);
    assert.match(warning.mock.calls[0].arguments[0], /Event station 0/);
    assert.equal(economy.score, '3');
    assert.equal(economy.transit.unpaid(0), 1);
    admit(0);
    session.tick();
    session.tick();
    assert.equal(economy.score, '10');
    assert.equal(economy.transit.unpaid(0), 0);
  } finally { session.dispose(); economy.dispose(); }
});

for (const visible of [true, false]) test(`a collected event cycle stays tappable and pays its quote with walkers ${visible ? 'shown' : 'hidden'}`, t => {
  const original = Crowd.renderingEnabled;
  Crowd.renderingEnabled = visible;
  t.after(() => { Crowd.renderingEnabled = original; });
  const content = publishedContent();
  const economy = new EventEconomy({ content, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  const world = new World(readSettings(preferred));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } } });
  world.startRun(session);
  const first = content.venue.stations[0].businessId;
  assert.ok(economy.buyStation(first, 1));
  assert.equal(economy.cycleProgress(0), 0);
  assert.equal(economy.score, '0');
  assert.equal(economy.sendManualTrip(0), false);
  world.update(1 / 60);
  const dense = world.plaza!.dense!, group = dense.sleepers!.groups[0];
  const firstRider = group[0];
  assert.ok(firstRider && firstRider.body.y < 0, 'starts on the actual subway stairs');
  assert.ok(economy.readyToWake(0), 'the first rider can already be claimed on the stairs');
  for (let i = 0; i < 180 && dense.sleepers!.parked[0].length < economy.walkers(0); i++) world.update(1 / 60);
  const riders = group.slice();
  assert.equal(riders.length, economy.walkers(0));
  assert.ok(riders.length > 1 && riders.includes(firstRider));
  const positions = riders.map(p => [p.body.x,p.body.z]);
  assert.equal(new Set(positions.map(xz => xz.join('/'))).size, riders.length);
  for (let i = 0; i < 30; i++) world.update(1 / 60);
  assert.deepEqual(riders.map(p => [p.body.x,p.body.z]), positions);
  const { x, y, z } = firstRider.body;
  const point = new Vector3(world.gate.offsetX + x, y + .65, world.gate.offsetZ + z).project(world.camera);
  assert.equal(dense.sleepers!.hit(point.x / 2, -point.y / 2, 844, world.camera, world.gate.offsetX, world.gate.offsetZ), 0);
  assert.ok(Math.hypot(firstRider.x - x, firstRider.y - y, firstRider.z - z) < 1e-6);
  assert.equal(world.unpaidWalkers([])[0], 0);
  assert.ok(economy.sendManualTrip(0));
  assert.equal(group.length, 0);
  assert.ok(riders.every(p => dense.people.includes(p) && !p.restSpot));
  assert.deepEqual(riders.map(p => [p.body.x,p.body.z]), positions);
  assert.equal(world.unpaidWalkers([])[0], economy.walkers(0));
  for (let i = 0; i < 3600 && world.unpaidWalkers([])[0] > 0; i++) world.update(1 / 60);
  // The session banks the last admissions at the start of its next step.
  world.update(1 / 60);
  assert.equal(economy.score, '15');
  assert.equal(economy.doorPassages.toIntegerString(), String(riders.length));
  const saved = economy.save(1000);
  const restored = new EventEconomy({ content, saved, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  assert.equal(restored.doorPassages.toIntegerString(), String(riders.length));
  restored.dispose();
  const startRadius = world.gate.radius;
  economy.runtime.setCash(economy.tuning.wheel.prices.size[0]);
  assert.ok(economy.buyWheel('size'));
  for (let i = 0; i < 120; i++) world.update(1 / 60);
  assert.ok(world.gate.radius > startRadius);
  session.dispose();
  economy.dispose();
  world.dispose();
});

test('a manual vehicle meters its waiting batch through its own doors before a tap', () => {
  const content = publishedContent();
  const economy = new EventEconomy({ content, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  const world = new World(readSettings(preferred));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } } });
  world.startRun(session);
  try {
    const slot = 1, dense = world.plaza!.dense!, crew = dense.sleepers!.groups[slot];
    const place = world.plaza!.places[slot];
    assert.ok(place.boardingExits?.length);
    economy.runtime.setCash('1e10');
    assert.ok(economy.buyStation(economy.stationIds[slot], 1));
    let firstArrival = -1;
    for (let frame = 0; frame < 900 && !economy.readyToWake(slot); frame++) {
      world.update(1 / 60);
      if (firstArrival < 0 && crew.length) {
        firstArrival = frame;
        assert.ok(crew[0].path && place.boardingExits.some(door => door.paths.includes(crew[0].path!)));
        assert.equal(world['stationMarkers']!.services.get(slot)!.phase, 'unloading');
        assert.ok(economy.readyToWake(slot));
      }
    }
    assert.ok(firstArrival >= 0 && firstArrival <= 1, 'the opening bus starts unloading as soon as the station becomes visible');
    const service = world['stationMarkers']!.services.get(slot)!;
    const load = economy.walkers(slot), backlog = load * (economy.tuning.walkers.unpaidVehicles + 4);
    const firstOut = crew.slice();
    assert.ok(firstOut.length > 0 && firstOut.length < load);
    assert.equal(dense.sleepers!.parked[slot].length, 0);
    assert.ok(economy.sendManualTrip(slot));
    assert.ok(firstOut.every(p => !p.restSpot && p.wakeUntil > dense.renderTime));
    assert.equal(economy.sendManualTrip(slot), false);
    assert.equal(economy.transit.unpaid(slot), load);
    assert.equal(world.unpaidWalkers([])[slot], load);
    world.update(1 / 60);
    assert.ok(economy.cycleProgress(slot) > 0);
    // Finish the next timer while some of this dispatch is still aboard.
    economy.advanceLive(economy.cycleSeconds(slot));
    assert.equal(economy.readyToWake(slot), false);
    const exited = new Set(firstOut.map(p => p.serial));
    for (let frame = 0; service.phase === 'unloading' && frame < 300; frame++) {
      assert.ok(dense.people.every(p => !p.restSpot));
      assert.equal(world.unpaidWalkers([])[slot], economy.transit.unpaid(slot));
      world.update(1 / 60);
      for (const p of dense.people) exited.add(p.serial);
    }
    assert.equal(service.phase, 'closing');
    assert.equal(exited.size, load);
    assert.ok(dense.people.every(p => !p.restSpot));
    for (let frame = 0; frame < 300 && dense.sleepers!.parked[slot].length < load; frame++) world.update(1 / 60);
    eventGameplay(world, economy).spawnWalkers(slot, backlog, '1', world.gate.offsetX + place.center.x, world.gate.offsetZ + place.center.z + 8);
    for (let trip = 0; trip < 3; trip++) {
      const people = crew.slice();
      assert.equal(people.length, load);
      for (let frame = 0; frame < Math.ceil(60 * economy.cycleSeconds(slot)) + 2; frame++) world.update(1 / 60);
      assert.equal(service.phase, 'unloading');
      assert.equal(economy.cycleProgress(slot), 0);
      assert.ok(economy.sendManualTrip(slot));
      assert.equal(service.phase, 'closing');
      assert.ok(people.every(p => !p.restSpot && dense.people.includes(p) && p.wakeUntil > dense.renderTime));
      const phases = new Set<string>();
      for (let frame = 0; frame < 1200 && dense.sleepers!.parked[slot].length < load; frame++) {
        world.update(1 / 60);
        phases.add(service.phase);
        if (crew.length) assert.equal(service.phase, 'unloading');
      }
      assert.ok(phases.has('departing') && phases.has('arriving'));
      assert.equal(dense.sleepers!.parked[slot].length, load);
    }
    // Re-entry restores earlier awakened riders on the street and only the current
    // waiting load at the bus. No fare or next timer is granted by re-entering.
    const outstanding = economy.transit.unpaid(slot);
    session.dispose();
    const resumed = new EventSession({ content, economy, scene: world,
      timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } } });
    try {
      world.startRun(resumed);
      const restored = world.plaza!.dense!;
      for (let frame = 0; frame < 300 && restored.sleepers!.parked[slot].length < load; frame++) world.update(1 / 60);
      assert.equal(restored.sleepers!.parked[slot].length, load);
      assert.ok(restored.people.some(p => !p.restSpot));
      assert.ok(restored.people.every(p => p.restSpot || !p.path));
      assert.ok(economy.transit.unpaid(slot) <= outstanding);
      assert.equal(economy.cycleProgress(slot), 0);
    } finally { resumed.dispose(); }
  } finally { session.dispose(); economy.dispose(); world.dispose(); }
});

test('a beam hits a sleeping platform group, and only the surviving load can wake or resume', () => {
  const content = publishedContent(), gems = { gems: new BigNumber(), onChange: () => () => {} };
  const economy = new EventEconomy({ content, gems, commit() {} });
  const world = new World(readSettings(preferred));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1/60, away: { recordInput() {} } } });
  world.startRun(session);
  try {
    const dense = world.plaza!.dense!, host = eventGameplay(world, economy);
    assert.ok(economy.buyStation(economy.stationIds[0], 1));
    const load = economy.restingLoads[0];
    for (let i = 0; i < 600 && dense.sleepers!.parkedCount < load; i++) world.update(1/60);
    assert.equal(dense.sleepers!.parkedCount, load);
    const target = { x: 0, z: 0 };
    assert.ok(host.targetWalker(target, false, true));
    const {x,z} = target;
    assert.equal(host.hitWalkers(x,z,x,z,2.8,1,true), 1);
    assert.equal(dense.sleepers!.parkedCount, load-1);
    assert.equal(dense.sleepers!.groups[0].length, load-1);
    assert.equal(economy.restingLoads[0], load-1);
    assert.equal(economy.transit.unpaid(0), 0);
    const restored = new EventEconomy({ content, gems, commit() {}, saved: economy.save(0) });
    try {
      assert.equal(restored.restingLoads[0], load-1);
      assert.ok(restored.sendManualTrip(0));
      assert.equal(restored.transit.unpaid(0), load-1);
    } finally { restored.dispose(); }
    assert.equal(host.hitWalkers(x,z,x,z,100,100,true), load-1);
    assert.equal(economy.readyToWake(0), false);
    assert.equal(economy.transit.potIsEmpty(0), true);
    assert.equal(dense.people.length, 0);
    world.update(1/60);
    assert.ok(economy.cycleProgress(0)>0);
    assert.equal(economy.score,'0');
  } finally { session.dispose(); economy.dispose(); world.dispose(); }
});

test('package evacuees pay at the gate and beam losses survive a return visit', () => {
  const content = publishedContent();
  const economy = new EventEconomy({content, gems:{gems:new BigNumber(),onChange:()=>()=>{}},commit(){}});
  const world = new World(readSettings(preferred));
  const mount = () => {
    const session = new EventSession({content,economy,scene:world,
      timekeeper:{simulationPaused:false,step:()=>1/60,away:{recordInput(){}}}});
    world.startRun(session);
    return session;
  };
  let session=mount();
  const host=eventGameplay(world,economy), gate=world.gate;
  const x=gate.offsetX+gateAxis.x*(gate.radius+29)-gateAxis.z*13+4.1;
  const z=gate.offsetZ+gateAxis.z*(gate.radius+29)+gateAxis.x*13+1.3;
  assert.equal(host.spawnWalkers(0,107,'3',x,z),107);
  assert.equal(economy.score,'0');
  assert.equal(host.hitWalkers(x-10,z,x+10,z,10,100),100);
  assert.equal(economy.transit.unpaid(0),7);
  assert.equal(world.unpaidWalkers([])[0],7);
  for(let i=0;i<5400 && economy.score==='0';i++) world.update(1/60);
  assert.notEqual(economy.score,'0','The survivors can reach the gate from the building before a station opens');
  session.dispose();
  session=mount();
  for(let i=0;i<5400 && economy.score!=='21';i++) world.update(1/60);
  assert.equal(economy.score,'21');
  assert.equal(economy.transit.unpaid(0),0);
  session.dispose(); economy.dispose(); world.dispose();
});

test('package action reserves one strike across save, payment failure and repeated ad delivery', () => {
  const content=publishedContent();
  const wallet={gems:new BigNumber('20'),onChange:()=>()=>{}};
  let fail=true;
  const economy=new EventEconomy({content,gems:wallet,commit(change) {
    if(fail) throw Error('save failed');
    if(change) wallet.gems.set(change.gems);
  }});
  economy.packageProgress.price='10';
  assert.throws(()=>economy.grantPackageAction(),/save failed/);
  assert.equal(economy.packageProgress.price,'10');
  fail=false;
  assert.ok(economy.grantPackageAction());
  assert.equal(wallet.gems.toIntegerString(),'10');
  assert.equal(economy.grantPackageAction(),false);
  const restored=new EventEconomy({content,gems:wallet,saved:economy.save(10),commit(){}});
  assert.ok(restored.packageProgress.granted);
  delete restored.packageProgress.granted;
  restored.packageProgress.price='10';
  assert.ok(restored.grantPackageAction('receipt'));
  delete restored.packageProgress.granted;
  restored.packageProgress.price='10';
  assert.ok(restored.grantPackageAction('receipt'));
  assert.equal(restored.packageProgress.granted,undefined);
  assert.equal(wallet.gems.toIntegerString(),'10');
  economy.dispose(); restored.dispose();
});

test('a paid strike keeps its quoted hour across reload and pays once when the monster leaves', () => {
  const content = publishedContent();
  const wallet = { gems: new BigNumber('19'), onChange: () => () => {} };
  const deps = { content, gems: wallet, commit(change?: { gems: BigNumber }) {
    if (change) wallet.gems.set(change.gems);
  }};
  const e = new EventEconomy(deps);
  e.packageAction = {title: 'Strike', description: '', gemPrice: '19', hourlyIncome: true, icon: []};
  e.packageProgress.price = '19';
  assert.equal(e.quotePackageIncome()?.toIntegerString(), '0');
  const station = e.stationIds[1];
  e.runtime.setCash('1e10');
  e.buyStation(station, 81);
  const openingFare = e.runtime.getBusinessStats(station).payout;
  assert.ok(e.automate(station));
  const hour = e.runtime.previewAutomatedProduction(3600);
  assert.ok(hour.gt(0));
  e.quotePackageIncome();
  assert.equal(e.packageProgress.quotedRings, hour.toFixed());
  e.grantAdBoost('boost-after-quote');
  const before = e.runtime.cash;
  assert.ok(e.grantPackageAction());
  assert.equal(wallet.gems.toIntegerString(), '0');
  assert.ok(e.runtime.cash.eq(before));
  const restored = new EventEconomy({...deps, saved: e.save(100)});
  assert.ok(restored.finishPackageIncome());
  assert.ok(restored.runtime.cash.eq(before.plus(hour)));
  assert.equal(restored.finishPackageIncome(), undefined);
  restored.settleAllTransit();
  assert.ok(restored.runtime.cash.eq(before.plus(hour).plus(openingFare)));
  e.dispose(); restored.dispose();
});
