import { CampaignDailyQuests } from './session/CampaignDailyQuests';
import { CampaignAwayClaims } from './session/CampaignAwayClaims';
import { CampaignPurchases } from './session/CampaignPurchases';
import { CampaignQuestClaims } from './session/CampaignQuestClaims';
import { secondsToNextPurchase } from './economy/purchaseWait';
import { type ImmediateOffer } from './session/ImmediateUpgrade';
import type { CampaignRewardRequest, UpgradeTarget } from '../app/RewardedAds';
import { remoteConfig } from '../remote-config/RemoteConfig';
import { activeBalance, activeBalanceArtifact } from '../game-data/balance/runtime';
import { captureOfflineBalance } from './session/captureOfflineBalance';
import { interstitialPolicyKey, parseInterstitialConfig, type InterstitialTrigger } from '../platform/ads/InterstitialConfig';
import { CampaignVault } from './vault/CampaignVault';
import { CampaignRingShop } from './session/CampaignRingShop';
import { CampaignIncomeBoost } from './session/CampaignIncomeBoost';
import { openingRings } from './vault/VaultCatalog';
import { CampaignAdGrants } from './session/CampaignAdGrants';
import { GemJournal } from './session/GemJournal';
import { CampaignInventory } from './session/CampaignInventory';
import {
  type CashPack, earnedVenueBoxes, managerBonuses, managerCard, secondsPerAwayCash,
  type ManagerUpgradeOffer, venueReward, type ManagerBox,
} from './managers/ManagerEconomy';
import { EvacuationEffects } from './economy/EvacuationEffects';
import { TutorialManager } from '../tutorial/TutorialManager';
import { BigNumber } from '../game-data/BigNumber';
import type { PlayerData, PlayerSave } from '../storage/PlayerSave';
import { balance } from './UpgradeCatalog';
import { cityAtSlot, openingSlot, type OpeningCity } from './Hometown';
import { campaignPosition, levels } from './economy/Balance';
import { legacyVenueStart, type LegacyGate } from '../storage/LegacyGateMigration';
import { wheelAfterLevel } from './economy/WheelSteps';
import { levelJumpEntry } from './session/levelJumpEntry';
import { beginVenue, savedCampaignLevel } from './session/beginVenue';
import { canAffordUpgrade } from './session/upgradeAffordability';
import { LevelRun } from './economy/LevelRun';
import { type QuestPayout } from './economy/CampaignQuestPayouts';
import { finishQuest, QuestLog, type Quest } from './economy/Quests';
import { Wallet } from './economy/Wallet';
import type { DoorUpgrade, LevelDef, RunSnapshot } from './economy/types';
import type { Walker } from './crowd/DoorTraffic';
import type { World } from './World';
import { AwayEarnings, type AwaySource, type AwayReport } from './AwayEarnings';
import { settleAway } from './session/settleAway';
import { BalloonOffer, type BalloonCurrency } from './session/BalloonOffer';
import { GameAnalytics } from '../analytics/GameAnalytics';
import { stationProgress, type TutorialStep } from '../analytics/GameAnalyticsRegistry';
import type { AnalyticsEvents } from '../analytics/AnalyticsEvents';
import type { AnalyticsParams } from '../analytics/RockbiteAnalytics';

/** How often the session looks at what the player can afford. */
const checkSeconds = .5;
/** Eatventure unlocks the boost at displayed level 20 of the first station. */
const incomeBoostStationLevel = 20;
const venuePreviewStationLevel = 15;

/** Owns the player save and wallet across campaign levels. */
export class GameSession {
  readonly effects = new EvacuationEffects();
  readonly data: PlayerData;
  get interstitialConfig() { return activeBalanceArtifact() ? activeBalance().ads : parseInterstitialConfig(remoteConfig.string(interstitialPolicyKey)); }
  private readonly purchases: CampaignPurchases;
  private readonly awayClaims: CampaignAwayClaims;
  private readonly questClaims: CampaignQuestClaims;
  readonly dailyQuests: CampaignDailyQuests;
  readonly inventory: CampaignInventory;
  readonly ringShop: CampaignRingShop;
  readonly vault: CampaignVault;
  /** Only a live, authenticated server snapshot can supply the legacy portion. */
  readonly legacyAdTickets = new BigNumber();
  private readonly totalTickets = new BigNumber();
  get adTicketBalance() { return this.totalTickets.set(this.data.adTickets).add(this.legacyAdTickets).round(); }
  private readonly legacySource?: LegacyGate;
  private active: { index: number; run: LevelRun; quests: QuestLog };
  get levelIndex() { return this.active.index; }
  chooseOpeningCity?: () => OpeningCity;
  cityPosition(location = this.data.location, levelIndex = this.data.levelIndex) {
    const stop = campaignPosition(location, levelIndex);
    const first = openingSlot(this.data.openingCity);
    return { ...stop, first, city: cityAtSlot(stop.mapCity, first) };
  }
  private openingForLevel(location: number, levelIndex: number) {
    if (this.data.openingCity || (!location && !levelIndex)) return this.data.openingCity;
    return this.chooseOpeningCity?.() ?? { id: 'london', source: 'fallback' as const };
  }
  get landmarkCity() {
    const stop = this.cityPosition(this.data.location, this.levelIndex);
    return stop.absoluteLevel >= 2 ? stop.city : undefined;
  }
  get level(): LevelDef { return this.active.run.def; }
  get run() { return this.active.run; }
  get quests() { return this.active.quests; }
  get simulationPaused() { return this.gameplayRestricted() || this.away.hiddenAt !== undefined || document.hidden || !!this.away.report; }
  readonly wallet: Wallet;
  onOfflineCollected?: () => void;
  get offlineCapSeconds() {
    const base = Math.round(balance.offlineCapSeconds * this.vault.effect('hourglass'));
    return Math.floor(base * (1 + this.awayCapBonus));
  }
  onLevelStarted?: () => void;
  readonly tutorial: TutorialManager;
  readonly away = new AwayEarnings((seconds, live) => this.payAway(seconds, live));
  /** Anything changed, including rings. */
  revision = 0;
  /** A purchase or a quest changed. */
  upgradeRevision = 0;
  canStartBalloonOffer?: () => boolean;
  onUpgrade?: () => void;
  onMilestone?: () => void;
  onInterstitialTrigger?: (trigger: InterstitialTrigger) => void;
  /** `amount` is only valid during the call. */
  onReward?: (x: number, z: number, amount: BigNumber) => void;
  /** The quest is complete and its reward is already paid. */
  onQuestCollected?: (quest: Quest, paid: QuestPayout) => void;

  private readonly telemetry: GameAnalytics;
  readonly incomeBoost: CampaignIncomeBoost;
  private readonly adGrants: CampaignAdGrants;
  private readonly balloon: BalloonOffer;
  /** What one admitted walker pays. Every walker reuses it. */
  private readonly payout = new BigNumber();
  private readonly currentBalance = new BigNumber();
  private awayCapBonus = 0;
  private hasManagerCard = false;
  private balloonProductionReady = false;
  private finished = false;
  suspended = false;
  readonly gemJournal: GemJournal;
  private saveIn = 0;
  private checkIn = 0;
  private analyticsRetry = 0;

  constructor(private readonly save: PlayerSave, readonly world: World, activateLaunchBalance?: () => void,
    private gameplayRestricted: () => boolean = () => false) {
    const data = this.data = save.load();
    this.telemetry = new GameAnalytics(data);
    this.purchases = new CampaignPurchases(this, this.telemetry, () => save.requireCurrent(), run => this.write(run),
      () => this.peakRings(), () => this.purchased(), () => this.checkCampaignUnlocks(), () => this.saveSoon());
    this.awayClaims = new CampaignAwayClaims(this, this.telemetry);
    this.questClaims = new CampaignQuestClaims(this, this.telemetry, () => save.requireCurrent());
    this.vault = new CampaignVault(this, this.telemetry, () => save.requireCurrent());
    if (!data.legacyGateMigration && !data.location && data.levelIndex < 3) {
      this.legacySource = save.readLegacyGateBackup(data.createdAt);
    }
    this.ringShop = new CampaignRingShop(this, () => save.requireCurrent(), this.telemetry);
    this.inventory = new CampaignInventory(this, () => this.gemJournal.announce(), () => save.requireCurrent(), this.telemetry);
    this.gemJournal = new GemJournal(data, () => {
      this.save.requireCurrent();
      if (this.levelFinished) throw Error('Continue to the next level first.');
      this.flush();
    });
    const lastActive = data.savedAt;
    this.applyManagerEffects();
    this.wallet = new Wallet(data.rings);
    this.active = this.loadRun();
    this.dailyQuests = new CampaignDailyQuests(this, this.telemetry);
    this.tutorial = new TutorialManager(data, this.flush);
    const game = this;
    this.balloon = new BalloonOffer({
      get productionRevision() { return game.run.revision; },
      get incomeMultiplier() { return game.doorIncomeMultiplier; },
      get gemChance() { return game.vault.effect('pickaxe'); },
      get cargoMultiplier() { return game.vault.effect('suitcase'); },
      data,
      save: this.flush,
      revealed: () => this.balloonProductionReady && this.tutorial.isShowing('balloon-offer'),
      canStart: () => !this.canStartBalloonOffer || this.canStartBalloonOffer(),
      scheduledProduction: out => this.run.productionPerSecond(out),
      basePrepProduction: out => this.run.offlineProductionPerSecond(out),
      saveSoon: () => this.saveSoon(),
    });
    this.incomeBoost = new CampaignIncomeBoost(this, this.telemetry);
    this.adGrants = new CampaignAdGrants(this, this.telemetry, this.balloon, this.awayClaims.recordAway.bind(this.awayClaims));
    this.away.report = data.offlineOffer;
    this.away.returnSince(lastActive, false);
    const previousCashPeriod = data.offlineBalance?.cashPeriodSeconds ?? secondsPerAwayCash;
    if (activateLaunchBalance) {
      data.run = this.run.snapshot();
      activateLaunchBalance();
      this.applyManagerEffects();
      this.active = this.loadRun();
    }
    data.awayCashSeconds = data.awayCashSeconds / previousCashPeriod * secondsPerAwayCash;
    const artifact = activeBalanceArtifact();
    data.balanceVersion = artifact ? { hash: artifact.hash, versions: artifact.versions } : undefined;
    world.startRun(this, 'startup');
    window.addEventListener('pagehide', this.flush);
    this.away.bindLifecycle(this.flush);
    // A level starts while nobody has been admitted in it. A reload later in the level is not a start.
    if (!data.levelAdmitted) this.tutorial.events.emit('level-started');
    this.checkCampaignUnlocks();
  }

  private loadRun() {
    const { data } = this;
    const run = new LevelRun(savedCampaignLevel(data), data.run, this.effects);
    const quests = new QuestLog(run, () => data.levelAdmitted, type => type === 'earn-rings'
      ? this.wallet.balance(this.currentBalance).add(data.levelSpentRings) : this.peakRings(), data.questsClaimed);
    data.questsClaimed = quests.claimed;
    return { index: data.levelIndex, run, quests };
  }

  bindAnalytics(events: AnalyticsEvents) {
    this.telemetry.bind(events);
    this.dailyQuests.refresh();
    this.telemetry.startLevel(this.run);
    this.flush();
  }

  puzzleOffer(puzzleId: number, completedLevel: number) {
    return this.telemetry.puzzleOffer(puzzleId, completedLevel, () => this.savePlayerData());
  }

  tutorialHintShown(step: TutorialStep) {
    if (this.telemetry.tutorial('start', step)) this.flush();
  }

  tutorialPanelOpened(step: 'open_upgrade_dock' | 'open_first_station_card', source: 'tap' | 'guide', target: DoorUpgrade | number) {
    const id = typeof target === 'number' ? this.level.stations[target].id : target;
    if (this.telemetry.tutorial('complete', step, { open_source: source, target_id: id })) this.flush();
  }

  // Purchases stay open until the player claims the finish card.

  buyStation(i: number) { return this.purchases.buyStation(i); }
  buyUpgrade(id: string) { return this.purchases.buyUpgrade(id); }
  buyDoor(id: DoorUpgrade) { return this.purchases.buyDoor(id); }
  buyImmediateUpgrade(offer: ImmediateOffer) { return this.purchases.buyImmediateUpgrade(offer); }
  grantUpgradeAd(id: string, target: UpgradeTarget, source: 'rewarded_ad' | 'ad_ticket' = 'rewarded_ad', origin?: AnalyticsParams) {
    return this.purchases.grantUpgradeAd(id, target, source, origin);
  }

  private peakRings() {
    const balance = this.wallet.balance(this.currentBalance);
    return balance.lessThen(this.data.levelPeakRings) ? this.data.levelPeakRings : balance;
  }

  private purchased() {
    this.away.purchase();
    this.world.updateUpgrades();
    this.upgradeRevision++;
    this.revision++;
    this.onUpgrade?.();
  }

  /**
   * Holding the ring target qualifies the run. Claiming saves the next level. The
   * session then stops: `continueToNextLevel` loads what was saved.
   */
  finishLevel() {
    const { data, run, wallet } = this;
    if (this.finished || !run.stationsMaxed || !wallet.canAfford(run.finishPrice)) return false;
    this.dailyQuests.refresh();
    const last = this.levelIndex + 1 === levels.length, levelIndex = last ? 0 : this.levelIndex + 1;
    const reward = this.venueReward;
    const boxes = earnedVenueBoxes(data.location + 1, this.levelIndex, !!data.legacyManagerBalance);
    const previous = { ...data, analytics: structuredClone(data.analytics) };
    const questCashFirst = data.questCashFirst !== Boolean(this.quests.claimed.length % 2);
    data.cash = new BigNumber().set(data.cash).add(reward.cash).round();
    data.managerGiftBoxes = [...data.managerGiftBoxes, ...boxes.filter(box =>
      typeof box !== 'number' || !data.managerGiftBoxes.includes(box))];
    data.questCashFirst = questCashFirst;
    this.dailyQuests.stage('levels');
    this.telemetry.record('level_complete', { venue_id: this.level.id, ...stationProgress(run.stationLevels, this.level.maxStationLevel) });
    const location = data.location + (last ? 1 : 0);
    Object.assign(data, beginVenue(levelIndex, location, wheelAfterLevel(run.door, data), this.venueOpeningRings(), run.guestFares.progress), { openingCity: this.openingForLevel(location, levelIndex) });
    data.offlineBalance = captureOfflineBalance(this, data.run, this.awayCapBonus);
    this.telemetry.level();
    try { this.save.write(data); }
    catch (error) {
      Object.assign(data, previous);
      throw error;
    }
    this.finished = true;
    // The rings a report could add belong to the level that just ended.
    this.away.report = undefined;
    this.deliverAnalytics();
    this.upgradeRevision++;
    this.revision++;
    this.onMilestone?.();
    return true;
  }

  get legacyCatchUpIndex() {
    const { data } = this;
    const target = this.legacySource?.levelIndex ?? data.legacyCatchUpIndex;
    return !data.legacyGateMigration && !data.location && target !== undefined && target > data.levelIndex
      ? target : undefined;
  }

  chooseLegacyCatchUp(accept: boolean) {
    const target = this.legacyCatchUpIndex;
    if (target === undefined || this.finished || this.suspended || this.away.report || this.balloonOfferUntil > Date.now() || this.data.lteGemTransfer) return false;
    this.save.requireCurrent();
    if (!accept) {
      this.data.legacyGateMigration = 1;
      try { this.flush(); }
      catch (error) { delete this.data.legacyGateMigration; throw error; }
      return true;
    }
    const { data, legacySource } = this;
    const next = {
      openingCity: this.openingForLevel(0, target),
      ...legacyVenueStart({ ...data, run: this.run.snapshot() }, target, legacySource?.door),
      legacyGateMigration: 1 as const,
      // 1004's v2 loader reset admissions to zero. Its subsequent campaign admissions are separate.
      admitted: Math.min(Number.MAX_SAFE_INTEGER, data.admitted + (legacySource?.admitted ?? 0)),
      crankHintDone: data.crankHintDone || !!legacySource?.crankHintDone ||
        data.analytics.tutorial.turn_wheel?.complete === true,
      incomeBoostUntil: Math.max(data.incomeBoostUntil, legacySource?.incomeBoostUntil ?? 0),
      tutorials: { ...data.tutorials, revealed: [...new Set([...data.tutorials.revealed, 'upgrade-dock' as const])] },
    };
    this.save.write({ ...data, ...next });
    Object.assign(data, next);
    this.finished = true;
    this.continueToNextLevel();
    return true;
  }

  private venueOpeningRings() {
    const rank = this.vault.rank('check');
    return rank && this.vault.enabled ? openingRings(rank) : BigNumber.ZERO;
  }

  jumpToLevel(levelIndex: number) {
    if (this.finished) throw new Error('Continue to the next level first.');
    this.save.requireCurrent();
    const next = { ...levelJumpEntry(this.data, levelIndex, this.venueOpeningRings()), openingCity: this.openingForLevel(this.data.location, levelIndex) };
    this.save.write({ ...this.data, ...next });
    Object.assign(this.data, next);
    this.tutorial.revision++;
    this.away.report = undefined;
    this.finished = true;
    this.continueToNextLevel();
  }

  setDebugEventsUnlocked(enabled: boolean) {
    const previous = this.data.debugEventsUnlocked;
    this.data.debugEventsUnlocked = enabled;
    try { this.savePlayerData(); }
    catch (error) {
      this.data.debugEventsUnlocked = previous;
      throw error;
    }
  }

  topUpRings(target: BigNumber) {
    if (this.finished) throw new Error('Continue to the next level first.');
    const balance = this.wallet.balance(new BigNumber());
    if (!balance.lessThen(target)) return balance;
    this.write(this.run.snapshot(), target.toSaveString());
    this.wallet.setBalance(target);
    this.revision++;
    return target;
  }

  /** Shut off the outlets only once the player can actually use the finish card. */
  get drainingLevel() {
    return this.finished || (this.run.stationsMaxed && this.quests.active().some(quest => quest.id === finishQuest)
      && this.wallet.canAfford(this.run.finishPrice));
  }

  /** The level is complete and the save holds the next one. The session admits and saves nothing more. */
  get levelFinished() {
    return this.finished;
  }

  continueToNextLevel() {
    if (!this.finished) return;
    const { data } = this;
    this.applyManagerEffects();
    this.wallet.setBalance(BigNumber.fromSaveString(data.rings));
    this.active = this.loadRun();
    this.balloon.reset();
    this.away.reset();
    this.checkIn = this.saveIn = 0;
    this.world.startRun(this);
    this.finished = false;
    this.dailyQuests.refresh();
    this.upgradeRevision++;
    this.revision++;
    this.tutorial.events.emit('level-started');
    this.checkCampaignUnlocks();
    if (this.telemetry.startLevel(this.run)) this.flush();
    this.onLevelStarted?.();
  }

  // Permanent managers and campaign rewards

  get managersUnlocked() { return this.hasManagerCard && this.inventory.managerStageAvailable; }
  get managerCircleBonus() { return this.effects.circleBonus; }
  get venueReward() { return venueReward(this.data.location + 1, this.levelIndex, this.data.legacyManagerBalance); }
  managerCard(id: string) { return managerCard(this.data, id); }

  questReward(quest: Quest) { return this.questClaims.reward(quest); }

  private applyManagerEffects() {
    this.hasManagerCard = Object.keys(this.data.managers).length > 0;
    const bonuses = managerBonuses(this.data.managers, this.data.legacyManagerBalance);
    this.effects.replaceManagers(bonuses.sources, bonuses.circleBonus);
    this.awayCapBonus = bonuses.awayCapBonus;
  }

  inventoryChanged() {
    if (!this.suspended && !this.finished) {
      this.applyManagerEffects();
      this.run.refreshEffects();
      this.world.updateUpgrades();
    }
    this.upgradeRevision++;
    this.revision++;
  }

  upgradeManager(id: string) { return this.inventory.upgradeManager(id); }
  buyManagerUpgrade(quote: ManagerUpgradeOffer) { return this.inventory.buyManagerUpgrade(quote); }
  buyManagerCash(id: CashPack) { return this.inventory.buyManagerCash(id); }
  buyManagerBox(box: ManagerBox, eventManagerId?: string) { return this.inventory.buyManagerBox(box, eventManagerId); }
  grantManagerEvent(occurrence: number, id: string, earned?: number) { return this.inventory.grantManagerEvent(occurrence, id, earned); }

  get shopUnlocked() { return !this.finished && (this.levelIndex > 0 || this.data.location > 0); }
  /** Manager cash, boxes and daily cash join the shop at campaign level 3. */
  get managerShopSectionsUnlocked() { return this.shopUnlocked && (this.levelIndex >= 2 || this.data.location > 0); }

  get venuePreviewUnlocked() {
    return this.data.location > 0 || this.levelIndex > 0 || this.run.stationLevels[0] >= venuePreviewStationLevel;
  }

  get canShopForManagers() {
    return this.shopUnlocked && this.managersUnlocked;
  }

  private payAway(seconds: number, source: AwaySource) {
    if (this.gameplayRestricted() || this.finished || this.suspended) return;
    const payout = settleAway(this, this.save, seconds, this.awayCapBonus, source, source === 'startup' ? undefined : this.world);
    if (payout.waiting && source !== 'startup') this.world.restorePassengers(this);
    if (!payout.offer && !payout.waiting && payout.cash.compareToNumber(0) === 0) return;
    this.upgradeRevision++;
    this.revision++;
    return payout;
  }

  /** The wheel has already applied the fling tip, current income boost and any admission bonus. */
  admit(x: number, z: number, _fling: boolean, person: Walker, fare: BigNumber) {
    if (this.finished) return;
    const { data } = this, { station, weight } = person;
    if (!(this.run.stationLevels[station] > 0)) {
      throw new Error(`A walker from station ${station} reached the door, and ${this.level.id} has no open station there`);
    }
    const amount = this.payout.set(fare);
    this.dailyQuests.earnRings(amount);
    this.wallet.earn(amount);
    const passengers = BigNumber.pool(weight);
    data.doorPassages.add(passengers);
    passengers.free();
    data.admitted += weight;
    const before = data.levelAdmitted;
    data.levelAdmitted += weight;
    if (before < 3 && data.location === 0 && data.levelIndex === 0) {
      const steps = ['admit_1', 'admit_2', 'admit_3'] as const;
      for (let i = before; i < Math.min(3, data.levelAdmitted); i++) this.telemetry.tutorial('complete', steps[i]);
    }
    this.inventory.miniOffers.credit(amount);
    this.away.credit(amount);
    this.away.admit(weight);
    this.tutorial.events.emit('people-admitted');
    this.onReward?.(x, z, amount);
    this.revision++;
    this.saveSoon();
  }

  /** Fold a durable event snapshot into the lifetime total once, even after a restart. */
  collectEventDoorPassages(id: string, saved: string) {
    const { data } = this;
    const previous = Object.hasOwn(data.eventDoorPassages, id) ? data.eventDoorPassages[id] : '0';
    if (saved === previous) return;
    const increase = BigNumber.fromSaveString(saved).sub(BigNumber.fromSaveString(previous));
    if (increase.compareToNumber(0) <= 0) return;
    const before = data.doorPassages, events = data.eventDoorPassages;
    data.doorPassages = new BigNumber().set(before).add(increase);
    data.eventDoorPassages = { ...events, [id]: saved };
    try { this.savePlayerData(); }
    catch (error) {
      data.doorPassages = before;
      data.eventDoorPassages = events;
      throw error;
    }
  }

  get activeSuperDoor() { return this.inventory.activeSuperDoor; }
  get doorIncomeMultiplier() {
    const now = Date.now();
    return this.incomeBoost.multiplier(now) * this.ringShop.multiplier(now);
  }

  get incomeBoostSecondsLeft() {
    return Math.max(0, (this.data.incomeBoostUntil - Date.now()) / 1000);
  }

  secondsToNextPurchase() { return secondsToNextPurchase(this); }

  // Rewarded ads

  /** Every accepted campaign grant below saves its reward and this debit in the same write. */
  redeemAdTicket(id: string, ...request: CampaignRewardRequest) {
    this.save.requireCurrent();
    return this.adGrants.grantTicketReward(id, false, request);
  }

  redeemReservedAdTicket(id: string, ...request: CampaignRewardRequest) {
    this.save.requireCurrent();
    return this.adGrants.grantTicketReward(id, true, request);
  }

  grantIncomeBoostAd(id: string, origin?: AnalyticsParams) {
    return this.incomeBoost.grantAd(id, origin);
  }
  grantAwayAd(id: string, bonus: BigNumber, report?: AwayReport, origin?: AnalyticsParams) {
    return this.adGrants.grantAwayAd(id, bonus, report, origin);
  }
  grantBalloonOfferAd(id: string, amount: BigNumber, origin?: AnalyticsParams, offerUntil?: number, currency: BalloonCurrency = 'rings') {
    return this.adGrants.grantBalloonOfferAd(id, amount, origin, offerUntil, 'rewarded_ad', currency);
  }

  // Balloon offer

  /** For the debug console and the preview link. Without `rings` the offer is quoted from production. */
  previewBalloonOffer(rings?: number) { this.balloon.preview(rings); }
  startBalloonOffer(rings?: BigNumber, seconds?: number) { this.balloon.start(rings, seconds); }
  get balloonOfferUntil() { return this.balloon.until; }
  get balloonOfferSeconds() { return this.balloon.seconds; }
  openBalloonOffer(until: number) { return this.balloon.open(until); }
  /** Current advertised amount. Opening the offer locks it for the video. */
  get balloonOfferAmount() { return this.balloon.visibleAmount; }
  get balloonRewardAmount() { return this.balloon.rewardAmount; }
  get balloonCurrency() { return this.balloon.currency; }
  get balloonOfferRings() { return this.balloon.currency === 'rings' ? this.balloon.visibleAmount : undefined; }
  get balloonRewardRings() { return this.balloon.currency === 'rings' ? this.balloon.rewardAmount : undefined; }

  showAwayReport(report: AwayReport) { this.awayClaims.showAwayReport(report); }
  finishAwayReport(report: AwayReport, rewarded: boolean, granted = false) {
    return this.awayClaims.finishAwayReport(report, rewarded, granted);
  }

  // The clock

  tick(dt: number) {
    if (this.finished) return;
    if (!document.hidden) this.dailyQuests.refresh();
    this.analyticsRetry -= dt;
    if (this.analyticsRetry <= 0) {
      this.analyticsRetry = 5;
      if (this.data.analytics.pending.length) this.flush();
    }
    this.balloon.tick(dt);
    this.watchWheel();
    if (!document.hidden) this.away.tick(dt);
    this.checkIn -= dt;
    if (this.checkIn <= 0) {
      this.checkIn = checkSeconds;
      this.check();
    }
    if (this.saveIn > 0) {
      if (dt >= this.saveIn) this.flush();
      else this.saveIn -= dt;
    }
  }

  private watchWheel() {
    if (this.data.crankHintDone || this.world.gate.manualAngle <= 1) return;
    this.data.crankHintDone = true;
    this.tutorial.events.emit('wheel-turned');
    this.telemetry.tutorial('complete', 'turn_wheel');
    this.flush();
    this.onMilestone?.();
  }

  /** Only a newly committed grant queues a presentation. Loading an owned save stays quiet. */
  pendingPremiumStarterReveal?: string;
  grantStarterPack(receipt: string, premium = false, context?: AnalyticsParams) {
    this.save.requireCurrent();
    const newlyOwned = premium && !this.data.premiumStarterReceipt;
    const granted = this.inventory.grantStarterPack(receipt, premium, context);
    if (newlyOwned && this.data.premiumStarterReceipt === receipt) this.pendingPremiumStarterReveal = receipt;
    return granted;
  }

  grantGemPurchase(receipt: string, amount: BigNumber, sku?: string, context?: AnalyticsParams) {
    return this.inventory.grantCurrencyPurchase(receipt, 'gems', amount, undefined, sku, context);
  }

  grantCurrencyPurchase(receipt: string, currency: 'gems' | 'adTickets', amount: BigNumber) {
    return this.inventory.grantCurrencyPurchase(receipt, currency, amount);
  }

  creditCurrency(currency: 'cash' | 'gems' | 'adTickets', amount: BigNumber, capture?: () => void) {
    if (this.finished) throw new Error('Continue to the next level first.');
    const previous = this.data[currency];
    this.data[currency] = new BigNumber().set(previous).add(amount).round();
    try { capture?.(); this.flush(); }
    catch (error) { this.data[currency] = previous; throw error; }
    this.upgradeRevision++;
    this.revision++;
    return this.data[currency];
  }

  claimQuest(quest: Quest, displayed?: QuestPayout) { return this.questClaims.claim(quest, displayed); }

  private checkCampaignUnlocks() {
    if (this.data.location > 0 || this.levelIndex > 0 || this.run.stationLevels[0] >= incomeBoostStationLevel) {
      this.tutorial.events.emit('income-boost-available');
    }
    this.balloonProductionReady = false;
    if (this.data.location > 0 || this.levelIndex >= 2) {
      const income = this.run.productionPerSecond(BigNumber.pool());
      this.balloonProductionReady = income.compareTo(BigNumber.ZERO) > 0;
      income.free();
      if (this.balloonProductionReady) this.tutorial.events.emit('balloon-offer-available');
    }
  }

  /** Tells the tutorial which purchases are affordable. */
  private check() {
    const { run, wallet } = this, { upgrades } = this.level, { events } = this.tutorial;
    let station = false, entry = false;
    for (let i = 0; i < run.stationLevels.length && !station; i++) station = wallet.canAfford(run.stationCost(i));
    if (station) events.emit('station-affordable');
    for (let k = 0; k < upgrades.length && !entry; k++) {
      entry = run.upgradeOffered(upgrades[k]) && canAffordUpgrade(this, upgrades[k].id);
    }
    if (entry) events.emit('upgrade-affordable');
  }

  suspend() {
    if (this.suspended) return;
    this.flush();
    this.suspended = true;
  }

  resume() {
    if (!this.suspended) return;
    this.suspended = false;
    this.applyManagerEffects();
    this.run.refreshEffects();
    this.away.returnSince(this.data.savedAt, false);
    this.dailyQuests.refresh();
    this.world.startRun(this);
    this.revision++;
    this.upgradeRevision++;
    this.onLevelStarted?.();
  }

  // Saving

  private saveSoon() {
    if (this.saveIn === 0) this.saveIn = .5;
  }

  savePlayerData() {
    // Between venues, data already holds the next run while the world still shows the old one.
    if (!this.finished) return this.flush();
    this.save.write(this.data);
    this.deliverAnalytics();
  }

  readonly flush = () => {
    if (!this.finished) this.write(this.run.snapshot());
  };

  /** Writes the save with `run` as the level's run. A purchase passes the run it is about to make. */
  private write(run: RunSnapshot, rings = this.wallet.toSave()) {
    const { data } = this;
    data.run = run;
    data.rings = rings;
    if (!this.suspended) {
      data.plaza = this.world.plazaSnapshot?.();
      data.stationCredit = this.world.stationCredit(data.plaza);
      data.savedAt = this.away.hiddenAt ?? Date.now();
      data.offlineBalance = captureOfflineBalance(this, run, this.awayCapBonus);
    }
    this.save.write(data);
    this.gemJournal.announce();
    this.deliverAnalytics();
    this.saveIn = 0;
  }

  private deliverAnalytics() {
    // The game transaction is already durable. Transport or cleanup failures replay the saved event IDs.
    try {
      if (this.telemetry.deliverSaved()) this.save.write(this.data);
    } catch (error) { console.warn('Gameplay analytics delivery will retry.', error); }
  }

  destroy() {
    this.flush();
    window.removeEventListener('pagehide', this.flush);
    this.away.destroy();
  }
}
