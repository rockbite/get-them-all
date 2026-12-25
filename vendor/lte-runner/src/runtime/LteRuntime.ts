import { recordCollection, creditCollection, type CollectionSink } from "./CollectionCredit";
import { requireRuntimeEntry } from "./requiredRuntimeEntry";
import { grantHostCards, exchangeHostCards } from "./HostCardRewards";
import BigNumber from "./LteBigNumber";
import { grantSourceGoalReward } from "./sourceGoalClaim";
import { RuntimeCardUpgrades } from "./RuntimeCardUpgrades";
import { withCrateRewardTransaction } from "./CrateRewardTransaction";
import { RuntimeProductionClock, type RuntimeTickOptions } from "./RuntimeProductionClock";
import type { BusinessUpgradeStatus } from "./BusinessUpgradeRuntime";
import { LteBalanceExpressions } from "./balanceExpressions";
import { loadLteBalance } from "./balance";
import { BusinessStatsCache } from "./BusinessStatsCache";
import type { LevelPayoutAdjustment } from "./businessStats";
import { CurrencyCollectorRuntime } from "./CurrencyCollectorRuntime";
import type { AutomationStatus, BusinessLevelAdvanceResult, BusinessProgress, BusinessStats } from "./businessTypes";
import {
  CardShopRuntime,
  type CardShopPurchase,
  type CardShopRandom,
} from "./CardShopRuntime";
import {
  CrateRuntime,
  type CrateOpenResult,
  type CrateRandom,
} from "./CrateRuntime";
import { CrateRewardApplier } from "./crateRewards";
import {
  GoalRuntime,
  type GoalClaim,
  type GoalLane,
  type GoalRuntimeEvent,
  type GoalWorldState,
} from "./GoalRuntime";
import {
  type CharacterProgress,
  type ManagerUpgradeStatus,
} from "./ManagerUpgradeRuntime";
import {
  setBusinessCardLevelProgress,
  setBusinessLevelProgress,
  setCharacterLevelProgress,
} from "./progressionMutations";
import type { RawhideVariables } from "./rawhide";
import { decimal, nonNegativeDecimal } from "./runtimeValues";
import {
  createCrateWorldState,
  createGoalWorldState,
  resetRuntimeProgress,
} from "./runtimeWorld";
import { createRuntimeCommerceHosts } from "./runtimeCommerceHosts";
import {
  createLteRuntimeSnapshot,
  restoreLteRuntimeSnapshot,
  type CompleteLteRuntimeSnapshot,
  type LteRuntimeSnapshot,
} from "./snapshot";
import {
  TradeRuntime,
  type CompletedTrade,
  type TradeOffer,
  type TradeRandom,
} from "./TradeRuntime";
import type { LteBalance, LteBusiness, LteCharacter } from "./types";
import {
  advanceBusinessLevelsWithRewards,
  maxAffordableBusinessLevels,
  purchaseCostAtBusinessProgress,
} from "./businessRuntime";
const ZERO = new BigNumber(0);
export class LteRuntime {
  readonly balance: LteBalance;
  readonly goals: GoalRuntime;
  readonly crates: CrateRuntime;
  readonly cardShop: CardShopRuntime;
  readonly trades: TradeRuntime;
  readonly collectors: CurrencyCollectorRuntime;
  transformCrateReward: (result: CrateOpenResult) => CrateOpenResult = result => result;
  /** Compatibility facade for the Balance Lab's original renovation API. */
  readonly businessUpgrades = {
    getStatus: (id: string): BusinessUpgradeStatus => this.getBusinessUpgradeStatus(id),
    purchase: (id: string): boolean => this.upgradeBusinessCard(id),
  };
  readonly businessById = new Map<string, LteBusiness>();
  readonly characterById = new Map<string, LteCharacter>();
  cash = ZERO;
  softCurrency = ZERO;
  hardCurrency = ZERO;
  lifetimeCashEarned = ZERO;
  adBoostEnabled = false;
  timeScale = 1;
  paused = false;
  private readonly businessProgress = new Map<string, BusinessProgress>();
  private readonly characterProgress = new Map<string, CharacterProgress>();
  private readonly crateRewards: CrateRewardApplier;
  private readonly cardUpgrades: RuntimeCardUpgrades;
  private readonly economyDefaults: Record<string, BigNumber> = {};
  private readonly formulas: LteBalanceExpressions;
  private readonly statsCache: BusinessStatsCache;
  private readonly listeners = new Set<() => void>();
  private readonly productionClock = new RuntimeProductionClock(this, {
    getProgress: (id) => this.requiredBusinessProgress(id),
    getStats: (id) => this.getBusinessStats(id),
    collect: (amount, businessId, collections) => this.collect(amount, businessId, collections),
  }, () => this.changed());
  private stateRevision = 0;
  constructor(
    source: unknown,
    snapshot?: LteRuntimeSnapshot,
    crateRandom?: CrateRandom,
    cardShopRandom?: CardShopRandom,
    tradeRandom?: TradeRandom,
    readonly profitMultiplier?: () => number,
    readonly adjustLevelPayout?: LevelPayoutAdjustment,
  ) {
    this.balance = loadLteBalance(source);
    for (const business of this.balance.businesses) this.businessById.set(business.id, business);
    for (const character of this.balance.characters) this.characterById.set(character.id, character);
    for (const variable of this.balance.economy.variables) {
      this.economyDefaults[variable.id] = decimal(variable.defaultValue, `economy variable '${variable.id}'`);
    }

    this.formulas = new LteBalanceExpressions(this.balance);
    this.statsCache = new BusinessStatsCache(this, this.economyDefaults, this.formulas, profitMultiplier);
    this.goals = new GoalRuntime(this.balance);
    this.crates = new CrateRuntime(this.balance, crateRandom, () => this.changed());
    this.crateRewards = new CrateRewardApplier(this.balance, (id) => {
      if (!this.getCharacterProgress(id).owned) this.setCharacter(id, true, 1);
    });
    this.collectors = new CurrencyCollectorRuntime(this.balance, this);
    this.cardUpgrades = new RuntimeCardUpgrades(this.balance, this.crateRewards, this);
    const commerce = createRuntimeCommerceHosts({
      isCardEligible: (id) => this.characterProgress.get(id)?.owned
        ?? ((this.businessProgress.get(id)?.level ?? 0) > 0),
      getCardCount: (id) => this.crateRewards.getCardCount(id),
      getHardCurrency: () => this.hardCurrency,
      getSoftCurrency: () => this.softCurrency,
      setHardCurrency: (value) => { this.hardCurrency = value; },
      setSoftCurrency: (value) => { this.softCurrency = value; },
      spendCards: (id, amount) => this.crateRewards.spendCards(id, amount),
      grantCards: (id, amount) => this.crateRewards.grantCards(id, amount),
      recordGoal: (event) => this.goals.record(event),
    });
    this.cardShop = new CardShopRuntime(this.balance, commerce.cardShop, cardShopRandom);
    this.trades = new TradeRuntime(this.balance, commerce.trades, tradeRandom);
    this.reset(false);
    if (snapshot) this.restore(snapshot);
  }

  get revision(): number {
    return this.stateRevision;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getBusinesses(): readonly LteBusiness[] {
    return this.balance.businesses;
  }
  getCharacters(): readonly LteCharacter[] {
    return this.balance.characters;
  }

  getBusinessProgress(id: string): Readonly<BusinessProgress> {
    const progress = this.businessProgress.get(id);
    if (!progress) throw new Error(`Unknown LTE business '${id}'.`);
    return progress;
  }

  getCharacterProgress(id: string): Readonly<CharacterProgress> {
    const progress = this.characterProgress.get(id);
    if (!progress) throw new Error(`Unknown LTE character '${id}'.`);
    return progress;
  }

  getCardCount(assetId: string): BigNumber {
    return this.crateRewards.getCardCount(assetId);
  }
  getManagerUpgradeStatus(id: string): ManagerUpgradeStatus {
    return this.cardUpgrades.managers.getStatus(
      this.requiredCharacter(id),
      this.requiredCharacterProgress(id),
      this.softCurrency,
    );
  }

  purchaseShopCard(assetId: string): CardShopPurchase | null {
    const purchase = this.cardShop.purchase(assetId);
    if (purchase) this.changed();
    return purchase;
  }

  getCurrentTrade(): TradeOffer | null {
    return this.trades.getCurrentOffer();
  }

  completeCurrentTrade(): CompletedTrade | null {
    const completed = this.trades.completeCurrent();
    if (completed) this.changed();
    return completed;
  }

  cancelCurrentTrade(): boolean {
    const cancelled = this.trades.cancelCurrent();
    if (cancelled) this.changed();
    return cancelled;
  }

  setExactBusinessClock(): void {
    this.productionClock.setExactBusinessClock();
  }

  tick(realDeltaSeconds: number, options: RuntimeTickOptions = {}): void {
    this.productionClock.tick(realDeltaSeconds, options);
  }

  /** Advance the current shop rotation once after a deferred authority catch-up. */
  advanceCardShop(realDeltaSeconds: number): void {
    this.productionClock.advanceCardShop(realDeltaSeconds);
  }

  /** Applies purchased time credit to automated production only. */
  advanceAutomatedProduction(deltaSeconds: number): void {
    this.productionClock.advanceAutomatedProduction(deltaSeconds);
  }

  previewAutomatedProduction(deltaSeconds: number): BigNumber {
    return this.productionClock.previewAutomatedProduction(deltaSeconds);
  }

  isBusinessReadyToCollect(id: string): boolean {
    const progress = this.requiredBusinessProgress(id);
    return progress.level > 0 && !progress.automated && !progress.running && progress.cycleElapsedSeconds > 0;
  }

  collectAndRestartCycle(id: string): boolean {
    const progress = this.requiredBusinessProgress(id);
    if (!this.isBusinessReadyToCollect(id)) return false;
    this.collect(this.getBusinessStats(id).payout, id, 1);
    progress.running = true;
    progress.cycleElapsedSeconds = 0;
    if (progress.preciseCycleElapsedSeconds !== undefined) progress.preciseCycleElapsedSeconds = "0";
    this.changed();
    return true;
  }

  setManualCycleRunning(id: string, running: boolean): void {
    const progress = this.requiredBusinessProgress(id);
    progress.running = running;
    progress.cycleElapsedSeconds = 0;
    if (progress.preciseCycleElapsedSeconds !== undefined) progress.preciseCycleElapsedSeconds = "0";
    this.changed();
  }
  getBusinessStats(id: string, cardLevel?: number): BusinessStats {
    return this.statsCache.get(id, cardLevel);
  }

  getCashPerSecond(): BigNumber {
    let total = ZERO;
    for (const business of this.balance.businesses) {
      const progress = this.requiredBusinessProgress(business.id);
      if (progress.level > 0) total = total.plus(this.getBusinessStats(business.id).payoutPerSecond);
    }
    return total;
  }

  getCycleProgress(id: string): number {
    const progress = this.requiredBusinessProgress(id);
    if (progress.level === 0) return 0;
    if (this.isBusinessReadyToCollect(id)) return 1;
    if (!progress.running && !progress.automated) return 0;
    return Math.min(1, progress.cycleElapsedSeconds / this.getBusinessStats(id).durationSeconds);
  }

  purchaseCost(id: string, requestedCount: number, knownDiscount?: BigNumber): BigNumber {
    const business = this.requiredBusiness(id);
    const progress = this.requiredBusinessProgress(id);
    const discount = knownDiscount ?? this.getBusinessStats(id).discountMultiplier;
    return purchaseCostAtBusinessProgress(business, progress, requestedCount, discount);
  }

  maxAffordableLevels(id: string): number {
    const business = this.requiredBusiness(id);
    const progress = this.requiredBusinessProgress(id);
    const maxLevel = business.active.breakpoints.at(-1)?.level ?? 3000;
    return maxAffordableBusinessLevels(
      maxLevel - progress.level,
      (count) => this.purchaseCost(id, count).isLessThanOrEqualTo(this.cash),
    );
  }

  buyLevels(id: string, requestedCount: number | "max"): number {
    const progress = this.requiredBusinessProgress(id);
    const count = requestedCount === "max" ? this.maxAffordableLevels(id) : requestedCount;
    if (count <= 0) return 0;
    const cost = this.purchaseCost(id, count);
    if (cost.isGreaterThan(this.cash)) return 0;
    const maxLevel = this.getBusinessStats(id).maxLevel;
    const purchased = Math.min(count, maxLevel - progress.level);
    if (purchased <= 0) return 0;
    this.cash = this.cash.minus(cost);
    return this.advanceBusinessLevels(id, purchased).levelsAdded;
  }

  /** Advances host-owned progression and immediately grants each crossed breakpoint crate. */
  advanceBusinessLevels(id: string, requestedCount: number): BusinessLevelAdvanceResult {
    const business = this.requiredBusiness(id);
    return advanceBusinessLevelsWithRewards(
      business,
      this.requiredBusinessProgress(id),
      requestedCount,
      (crateId) => this.grantCrate(crateId),
      (count) => {
        this.goals.record({ type: "customers-purchased", businessId: id, count });
        this.refreshGoals();
        this.changed();
      },
    );
  }

  getAutomationStatus(id: string): AutomationStatus {
    const business = this.requiredBusiness(id);
    const progress = this.requiredBusinessProgress(id);
    const cost = this.evaluate(business.active.autoCollectCost);
    if (progress.automated) return { available: true, purchased: true, cost, reason: null };
    if (!business.active.canAutoCollect) return { available: false, purchased: false, cost, reason: "Automation disabled" };
    if (progress.level === 0) return { available: false, purchased: false, cost, reason: "Buy business first" };
    if (progress.level < business.active.requiredBusinessLevel) {
      return { available: false, purchased: false, cost, reason: `Requires business level ${business.active.requiredBusinessLevel}` };
    }
    const requiredCharacterId = business.active.requiredCharacterId;
    if (requiredCharacterId) {
      const character = this.requiredCharacterProgress(requiredCharacterId);
      if (!character.owned || character.level < business.active.requiredCharacterLevel) {
        return {
          available: false,
          purchased: false,
          cost,
          reason: `Requires manager level ${business.active.requiredCharacterLevel}`,
        };
      }
    }
    if (cost.isGreaterThan(this.cash)) return { available: false, purchased: false, cost, reason: "Not enough cash" };
    return { available: true, purchased: false, cost, reason: null };
  }

  purchaseAutomation(id: string): boolean {
    const status = this.getAutomationStatus(id);
    if (!status.available || status.purchased) return false;
    const progress = this.requiredBusinessProgress(id);
    this.cash = this.cash.minus(status.cost);
    if (this.isBusinessReadyToCollect(id)) {
      this.collect(this.getBusinessStats(id).payout, id, 1);
    }
    progress.automated = true;
    progress.running = true;
    progress.cycleElapsedSeconds = 0;
    if (progress.preciseCycleElapsedSeconds !== undefined) progress.preciseCycleElapsedSeconds = "0";
    this.refreshGoals();
    this.changed();
    return true;
  }

  /** Whether a game-owned manager can drive this purchased business. */
  isHostAutomationAvailable(id: string): boolean {
    const business = this.requiredBusiness(id);
    const progress = this.requiredBusinessProgress(id);
    return business.active.canAutoCollect && progress.level > 0;
  }

  /**
   * Assigns automation controlled by the host game instead of LTE manager cards.
   * This deliberately does not spend LTE cash or enforce the embedded manager gate.
   */
  setHostAutomation(id: string, enabled: boolean): boolean {
    const progress = this.requiredBusinessProgress(id);
    if (!this.isHostAutomationAvailable(id) || progress.automated === enabled) {
      return false;
    }
    if (enabled && this.isBusinessReadyToCollect(id)) {
      this.collect(this.getBusinessStats(id).payout, id, 1);
      progress.cycleElapsedSeconds = 0;
      if (progress.preciseCycleElapsedSeconds !== undefined) progress.preciseCycleElapsedSeconds = "0";
    }
    progress.automated = enabled;
    progress.running = true;
    this.refreshGoals();
    this.changed();
    return true;
  }

  setBusinessCardLevel(id: string, level: number): void {
    const business = this.requiredBusiness(id);
    const upgraded = setBusinessCardLevelProgress(business, this.requiredBusinessProgress(id), level);
    if (upgraded > 0) this.goals.record({ type: "business-upgraded", businessId: id, count: upgraded });
    this.refreshGoals();
    this.changed();
  }

  setBusinessLevel(id: string, level: number): void {
    setBusinessLevelProgress(id, this.requiredBusinessProgress(id), level, this.getBusinessStats(id).maxLevel);
    this.refreshGoals();
    this.changed();
  }

  setCharacter(id: string, owned: boolean, level: number): void {
    const character = this.requiredCharacter(id);
    const upgraded = setCharacterLevelProgress(
      character,
      this.requiredCharacterProgress(id),
      owned,
      level,
    );
    if (upgraded > 0) this.goals.record({ type: "character-upgraded", characterId: id, count: upgraded });
    this.refreshGoals();
    this.changed();
  }

  upgradeCharacter(id: string): boolean {
    if (!this.cardUpgrades.upgradeCharacter(this.requiredCharacter(id), this.requiredCharacterProgress(id))) return false;
    this.refreshGoals();
    this.changed();
    return true;
  }

  getBusinessUpgradeStatus(id: string): BusinessUpgradeStatus {
    return this.cardUpgrades.businesses.getStatus(this.requiredBusiness(id), this.requiredBusinessProgress(id), this.softCurrency);
  }

  upgradeBusinessCard(id: string): boolean {
    if (!this.cardUpgrades.upgradeBusiness(this.requiredBusiness(id), this.requiredBusinessProgress(id))) return false;
    this.refreshGoals();
    this.changed();
    return true;
  }

  setManagerCostMultiplier(read: () => number): void { this.cardUpgrades.managers.costMultiplier = read; }

  grantCards(id: string, amount: number | string): void { grantHostCards(this, this.crateRewards, id, amount); this.changed(); }
  exchangeCards(from: string, to: string, amount: number): boolean {
    const result = exchangeHostCards(this, this.crateRewards, from, to, amount);
    if (result) this.changed();
    return result;
  }

  grantCharacterCards(id: string, amount: BigNumber.Value): void {
    const granted = this.cardUpgrades.managers.grantCards(this.requiredCharacter(id), amount);
    this.goals.record({ type: "cards-collected", amount: granted });
    this.changed();
  }

  grantCash(amount: BigNumber.Value): void {
    const value = decimal(amount, "cash grant");
    if (value.isNegative()) throw new Error("Cash grant cannot be negative.");
    this.cash = this.cash.plus(value);
    this.refreshGoals();
    this.changed();
  }

  spendCash(requested: BigNumber.Value): BigNumber {
    const value = nonNegativeDecimal(requested, "cash spend");
    const spent = BigNumber.minimum(value, this.cash);
    if (spent.isZero()) return ZERO;
    this.cash = this.cash.minus(spent);
    this.refreshGoals();
    this.changed();
    return spent;
  }

  setCash(amount: BigNumber.Value): void {
    const value = decimal(amount, "cash");
    if (value.isNegative()) throw new Error("Cash cannot be negative.");
    this.cash = value;
    this.refreshGoals();
    this.changed();
  }

  collectSoftCurrency(amount: BigNumber.Value): void {
    const value = nonNegativeDecimal(amount, "soft currency collection");
    if (value.isZero()) return;
    this.softCurrency = this.softCurrency.plus(value);
    this.goals.record({ type: "soft-currency-collected", amount: value });
    this.changed();
  }

  spendSoftCurrency(amount: BigNumber.Value): BigNumber {
    const requested = nonNegativeDecimal(amount, "soft currency spend");
    const spent = BigNumber.minimum(requested, this.softCurrency);
    if (spent.isZero()) return ZERO;
    this.softCurrency = this.softCurrency.minus(spent);
    this.goals.record({ type: "soft-currency-spent", amount: spent });
    this.changed();
    return spent;
  }

  recordGoalEvent(event: GoalRuntimeEvent): void {
    this.goals.record(event);
    this.changed();
  }

  claimGoal(lane: GoalLane, onCrateOpened?: (result: CrateOpenResult) => void): GoalClaim | null {
    const sourceOrder = this.balance.season.skipSatisfiedGoals === true;
    const claim = this.goals.claim(lane, this.createGoalWorldState(), sourceOrder ? () => {
      grantSourceGoalReward(this, lane, onCrateOpened);
      return this.createGoalWorldState();
    } : undefined);
    if (!claim) return null;
    const characterId = claim.reward.characterId;
    if (characterId !== null) {
      const character = this.requiredCharacterProgress(characterId);
      character.owned = true;
      character.level = Math.max(1, character.level);
      this.refreshGoals();
    }
    if (claim.reward.crateId !== null && !sourceOrder) this.crates.enqueue(claim.reward.crateId);
    this.changed();
    return claim;
  }

  openNextCrate(): CrateOpenResult | null {
    const rolled = this.crates.openNext(createCrateWorldState(
      this.balance,
      this.getCashPerSecond(),
      this.businessProgress,
      this.characterProgress,
    ));
    if (!rolled) return null;
    const result = this.transformCrateReward(rolled);
    this.applyOpenedCrate(result);
    return result;
  }

  /** Rolls a specific authored crate without mutating progression. */
  previewCrate(crateId: string): CrateOpenResult {
    return this.transformCrateReward(this.crates.open(crateId, createCrateWorldState(
      this.balance,
      this.getCashPerSecond(),
      this.businessProgress,
      this.characterProgress,
    )));
  }

  /** Grants a specific authored crate immediately after an external claim gate. */
  grantCrate(crateId: string): CrateOpenResult {
    const result = this.previewCrate(crateId);
    this.applyOpenedCrate(result);
    return result;
  }

  /** Roll once, apply, and synchronously commit the reward; restore only reward domains on rejection. */
  grantCrateWithCommit(crateId: string, commit: (result: CrateOpenResult) => void): CrateOpenResult {
    return this.withCardRewardCommit(() => {
        const result = this.grantCrate(crateId);
        commit(result);
        return result;
      });
  }

  /** Roll back card, character, currency and goal changes if a synchronous external commit rejects. */
  withCardRewardCommit<T>(work: () => T, affectedBusinessId?: string): T {
    const affectedBusiness = affectedBusinessId === undefined ? undefined : this.requiredBusinessProgress(affectedBusinessId);
    return withCrateRewardTransaction(this, this.crateRewards, this.characterProgress,
      () => this.createGoalWorldState(), () => this.changed(), work, affectedBusiness);
  }

  private applyOpenedCrate(result: CrateOpenResult): void {
    this.crateRewards.apply(result.rewards, this);
    this.goals.record({
      type: "crate-opened",
      crateType: result.crateType,
      displayType: result.displayType,
    });
    this.refreshGoals();
    this.changed();
  }

  setAdBoost(enabled: boolean): void {
    this.adBoostEnabled = enabled;
    this.changed();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.changed();
  }

  setTimeScale(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0 || scale > 1000) {
      throw new Error("LTE time scale must be > 0 and <= 1000.");
    }
    this.timeScale = scale;
    this.changed();
  }

  evaluate(source: string, variables: RawhideVariables = {}): BigNumber {
    const context: Record<string, BigNumber.Value> = { ...this.economyDefaults, ...variables };
    context.cashPerSecond = this.getCashPerSecond();
    return this.formulas.evaluate(source, context);
  }

  snapshot(savedAtMs = Date.now()): CompleteLteRuntimeSnapshot {
    return createLteRuntimeSnapshot({
      balanceId: this.balance.id,
      cash: this.cash,
      softCurrency: this.softCurrency,
      hardCurrency: this.hardCurrency,
      lifetimeCashEarned: this.lifetimeCashEarned,
      adBoostEnabled: this.adBoostEnabled,
      timeScale: this.timeScale,
      paused: this.paused,
      businesses: this.balance.businesses.map((business) => ({ ...this.requiredBusinessProgress(business.id) })),
      characters: this.balance.characters.map((character) => ({ ...this.requiredCharacterProgress(character.id) })),
      goals: this.goals,
      crates: this.crates,
      cardInventory: this.crateRewards,
      cardShop: this.cardShop,
      trades: this.trades,
      collectors: this.collectors.snapshot(),
    }, savedAtMs);
  }

  restore(snapshot: LteRuntimeSnapshot, nowMs = Date.now()): void {
    const restored = restoreLteRuntimeSnapshot(this.balance, snapshot, nowMs);
    this.cash = restored.cash;
    this.softCurrency = restored.softCurrency;
    this.hardCurrency = restored.hardCurrency;
    this.lifetimeCashEarned = restored.lifetimeCashEarned;
    this.adBoostEnabled = restored.adBoostEnabled;
    this.timeScale = restored.timeScale;
    this.paused = restored.paused;
    this.businessProgress.clear();
    this.characterProgress.clear();
    for (const business of restored.businesses) this.businessProgress.set(business.id, business);
    for (const character of restored.characters) this.characterProgress.set(character.id, character);
    if (restored.crates) this.crates.restore(restored.crates, restored.elapsedEventSeconds);
    else this.crates.reset();
    if (restored.cardInventory) this.crateRewards.restore(restored.cardInventory);
    else this.crateRewards.reset();
    if (restored.cardShop) this.cardShop.restore(restored.cardShop, restored.elapsedEventSeconds);
    else this.cardShop.reset();
    if (restored.trades) this.trades.restore(restored.trades, restored.elapsedEventSeconds);
    else this.trades.reset();
    this.collectors.restore(restored.collectors, restored.elapsedEventSeconds);
    if (restored.goals) this.goals.restore(restored.goals, this.createGoalWorldState());
    else this.goals.reset(this.createGoalWorldState());
    this.changed();
  }

  reset(notify = true): void {
    this.cash = decimal(this.balance.season.startingIdleCurrency, "season.startingIdleCurrency");
    this.softCurrency = ZERO;
    this.hardCurrency = ZERO;
    this.lifetimeCashEarned = ZERO;
    this.adBoostEnabled = false;
    this.timeScale = 1;
    this.paused = false;
    resetRuntimeProgress(this.balance, this.businessProgress, this.characterProgress);
    this.crates.reset();
    this.crateRewards.reset();
    this.cardShop.reset();
    this.trades.reset();
    this.collectors.reset();
    this.goals.reset(this.createGoalWorldState());
    if (notify) this.changed();
  }

  collectionSink: CollectionSink | null = null;
  private collect(amount: BigNumber, businessId: string, collections: BigNumber.Value): void {
    recordCollection(this, this.collectionSink, amount, businessId, collections);
  }

  creditCollected(amount: BigNumber.Value): void {
    if (!creditCollection(this, amount).isZero()) this.changed();
  }

  private refreshGoals(): void {
    this.goals.refresh(this.createGoalWorldState());
  }

  private createGoalWorldState(): GoalWorldState {
    return createGoalWorldState(
      this.balance,
      this.cash,
      this.getCashPerSecond(),
      this.businessProgress,
      this.characterProgress,
    );
  }

  private requiredBusiness(id: string): LteBusiness { return requireRuntimeEntry(this.businessById, id, "business"); }

  private requiredCharacter(id: string): LteCharacter { return requireRuntimeEntry(this.characterById, id, "character"); }

  private requiredBusinessProgress(id: string): BusinessProgress { return requireRuntimeEntry(this.businessProgress, id, "business progress"); }

  private requiredCharacterProgress(id: string): CharacterProgress { return requireRuntimeEntry(this.characterProgress, id, "character progress"); }

  private changed(): void {
    this.stateRevision += 1;
    for (const listener of this.listeners) listener();
  }
}
