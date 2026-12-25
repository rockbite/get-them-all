import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { activateBalance } from '../../src/game-data/balance/runtime';
import { bundledBalance } from '../../src/game-data/balance/source';
import { RescueRewards } from '../../src/game/minigame/RescueRewards';
import { immediateOffer, immediateRules, upgradeResetDay } from '../../src/game/session/ImmediateUpgrade';
import { dailyQuestsFlag, remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture, maxedRun, plain } from './analyticsFixture';

type Fixture = ReturnType<typeof analyticsFixture>;

function movements(f: Fixture) {
  return f.events('gems').map(({ params }) => {
    assert.equal(params.transaction_count, 1);
    assert.equal(params.game_context, 'main');
    return [params.trans_type, params.origin_type, params.origin, params.value, JSON.parse(String(params.balance)).gems];
  });
}

function failSave(f: Fixture, action: () => unknown) {
  const pending = f.game.data.analytics.pending.length;
  const gems = f.game.data.gems.toSaveString();
  f.controls.failingSave = true;
  assert.throws(action, /quota/);
  f.controls.failingSave = false;
  assert.equal(f.game.data.gems.toSaveString(), gems);
  assert.equal(f.game.data.analytics.pending.length, pending);
  assert.deepEqual(f.events('gems'), []);
}

test('only a station star credits a gem, and retrying a failed save pays it once', t => {
  const f = analyticsFixture({ rings: '1e90' }), { game } = f;
  t.after(() => game.destroy());
  const target = game.run.nextStar(0)!.level;
  while (game.run.stationLevels[0] < target - 1) assert.ok(game.buyStation(0));
  failSave(f, () => game.buyStation(0));
  assert.ok(game.buyStation(0));
  assert.deepEqual(movements(f), [['source', 'reward', 'station_star', 1, '1']]);
});

test('puzzle retries only issue the increase over a saved best, even with pending delivery', t => {
  const f = analyticsFixture();
  t.after(() => f.game.destroy());
  const rewards = new RescueRewards(f.game.inventory);
  failSave(f, () => rewards.claim(1, new BigNumber('5')));
  f.controls.accepting = false;
  assert.ok(rewards.claim(1, new BigNumber('5')));
  assert.equal(rewards.claim(1, new BigNumber('5')), false);
  assert.ok(rewards.claim(1, new BigNumber('8')));
  f.game.destroy();
  f.controls.accepting = true;
  f.reload();
  assert.deepEqual(movements(f), [
    ['source', 'reward', 'puzzle:1', 5, '5'],
    ['source', 'reward', 'puzzle:1', 3, '8'],
  ]);
});

test('the gem quest payout is distinct from a regular cash claim', t => {
  const f = analyticsFixture({ levelIndex: 3, run: maxedRun(3), levelAdmitted: 10000,
    questPayouts: { fromVisit: 4, position: 9 } }), { game } = f;
  t.after(() => game.destroy());
  const [first, second] = game.quests.active();
  failSave(f, () => game.claimQuest(first));
  assert.ok(game.claimQuest(first));
  assert.equal(game.claimQuest(first), false);
  assert.ok(game.claimQuest(second));
  assert.deepEqual(movements(f), [['source', 'reward', 'quest', 1, '1']]);
});

test('daily quest taps and automatic rollover record each credited balance, including the bonus', t => {
  const now = new Date(2026, 11, 8, 12).getTime();
  t.mock.method(Date, 'now', () => now);
  remoteConfig.setUnassignedFlag(dailyQuestsFlag, true);
  t.after(() => { remoteConfig.activate({ entries: [] }, ''); });
  const f = analyticsFixture({ levelIndex: 4 }), daily = f.game.dailyQuests;
  t.after(() => f.game.destroy());
  daily.complete();
  const { quests, dayNumber, nextResetAt } = daily.state!;
  for (const quest of quests) quest.reward = { kind: 'manager_cash', amount: new BigNumber('1') };
  quests[0].reward = { kind: 'gems', amount: new BigNumber('3') };
  quests[1].reward = { kind: 'gems', amount: new BigNumber('4') };
  daily.state!.bonus = { kind: 'gems', amount: new BigNumber('5') };
  failSave(f, () => daily.claim(1, dayNumber));
  assert.ok(daily.claim(1, dayNumber));
  assert.equal(daily.claim(1, dayNumber), undefined);
  daily.refresh(nextResetAt);
  assert.deepEqual(movements(f), [
    ['source', 'reward', 'daily_quest', 3, '3'],
    ['source', 'reward', 'daily_quest', 4, '7'],
    ['source', 'reward', 'daily_quest_bonus', 5, '12'],
  ]);
});

test('balloon and mini offer receipts use the original ad mode and the newly credited balance', t => {
  const f = analyticsFixture({ gems: '4e0' }), { game } = f;
  t.after(() => game.destroy());
  const origin = { game_context: 'lte', lte_id: 'event-7', lte_name: 'snow', balance: '{"gems":"99"}' };
  const balloon = () => game.grantBalloonOfferAd('ad', new BigNumber('6'), origin, undefined, 'gems');
  assert.equal(game.grantBalloonOfferAd('empty', BigNumber.ZERO, origin, undefined, 'gems'), false);
  failSave(f, balloon);
  assert.ok(balloon());
  assert.ok(balloon());
  assert.ok(game.grantBalloonOfferAd('rings', new BigNumber('10')));
  const mini = () => game.inventory.miniOffers.claim({ kind: 'gems', id: 'mini', amount: '5' }, 'video', 'rewarded_ad', origin);
  assert.ok(mini());
  assert.ok(mini());
  assert.deepEqual(f.events('gems').map(({ params: p }) => [p.trans_type, p.origin_type, p.origin, p.value,
    p.game_context, p.lte_id, p.lte_name, JSON.parse(String(p.balance)).gems]), [
    ['source', 'rv', 'balloon_offer', 6, 'lte', 'event-7', 'snow', '10'],
    ['source', 'rv', 'mini_offer', 5, 'lte', 'event-7', 'snow', '15'],
  ]);
});

test('a ticketed mini offer is a reward and keeps a large amount lossless', t => {
  const f = analyticsFixture(), offers = f.game.inventory.miniOffers;
  t.after(() => f.game.destroy());
  const quote = { kind: 'gems', id: 'large', amount: '1.8e1001' } as const;
  failSave(f, () => offers.claim(quote, 'ticket', 'ad_ticket'));
  assert.ok(offers.claim(quote, 'ticket', 'ad_ticket'));
  assert.ok(offers.claim(quote, 'ticket', 'ad_ticket'));
  assert.deepEqual(movements(f), [['source', 'reward', 'mini_offer', quote.amount, quote.amount]]);
});

test('a ring shop purchase reports the last gems spent once, even after a rejected save', t => {
  const f = analyticsFixture({ levelIndex: 1, gems: '3e1' }), shop = f.game.ringShop;
  t.after(() => f.game.destroy());
  const quote = shop.instantRings(new BigNumber());
  assert.equal(shop.buy('instantRings', BigNumber.ZERO), false);
  failSave(f, () => shop.buy('instantRings', quote));
  assert.ok(shop.buy('instantRings', quote));
  assert.equal(shop.buy('instantRings', quote), false);
  assert.deepEqual(movements(f), [['sink', 'shop', 'instantRings', 30, '0']]);
});

test('vault gems exclude the free unlock and report only paid ranks', t => {
  const f = analyticsFixture({ levelIndex: 4, gems: '4e1', vaultTestMode: 'on' }), vault = f.game.vault;
  t.after(() => f.game.destroy());
  assert.ok(vault.buy('vip'));
  failSave(f, () => vault.buy('remote'));
  assert.ok(vault.buy('remote'));
  assert.ok(vault.buy('vip'));
  assert.deepEqual(movements(f), [['sink', 'upgrade', 'vault_remote', 30, '10'], ['sink', 'upgrade', 'vault_vip', 10, '0']]);
});

test('a gem-priced list upgrade records its own id and price', t => {
  const balance = structuredClone(bundledBalance);
  const id = 'mutation-level-3-gem-speed';
  balance.campaignUpgrades.push({ id, campaignLevel: 3, position: 7, gems: '1e1', walkSpeed: 3 });
  activateBalance(balance);
  t.after(() => activateBalance(bundledBalance));
  const f = analyticsFixture({ levelIndex: 2, run: maxedRun(2), gems: '1e1' });
  t.after(() => f.game.destroy());
  failSave(f, () => f.game.buyUpgrade(id));
  assert.ok(f.game.buyUpgrade(id));
  assert.equal(f.game.buyUpgrade(id), false);
  assert.deepEqual(movements(f), [['sink', 'upgrade', id, 10, '0']]);
});

test('only an accepted immediate gem upgrade spends its quoted price', t => {
  const now = new Date(2026, 11, 8, 12).getTime();
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ levelIndex: 2, run: maxedRun(2), gems: '2e3',
    immediateUpgradeUses: { day: upgradeResetDay(now), count: immediateRules.dailyLimit } }), { game } = f;
  t.after(() => game.destroy());
  const minimum = new BigNumber(immediateRules.minimumRings);
  for (const row of game.run.upgradeOrder) {
    const price = game.run.upgradePrice(row.id);
    if (!price.lessThen(minimum)) break;
    game.wallet.setBalance(price);
    assert.ok(game.buyUpgrade(row.id));
  }
  const offer = immediateOffer(game);
  assert.ok(offer?.gems);
  assert.equal(game.buyImmediateUpgrade({ ...offer, gems: BigNumber.ZERO }), false);
  failSave(f, () => game.buyImmediateUpgrade(offer));
  assert.ok(game.buyImmediateUpgrade(offer));
  assert.equal(game.buyImmediateUpgrade(offer), false);
  assert.deepEqual(movements(f), [['sink', 'upgrade', offer.id, plain(offer.gems), game.data.gems.toIntegerString()]]);
});
