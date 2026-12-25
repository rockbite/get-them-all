import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import rawBalance from '../../backend/lte/balances/tpb-double-trouble/1/balance.json';
import published from '../../backend/lte/published.json';
import rawRewards from '../../backend/lte/reward-packs/dinosaur-breakout-managers/3/pack.json';
import rawSkin from '../../backend/lte/skins/dinosaur-breakout/11/skin.json';
import { bindEventAdRewards, type RewardedAds } from '../../src/app/RewardedAds';
import { BigNumber } from '../../src/game-data/BigNumber';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { World } from '../../src/game/World';
import { EventSession } from '../../src/lte/EventSession';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { readSkin } from '../../src/lte/content/readSkin';
import { applyEventSceneLayout } from '../../src/lte/content/eventSceneLayout';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import { DinosaurImpact, type Impact } from '../../src/lte/eventClass/dinosaur-breakout/DinosaurImpact';
import { DinosaurEncounter, type OnHit } from '../../src/lte/eventClass/dinosaur-breakout/DinosaurEncounter';
import { watchPackageAction } from '../../src/ui/lte/watchPackageAction';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';

function pin(id: string, version: number) {
  const entry = published.entries.find(row => row.id === id && row.version === version);
  assert.ok(entry, `Missing published content ${id}@${version}`);
  return entry;
}

const refs = {
  skin: pin(rawSkin.id, rawSkin.version),
  balance: pin('tpb-double-trouble', 1),
  rewardPack: pin('dinosaur-breakout-managers', 3),
};
const content = applyEventSceneLayout(resolveEventContent(refs, readSkin(rawSkin), loadLteBalance(rawBalance), readRewardPack(rawRewards),
  () => clientCatalog, 200));

function visit(t: TestContext, saved?: EventEconomySave) {
  const economy = new EventEconomy({ content, saved, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} });
  const world = new World(readSettings(preferred));
  const session = new EventSession({ content, economy, scene: world,
    timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } } });
  world.startRun(session);
  const gameplay = eventGameplay(world, economy), scene = world.eventScene();
  const pose = { x: 0, z: 0, yaw: 0, mode: '', seconds: 0 };
  const hits: { kind: Impact; x: number; z: number; age: number; yaw: number; pending: boolean; towardCamera: boolean; kickCatch?: boolean }[] = [];
  const encounter = new DinosaurEncounter({ gameplay, scene, get read() { return economy.model; } } as EventClassContext,
    (x, z, yaw, mode, seconds) => Object.assign(pose, { x, z, yaw, mode, seconds }),
    rawSkin.behaviorConfig.cageSeconds, (kind, x, z, age, yaw, pending, towardCamera, kickCatch) => {
      hits.push({ kind, x, z, age, yaw, pending, towardCamera, kickCatch });
    });
  const restored: Parameters<OnHit>[] = [];
  encounter.resume(saved ? (...contact) => restored.push(contact) : undefined);
  t.after(() => { encounter.end(); scene.release(); session.dispose(); economy.dispose(); world.dispose(); });
  return { encounter, economy, gameplay, world, scene, session, pose, hits, restored };
}

function spawnAtPose(v: ReturnType<typeof visit>, slot: number, forward: number, side: number) {
  const { x, z, yaw } = v.pose;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const point = { x: x + sin * forward + cos * side, z: z + cos * forward - sin * side };
  assert.equal(v.gameplay.spawnWalkers(slot, 1, '7', point.x, point.z), 1);
  return point;
}

test('Dinosaur Breakout accepts one completed video per escape and preserves the five-minute cage across visits', async t => {
  assert.equal(content.venue.stations.length, 4);
  assert.equal(content.stages.length, 16);
  let v = visit(t);
  const occurrence = 'occ-0022';
  const skinHash = refs.skin.sha256;
  const receipts: string[] = [];
  let outcome: 'dismissed' | 'unavailable' | 'rewarded' = 'dismissed';
  const ads: RewardedAds = {
    isReady: (placement, videoOnly) => placement === 'event-package-action' && videoOnly === true,
    async show(...request) {
      assert.deepEqual(request, ['event-package-action', occurrence, { skinHash, instance: 1 }]);
      return outcome;
    },
  };
  t.after(bindEventAdRewards((id, placement, receipt, target) => {
    assert.equal(id, occurrence);
    assert.equal(placement, 'event-package-action');
    assert.deepEqual(target, { skinHash, instance: 1 });
    receipts.push(receipt);
    return v.economy.grantPackageAction(receipt, undefined, 1);
  }));
  const watch = () => watchPackageAction(ads, occurrence, 1, round => v.economy.reservePackageAction(round), false, skinHash);
  assert.equal(v.economy.packageAction?.instance, 1);
  assert.equal(v.economy.packageAction?.gemPrice, undefined);
  assert.equal(v.economy.grantPackageAction(undefined, undefined, 1), false);
  assert.equal(v.economy.grantPackageAction('ticket', 'ad-ticket', 1), false);
  assert.equal(await watch(), 'dismissed');
  outcome = 'unavailable';
  assert.equal(await watch(), 'unavailable');
  v.encounter.update(0);
  assert.deepEqual(receipts, []);
  assert.equal(v.pose.mode, 'walk');

  outcome = 'rewarded';
  assert.equal(await watch(), 'granted');
  assert.equal(receipts.length, 1);
  // The receipt may commit before the next simulation frame or the next mounted visit.
  v = visit(t, v.economy.save(1000));
  assert.equal(v.pose.mode, 'caged');
  assert.equal(v.economy.packageAction, undefined);
  v.encounter.update(120);
  v = visit(t, v.economy.save(121_000));
  assert.equal(v.pose.mode, 'caged');
  assert.equal(v.pose.seconds, 120);
  assert.ok(v.economy.grantPackageAction(receipts[0], undefined, 1));
  v.encounter.update(0);
  assert.equal(v.pose.seconds, 120);
  v.encounter.update(179.75);
  assert.equal(v.pose.mode, 'caged');
  v.encounter.update(0.25);
  assert.equal(v.pose.mode, 'escape');
  assert.equal(v.economy.packageAction, undefined);
  v.encounter.update(1);
  assert.equal(v.pose.mode, 'escape');
  v.encounter.update(0.201);
  assert.equal(v.pose.mode, 'walk');
  assert.equal(v.economy.packageAction?.instance, 2);
  assert.equal(v.economy.reservePackageAction(1), false);
  assert.equal(v.economy.grantPackageAction('late-first-video', undefined, 1), false);
  assert.ok(v.economy.grantPackageAction(receipts[0], undefined, 1));
  v.encounter.update(0);
  assert.equal(v.pose.mode, 'walk');
  assert.ok(v.economy.reservePackageAction(2));
  assert.ok(v.economy.grantPackageAction('second-video', undefined, 2));
  v.encounter.update(0);
  assert.equal(v.pose.mode, 'caged');
  assert.equal(v.pose.seconds, 0);
});

test('the Allosaurus bites one passenger when its jaws close at head height', t => {
  const v = visit(t), { encounter, economy, world, pose } = v;
  encounter.update(4.5);
  // Both riders are within jaw width, so a broad reverse-order host hit would remove the wrong one.
  const bitten = spawnAtPose(v, 0, 1.95, .035);
  spawnAtPose(v, 1, 1.95, .30);
  for (let i = 0; i < 100 && pose.mode !== 'bite'; i++) encounter.update(0.02);
  assert.equal(pose.mode, 'bite');
  encounter.update(.63 - pose.seconds);
  assert.equal(economy.transit.unpaid(0), 1);
  assert.deepEqual(v.hits, []);
  encounter.update(0.02);
  assert.equal(pose.mode, 'bite');
  assert.deepEqual(world.unpaidWalkers([]).slice(0, 2), [0, 1]);
  assert.equal(economy.transit.unpaid(0), 0);
  assert.equal(v.hits[0]?.kind, 'bite');
  assert.ok(Math.hypot(v.hits[0].x - bitten.x, v.hits[0].z - bitten.z) < .0001);
  assert.equal(v.hits[0].pending, false);
  assert.equal(typeof v.hits[0].towardCamera, 'boolean');
  assert.ok(Number.isFinite(v.hits[0].yaw));
  for (const age of [1.17, 1.19, 1.54]) {
    encounter.update(age - pose.seconds);
    assert.equal(pose.mode, 'bite');
    assert.equal(v.hits.length, 1, 'Holding and releasing the same rider must not remove another fare');
  }
  encounter.update(.02);
  assert.equal(pose.mode, 'walk');
  encounter.update(20);
  assert.equal(v.hits.length, 1, 'The last rider is protected and must produce no impact');
  assert.equal(economy.transit.unpaid(1), 1);
  assert.equal(economy.score, '0');
  economy.settleAllTransit();
  assert.equal(economy.score, '7');
});

test('a straight patrol stance carries the hips the distance the planted sole travels', t => {
  const { encounter, pose } = visit(t);
  const stance = 34 / 24;
  encounter.update(stance);
  const start = { ...pose };
  encounter.update(stance);
  assert.equal(pose.mode, 'walk');
  assert.ok(Math.abs(pose.seconds - start.seconds - stance) < 1e-6);
  assert.ok(Math.abs(Math.hypot(pose.x - start.x, pose.z - start.z) - 1.07) < .015);
});

function reachSecondBite(v: ReturnType<typeof visit>, bystanderForward = 1.95) {
  const { encounter, pose, hits } = v;
  encounter.update(4.5);
  spawnAtPose(v, 0, 1.95, 0);
  spawnAtPose(v, 1, 20, 0);
  for (let i = 0; i < 150 && hits.length === 0; i++) encounter.update(.02);
  assert.equal(hits[0]?.kind, 'bite');
  encounter.update(3.25);
  assert.equal(pose.mode, 'walk');
  const bitten = spawnAtPose(v, 0, 1.95, 0);
  spawnAtPose(v, 1, bystanderForward, 1.15);
  for (let i = 0; i < 150 && pose.mode !== 'bite'; i++) encounter.update(.02);
  assert.equal(pose.mode, 'bite');
  return bitten;
}

test('every strike is a bite: the next attack bites again, removes the touching rider once and catches nothing extra', t => {
  const v = visit(t), { encounter, pose, hits, economy } = v;
  const bitten = reachSecondBite(v);
  encounter.update(.63 - pose.seconds);
  assert.equal(hits.length, 1);
  assert.equal(economy.transit.unpaid(0), 1);
  encounter.update(.02);
  assert.equal(pose.mode, 'bite');
  assert.equal(hits.length, 2);
  assert.equal(hits[1].kind, 'bite');
  assert.equal(hits[1].kickCatch, false);
  assert.equal(hits[1].pending, false);
  assert.ok(Math.hypot(hits[1].x - bitten.x, hits[1].z - bitten.z) < .0001);
  assert.equal(economy.transit.unpaid(0), 0);
  assert.equal(economy.transit.unpaid(1), 2);
  encounter.update(1.57 - pose.seconds);
  assert.equal(pose.mode, 'walk');
  assert.equal(hits.length, 2, 'Holding the rider must not take the bystander beside the jaws');
  assert.equal(economy.transit.unpaid(1), 2);
  assert.ok(economy.reservePackageAction(1));
  assert.ok(economy.grantPackageAction('protection-video', undefined, 1));
  encounter.update(0);
  spawnAtPose(v, 0, 1.95, 0);
  encounter.update(299.9);
  assert.equal(pose.mode, 'caged');
  assert.equal(economy.transit.unpaid(0), 1);
  assert.equal(hits.length, 2);
});

test('a save taken mid-kick by an older build resumes walking without another throw', t => {
  const before = visit(t);
  before.encounter.update(4.5);
  Object.assign(before.gameplay.state, { phase: 4, age: .2, nextKick: 1, chainedCatch: 1 });
  const after = visit(t, before.economy.save(1000));
  assert.equal(after.pose.mode, 'walk');
  assert.equal(after.gameplay.state.nextKick, undefined);
  assert.equal(after.gameplay.state.chainedCatch, undefined);
  after.encounter.update(1);
  assert.notEqual(after.pose.mode, 'kick');
  assert.equal(after.hits.length, 0);
});

test('a rider who leaves during the bite wind-up never produces a throw or costs another fare', t => {
  const v = visit(t), { encounter, pose, hits, gameplay, economy } = v;
  const target = reachSecondBite(v, 18);
  // Remove the rider through the real host before impact. Two others are still eligible in the crowd.
  assert.equal(gameplay.hitWalkers(target.x, target.z, target.x, target.z, .0001, 1, true), 1);
  assert.equal(gameplay.passengers.available, 2);
  encounter.update(1.57 - pose.seconds);
  assert.equal(pose.mode, 'walk');
  assert.equal(hits.length, 1);
  assert.equal(economy.transit.unpaid(1), 2);
});

test('successful contacts get a short ground puff or jaw flash with spatial sound', t => {
  const { scene } = visit(t);
  const cues: string[] = [];
  const fx = new DinosaurImpact({ scene, audio: { play(_tones, pan, cue) {
    assert.ok(Number.isFinite(pan) && Math.abs(pan!) <= .75);
    cues.push(cue!);
    return true;
  } } } as EventClassContext);
  t.after(() => fx.dispose());
  const { mesh } = fx, positions = mesh.geometry.getAttribute('position');
  for (const kind of ['kick', 'bite'] as const) {
    fx.show(kind, 1.2, -2.3, 0);
    assert.ok(mesh.visible);
    assert.deepEqual([mesh.position.x, mesh.position.z], [1.2, -2.3]);
    assert.equal(mesh.position.y > .75, kind === 'bite');
    const count = mesh.geometry.drawRange.count;
    assert.ok(count > 0 && count <= positions.count);
    const before = Array.from(positions.array.slice(0, count * 3));
    fx.update(.09);
    assert.ok(mesh.visible);
    assert.notDeepEqual(Array.from(positions.array.slice(0, count * 3)), before);
    fx.update(.41);
    assert.equal(mesh.visible, false);
  }
  fx.show('kick', 1, 2, 14);
  assert.equal(mesh.visible, false);
  assert.deepEqual(cues, ['kick', 'bite']);
});

for (const route of ['manual jeep', 'automated pickup'] as const) {
  test(`the ${route} route produces bites at least three seconds apart`, t => {
    assert.deepEqual(content.venue.stations.map(station => station.type), ['disc', 'disc', 'disc', 'disc']);
    const { world, session, gameplay, economy, encounter, hits } = visit(t);
    const expectedPending: boolean[] = [];
    const remove = gameplay.hitWalkers.bind(gameplay);
    t.mock.method(gameplay, 'hitWalkers', (...args: Parameters<typeof remove>) => {
      // Observe only the synchronous removal. Production or gate admissions elsewhere in this
      // frame can change these counts independently.
      const resting = economy.restingLoads.reduce((total, count) => total + count, 0);
      const unpaid = () => economy.stationIds.reduce((total, _, slot) => total + economy.transit.unpaid(slot), 0);
      const before = unpaid();
      const count = remove(...args);
      if (count) {
        const pending = resting - economy.restingLoads.reduce((total, value) => total + value, 0);
        assert.equal(count, 1);
        assert.ok(pending === 0 || pending === 1);
        assert.equal(before - unpaid(), 1 - pending);
        expectedPending.push(pending === 1);
      }
      return count;
    });
    world.resize(390, 690, 690);
    if (route === 'manual jeep') economy.buyStation(economy.stationIds[0], 1);
    else {
      economy.runtime.setBusinessLevel(economy.stationIds[1], 81);
      economy.runtime.setHostAutomation(economy.stationIds[1], true);
    }
    let active = 0, previous = -Infinity;
    const kinds = new Set<Impact>();
    const requiredHits = route === 'manual jeep' ? 4 : 2;
    for (let frame = 0; frame < 90 * 60 && hits.length < requiredHits; frame++) {
      world.update(1 / 60);
      const dt = session.takeActiveSeconds(), before = hits.length;
      active += dt;
      encounter.update(dt);
      if (route === 'manual jeep' && frame % 120 === 0 && economy.readyToWake(0)) economy.sendManualTrip(0);
      if (before === hits.length) continue;
      assert.equal(hits.length, before + 1);
      assert.equal(hits.length, expectedPending.length);
      assert.equal(hits[before].pending, expectedPending[before]);
      assert.equal(typeof hits[before].towardCamera, 'boolean');
      assert.ok(active - previous >= 3 - 1e-6, 'Two passengers disappeared inside the loss cooldown');
      previous = active;
      kinds.add(hits[before].kind);
    }
    assert.deepEqual(kinds, new Set(['bite']), 'The dinosaur only bites');
    assert.ok(hits.every(hit => !hit.kickCatch));
    assert.deepEqual(new Set(hits.map(hit => hit.towardCamera)), new Set([true, false]));
    if (route === 'manual jeep') {
      assert.deepEqual(new Set(hits.map(hit => hit.pending)), new Set([true, false]));
    }
  });
}
