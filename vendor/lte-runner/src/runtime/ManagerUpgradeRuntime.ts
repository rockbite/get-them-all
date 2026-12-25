import BigNumber from "./LteBigNumber";
import { CrateRewardApplier } from "./crateRewards";
import { decimal, nonNegativeDecimal } from "./runtimeValues";
import type {
  LteBalance,
  LteCharacter,
  LteManagerUpgradeCost,
} from "./types";

export interface CharacterProgress {
  readonly id: string;
  owned: boolean;
  level: number;
}

export type ManagerUpgradeBlockReason =
  | "locked"
  | "max-level"
  | "cards"
  | "soft-currency"
  | null;

export interface ManagerUpgradeStatus {
  characterId: string;
  currentLevel: number;
  maximumLevel: number;
  nextLevel: number | null;
  cardsOwned: BigNumber;
  cardsRequired: BigNumber | null;
  softCurrencyOwned: BigNumber;
  softCurrencyRequired: BigNumber | null;
  canUpgrade: boolean;
  blockedBy: ManagerUpgradeBlockReason;
}

export interface ManagerUpgradePurchase {
  characterId: string;
  previousLevel: number;
  level: number;
  cardsSpent: BigNumber;
  softCurrencySpent: BigNumber;
}

/** Resolves balance costs and consumes the in-memory card side of manager upgrades. */
export class ManagerUpgradeRuntime {
  costMultiplier: () => number = () => 1;
  private readonly costsByKindAndRarity = new Map<
    string,
    ReadonlyMap<number, LteManagerUpgradeCost>
  >();
  private readonly costsByCharacter = new Map<string, ReadonlyMap<number, LteManagerUpgradeCost>>();

  constructor(
    balance: LteBalance,
    private readonly cards: CrateRewardApplier,
  ) {
    for (const table of balance.managerUpgrades.costs) {
      this.costsByKindAndRarity.set(
        tableKey(table.kind, table.rarity),
        new Map(table.levels.map((cost) => [cost.level, cost])),
      );
    }
    for (const character of balance.characters) {
      if (character.upgradeCosts !== undefined) {
        this.costsByCharacter.set(
          character.id,
          new Map(character.upgradeCosts.map((cost) => [cost.level, cost])),
        );
      }
    }
  }

  getStatus(
    character: LteCharacter,
    progress: Readonly<CharacterProgress>,
    softCurrency: BigNumber.Value,
  ): ManagerUpgradeStatus {
    const maximumLevel = character.cardBonuses.length;
    const cardsOwned = this.cards.getCardCount(character.id);
    const wallet = nonNegativeDecimal(softCurrency, "manager upgrade soft currency");
    if (!progress.owned) {
      return status(character.id, progress.level, maximumLevel, cardsOwned, wallet, null, null, "locked");
    }
    if (progress.level >= maximumLevel) {
      return status(character.id, progress.level, maximumLevel, cardsOwned, wallet, null, null, "max-level");
    }

    const nextLevel = progress.level + 1;
    const cost = this.requiredCost(character, nextLevel);
    const cardsRequired = decimal(cost.cards, `${character.id} level ${nextLevel} card cost`);
    const softCurrencyRequired = decimal(
      cost.softCurrency,
      `${character.id} level ${nextLevel} soft-currency cost`,
    ).times(this.costMultiplier()).integerValue(BigNumber.ROUND_CEIL);
    const blockedBy = cardsOwned.isLessThan(cardsRequired)
      ? "cards"
      : wallet.isLessThan(softCurrencyRequired)
        ? "soft-currency"
        : null;
    return status(
      character.id,
      progress.level,
      maximumLevel,
      cardsOwned,
      wallet,
      cardsRequired,
      softCurrencyRequired,
      blockedBy,
      nextLevel,
    );
  }

  purchase(
    character: LteCharacter,
    progress: CharacterProgress,
    softCurrency: BigNumber.Value,
  ): ManagerUpgradePurchase | null {
    const upgrade = this.getStatus(character, progress, softCurrency);
    if (!upgrade.canUpgrade || upgrade.nextLevel === null) return null;
    const cardsSpent = upgrade.cardsRequired;
    const softCurrencySpent = upgrade.softCurrencyRequired;
    if (cardsSpent === null || softCurrencySpent === null) {
      throw new Error(`Manager '${character.id}' has an incomplete upgrade cost.`);
    }
    if (!this.cards.spendCards(character.id, cardsSpent)) {
      throw new Error(`Manager '${character.id}' card balance changed during its upgrade.`);
    }
    const previousLevel = progress.level;
    progress.level = upgrade.nextLevel;
    return {
      characterId: character.id,
      previousLevel,
      level: progress.level,
      cardsSpent,
      softCurrencySpent,
    };
  }

  grantCards(character: LteCharacter, amount: BigNumber.Value): BigNumber {
    const quantity = nonNegativeDecimal(amount, `manager '${character.id}' card grant`);
    if (!quantity.isInteger() || !quantity.isGreaterThan(0)) {
      throw new Error(`Manager '${character.id}' card grant must be a positive integer.`);
    }
    this.cards.grantCards(character.id, quantity);
    return quantity;
  }

  private requiredCost(character: LteCharacter, level: number): LteManagerUpgradeCost {
    const table = this.costsByCharacter.get(character.id)
      ?? this.costsByKindAndRarity.get(tableKey(character.kind, character.rarity));
    const cost = table?.get(level);
    if (!cost) {
      throw new Error(
        `Manager '${character.id}' is missing ${character.kind} rarity ${character.rarity} upgrade cost for level ${level}.`,
      );
    }
    return cost;
  }
}

function status(
  characterId: string,
  currentLevel: number,
  maximumLevel: number,
  cardsOwned: BigNumber,
  softCurrencyOwned: BigNumber,
  cardsRequired: BigNumber | null,
  softCurrencyRequired: BigNumber | null,
  blockedBy: ManagerUpgradeBlockReason,
  nextLevel: number | null = null,
): ManagerUpgradeStatus {
  return {
    characterId,
    currentLevel,
    maximumLevel,
    nextLevel,
    cardsOwned,
    cardsRequired,
    softCurrencyOwned,
    softCurrencyRequired,
    canUpgrade: blockedBy === null,
    blockedBy,
  };
}

function tableKey(kind: LteCharacter["kind"], rarity: number): string {
  return `${kind}:${rarity}`;
}
