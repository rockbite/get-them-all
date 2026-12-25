import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import rawSkin from '../../backend/lte/skins/pandemic-evacuation/4/skin.json';
import { bind } from '../../backend/lte/skins/pandemic-evacuation/4/behavior.mjs';
import rawPack from '../../backend/lte/reward-packs/pandemic-evacuation-managers/4/pack.json';
import rawBalance from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { bindEventAdRewards, webRewardedAds } from '../../src/app/RewardedAds';
import { BigNumber } from '../../src/game-data/BigNumber';
import { World } from '../../src/game/World';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { EventSession } from '../../src/lte/EventSession';
import { eventSceneSettings } from '../../src/lte/content/eventVenue';
import { readSkin } from '../../src/lte/content/readSkin';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import type { EventClassContext, EventClassFactory } from '../../src/lte/eventClass/EventClass';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import * as renderer from '../../src/lte/eventClass/rendererApi';
import { watchPackageAction } from '../../src/ui/lte/watchPackageAction';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';

const skin = readSkin(rawSkin);
const pack = readRewardPack(rawPack);
const ref = (id: string, version: number) => ({ id, version, bytes: 1, sha256: '0'.repeat(64) });
const content = resolveEventContent({
  skin: ref(skin.id, skin.version), balance: ref(rawBalance.id, 2), rewardPack: ref(pack.id, pack.version),
}, skin, loadLteBalance(rawBalance), pack, () => clientCatalog, 200);
const installed: EventClassFactory = bind({ 'three/webgpu': renderer, 'three/addons/loaders/GLTFLoader.js': { GLTFLoader } });

async function visit(t: TestContext, saved?: EventEconomySave) {
  const wallet = { gems: new BigNumber('40'), onChange: () => () => {} };
  const economy = new EventEconomy({ content, saved, gems: wallet, commit(change) {
    if (change) wallet.gems.set(change.gems);
  } });
  const world = new World(eventSceneSettings(readSettings(preferred), skin));
  const dt = 1 / 60;
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => dt, away: { recordInput() {} } } });
  world.startRun(session);
  const scene = world.eventScene(), gameplay = eventGameplay(world, economy);
  const sounds: string[] = [];
  const event = installed({
    skin, gameplay, scene, audio: {
      play() { sounds.push('spray'); return true; },
      cheer() { sounds.push('cure'); return true; },
    },
    asset(key: string) {
      return readFileSync(new URL('../../backend/lte/skins/pandemic-evacuation/4/' + skin.assets[key].file, import.meta.url));
    },
  } as EventClassContext);
  t.after(() => { event.dispose(); scene.release(); session.dispose(); world.dispose(); economy.dispose(); });
  if (saved) event.onResume!(); else event.onStart!();
  await event.ready;
  const frame = () => { world.update(dt); event.update(session.takeActiveSeconds()); };
  return { economy, world, crowd: world.plaza!.dense!, event, scene, state: gameplay.state, frame, sounds, wallet };
}

test('yellow contact spreads among real riders, then a rewarded helicopter cures them without losing fares', async t => {
  const { economy, event, crowd, world, state, scene, frame, sounds } = await visit(t);
  assert.equal(content.stages.length, 50);
  assert.ok(state.wait >= 180 && state.wait <= 240);
  event.update(240);
  assert.equal(economy.packageAction?.instance, undefined);
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  for (let i = 0; i < 600 && crowd.sleepers!.parkedCount < 4; i++) world.update(1 / 60);
  // Bring two existing riders within contact range before the first spread tick.
  const source = crowd.people.find(p => p.diversionTone)!;
  const waiter = crowd.sleepers!.parked[0][0];
  assert.ok(source && waiter);
  assert.equal(crowd.divertedColor, 0xffdf00);
  const b = source.body;
  b.x = b.previousX = waiter.body.x + .5;
  b.z = b.previousZ = waiter.body.z;
  b.y = b.previousY = waiter.body.y;
  event.update(1.99);
  assert.equal(crowd.divertedCount, 1);
  event.update(.01);
  assert.ok(waiter.diversionTone);
  const riders = new Set(crowd.people);
  assert.equal(riders.size, 5);
  const action = economy.packageAction!;
  assert.equal(action.count!.value(), crowd.divertedCount);
  assert.equal(action.gemPrice, '19');
  const reserve = (instance: number) => economy.reservePackageAction(instance);
  const dismissed = { ...webRewardedAds, show: async () => 'dismissed' as const };
  assert.equal(await watchPackageAction(dismissed, 'local', 1, reserve, true), 'dismissed');
  event.update(0);
  assert.equal(state.flight, -1);
  assert.equal(economy.packageAction, action);

  let receipt = '';
  t.after(bindEventAdRewards((id, placement, grant, instance) => {
    assert.deepEqual([id, placement, instance], ['local', 'event-package-action', 1]);
    receipt = grant;
    return economy.grantPackageAction(grant, undefined, 1);
  }));
  assert.equal(await watchPackageAction(webRewardedAds, 'local', 1, reserve, true), 'granted');
  event.update(1.5);
  assert.equal(economy.packageAction, undefined);
  assert.ok(scene.root.getObjectByName('Medicine')?.visible);
  assert.ok(crowd.divertedCount >= 2);
  assert.deepEqual(sounds, ['spray']);
  event.update(.5);
  assert.equal(crowd.divertedCount, 0);
  assert.ok(crowd.people.every(p => riders.has(p)));
  assert.equal(crowd.people.length, riders.size);
  assert.equal(economy.restingLoads[0], 5);
  assert.ok(economy.grantPackageAction(receipt, undefined, 1));
  event.update(5);
  event.update(0);
  assert.deepEqual(sounds, ['spray', 'cure']);
  assert.equal(state.flight, -1);
  assert.ok(state.wait + 7 >= 180 && state.wait + 7 <= 240);
  for (let i = 0; i < 900 && crowd.sleepers!.parkedCount < 5; i++) frame();
  assert.equal(crowd.sleepers!.parkedCount, 5);
  assert.ok(economy.sendManualTrip(0));
  assert.equal(economy.transit.unpaid(0), 5);
  for (let i = 0; i < 1800 && economy.transit.unpaid(0); i++) { world.crank(1, 1 / 60); frame(); }
  economy.transit.flush();
  assert.equal(economy.score, '5');
});

test('a paid flight resumes once and returns its saved passengers to the Subway', async t => {
  const initial = await visit(t);
  initial.event.update(240);
  assert.ok(initial.economy.buyStation(initial.economy.stationIds[0], 1));
  for (let i = 0; i < 600 && !initial.crowd.divertedCount; i++) initial.frame();
  assert.ok(initial.economy.grantPackageAction(undefined, undefined, 1));
  assert.equal(initial.wallet.gems.toIntegerString(), '21');
  initial.event.update(.5);
  const resumed = await visit(t, initial.economy.save(1000));
  assert.equal(resumed.state.flight, .5);
  assert.equal(resumed.economy.packageAction, undefined);
  for (let i = 0; i < 45; i++) resumed.frame();
  assert.equal(resumed.crowd.divertedCount, 1);
  resumed.event.update(1);
  assert.equal(resumed.crowd.divertedCount, 0);
  assert.deepEqual(resumed.sounds, ['spray', 'cure']);
  const after = await visit(t, resumed.economy.save(3000));
  after.event.update(6);
  assert.equal(after.state.flight, -1);
  assert.deepEqual(after.sounds, []);
  assert.equal(after.economy.restingLoads[0], 5);
  assert.equal(after.economy.grantPackageAction('late', undefined, 1), false);
});

test('dispatched sick passengers keep unpaid fares across re-entry and an ad-ticket cure', async t => {
  const first = await visit(t);
  first.event.update(240);
  assert.ok(first.economy.buyStation(first.economy.stationIds[0], 1));
  for (let i = 0; i < 120; i++) first.frame();
  assert.ok(first.economy.sendManualTrip(0));
  const sick = first.crowd.divertedCount;
  assert.ok(sick > 0);
  const saved = first.economy.save(2000);
  assert.equal(saved.packageProgress!.divertedLoads!.unpaid[0], sick);
  const back = await visit(t, saved);
  // Dispatched riders have to walk back into the plaza before the host can restore them.
  for (let i = 0; i < 600 && back.crowd.divertedCount < sick; i++) back.frame();
  assert.equal(back.crowd.divertedCount, sick);
  assert.equal(back.economy.packageAction!.count!.value(), sick);
  assert.equal(back.economy.transit.unpaid(0), 5);
  assert.ok(back.economy.grantPackageAction('ticket', 'ad-ticket', 1));

  // The host may save the paid receipt one frame before the behavior consumes it.
  const paid = await visit(t, back.economy.save(3000));
  assert.equal(paid.state.flight, 0);
  assert.equal(paid.economy.packageAction, undefined);
  for (let i = 0; i < 1800 && paid.economy.transit.unpaid(0); i++) {
    paid.world.crank(1, 1 / 60);
    paid.frame();
  }
  paid.economy.transit.flush();
  assert.equal(paid.economy.score, '5');
  assert.deepEqual(paid.sounds, ['spray', 'cure']);
  assert.equal(paid.wallet.gems.toIntegerString(), '40');
});
