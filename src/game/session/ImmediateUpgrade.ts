import { bindBalance } from '../../game-data/balance/runtime';
import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';
import type { UpgradeTarget } from '../../app/RewardedAds';
import type { GameSession } from '../GameSession';
import { balance } from '../UpgradeCatalog';
import { ringPrices } from './CampaignRingShop';

export let immediateRules = balance.immediateUpgrade;
const oneGem = new BigNumber('1');
const minimum = new BigNumber(immediateRules.minimumRings);
const cap = new BigNumber(immediateRules.maxGems);

export interface ImmediateOffer extends UpgradeTarget {
  day: number;
  remaining: number;
  /** Present only when gems are the offered tender. */
  gems?: BigNumber;
}

export function upgradeResetDay(now: number, resetHour = immediateRules.resetHour) {
  const boundary = new Date(now);
  boundary.setHours(resetHour, 0, 0, 0);
  if (boundary.getTime() > now) boundary.setDate(boundary.getDate() - 1);
  return boundary.getTime();
}

/** Full perk price at the shop exchange rate, truncated to whole gems then rounded up to a pack. */
export function immediateGemPrice(price: BigNumber, packRings: BigNumber) {
  const step = ringPrices.instantRings;
  if (packRings.compareTo(BigNumber.ZERO) <= 0) return new BigNumber().set(cap);
  const rate = BigNumber.pool(price).mul(step).div(packRings);
  if (rate.compareTo(cap) >= 0) { rate.free(); return new BigNumber().set(cap); }
  const nextWholeGem = BigNumber.pool();
  const gems = new BigNumber().set(step);
  // A 30-gem tier covers every raw quote below 31, including 30.99.
  // Compare against whole thresholds so decimal division noise cannot move an exact boundary down a tier.
  while (gems.lessThen(cap) && rate.compareTo(nextWholeGem.set(gems).add(oneGem)) >= 0) gems.add(step);
  rate.free();
  nextWholeGem.free();
  return gems.lessThen(cap) ? gems : gems.set(cap);
}

export function immediateOffer(game: GameSession, earned?: UpgradeTarget): ImmediateOffer | undefined {
  const venue = game.cityPosition().absoluteLevel;
  if (game.levelFinished || venue < immediateRules.firstVenue) return;
  const { run } = game;
  const next = run.nextUpgrades(1)[0];
  if (!next || next.gemOffer || (earned && (earned.id !== next.id || earned.venue !== venue))) return;
  const price = run.upgradePrice(next.id);
  // A completed video still awards the quoted perk if rings arrived during playback.
  if (price.lessThen(minimum) || (!earned && game.wallet.canAfford(price))) return;
  const day = upgradeResetDay(Date.now()), uses = game.data.immediateUpgradeUses;
  const remaining = Math.max(0, immediateRules.dailyLimit - (uses && uses.day >= day ? uses.count : 0));
  const offer = { id: next.id, venue, remaining, day };
  if (remaining && run.upgradeOrder.indexOf(next) * 100 < immediateRules.rewardedPercent * run.upgradeOrder.length) return offer;
  const rings = game.ringShop.instantRings(BigNumber.pool());
  const gems = immediateGemPrice(price, rings);
  rings.free();
  return { ...offer, gems };
}

bindBalance(() => {
  immediateRules = balance.immediateUpgrade;
  minimum.set(balanceAmount(immediateRules.minimumRings)); cap.set(balanceAmount(immediateRules.maxGems));
});
