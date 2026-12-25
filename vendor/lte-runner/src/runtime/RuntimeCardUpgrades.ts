import type BigNumber from "./LteBigNumber";
import { BusinessUpgradeRuntime } from "./BusinessUpgradeRuntime";
import type { BusinessProgress } from "./businessTypes";
import type { CrateRewardApplier } from "./crateRewards";
import type { GoalRuntime } from "./GoalRuntime";
import { ManagerUpgradeRuntime, type CharacterProgress } from "./ManagerUpgradeRuntime";
import type { LteBalance, LteBusiness, LteCharacter } from "./types";

interface CardUpgradeHost {
  softCurrency: BigNumber;
  readonly goals: GoalRuntime;
}

/** Commits card purchases, wallet deductions and quest events as one runtime mutation. */
export class RuntimeCardUpgrades {
  readonly managers: ManagerUpgradeRuntime;
  readonly businesses: BusinessUpgradeRuntime;

  constructor(balance: LteBalance, cards: CrateRewardApplier, private readonly host: CardUpgradeHost) {
    this.managers = new ManagerUpgradeRuntime(balance, cards);
    this.businesses = new BusinessUpgradeRuntime(balance, cards);
  }

  upgradeCharacter(character: LteCharacter, progress: CharacterProgress): boolean {
    const purchase = this.managers.purchase(character, progress, this.host.softCurrency);
    if (!purchase) return false;
    this.spend(purchase.softCurrencySpent);
    this.host.goals.record({ type: "character-upgraded", characterId: character.id });
    return true;
  }

  upgradeBusiness(business: LteBusiness, progress: BusinessProgress): boolean {
    const cost = this.businesses.purchase(business, progress, this.host.softCurrency);
    if (cost === null) return false;
    this.spend(cost);
    this.host.goals.record({ type: "business-upgraded", businessId: business.id, count: 1 });
    return true;
  }

  private spend(amount: BigNumber): void {
    this.host.softCurrency = this.host.softCurrency.minus(amount);
    this.host.goals.record({ type: "soft-currency-spent", amount });
  }
}
