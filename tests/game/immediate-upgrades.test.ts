import assert from 'node:assert/strict';
import test from 'node:test';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { BigNumber } from '../../src/game-data/BigNumber';
import { immediateGemPrice, immediateOffer, immediateRules, upgradeResetDay } from '../../src/game/session/ImmediateUpgrade';
import { analyticsFixture, amount, maxedRun } from './analyticsFixture';

function buyIntroOffers(game: ReturnType<typeof analyticsFixture>['game']) {
  const minimum = new BigNumber(immediateRules.minimumRings);
  game.wallet.setBalance(amount(0));
  for (let row = game.run.nextUpgrades(1)[0]; row; row = game.run.nextUpgrades(1)[0]) {
    const price = game.run.upgradePrice(row.id);
    if (price.compareTo(minimum) >= 0) return;
    game.wallet.setBalance(price);
    assert.ok(game.buyUpgrade(row.id));
  }
}

function eligible() {
  const f = analyticsFixture({ levelIndex: 2, run: maxedRun(2), adTickets: '2e0', gems: '2e3' });
  buyIntroOffers(f.game);
  return f;
}

test('immediate purchase uses the next available row, starting at venue three and only while short', () => {
  assert.equal(immediateOffer(analyticsFixture({levelIndex: 1}).game), undefined);
  const {game} = eligible(), offer = immediateOffer(game)!;
  assert.equal(offer.id, game.run.nextUpgrades(1)[0].id);
  assert.equal(offer.remaining, 3);
  assert.equal(offer.gems, undefined);
  assert.equal(game.grantUpgradeAd('wrong-venue', {...offer, venue: 4}), false);
  game.wallet.setBalance(game.run.upgradePrice(offer.id));
  assert.equal(immediateOffer(game), undefined);
  assert.equal(game.redeemAdTicket('stale', 'immediate-upgrade', offer), false);
  assert.equal(game.data.adTickets.toIntegerString(), '2');
  // A reward already earned during playback still lands on its original row.
  assert.ok(game.grantUpgradeAd('video', offer));
  assert.ok(game.wallet.canAfford(game.run.upgradePrice(offer.id)));
  game.destroy();
});

test('tickets and video share three daily slots across restart and venue changes; a failed write uses none', async () => {
  const f = eligible(), {game} = f;
  const ads = ticketedRewardedAds(game, () => undefined);
  const first = immediateOffer(game)!;
  f.controls.failingSave = true;
  await assert.rejects(ads.show('immediate-upgrade', first), /quota/);
  assert.ok(!game.run.has(first.id));
  assert.equal(game.data.immediateUpgradeUses, undefined);
  assert.equal(game.data.adTickets.toIntegerString(), '2');
  f.controls.failingSave = false;
  assert.equal(await ads.show('immediate-upgrade', first), 'granted');
  assert.equal(await ads.show('immediate-upgrade', first), 'unavailable');
  assert.equal(game.data.adTickets.toIntegerString(), '1');
  const second = immediateOffer(game)!;
  assert.ok(game.grantUpgradeAd('watched', second));
  const reloaded = f.reload();
  assert.ok(reloaded.grantUpgradeAd('watched', second));
  const third = immediateOffer(reloaded)!;
  assert.equal(third.remaining, 1);
  assert.ok(reloaded.grantUpgradeAd('third', third));
  const gem = immediateOffer(reloaded)!;
  assert.ok(gem.gems);
  assert.equal(reloaded.grantUpgradeAd('fourth', gem), false);
  const balance = reloaded.data.gems.toSaveString();
  f.controls.failingSave = true;
  assert.throws(() => reloaded.buyImmediateUpgrade(gem), /quota/);
  assert.equal(reloaded.data.gems.toSaveString(), balance);
  assert.ok(!reloaded.run.has(gem.id));
  f.controls.failingSave = false;
  assert.equal(reloaded.buyImmediateUpgrade({...gem, gems: amount(1)}), false);
  assert.ok(reloaded.buyImmediateUpgrade(gem));
  assert.equal(reloaded.buyImmediateUpgrade(gem), false);
  assert.equal(reloaded.data.gems.compareTo(BigNumber.fromSaveString(balance).sub(gem.gems)), 0);
  assert.equal(reloaded.wallet.rings.toSaveString(), '0');
  assert.equal(f.events('reward_claim').length, 3);
  assert.equal(reloaded.data.immediateUpgradeUses?.count, 3);
  reloaded.jumpToLevel(3);
  assert.equal(reloaded.data.immediateUpgradeUses?.count, 3);
  reloaded.data.immediateUpgradeUses!.day -= 86_400_000;
  buyIntroOffers(reloaded);
  assert.equal(immediateOffer(reloaded)?.remaining, 3);
  reloaded.destroy();
});

test('late rows use gems even with all daily slots available; reset occurs at local 04:00', () => {
  const {game} = eligible();
  for (;;) {
    const offer = immediateOffer(game)!;
    assert.equal(offer.remaining, 3);
    const row = game.run.nextUpgrades(1)[0];
    const progress = game.run.upgradeOrder.indexOf(row) / game.run.upgradeOrder.length;
    if (progress >= .7) { assert.ok(offer.gems); break; }
    assert.equal(offer.gems, undefined);
    game.wallet.setBalance(game.run.upgradePrice(row.id));
    assert.ok(game.buyUpgrade(row.id));
  }
  const before = new Date(2026, 11, 2, 3, 59, 59, 999), after = new Date(2026, 11, 2, 4);
  assert.equal(upgradeResetDay(+before), +new Date(2026, 11, 1, 4));
  assert.equal(upgradeResetDay(+after), +after);
  game.destroy();
});

test('gem pricing truncates to whole gems before rounding up to a pack and caps huge ring amounts', () => {
  const pack = amount(300);
  for (const [price, gems] of [[1, 30], [300, 30], [309, 30], [310, 60], [610, 90], [20000, 1050]]) {
    assert.equal(immediateGemPrice(amount(price), pack).toIntegerString(), String(gems));
  }
  assert.equal(immediateGemPrice(BigNumber.fromSaveString('1e600'), pack).toIntegerString(), '1050');
  assert.equal(immediateGemPrice(amount(300), amount(0)).toIntegerString(), '1050');
});
