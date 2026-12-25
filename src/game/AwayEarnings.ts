import { BigNumber } from '../game-data/BigNumber';
import { balance } from './UpgradeCatalog';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import { uniqueId } from '../platform/UniqueId';
import type { AwayPayout } from './session/settleAway';

export type AwaySource = 'startup' | 'resume' | 'idle';

export interface AwayReport {
  id: string;
  seconds: number;
  /** The report owns this amount. */
  rings: BigNumber;
  cash?: BigNumber;
  people: number;
  bought: number;
  waiting?: number;
  /** Present for a saved, uncollected offline reward. */
  capSeconds?: number;
  shown?: boolean;
  bonusClaimed?: boolean;
  /** Quoted when this report was earned, including across a mutation change. */
  adMultiplier?: number;
}

/** What watching the ad adds to a report's rings. */
export function awayAdBonus(report: AwayReport, out: BigNumber) {
  const factor = BigNumber.pool((report.adMultiplier ?? balance.awayAdMultiplier) - 1);
  out.set(report.rings).mul(factor);
  factor.free();
  return out;
}

/** A welcome-back report combines idle production, half fares and cash earned during the absence. */
export class AwayEarnings {
  private readonly activity = new AbortController();
  hiddenAt?: number;
  adInFlight = false;
  private seconds = 0;
  private readonly rings = new BigNumber();
  private people = 0;
  private bought = 0;
  report?: AwayReport;
  get cardReport() { return this.report; }

  constructor(private readonly settle: (seconds: number, source: AwaySource) => AwayPayout | undefined) {}

  bindLifecycle(flush: () => void) {
    if (document.hidden) this.hiddenAt = Date.now();
    installAppLifecycle({
      background: () => {
        this.hiddenAt ??= Date.now();
        flush();
      },
      foreground: () => {
        if (this.hiddenAt === undefined) return;
        const since = this.hiddenAt;
        this.returnSince(since, true);
        this.hiddenAt = undefined;
      },
    }, this.activity.signal);
  }

  destroy() { this.activity.abort(); }

  returnSince(since: number, live: boolean) {
    const seconds = Math.floor((Date.now() - since) / 1000);
    if (seconds < 1) return;
    const payout = this.settle(seconds, live ? 'resume' : 'startup');
    if (payout?.offer) this.report = payout.offer;
    this.clearCounters();
  }

  tick(dt: number) { this.seconds += dt; }
  credit(rings: BigNumber) { this.rings.add(rings); }
  admit(people: number) { this.people += people; }
  purchase() { this.bought++; }

  readonly recordInput = () => {
    // Fixed simulation steps can sum to just under a whole second.
    if (!this.report && this.seconds + 1e-8 >= balance.awayReportSeconds) {
      const payout = this.settle(this.seconds, 'idle');
      const total = new BigNumber().set(this.rings).add(payout?.rings ?? BigNumber.ZERO);
      if (total.compareToNumber(0) > 0) {
        this.report = { id: uniqueId(), seconds: this.seconds, rings: total,
          people: this.people, bought: this.bought, cash: payout?.cash, waiting: payout?.waiting };
      }
    }
    this.clearCounters();
  };

  reset() {
    this.report = undefined;
    this.clearCounters();
  }

  private clearCounters() {
    this.seconds = this.people = this.bought = 0;
    this.rings.set(0);
  }
}
