import { BigNumber } from '../../game-data/BigNumber';
import type { LteRuntime } from '../../../vendor/lte-runner/src/runtime';
import { toGame } from './EventAmounts';

export const eventBalloonRules = {
  waitSeconds: 120,
  visitSeconds: 30,
  dailyClaims: 6,
  incomeSeconds: 600,
  upgradeCostMultiplier: 3,
} as const;
export interface BalloonClaims { day: number; count: number }
export const balloonDay = (nowMs: number) => Math.floor(nowMs / 86_400_000);

export interface EventBalloonSave {
  wait: number;
  claims?: BalloonClaims;
  /** Only Hayk experiment flights finalize on first display; base and older offers are fixed at launch. */
  offer?: { until: number; rings: string; liveQuote?: boolean };
  /** A video can finish after departure or after restarting the app. */
  checkouts: Record<string, string>;
}

export class EventBalloon {
  state: EventBalloonSave;
  /** Set from the campaign assignment before entering an event. Event art and balance stay unchanged. */
  finalizeOnDisplay = false;
  private amount?: BigNumber;
  constructor(private runtime: LteRuntime, private stations: readonly string[],
    private serverNow: () => number, private otherClaims: BalloonClaims | undefined, saved?: EventBalloonSave) {
    this.state = structuredClone(saved ?? { wait: eventBalloonRules.waitSeconds, checkouts: {} });
    if (this.state.offer) this.amount = BigNumber.fromSaveString(this.state.offer.rings);
  }

  get until() { return this.state.offer?.until ?? 0; }
  get rings() { return this.until > Date.now() ? this.amount : undefined; }

  private claimed(day: number) {
    return (this.state.claims?.day === day ? this.state.claims.count : 0) +
      (this.otherClaims?.day === day ? this.otherClaims.count : 0);
  }

  tick(seconds: number, canShow: () => boolean) {
    if (this.rings) return;
    if (this.claimed(balloonDay(this.serverNow())) >= eventBalloonRules.dailyClaims) return;
    let automated = false;
    for (const id of this.stations) {
      if (this.runtime.getBusinessProgress(id).automated) { automated = true; break; }
    }
    if (!automated) return;
    if (this.state.wait > 0) this.state.wait = Math.max(0, this.state.wait - seconds);
    if (this.state.wait > 0 || !canShow()) return;
    const amount = this.quote();
    if (!amount) { this.state.wait = 1; return; }
    this.amount = amount;
    this.state.offer = { until: Date.now() + eventBalloonRules.visitSeconds * 1000, rings: amount.toSaveString() };
    if (this.finalizeOnDisplay) this.state.offer.liveQuote = true;
    this.state.wait = eventBalloonRules.waitSeconds;
  }

  private quote() {
    const production = this.runtime.previewAutomatedProduction(eventBalloonRules.incomeSeconds);
    if (!production.gt(0)) return;
    const amount = toGame(production, new BigNumber()).ceil();
    const cost = BigNumber.pool();
    for (const id of this.stations) {
      const level = this.runtime.getBusinessProgress(id).level;
      if (!level || level >= this.runtime.getBusinessStats(id).maxLevel) continue;
      toGame(this.runtime.purchaseCost(id, 1), cost, 'up').mul(eventBalloonRules.upgradeCostMultiplier).ceil();
      if (cost.compareTo(amount) > 0) amount.set(cost);
    }
    cost.free();
    return amount;
  }

  open(until: number) {
    const offer = this.state.offer;
    if (offer?.until !== until) return;
    if (this.finalizeOnDisplay && offer.liveQuote) {
      const amount = this.quote();
      if (!amount) return;
      const rings = amount.toSaveString();
      if (rings !== offer.rings) {
        this.amount = amount;
        offer.rings = rings;
      }
      delete offer.liveQuote;
    }
    return this.amount;
  }

  reserve(until: number, rings?: BigNumber) {
    if (!rings && !this.rings) return false;
    const quote = this.open(until);
    if (!quote || (rings && rings !== quote)) return false;
    this.state.checkouts[until] = this.state.offer!.rings;
    return true;
  }

  take(until: number) {
    const quote = this.state.checkouts[until], day = balloonDay(this.serverNow());
    if (!quote || this.claimed(day) >= eventBalloonRules.dailyClaims) return;
    delete this.state.checkouts[until];
    this.state.claims = { day, count: (this.state.claims?.day === day ? this.state.claims.count : 0) + 1 };
    if (this.until === until || this.claimed(day) >= eventBalloonRules.dailyClaims) delete this.state.offer;
    return quote;
  }
}
