export type BalanceAmount = string | null;

export interface LteBonusLevel {
  level: number;
  payoutMultiplier: BalanceAmount;
  speedMultiplier: BalanceAmount;
  discountMultiplier: BalanceAmount;
  tapPowerMultiplier: BalanceAmount;
}

export interface LteModifier {
  target: string;
  expression: string;
  displayType: number;
}

export interface LteBreakpoint {
  id: string;
  level: number;
  modifiers: LteModifier[];
}

export interface LteBusiness {
  id: string;
  visualSlot: number;
  rarity: number;
  topBusiness: boolean;
  purchasedByDefault: boolean;
  buyingCost: string;
  baseUpgradeCost: string;
  rampingCoefficient: string;
  /** Optional affine exponential price; exponent uses purchased level plus levelOffset. */
  upgradeCostFormula?: {
    a: string;
    b: string;
    c: string;
    levelOffset: number;
  };
  basePayout: string;
  baseTimerSeconds: number;
  economyVariables: {
    payoutBonus: string;
    timerReduction: string;
    upgradeDiscount: string;
  };
  characterIds: string[];
  cardBonuses: LteBonusLevel[];
  collectionMode: number;
  active: {
    id: string;
    canAutoCollect: boolean;
    autoCollectMinimumGoal: number;
    autoCollectCost: string;
    requiredBusinessLevel: number;
    requiredCharacterId: string | null;
    requiredCharacterLevel: number;
    breakpointCrateId: string | null;
    /** Source star-level rewards cycle by reached breakpoint ordinal (first is 1). */
    breakpointRewardCrateIds?: string[];
    breakpoints: LteBreakpoint[];
  };
}

export interface LteCharacter {
  id: string;
  visualSlot: number;
  kind: "character" | "repeater";
  ownedByDefault: boolean;
  rarity: number;
  costumeIds: string[];
  businessInfluence: number;
  upgradeBusinessId: string | null;
  cardBonuses: LteBonusLevel[];
  /** A complete per-character cost ladder, overriding the shared kind/rarity table. */
  upgradeCosts?: LteManagerUpgradeCost[];
  baseCollectSeconds?: number;
  currencyCollector?: { levels: import("./CurrencyCollectorRuntime").CurrencyCollectorLevel[] };
  sourceCardWeight?: number;
  /** Owning the first fragment unlocks level 1 without consuming that fragment. */
  unlockOnFirstCard?: boolean;
}

export interface LteManagerUpgradeCost {
  level: number;
  cards: string;
  softCurrency: string;
}

export interface LteManagerUpgradeCostTable {
  kind: LteCharacter["kind"];
  rarity: number;
  levels: LteManagerUpgradeCost[];
}

export interface LteBusinessUpgradeCost {
  level: number;
  cards: string;
  softCurrency: string;
}

export interface LteBusinessUpgradeCostTable {
  rarity: number;
  levels: LteBusinessUpgradeCost[];
}

export type LteCardShopCurrency = "soft" | "hard";

export interface LteCardShopCost {
  rarity: number;
  currency: LteCardShopCurrency;
  expression: string;
}

export type LteGoalRequirementType =
  | "have-idle-currency"
  | "collect-idle-currency"
  | "collect-soft-currency"
  | "collect-prize-currency"
  | "spend-soft-currency"
  | "spend-hard-currency"
  | "spend-prize-currency"
  | "collect-dynamic-idle-currency"
  | "collect-cards"
  | "have-business-at-level"
  | "have-businesses-at-level"
  | "have-character-at-level"
  | "have-characters-at-level"
  | "upgrade-characters"
  | "collect-from-repeater"
  | "have-business-card-at-level"
  | "have-business-cards-at-level"
  | "upgrade-businesses"
  | "collect-from-business"
  | "have-total-customers"
  | "purchase-customers"
  | "open-crates"
  | "complete-trades"
  | "own-business"
  | "automate-business";

export interface LteGoalRequirements {
  idleCurrencyRequired?: string;
  idleCurrencyCollectRequired?: string;
  softCurrencyCollectRequired?: string;
  prizeCurrencyCollectRequired?: string;
  spendSoftCurrencyRequired?: string;
  spendHardCurrencyRequired?: string;
  spendPrizeCurrencyRequired?: string;
  dynamicIdleCurrencyCollectRequired?: string;
  cardsCollectRequired?: string;
  dynamicIdleCurrencyDurationFallback?: number;
  businessLevelToReach?: number;
  businessCountForLevelGoal?: number;
  characterCardLevelToReach?: number;
  charactersToUpgrade?: number;
  characterUpgradesRequired?: number;
  repeaterCollectsRequired?: number;
  businessCardLevelToReach?: number;
  businessesToUpgrade?: number;
  businessUpgradesRequired?: number;
  businessCollectsRequired?: number;
  totalCustomersRequired?: number;
  customersToPurchase?: number;
  crateTypeToOpen?: number;
  cratesToOpen?: number;
  tradesRequired?: number;
  businessForLevelGoalId?: string;
  characterToUpgradeId?: string;
  repeaterToCollectId?: string;
  businessToUpgradeId?: string;
  businessToCollectId?: string;
  businessToOwnId?: string;
  businessToAutomateId?: string;
  crateDisplayType?: string;
}

export interface LteGoal {
  id: string;
  /** Selects the runnable condition when a recovered source asset contains stale extra fields. */
  runtimeRequirementType?: LteGoalRequirementType;
  requirements: LteGoalRequirements;
  reward: {
    currencyType: number;
    amount: BalanceAmount;
    assetId: string | null;
    crateId: string | null;
    characterId: string | null;
  };
}

export interface LteCrateContent {
  id: string;
  kind: string;
  quantityMin: BalanceAmount;
  quantityMax: BalanceAmount;
  weight: BalanceAmount;
  assetId?: string;
  rarity?: number;
  includeBusinessCards?: boolean;
  includeCharacterCards?: boolean;
  includeCharacterCostumeCards?: boolean;
  includeRepeaterCards?: boolean;
  includeRepeaterCostumeCards?: boolean;
  displayedMax?: BalanceAmount;
}

export interface LteCrate {
  id: string;
  crateType: number;
  displayType: string;
  numberOfRewards: number;
  guaranteedRarity: number;
  numberOfGuaranteedRarityRewards: number;
  minimumIdleCurrencyReward: BalanceAmount;
  maximumIdleCurrencyReward: BalanceAmount;
  contents: LteCrateContent[];
  /** Source payloads roll their own quantities and each card recipient separately. */
  sourcePayloads?: LteSourceCratePayload[];
  /** Fixed card count; the referenced crate's card probabilities become relative category weights. */
  sourceCardDraws?: { count: number; weightSourceCrateId: string };
}

export type LteSourceCratePayload =
  | { type: "uc"; amount: string }
  | {
      type: "item";
      item: "sp";
      count: { min: number; max: number };
      probabilityPercent?: number;
    }
  | {
      type: "mcard" | "card" | "rcard";
      count: { min: number; max: number };
      probabilityPercent?: number;
      target?: string;
      rarity?: "common" | "rare" | "epic" | "legendary";
      rarityUpTo?: boolean;
    };

export interface LtePromo {
  trackIndex?: number;
  trackOrder?: number;
  /** Source slot event compares newLevel - 1 against this value. */
  businessTriggerLevel?: number;
  startImmediately?: boolean;
  /** Open this offer for the final part of the occurrence. */
  endWindowSeconds?: number;
  id: string;
  referenceName: string;
  /** Null when the event schedule supplies the promo payload externally. */
  crateId: string | null;
  purchaseCurrencyType: number;
  purchaseReferenceName: string;
  purchaseValueMultiplier: string;
  currencyCost: string;
  usdValue: string;
  durationSeconds: number;
  reminderAfterSeconds: number;
  availableSeason: number;
  goalTriggerId: string | null;
  businessTriggerId: string | null;
  milestoneTriggerIndex: number;
  /** True when activation is supplied by a global/runtime campaign rather than this balance. */
  externalActivation?: boolean;
}

export interface LteTradeSide {
  quantity: string;
  currencyType: number;
  assetId: string | null;
}

export interface LteTrade {
  id: string;
  /** False for captured placeholder definitions that are not eligible for live pools. */
  enabled?: boolean;
  tradeCharacterId: string | null;
  removeFromPoolWhenComplete: boolean;
  takes: LteTradeSide;
  gives: LteTradeSide;
}

export type LteMilestoneRewardCurrency =
  | "gems"
  | "super_clickers"
  | "ad_skippers"
  | "tile_swaps"
  | "restoration_strength";

export interface LteMilestoneReward {
  currencyId: LteMilestoneRewardCurrency;
  amount: string;
}

export interface LteMilestones {
  id: string;
  /** One reward per threshold, or null when rewards belong to an external event schedule. */
  rewards: LteMilestoneReward[] | null;
  leaderboard: Record<string, unknown>;
}

export interface LteBalance {
  format: "rockbite.lte-balance";
  schemaVersion: number;
  id: string;
  provenance?: {
    captureId: string;
    capturedAt: string;
    gameVersion: string;
    gameVersionCode: number;
    playerTitle: string;
    scheduledContentId: string;
    contentSkin: string;
    balanceRoot: string;
    economy: string;
    story: number;
    sourceManifestSha256: string;
    identityMappingSha256: string;
  };
  expressionLanguage: "rawhide-v1";
  settings: {
    upsellDialogSeason: number;
    softCurrencyConversionRate: string;
    softCurrencyConversionMax: string;
    timerTrunkIntervalSeconds: number;
    cardResetIntervalSeconds: number;
    cardShop: {
      offerSlots: number;
      costs: LteCardShopCost[];
      /** All managers, including locked ones; role-based Training Point prices. */
      managerCards?: { globalOrAutomation: string; other: string };
      /** Adds unlocked stations' renovation cards to the same uniform manager pool. */
      renovationCards?: string;
    };
    softCurrencyVideoAdIntervalSeconds: { min: number; max: number };
    alternateSoftCurrencyVideoAdIntervalSeconds: { min: number; max: number };
    softCurrencyVideoAdReward: string;
    softCurrencyVideoAdProgression?: {
      requiredBusinessId: string;
      requiredBusinessLevel: number;
      claimsPerLevel: number;
      levelCooldownSeconds: number;
      subsequentRewards: string[];
    };
    milestoneThresholds: string[];
    sourceManagerCardDropOffset?: number;
    sourceBusinessCardDropOffset?: number;
  };
  managerUpgrades: {
    costs: LteManagerUpgradeCostTable[];
  };
  /** Optional for existing balances that have no paid station-card upgrade economy. */
  businessUpgrades?: {
    costs: LteBusinessUpgradeCostTable[];
  };
  economy: {
    id: string;
    variables: Array<{
      id: string;
      defaultValue: string;
    }>;
  };
  season: {
    id: string;
    startingIdleCurrency: string;
    activeBusinessIds: string[];
    tradePool: string[];
    dynamicTradePool: string[];
    staticTradePool: string[];
    tradeSpawnIntervalMinSeconds: number;
    tradeSpawnIntervalMaxSeconds: number;
    storeCardIds: string[];
    storeTrunkCrateIds: string[];
    seasonCrateIds: string[];
    timeSkipIds: string[];
    filterEpicCardsFromStore: boolean;
    maxSimultaneousGoals: number;
    goalPools: { easy: string[]; medium: string[]; hard: string[] };
    /** After a claim, skip already-satisfied upcoming absolute goals without rewards. */
    skipSatisfiedGoals?: boolean;
    goalsUntilComplete: number;
  };
  businesses: LteBusiness[];
  characters: LteCharacter[];
  costumes: Array<{
    id: string;
    visualSlot: number;
    rarity: number;
    bonusIds: string[];
  }>;
  goals: LteGoal[];
  crates: LteCrate[];
  storeCrates: Array<{
    id: string;
    crateId: string;
    displayName?: string;
    purchaseCurrencyType: number;
    purchasePrice: string;
  }>;
  timeSkips: Array<{
    id: string;
    purchaseCurrencyType: number;
    purchasePrice: string;
    skipSeconds: number;
  }>;
  softCurrencyPacks: Array<{
    id: string;
    displayName: string;
    purchaseCurrencyType: number;
    purchasePrice: string;
    rewardQuantity: string;
  }>;
  trades: LteTrade[];
  monetization: {
    bestDeal?: { storeProductName: string; crateId: string; priceUsd: number };
    promoConfiguration: {
      id: string;
      firstTimeBuyerSeason: number;
      firstTimeBuyerCompletedGoals: number;
      checkIntervalSeconds: string;
      firstTimeBuyerPack: {
        id: string;
        referenceId: string | null;
        storeProductName: string | null;
        softCurrencyReward: string;
      } | null;
    };
    adBonus: { id: string; variableId: string; modifier: LteModifier };
    promos: LtePromo[];
  };
  milestones: LteMilestones | null;
}
