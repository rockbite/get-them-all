import { readDailyQuests, saveDailyQuests, type DailyQuestState } from '../game/daily-quests/DailyQuestData';
import { readRateUsHistory, type RateUsHistory } from '../platform/store-review/StoreReviewService';
import { remoteConfig } from '../remote-config/RemoteConfig';
import { readOfflineBalanceTerms, type OfflineBalanceTerms } from './offlineBalanceTerms';
import { readHaykBalloonArrival, type HaykBalloonArrival } from '../experiments/hayk-balloon/HaykBalloonExperiment';
import { isStorageQuotaError, readParkedAnalytics, tryWriteTelemetry } from './restoredAnalytics';
import { readVaultRanks, type VaultRanks } from '../game/vault/VaultCatalog';
import { legacyAnalyticsVenue } from './legacyAnalyticsVenue';
import { legacyVenueStart, readLegacyGate } from './LegacyGateMigration';
import { AccountEpoch } from './accountEpoch';
import { clearPlayerSave, legacyGateSourceKey, SAVE_KEY } from './playerSaveScope';
import { readGemTransfer, type GemTransfer } from '../game/session/GemJournal';
import { firstManagerId, grantCards, readManagerProgress, secondsPerAwayCash, readVenueBoxes, type VenueBox, type ManagerProgress } from '../game/managers/ManagerEconomy';
import { premiumStarterPack, starterPack, type StarterPackChoice } from '../game/boxes/StarterPack';
import type { AwayReport } from '../game/AwayEarnings';
import { keepInstalledDoor } from '../game/economy/WheelSteps';
import { readOpeningCity, type OpeningCity } from '../game/Hometown';
import { migrateCampaignDoor, previousNativeDoorLimits } from './migrateWheel';
import { readStationDispatch } from '../game/stations/WalkerStations';
import type { PlazaSnapshot } from '../game/stations/PlazaQueue';
import { readTutorialProgress, type TutorialProgress } from '../tutorial/FirstVisitTutorial';
import { BigNumber } from '../game-data/BigNumber';
import { balance } from '../game/UpgradeCatalog';
import { levelForCity, levelForLegacyRun, levels, preCampaignLevels } from '../game/economy/Balance';
import { readQuestPayouts, type QuestPayoutState } from '../game/economy/CampaignQuestPayouts';
import { startingCredit } from '../game/economy/LevelDef';
import { LevelRun } from '../game/economy/LevelRun';
import { doorUpgradeIds, type DoorUpgrade, type LevelDef, type RunSnapshot } from '../game/economy/types';
import { readGameAnalytics, type GameAnalyticsState } from '../analytics/GameAnalyticsState';

import type { AdBreakState } from '../platform/ads/AdBreakPolicy';

import { readSupplyRun, type SupplyState } from '../game/offers/SupplyRunData';

import { consumableIds } from '../game/rewards/RewardItem';
import type { ConsumableStock, ConsumableTimers } from '../game/rewards/Consumables';

import { readMiniOffers, type MiniOfferState } from '../game/offers/MiniOfferPolicy';
import { readRescueRewardClaims, type RescueRewardClaims } from '../game/minigame/RescueRewards';
import { readAcceptedPuzzles } from '../game/minigame/RescueProgress';

export { SAVE_KEY };
/**
 * `rings`, `run`, `stationCredit` and `savedAt` are written when the game saves.
 * Between saves the session's wallet and run hold the live values.
 */
export interface PlayerData {
  offlineBalance?: OfflineBalanceTerms;
  balanceVersion?: { hash: string; versions: string[] };
  bannerExempt?: boolean;
  openingCity?: OpeningCity;
  version: 3;
  wheelCatalog: 1;
  /** Set once on a fresh campaign. Older saves use the standard wheel. */
  earlyV9Wheel?: boolean;
  /** Combined Hayk and levels 1–3 wheel treatment, fixed when the campaign starts. */
  earlyGameEnabled?: boolean;
  /** An older in-progress stop may need its original station slots and saved shop IDs until renovation. */
  venueLayout: 'itinerary' | 'previous';
  legacyGateMigration?: 1;
  legacyCatchUpIndex?: number;
  createdAt: number;
  savedAt: number;
  tutorials: TutorialProgress;
  revealedDoorSlots: DoorUpgrade[];
  adBreaks: AdBreakState;
  rateUs?: RateUsHistory;
  crankHintDone: boolean;
  debugEventsUnlocked: boolean;
  vaultRanks: VaultRanks;
  vaultTestMode?: 'on' | 'off';
  /** Furthest completed venue credited when staging console level jumps. */
  debugClearedVenues?: number;
  /** BigNumber save text. */
  rings: string;
  /** Highest ring balance recorded before a purchase in this level. */
  levelPeakRings: BigNumber;
  levelSpentRings: BigNumber;
  gems: BigNumber;
  puzzleRewards: RescueRewardClaims;
  /** Bonus invitations already accepted; retries during the same visit do not consume another ID. */
  puzzlesAccepted: number[];
  adTickets: BigNumber;
  lteGemTransfer?: GemTransfer;
  /** Verified consumable receipts (older saves used this ledger for gem packs only). */
  gemPurchaseReceipts: string[];
  lteAwardsApplied: string[];
  cash: BigNumber;
  managers: ManagerProgress;
  managerGiftBoxes: VenueBox[];
  /** Shop daily cash: claims taken (1 free, 2 with the ad) in the reset day starting at `day`. */
  dailyCash?: DailyCashState;
  dailyQuests?: DailyQuestState;
  managerIntroPending?: boolean;
  supplyRun?: SupplyState;
  starterPackEndsAt?: number;
  premiumStarterEndsAt?: number;
  starterPackReceipt?: string;
  premiumStarterReceipt?: string;
  starterPackChoice?: StarterPackChoice;
  goldenDoorEnabled?: boolean;
  permanentProfitReceipt?: string;
  legacyManagerBalance?: boolean;
  questCashFirst: boolean;
  questPayouts: QuestPayoutState;
  /** Seconds toward the next whole banknote from time away. */
  awayCashSeconds: number;
  offlineOffer?: AwayReport;
  lastManagerEvent: number;
  managerEventCards: number;
  managerEventId?: string;
  /** Physical admissions since world population tracking began. */
  doorPassages: BigNumber;
  /** Event totals already included in doorPassages, keyed by occurrence ID. */
  eventDoorPassages: Record<string, string>;
  /** Lifetime. */
  admitted: number;
  /** How many times the level list has been finished. */
  location: number;
  levelIndex: number;
  levelAdmitted: number;
  run: RunSnapshot;
  /** Walkers each station is holding. */
  stationCredit: number[];
  /** Queue and approaching wheel parties already included in stationCredit. */
  plaza?: PlazaSnapshot;
  questsClaimed: string[];
  incomeBoostUntil: number;
  /** The first free boost keeps its own payout until the ordinary banked time begins. */
  tutorialIncomeBoostUntil?: number;
  incomeBoostDurationSeconds?: number;
  miniOffers: MiniOfferState;
  consumableUntil: ConsumableTimers;
  consumableStock: ConsumableStock;
  consumableReceipts: string[];
  immediateUpgradeUses?: { day: number; count: number };
  lastAdGrant?: string;
  lastTicketGrant?: string;
  lastLegacyTicketGrant?: string;
  lastBalloonOfferAd?: string;
  balloonCooldown: number;
  haykBalloonTestMode?: 'on' | 'off';
  haykBalloonArrival?: HaykBalloonArrival;
  balloonOffer?: { until: number; seconds: number } & ({ rings: string; liveQuote?: boolean } | { gems: string });
  analytics: GameAnalyticsState;
}
function readBannerExemption(saved?: (Partial<PlayerData> & { bannerHistory?: string; lastScavengerAd?: string }) | null) {
  if (typeof saved?.bannerExempt === 'boolean') return saved.bannerExempt;
  return !!(saved?.bannerHistory === 'exempt' || saved?.lastAdGrant || saved?.lastBalloonOfferAd ||
    saved?.lastScavengerAd || saved?.permanentProfitReceipt || saved?.starterPackReceipt || saved?.premiumStarterReceipt ||
    saved?.adBreaks?.purchaseProtectedUntil || saved?.gemPurchaseReceipts?.length || saved?.adBreaks?.spacingSource === 'rewarded');
}
const natural = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export interface DailyCashState { day: number; claims: number; shownDay?: number }
function readDailyCash(value: unknown): DailyCashState | undefined {
  if (!value || typeof value !== 'object') return;
  const { day, claims, shownDay } = value as Record<string, unknown>;
  if (!natural(day) || !natural(claims) || claims > 2) return;
  return { day, claims, ...(natural(shownDay) && { shownDay }) };
}

/** The amount in BigNumber save text, when it is one and is not below zero. */
function savedAmount(text: unknown) {
  if (typeof text !== 'string') return undefined;
  let amount;
  try { amount = BigNumber.fromSaveString(text); } catch { return undefined; }
  return amount.compareToNumber(0) < 0 ? undefined : amount;
}

function readBalloonOffer(value: unknown): PlayerData['balloonOffer'] {
  if (!value || typeof value !== 'object') return;
  const { until, seconds, rings, gems, liveQuote } = value as Record<string, unknown>;
  if (!natural(until) || until <= Date.now() || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return;
  if (gems !== undefined) {
    if (rings === undefined && typeof gems === 'string' && savedAmount(gems)?.compareTo(BigNumber.ZERO) === 1) return { until, seconds, gems };
    return;
  }
  if (typeof rings === 'string' && savedAmount(rings)?.compareTo(BigNumber.ZERO) === 1)
    return { until, seconds, rings, ...(liveQuote === true && { liveQuote }) };
}

/**
 * The run a version 3 save holds. A snapshot that does not fit the level, as
 * after a balance change, starts that level fresh.
 */
function readRun(level: LevelDef, saved: unknown) {
  try {
    if (!saved || typeof saved !== 'object') throw new Error('The save has no run');
    return new LevelRun(level, saved as RunSnapshot);
  } catch (error) {
    console.warn(`The saved run was dropped and ${level.id} starts fresh.`, error);
    return new LevelRun(level);
  }
}

/** Refund removed level-one shop entries once, before validating the run against the new list. */
function refundOldSubwayUpgrades(saved: RunSnapshot): BigNumber {
  const refund = new BigNumber();
  if (!Array.isArray(saved?.upgrades)) return refund;
  const oldPrices = new Map([
    ['plaza-1', '6e1'], ['walk-1', '1.5e2'], ['tip-1', '3.9e2'], ['a-value-1', '4e2'], ['plaza-2', '1e3'],
  ]);
  saved.upgrades = saved.upgrades.filter(id => {
    const price = oldPrices.get(id);
    if (!price) return true;
    refund.add(BigNumber.fromSaveString(price));
    oldPrices.delete(id);
    return false;
  });
  return refund;
}

/** Recover purchases from saves made before the level tracked spending. */
function restoredSpending(run: LevelRun, levelIndex: number, door: RunSnapshot['door']) {
  // These saves predate city prices. Reconstruct exactly what their old purchases cost.
  const legacy = preCampaignLevels[levelIndex], spent = new BigNumber(), fresh = new LevelRun(legacy);
  run.stationLevels.forEach((target, i) => {
    while (fresh.stationLevels[i] < target) {
      spent.add(fresh.stationCost(i)!);
      fresh.upgradeStation(i);
    }
  });
  for (const upgrade of legacy.upgrades) if (run.has(upgrade.id)) spent.add(fresh.upgradePrice(upgrade.id));
  for (const id of doorUpgradeIds) {
    // On older saves later in the zone, door levels could have carried in for free.
    const carried = preCampaignLevels[levelIndex - 1]?.door[id].length ?? 0;
    for (let level = carried; level < Math.min(door[id], legacy.door[id].length); level++) spent.add(new BigNumber().set(legacy.door[id][level]));
  }
  return spent;
}

export class PlayerSave {
  constructor(private readonly storage = localStorage, private readonly key = SAVE_KEY, private readonly epoch = new AccountEpoch(storage)) {}

  load(): PlayerData {
    const raw = this.storage.getItem(this.key);
    let saved;
    try { saved = raw && JSON.parse(raw); } catch { /* Recover an unreadable local save. */ }
    const legacy = readLegacyGate(saved);
    if (legacy) {
      const start = legacyVenueStart(undefined, legacy.levelIndex, legacy.door);
      saved = {
        ...start, version: 3, wheelCatalog: 1, legacyGateMigration: 1, stationCreditUnit: 'passengers',
        cash: start.cash.toSaveString(), levelSpentRings: '0', levelPeakRings: '0', managers: {},
        createdAt: saved.createdAt, analytics: saved.analytics, adBreaks: saved.adBreaks,
        lastAdGrant: saved.lastAdGrant, lastBalloonOfferAd: saved.lastBalloonOfferAd ?? saved.lastScavengerAd,
        admitted: legacy.admitted, crankHintDone: legacy.crankHintDone, incomeBoostUntil: legacy.incomeBoostUntil,
      };
    }
    // A save of any other version starts a new game. Only the fields read without `current` carry over.
    const current = saved?.version === 3;
    const pendingGifts: unknown = current && saved.managerGiftBoxes;
    const levelIndex = current && natural(saved.levelIndex) && saved.levelIndex < levels.length ? saved.levelIndex : 0;
    const location = current && natural(saved.location) ? saved.location : 0;
    const earlyGameEnabled = raw === null ? remoteConfig.flag('early_game_enabled', false) : current && saved.earlyGameEnabled === true;
    const earlyV9Wheel = raw === null ? !earlyGameEnabled && remoteConfig.flag('early_v9_wheel', false) : current && saved.earlyV9Wheel === true;
    let level = levelForCity(levelIndex, location + 1, undefined, earlyV9Wheel, earlyGameEnabled);
    let venueLayout: PlayerData['venueLayout'] = 'itinerary';
    if (current && (saved.venueLayout === 'previous' || (saved.venueLayout === undefined && Array.isArray(saved.run?.stations)))) {
      const original = levelForLegacyRun(levelIndex, location + 1);
      // Later cities previously reused the seven opening shops. A number like “crew-2”
      // alone cannot identify the paid-for worker area after switching to a different restaurant.
      const invested = saved.run?.upgrades?.length || (Array.isArray(saved.run?.stations) &&
        saved.run.stations.some((rank: number, i: number) => rank > (i === 0 ? 1 : 0)));
      if (original.referenceService?.restaurant !== level.referenceService?.restaurant &&
          (saved.venueLayout === 'previous' || original.stations.length !== level.stations.length || invested)) {
        level = original;
        venueLayout = 'previous';
      }
    }
    const refund = current && saved.venueLayout === undefined && levelIndex === 0 ? refundOldSubwayUpgrades(saved.run) : new BigNumber();
    // These levels gained stations at the end. Keep the original slot IDs and all purchases.
    const previousSlots: Record<string, number> = { 'level-5': 4, 'level-6': 5, 'level-7': 5 };
    const previous = previousSlots[level.id];
    if (current && saved.venueLayout === undefined && previous && saved.run?.stations?.length === previous && Array.isArray(saved.run.stations)) {
      const locked = Array(level.stations.length - previous).fill(0);
      saved.run.stations.push(...locked);
      if (Array.isArray(saved.run.triageRemaining) && saved.run.triageRemaining.length === previous) saved.run.triageRemaining.push(...locked);
      if (Array.isArray(saved.stationCredit) && saved.stationCredit.length === previous) saved.stationCredit.push(...locked);
      const plaza = saved.plaza;
      if (plaza) {
        for (const counts of [plaza.queued, plaza.slotRemainders, plaza.stationDispatch?.phases,
          plaza.stationDispatch?.ready, plaza.stationDispatch?.subwayRemainders, plaza.stationDispatch?.fourthTripProgress]) {
          if (Array.isArray(counts) && counts.length === previous) counts.push(...locked);
        }
        const rollOnStart = plaza.stationDispatch?.rollOnStart;
        if (Array.isArray(rollOnStart) && rollOnStart.length === previous) rollOnStart.push(...locked.map(() => true));
        const factors = plaza.stationDispatch?.tripTimeFactors;
        if (Array.isArray(factors) && factors.length === previous) factors.push(...locked.map(() => 1));
        const express = plaza.stationDispatch?.expressTrips;
        if (Array.isArray(express) && express.length === previous) express.push(...locked.map(() => null));
        for (const groups of [plaza.wheelGroups, plaza.fares, plaza.stationDispatch?.trips, plaza.stationDispatch?.tripFares, plaza.stationDispatch?.tripVips]) {
          if (Array.isArray(groups) && groups.length === previous) groups.push(...locked.map(() => []));
        }
      }
    }
    const template = preCampaignLevels[levelIndex];
    let legacyDoor;
    if (current && saved.wheelCatalog !== 1 && saved.run?.door) {
      try {
        legacyDoor = migrateCampaignDoor(saved.run, template, location + 1);
        keepInstalledDoor(level, saved.run);
      }
      catch { saved.run = undefined; } // Invalid old ranks follow the normal invalid-run recovery.
    }
    // Catalog-1 saves use native ranks. A newly lowered shop cap must
    // preserve hardware bought from either earlier native shop.
    if (current && saved.wheelCatalog === 1 && saved.run?.door
        && (saved.run.retainedDoor == null || typeof saved.run.retainedDoor === 'object')) {
      const previous = previousNativeDoorLimits(location + 1, levelIndex + 1);
      for (const key of doorUpgradeIds) {
        const installed = saved.run.door[key];
        if (Number.isInteger(installed) && installed > level.door[key].length && installed <= previous[key]) {
          (saved.run.retainedDoor ??= {})[key] = installed;
        }
      }
    }
    const run = current ? readRun(level, saved.run) : new LevelRun(level);
    level = run.def;
    legacyDoor ??= { ...run.door };
    const credit = current && saved.stationCredit, claimed = current && saved.questsClaimed;
    const questsClaimed = Array.isArray(claimed) && claimed.every(id => typeof id === 'string') ? claimed as string[] : [];
    const passengerUnits = saved?.stationCreditUnit === 'passengers';
    // Before passenger-unit saves, each stored wheel slot stood for the old run's ranked group size.
    const creditRun = Array.isArray(credit) && !passengerUnits ? new LevelRun(preCampaignLevels[levelIndex], { ...run.snapshot(), door:legacyDoor }) : run;
    const stationCredit = Array.isArray(credit) && credit.length === level.stations.length
      && credit.every(held => typeof held === 'number' && Number.isFinite(held) && held >= 0)
      ? (credit as number[]).map((held, i) => passengerUnits ? held : held * creditRun.passengersPerSlot(i))
      : current ? level.stations.map(() => 0) : startingCredit(level);
    const plaza = current && passengerUnits && saved.plaza;
    const validPlaza = Array.isArray(plaza?.queued) && plaza.queued.length === stationCredit.length
      && plaza.queued.every((n: unknown, i: number) => natural(n) && n <= stationCredit[i])
      && Array.isArray(plaza.slotRemainders) && plaza.slotRemainders.length === stationCredit.length
      && plaza.slotRemainders.every((n: unknown) => typeof n === 'number' && n >= 0 && n < 1);
    const dispatch = validPlaza && readStationDispatch(plaza.stationDispatch, stationCredit.map((n, i) => n - plaza.queued[i]));
    const manifest = validPlaza && plaza.wheelGroups;
    const validManifest = Array.isArray(manifest) && manifest.length === stationCredit.length &&
      manifest.every((groups, i) => Array.isArray(groups) && groups.every(n => natural(n) && n > 0)
        && groups.reduce((sum, n) => sum + n, 0) <= plaza.queued[i]);
    const balloonReceipt = saved?.lastBalloonOfferAd ?? saved?.lastScavengerAd;
    const balloon = current && saved.balloonOffer;
    const offer = current && saved.offlineOffer;
    const offerRings = savedAmount(offer?.rings);
    const offlineOffer: AwayReport | undefined = offerRings && offerRings.compareToNumber(0) > 0
      && typeof offer.id === 'string' && natural(offer.seconds) && natural(offer.capSeconds) && offer.capSeconds > 0
      ? { id: offer.id, rings: offerRings, seconds: offer.seconds, capSeconds: offer.capSeconds,
        adMultiplier: typeof offer.adMultiplier === 'number' && offer.adMultiplier >= 1 ? offer.adMultiplier : balance.awayAdMultiplier,
        cash: savedAmount(offer.cash), waiting: natural(offer.waiting) ? offer.waiting : 0,
        bought: 0, people: 0, shown: offer.shown === true } : undefined;
    const managers = readManagerProgress(current ? saved.managers : undefined, location ? levels.length : levelIndex, current && pendingGifts === undefined);
    const legacyIndex = current && saved.legacyGateMigration !== 1 ? Math.max(
      natural(saved.legacyCatchUpIndex) && saved.legacyCatchUpIndex <= 3 ? saved.legacyCatchUpIndex : 0,
      legacyAnalyticsVenue(saved.analytics) ?? 0) : 0;
    let starterPackEndsAt = current && natural(saved.starterPackEndsAt) ? saved.starterPackEndsAt as number : undefined;
    let premiumStarterEndsAt = current && natural(saved.premiumStarterEndsAt) ? saved.premiumStarterEndsAt as number : undefined;
    if (starterPackEndsAt && premiumStarterEndsAt === undefined &&
        (saved.starterPackChoice === 'undecided' || saved.starterPackChoice === 'premium')) {
      // Earlier chooser saves recorded seven days from introduction as their only deadline.
      premiumStarterEndsAt = Math.max(0, starterPackEndsAt - starterPack.durationMs + premiumStarterPack.durationMs);
      starterPackEndsAt = premiumStarterEndsAt + starterPack.durationMs;
    }
    const savedTimers = current && (saved.consumableUntil ?? saved.ringBoostUntil);
    const savedStock = current && saved.consumableStock;
    const offlineBalance = current ? readOfflineBalanceTerms(saved.offlineBalance) : undefined;
    const data = {
      offlineBalance,
      balanceVersion: current && saved.balanceVersion ? saved.balanceVersion as PlayerData['balanceVersion'] : undefined,
      ...(legacyIndex > 0 ? { legacyCatchUpIndex: legacyIndex } : {}),
      ...(current && saved.legacyGateMigration === 1 ? { legacyGateMigration: 1 as const } : {}),
      version: 3 as const, wheelCatalog: 1 as const, earlyV9Wheel, earlyGameEnabled, venueLayout, createdAt: natural(saved?.createdAt) ? saved.createdAt : Date.now(),
      savedAt: current && natural(saved.savedAt) ? saved.savedAt : Date.now(),
      tutorials: readTutorialProgress(current ? saved.tutorials : undefined, current,
        levelIndex > 0 || location > 0 || questsClaimed.includes('admit')),
      rateUs: current ? readRateUsHistory(saved.rateUs) : undefined,
      bannerExempt: readBannerExemption(saved),
      adBreaks: {
        introducedAt: natural(saved?.adBreaks?.introducedAt) ? saved.adBreaks.introducedAt : Date.now(),
        choiceShown: saved?.adBreaks?.choiceShown === true,
        ...(current && saved.adBreaks?.earlyGameUnlocked === true ? { earlyGameUnlocked: true } : {}),
        ...(natural(saved?.adBreaks?.purchaseProtectedUntil)
          ? { purchaseProtectedUntil: saved.adBreaks.purchaseProtectedUntil } : {}),
        ...(saved?.adBreaks?.spacingSource === 'rewarded' || saved?.adBreaks?.spacingSource === 'interstitial'
          ? { spacingSource: saved.adBreaks.spacingSource } : {}),
        playSeconds: Number.isFinite(saved?.adBreaks?.playSeconds) ? Math.max(0, saved.adBreaks.playSeconds) : 0,
      },
      ...(current && natural(saved.debugClearedVenues) ? { debugClearedVenues: saved.debugClearedVenues as number } : {}),
      debugEventsUnlocked: current && saved.debugEventsUnlocked === true,
      vaultRanks: readVaultRanks(current && saved.vaultRanks),
      vaultTestMode: current && (saved.vaultTestMode === 'on' || saved.vaultTestMode === 'off') ? saved.vaultTestMode as 'on' | 'off' : undefined,
      crankHintDone: current && saved.crankHintDone === true,
      rings: current && savedAmount(saved.rings) ? saved.rings as string : '0',
      levelSpentRings: current ? savedAmount(saved.levelSpentRings) ?? restoredSpending(run, levelIndex, legacyDoor) : new BigNumber(),
      levelPeakRings: savedAmount(current && saved.levelPeakRings) ?? new BigNumber(),
      cash: savedAmount(current && saved.cash) ?? new BigNumber(),
      managers,
      legacyManagerBalance: current && (saved.legacyManagerBalance === true ||
        (pendingGifts === undefined && Object.keys(managers).length > 0)),
      managerGiftBoxes: readVenueBoxes(pendingGifts),
      dailyQuests: current ? readDailyQuests(saved.dailyQuests) : undefined,
      dailyCash: current ? readDailyCash(saved.dailyCash) : undefined,
      managerIntroPending: current && saved.managerIntroPending === true,
      supplyRun: current ? readSupplyRun(saved.supplyRun) : undefined,
      starterPackEndsAt, premiumStarterEndsAt,
      permanentProfitReceipt: current && typeof saved.permanentProfitReceipt === 'string' ? saved.permanentProfitReceipt : undefined,
      premiumStarterReceipt: current && typeof saved.premiumStarterReceipt === 'string'
        ? saved.premiumStarterReceipt || undefined : undefined,
      starterPackChoice: current && ['undecided', 'classic', 'premium'].includes(saved.starterPackChoice)
        ? saved.starterPackChoice as StarterPackChoice : undefined,
      goldenDoorEnabled: current && typeof saved.goldenDoorEnabled === 'boolean' ? saved.goldenDoorEnabled : undefined,
      starterPackReceipt: current && typeof saved.starterPackReceipt === 'string' ? saved.starterPackReceipt : undefined,
      questCashFirst: current && saved.questCashFirst === true,
      questPayouts: readQuestPayouts(current ? saved.questPayouts : undefined, current ? location * levels.length + levelIndex + 1 : undefined),
      awayCashSeconds: current && Number.isFinite(saved.awayCashSeconds) && saved.awayCashSeconds >= 0
        && saved.awayCashSeconds < (offlineBalance?.cashPeriodSeconds ?? secondsPerAwayCash) ? saved.awayCashSeconds as number : 0,
      offlineOffer,
      managerEventId: current && typeof saved.managerEventId === 'string' ? saved.managerEventId as string : undefined,
      managerEventCards: current && natural(saved.managerEventCards) ? saved.managerEventCards : 0,
      lastManagerEvent: current && natural(saved.lastManagerEvent) ? saved.lastManagerEvent : 0,
      lteAwardsApplied: current && Array.isArray(saved.lteAwardsApplied)
        ? saved.lteAwardsApplied.filter((id: unknown) => typeof id === 'string') : [],
      lteGemTransfer: current ? readGemTransfer(saved.lteGemTransfer) : undefined,
      gemPurchaseReceipts: current && Array.isArray(saved.gemPurchaseReceipts)
        ? saved.gemPurchaseReceipts.filter((receipt: unknown) => typeof receipt === 'string') as string[] : [],
      adTickets: savedAmount(current && saved.adTickets)?.round() ?? new BigNumber(),
      gems: current && natural(saved.gems) ? new BigNumber().set(saved.gems)
        : savedAmount(current && saved.gems) ?? new BigNumber(),
      puzzleRewards: readRescueRewardClaims(current ? saved.puzzleRewards : undefined),
      doorPassages: savedAmount(current && saved.doorPassages) ?? new BigNumber(),
      eventDoorPassages: Object.fromEntries(Object.entries(current && saved.eventDoorPassages || {})
        .filter(([, value]) => savedAmount(value))) as Record<string, string>,
      admitted: current && natural(saved.admitted) ? saved.admitted : 0,
      location,
      openingCity: readOpeningCity(current && saved.openingCity, location > 0 || levelIndex > 0),
      levelIndex,
      levelAdmitted: current && natural(saved.levelAdmitted) ? saved.levelAdmitted : 0,
      run: run.snapshot(),
      stationCredit,
      plaza: validPlaza ? { queued: plaza.queued as number[], slotRemainders: plaza.slotRemainders as number[],
        ...(Array.isArray(plaza.fares) ? { fares: plaza.fares } : {}),
        ...(dispatch ? { stationDispatch: dispatch } : {}),
        ...(validManifest ? { wheelGroups: manifest as number[][] } : {}) } : undefined,
      questsClaimed,
      incomeBoostUntil: current && natural(saved.incomeBoostUntil) ? saved.incomeBoostUntil : 0,
      tutorialIncomeBoostUntil: current && natural(saved.tutorialIncomeBoostUntil) ? saved.tutorialIncomeBoostUntil : undefined,
      incomeBoostDurationSeconds: current && natural(saved.incomeBoostDurationSeconds) && saved.incomeBoostDurationSeconds > 0
        ? saved.incomeBoostDurationSeconds : undefined,
      miniOffers: readMiniOffers(current && saved.miniOffers),
      consumableUntil: Object.fromEntries(consumableIds.flatMap(id => {
        const until = savedTimers?.[id];
        return natural(until) && until > 0 ? [[id, until]] : [];
      })),
      consumableReceipts: current && Array.isArray(saved.consumableReceipts)
        ? saved.consumableReceipts.filter((id: unknown) => typeof id === 'string' && id.length > 0) : [],
      consumableStock: Object.fromEntries(consumableIds.flatMap(id => {
        const amount = savedAmount(savedStock?.[id]);
        return amount && amount.compareToNumber(1) >= 0 ? [[id, amount.round()]] : [];
      })),
      immediateUpgradeUses: current && natural(saved.immediateUpgradeUses?.day) && natural(saved.immediateUpgradeUses.count)
        ? { day: saved.immediateUpgradeUses.day, count: saved.immediateUpgradeUses.count } : undefined,
      lastLegacyTicketGrant: current && typeof saved.lastLegacyTicketGrant === 'string' ? saved.lastLegacyTicketGrant : undefined,
      lastTicketGrant: current && typeof saved.lastTicketGrant === 'string' ? saved.lastTicketGrant as string : undefined,
      lastAdGrant: typeof saved?.lastAdGrant === 'string' ? saved.lastAdGrant as string : undefined,
      lastBalloonOfferAd: typeof balloonReceipt === 'string' ? balloonReceipt : undefined,
      balloonCooldown: current && Number.isFinite(saved.balloonCooldown)
        ? Math.max(0, Math.min(balance.balloonSpawnSeconds, saved.balloonCooldown)) : balance.balloonSpawnSeconds,
      balloonOffer: readBalloonOffer(balloon),
      haykBalloonTestMode: current && (saved.haykBalloonTestMode === 'on' || saved.haykBalloonTestMode === 'off')
        ? saved.haykBalloonTestMode : undefined,
      haykBalloonArrival: current ? readHaykBalloonArrival(saved.haykBalloonArrival) : undefined,
    };
    // The spare Conductor moved from scripted box 1 into box 0. Settle it for players between those claims.
    if (current && saved.managerGiftSchedule === undefined && !data.legacyManagerBalance && Array.isArray(pendingGifts)
        && saved.managers?.[firstManagerId] && !data.managerGiftBoxes.includes(0)
        && ((location === 0 && levelIndex === 2) || data.managerGiftBoxes.includes(1))) {
      grantCards(data, firstManagerId, 1);
    }
    if (refund.compareToNumber(0) > 0) {
      data.rings = BigNumber.fromSaveString(data.rings).add(refund).toSaveString();
      // Spending reconstructed from the surviving purchases already excludes the refund.
      if (savedAmount(saved.levelSpentRings)) {
        if (data.levelSpentRings.lessThen(refund)) data.levelSpentRings.set(0);
        else data.levelSpentRings.sub(refund);
      }
    }
    const analytics = readGameAnalytics(saved?.analytics, data, run, current);
    // Before reveals had receipts, existing players had already seen the slots their dock offered.
    const savedSlots: unknown = current && saved.revealedDoorSlots;
    const revealedDoorSlots = doorUpgradeIds.filter(id => Array.isArray(savedSlots)
      ? savedSlots.includes(id)
      : current && data.tutorials.revealed.includes('upgrade-dock') && (run.doorOffered(id) || analytics.features.includes(id)));
    const puzzlesAccepted = readAcceptedPuzzles(current ? saved.puzzlesAccepted : undefined, data.puzzleRewards, analytics);
    const player = { ...data, analytics, revealedDoorSlots, puzzlesAccepted };
    if (legacy && raw !== null) {
      this.epoch.requireCurrent();
      this.storage.setItem(legacyGateSourceKey(this.key), raw);
    }
    const parked = this.key === SAVE_KEY ? readParkedAnalytics(this.storage, player.analytics.pending) : undefined;
    if (!parked) {
      this.write(player);
      return player;
    }
    const original = player.analytics.pending;
    player.analytics.pending = parked.pending;
    try { this.write(player); }
    catch (error) {
      if (!isStorageQuotaError(error)) throw error;
      this.epoch.requireCurrent();
      // Move the queue instead of requiring room for two copies during handoff.
      this.storage.removeItem(parked.key);
      try { this.write(player); }
      catch (retryError) {
        player.analytics.pending = original;
        try {
          if (!isStorageQuotaError(retryError)) throw retryError;
          this.write(player);
        } finally {
          tryWriteTelemetry(this.storage, parked.key, JSON.stringify(parked.pending));
        }
      }
      return player;
    }
    if (this.epoch.current) this.storage.removeItem(parked.key);
    return player;
  }
  write(data: PlayerData) {
    if (!this.epoch.current) return;
    const offer = data.offlineOffer;
    this.storage.setItem(this.key, JSON.stringify({ ...data,
      dailyQuests: saveDailyQuests(data.dailyQuests),
      offlineOffer: offer && { ...offer, rings: offer.rings.toSaveString(), cash: offer.cash?.toSaveString() },
      managerGiftSchedule: 2, stationCreditUnit: 'passengers', levelSpentRings: data.levelSpentRings.toSaveString(),
      doorPassages: data.doorPassages.toSaveString(),
      consumableStock: Object.fromEntries(Object.entries(data.consumableStock).map(([id, amount]) => [id, amount.toSaveString()])),
      adTickets: data.adTickets.toSaveString(),
      levelPeakRings: data.levelPeakRings.toSaveString(), gems: data.gems.toSaveString(), cash: data.cash.toSaveString(),
    }));
  }
  readLegacyGateBackup(createdAt: number) {
    const raw = this.storage.getItem(legacyGateSourceKey(this.key));
    if (!raw) return;
    let saved;
    try { saved = JSON.parse(raw); } catch { return; }
    if (natural(createdAt) && saved?.createdAt === createdAt) return readLegacyGate(saved);
  }
  requireCurrent() { this.epoch.requireCurrent(); }
  reset() { if (this.epoch.current) clearPlayerSave(this.storage, this.key); }
}
