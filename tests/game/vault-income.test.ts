import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { x2BoostConfigKey } from '../../src/game/session/CampaignIncomeBoost';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { campaignBoost } from '../../src/ui/IncomeBoostButton';
import { analyticsFixture, maxedRun } from './analyticsFixture';

test('Remote and TV apply to ordinary banked claims after the free tutorial segment', t => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  remoteConfig.activate({ entries: [
    { key: x2BoostConfigKey, kind: 'string', test: 1, value: '{"tutorialEnabled":true,"tutorialBoostMinutes":3}', groups: [] },
    { key: 'campaign_x2_boost_rewarded_ad_duration', kind: 'number', test: 0, value: 10, groups: [] },
  ] }, 'test');
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  const f = analyticsFixture({ levelIndex: 4, vaultRanks: { remote: 1, tv: 1 }, vaultTestMode: 'on', adTickets: '1e0' });
  const { game } = f;
  game.tutorial.reveal('income-boost');
  const tile = campaignBoost(game, () => undefined, () => false);
  assert.equal(tile.multiplier, 2);
  assert.equal(tile.offer().reward, '×2 ring income');
  assert.equal(game.incomeBoost.claimMultiplier, 2.2);
  assert.equal(game.incomeBoost.claimSeconds, 660);
  assert.ok(game.incomeBoost.activateTutorial());
  const tutorialEnd = now + 180_000;
  assert.equal(game.data.incomeBoostUntil, tutorialEnd);
  assert.equal(game.doorIncomeMultiplier, 2);
  assert.equal(tile.multiplier, 2);
  assert.equal(tile.offer().reward, '×2.2 ring income');
  assert.equal(tile.offer().detail, '11 min');
  assert.ok(game.redeemAdTicket('ticket', 'income-boost'));
  assert.ok(game.redeemAdTicket('ticket', 'income-boost'));
  assert.ok(game.grantIncomeBoostAd('next-ad'));
  const restored = f.reload(false);
  const restoredTile = campaignBoost(restored, () => undefined, () => false);
  assert.equal(restored.data.incomeBoostUntil, tutorialEnd + 1_320_000);
  assert.equal(restored.doorIncomeMultiplier, 2);
  assert.equal(restoredTile.multiplier, 2);
  assert.equal(restoredTile.offer().reward, '×2.2 ring income');
  now = tutorialEnd;
  assert.equal(restored.doorIncomeMultiplier, 2.2);
  assert.equal(restoredTile.multiplier, 2.2);
  restored.data.vaultTestMode = 'off';
  assert.equal(restored.doorIncomeMultiplier, 2);
  assert.equal(restored.incomeBoost.claimSeconds, 600);
  now += 1_320_000;
  assert.equal(restored.doorIncomeMultiplier, 1);
  restored.destroy();
});

test('Hourglass stacks with the manager cap and Knife scales only the production portion', t => {
  const now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const state = { savedAt: now - 72 * 3600_000, vaultRanks: { hourglass: 29, knife: 45 },
    managers: { firefighter: { level: 1, cards: 0 } }, managerGiftBoxes: [], stationCreditUnit: 'passengers',
    stationCredit: [4], plaza: { queued: [4], slotRemainders: [0], fares: [[[4, '1e2']]] } };
  const control = analyticsFixture({ ...state, vaultTestMode: 'off' }, false);
  const ordinary = control.game.away.report!;
  assert.equal(ordinary.capSeconds, 3 * 3600 * 1.25);
  const held = new BigNumber('200');
  assert.equal(ordinary.rings.compareTo(control.game.run.offlineProductionPerSecond(new BigNumber())
    .mul(.1 * ordinary.capSeconds!).round().add(held)), 0);
  const boosted = analyticsFixture({ ...state, vaultTestMode: 'on' }, false);
  const { game } = boosted, offer = game.away.report!;
  assert.equal(game.offlineCapSeconds, 115560 * 1.25);
  assert.equal(offer.capSeconds, game.offlineCapSeconds);
  assert.equal(offer.waiting, 4);
  assert.equal(offer.cash!.compareTo(ordinary.cash!), 0);
  const quoted = game.run.offlineProductionPerSecond(new BigNumber()).mul(offer.capSeconds!).round().add(held);
  assert.equal(offer.rings.compareTo(quoted), 0);
  game.finishAwayReport(offer, false);
  assert.equal(boosted.reload(false).wallet.rings.compareTo(quoted), 0);
  control.game.destroy();
  boosted.game.destroy();
});

test('Check pays on the committed renovation and survives retries, event returns and ranking mid-venue', () => {
  const index = 4;
  const state = { levelIndex: index, rings: levels[index].finishPrice.toSaveString(), run: maxedRun(index),
    vaultRanks: { check: 1 }, gems: '1e3' };
  const off = analyticsFixture({ ...state, vaultTestMode: 'off' }, false);
  assert.ok(off.game.finishLevel());
  assert.equal(off.persisted().rings, '0');
  off.game.destroy();
  const f = analyticsFixture({ ...state, vaultTestMode: 'on' }, false);
  f.controls.failingSave = true;
  assert.throws(() => f.game.finishLevel(), /quota/);
  assert.equal(f.game.data.levelIndex, index);
  f.controls.failingSave = false;
  assert.ok(f.game.finishLevel());
  assert.equal(f.persisted().rings, '1e2');
  const next = f.reload(false);
  assert.ok(next.wallet.spend(new BigNumber('25')));
  assert.ok(next.vault.buy('check'));
  const balance = next.wallet.toSave();
  assert.equal(next.wallet.rings.compareTo(new BigNumber('75')), 0);
  next.suspend();
  next.resume();
  assert.equal(next.wallet.toSave(), balance);
  assert.equal(f.reload(false).wallet.toSave(), balance);
  f.game.jumpToLevel(index + 2);
  assert.equal(f.game.wallet.rings.compareTo(new BigNumber('250')), 0);
  f.game.destroy();
});
