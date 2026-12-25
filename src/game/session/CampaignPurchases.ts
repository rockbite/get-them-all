import type { GameSession } from '../GameSession';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { analyticsAmount } from '../../analytics/AnalyticsAmount';
import { stationProgress } from '../../analytics/GameAnalyticsRegistry';
import { upgradeTypes } from '../../analytics/UpgradeAnalytics';
import { BigNumber } from '../../game-data/BigNumber';
import { immediateOffer, immediateRules, type ImmediateOffer } from './ImmediateUpgrade';
import type { UpgradeTarget } from '../../app/RewardedAds';
import type { DoorUpgrade, RunSnapshot } from '../economy/types';
import { canAffordUpgrade } from './upgradeAffordability';
import type { CampaignMutationUpgrade } from '../../game-data/balance/campaignUpgrades';

const starGemReward = new BigNumber('1');

/** Buys a staged run before changing the live simulation. */
export class CampaignPurchases {
  private readonly paid = new BigNumber();
  constructor(private readonly game: GameSession, private readonly telemetry: GameAnalytics,
    private readonly requireCurrent: () => void, private readonly write: (run: RunSnapshot) => void,
    private readonly peakRings: () => BigNumber, private readonly purchased: () => void,
    private readonly checkCampaignUnlocks: () => void, private readonly saveSoon: () => void) {}

  /** Opens the station, or raises it one level. A level that reaches a star pays a gem. */
  buyStation(i: number) {
    const { run } = this.game, cost = run.stationCost(i);
    if (this.game.levelFinished || !cost || !this.game.wallet.canAfford(cost)) return false;
    const level = run.stationLevels[i] + 1, star = run.nextStar(i)?.level === level;
    const next = run.stationPurchaseSnapshot(i);
    this.pay(cost, next, 'station_' + this.game.level.stations[i].id, level, star, {
      station_id: this.game.level.stations[i].id, station_action: level === 1 ? 'open' : 'upgrade',
      station_star: star, station_max_level: this.game.level.maxStationLevel,
    });
    run.upgradeStation(i);
    this.purchased();
    this.game.tutorial.events.emit('station-upgraded');
    this.checkCampaignUnlocks();
    if (star) this.game.tutorial.events.emit('gem-earned');
    return true;
  }

  /** Buys an entry of the level's upgrade list. */
  buyUpgrade(id: string) {
    const { run } = this.game;
    if (this.game.levelFinished || run.has(id)) return false;
    const price = run.upgradePrice(id);
    const upgrade = this.game.level.upgrades.find(entry => entry.id === id);
    if (!upgrade || !run.upgradeOffered(upgrade) || !canAffordUpgrade(this.game, id)) return false;
    if (upgrade.gemOffer) return this.buyGemUpgrade(upgrade.gemOffer, price);
    const next = run.snapshot();
    next.upgrades.push(id);
    this.pay(price, next, 'list_' + id, 1);
    return this.applyListUpgrade(id);
  }

  private buyGemUpgrade(offer: CampaignMutationUpgrade, price: BigNumber) {
    this.requireCurrent();
    this.game.dailyQuests.refresh();
    const { data } = this.game;
    const before = { gems: data.gems, run: data.run, dailyQuests: data.dailyQuests };
    const pending = data.analytics.pending.length;
    const next = this.game.run.snapshot();
    next.upgrades.push(offer.id);
    (next.mutationUpgrades ??= []).push({ ...offer });
    try {
      data.gems = new BigNumber().set(data.gems).sub(price).round();
      this.telemetry.record('upgrade', { upgrade_type: 'list_' + offer.id, upgrade_level: 1, currency: 'gems',
        price: analyticsAmount(price), venue_id: this.game.level.id,
        ...stationProgress(next.stations, this.game.level.maxStationLevel) });
      this.telemetry.gems('sink', 'upgrade', offer.id, price);
      this.game.dailyQuests.stage('venue');
      this.write(next);
    } catch (error) {
      Object.assign(data, before);
      data.analytics.pending.length = pending;
      throw error;
    }
    return this.applyListUpgrade(offer.id);
  }

  buyImmediateUpgrade(quoted: ImmediateOffer) {
    const offer = immediateOffer(this.game);
    if (this.game.suspended || !offer?.gems || !quoted.gems || offer.id !== quoted.id || offer.venue !== quoted.venue
        || offer.gems.compareTo(quoted.gems) !== 0 || this.game.data.gems.lessThen(offer.gems)) return false;
    return this.completeImmediateUpgrade(offer, 'gems');
  }

  grantUpgradeAd(id: string, target: UpgradeTarget, source: 'rewarded_ad' | 'ad_ticket' = 'rewarded_ad', origin?: AnalyticsParams) {
    if (!id || !target) return false;
    if (this.game.data[source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant'] === id) return true;
    const offer = immediateOffer(this.game, source === 'rewarded_ad' ? target : undefined);
    if (!offer || offer.gems || offer.venue !== target.venue || offer.id !== target.id) return false;
    return this.completeImmediateUpgrade(offer, source, id, origin);
  }

  private completeImmediateUpgrade(offer: ImmediateOffer, source: 'gems' | 'rewarded_ad' | 'ad_ticket', receipt?: string, origin?: AnalyticsParams) {
    this.requireCurrent();
    this.game.dailyQuests.refresh();
    const { data } = this.game;
    const before = { dailyQuests: data.dailyQuests, run: data.run, gems: data.gems, immediateUpgradeUses: data.immediateUpgradeUses,
      lastTicketGrant: data.lastTicketGrant, lastAdGrant: data.lastAdGrant };
    const pending = data.analytics.pending.length;
    const next = this.game.run.snapshot();
    next.upgrades.push(offer.id);
    try {
      if (offer.gems) data.gems = new BigNumber().set(data.gems).sub(offer.gems).round();
      else {
        data.immediateUpgradeUses = { day: Math.max(offer.day, before.immediateUpgradeUses?.day ?? 0),
          count: immediateRules.dailyLimit - offer.remaining + 1 };
        data[source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant'] = receipt;
        this.telemetry.record('reward_claim', { reward_id: 'immediate_upgrade', reward_type: 'upgrade', source,
          upgrade_id: offer.id, value: 1 }, 'reward_claim:immediate_upgrade:' + receipt, origin);
      }
      this.telemetry.record('upgrade', { upgrade_type: 'list_' + offer.id, upgrade_level: 1, currency: source,
        price: offer.gems ? analyticsAmount(offer.gems) : source === 'ad_ticket' ? 1 : 0, venue_id: this.game.level.id,
        ...stationProgress(next.stations, this.game.level.maxStationLevel) });
      if (offer.gems) this.telemetry.gems('sink', 'upgrade', offer.id, offer.gems);
      this.game.dailyQuests.stage('venue');
      if (source !== 'gems') this.game.dailyQuests.stage('ads');
      this.write(next);
    } catch (error) {
      Object.assign(data, before);
      data.analytics.pending.length = pending;
      throw error;
    }
    return this.applyListUpgrade(offer.id);
  }

  private applyListUpgrade(id: string) {
    this.game.run.buyUpgrade(id);
    this.purchased();
    return true;
  }

  buyDoor(id: DoorUpgrade) {
    const { run } = this.game, price = run.doorPrice(id);
    if (this.game.levelFinished || !price || !run.doorOffered(id) || !this.game.wallet.canAfford(price)) return false;
    const next = run.snapshot();
    next.door[id] += 1;
    this.pay(price, next, upgradeTypes[id], next.door[id]);
    run.upgradeDoor(id);
    this.purchased();
    if (this.telemetry.features(run)) this.saveSoon();
    return true;
  }

  /**
   * Takes the price and saves the purchase as `next`, the run it leads to. A
   * LevelRun cannot step back, so the caller changes the run only after this
   * returns: a save that fails leaves the wallet, the run and analytics as they were.
   */
  private pay(price: BigNumber, next: RunSnapshot, type: string, level: number, star = false, station: AnalyticsParams = {}) {
    this.game.dailyQuests.refresh();
    const { data } = this.game, pending = data.analytics.pending.length;
    data.levelPeakRings.set(this.peakRings());
    this.paid.set(price);
    this.game.wallet.spend(this.paid);
    const previousDaily = data.dailyQuests;
    const previousRun = data.run;
    const previousSpent = data.levelSpentRings;
    data.levelSpentRings = new BigNumber().set(previousSpent).add(this.paid);
    const previousGems = data.gems;
    if (star) data.gems = new BigNumber().set(previousGems).add(starGemReward).round();
    this.telemetry.record('upgrade', { upgrade_type: type, upgrade_level: level, price: analyticsAmount(this.paid), currency: 'rings',
      venue_id: this.game.level.id, ...stationProgress(next.stations, this.game.level.maxStationLevel), ...station });
    try {
      if (star) this.telemetry.gems('source', 'reward', 'station_star', starGemReward);
      this.game.dailyQuests.stage(type.startsWith('station_') ? 'station' : type.startsWith('list_') ? 'venue' : 'gate');
      this.write(next);
    }
    catch (error) {
      this.game.wallet.earn(this.paid);
      data.dailyQuests = previousDaily;
      data.run = previousRun;
      data.levelSpentRings = previousSpent;
      data.gems = previousGems;
      data.analytics.pending.length = pending;
      throw error;
    }
  }

}
