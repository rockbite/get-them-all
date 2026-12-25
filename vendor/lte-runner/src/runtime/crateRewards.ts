import BigNumber from "./LteBigNumber";
import type { CrateReward } from "./CrateRuntime";
import type { GoalRuntime } from "./GoalRuntime";
import { nonNegativeDecimal } from "./runtimeValues";
import type { LteBalance } from "./types";

export interface CardInventorySnapshot {
  version: 1;
  cards: Array<{ id: string; count: string }>;
}

export interface CardInventorySnapshotSource {
  snapshot(): CardInventorySnapshot;
}

interface CrateRewardHost {
  cash: BigNumber;
  softCurrency: BigNumber;
  hardCurrency: BigNumber;
  lifetimeCashEarned: BigNumber;
  readonly goals: GoalRuntime;
  setCharacter(id: string, owned: boolean, level: number): void;
}

const ZERO = new BigNumber(0);

/** Applies rolled rewards while keeping the runner's in-memory card ledger. */
export class CrateRewardApplier {
  private readonly cardInventory = new Map<string, BigNumber>();
  private readonly allowedCardIds = new Set<string>();
  private readonly firstCardUnlockIds = new Set<string>();

  constructor(balance: LteBalance, private readonly onFirstCard?: (id: string) => void) {
    for (const business of balance.businesses) this.allowedCardIds.add(business.id);
    for (const character of balance.characters) {
      this.allowedCardIds.add(character.id);
      if (character.unlockOnFirstCard) this.firstCardUnlockIds.add(character.id);
    }
    for (const costume of balance.costumes) this.allowedCardIds.add(costume.id);
  }

  getCardCount(assetId: string): BigNumber {
    return this.cardInventory.get(assetId) ?? ZERO;
  }

  reset(): void {
    this.cardInventory.clear();
  }

  snapshot(): CardInventorySnapshot {
    const cards: CardInventorySnapshot["cards"] = [];
    for (const [id, count] of this.cardInventory) {
      if (count.isGreaterThan(0)) cards.push({ id, count: count.toFixed() });
    }
    cards.sort((left, right) => left.id.localeCompare(right.id));
    return { version: 1, cards };
  }

  restore(snapshot: unknown): void {
    if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) {
      throw new Error("LTE card inventory save must be an object.");
    }
    const saved = snapshot as Partial<CardInventorySnapshot>;
    if (saved.version !== 1) throw new Error("LTE card inventory save has an unsupported version.");
    if (!Array.isArray(saved.cards)) throw new Error("LTE card inventory save cards must be an array.");

    const restored = new Map<string, BigNumber>();
    for (const row of saved.cards) {
      if (!row || typeof row.id !== "string" || !this.allowedCardIds.has(row.id)) {
        throw new Error(`LTE card inventory save contains unknown card '${row?.id ?? "missing"}'.`);
      }
      if (restored.has(row.id)) throw new Error(`LTE card inventory save contains duplicate card '${row.id}'.`);
      const count = nonNegativeDecimal(row.count, `LTE card inventory save '${row.id}' count`);
      if (!count.isInteger() || !count.isGreaterThan(0)) {
        throw new Error(`LTE card inventory save '${row.id}' count must be a positive integer.`);
      }
      restored.set(row.id, count);
    }

    this.cardInventory.clear();
    for (const [id, count] of restored) this.cardInventory.set(id, count);
  }

  grantCards(assetId: string, amount: BigNumber): void {
    if (!amount.isInteger() || !amount.isGreaterThan(0)) {
      throw new Error(`Card grant for '${assetId}' must be a positive integer.`);
    }
    if (this.firstCardUnlockIds.has(assetId)) {
      if (!this.onFirstCard) throw new Error(`LTE first-card unlock '${assetId}' has no host callback.`);
      this.onFirstCard(assetId);
    }
    this.cardInventory.set(assetId, this.getCardCount(assetId).plus(amount));
  }

  spendCards(assetId: string, amount: BigNumber): boolean {
    if (!amount.isInteger() || !amount.isGreaterThan(0)) {
      throw new Error(`Card spend for '${assetId}' must be a positive integer.`);
    }
    const balance = this.getCardCount(assetId);
    if (balance.isLessThan(amount)) return false;
    this.cardInventory.set(assetId, balance.minus(amount));
    return true;
  }

  apply(rewards: readonly CrateReward[], host: CrateRewardHost): void {
    for (const reward of rewards) {
      if (reward.kind === "idle-currency") {
        host.cash = host.cash.plus(reward.quantity);
        host.lifetimeCashEarned = host.lifetimeCashEarned.plus(reward.quantity);
        host.goals.record({
          type: "idle-currency-collected",
          amount: reward.quantity,
          balanceAfter: host.cash,
        });
      } else if (reward.kind === "soft-currency") {
        host.softCurrency = host.softCurrency.plus(reward.quantity);
        host.goals.record({ type: "soft-currency-collected", amount: reward.quantity });
      } else if (reward.kind === "hard-currency") {
        host.hardCurrency = host.hardCurrency.plus(reward.quantity);
      } else if (reward.kind === "card") {
        this.grantCards(reward.assetId, reward.quantity);
        host.goals.record({ type: "cards-collected", amount: reward.quantity });
      } else if (reward.kind === "character") {
        host.setCharacter(reward.characterId, true, 1);
      }
    }
  }
}
