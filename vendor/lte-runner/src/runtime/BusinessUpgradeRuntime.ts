import BigNumber from "./LteBigNumber";
import type { BusinessProgress } from "./businessTypes";
import type { CrateRewardApplier } from "./crateRewards";
import type { LteBalance, LteBusiness, LteManagerUpgradeCost } from "./types";

export type BusinessUpgradeBlockReason =
  | "locked" | "max-level" | "unconfigured" | "cards" | "soft-currency" | null;

export interface BusinessUpgradeStatus {
  businessId: string;
  currentLevel: number;
  maximumLevel: number;
  nextLevel: number | null;
  cardsOwned: BigNumber;
  cardsRequired: BigNumber | null;
  softCurrencyOwned: BigNumber;
  softCurrencyRequired: BigNumber | null;
  canUpgrade: boolean;
  blockedBy: BusinessUpgradeBlockReason;
}

/** Station card requirements, independent of customer levels and manager upgrades. */
export class BusinessUpgradeRuntime {
  private readonly costs = new Map<number, ReadonlyMap<number, LteManagerUpgradeCost>>();

  constructor(balance: LteBalance, private readonly cards: CrateRewardApplier) {
    for (const table of balance.businessUpgrades?.costs ?? []) {
      this.costs.set(table.rarity, new Map(table.levels.map((cost) => [cost.level, cost])));
    }
  }

  getStatus(business: LteBusiness, progress: Readonly<BusinessProgress>, wallet: BigNumber): BusinessUpgradeStatus {
    const maximumLevel = business.cardBonuses.length;
    const nextLevel = progress.cardLevel < maximumLevel ? progress.cardLevel + 1 : null;
    const cost = nextLevel === null ? null : this.costs.get(business.rarity)?.get(nextLevel);
    const cardsOwned = this.cards.getCardCount(business.id);
    const cardsRequired = cost ? new BigNumber(cost.cards) : null;
    const softCurrencyRequired = cost ? new BigNumber(cost.softCurrency) : null;
    const blockedBy = progress.level === 0 ? "locked"
      : nextLevel === null ? "max-level"
        : cost === undefined ? "unconfigured"
        : cardsRequired !== null && cardsOwned.lt(cardsRequired) ? "cards"
          : softCurrencyRequired !== null && wallet.lt(softCurrencyRequired) ? "soft-currency" : null;
    return {
      businessId: business.id, currentLevel: progress.cardLevel, maximumLevel, nextLevel,
      cardsOwned, cardsRequired, softCurrencyOwned: wallet, softCurrencyRequired,
      canUpgrade: blockedBy === null, blockedBy,
    };
  }

  purchase(business: LteBusiness, progress: BusinessProgress, wallet: BigNumber): BigNumber | null {
    const status = this.getStatus(business, progress, wallet);
    if (!status.canUpgrade || status.nextLevel === null) return null;
    if (!status.cardsRequired || !status.softCurrencyRequired) throw new Error("Incomplete station upgrade cost.");
    if (!this.cards.spendCards(business.id, status.cardsRequired)) throw new Error("Station cards changed during upgrade.");
    progress.cardLevel = status.nextLevel;
    return status.softCurrencyRequired;
  }
}
