import { uniqueId } from '../../platform/UniqueId';
import { BigNumber } from '../../game-data/BigNumber';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { GameSession } from '../GameSession';
import { absoluteCampaignLevel } from '../economy/Balance';
import { boxCards, cappedCardCash, grantCards } from '../managers/ManagerEconomy';
import { currentStep, packReward, stepReward, supplyRunRules, supplyRunUnlockLevel, type SupplyNotice, type SupplyState, type SupplyStep, type SupplyTarget } from './SupplyRunData';

export class CampaignSupplyRun {
  constructor(private readonly game: GameSession, private readonly analytics: GameAnalytics) {}
  get state() { return this.game.data.supplyRun; }
  private get unlocked() {
    return this.game.shopUnlocked && absoluteCampaignLevel(this.game.data.location, this.game.levelIndex) >= supplyRunUnlockLevel;
  }
  availableStep(now: number) {
    return this.unlocked ? currentStep(this.state, now) : undefined;
  }

  /** Copy on write. Economy, cursor, analytics and reward presentation share a player save. */
  private edit(change: (s: SupplyState) => void) {
    this.game.inventory.commitPermanent(data => {
      const s = data.supplyRun = structuredClone(data.supplyRun!);
      change(s);
    });
  }

  refresh(now = Date.now()) {
    const s = this.state;
    if (s && !s.expired && now >= s.endsAt) {
      this.edit(run => {
        run.expired = true;
        if (run.index < run.rules.steps.length) this.record(run, 'expired', 'expired');
      });
    }
    if (!this.unlocked || this.game.suspended) return;
    const old = this.state;
    let start = now;
    if (old) {
      const next = old.start + old.rules.recurrenceHours * 3_600_000;
      if (now < next) return;
      const period = supplyRunRules.recurrenceHours * 3_600_000;
      start = next + Math.floor((now - next) / period) * period;
      if (now - start >= supplyRunRules.durationHours * 3_600_000) return;
    }
    this.game.inventory.commitPermanent(data => {
      data.supplyRun = { rules: supplyRunRules, start, endsAt: start + supplyRunRules.durationHours * 3_600_000, index: 0, opens: 0, shown: false, expired: false,
        ads: [], orders: old?.orders ?? {}, notices: old?.notices ?? [] };
    });
  }

  private record(s: SupplyState, action: string, key: string, params: AnalyticsParams = {}, origin?: AnalyticsParams) {
    this.analytics.record('sandwich_offer', { offer_id: s.rules.id, offer_version: s.rules.version,
      run_start: s.start, venue_id: this.game.level.id, action, ...params },
      ['sandwich', this.game.data.createdAt, s.start, key].join(':'), origin);
  }

  seen(now = Date.now()) {
    if (this.state?.shown || !this.availableStep(now)) return;
    this.edit(s => { s.shown = true; this.record(s, 'shown', 'shown'); });
  }
  opened(now = Date.now()) {
    if (!this.availableStep(now)) return false;
    this.edit(s => { this.record(s, 'opened', 'open:' + ++s.opens); });
    return true;
  }

  private match(target: SupplyTarget, now: number) {
    const step = this.availableStep(now);
    return this.state?.start === target.start && step?.id === target.step ? step : undefined;
  }

  claimFree(target: SupplyTarget, now = Date.now()) {
    const step = this.match(target, now);
    if (step?.claim !== 'free' || this.game.suspended) return false;
    this.edit(s => this.advance(s, step));
    return true;
  }

  watch(target: SupplyTarget, receipt: string, now = Date.now(), origin?: AnalyticsParams) {
    const s = this.state;
    if (!receipt || !s || s.start !== target.start) return false;
    if (s.ads.includes(receipt)) return true;
    const step = this.match(target, now);
    if (step?.claim !== 'ad' || this.watched(s) !== target.watched) return false;
    this.edit(run => {
      run.ads.push(receipt);
      this.game.dailyQuests.stage('ads');
      this.record(run, 'ad_watched', 'ad:' + receipt, {
        step_id: step.id, step_index: run.index + 1, claim_type: step.claim,
        ads_watched: target.watched + 1, ads_required: step.videos, placement: 'sandwich_offer',
      }, origin);
      if (target.watched + 1 === step.videos) this.advance(run, step, origin);
    });
    return true;
  }

  watched(s: SupplyState) {
    let previous = 0;
    for (let i = 0; i < s.index; i++) {
      const step = s.rules.steps[i];
      if (step.claim === 'ad') previous += step.videos;
    }
    return s.ads.length - previous;
  }

  order(target: SupplyTarget) {
    const s = this.state;
    return s && Object.entries(s.orders).find(([,o]) => o.start === target.start && o.step === target.step);
  }
  reserve(target: SupplyTarget, sku: string, owner: string, existing?: string, now = Date.now()) {
    const step = this.match(target, now);
    if (step?.claim !== 'iap' || step.sku !== sku || this.game.suspended)
      throw Error('Supply run purchase is no longer available');
    const order = this.order(target);
    if (existing && existing !== order?.[0]) throw Error('Another checkout is pending');
    if (order) {
      if (order[1].owner !== owner || (order[1].waiting && !existing)) throw Error('Waiting for purchase confirmation');
      return order[0];
    }
    const id = uniqueId();
    this.edit(s => {
      s.orders[id] = { owner, start: s.start, step: step.id, sku, bonusGems: step.bonusGems, waiting: false,
        offerId: s.rules.id, version: s.rules.version, index: s.index + 1, venue: this.game.level.id };
    });
    return id;
  }
  waiting(id: string) {
    if (this.state?.orders[id]) this.edit(s => { s.orders[id].waiting = true; });
  }

  /** A verified checkout retains its offer bonus even if the weekly window has rolled over. */
  grantPurchase(context: string, sku: string, receipt: string, now = Date.now(), origin?: AnalyticsParams) {
    const old = this.state, order = old?.orders[context];
    if (!old || !order || order.sku !== sku) throw Error('Unknown supply run checkout');
    // A second distinct store charge still owns its base pack. The offer bonus belongs to one checkout.
    const bonus = order.receipt && order.receipt !== receipt ? undefined : order.bonusGems;
    const reward = packReward(sku, bonus);
    return this.game.inventory.grantCurrencyPurchase(receipt, 'gems', new BigNumber(reward.amount), () => {
      const s = this.game.data.supplyRun = structuredClone(old);
      s.orders[context].receipt ??= receipt;
      s.orders[context].waiting = false;
      const step = currentStep(s, now);
      if (order.start === s.start && step?.id === order.step && step.claim === 'iap') {
        this.advance(s, step, origin, receipt, reward);
        return;
      }
      s.notices.push({ id: receipt, reward });
      this.analytics.record('sandwich_offer', {
        action: 'pack_recovered', offer_id: order.offerId, offer_version: order.version,
        run_start: order.start, step_id: order.step, step_index: order.index, venue_id: order.venue,
        claim_type: 'iap', sku, transaction_id: receipt, reward_type: reward.kind,
        reward_amount: reward.amount,
      }, 'sandwich:pack:' + receipt, origin);
    }, 'sandwich_offer', origin);
  }

  private advance(s: SupplyState, step: SupplyStep, origin?: AnalyticsParams, receipt?: string, reward = stepReward(step)) {
    const data = this.game.data;
    let cards: string[] | undefined, boxCash: string | undefined;
    if (reward.kind === 'box') {
      this.game.dailyQuests.stage('boxes');
      const cash = new BigNumber();
      cards = [];
      for (const id of boxCards(reward.size, 1, data.location + 1, this.game.levelIndex)) {
        const converted = grantCards(data, id, 1);
        if (converted) cash.add(converted);
        else cards.push(id);
      }
      boxCash = cash.toIntegerString();
    } else if (step.claim !== 'iap') {
      const amount = new BigNumber(reward.amount);
      data[reward.kind].add(amount).round();
      if (reward.kind === 'gems') this.analytics.gems('source', step.claim === 'ad' ? 'rv' : 'reward', 'sandwich_offer', amount, origin);
    }
    s.notices.push({ id: receipt ?? s.start + ':' + step.id, reward, cards, boxCash });
    this.record(s, 'step_claimed', 'claim:' + step.id, { step_id: step.id, step_index: s.index + 1,
      claim_type: step.claim, reward_type: reward.kind, reward_amount: reward.kind === 'box' ? '1' : reward.amount,
      ...(reward.kind === 'box' && { box_size: reward.size }),
      ...(step.claim === 'ad' && { ads_required: step.videos, ads_watched: step.videos }),
      ...(step.claim === 'iap' && { sku: step.sku, transaction_id: receipt! }) }, origin);
    if (++s.index === s.rules.steps.length) this.record(s, 'completed', 'completed', {}, origin);
  }
  /** Older box notices saved the draw but did not distinguish capped cards. */
  boxPayout(notice: SupplyNotice) {
    if (!notice.cards) throw Error('Missing Supply Run box contents');
    const cash = new BigNumber(notice.boxCash ?? '0');
    if (notice.boxCash !== undefined) return { cards: notice.cards, cash };
    const cards = notice.cards.filter(id => {
      const manager = this.game.managerCard(id);
      if (manager.level !== manager.maxLevel) return true;
      cash.add(cappedCardCash(id, 1));
      return false;
    });
    return { cards, cash };
  }

  dismiss(id: string) {
    if (this.state?.notices[0]?.id === id) this.edit(s => { s.notices.shift(); });
  }
}
