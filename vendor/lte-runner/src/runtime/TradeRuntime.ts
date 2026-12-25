import BigNumber from "./LteBigNumber";
import { nonNegativeDecimal } from "./runtimeValues";
import type { LteBalance, LteTrade } from "./types";

const ZERO = new BigNumber(0);

export type TradeRandom = () => number;

export interface TradeRuntimeSnapshot {
  version: 1;
  currentTradeId: string | null;
  secondsUntilNextOffer: number;
  completedTradeIds: string[];
  /** Native authority snapshots use per-trade counts; the legacy history must be empty. */
  completedTradeCounts?: Array<{ tradeId: string; count: number }>;
}

export interface TradeRuntimeSnapshotSource {
  snapshot(): TradeRuntimeSnapshot;
}

interface TradeOfferSideBase {
  readonly quantity: BigNumber;
  readonly owned: BigNumber;
}

export interface CardTradeOfferSide extends TradeOfferSideBase {
  readonly currencyType: -1;
  readonly assetId: string;
}

export interface SoftCurrencyTradeOfferSide extends TradeOfferSideBase {
  readonly currencyType: 3;
  readonly assetId: null;
}

export interface HardCurrencyTradeOfferSide extends TradeOfferSideBase {
  readonly currencyType: 1;
  readonly assetId: null;
}

export type TradeOfferSide =
  | CardTradeOfferSide
  | HardCurrencyTradeOfferSide
  | SoftCurrencyTradeOfferSide;

export interface TradeOffer {
  readonly id: string;
  readonly tradeCharacterId: string | null;
  readonly takes: TradeOfferSide;
  readonly gives: TradeOfferSide;
  readonly canAfford: boolean;
}

export interface CompletedTrade extends TradeOffer {
  readonly completedCount: number;
}

export interface TradeHost {
  isCardEligible(assetId: string): boolean;
  getCardCount(assetId: string): BigNumber;
  getHardCurrency(): BigNumber;
  getSoftCurrency(): BigNumber;
  spendCards(assetId: string, amount: BigNumber): boolean;
  spendHardCurrency(amount: BigNumber): boolean;
  spendSoftCurrency(amount: BigNumber): boolean;
  grantCards(assetId: string, amount: BigNumber): void;
  grantSoftCurrency(amount: BigNumber): void;
  recordCompletion(cardsReceived: BigNumber): void;
}

interface CardTradeDefinition {
  readonly currencyType: -1;
  readonly assetId: string;
  readonly quantity: BigNumber;
}

interface SoftCurrencyTradeDefinition {
  readonly currencyType: 3;
  readonly assetId: null;
  readonly quantity: BigNumber;
}

interface HardCurrencyTradeDefinition {
  readonly currencyType: 1;
  readonly assetId: null;
  readonly quantity: BigNumber;
}

type TradePaymentDefinition =
  | CardTradeDefinition
  | HardCurrencyTradeDefinition
  | SoftCurrencyTradeDefinition;
type TradeRewardDefinition = CardTradeDefinition | SoftCurrencyTradeDefinition;

interface TradeDefinition {
  readonly source: LteTrade;
  readonly takes: TradePaymentDefinition;
  readonly gives: TradeRewardDefinition;
}

/** TPB-style weighted, timed card exchange owned by one LTE event runtime. */
export class TradeRuntime {
  secondsUntilNextOffer = 0;

  private readonly definitions = new Map<string, TradeDefinition>();
  private readonly weightedPool: TradeDefinition[] = [];
  private readonly completedTradeIds = new Set<string>();
  private completedTradeHistory: string[] | null = [];
  private readonly completedTradeCounts = new Map<string, number>();
  private readonly minimumInterval: number;
  private readonly maximumInterval: number;
  private current: TradeDefinition | null = null;
  private completedCountValue = 0;

  constructor(
    balance: LteBalance,
    private readonly host: TradeHost,
    private readonly random: TradeRandom = Math.random,
  ) {
    for (const trade of balance.trades) {
      if (trade.enabled === false) continue;
      const definition = parseTrade(trade);
      this.definitions.set(trade.id, definition);
    }
    for (const tradeId of balance.season.tradePool) {
      const definition = this.definitions.get(tradeId);
      if (!definition) throw new Error(`Trade pool references unknown trade '${tradeId}'.`);
      this.weightedPool.push(definition);
    }
    this.minimumInterval = balance.season.tradeSpawnIntervalMinSeconds;
    this.maximumInterval = balance.season.tradeSpawnIntervalMaxSeconds;
    this.reset();
  }

  get currentTradeId(): string | null {
    return this.current?.source.id ?? null;
  }

  get completedCount(): number {
    return this.completedCountValue;
  }

  getCurrentOffer(): TradeOffer | null {
    return this.current ? this.publicOffer(this.current) : null;
  }

  tick(deltaSeconds: number): boolean {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
      throw new Error("Trade tick delta must be a finite non-negative number.");
    }
    if (this.current || this.weightedPool.length === 0 || deltaSeconds === 0) return false;
    if (deltaSeconds < this.secondsUntilNextOffer) {
      this.secondsUntilNextOffer -= deltaSeconds;
      return false;
    }
    this.secondsUntilNextOffer = 0;
    if (this.spawnOffer()) return true;
    this.scheduleNextOffer();
    return false;
  }

  completeCurrent(): CompletedTrade | null {
    if (!this.current) return null;
    const definition = this.current;
    if (this.completedCountValue >= Number.MAX_SAFE_INTEGER) {
      throw new Error("LTE trade completion count exceeds exact integer range.");
    }
    const offer = this.publicOffer(definition);
    if (!offer.canAfford || !this.spend(definition.takes)) {
      return null;
    }
    if (offer.gives.currencyType === -1) {
      this.host.grantCards(offer.gives.assetId, offer.gives.quantity);
      this.host.recordCompletion(offer.gives.quantity);
    } else {
      this.host.grantSoftCurrency(offer.gives.quantity);
      this.host.recordCompletion(ZERO);
    }
    this.completedCountValue += 1;
    this.completedTradeIds.add(offer.id);
    this.completedTradeCounts.set(offer.id, (this.completedTradeCounts.get(offer.id) ?? 0) + 1);
    this.completedTradeHistory?.push(offer.id);
    this.current = null;
    this.scheduleNextOffer();
    return {
      ...this.publicOffer(definition),
      completedCount: this.completedCountValue,
    };
  }

  cancelCurrent(): boolean {
    if (!this.current) return false;
    this.current = null;
    this.scheduleNextOffer();
    return true;
  }

  reset(): void {
    this.current = null;
    this.completedTradeIds.clear();
    if (this.completedTradeHistory) this.completedTradeHistory.length = 0;
    this.completedTradeCounts.clear();
    this.completedCountValue = 0;
    this.scheduleNextOffer();
  }

  snapshot(): TradeRuntimeSnapshot {
    return {
      version: 1,
      currentTradeId: this.currentTradeId,
      secondsUntilNextOffer: this.secondsUntilNextOffer,
      completedTradeIds: this.completedTradeHistory ? [...this.completedTradeHistory] : [],
      ...(this.completedTradeHistory === null ? { completedTradeCounts: [...this.completedTradeCounts]
        .map(([tradeId, count]) => ({ tradeId, count })) } : {}),
    };
  }

  restore(snapshot: unknown, elapsedEventSeconds = 0): void {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      throw new Error("LTE trade save must be an object.");
    }
    const saved = snapshot as Partial<TradeRuntimeSnapshot>;
    if (saved.version !== 1) throw new Error("LTE trade save has an unsupported version.");
    const currentTradeId = saved.currentTradeId;
    if (currentTradeId !== null && (
      typeof currentTradeId !== "string" || !this.definitions.has(currentTradeId)
    )) {
      throw new Error(`LTE trade save contains unknown current trade '${String(currentTradeId)}'.`);
    }
    if (
      typeof saved.secondsUntilNextOffer !== "number"
      || !Number.isFinite(saved.secondsUntilNextOffer)
      || saved.secondsUntilNextOffer < 0
      || saved.secondsUntilNextOffer > this.maximumInterval
      || (currentTradeId === null && saved.secondsUntilNextOffer === 0)
    ) {
      throw new Error("LTE trade save has an invalid offer timer.");
    }
    if (!Array.isArray(saved.completedTradeIds)) {
      throw new Error("LTE trade save completed trades must be an array.");
    }
    const completed: string[] = [];
    const counts = new Map<string, number>();
    let total = 0;
    if (saved.completedTradeCounts !== undefined) {
      if (!Array.isArray(saved.completedTradeCounts) || saved.completedTradeCounts.length > this.definitions.size ||
          saved.completedTradeIds.length !== 0) {
        throw new Error("LTE aggregate trade save must contain only bounded completion counts.");
      }
      for (const row of saved.completedTradeCounts) {
        if (!row || !this.definitions.has(row.tradeId) || counts.has(row.tradeId) ||
            !Number.isSafeInteger(row.count) || row.count <= 0 || !Number.isSafeInteger(total + row.count)) {
          throw new Error("LTE aggregate trade save has invalid completion counts.");
        }
        counts.set(row.tradeId, row.count);
        total += row.count;
      }
    }
    for (const tradeId of saved.completedTradeIds) {
      if (typeof tradeId !== "string" || !this.definitions.has(tradeId)) {
        throw new Error(`LTE trade save contains unknown completed trade '${String(tradeId)}'.`);
      }
      completed.push(tradeId);
      counts.set(tradeId, (counts.get(tradeId) ?? 0) + 1);
      total += 1;
    }

    this.current = currentTradeId === null ? null : this.definitions.get(currentTradeId) ?? null;
    this.secondsUntilNextOffer = saved.secondsUntilNextOffer;
    this.completedTradeIds.clear();
    this.completedTradeHistory = saved.completedTradeCounts === undefined ? completed : null;
    this.completedTradeCounts.clear();
    for (const [tradeId, count] of counts) {
      this.completedTradeIds.add(tradeId);
      this.completedTradeCounts.set(tradeId, count);
    }
    this.completedCountValue = total;
    this.tick(elapsedEventSeconds);
  }

  private spawnOffer(): boolean {
    const candidates = this.weightedPool.filter((definition) => (
      (definition.takes.currencyType !== -1 || this.host.isCardEligible(definition.takes.assetId))
      && (!definition.source.removeFromPoolWhenComplete
        || !this.completedTradeIds.has(definition.source.id))
    ));
    if (candidates.length === 0) return false;
    this.current = candidates[Math.floor(this.readRandom() * candidates.length)] ?? null;
    return this.current !== null;
  }

  private scheduleNextOffer(): void {
    if (this.minimumInterval === this.maximumInterval) {
      this.secondsUntilNextOffer = this.minimumInterval;
      return;
    }
    this.secondsUntilNextOffer = this.minimumInterval
      + this.readRandom() * (this.maximumInterval - this.minimumInterval);
  }

  private publicOffer(definition: TradeDefinition): TradeOffer {
    const takes = this.publicSide(definition.takes);
    return {
      id: definition.source.id,
      tradeCharacterId: definition.source.tradeCharacterId,
      takes,
      gives: this.publicSide(definition.gives),
      canAfford: takes.owned.isGreaterThanOrEqualTo(takes.quantity),
    };
  }

  private publicSide(definition: TradePaymentDefinition): TradeOfferSide {
    if (definition.currencyType === -1) {
      return {
        ...definition,
        owned: this.host.getCardCount(definition.assetId),
      };
    }
    return {
      ...definition,
      owned: definition.currencyType === 1
        ? this.host.getHardCurrency()
        : this.host.getSoftCurrency(),
    };
  }

  private spend(definition: TradePaymentDefinition): boolean {
    if (definition.currencyType === -1) {
      return this.host.spendCards(definition.assetId, definition.quantity);
    }
    return definition.currencyType === 1
      ? this.host.spendHardCurrency(definition.quantity)
      : this.host.spendSoftCurrency(definition.quantity);
  }

  private readRandom(): number {
    const value = this.random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new Error("Trade random source must return a number in [0, 1).");
    }
    return value;
  }
}

function parseTrade(trade: LteTrade): TradeDefinition {
  const takesQuantity = positiveWholeQuantity(trade.takes.quantity, `${trade.id}.takes`);
  const givesQuantity = positiveWholeQuantity(trade.gives.quantity, `${trade.id}.gives`);
  let takes: TradePaymentDefinition;
  if (trade.takes.currencyType === -1 && trade.takes.assetId !== null) {
    takes = { currencyType: -1, assetId: trade.takes.assetId, quantity: takesQuantity };
  } else if (trade.takes.currencyType === 1 && trade.takes.assetId === null) {
    takes = { currencyType: 1, assetId: null, quantity: takesQuantity };
  } else if (trade.takes.currencyType === 3 && trade.takes.assetId === null) {
    takes = { currencyType: 3, assetId: null, quantity: takesQuantity };
  } else {
    throw new Error(`Trade '${trade.id}' has an unsupported payment.`);
  }
  let gives: TradeRewardDefinition;
  if (trade.gives.currencyType === -1 && trade.gives.assetId !== null) {
    gives = { currencyType: -1, assetId: trade.gives.assetId, quantity: givesQuantity };
  } else if (trade.gives.currencyType === 3 && trade.gives.assetId === null) {
    gives = { currencyType: 3, assetId: null, quantity: givesQuantity };
  } else {
    throw new Error(`Trade '${trade.id}' has an unsupported reward.`);
  }
  return {
    source: trade,
    takes,
    gives,
  };
}

function positiveWholeQuantity(value: string, owner: string): BigNumber {
  const quantity = nonNegativeDecimal(value, owner);
  if (!quantity.isInteger() || quantity.isZero()) {
    throw new Error(`Trade quantity '${owner}' must be a positive integer.`);
  }
  return quantity;
}
