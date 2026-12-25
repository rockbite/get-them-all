import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh } from 'three/webgpu';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { Gate } from '../../src/game/Gate';
import { OfferBalloon } from '../../src/game/OfferBalloon';
import { campaignAdBreakConfig, campaignAdBreakMilestone, campaignAdBreakPolicy } from '../../src/experiments/early-game/EarlyGameAdBreak';
import { AdBreakPolicy } from '../../src/platform/ads/AdBreakPolicy';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture } from './analyticsFixture';

const door = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const levelTwo = { earlyGameEnabled: true, levelIndex: 1,
  run: { stations: [50, 1], upgrades: [], door } };

test('level 2 unlocks only when the first scavenger has gone, then stays unlocked through reloads and later offers', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture(levelTwo);
  const gate = Object.assign(f.world.gate, { root: new Group() }) as unknown as Gate;
  const balloon = new OfferBalloon(gate, undefined!);
  const body = new Mesh(), propeller = new Mesh(), counterPropeller = new Mesh();
  Object.assign(balloon, { model: { body, propeller, counterPropeller } });
  t.after(() => { balloon.dispose(); f.game.destroy(); });
  const policy = campaignAdBreakPolicy(f.game);
  policy.tick(180, now);
  assert.equal(campaignAdBreakMilestone(f.game), false, 'a scavenger that has not arrived cannot count as declined');
  f.game.tick(30);
  const until = f.game.balloonOfferUntil;
  assert.ok(until > now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  f.game.openBalloonOffer(until);
  assert.equal(campaignAdBreakMilestone(f.game), false, 'opening or dismissing the reward dialog does not end the offer');
  now = until;
  assert.equal(campaignAdBreakMilestone(f.game), false, 'the departure animation still occupies the scene');
  body.visible = false;
  assert.equal(campaignAdBreakMilestone(f.game), true);
  assert.equal(f.persisted().adBreaks.earlyGameUnlocked, true);
  assert.equal(f.game.data.adBreaks.playSeconds, 180, 'declining does not reset an already-ready cooldown');
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
  f.game.destroy();
  f.reload();
  assert.equal(campaignAdBreakMilestone(f.game), true);
  f.game.startBalloonOffer();
  body.visible = true;
  assert.equal(campaignAdBreakMilestone(f.game), true, 'a second balloon does not relock interstitials');
  f.game.jumpToLevel(2);
  assert.equal(campaignAdBreakMilestone(f.game), true, 'the level-2 unlock carries into the start of level 3');
  f.game.destroy();
  f.reload();
  assert.equal(campaignAdBreakMilestone(f.game), true);
});

test('watching the level-2 scavenger preserves the rewarded delay, then Play with Ads can show immediately', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture(levelTwo);
  t.after(() => f.game.destroy());
  let policy = campaignAdBreakPolicy(f.game);
  policy.tick(180, now);
  f.game.tick(30);
  const until = f.game.balloonOfferUntil;
  const reward = f.game.openBalloonOffer(until)!;
  // This is the same completion callback used by the native and web rewarded-ad adapters.
  policy.resetSpacing('rewarded');
  assert.ok(f.game.grantBalloonOfferAd('first-scavenger', reward, undefined, until));
  assert.equal(campaignAdBreakMilestone(f.game), true);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(60, now += 60_000);
  f.game.flush();
  f.game.destroy();
  now += 3_600_000;
  f.reload();
  assert.equal(f.game.data.adBreaks.playSeconds, 60, 'offline time does not advance spacing');
  policy = campaignAdBreakPolicy(f.game);
  policy.tick(119, now += 119_000);
  assert.equal(policy.trigger('doorUpgradeVisitFinished', now), undefined);
  policy.tick(1, now += 1000);
  assert.equal(policy.trigger('doorUpgradeVisitFinished', now), 'choice');
  assert.equal(policy.playWithAds(), true, 'the first choice requests an ad after the dialog closes');
  assert.equal(policy.eligible(now), true);
  assert.equal(policy.playWithAds(), false, 'repeated clicks cannot request another immediate ad');
  assert.equal(policy.trigger('generalUpgradeVisitFinished', now), 'ad', 'no-fill retains eligibility for the next trigger');
  policy.resetSpacing('interstitial');
  assert.equal(policy.trigger('generalUpgradeVisitFinished', now), undefined);
  policy.tick(180, now += 180_000);
  assert.equal(policy.trigger('generalUpgradeVisitFinished', now), 'ad');
  assert.equal(policy.trigger('levelFinished', now), undefined);
  assert.equal(policy.trigger('offlineEarningsCollected', now), undefined);
});

test('letting the level-2 scavenger leave saves the unlock immediately even before ad timers finish', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture(levelTwo);
  t.after(() => f.game.destroy());
  f.game.tick(30);
  assert.equal(f.game.data.haykBalloonArrival?.shown, true);
  assert.equal(campaignAdBreakMilestone(f.game), false);
  // The session fixture has no rendered balloon: after expiry it has left the scene.
  now = f.game.balloonOfferUntil;
  assert.equal(f.game.data.adBreaks.playSeconds, 0);
  assert.equal(campaignAdBreakMilestone(f.game), true);
  assert.equal(f.persisted().adBreaks.earlyGameUnlocked, true);
  assert.equal(f.game.data.levelIndex, 1, 'no level-3 progress is needed');
  assert.equal(f.game.data.adBreaks.playSeconds, 0, 'unlocking does not alter the existing ad timers');
});

test('a still-locked player unlocks at exactly 20% of level 3 without requiring scavenger history', () => {
  const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 2,
    run: { stations: [45, 0, 0], upgrades: [], door } });
  try {
    assert.equal(f.game.data.haykBalloonArrival, undefined);
    assert.equal(campaignAdBreakMilestone(f.game), false); // 44 of 224 paid ranks: 19%.
    f.game.run.upgradeStation(0);
    assert.equal(campaignAdBreakMilestone(f.game), true); // 45 of 224 paid ranks: 20%.
    f.game.destroy();
    f.reload();
    assert.equal(f.game.data.adBreaks.earlyGameUnlocked, true);
  } finally { f.game.destroy(); }
});

for (const [location, levelIndex] of [[0, 3], [0, 4], [1, 0]]) {
  test(`an existing combined save in city ${location + 1}, level ${levelIndex + 1} unlocks without old scavenger records`, () => {
    const f = analyticsFixture({ earlyGameEnabled: true, location, levelIndex });
    try {
      assert.equal(f.game.data.haykBalloonArrival, undefined);
      assert.equal(f.game.data.adBreaks.earlyGameUnlocked, undefined);
      assert.equal(campaignAdBreakMilestone(f.game), true);
      assert.equal(f.persisted().adBreaks.earlyGameUnlocked, true);
    } finally { f.game.destroy(); }
  });
}

test('finishing level 2 without a scavenger cannot use the completed run as level-3 progress', () => {
  const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 1,
    run: { stations: [50, 50], upgrades: [], door } });
  try {
    f.game.wallet.earn(BigNumber.fromSaveString('1e100'));
    assert.ok(f.game.finishLevel());
    assert.equal(campaignAdBreakMilestone(f.game), false);
    f.game.continueToNextLevel();
    assert.equal(campaignAdBreakMilestone(f.game), false);
  } finally { f.game.destroy(); }
});

test('existing Play with Ads choices are not relocked before the new fallback', () => {
  const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 2,
    adBreaks: { choiceShown: true, playSeconds: 180 } });
  try { assert.equal(campaignAdBreakMilestone(f.game), true); }
  finally { f.game.destroy(); }
});

test('a failed unlock save can retry and purchase protection remains effective after unlocking', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 3,
    adBreaks: { choiceShown: false, playSeconds: 180, purchaseProtectedUntil: now + 60_000 } });
  t.after(() => { f.controls.failingSave = false; f.game.destroy(); });
  f.controls.failingSave = true;
  assert.throws(() => campaignAdBreakMilestone(f.game), /quota/);
  assert.equal(f.game.data.adBreaks.earlyGameUnlocked, undefined);
  f.controls.failingSave = false;
  assert.equal(campaignAdBreakMilestone(f.game), true);
  const policy = campaignAdBreakPolicy(f.game);
  policy.tick(120, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  now += 60_000;
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
});

test('a completed interstitial survives reload and the remaining cooldown overlaps startup grace', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 3,
    adBreaks: { choiceShown: true, playSeconds: 180 } });
  t.after(() => f.game.destroy());
  let policy = campaignAdBreakPolicy(f.game);
  policy.resetSpacing('interstitial');
  policy.tick(20, now += 20_000);
  policy.background(now);
  f.game.destroy();
  now += 3_600_000;
  f.reload();
  policy = campaignAdBreakPolicy(f.game);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  assert.equal(f.game.data.adBreaks.spacingSource, 'interstitial');
  assert.equal(f.game.data.adBreaks.playSeconds, 20);
  policy.tick(159, now += 159_000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(1, now += 1000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
});

test('older saves with Play with Ads but no spacing source respect both timers', () => {
  const now = Date.now();
  for (const playSeconds of [0, 180]) {
    const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 3,
      adBreaks: { choiceShown: true, playSeconds } });
    try {
      const policy = campaignAdBreakPolicy(f.game);
      const wait = playSeconds === 0 ? 180 : 120;
      policy.tick(wait - 1, now);
      assert.equal(policy.trigger('doorUpgradeVisitFinished', now), undefined);
      policy.tick(1, now + 1000);
      assert.equal(policy.trigger('doorUpgradeVisitFinished', now + 1000), 'ad');
    } finally { f.game.destroy(); }
  }
});

test('a declined level-2 scavenger presents the first dialog after grace without another upgrade', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture(levelTwo);
  t.after(() => f.game.destroy());
  let policy = campaignAdBreakPolicy(f.game);
  let dialogs = 0;
  const showChoice = () => dialogs++;
  policy.introduce(now, showChoice);
  f.game.tick(30);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 0, 'the first offer must leave before introducing interstitials');
  now = f.game.balloonOfferUntil;
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 0, 'startup grace applies even without a preceding ad');
  policy.tick(120, now += 120_000);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 1, 'no upgrade-close trigger or initial ad timer is required');
  assert.equal(policy.eligible(now), true, 'the initial cooldown is waived after grace');
  assert.equal(f.game.data.adBreaks.playSeconds, 120, 'showing the choice does not fake elapsed play time');
  assert.equal(f.game.data.adBreaks.choiceShown, false, 'opening the dialog does not accept ads');
  f.game.destroy();
  f.reload();
  policy = campaignAdBreakPolicy(f.game);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 1, 'an unanswered introduction waits through fresh launch grace');
  policy.tick(120, now += 120_000);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 2, 'an unanswered introduction survives reloading');
  assert.equal(policy.playWithAds(), true);
  assert.equal(policy.eligible(now), true, 'Play with Ads can show its immediate ad after grace');
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 2, 'an accepted choice is not presented again');
  policy.resetSpacing('interstitial');
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(179, now += 179_000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(1, now += 1000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad', 'later ads keep normal spacing and triggers');
});

test('watching the scavenger delays automatic introduction until rewarded spacing ends', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture(levelTwo);
  t.after(() => f.game.destroy());
  const policy = campaignAdBreakPolicy(f.game);
  f.game.tick(30);
  const until = f.game.balloonOfferUntil;
  const reward = f.game.openBalloonOffer(until)!;
  policy.resetSpacing('rewarded');
  assert.ok(f.game.grantBalloonOfferAd('watched-scavenger', reward, undefined, until));
  let dialogs = 0;
  const showChoice = () => dialogs++;
  policy.introduce(now, showChoice);
  policy.tick(179, now += 179_000);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 0);
  policy.tick(1, now += 1000);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 1, 'the completed delay itself can present the first dialog');
  assert.equal(policy.playWithAds(), true);
  assert.equal(policy.eligible(now), true);
});

test('the first automatic dialog respects background and purchase protection', t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ ...levelTwo,
    adBreaks: { earlyGameUnlocked: true, purchaseProtectedUntil: now + 180_000 } });
  t.after(() => f.game.destroy());
  const policy = campaignAdBreakPolicy(f.game);
  let dialogs = 0;
  const showChoice = () => dialogs++;
  policy.tick(120, now += 120_000);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 0);
  policy.background(now);
  now += 60_000;
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 0);
  policy.foreground(now);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 0);
  policy.tick(30, now += 30_000);
  policy.introduce(now, showChoice);
  assert.equal(dialogs, 1);
});

test('level-3 fallback presents the first dialog at 20% without a completed upgrade visit', () => {
  const f = analyticsFixture({ earlyGameEnabled: true, levelIndex: 2,
    run: { stations: [45, 0, 0], upgrades: [], door } });
  try {
    const policy = campaignAdBreakPolicy(f.game);
    let dialogs = 0;
    const showChoice = () => dialogs++;
    policy.tick(120, Date.now());
    policy.introduce(Date.now(), showChoice);
    assert.equal(dialogs, 0);
    f.game.run.upgradeStation(0);
    policy.introduce(Date.now(), showChoice);
    assert.equal(dialogs, 1);
  } finally { f.game.destroy(); }
});

test('control still waits for its timers and an enabled gameplay trigger to introduce ads', () => {
  const f = analyticsFixture({ earlyGameEnabled: false, levelIndex: 3 });
  try {
    const policy = campaignAdBreakPolicy(f.game);
    const unexpected = () => assert.fail('control must not automatically open the introduction');
    assert.equal(policy.eligible(Date.now()), false);
    policy.introduce(Date.now(), unexpected);
    policy.tick(180, Date.now());
    policy.introduce(Date.now(), unexpected);
    assert.equal(policy.trigger('stationUpgradeVisitFinished', Date.now()), 'choice');
  } finally { f.game.destroy(); }
});

test('control retains its assigned start milestone even when old combined unlock data is present', t => {
  remoteConfig.activate({ entries: [{ key: 'interstitial_policy', kind: 'string', groups: [], test: 0,
    value: '{"start":{"campaignVenue":4,"stationProgressPercent":25}}' }] }, 'player');
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  const f = analyticsFixture({ earlyGameEnabled: false, levelIndex: 2,
    adBreaks: { earlyGameUnlocked: true, choiceShown: true, playSeconds: 180 } });
  try { assert.equal(campaignAdBreakMilestone(f.game), false); }
  finally { f.game.destroy(); }
});

for (const immediate of [undefined, false, true]) {
  test(`combined flag forces the first ad while control preserves the assigned ${immediate ?? 'default'} setting`, t => {
    remoteConfig.activate({ entries: [{ key: 'interstitial_policy', kind: 'string', groups: [], test: 0,
      value: JSON.stringify({ showImmediatelyAfterPlayWithAds: immediate,
        cooldowns: { afterRewardedAdSeconds: 240 }, triggers: { doorUpgradeVisitFinished: false } }) }] }, 'player');
    t.after(() => remoteConfig.activate({ entries: [] }, ''));
    for (const earlyGameEnabled of [false, true]) {
      const f = analyticsFixture({ earlyGameEnabled });
      try {
        const assigned = f.game.interstitialConfig;
        const resolved = campaignAdBreakConfig(f.game);
        assert.deepEqual(resolved, { ...assigned, showImmediatelyAfterPlayWithAds: earlyGameEnabled || immediate === true });
        assert.equal(assigned.showImmediatelyAfterPlayWithAds, immediate === true, 'the shared assigned config is not mutated');
        const policy = new AdBreakPolicy(f.game.data.adBreaks, f.game.flush, () => true, resolved);
        policy.tick(180, Date.now());
        assert.equal(policy.playWithAds(), earlyGameEnabled || immediate === true);
        assert.equal(f.game.data.adBreaks.playSeconds, earlyGameEnabled || immediate === true ? 180 : 0);
      } finally { f.game.destroy(); }
    }
  });
}
