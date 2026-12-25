import type { DifficultyVariant } from '../../lte/contract/difficultyVariant';
import type { BigNumber } from '../../game-data/BigNumber';
import type { CampaignMutationUpgrade } from '../../game-data/balance/campaignUpgrades';
import type { CampaignLevelBalance } from '../../game-data/balance/campaignLevels';

/** Shared shapes of the level economy. The contract is docs/eatventure-plan/architecture.md. */

/** What a star doubles: the walkers a station sends, or the rings each of them pays. */
export type StarKind = 'walkers' | 'value';

export interface StationDef {
  id: string;
  /** Rings for the step from level 1 to level 2. Later steps grow by the grammar's costGrowth. */
  firstCost: number | BigNumber;
  /** Eatventure's base payout, before redistributing production across visible walkers. */
  value: number | BigNumber;
  /** Eatventure's base production interval in seconds. */
  interval: number;
  /** Visible passengers per outing at opening and max station rank. */
  outingRange?: [number, number];
  /** Optional start and end targets for the Metro growth curve, in walkers per minute. */
  walkerRateRange?: [number, number];
  /** What each star of the level's starLevels gives, in the same order. */
  stars: StarKind[];
  /** Walkers already waiting at the station when the level starts. None when left out. */
  startWalkers?: number;
}

export interface UpgradeDef {
  id: string;
  price: number | BigNumber;
  /** Present for additional gem-priced offers, whose paid terms are retained in the run snapshot. */
  gemOffer?: CampaignMutationUpgrade;
  /** Station id. Without it the effect applies to every station. */
  station?: string;
  title?: string;
  /** Bought upgrade needed before this entry appears. */
  requires?: string;
  /** Party size multiplier. A larger party is a count-only profit upgrade. */
  arrivalParty?: number;
  /** Share of a campaign group added as extra whole walkers from the same trip payout. */
  extraWalkerPercent?: number;
  /** Multiplies the time between arrivals. */
  arrivalInterval?: number;
  /** Multiplies automatic rotation speed. Requires a purchased motor. */
  motorSpeed?: number;
  /** Additive native prep-speed increase. +1 and +2 together produce four times base sales capacity. */
  cookSpeedIncrease?: number;
  /** Departure frequency. On a native cook row this changes transport cadence only. */
  walkers?: number;
  value?: number;
  /** Extra demand on the measured wheel while this fare purchase is owned. */
  slotLoadMultiplier?: number;
  /** Worker counts and walking speed apply only to their recovered worker area. */
  workerArea?: number;
  /** Venue-local hardware part, derived from a recovered restaurant capacity purchase. */
  wheelPart?: { stat: 'width' | 'gear' | 'coast'; amount: number };
  cars?: number;
  tableSeats?: number;
  crew?: number;
  customers?: number;
  walkSpeedIncrease?: number;
  walkSpeed?: number;
  /** Multiplies how much of their production stations hold when the door is full: a bigger plaza. */
  crowd?: number;
  /** Multiplies what a walker pays when the door's blades fling it through. */
  fling?: number;
}

export const doorUpgradeIds = ['gear', 'flywheel', 'motor', 'size', 'blade'] as const;
export interface WheelParts { width: number; gear: number; coast: number }
export const stockWheel: Readonly<WheelParts> = { width: 1, gear: 1, coast: 0 };
export type DoorUpgrade = typeof doorUpgradeIds[number];
export type DoorLevels = Record<DoorUpgrade, number>;

/** Native hardware rank limits. Each venue offers a prefix of each catalog. */
export const doorHardCaps: DoorLevels = { gear: 9, flywheel: 5, motor: 9, size: 12, blade: 5 };

/** A quest written in a level file. The finish quest is not written: it always comes last. */
export type QuestDef =
  | { id: string; type: 'admit'; count: number }
  | { id: string; type: 'rings' | 'earn-rings'; amount: string }
  | { id: string; type: 'open-station'; station: string }
  | { id: string; type: 'station-level'; station: string; level: number }
  | { id: string; type: 'door'; upgrade: DoorUpgrade; level: number };

export interface ReferenceServiceDef {
  restaurant: string;
  workerAreas: readonly number[];
  stationAreas: readonly number[];
  stationSlots: readonly number[];
  slotUnlockRanks: readonly number[];
  customerSlots: number;
  driveThru: boolean;
}

export interface LevelDef {
  /** Structural balance selected at venue entry, with the unmodified definition for older runs. */
  campaignBalance?: CampaignLevelBalance;
  baseCampaignLevel?: LevelDef;
  /** Passenger pace before station and shared-area walking upgrades. */
  baseWalkSpeed?: number;
  referenceService?: ReferenceServiceDef;
  /** Present on campaign instances. Hand-authored lab levels can still use the generic grammar. */
  campaign?: { levelIndex: number; displayedCity: number; layoutIndex?: number; difficulty?: DifficultyVariant };
  id: string;
  layoutId?: string;
  /** Walkers per base outing when a station opens. A station may override its curve with walkerRateRange. */
  openingOutingSize?: number;
  /** Shared vehicle load multiplier, growing geometrically from throughRank to maxStationLevel. */
  outingScale?: { throughRank: number; initial: number; final: number };
  maxStationLevel: number;
  starLevels: number[];
  crowdSeconds: number;
  /**
   * People the plaza holds at the end of the level: every station at max level, every
   * walker upgrade bought and the door the limit. It sets the level's group sizes.
   */
  crowdTarget: number;
  stations: StationDef[];
  upgrades: UpgradeDef[];
  /** Off-sale purchases that still grant their original effects in an older save. */
  retiredUpgrades?: UpgradeDef[];
  /** Prices per door upgrade. The list length is the upgrade's cap in this level. */
  door: Record<DoorUpgrade, (number | BigNumber)[]>;
  finishPrice: number | BigNumber;
  /** How many quest cards show at once. */
  questsShown: number;
  /** The level's quests in order, before the finish quest. Left out, they are generated from the stations and the door. */
  quests?: QuestDef[];
}

export interface Grammar {
  costGrowth: number;
  valueGrowth: number;
  unlockFactor: number;
}

export interface RunSnapshot {
  /** Structural balance stays fixed until departure; absence identifies a baseline run. */
  campaignBalance?: CampaignLevelBalance;
  /** Paid passengers toward the premium manager’s next guaranteed fare. */
  guestFareProgress?: number;
  /** Highest actual fare among the first 1–9 admissions in this venue's unfinished batch. */
  outbreak?: { count: number; highestFare: string };
  /** Passengers left in each station's post-upgrade fare window. */
  triageRemaining?: number[];
  wheelRankUnit?: 'purchase';
  /** Purchased ranks retained when the shop offers a shorter list after a catalog change. */
  retainedDoor?: Partial<DoorLevels>;
  /** Level of each station. 0 means locked. */
  stations: number[];
  /** Ids of bought general upgrades. */
  upgrades: string[];
  /** Original terms of bought mutation offers, retained until leaving this venue. */
  mutationUpgrades?: CampaignMutationUpgrade[];
  door: DoorLevels;
}
