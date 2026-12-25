import type { GameAnalytics } from '../../analytics/GameAnalytics';
import { bindBalance } from '../../game-data/balance/runtime';
import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';
import { protectAdBreaksAfterPurchase } from '../../platform/ads/AdBreakPolicy';
import type { GameSession } from '../GameSession';
import { balance } from '../UpgradeCatalog';
import { premiumStarterPack } from '../boxes/StarterPack';

import { atTimerLimit, consumables, extendTimer, remainingSeconds, timedIncomeMultiplier } from '../rewards/Consumables';

let rules = balance.ringShop;
export const ringOffers = ['instantRings', 'doubleIncome', 'fivefoldIncome'] as const;
export type RingOffer = typeof ringOffers[number];
export const ringPrices = {
  instantRings: new BigNumber(rules.instantRings.gems),
  doubleIncome: new BigNumber(rules.doubleIncome.gems),
  fivefoldIncome: new BigNumber(rules.fivefoldIncome.gems),
};
export const ringBoosts = { doubleIncome: consumables.doubleIncome, fivefoldIncome: consumables.fivefoldIncome };
type Boost = keyof typeof ringBoosts;

/** Campaign fare boosts share the ad boost's settlement point, with independent expiry times. */
export class CampaignRingShop {
  constructor(private readonly game: GameSession, private readonly requireCurrent: () => void, private readonly telemetry: GameAnalytics) {}

  remaining(id: Boost, now = Date.now()) {
    return remainingSeconds(this.game.data.consumableUntil, id, now);
  }

  multiplier(now: number) {
    return this.permanentMultiplier * timedIncomeMultiplier(this.game.data.consumableUntil, now);
  }

  get ownsDoubleProfit() { return !!this.game.data.permanentProfitReceipt; }

  get permanentMultiplier() {
    const premium = this.game.data.premiumStarterReceipt ? premiumStarterPack.profitMultiplier : 1;
    return (this.ownsDoubleProfit ? 2 : 1) * premium;
  }

  grantPermanentProfit(receipt: string) {
    this.requireCurrent();
    if (!receipt) throw Error('Missing permanent profit receipt');
    const { game } = this;
    if (game.data.permanentProfitReceipt) return;
    if (game.levelFinished) throw Error('Continue to the next level first.');
    const breaks = game.data.adBreaks;
    const { playSeconds, spacingSource, purchaseProtectedUntil } = breaks;
    game.data.permanentProfitReceipt = receipt;
    protectAdBreaksAfterPurchase(breaks, Date.now(), game.interstitialConfig.cooldowns.afterPurchaseDays);
    try { game.flush(); }
    catch (error) {
      delete game.data.permanentProfitReceipt;
      Object.assign(breaks, { playSeconds, spacingSource, purchaseProtectedUntil });
      throw error;
    }
    game.upgradeRevision++;
    game.revision++;
  }

  instantRings(out: BigNumber) {
    const seconds = BigNumber.pool(rules.instantRings.seconds * balance.offlineProductionFraction * this.game.doorIncomeMultiplier);
    this.game.run.offlineProductionPerSecond(out).mul(seconds).round();
    seconds.free();
    return out;
  }

  atLimit(id: Boost, now = Date.now()) {
    return atTimerLimit(this.game.data.consumableUntil, id, now);
  }

  buy(id: RingOffer, displayedRings?: BigNumber) {
    const { game } = this;
    this.requireCurrent();
    game.dailyQuests.refresh();
    const { data, wallet } = game;
    const now = Date.now();
    if (!game.shopUnlocked || game.suspended || data.gems.lessThen(ringPrices[id])) return false;
    const timers = id === 'instantRings' ? data.consumableUntil : extendTimer(data.consumableUntil, id, now);
    if (!timers) return false;

    const previousBalance = wallet.balance(new BigNumber());
    const nextBalance = new BigNumber().set(previousBalance);
    let credited: BigNumber | undefined;
    if (id === 'instantRings') {
      const reward = credited = this.instantRings(new BigNumber());
      if (reward.compareTo(BigNumber.ZERO) <= 0 || (displayedRings && reward.compareTo(displayedRings) !== 0)) return false;
      nextBalance.add(reward);
    }
    const pending = data.analytics.pending.length;
    const before = { dailyQuests: data.dailyQuests, gems: data.gems, consumableUntil: data.consumableUntil, rings: data.rings };
    data.gems = new BigNumber().set(data.gems).sub(ringPrices[id]).round();
    if (id === 'instantRings') wallet.setBalance(nextBalance);
    else data.consumableUntil = timers;
    try {
      if (credited) game.dailyQuests.stage('rings', credited);
      this.telemetry.gems('sink', 'shop', id, ringPrices[id]);
      game.flush();
    }
    catch (error) {
      data.analytics.pending.length = pending;
      Object.assign(data, before);
      wallet.setBalance(previousBalance);
      throw error;
    }
    game.upgradeRevision++;
    game.revision++;
    return true;
  }
}

bindBalance(() => {
  rules = balance.ringShop;
  for (const id of ringOffers) ringPrices[id].set(balanceAmount(rules[id].gems));
});
