import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import rawSkin from '../../backend/lte/skins/zombie-outbreak/10/skin.json';
import legacySkin from '../../backend/lte/skins/zombie-outbreak/9/skin.json';
import { bind as legacyBind } from '../../backend/lte/skins/zombie-outbreak/9/behavior.mjs';
import { withLegacyPackageGameplay } from '../../src/lte/eventClass/LegacyPackageGameplay';
import { bind } from '../../backend/lte/skins/zombie-outbreak/10/behavior.mjs';
import rawBalance from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { World } from '../../src/game/World';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import type { DivertedLoads } from '../../src/game/crowd/DiversionRestore';
import { EventSession } from '../../src/lte/EventSession';
import { eventSceneSettings } from '../../src/lte/content/eventVenue';
import { readSkin } from '../../src/lte/content/readSkin';
import type { EventContent } from '../../src/lte/content/types';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import { createEvent } from '../../src/lte/eventClass/zombie-outbreak';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';

const skin = readSkin(rawSkin), balance = loadLteBalance(rawBalance);
const content = { skin, balance, stages: [], managers: new Map(), venue: {
  layoutId: skin.venues[0].layoutId,
  stations: balance.businesses.map((b, slot) => ({ businessId: b.id, slot, stationId: skin.venues[0].stationIds[slot], type: '' })),
} } as EventContent;
const installed: typeof createEvent = bind({});
const legacy: typeof createEvent = legacyBind({});
const color = 0x83d668;

function openEconomy(t: TestContext, saved?: EventEconomySave, selectedSkin = skin) {
  const economy = new EventEconomy({ content: { ...content, skin: selectedSkin }, saved, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  t.after(() => economy.dispose());
  return economy;
}

function packageVisit(t: TestContext, factory: typeof createEvent, saved?: EventEconomySave) {
  const selectedSkin = factory === legacy ? readSkin(legacySkin) : skin;
  const economy = openEconomy(t, saved, selectedSkin);
  let handler: (() => number | null) | null = null;
  let reserved = 0;
  const cureFlashes: number[] = [];
  const crowd = {
    setDiversionEffects() {},
    divertedCount: 0,
    setArrivalDiversion(next: typeof handler) { handler = next; },
    divertNearby() { return 0; },
    divertOne() { assert.fail('an arrival interval must never seed an existing rider'); },
    restoreDiverted(loads: DivertedLoads) { reserved = loads.unpaid[0]; },
    divertNextRestored(tint: number) {
      assert.equal(tint, color);
      if (!reserved) return false;
      reserved--;
      this.divertedCount++;
      return true;
    },
    divertedLoads() { return { unpaid: [this.divertedCount + reserved, 0, 0, 0, 0], resting: [0, 0, 0, 0, 0] }; },
    highlightRelease() { cureFlashes.push(this.divertedCount); },
    releaseDiverted() { this.divertedCount = reserved = 0; },
  };
  const world = { gate: {}, plaza: { dense: crowd } } as unknown as World;
  const gameplay = withLegacyPackageGameplay(eventGameplay(world, economy), economy);
  const event = factory({ skin: selectedSkin, gameplay } as EventClassContext);
  t.after(() => event.dispose());
  if (saved) event.onResume(); else event.onStart();
  const arrive = () => {
    economy.transit.addWalkers(0, 1, new BigNumber('1'));
    const tint = handler?.() ?? null;
    if (tint !== null) crowd.divertedCount++;
    event.update(0);
    return tint;
  };
  return { economy, event, crowd, arrive, cureFlashes, state: economy.packageProgress.state };
}

for (const [implementation, factory] of [['source', createEvent], ['published', installed], ['legacy v9', legacy]] as const) {
  test(implementation + ' outbreak arms one random arrival per interval while already infected riders keep wandering', t => {
    let draw = 0;
    t.mock.method(Math, 'random', () => draw);
    const v = packageVisit(t, factory);
    assert.equal(v.state.wait, 180);
    v.event.update(179.99);
    assert.equal(v.arrive(), null);
    v.event.update(1000);
    assert.equal(v.state.wait, 0);
    assert.equal(v.crowd.divertedCount, 0);
    assert.equal(v.economy.packageAction, undefined);
    draw = .999;
    assert.equal(v.arrive(), color);
    assert.equal(v.arrive(), null);
    assert.equal(v.state.wait, 240);
    assert.equal(v.economy.packageAction?.instance, 1);
    assert.equal(v.economy.packageAction?.gemPrice, '19');
    const cureCount = v.economy.packageAction?.count?.value;
    assert.equal(cureCount?.(), 1);
    v.event.update(239.99);
    assert.equal(v.arrive(), null);
    v.event.update(1);
    assert.equal(v.crowd.divertedCount, 1);
    draw = .5;
    assert.equal(v.arrive(), color);
    assert.equal(v.state.wait, 210);
    assert.equal(v.crowd.divertedCount, 2);
    assert.equal(cureCount?.(), 2);
    assert.equal(v.economy.packageAction?.instance, 1);
    assert.equal(v.arrive(), null);
    assert.equal(v.economy.grantPackageAction(), false);
    assert.equal(v.economy.grantPackageAction('stale-ticket', 'ad-ticket', 2), false);
    assert.equal(v.economy.grantPackageAction('old-video', undefined, 2), false);
    assert.equal(v.crowd.divertedCount, 2);
    v.event.update(1000);
    assert.equal(v.state.wait, 0);
    assert.deepEqual(v.cureFlashes, []);
    assert.ok(v.economy.grantPackageAction('completed-current-outbreak', undefined, 1));
    v.event.update(0);
    assert.deepEqual(v.cureFlashes, [2], 'both infected passengers flash when the cure is consumed');
    assert.equal(v.crowd.divertedCount, 0);
    assert.equal(cureCount?.(), 0);
    assert.equal(v.economy.packageAction, undefined);
    assert.equal(v.state.wait, 210);
    assert.equal(v.arrive(), null);
    v.event.update(210);
    assert.equal(v.arrive(), color);
    assert.equal(v.economy.packageAction?.instance, 2);
    v.event.update(22);
    v.crowd.divertedCount = 0;
    v.event.update(0);
    assert.equal(v.economy.packageAction, undefined);
    assert.equal(v.state.wait, 188, 'natural departure preserves the next deadline');
    assert.deepEqual(v.cureFlashes, [2], 'ordinary departures do not replay the cure');
  });

  test(implementation + ' outbreak restores elapsed or pending arrival time and saved infections separately', t => {
    t.mock.method(Math, 'random', () => .5);
    const fresh = packageVisit(t, factory);
    fresh.event.update(70);
    const countdown = packageVisit(t, factory, fresh.economy.save(1000));
    assert.equal(countdown.state.wait, 140);
    assert.equal(countdown.arrive(), null);
    countdown.event.update(140);
    const due = packageVisit(t, factory, countdown.economy.save(2000));
    assert.equal(due.state.wait, 0);
    assert.equal(due.crowd.divertedCount, 0);
    assert.equal(due.arrive(), color);
    assert.equal(due.arrive(), null);
    due.event.update(210);
    const activeAndDue = packageVisit(t, factory, due.economy.save(3000));
    activeAndDue.event.update(0);
    assert.equal(activeAndDue.crowd.divertedCount, 1);
    assert.equal(activeAndDue.state.wait, 0);
    assert.equal(activeAndDue.arrive(), color);
    assert.equal(activeAndDue.arrive(), null);
    assert.equal(activeAndDue.crowd.divertedCount, 2);
    assert.equal(activeAndDue.economy.packageAction?.instance, 1);
    assert.equal(activeAndDue.economy.packageAction?.count?.value?.(), 2);
  });
}

function sceneVisit(t: TestContext, saved?: EventEconomySave) {
  const economy = openEconomy(t, saved);
  const world = new World(eventSceneSettings(readSettings(preferred), skin));
  const dt = 1/60;
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => dt, away: { recordInput() {} } } });
  world.startRun(session);
  const crowd = world.plaza!.dense!, gameplay = eventGameplay(world, economy);
  const event = installed({ skin, gameplay } as EventClassContext);
  t.after(() => { event.dispose(); session.dispose(); world.dispose(); });
  if (saved) event.onResume(); else event.onStart();
  const frame = () => { world.update(dt); event.update(session.takeActiveSeconds()); };
  return { economy, world, crowd, gameplay, event, frame };
}

test('a due infection appears on the first fresh station passenger while waiting crews remain healthy', t => {
  const { economy, crowd, gameplay, event, frame } = sceneVisit(t);
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  for (let tick = 0; tick < 300 && crowd.sleepers!.parkedCount < 5; tick++) frame();
  assert.equal(crowd.sleepers!.parkedCount, 5);
  const waiting = new Set(crowd.people.map(p => p.serial));
  event.update(1000);
  assert.equal(crowd.divertedCount, 0);
  assert.equal(economy.packageAction, undefined);
  // The behavior's scripted arrivals aren't people coming out of a working station.
  assert.equal(gameplay.spawnWalkers(2, 1, '1', 20, 20), 1);
  assert.equal(crowd.divertedCount, 0);
  assert.equal(economy.packageProgress.state.wait, 0);

  economy.runtime.setCash('500000000000');
  assert.ok(economy.buyStation(economy.stationIds[1], 1));
  for (let tick = 0; tick < 900 && !crowd.people.some(p => p.station === 1); tick++) frame();
  const firstBatch = crowd.people.filter(p => p.station === 1);
  assert.ok(firstBatch.length);
  assert.equal(crowd.divertedColor, color);
  assert.ok(firstBatch[0].diversionTone, 'the first new station passenger is green on their first simulation frame');
  assert.ok(firstBatch.slice(1).every(p => !p.diversionTone));
  assert.ok(crowd.people.filter(p => waiting.has(p.serial)).every(p => !p.diversionTone));
  assert.equal(crowd.divertedCount, 1);
  assert.equal(economy.packageAction?.instance, 1);
  const secondLoad = economy.restingLoads[1];
  for (let tick = 0; tick < 900 && crowd.sleepers!.groups[1].length < secondLoad; tick++) frame();
  assert.equal(crowd.sleepers!.groups[1].length, secondLoad);

  event.update(240);
  assert.equal(economy.packageProgress.state.wait, 0);
  assert.ok(economy.sendManualTrip(0));
  assert.equal(economy.packageProgress.state.wait, 0, 'releasing existing passengers does not consume the pending arrival');
  for (let tick = 0; tick < 1800 && !crowd.people.some(p => p.station === 0 && !waiting.has(p.serial)); tick++) frame();
  const newSubway = crowd.people.filter(p => p.station === 0 && !waiting.has(p.serial));
  assert.ok(newSubway.length);
  assert.ok(newSubway[0].diversionTone);
  assert.ok(newSubway.slice(1).every(p => !p.diversionTone));
  assert.equal(economy.packageAction?.instance, 1);
  assert.ok(economy.packageProgress.state.wait > 179);
});

test('a pending infection survives rebuilding a saved Subway crew and only colors a later departure', t => {
  const first = sceneVisit(t);
  assert.ok(first.economy.buyStation(first.economy.stationIds[0], 1));
  for (let tick = 0; tick < 300 && first.crowd.sleepers!.parkedCount < 5; tick++) first.frame();
  assert.equal(first.crowd.sleepers!.parkedCount, 5);
  first.event.update(240);
  const restored = sceneVisit(t, first.economy.save(1000));
  for (let tick = 0; tick < 300 && restored.crowd.sleepers!.parkedCount < 5; tick++) restored.frame();
  assert.equal(restored.crowd.sleepers!.parkedCount, 5);
  assert.equal(restored.economy.packageProgress.state.wait, 0);
  assert.equal(restored.crowd.divertedCount, 0);
  assert.ok(restored.economy.sendManualTrip(0));
  for (let tick = 0; tick < 1800 && !restored.crowd.divertedCount; tick++) restored.frame();
  assert.equal(restored.crowd.divertedCount, 1);
  assert.equal(restored.economy.packageAction?.instance, 1);
});

test('a healthy rider waiting at the Subway can catch a contact bite from the infected arrival', t => {
  const { economy, crowd, event, world } = sceneVisit(t);
  event.update(240);
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  // Advance the walkers alone so the first bite happens at the two distances tested below.
  for (let tick = 0; tick < 600 && crowd.sleepers!.parkedCount < 4; tick++) world.update(1/60);
  assert.equal(crowd.sleepers!.parkedCount, 4);
  const waiter = crowd.sleepers!.parked[0][0];
  const source = crowd.people.find(p => p.diversionTone)!;
  assert.ok(source);
  const distance = rawSkin.behaviorConfig.biteRadius;
  const pose = source.body;
  // Stage the two genuine scene actors on either side of the contact limit at a bite tick.
  pose.x = pose.previousX = waiter.body.x + distance + .1;
  pose.z = pose.previousZ = waiter.body.z;
  pose.y = pose.previousY = waiter.body.y;
  event.update(rawSkin.behaviorConfig.biteIntervalSeconds);
  assert.equal(waiter.diversionTone, 0);
  pose.x = pose.previousX = waiter.body.x + distance - .1;
  event.update(rawSkin.behaviorConfig.biteIntervalSeconds);
  assert.ok(waiter.diversionTone);
  assert.ok(crowd.divertedCount > 1);
  assert.equal(economy.transit.unpaid(0), 0);
  assert.equal(economy.restingLoads[0], 5);
});
