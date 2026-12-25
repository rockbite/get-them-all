import type { ManagerRarity } from '../../game/managers/ManagerRarity';
import type { BigNumber } from '../../game-data/BigNumber';
import type { LteGoalRequirementType } from '../../../vendor/lte-runner/src/runtime';

export type StationId = string; // balance business id
export type ManagerId = string; // balance character id
export type QuestLane = 'easy' | 'medium' | 'hard';

export interface EventReward {
  kind: 'event-rings' | 'blue-cash' | 'gems' | 'manager-card' | 'station-card' | 'manager';
  /** The manager or station, for cards and managers. */
  id?: string;
  /** Owned by the result. */
  amount: BigNumber;
}

/** Already rolled and already granted. Showing it grants nothing. */
export interface BoxOpening {
  boxId: string;
  boxKind: string;
  rewards: readonly EventReward[];
}

export interface StationPurchase {
  stationId: StationId;
  levelsAdded: number;
  level: number;
  /** One per star crossed, in order. */
  stars: readonly { starIndex: number; level: number; box: BoxOpening }[];
}

/** For the ×1, ×10, ×100 and Max chips. The caller owns the object and its `price`. */
export interface StationStepQuote {
  levels: number;
  price: BigNumber;
  affordable: boolean;
}

export interface QuestClaim {
  lane: QuestLane;
  questId: string;
  box: BoxOpening | null;
  managerUnlocked: ManagerId | null;
}

export interface ManagerGemOffer {
  managerId: ManagerId;
  level: number;
  missingCards: number;
  missingBlueCash: BigNumber;
  gems: BigNumber;
  routeKey: string;
  stockCopies: number;
  tradeId: string | null;
  tradeCardsSpent: { id: string; quantity: number } | null;
  additionalOwnedBlueCash: BigNumber;
  surplusCards: number;
  surplusBlueCash: BigNumber;
}

export interface AwayCredit {
  seconds: number;
  rings: BigNumber;
}

export interface EventReadModel {
  revision: number;

  wallets: {
    eventRings: BigNumber; // rounded down
    blueCash: BigNumber;
    gems: BigNumber;
    /** Value in pots and on walkers. */
    inTransit: BigNumber;
    /** The runner's potential rate, as if every open station collected on time. */
    ringsPerSecond: BigNumber;
  };

  score: {
    value: BigNumber; // rounded down
    stagesReached: number;
    stageCount: number;
    /** Undefined after the last stage. */
    nextThreshold?: BigNumber;
    /** score ÷ nextThreshold, 0 to 1. */
    progress: number;
  };

  stations: readonly EventStationView[]; // in content.venue.stations order
  managers: readonly EventManagerView[];
  quests: Record<QuestLane, EventQuestView | null>;
  questsCompleted: number;
  questsToComplete: number;

  timedBox: { ready: boolean; /** live */ secondsLeft: number; intervalSeconds: number } | null;

  shop: {
    cards: readonly { assetId: string; rarity: number; currency: 'blue-cash' | 'gems'; price: BigNumber; affordable: boolean }[];
    /** live */ cardsRefreshSeconds: number;
    timeForwards: readonly {
      id: string;
      seconds: number;
      gems: BigNumber;
      affordable: boolean;
      /** What it would pay now. */ rings: BigNumber;
    }[];
    storeBoxes: readonly { id: string; boxId: string; gems: BigNumber; affordable: boolean }[];
    blueCashPacks: readonly { id: string; gems: BigNumber; blueCash: BigNumber; affordable: boolean }[];
    blueCashAd: { reward: BigNumber; /** live */ secondsLeft: number; lock?: { stationId: string; level: number } };
  };

  trade: {
    offer: { id: string; takes: EventTradeSide; gives: EventTradeSide; affordable: boolean } | null;
    /** live */ secondsToNext: number;
  };

  adBoost: { multiplier: number; secondsPerAd: number; /** live */ secondsLeft: number };
}

export interface EventTradeSide {
  kind: 'manager-card' | 'station-card' | 'blue-cash' | 'gems';
  id?: string;
  quantity: BigNumber;
  owned: BigNumber;
}

export interface EventStationView {
  id: StationId;
  slot: number;
  state: 'locked' | 'running' | 'ready' | 'automated';
  level: number;
  maxLevel: number;
  cycleSeconds: number;
  /** What one collection pays now. */
  quote: BigNumber;
  /** Walkers one vehicle carries now, and at the next level. */
  walkers: number;
  nextWalkers: number;
  /** quote ÷ walkers, rounded down. */
  ringsPerWalker: BigNumber;
  /** Null at the maximum level. `price` opens the station when locked. */
  next: { price: BigNumber; affordable: boolean; missing: BigNumber } | null;
  stars: { earned: number; total: number; nextLevel?: number; nextMultiplier?: string; progress: number };
  automation: {
    state: 'automated' | 'available' | 'needs-rings' | 'needs-manager' | 'needs-station-level' | 'unavailable';
    price: BigNumber;
    missing: BigNumber;
    managerId?: ManagerId;
    managerLevelRequired: number;
    managerLevel: number;
    stationLevelRequired: number;
  };
  /** The station's own card level. Null when the balance has no station-card costs. */
  card: {
    level: number;
    maxLevel: number;
    cards: number;
    cardsRequired?: number;
    blueCashRequired?: BigNumber;
    canUpgrade: boolean;
    blockedBy: 'locked' | 'max-level' | 'cards' | 'blue-cash' | null;
  } | null;
  unpaidWalkers: number;
}

export interface EventManagerView {
  id: ManagerId;
  rarity: ManagerRarity;
  role: 'automation' | 'station' | 'global' | 'collector';
  stationId?: StationId;
  owned: boolean;
  level: number;
  maxLevel: number;
  cards: number;
  cardsRequired?: number;
  blueCashRequired?: BigNumber;
  canUpgrade: boolean;
  blockedBy: 'locked' | 'max-level' | 'cards' | 'blue-cash' | null;
  /** Multipliers of the current and the next level. */
  bonus: { payout: number; speed: number; discount: number };
  nextBonus?: { payout: number; speed: number; discount: number };
  /** Present when the manager is owned and short of cards or blue cash. */
  gemOffer?: ManagerGemOffer & { affordable: boolean };
}

export interface EventQuestView {
  lane: QuestLane;
  id: string;
  /** The runner's requirement type, for the card's text and icon. */
  type: LteGoalRequirementType;
  subjectId: string | null;
  progress: BigNumber;
  target: BigNumber;
  fraction: number;
  claimable: boolean;
  reward: { boxId: string | null; boxKind: string | null; managerId: ManagerId | null };
}
