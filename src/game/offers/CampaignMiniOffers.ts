import { BigNumber } from '../../game-data/BigNumber';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { uniqueId } from '../../platform/UniqueId';
import type { GameSession } from '../GameSession';
import { rewardPayload } from '../rewards/RewardPayload';
import { chooseMiniOffer, miniOfferItem, miniOffersUnlocked, miniRules, type MiniQuote } from './MiniOfferPolicy';

const sampleSeconds = 20;
const backlogFraction = new BigNumber().set(.7);

/** The campaign HUD supplies foreground, unobstructed play time. Payouts come from physical admissions. */
export class CampaignMiniOffers {
  private readonly paid = new BigNumber();
  private readonly expected = new BigNumber();
  private sampling = false;
  private venue?: GameSession['level'];
  private elapsed = 0;
  private observed = 0;
  private queued = 0;
  private backlog = false;
  private sinceUpgrade = 0;
  private spending?: BigNumber;

  constructor(private readonly game: GameSession, private readonly analytics: GameAnalytics) {}
  get state() { return this.game.data.miniOffers; }
  get active() { return miniOffersUnlocked(this.game.data) ? this.state.active : undefined; }

  credit(fare: BigNumber) { if (this.sampling) this.paid.add(fare); }

  noteGemShortage(price: BigNumber) {
    if (miniOffersUnlocked(this.game.data) && this.game.data.gems.lessThen(price)) this.state.shortfall = { price: price.toSaveString(), at: this.state.play };
  }

  private sample(dt: number) {
    const { game } = this;
    const spent = game.data.levelSpentRings;
    if (spent !== this.spending) { this.spending = spent; this.sinceUpgrade = 0; }
    this.sinceUpgrade += dt;
    this.elapsed += dt;
    if (this.elapsed < 1) return;
    const scale = BigNumber.pool(this.elapsed * game.doorIncomeMultiplier);
    const rate = game.run.productionPerSecond(BigNumber.pool());
    this.expected.add(rate.mul(scale));
    rate.free(); scale.free();
    this.observed += this.elapsed;
    if (game.world.waitingAtDoor >= 3) this.queued += this.elapsed;
    this.elapsed = 0;
    if (this.observed < sampleSeconds) return;
    // Slow dispatch by itself is not a door problem. Require both sustained waiting and missing fares.
    const threshold = BigNumber.pool(this.expected).mul(backlogFraction);
    this.backlog = this.queued >= .5 * this.observed && this.paid.lessThen(threshold);
    threshold.free();
    this.observed = this.queued = 0;
    this.paid.set(0); this.expected.set(0);
  }

  tick(dt: number, canSee: boolean, adReady: boolean) {
    const { game, state } = this;
    const venue = game.level;
    if (venue !== this.venue) {
      this.venue = venue;
      this.backlog = false;
      this.elapsed = this.observed = this.queued = this.sinceUpgrade = 0;
      this.paid.set(0); this.expected.set(0);
    }
    this.sampling = canSee && miniOffersUnlocked(game.data) && !game.suspended && !game.levelFinished && !game.simulationPaused;
    if (!this.sampling || dt <= 0 || !Number.isFinite(dt)) return;
    state.play += dt;
    this.sample(dt);
    if (state.active) {
      state.active.remaining -= dt;
      if (state.active.remaining <= 0) this.pass();
      return;
    }
    if (state.play < state.due || !adReady) return;
    const now = Date.now(), timers = game.data.consumableUntil;
    const short = state.shortfall;
    const gemShortfall = !!short && state.play - short.at <= miniRules.shortfallSeconds &&
      game.data.gems.lessThen(BigNumber.fromSaveString(short.price));
    const wait = game.secondsToNextPurchase();
    const kind = chooseMiniOffer(state, { doorBacklog: this.backlog, gemShortfall,
      upgradeWait: this.sinceUpgrade >= 20 && Number.isFinite(wait) && wait >= 10,
      doorActive: (timers.superDoor ?? 0) > now, incomeActive: (timers.doubleIncome ?? 0) > now });
    if (!kind) { state.due = state.play + 5; return; }
    const id = uniqueId();
    const quote: MiniQuote = kind === 'gems' ? { id, kind, amount: miniRules.gems }
      : { id, kind, seconds: kind === 'superDoor' ? miniRules.doorSeconds : miniRules.incomeSeconds };
    state.history[kind] = { last: state.play, ignores: state.history[kind]?.ignores ?? 0 };
    state.active = { quote, remaining: miniRules.visibleSeconds };
    this.saveSchedule();
  }

  // An unavailable save can defer the HUD schedule. Economy grants always require a successful write.
  private saveSchedule() {
    try { this.game.savePlayerData(); }
    catch (error) { console.warn('Mini offer schedule will persist with the next campaign save.', error); }
  }

  pass(id = this.active?.quote.id) {
    const { state } = this, quote = state.active?.quote;
    if (!quote || id !== quote.id) return;
    state.history[quote.kind] = { last: state.play, ignores: Math.min(3, (state.history[quote.kind]?.ignores ?? 0) + 1) };
    state.active = undefined;
    state.due = Math.max(state.due, state.play + miniRules.ignoredWait);
    this.saveSchedule();
  }

  /** The ad journal owns the locked quote after presentation, even across relaunch or expiry. */
  claim(quote: MiniQuote, transaction: string, source: 'rewarded_ad' | 'ad_ticket', origin?: AnalyticsParams) {
    if (!transaction) return false;
    const { game } = this, receipt = 'mini-offer:' + quote.id;
    if (game.data.consumableReceipts.includes(receipt)) return true;
    game.inventory.commitPermanent(data => {
      const state = data.miniOffers;
      data.miniOffers = { ...state, active: state.active?.quote.id === quote.id ? undefined : state.active, due: state.play + miniRules.claimedWait,
        history: { ...state.history, [quote.kind]: { last: state.play, ignores: 0 } } };
      const grant = rewardPayload(miniOfferItem(quote)).grant;
      if (!grant) throw Error('Unknown mini offer reward');
      const applied = grant(data, { city: data.location + 1, clearedVenues: data.levelIndex }, Math.random);
      if (quote.kind === 'gems') data.miniOffers.shortfall = undefined;
      data.consumableReceipts = [...data.consumableReceipts, receipt];
      game.dailyQuests.stage('ads');
      data[source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant'] = transaction;
      this.analytics.record('reward_claim', { reward_id: 'mini_offer', reward_type: quote.kind, source,
        ...(quote.kind === 'gems' ? { amount: quote.amount } : { duration_sec: quote.seconds }) }, 'reward_claim:' + receipt, origin);
      if (applied.kind === 'gems') this.analytics.gems('source', source === 'rewarded_ad' ? 'rv' : 'reward', 'mini_offer', applied.amount, origin);
    });
    return true;
  }
}
