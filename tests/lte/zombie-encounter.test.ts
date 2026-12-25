import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Vector3 } from 'three/webgpu';
import zombie from '../../backend/lte/skins/zombie-outbreak/5/skin.json';
import raw from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { DivertedLoads } from '../../src/game/crowd/DiversionRestore';
import { World } from '../../src/game/World';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { EventSession } from '../../src/lte/EventSession';
import { eventSceneSettings } from '../../src/lte/content/eventVenue';
import type { GameSession } from '../../src/game/GameSession';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import { readSkin } from '../../src/lte/content/readSkin';
import type { EventContent } from '../../src/lte/content/types';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { withLegacyPackageGameplay } from '../../src/lte/eventClass/LegacyPackageGameplay';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import { createEvent } from '../../src/lte/eventClass/zombie-outbreak';
import { bind } from '../../backend/lte/skins/zombie-outbreak/5/behavior.mjs';
import { bindEventAdRewards, type RewardedAds } from '../../src/app/RewardedAds';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { watchPackageAction } from '../../src/ui/lte/watchPackageAction';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';

const skin = readSkin(zombie);
const balance = loadLteBalance(raw);
const content = {
  skin, balance, stages: [], managers: new Map(),
  venue: { layoutId: skin.venues[0].layoutId, stations: balance.businesses.map((b, slot) => ({
    businessId: b.id, slot, stationId: skin.venues[0].stationIds[slot], type: '',
  })) },
} as EventContent;

function visit(saved?: EventEconomySave, factory: typeof createEvent = bind({})) {
  let rejectSave = false;
  const economy = new EventEconomy({ content, saved, gems: { gems: new BigNumber('90'), onChange: () => () => {} },
    commit() { if (rejectSave) throw Error('save failed'); } });
  const crowd = {
    setDiversionEffects() {},
    highlightRelease() {},
    eligible: 0, divertedCount: 0, pending: 0,
    restoreDiverted(loads: DivertedLoads) { this.pending = loads.unpaid[0]; },
    divertedLoads() {
      const empty = economy.stationIds.map(() => 0);
      const unpaid = empty.slice();
      unpaid[0] = this.pending + this.divertedCount;
      return { unpaid, resting: empty };
    },
    divertOne(color: number) {
      assert.equal(color, 0x54e637);
      if (this.divertedCount >= this.eligible) return false;
      if (this.pending) this.pending--;
      this.divertedCount++;
      return true;
    },
    divertNearby(radius: number, limit: number) {
      assert.equal(radius, 0.8);
      assert.equal(limit, 4);
      const bites = Math.min(this.eligible - this.divertedCount, limit);
      this.divertedCount += bites;
      return bites;
    },
    releaseDiverted() { this.divertedCount = this.pending = 0; },
  };
  const world = { gate: {}, plaza: { dense: crowd } } as unknown as World;
  const gameplay = withLegacyPackageGameplay(eventGameplay(world, economy), economy);
  const event = factory({ skin, gameplay } as EventClassContext);
  if (saved) event.onResume(); else event.onStart();
  return { event, economy, crowd, rejectSave(value: boolean) { rejectSave = value; } };
}

test('the pinned v5 outbreak waits for a real walker, spreads in capped ticks, restores, and restarts if the infected leave', () => {
  const v = visit();
  v.event.update(180);
  assert.equal(v.economy.packageAction, undefined);
  v.crowd.eligible = 24;
  v.economy.transit.addWalkers(0, 24, new BigNumber('1'));
  v.event.update(0);
  assert.equal(v.crowd.divertedCount, 1);
  assert.equal(v.economy.packageAction?.instance, 1);
  v.event.update(1.5);
  assert.equal(v.crowd.divertedCount, 1);
  v.event.update(0.5);
  assert.equal(v.crowd.divertedCount, 5);
  const spread = v.crowd.divertNearby;
  let ticks = 0;
  v.crowd.divertNearby = (radius, limit) => ++ticks === 1 ? 0 : spread.call(v.crowd, radius, limit);
  v.event.update(6);
  assert.equal(v.crowd.divertedCount, 13);
  const resumed = visit(v.economy.save(6000));
  assert.equal(resumed.economy.packageAction, undefined);
  resumed.crowd.eligible = 24;
  for (let frame = 0; frame < 4; frame++) resumed.event.update(0);
  assert.equal(resumed.crowd.divertedCount, 13);
  assert.equal(resumed.economy.packageAction?.instance, 1);
  resumed.crowd.divertedCount = 0;
  resumed.event.update(0);
  assert.equal(resumed.economy.packageAction, undefined);
  resumed.event.update(179.9);
  assert.equal(resumed.crowd.divertedCount, 0);
  resumed.event.update(0.11);
  assert.equal(resumed.crowd.divertedCount, 1);
  assert.equal(resumed.economy.packageAction?.instance, 2);
  assert.equal(resumed.economy.grantPackageAction('delayed-first-outbreak', undefined, 1), false);
});

test('a cure requires a completed video for its own outbreak and survives failed saves, duplicate receipts and re-entry', async t => {
  const installed: typeof createEvent = bind({});
  let v = visit(undefined, installed);
  v.crowd.eligible = 12;
  v.event.update(182);
  assert.equal(v.crowd.divertedCount, 5);
  assert.equal(v.economy.packageAction?.gemPrice, undefined);
  assert.equal(v.economy.grantPackageAction(), false);
  assert.equal(v.economy.grantPackageAction('ticket', 'ad-ticket', 1), false);
  let outcome: Awaited<ReturnType<RewardedAds['show']>> = 'dismissed';
  const game = { adTicketBalance: new BigNumber('99') } as GameSession;
  const recorded: string[] = [];
  const ads = ticketedRewardedAds(game, () => ({ isReady: () => true, async show(...request) {
    assert.deepEqual(request, ['event-package-action', 'instance', 1]);
    return outcome;
  } }));
  t.after(bindEventAdRewards((id, placement, receipt, round) => {
    assert.deepEqual([id, placement, round], ['instance', 'event-package-action', 1]);
    recorded.push(receipt);
    return v.economy.grantPackageAction(receipt, undefined, 1);
  }));
  const watch = () => watchPackageAction(ads, 'instance', 1, n => v.economy.reservePackageAction(n));
  assert.equal(await watch(), 'dismissed');
  outcome = 'unavailable';
  assert.equal(await watch(), 'unavailable');
  assert.deepEqual(recorded, []);
  assert.equal(v.crowd.divertedCount, 5);
  const videoOffline = ticketedRewardedAds(game, () => undefined);
  assert.equal(videoOffline.isReady('event-package-action', true), false);
  assert.equal(await watchPackageAction(videoOffline, 'instance', 1, () => true), 'unavailable');

  v.rejectSave(true);
  assert.throws(() => v.economy.grantPackageAction('retryable', undefined, 1), /save failed/);
  v.rejectSave(false);
  assert.equal(v.economy.packageProgress.rewardedRound, 1);
  assert.equal(v.economy.packageProgress.granted, undefined);
  assert.equal(v.economy.videos.hasReceipt('action/retryable'), false);
  outcome = 'rewarded';
  assert.equal(await watch(), 'granted');
  assert.equal(recorded.length, 1);
  assert.equal(v.economy.packageProgress.granted, true);
  const saved = v.economy.save(182000);
  v = visit(saved, installed);
  assert.equal(v.economy.packageProgress.granted, undefined);
  assert.equal(v.economy.packageProgress.state.wait, 180);
  assert.equal(v.crowd.divertedCount, 0);
  assert.equal(v.economy.runtime.hardCurrency.toFixed(), '90');
  v.crowd.eligible = 5;
  v.event.update(180);
  assert.equal(v.economy.packageAction?.instance, 2);
  assert.ok(v.economy.grantPackageAction(recorded[0], undefined, 1));
  assert.equal(v.economy.grantPackageAction('late', undefined, 1), false);
  v.event.update(0);
  assert.equal(v.crowd.divertedCount, 1);
});

function openSubway(t: TestContext, saved?: EventEconomySave) {
  const commit = t.mock.fn(() => {});
  const economy = new EventEconomy({ content, saved, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit });
  const world = new World(eventSceneSettings(readSettings(preferred), skin));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } } });
  world.startRun(session);
  const crowd = world.plaza!.dense!, gameplay = withLegacyPackageGameplay(eventGameplay(world, economy), economy);
  const event = bind({})({ skin, gameplay });
  t.after(() => { event.dispose(); session.dispose(); economy.dispose(); world.dispose(); });
  if (!saved) {
    assert.ok(economy.buyStation(economy.stationIds[0], 1));
    for (let i = 0; i < 300 && crowd.sleepers!.parkedCount !== 5; i++) world.update(1/60);
    assert.equal(crowd.sleepers!.parkedCount, 5);
  }
  session.takeActiveSeconds();
  const frame = () => {
    world.crank(3/60, 1/60);
    world.update(1/60);
    event.update(session.takeActiveSeconds());
  };
  return { economy, world, crowd, gameplay, event, frame, commit };
}

function outbreak(t: TestContext, groupSize: number) {
  let seed = 13;
  t.mock.method(Math, 'random', () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2**32));
  const subway = openSubway(t);
  const { crowd, event, economy } = subway;
  event.onStart();
  event.update(179);
  assert.equal(crowd.divertedCount, 0);
  assert.equal(economy.packageAction, undefined);
  event.update(1);
  assert.equal(crowd.divertedCount, 1);
  // Set up mixed and fully infected loads independently of their random walking directions.
  for (let i = 1; i < groupSize; i++) assert.ok(crowd.divertOne(0x54e637));
  event.update(0);
  assert.equal(crowd.divertedCount, groupSize);
  assert.equal(economy.packageAction?.instance, 1);
  return subway;
}

test('the infected Subway group fans out across the visible forecourt and keeps roaming away from its starting spots', t => {
  const { world, crowd, frame } = outbreak(t, 5);
  world.resize(390, 844, 844);
  const riders = crowd.people.map(p => ({ p, x: p.body.x, z: p.body.z, farthest: 0 }));
  const headings = new Set<number>();
  const screen = new Vector3();
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  let dispersedSeconds = 0;
  for (let second = 1; second <= 60; second++) {
    for (let tick = 0; tick < 60; tick++) frame();
    let away = 0;
    for (const rider of riders) {
      const { x, y, z } = rider.p.body;
      const dx = x - rider.x, dz = z - rider.z, distance = Math.hypot(dx, dz);
      rider.farthest = Math.max(rider.farthest, distance);
      if (distance > 3) away++;
      if (second === 2 && distance > 0.5) headings.add(Math.floor(Math.atan2(dz, dx) / (Math.PI / 4)));
      screen.set(world.gate.offsetX + x, y, world.gate.offsetZ + z).project(world.camera);
      if (Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1) continue;
      left = Math.min(left, screen.x);
      right = Math.max(right, screen.x);
      bottom = Math.min(bottom, screen.y);
      top = Math.max(top, screen.y);
    }
    if (second >= 10 && away >= 3) dispersedSeconds++;
  }
  assert.ok(headings.size >= 3, 'the group initially sets off in different directions');
  assert.ok(riders.every(rider => rider.farthest > 4), 'each rider leaves the Subway waiting area');
  assert.ok(dispersedSeconds >= 25, 'the majority stay away for at least half the remaining minute');
  assert.ok(right - left > 1 && top - bottom > .35, 'visible paths span half the screen width and multiple depths');
});

test('an infected rider wanders before the station tap and a cure puts the unclaimed rider back in the waiting group', t => {
  const { economy, world, crowd, event, frame } = outbreak(t, 1);
  const rider = crowd.people.find(p => p.diversionTone)!;
  const x = rider.body.x, z = rider.body.z;
  let farthest = 0;
  for (let tick = 0; tick < 300; tick++) {
    frame();
    farthest = Math.max(farthest, Math.hypot(rider.body.x - x, rider.body.z - z));
  }
  assert.ok(farthest > .5);
  assert.equal(world.crowd.traffic.people.length, 0);
  assert.equal(economy.transit.unpaid(0), 0);
  assert.equal(economy.restingLoads[0], 5);
  assert.ok(economy.grantPackageAction('parked-cure', undefined, 1));
  event.update(0);
  for (let tick = 0; tick < 600 && crowd.sleepers!.parkedCount < 5; tick++) frame();
  assert.equal(crowd.sleepers!.parkedCount, 5);
  assert.ok(crowd.sleepers!.parked[0].includes(rider));
  assert.equal(economy.score, '0');
  assert.ok(economy.sendManualTrip(0));
  for (let tick = 0; tick < 3600 && economy.score !== '5'; tick++) frame();
  assert.equal(economy.score, '5');
});

test('healthy Subway riders pass and pay while their infected companion wanders outside the gate', t => {
  const { economy, world, crowd, frame } = outbreak(t, 1);
  const rider = crowd.people.find(p => p.diversionTone)!;
  assert.ok(economy.sendManualTrip(0));
  assert.equal(economy.transit.unpaid(0), 5);
  const start = {x: rider.body.x, z: rider.body.z};
  let farthest = 0;
  for (let i = 0; i < 600; i++) {
    frame();
    assert.ok(crowd.people.includes(rider));
    assert.ok(rider.diversionTone);
    assert.ok(Math.hypot(rider.body.x, rider.body.z) >= world.gate.radius);
    farthest = Math.max(farthest, Math.hypot(rider.body.x - start.x, rider.body.z - start.z));
  }
  assert.ok(farthest > .5, 'the infected rider wanders outside while the wheel turns');
  assert.ok(economy.transit.unpaid(0) > 0 && economy.transit.unpaid(0) < 5);
  assert.equal(economy.score, String(5 - economy.transit.unpaid(0)));
  assert.equal(economy.packageAction?.instance, 1);
});

test('a healthy arrival catches the next outbreak bite when a wandering rider passes within reach', t => {
  const { economy, world, crowd, gameplay, event, frame } = outbreak(t, 1);
  const source = crowd.people.find(p => p.diversionTone)!;
  for (let tick = 0; tick < 240; tick++) frame();
  const { x, z } = source.body;
  assert.equal(gameplay.spawnWalkers(1, 1, '1', world.gate.offsetX + x + .2, world.gate.offsetZ + z), 1);
  const arrival = crowd.people.at(-1)!;
  assert.equal(arrival.diversionTone, 0);
  for (let tick = 0; tick < 4; tick++) frame();
  assert.ok(Math.hypot(source.body.x-arrival.body.x, source.body.z-arrival.body.z) <= skin.outbreak!.biteRadius);
  event.update(skin.outbreak!.biteIntervalSeconds);
  assert.ok(arrival.diversionTone);
  assert.equal(economy.transit.unpaid(1), 1);
});

test('a fully infected Subway load earns its five fares only after the cure and physical passage', t => {
  const { economy, world, crowd, event, frame } = outbreak(t, 5);
  const ids = new Set(crowd.people.map(p => p.serial));
  assert.ok(economy.sendManualTrip(0));
  for (let tick = 0; tick < 900; tick++) {
    frame();
    assert.equal(world.crowd.traffic.people.length, 0);
    const original = crowd.people.filter(p => ids.has(p.serial));
    assert.equal(original.length, 5);
    assert.ok(original.every(p => p.diversionTone && Math.hypot(p.body.x, p.body.z) >= world.gate.radius));
  }
  assert.ok(crowd.people.some(p => !ids.has(p.serial)), 'the next Subway load arrives while infected riders roam');
  assert.equal(economy.transit.unpaid(0), 5);
  assert.equal(economy.score, '0');
  assert.equal(economy.packageAction?.instance, 1);
  assert.ok(economy.grantPackageAction('completed-video', undefined, 1));
  event.update(0);
  assert.equal(crowd.divertedCount, 0);
  assert.equal(economy.packageAction, undefined);
  assert.equal(economy.score, '0');
  assert.equal(economy.transit.unpaid(0), 5);
  for (let tick = 0; tick < 3600 && economy.score !== '5'; tick++) frame();
  assert.equal(economy.transit.unpaid(0), 0);
  assert.equal(economy.score, '5');
});

for (const format of ['per-station', 'legacy per-station', 'legacy count-only']) test(`a ${format} save committed during dispatch restores infected passengers outside the wheel`, t => {
  const first = outbreak(t, 5);
  let persisted: string | undefined;
  first.commit.mock.mockImplementationOnce(() => {
    assert.equal(first.economy.transit.unpaid(0), 5);
    assert.equal(first.economy.restingLoads[0], 0);
    assert.equal(first.crowd.divertedLoads().resting[0], 5, 'the world has not yet received onWake');
    persisted = JSON.stringify(first.economy.save(1000));
  });
  assert.ok(first.economy.sendManualTrip(0));
  assert.ok(persisted);
  const saved: EventEconomySave = JSON.parse(persisted);
  assert.deepEqual(saved.packageProgress!.infectionLoads, { unpaid: [5,0,0,0,0], resting: [0,0,0,0,0] });
  if (format === 'per-station') saved.packageProgress!.divertedLoads = saved.packageProgress!.infectionLoads;
  if (format !== 'legacy per-station') delete saved.packageProgress!.infectionLoads;
  const { economy, world, crowd, event, frame } = openSubway(t, saved);
  event.onResume();
  for (let tick = 0; tick < 600; tick++) {
    frame();
    assert.equal(world.crowd.traffic.people.length, 0);
  }
  assert.ok(crowd.divertedCount >= 5);
  assert.ok(crowd.people.filter(p => p.diversionTone).every(p => Math.hypot(p.body.x, p.body.z) >= world.gate.radius));
  assert.equal(economy.packageAction?.instance, 1);
  assert.equal(economy.transit.unpaid(0), 5);
  assert.equal(economy.score, '0');
  assert.ok(economy.grantPackageAction('resumed-video', undefined, 1));
  event.update(0);
  for (let tick = 0; tick < 3600 && economy.score !== '5'; tick++) frame();
  assert.equal(economy.score, '5');
});

test('re-entry preserves one infected unclaimed Subway rider while the previous healthy load pays its fares', t => {
  const first = openSubway(t);
  first.event.onStart();
  assert.ok(first.economy.sendManualTrip(0));
  for (let tick = 0; tick < 1800 && first.crowd.sleepers!.parkedCount < 5; tick++) first.world.update(1/60);
  assert.equal(first.crowd.sleepers!.parkedCount, 5);
  const unpaid = first.economy.transit.unpaid(0);
  assert.ok(unpaid > 0);
  const index = first.crowd.people.findIndex(p => p.restSpot);
  assert.ok(index >= 0);
  t.mock.method(Math, 'random', () => (index + .5) / first.crowd.people.length);
  first.event.update(180);
  assert.ok(first.crowd.people[index].diversionTone);
  const saved = first.economy.save(1000);
  assert.deepEqual(saved.packageProgress?.infectionLoads, { unpaid: [0,0,0,0,0], resting: [1,0,0,0,0] });
  const { economy, crowd, event, frame } = openSubway(t, saved);
  event.onResume();
  for (let tick = 0; tick < 120 && !crowd.divertedCount; tick++) frame();
  assert.equal(crowd.divertedCount, 1);
  assert.deepEqual(crowd.divertedLoads(), { unpaid: [0,0,0,0,0], resting: [1,0,0,0,0] });
  assert.ok(economy.grantPackageAction('mixed-load-cure', undefined, 1));
  event.update(0);
  for (let tick = 0; tick < 3600 && economy.score !== '5'; tick++) frame();
  assert.equal(economy.score, '5');
  assert.equal(economy.transit.unpaid(0), 0);
  assert.equal(economy.restingLoads[0], 5);
});
