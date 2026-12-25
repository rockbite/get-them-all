import { EventMiniOffers } from './EventMiniOffers';
import type { SuperDoorQuote } from '../../game/offers/MiniOfferPolicy';
import type { EventAwayQuote } from '../../app/RewardedAds';
import type { EventSave } from '../save/EventSave';
import type { LevelPayoutAdjustment } from '../../../vendor/lte-runner/src/runtime/businessStats';
import { savePackageProgress, type PackageAction, type PackageProgress } from '../eventClass/EventGameplay';
import { recordCollection } from '../../../vendor/lte-runner/src/runtime/CollectionCredit';
import { LteRuntime, type CrateOpenResult } from '../../../vendor/lte-runner/src/runtime';
import type { GemMovement } from '../../analytics/GemAnalytics';
import { lteQuestClaim, type LteQuestClaim } from '../../analytics/LteQuest';
import { BigNumber } from '../../game-data/BigNumber';
import { doorHardCaps, doorUpgradeIds, type DoorLevels, type DoorUpgrade } from '../../game/economy/types';
import { evacuationTuning, type EvacuationTuning } from '../content/evacuationTuning';
import { levels } from '../../game/economy/Balance';
import type { EventContent } from '../content/types';
import { Decimal, toGame, gemsToExact, gemsToGame } from './EventAmounts';
import { TransitLedger, type TransitSave } from './TransitLedger';
import { eventLoad, eventVenueSeats, validateRestingLoad } from './WalkerDispatch';
import type { EventReadModel, ManagerGemOffer, QuestLane, StationStepQuote } from './EventReadModel';
import { buildEventModel, managerOffer } from './buildEventModel';

import { opening } from './boxOpening';
export { opening } from './boxOpening';
import type { StorePlatform, StoreProduct } from '../../platform/billing/StoreAdapter';
import { EventOffers, type OfferSummary } from './EventOffers';

import { EventBalloon } from './EventBalloon';
export type * from './EventReadModel';
export type { GemWallet } from '../../game/session/GemJournal';
import type { EventEconomySave, EventEconomyDeps } from './EventEconomyState';
export type { EventEconomySave, EventEconomyDeps } from './EventEconomyState';
import { EventVideoRewards } from './EventVideoRewards';
export const eventAwayAdMultiplier = 2;

type GemOrigin = Pick<GemMovement, 'origin_type' | 'origin'> & { boxPrice?: Decimal };

export class EventEconomy {
  readonly doorPassages: BigNumber;
  readonly balloon: EventBalloon;
  readonly packageProgress: PackageProgress;
  readDivertedLoads?: () => NonNullable<PackageProgress['divertedLoads']>;
  packageAction?: PackageAction;
  readonly resumingPackage: boolean;
  readonly tuning: EvacuationTuning;
  readonly runtime: LteRuntime;
  readonly content: EventContent;
  transit: TransitLedger;
  readonly stationIds: string[];
  readonly wheel: DoorLevels;
  wheelRevision = 0;
  readonly seats: number[];
  /** Each station's limit of walkers per second. */
  private readonly perSecond: number[];
  readonly videos: EventVideoRewards;
  readonly miniOffers: EventMiniOffers;
  get boostLeft() { return this.videos.state.adBoostSecondsLeft; }
  get boostDuration() { return this.videos.boostDuration; }
  get boostMultiplier() { return this.videos.boostMultiplier; }
  get blueAdLeft() { return this.videos.state.blueCashAdSecondsLeft; }
  readonly restingLoads: number[];
  canWake?: (slot: number) => boolean;
  onWake?: (slot: number, count: number) => void;
  onQuestClaimed?: (quest: LteQuestClaim) => void;
  onGemMovement?: (movement: GemMovement) => void;
  private readonly offers: EventOffers;
  private ended = false;
  private readonly unsubscribe: () => void;
  private readonly scores = new Set<() => void>();
  private readonly stages = new Set<(n: number) => void>();
  private lastScore: string;
  private reached: number;
  private cache?: EventReadModel;
  private revision = 0;
  private lastActionRevision = -1;
  private lastTransitRevision = -1;
  private lastGoalRevision = -1;
  private readyMask = -1;
  private timedReady = false;
  private lastManagerPurchasesOpen = false;
  private lastTrade: string | null = null;
  private cardSeconds = -1;
  private lastBoost = false;
  private lastProfitMultiplier = 1;
  constructor(private readonly deps: EventEconomyDeps) {
    this.content = deps.content;
    this.tuning = evacuationTuning(this.content.balance);
    const saved = deps.saved;
    this.doorPassages = BigNumber.fromSaveString(saved?.doorPassages ?? '0');
    this.resumingPackage = !!saved?.packageProgress;
    this.packageProgress = structuredClone(saved?.packageProgress ?? {state:{}});
    this.wheel = { ...(saved?.wheel ?? this.tuning.wheel.start) };
    for (const id of doorUpgradeIds) {
      const rank = this.wheel[id];
      // A door bought from an earlier price list can stand above what this event now sells.
      if (!Number.isInteger(rank) || rank < this.tuning.wheel.start[id] || rank > doorHardCaps[id])
        throw new Error('Invalid event wheel rank for ' + id);
    }
    if (saved && saved.version !== 1) throw new Error('Unsupported event economy save');
    this.stationIds = this.content.venue.stations.map((s) => s.businessId);
    const venue = levels.find(level => level.layoutId === this.content.venue.layoutId);
    if (!venue?.campaign || venue.stations.length !== this.stationCount) throw new Error('Invalid event station layout');
    this.seats = this.tuning.walkers.seats ?? eventVenueSeats(venue);
    if (this.seats.length !== this.stationCount) throw Error('Event seat count differs from venue');
    this.perSecond = this.seats.map((seats, i) => seats / venue.stations[i].interval);
    const adjustPayout = this.content.skin?.id === 'godzilla-evacuation' ? this.monsterOpeningPayout : undefined;
    const r = (this.runtime = new LteRuntime(this.content.balance, undefined, deps.random, deps.random, deps.random,
      deps.profitMultiplier, adjustPayout));
    if (saved) r.restore(saved.runner, saved.runner.savedAtMs);
    this.offers = new EventOffers(r, deps.nowMs ?? Date.now, deps.endsAtMs ?? (() => Infinity), saved?.offers, deps.testOfferPurchases, this.tuning.policy ?? {});
    this.offers.goals();
    this.balloon = new EventBalloon(r, this.stationIds, deps.nowMs ?? Date.now, deps.otherBalloonClaims, saved?.balloon);
    this.videos = new EventVideoRewards(r, saved);
    this.miniOffers = new EventMiniOffers(deps.nowMs ?? Date.now, saved?.miniOffers);
    if (!saved && this.stationIds.every((id) => r.purchaseCost(id, 1).gt(r.cash)))
      throw new Error('No affordable starting event station');
    this.transit = this.createLedger(saved?.transit);
    this.restingLoads = this.stationIds.map((_, i) => {
      const business = r.getBusinessProgress(this.stationIds[i]);
      const pending = business.level && !business.automated && !this.transit.potIsEmpty(i);
      const count = saved?.restingLoads?.[i] || (pending ? this.walkers(i) : 0);
      validateRestingLoad(count, this.seats[i], this.transit.potIsEmpty(i));
      if (count) r.setManualCycleRunning(this.stationIds[i], false);
      // Earlier saves could clip a waiting crew to the cash pot or the last free street place.
      return count && !saved?.fullManualLoads ? Math.max(count, this.walkers(i)) : count;
    });
    r.collectionSink = (amount, id, count) => this.transit.collect(this.stationIds.indexOf(id), amount, new Decimal(count));
    const sync = () => {
      r.hardCurrency = gemsToExact(deps.gems.gems);
      this.revision++;
    };
    sync();
    this.unsubscribe = deps.gems.onChange(sync);
    this.lastScore = this.score;
    this.reached = this.stagesReached;
  }
  private createLedger(save?: TransitSave) {
    return new TransitLedger(
      this.stationCount,
      (amount) => {
        this.runtime.creditCollected(amount);
        this.revision++;
        this.notify();
      },
      save,
      this.tuning.policy?.distributeWholeRings,
    );
  }
  get stationCount() {
    return this.stationIds.length;
  }
  get score() {
    return this.runtime.lifetimeCashEarned.integerValue(Decimal.ROUND_DOWN).toFixed();
  }
  get stagesReached() {
    return this.content.stages.filter((s) => this.runtime.lifetimeCashEarned.gte(s.threshold)).length;
  }
  get model() {
    const r = this.runtime;
    const profitMultiplier = this.deps.profitMultiplier?.() ?? 1;
    const managerPurchasesOpen = this.managerPurchasesOpen;
    let ready = 0;
    for (let i = 0; i < this.stationCount; i++) if (this.restingLoads[i]) ready |= 1 << i;
    const trade = r.trades.currentTradeId,
      timedReady = r.crates.isTimedCrateReady;
    if (
      !this.cache ||
      this.lastActionRevision !== this.revision ||
      this.lastTransitRevision !== this.transit.revision ||
      this.lastGoalRevision !== r.goals.revision ||
      this.readyMask !== ready ||
      this.lastTrade !== trade || this.lastManagerPurchasesOpen !== managerPurchasesOpen ||
      this.timedReady !== timedReady ||
      this.lastBoost !== r.adBoostEnabled || this.lastProfitMultiplier !== profitMultiplier ||
      this.cardSeconds < r.cardShop.secondsRemaining
    ) {
      this.cache = buildEventModel(this, (this.cache?.revision ?? 0) + 1, this.cache);
      this.lastActionRevision = this.revision;
      this.lastTransitRevision = this.transit.revision;
      this.lastGoalRevision = r.goals.revision;
      this.readyMask = ready;
      this.lastTrade = trade;
      this.lastManagerPurchasesOpen = managerPurchasesOpen;
      this.timedReady = timedReady;
      this.lastBoost = r.adBoostEnabled;
      this.lastProfitMultiplier = profitMultiplier;
    }
    this.cardSeconds = r.cardShop.secondsRemaining;
    this.cache.shop.cardsRefreshSeconds = this.cardSeconds;
    this.cache.trade.secondsToNext = r.trades.secondsUntilNextOffer;
    this.cache.shop.blueCashAd.secondsLeft = this.blueAdLeft;
    this.cache.adBoost.secondsLeft = this.boostLeft;
    if (this.cache.timedBox) this.cache.timedBox.secondsLeft = r.crates.timedCrateSecondsRemaining;
    return this.cache;
  }
  private notify() {
    const score = this.score;
    if (this.lastScore === score) return;
    this.lastScore = score;
    const stages = this.stagesReached;
    if (stages > this.reached) {
      this.offers.milestones(this.reached, stages);
      this.reached = stages;
      for (const cb of this.stages) cb(stages);
    }
    for (const cb of this.scores) cb();
  }
  onScoreChanged(cb: () => void) {
    this.scores.add(cb);
    return () => {
      this.scores.delete(cb);
    };
  }
  onStageReached(cb: (n: number) => void) {
    this.stages.add(cb);
    return () => {
      this.stages.delete(cb);
    };
  }
  dispose() {
    this.unsubscribe();
    this.scores.clear();
    this.stages.clear();
  }
  stationLevel(slot: number) {
    return this.runtime.getBusinessProgress(this.stationIds[slot]).level;
  }
  cycleSeconds(slot: number) {
    return this.runtime.getBusinessStats(this.stationIds[slot]).durationSeconds;
  }
  cycleProgress(slot: number) {
    return this.runtime.getCycleProgress(this.stationIds[slot]);
  }
  walkers(slot: number, level = this.stationLevel(slot)) {
    const stats = this.runtime.getBusinessStats(this.stationIds[slot]);
    return this.tripLoad(slot, level, stats.durationSeconds, stats.maxLevel);
  }
  private tripLoad(slot: number, level: number, duration: number, maxLevel: number) {
    return eventLoad(slot, level, maxLevel, this.seats[slot], this.perSecond[slot], duration,
      this.tuning.walkers, this.tuning.policy?.openingLoad);
  }
  private readonly monsterOpeningPayout: LevelPayoutAdjustment = (business, level, duration, payout) => {
    if (level === 2) return payout.times(16).div(15);
    if (level !== 3) return payout;
    const slot = this.stationIds.indexOf(business.id);
    if (slot < 0) return payout;
    const maxLevel = business.active.breakpoints.at(-1)?.level ?? 3000;
    const load = this.tripLoad(slot, 3, duration, maxLevel);
    const nextLoad = this.tripLoad(slot, 4, duration, maxLevel);
    // Rank four returns to the authored payout. Limit the rank-three bonus so adding
    // a passenger at rank four cannot lower the fare shown for each walker.
    const nextFareAtThisLoad = payout.times(4 * load).div(3 * nextLoad);
    return Decimal.minimum(payout.times(6).div(5), nextFareAtThisLoad);
  };
  private recordGems({ origin_type, origin }: GemOrigin, change: Decimal) {
    if (!this.onGemMovement || change.isZero()) return;
    try {
      this.onGemMovement({ origin_type, origin, trans_type: change.isNegative() ? 'sink' : 'source',
        amount: gemsToGame(change.abs(), new BigNumber()) });
    } catch (error) { console.warn('Could not record the committed LTE gem movement.', error); }
  }
  private transaction<T>(work: () => T, refused: T, payment?: 'ad-ticket' | 'manager-upgrade' | 'store-receipt',
    gems?: GemOrigin): T {
    if (payment !== 'store-receipt' && (this.ended || this.deps.canAct?.() === false)) return refused;
    this.transit.flush();
    const r = this.runtime,
      oldGems = r.hardCurrency,
      before = r.snapshot(0),
      transit = this.transit.snapshot(),
      resting = this.restingLoads.slice(),
      offers = structuredClone(this.offers.state),
      wheel = { ...this.wheel };
    const videos = { ...this.videos.state };
    const miniOffers = this.miniOffers.state;
    let result: T, newGems: Decimal;
    try {
      result = work();
      if (result === refused) return refused;
      this.revision++;
      this.offers.goals();
      this.offers.milestones(this.reached, this.stagesReached);
      newGems = r.hardCurrency;
      this.deps.commit(oldGems.eq(newGems) ? undefined : { gems: gemsToGame(newGems, new BigNumber()) }, payment === 'store-receipt' ? undefined : payment);
    } catch (err) {
      r.restore(before, 0);
      this.offers.state = offers;
      Object.assign(this.wheel, wheel);
      this.revision++;
      this.transit = this.createLedger(transit);
      this.restingLoads.splice(0, resting.length, ...resting);
      resting.forEach((count, i) => { if (count) r.setManualCycleRunning(this.stationIds[i], false); });
      this.videos.restore(videos);
      this.miniOffers.state = miniOffers;
      r.hardCurrency = gemsToExact(this.deps.gems.gems);
      throw err;
    }
    if (gems && this.onGemMovement) {
      // A purchased box can grant gems in the same save, even leaving the wallet unchanged.
      const delta = newGems.minus(oldGems);
      if (gems.boxPrice) this.recordGems(gems, gems.boxPrice.negated());
      this.recordGems(gems, gems.boxPrice ? delta.plus(gems.boxPrice) : delta);
    }
    this.notify();
    return result;
  }
  /** Before the first station opens the door has no traffic, and rings spent on it could
   * leave that station out of reach. */
  get wheelUpgradesUnlocked() {
    return this.stationIds.some(id => this.runtime.getBusinessProgress(id).level > 0);
  }
  wheelQuote(id: DoorUpgrade) {
    const level = this.wheel[id], prices = this.tuning.wheel.prices[id], amount = prices[level];
    return { level, cap: Math.max(level, prices.length), price: amount ? new BigNumber(amount) : undefined,
      affordable: !!amount && this.wheelUpgradesUnlocked && this.runtime.cash.gte(amount) };
  }
  buyWheel(id: DoorUpgrade) {
    const bought = this.transaction(() => {
      const price = this.tuning.wheel.prices[id][this.wheel[id]];
      if (!price || !this.wheelUpgradesUnlocked || this.runtime.cash.lt(price)) return false;
      this.runtime.spendCash(new Decimal(price));
      this.wheel[id]++;
      return true;
    }, false);
    if (bought) this.wheelRevision++;
    return bought;
  }
  manualTripProgress(slot: number) {
    const business = this.runtime.getBusinessProgress(this.stationIds[slot]);
    if (!business.level || business.automated) return undefined;
    return this.restingLoads[slot] ? 1 : this.cycleProgress(slot);
  }

  private stageManualLoad(slot: number, opening = false) {
    const id = this.stationIds[slot];
    if (!opening && !this.runtime.isBusinessReadyToCollect(id)) return;
    const load = this.walkers(slot);
    // Manual trips unload at the platform even while earlier passengers queue at the gate.
    if (!opening) this.runtime.collectAndRestartCycle(id);
    this.runtime.setManualCycleRunning(id, false);
    this.restingLoads[slot] = load;
  }

  loseRestingWalker(slot: number) {
    const count = this.restingLoads[slot];
    if (!count) throw Error('No resting event walker to remove');
    this.transit.discardResting(slot, count);
    this.restingLoads[slot]--;
    if (count === 1) this.runtime.setManualCycleRunning(this.stationIds[slot], true);
  }

  private dispatchResting(slot: number) {
    const count = this.restingLoads[slot];
    if (count) this.transit.dispatch(slot, count);
    this.restingLoads[slot] = 0;
    return count;
  }

  readyToWake(slot: number) {
    const count = this.restingLoads[slot];
    return count > 0 && (this.canWake?.(slot) ?? true);
  }

  sendManualTrip(slot: number) {
    if (!this.readyToWake(slot)) return false;
    const count = this.transaction(() => {
      this.runtime.setManualCycleRunning(this.stationIds[slot], true);
      return this.dispatchResting(slot);
    }, 0);
    if (count) this.onWake?.(slot, count);
    return count > 0;
  }
  private quote(id: string, step: number | 'max') {
    const r = this.runtime,
      left = r.getBusinessStats(id).maxLevel - r.getBusinessProgress(id).level;
    const levels = Math.min(left, step === 'max' ? Math.max(1, r.maxAffordableLevels(id)) : Math.max(0, Math.floor(step)));
    const price = levels ? r.purchaseCost(id, levels) : new Decimal(0);
    return { levels, price, affordable: levels > 0 && r.cash.gte(price) };
  }
  stationQuote(id: string, step: number | 'max', out: StationStepQuote) {
    const q = this.quote(id, step);
    out.levels = q.levels;
    out.affordable = q.affordable;
    toGame(q.price, out.price, 'up');
    return out;
  }
  buyStation(id: string, step: number | 'max') {
    return this.transaction(() => {
      const q = this.quote(id, step);
      if (!q.affordable) return null;
      const r = this.runtime,
        previous = r.getBusinessProgress(id).level;
      r.spendCash(q.price);
      const bought = r.advanceBusinessLevels(id, q.levels);
      const level = r.getBusinessProgress(id).level;
      if (previous === 0) {
        recordCollection(r, r.collectionSink, r.getBusinessStats(id).payout, id, 1);
        this.stageManualLoad(this.stationIds.indexOf(id), true);
      }
      this.offers.station(id, previous, level);
      const breaks = r.businessById.get(id)!.active.breakpoints;
      const crossed = breaks.filter((b) => b.level > previous && b.level <= level);
      return {
        stationId: id,
        level,
        levelsAdded: bought.levelsAdded,
        stars: bought.openedBreakpointCrates.map((box, i) => ({
          starIndex: breaks.indexOf(crossed[i]) + 1,
          level: crossed[i].level,
          box: opening(box),
        })),
      };
    }, null, undefined, { origin_type: 'reward', origin: 'station_bonus:' + id });
  }
  automate(id: string) {
    const slot = this.stationIds.indexOf(id);
    const count = this.restingLoads[slot];
    const bought = this.transaction(() => {
      if (!this.runtime.purchaseAutomation(id)) return false;
      this.dispatchResting(slot);
      return true;
    }, false);
    if (bought && count) this.onWake?.(slot, count);
    return bought;
  }
  upgradeStationCard(id: string) {
    return this.transaction(() => {
      if (!this.runtime.upgradeBusinessCard(id)) return false;
      this.offers.upgraded(id);
      return true;
    }, false);
  }
  upgradeManager(id: string) {
    return this.transaction(() => {
      if (!this.runtime.upgradeCharacter(id)) return false;
      this.offers.upgraded(id);
      return true;
    }, false);
  }
  get managerPurchasesOpen() {
    return !this.ended && (!this.deps.endsAtMs || (this.deps.nowMs ?? Date.now)() < this.deps.endsAtMs());
  }
  buyManagerUpgrade(offer: ManagerGemOffer) {
    if (!this.managerPurchasesOpen || this.deps.managerAccountCurrent?.() === false) return false;
    return this.transaction(() => {
      const r = this.runtime,
        current = managerOffer(r, offer.managerId);
      if (
        !current ||
        current.level !== offer.level ||
        current.cards !== offer.missingCards ||
        current.routeKey !== offer.routeKey ||
        !current.gems.eq(gemsToExact(offer.gems)) ||
        !toGame(current.cash, new BigNumber(), 'up').equals(offer.missingBlueCash) ||
        r.hardCurrency.lt(current.gems)
      )
        return false;
      // The runner charges and records the shelf and exchange legs itself, including their full grants.
      if (current.directGems.gt(0) && !this.spendGems(current.directGems)) throw new Error('Invalid event upgrade payment');
      if (current.cashGrant.gt(0)) r.collectSoftCurrency(current.cashGrant);
      if (current.tradeId && !r.completeCurrentTrade()) throw new Error('Invalid event upgrade trade');
      for (let copy = 0; copy < current.stockCopies; copy++) {
        if (!r.purchaseShopCard(offer.managerId)) throw new Error('Invalid event upgrade stock');
      }
      if (current.directCards) r.grantCards(offer.managerId, current.directCards);
      if (!r.upgradeCharacter(offer.managerId)) throw new Error('Invalid event manager offer');
      this.offers.upgraded(offer.managerId);
      return true;
    }, false, 'manager-upgrade', { origin_type: 'upgrade', origin: 'manager:' + offer.managerId });
  }
  contextualOffers() { return this.offers.list(); }
  closingOffersEnd() { return this.offers.closingOffersEnd(); }
  closingOfferColumns() { return this.offers.closingOfferColumns(); }
  /** Guaranteed effects include all guaranteed rewards. Each conditional effect's rewardIndex selects
   * one possibleRewards row and assumes only that row drops. Each recipient spends independently. */
  offerDetail(id: string) { return this.offers.detail(id); }
  offerStoreQuote(summary: string | OfferSummary, platform: StorePlatform, products: readonly StoreProduct[]) {
    return this.offers.storeQuote(summary, platform, products);
  }
  reserveOffer(id: string, quote: StoreProduct, contextId: string, platform: StorePlatform = 'android', owner?: string) {
    return this.transaction(() => this.offers.reserveQuoted(id, quote, contextId, platform, owner), null);
  }
  cancelOffer(id: string, contextId: string) {
    return this.transaction(() => this.offers.cancel(id, contextId), false, 'store-receipt');
  }
  pendingOffer(id: string, contextId: string) { return this.transaction(() => this.offers.pending(id, contextId), false, 'store-receipt'); }
  fulfillOffer(id: string, productId: string, contextId: string, transactionId: string) {
    return this.transaction(() => this.offers.fulfill(id, productId, contextId, transactionId), null,
      'store-receipt', { origin_type: 'iap', origin: productId });
  }
  markOfferSeen(id: string) { return this.transaction(() => this.offers.seen(id), false); }
  buyContextualOffer(id: string) {
    const gems: GemOrigin = { origin_type: 'shop', origin: 'offer:' + id };
    return this.transaction(() => this.offers.buy(id, cost => {
      gems.boxPrice = cost;
      return this.spendGems(cost);
    }), null, undefined, gems);
  }
  offerGuide() { return this.offers.guide(); }
  dismissOfferGuide() { return this.transaction(() => this.offers.dismiss(), false); }
  claimQuest(lane: QuestLane) {
    const goal = this.runtime.goals.getActiveGoal(lane);
    if (!goal) return null;
    const result = this.transaction(() => {
      let rolled: CrateOpenResult | null = null;
      const claim = this.runtime.claimGoal(lane, (c) => { rolled = c; });
      if (!claim) return null;
      if (!rolled && claim.reward.crateId) rolled = this.runtime.openNextCrate();
      const box = rolled ? opening(rolled) : null;
      return { rolled, reward: { lane, questId: claim.goalId, box, managerUnlocked: claim.reward.characterId } };
    }, null, undefined, { origin_type: 'reward', origin: 'quest:' + goal.goal.id });
    if (!result) return null;
    if (this.onQuestClaimed) {
      try { this.onQuestClaimed(lteQuestClaim(goal, result.reward, result.rolled)); }
      catch (error) { console.warn('Could not record the committed LTE quest claim.', error); }
    }
    return result.reward;
  }
  claimTimedBox() {
    return this.transaction(() => (this.runtime.crates.claimTimedCrate() ? opening(this.runtime.openNextCrate()!) : null),
      null, undefined, { origin_type: 'reward', origin: 'timed_box' });
  }
  claimManagerCash(id: string) {
    return this.transaction(() => this.runtime.collectors.claim(id) !== null, false);
  }
  private spendGems(price: Decimal) {
    const r = this.runtime;
    if (r.hardCurrency.lt(price)) return false;
    r.hardCurrency = r.hardCurrency.minus(price);
    r.recordGoalEvent({ type: 'hard-currency-spent', amount: price });
    return true;
  }
  buyStoreBox(id: string) {
    const product = this.content.balance.storeCrates.find((p) => p.id === id && p.purchaseCurrencyType === 1);
    if (!product) return null;
    const boxPrice = new Decimal(product.purchasePrice);
    return this.transaction(() => this.spendGems(boxPrice) ? opening(this.runtime.grantCrate(product.crateId)) : null,
      null, undefined, { origin_type: 'shop', origin: 'box:' + id, boxPrice });
  }
  private directProduction(seconds: number) {
    const r = this.runtime,
      sink = r.collectionSink;
    r.collectionSink = null;
    try {
      r.advanceAutomatedProduction(seconds);
    } finally {
      r.collectionSink = sink;
    }
  }
  buyTimeForward(id: string) {
    const p = this.content.balance.timeSkips.find((p) => p.id === id);
    const result = this.transaction(() => {
      if (!p || this.runtime.previewAutomatedProduction(p.skipSeconds).isZero() || !this.spendGems(new Decimal(p.purchasePrice)))
        return null;
      const before = this.runtime.lifetimeCashEarned;
      this.directProduction(p.skipSeconds);
      return { seconds: p.skipSeconds, rings: toGame(this.runtime.lifetimeCashEarned.minus(before), new BigNumber()) };
    }, null, undefined, { origin_type: 'shop', origin: 'time_forward:' + id });
    if (result) this.deps.onTimeForward?.();
    return result;
  }
  buyBlueCashPack(id: string) {
    const p = this.content.balance.softCurrencyPacks.find((p) => p.id === id);
    return this.transaction(() => {
      if (!p || !this.spendGems(new Decimal(p.purchasePrice))) return false;
      this.runtime.collectSoftCurrency(p.rewardQuantity);
      return true;
    }, false, undefined, { origin_type: 'shop', origin: 'blue_cash:' + id });
  }
  buyShopCard(id: string) {
    return this.transaction(() => !!this.runtime.purchaseShopCard(id), false, undefined, { origin_type: 'shop', origin: 'card:' + id });
  }
  completeTrade() {
    return this.transaction(() => !!this.runtime.completeCurrentTrade(), false, undefined,
      { origin_type: 'shop', origin: 'trade:' + this.runtime.trades.currentTradeId });
  }
  skipTrade() {
    return this.transaction(() => this.runtime.cancelCurrentTrade(), false);
  }
  onDrowning?: (x: number, z: number) => void;
  onPackageIncome?: (x: number, z: number, rings: BigNumber) => void;

  quotePackageIncome() {
    if (!this.packageAction?.hourlyIncome || !this.packageProgress.price) return;
    const amount = this.runtime.previewAutomatedProduction(3600);
    // The ad receipt can arrive after a reload. Keep the exact amount shown at checkout.
    this.packageProgress.quotedRings = amount.toFixed();
    this.deps.commit();
    return toGame(amount, new BigNumber());
  }

  finishPackageIncome() {
    const amount = this.packageProgress.pendingRings;
    if (amount === undefined) return;
    this.runtime.creditCollected(amount);
    delete this.packageProgress.pendingRings;
    // The next event checkpoint saves both the cash credit and the consumed entitlement.
    this.revision++;
    this.notify();
    return toGame(new Decimal(amount), new BigNumber());
  }

  reservePackageAction(instance: number) {
    if (this.ended || this.deps.canAct?.() === false || this.packageAction?.instance !== instance ||
        this.packageProgress.rewardedRound !== instance || this.packageProgress.granted) return false;
    this.deps.commit();
    return true;
  }
  grantPackageAction(grantId?: string, payment?: 'ad-ticket' | 'reserved-ad-ticket', instance?: number) {
    const progress = this.packageProgress, price = progress.price, offeredInstance = progress.rewardedRound;
    const receipt = 'action/' + grantId;
    if (grantId && this.videos.hasReceipt(receipt)) return true;
    if (offeredInstance !== instance || (payment && !grantId)) return false;
    // An action with no gem price can only be redeemed by its reserved video.
    if (!price && (offeredInstance === undefined || !grantId || payment)) return false;
    if (progress.granted || progress.pendingRings !== undefined) return false;
    const quotedRings = progress.quotedRings;
    try {
      return this.transaction(() => {
        if (!grantId && !this.spendGems(gemsToExact(new BigNumber(price)))) return false;
        if (grantId) this.videos.addReceipt(receipt);
        if (quotedRings !== undefined) {
          progress.pendingRings = quotedRings;
          delete progress.quotedRings;
        }
        progress.granted = true;
        delete progress.price;
        delete progress.rewardedRound;
        return true;
      }, false, payment === 'ad-ticket' ? payment : undefined,
        { origin_type: 'gameplay', origin: quotedRings !== undefined ? 'hourly_income' : 'package_action' });
    } catch (error) {
      progress.price = price;
      progress.rewardedRound = offeredInstance;
      delete progress.pendingRings;
      if (quotedRings !== undefined) progress.quotedRings = quotedRings;
      delete progress.granted;
      throw error;
    }
  }
  reserveBalloon(until: number, rings?: BigNumber) {
    if (!this.balloon.reserve(until, rings)) return false;
    this.deps.commit();
    return true;
  }
  grantBalloon(id: string, until?: number, payment?: 'ad-ticket') {
    const receipt = 'balloon/' + id;
    if (this.videos.hasReceipt(receipt)) return true;
    if (!until || !id) return false;
    const before = structuredClone(this.balloon.state);
    try {
      return this.transaction(() => {
        const rings = this.balloon.take(until);
        if (!rings) return false;
        this.runtime.creditCollected(new Decimal(rings));
        this.videos.addReceipt(receipt);
        return true;
      }, false, payment);
    } catch (error) {
      this.balloon.state = before;
      throw error;
    }
  }
  grantAwayBonus(record: EventSave, quote: EventAwayQuote, grantId: string, payment?: 'ad-ticket') {
    const receipt = 'away/' + grantId;
    if (this.videos.hasReceipt(receipt)) return true;
    const report = record.report;
    if (!report || !grantId || report.id !== quote.reportId || report.ended) return false;
    const base = BigNumber.fromSaveString(quote.rings);
    if (base.compareToNumber(0) <= 0 || base.compareTo(BigNumber.fromSaveString(report.rings)) > 0) return false;
    try {
      return this.transaction(() => {
        // Offline settlement already paid the base. The receipt, bonus and ticket share one event save.
        this.runtime.creditCollected(new Decimal(base.mul(eventAwayAdMultiplier - 1).toSaveString()));
        this.videos.addReceipt(receipt);
        delete record.report;
        return true;
      }, false, payment);
    } catch (error) {
      record.report = report;
      throw error;
    }
  }
  grantMiniOffer(id: string, quote: SuperDoorQuote, payment?: 'ad-ticket' | 'reserved-ad-ticket') {
    if (!id || !quote.id) return false;
    const receipt = 'mini/' + id, offerReceipt = 'mini-offer/' + quote.id;
    if (this.videos.hasReceipt(receipt) || this.videos.hasReceipt(offerReceipt)) return true;
    const active = this.miniOffers.active?.quote;
    if (payment && (active?.id !== quote.id || active.seconds !== quote.seconds)) return false;
    return this.transaction(() => {
      this.miniOffers.activate(quote);
      this.videos.addReceipt(receipt);
      this.videos.addReceipt(offerReceipt);
      return true;
    }, false, payment === 'ad-ticket' ? payment : undefined);
  }
  private grantVideo(placement: 'boost' | 'blue', id: string, payment?: 'ad-ticket') {
    if (this.ended || !id) return false;
    if (this.videos.alreadyGranted(placement, id)) return true;
    return this.transaction(() => this.videos.grant(placement, id), false, payment);
  }
  grantAdBoost(id: string, payment?: 'ad-ticket') { return this.grantVideo('boost', id, payment); }
  grantBlueCashAd(id: string, payment?: 'ad-ticket') { return this.grantVideo('blue', id, payment); }
  private advance(seconds: number, away: boolean) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid event time interval');
    if (this.ended || !seconds) return;
    const r = this.runtime,
      boosted = Math.min(seconds, this.boostLeft);
    for (const [dt, boost] of [
      [boosted, true],
      [seconds - boosted, false],
    ] as const) {
      if (!dt) continue;
      if (r.adBoostEnabled !== boost) r.setAdBoost(boost);
      r.tick(dt, { skipAutomatedProduction: away });
      if (away) this.directProduction(dt);
    }
    for (let i = 0; i < this.stationCount; i++) this.stageManualLoad(i);
    this.videos.state.adBoostSecondsLeft -= boosted;
    this.videos.state.blueCashAdSecondsLeft = Math.max(0, this.videos.state.blueCashAdSecondsLeft - seconds);
    if (r.adBoostEnabled !== this.boostLeft > 0) r.setAdBoost(this.boostLeft > 0);
    this.notify();
  }
  advanceLive(seconds: number) {
    this.advance(seconds, false);
  }
  creditAway(seconds: number) {
    const before = this.runtime.lifetimeCashEarned;
    this.advance(seconds, true);
    this.revision++;
    return { seconds, rings: toGame(this.runtime.lifetimeCashEarned.minus(before), new BigNumber()) };
  }
  settleAllTransit() {
    // An occurrence can expire between checkout and the final retreat frame.
    this.finishPackageIncome();
    this.ended = true;
    this.restingLoads.fill(0);
    this.transit.settleAll();
  }
  save(savedAtMs: number): EventEconomySave {
    this.transit.flush();
    return {
      version: 1,
      doorPassages: this.doorPassages.toSaveString(),
      balloon: structuredClone(this.balloon.state),
      ...savePackageProgress(this.packageProgress, this.readDivertedLoads, this.content.skin?.requiresCatalog),
      offers: structuredClone(this.offers.state),
      wheel: { ...this.wheel },
      ...(this.restingLoads.some(Boolean) ? { restingLoads: [...this.restingLoads], fullManualLoads: true as const } : {}),
      runner: { ...this.runtime.snapshot(savedAtMs), hardCurrency: '0' },
      transit: this.transit.snapshot(),
      ...this.videos.state,
      miniOffers: structuredClone(this.miniOffers.state),
    };
  }
}
