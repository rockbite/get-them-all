import type BigNumber from "./LteBigNumber";
import type { LteBalanceExpressions } from "./balanceExpressions";
import { createBusinessEconomyContext } from "./businessRuntime";
import { calculateBusinessStats, type LevelPayoutAdjustment } from "./businessStats";
import type { BusinessProgress, BusinessStats } from "./businessTypes";
import type { CharacterProgress } from "./ManagerUpgradeRuntime";
import type { LteBalance, LteBusiness } from "./types";

interface BusinessStatsCacheHost {
  readonly balance: LteBalance;
  readonly adjustLevelPayout?: LevelPayoutAdjustment;
  readonly adBoostEnabled: boolean;
  getBusinessProgress(id: string): Readonly<BusinessProgress>;
  getCharacterProgress(id: string): Readonly<CharacterProgress>;
  purchaseCost(id: string, count: number, discount: BigNumber): BigNumber;
}

interface CachedBusiness {
  readonly level: number;
  readonly cardLevel: number;
  readonly stats: BusinessStats;
}

/** Balance is fixed for a runtime. Wallets and cycle clocks do not change its production formulas. */
export class BusinessStatsCache {
  private readonly businesses = new Map<string, LteBusiness>();
  private readonly cached = new Map<string, CachedBusiness>();
  private readonly characterLevels: number[];
  private readonly characterOwned: boolean[];
  private adBoostEnabled: boolean;
  private profitMultiplier = 1;

  constructor(
    private readonly host: BusinessStatsCacheHost,
    private readonly economyDefaults: Readonly<Record<string, BigNumber>>,
    private readonly formulas: LteBalanceExpressions,
    private readonly readProfitMultiplier?: () => number,
  ) {
    for (const business of host.balance.businesses) this.businesses.set(business.id, business);
    this.characterLevels = Array<number>(host.balance.characters.length).fill(-1);
    this.characterOwned = Array<boolean>(host.balance.characters.length).fill(false);
    this.adBoostEnabled = host.adBoostEnabled;
  }

  get(id: string, cardLevel?: number): BusinessStats {
    this.refreshCharacterAndBoostState();
    const progress = this.host.getBusinessProgress(id);
    const cached = this.cached.get(id);
    const preview = cardLevel !== undefined && cardLevel !== progress.cardLevel;
    if (!preview && cached?.level === progress.level && cached.cardLevel === progress.cardLevel) return cached.stats;
    const business = this.businesses.get(id);
    if (!business) throw new Error(`Unknown LTE business '${id}'.`);
    const context = createBusinessEconomyContext(
      this.host.balance, business, progress.level, this.economyDefaults,
      this.formulas, this.host.adBoostEnabled,
    );
    const stats = calculateBusinessStats({
      adjustLevelPayout: this.host.adjustLevelPayout,
      business, progress: preview ? { ...progress, cardLevel } : progress,
      context, profitMultiplier: this.profitMultiplier, characters: this.host.balance.characters,
      getCharacterProgress: (characterId) => this.host.getCharacterProgress(characterId),
      purchaseCost: (count, discount) => this.host.purchaseCost(id, count, discount),
    });
    if (!preview) this.cached.set(id, { level: progress.level, cardLevel: progress.cardLevel, stats });
    return stats;
  }

  private refreshCharacterAndBoostState(): void {
    const multiplier = this.readProfitMultiplier?.() ?? 1;
    let changed = this.adBoostEnabled !== this.host.adBoostEnabled || this.profitMultiplier !== multiplier;
    this.profitMultiplier = multiplier;
    this.adBoostEnabled = this.host.adBoostEnabled;
    const characters = this.host.balance.characters;
    for (let index = 0; index < characters.length; index += 1) {
      const progress = this.host.getCharacterProgress(characters[index]!.id);
      if (this.characterLevels[index] === progress.level && this.characterOwned[index] === progress.owned) continue;
      this.characterLevels[index] = progress.level;
      this.characterOwned[index] = progress.owned;
      changed = true;
    }
    if (changed) this.cached.clear();
  }
}
