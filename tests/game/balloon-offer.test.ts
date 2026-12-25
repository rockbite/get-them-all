import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite } from 'pixi.js';
import type { HudKit } from '../../src/ui/HudKit';
import { BalloonOfferButton } from '../../src/ui/BalloonOfferButton';
import type { VideoOffer } from '../../src/ui/AdBreakDialog';
import { haykBalloonKey } from '../../src/experiments/hayk-balloon/HaykBalloonExperiment';
import { BigNumber } from '../../src/game-data/BigNumber';
import { formatRings } from '../../src/game-data/formatAmount';
import { fulfillBalloonReward } from '../../src/platform/GameAds';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { balance } from '../../src/game/UpgradeCatalog';
import { levels } from '../../src/game/economy/Balance';
import type { GameSession } from '../../src/game/GameSession';
import { amount, analyticsFixture } from './analyticsFixture';

/** A tenth of 500 seconds of what the stations produce now, in whole rings. The boost doubles production. */
function quote(game: GameSession, boost = 1) {
  const reward = game.run.productionPerSecond(new BigNumber()).mul(50 * boost).round();
  return reward.compareToNumber(1) < 0 ? reward.set(1) : reward;
}

for (const mode of [undefined, 'off', 'on', 'combined', 'remote-on', 'remote-off'] as const) {
  const treatment = mode === 'on' || mode === 'combined' || mode === 'remote-on';
  test(`${mode ?? 'default'} campaign locks the quote ${treatment ? 'on first display' : 'only on selection'}`, t => {
    if (mode === 'remote-on' || mode === 'remote-off') {
      remoteConfig.activate({ entries: [{ key: haykBalloonKey, kind: 'flag', value: treatment, groups: [], test: 0 }] }, 'player');
      t.after(() => remoteConfig.activate({ entries: [] }, ''));
    }
    const override = mode === 'combined' ? 'off' : mode === 'on' || mode === 'off' ? mode : undefined;
    const f = analyticsFixture({ levelIndex: 2, haykBalloonTestMode: override, earlyGameEnabled: mode === 'combined',
      tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
    const world = Object.assign(f.world, { balloonOfferVisible: false });
    let displayed = '', dialog!: VideoOffer;
    const icons: string[] = [];
    const kit = {
      panel: (parent: Container) => parent.addChild(new Sprite()),
      icon: (parent: Container, alias: string) => { icons.push(alias); return parent.addChild(new Sprite()); },
      label: (parent: Container) => {
        const label = parent.addChild(new Sprite());
        Object.defineProperty(label, 'text', { set(text: string) { if (!text.includes(':')) displayed = text; } });
        return label;
      },
      offerTile: () => ({ setValue(text: string) { displayed = text; }, setRewardBadge() {} }),
      offerCountdown: () => () => {} } as unknown as HudKit;
    const button = BalloonOfferButton.campaign(f.game, kit, () => ({ isReady: () => true, show: async () => 'rewarded' }),
      offer => { dialog = offer; });
    t.after(() => { button.destroy(); f.game.destroy(); });
    assert.ok(icons.includes('balloon-capsule'), 'every campaign variant uses the violet capsule');
    const open = t.mock.method(f.game, 'openBalloonOffer');
    f.game.startBalloonOffer();
    const until = f.game.balloonOfferUntil, scheduled = f.game.balloonOfferAmount!;
    button.update(.5);
    assert.equal(open.mock.callCount(), 0, 'the balloon is still flying into view');
    f.game.run.upgradeStation(0);
    f.game.data.incomeBoostUntil = Date.now() + 300_000;
    const expected = f.game.run.productionPerSecond(new BigNumber())
      .mul(new BigNumber(treatment ? '220' : '50')).mul(new BigNumber('2')).round();
    assert.ok(expected.compareTo(scheduled) > 0);
    world.balloonOfferVisible = true;
    // No simulation tick between the upgrade/boost and the first visible display.
    button.update(.5);
    const shown = f.game.balloonOfferAmount!;
    assert.equal(shown.compareTo(treatment ? expected : scheduled), 0);
    assert.equal(displayed, formatRings(shown));
    assert.equal(open.mock.callCount(), treatment ? 1 : 0);
    assert.equal(f.persisted().balloonOffer.liveQuote, treatment ? undefined : true);

    f.game.run.upgradeStation(0);
    f.game.data.incomeBoostUntil = 0;
    f.game.tick(.1);
    button.update(.5);
    button.layout(10);
    button.update(.5);
    assert.equal(open.mock.callCount(), treatment ? 1 : 0, 'layout must not finalize the quote again');
    const selected = f.game.balloonOfferAmount!;
    if (treatment) assert.equal(selected, shown);
    else {
      assert.notEqual(selected, shown, 'base quotes continue updating after display');
      assert.ok(selected.equals(quote(f.game)));
      assert.equal(f.persisted().balloonOffer.liveQuote, true);
    }
    button.openOffer(until);
    assert.equal(dialog.payout!.amount, selected);
    assert.equal(dialog.watchLabel, treatment ? 'Claim' : undefined);
    assert.equal(dialog.description, treatment ? 'Claim free rings from balloon!' : `Collect ${formatRings(selected)} rings from this balloon.`);
    if (treatment) assert.equal(dialog.descriptionParts?.map(part => part.text).join(''), dialog.description);
    else assert.equal(dialog.descriptionParts, undefined);
    assert.equal(f.persisted().balloonOffer.liveQuote, undefined);
    return dialog.watch().then(() => {
      assert.equal(f.game.wallet.rings.compareTo(selected), 0);
    });
  });
}

test('the third venue introduces the balloon after 60 active seconds and stays for 15 seconds', t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture();
  f.game.tick(60);
  f.game.startBalloonOffer(amount(20));
  assert.equal(f.game.balloonOfferRings, undefined);
  assert.equal(f.game.data.balloonCooldown, 60);
  f.game.jumpToLevel(1);
  f.game.tutorial.reveal('balloon-offer'); // Older saves could already have this flag.
  f.game.tick(60);
  assert.equal(f.game.balloonOfferRings, undefined);
  assert.equal(f.game.data.balloonCooldown, 60);
  f.game.jumpToLevel(2);
  const second = () => {
    now += 1000;
    for (let frame = 0; frame < 60; frame++) f.game.tick(1 / 60);
  };

  for (let i = 0; i < 30; i++) second();
  f.game.destroy();
  now += 3600000;
  f.reload();
  for (let i = 0; i < 29; i++) second();
  assert.equal(f.game.balloonOfferRings, undefined);
  second();
  const offered = quote(f.game);
  assert.ok(offered.compareToNumber(1) > 0);
  assert.ok(f.game.balloonOfferRings!.equals(offered));
  assert.equal(f.game.balloonOfferSeconds, 15);
  const until = f.game.balloonOfferUntil;
  f.game.destroy();
  f.reload();
  assert.equal(f.game.balloonOfferUntil, until);
  now = until - 1;
  assert.ok(f.game.balloonOfferRings!.equals(offered));
  now = until;
  assert.equal(f.game.balloonOfferRings, undefined);

  for (let i = 0; i < 59; i++) second();
  assert.equal(f.game.balloonOfferRings, undefined);
  second();
  assert.ok(f.game.balloonOfferRings!.equals(offered));
  f.game.destroy();
});

test('a balloon reprices through selection, then pays the displayed quote and restarts its cooldown', () => {
  const door = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
  const f = analyticsFixture({ levelIndex: 2, run: { stations: [3, 2, 0], upgrades: [], door }, balloonCooldown: 1,
    tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
  f.game.canStartBalloonOffer = () => false;
  f.game.tick(1);
  assert.equal(f.game.balloonOfferRings, undefined);
  f.game.canStartBalloonOffer = () => true;
  f.game.tick(1 / 60);
  const offered = quote(f.game), offer = f.game.balloonOfferRings!;
  assert.ok(offer.equals(offered));
  // Activate the boost after the balloon has arrived and open it before another simulation tick.
  f.game.data.incomeBoostUntil = Date.now() + 300000;
  const selected = f.game.openBalloonOffer(f.game.balloonOfferUntil)!;
  assert.ok(selected.equals(quote(f.game, 2)));
  assert.equal(f.game.balloonOfferRings, selected);
  f.game.data.incomeBoostUntil = 0;
  f.game.tick(1 / 60);
  assert.equal(f.game.balloonOfferRings, selected);
  assert(f.game.grantBalloonOfferAd('paid', selected, undefined, f.game.balloonOfferUntil));
  assert.ok(f.game.wallet.rings.equals(selected));
  f.game.data.incomeBoostUntil = Date.now() + 300000;
  assert.equal(f.persisted().balloonOffer, undefined);
  assert.equal(f.persisted().balloonCooldown, 60);
  for (let i = 0; i < 59; i++) f.game.tick(1);
  assert.equal(f.game.balloonOfferRings, undefined);
  f.game.tick(1);
  assert.ok(f.game.balloonOfferRings!.equals(quote(f.game, 2)));
  assert.ok(quote(f.game, 2).compareTo(offered) > 0);
  f.game.destroy();
});

test('the campaign multiplier scales ring quotes across venues and cities, and pays the locked quote', t => {
  const key = 'balloon_reward_multiplier';
  const uses: string[] = [];
  remoteConfig.activate({ entries: [{ key, kind: 'number', value: 1, test: 1,
    groups: [{ name: 'B', percent: 100, value: 2.5 }] }] }, 'player', group => uses.push(group.key));
  t.after(() => remoteConfig.activate({ entries: [] }, ''));

  const multiplier = new BigNumber('2.5');
  for (const [location, levelIndex] of [[0, 3], [1, 0], [1, 2]]) {
    const f = analyticsFixture({ location, levelIndex });
    f.game.previewBalloonOffer();
    assert.ok(f.game.balloonOfferRings!.equals(quote(f.game).mul(multiplier).round()));
    assert.deepEqual(uses, [key]);
    f.game.destroy();
  }

  const f = analyticsFixture({ levelIndex: 2, tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
  f.game.startBalloonOffer();
  assert.ok(f.game.balloonOfferRings!.equals(quote(f.game).mul(multiplier).round()));
  f.game.data.incomeBoostUntil = Date.now() + 300_000;
  const until = f.game.balloonOfferUntil;
  const selected = f.game.openBalloonOffer(until)!;
  assert.ok(selected.equals(quote(f.game, 2).mul(multiplier).round()));
  assert.deepEqual(uses, [key]);
  f.game.destroy();
  remoteConfig.activate({ entries: [] }, '');
  f.reload();
  assert.ok(f.game.balloonRewardRings!.equals(selected));
  assert.ok(f.game.grantBalloonOfferAd('scavenger', selected, undefined, until));
  assert.ok(f.game.wallet.rings.equals(selected));
  f.game.destroy();
});

test('both balloon formulas match the desktop QA state and pay the selected quote across a relaunch', t => {
  const formula = { key: 'balloon_formula', kind: 'string' as const, value: 'Eatventure', test: 0, groups: [] };
  const multiplier = { key: 'balloon_reward_multiplier', kind: 'number' as const, value: 3, test: 0, groups: [] };
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  const door = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
  // The next unbought shop row in the recording was the 15M global ×5.
  const shop = levels[2].upgrades;
  const upgrades = shop.slice(0, shop.findIndex(row => row.id === 'all-value-1')).map(row => row.id);
  const run = { stations: [69, 42, 21], door, upgrades };
  for (const [entries, rings] of [[[], '13192520'], [[formula], '2495857'], [[formula, multiplier], '7487571']] as const) {
    remoteConfig.activate({ entries: [...entries] }, 'player');
    const f = analyticsFixture({ levelIndex: 2, managerGiftBoxes: [], managers: { 'rail-conductor': { level: 2, cards: 0 } },
      run, incomeBoostUntil: Date.now() + 300_000, tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
    f.game.startBalloonOffer();
    const until = f.game.balloonOfferUntil;
    const selected = f.game.openBalloonOffer(until)!;
    const expected = new BigNumber(rings);
    assert.ok(selected.equals(expected), selected.toSaveString());
    f.game.destroy();
    remoteConfig.activate({ entries: [] }, 'player');
    f.reload();
    assert.ok(f.game.grantBalloonOfferAd('eatventure', selected, undefined, until));
    assert.ok(f.game.wallet.rings.equals(expected));
    f.game.destroy();
  }
});

test('a departing balloon opens after HUD expiry and its displayed reward survives a delayed checkout', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const f = analyticsFixture({ levelIndex: 2, adTickets: '1e0', tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
  f.game.startBalloonOffer();
  const until = f.game.balloonOfferUntil;
  t.mock.timers.tick(f.game.balloonOfferSeconds * 1000);
  f.game.tick(.1);
  assert.equal(f.game.balloonOfferRings, undefined);
  const selected = f.game.openBalloonOffer(until);
  assert.ok(selected);
  f.game.canStartBalloonOffer = () => false; // The reward dialog is on screen.
  f.game.data.incomeBoostUntil = Date.now() + 300_000;
  t.mock.timers.tick(61_000);
  f.game.tick(61);
  assert.equal(f.game.balloonRewardRings, selected);
  assert.ok(f.game.redeemAdTicket('departure', 'balloon-offer', selected));
  assert.ok(f.game.wallet.rings.equals(selected));
  assert.equal(f.game.openBalloonOffer(until), undefined);
  f.game.destroy();
});

test('the debug preview flies an offer before the balloon is introduced, and a started one waits for it', () => {
  const f = analyticsFixture();
  for (const rings of [0, -3, NaN, Infinity]) f.game.previewBalloonOffer(rings);
  f.game.startBalloonOffer();
  assert.equal(f.game.balloonOfferRings, undefined);
  f.game.previewBalloonOffer(12);
  assert.ok(f.game.balloonOfferRings!.equals(amount(12)));
  assert.equal(f.game.balloonOfferSeconds, balance.balloonVisitSeconds);
  f.game.previewBalloonOffer();
  assert.ok(f.game.balloonOfferRings!.equals(quote(f.game)));
  f.game.destroy();
});

test('a gem balloon rolls once, survives resume, and atomically spends one ticket for its six gems', t => {
  const f = analyticsFixture({ levelIndex: 3, vaultRanks: { pickaxe: 1, suitcase: 45 }, vaultTestMode: 'on',
    gems: '4e0', rings: '3e1', adTickets: '1e0', tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
  const roll = t.mock.method(Math, 'random', () => .09);
  f.game.startBalloonOffer();
  const until = f.game.balloonOfferUntil;
  assert.deepEqual(f.persisted().balloonOffer, { gems: '6e0', until, seconds: balance.balloonVisitSeconds });
  roll.mock.mockImplementation(() => .99);
  f.game.destroy();
  f.reload();
  assert.equal(f.game.balloonCurrency, 'gems');
  const selected = f.game.openBalloonOffer(until)!;
  assert.ok(selected.equals(amount(6)));
  f.game.data.incomeBoostUntil = Date.now() + 300_000;
  assert.equal(f.game.openBalloonOffer(until), selected);
  f.controls.failingSave = true;
  assert.throws(() => f.game.redeemAdTicket('gem-ticket', 'balloon-offer', selected));
  assert.ok(f.game.data.gems.equals(amount(4)));
  assert.ok(f.game.data.adTickets.equals(amount(1)));
  assert.equal(f.game.balloonOfferAmount, selected);
  f.controls.failingSave = false;
  assert.ok(f.game.redeemAdTicket('gem-ticket', 'balloon-offer', selected));
  assert.ok(f.game.redeemAdTicket('gem-ticket', 'balloon-offer', selected));
  assert.deepEqual([f.persisted().gems, f.persisted().adTickets, f.persisted().rings, f.persisted().balloonOffer],
    ['1e1', '0', '3e1', undefined]);
  const claims = f.events('reward_claim').filter(e => e.params.reward_id === 'balloon_offer');
  assert.deepEqual(claims.map(e => [e.params.reward_type, e.params.value, e.params.source]), [['gems', 6, 'ad_ticket']]);
  f.game.destroy();
});

test('native gem receipt recovers after expiry and leaves the next live cargo balloon intact', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const f = analyticsFixture({ levelIndex: 2, vaultRanks: { pickaxe: 1, suitcase: 45 }, vaultTestMode: 'on',
    tutorials: { revealed: ['balloon-offer'], dismissed: [] }, gems: '0', rings: '0' });
  const key = 'balloon_reward_multiplier', uses: string[] = [];
  remoteConfig.activate({ entries: [{ key, kind: 'number', value: 1, test: 1,
    groups: [{ name: 'B', percent: 100, value: 3 }] }] }, 'player', group => uses.push(group.key));
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  const roll = t.mock.method(Math, 'random', () => 0);
  f.game.startBalloonOffer();
  const until = f.game.balloonOfferUntil;
  const selected = f.game.openBalloonOffer(until)!;
  const receipt = JSON.stringify({ createdAt: f.game.data.createdAt, gems: selected.toSaveString(), offerUntil: until });
  assert.deepEqual(uses, []);
  assert.equal(f.game.grantBalloonOfferAd('wrong-type', selected, undefined, until, 'rings'), false);
  f.game.destroy();
  t.mock.timers.tick(60_000);
  f.reload();
  roll.mock.mockImplementation(() => .1);
  f.game.startBalloonOffer();
  const cargo = f.game.openBalloonOffer(f.game.balloonOfferUntil)!;
  assert.ok(cargo.equals(f.game.run.productionPerSecond(new BigNumber()).mul(500).round().mul(3).round()));
  assert.deepEqual(uses, [key]);
  assert.ok(fulfillBalloonReward(f.game, 'gem-video', receipt));
  assert.ok(fulfillBalloonReward(f.game, 'gem-video', receipt));
  assert.ok(f.game.data.gems.equals(amount(6)));
  assert.ok(f.game.wallet.rings.equals(BigNumber.ZERO));
  assert.equal(f.game.balloonOfferAmount, cargo);
  const ringReceipt = JSON.stringify({ createdAt: f.game.data.createdAt, rings: cargo.toSaveString(), offerUntil: f.game.balloonOfferUntil });
  assert.ok(fulfillBalloonReward(f.game, 'cash-video', ringReceipt));
  assert.ok(f.game.wallet.rings.equals(cargo));
  const claims = f.events('reward_claim').filter(e => e.params.reward_id === 'balloon_offer');
  assert.deepEqual(claims.map(e => [e.params.reward_type, e.params.source]), [['gems', 'rewarded_ad'], ['rings', 'rewarded_ad']]);
  f.game.destroy();
});

test('the campaign HUD advertises gems and settles its original quote when the web ad completes', async t => {
  const f = analyticsFixture({ levelIndex: 3, vaultTestMode: 'on', vaultRanks: { pickaxe: 14 },
    tutorials: { revealed: ['balloon-offer'], dismissed: [] }, gems: '0' });
  t.mock.method(Math, 'random', () => 0);
  f.game.startBalloonOffer();
  const until = f.game.balloonOfferUntil;
  Object.assign(f.world, { balloonOfferVisible: true });
  let icon: string | undefined, offer!: VideoOffer;
  // The capsule's art and labels. The value's currency icon is the only one the HUD swaps here.
  const labels: { text: string }[] = [];
  const kit = {
    panel: (parent: Container) => parent.addChild(new Sprite()),
    icon: (parent: Container) => parent.addChild(new Sprite()),
    setIcon: (_sprite: Sprite, alias: string) => { icon = alias; },
    label: (parent: Container, text: string) => {
      const label = Object.assign(parent.addChild(new Container()), { text, anchor: { set() {} } });
      labels.push(label);
      return label;
    },
  } as unknown as HudKit;
  const button = BalloonOfferButton.campaign(f.game, kit, () => ({ isReady: () => true, show: async () => {
    f.game.startBalloonOffer(amount(23), 60);
    return 'rewarded';
  } }), next => { offer = next; });
  button.update(.5);
  assert.equal(icon, 'gem');
  assert.ok(labels.some(label => label.text === '6'));
  button.openOffer(until);
  assert.deepEqual([offer.icon, offer.reward, offer.description, offer.payout?.currency],
    ['gem', '6 gems', 'Collect 6 gems from this balloon.', 'gems']);
  assert.equal(await offer.watch(), undefined);
  assert.ok(f.game.data.gems.equals(amount(6)));
  assert.ok(f.game.wallet.rings.equals(BigNumber.ZERO));
  assert.ok(f.game.balloonOfferAmount!.equals(amount(23)));
  button.destroy();
  f.game.destroy();
});
