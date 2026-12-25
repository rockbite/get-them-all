import type { AdAttempt } from './AdTelemetry';
import type { AnalyticsEvents } from './AnalyticsEvents';
import type { RecordedAnalyticsEvent } from './RockbiteAnalytics';
import { localTimeAt } from './AnalyticsGlobals';

/** key identifies one gameplay appearance; only goal and type are sent to analytics. */
export interface RvOffer { readonly goal: string; readonly key: string; readonly type?: string }
export interface RvOpportunity { readonly goal: string; readonly type?: string; readonly opportunity_number: number }
export interface RvAttempt extends RvOpportunity { readonly attempt_number: number }
type Action = 'available' | 'opened' | 'triggered' | 'start' | 'complete' | 'skipped';
interface Appearance extends RvOpportunity { key: string; opened?: boolean; skipped?: boolean }
interface FunnelState {
  opportunities: number;
  attempts: number;
  lastEventTime?: number;
  appearances: Appearance[];
  interstitial?: RvOpportunity;
  pending: RecordedAnalyticsEvent[];
}

/** Shares the two per-player sequences across formats. A stage and its sequence update persist together. */
export class RvFunnel {
  private readonly state: FunnelState;
  private dirty = false;
  constructor(private readonly events: AnalyticsEvents, private readonly storage: Pick<Storage, 'getItem' | 'setItem'>,
    private readonly storageKey: string, private readonly reportStages = true) {
    const saved = storage.getItem(storageKey);
    this.state = saved ? JSON.parse(saved) : { opportunities: 0, attempts: 0, appearances: [], pending: [] };
    if (!Number.isSafeInteger(this.state.opportunities) || !Number.isSafeInteger(this.state.attempts) ||
        !Array.isArray(this.state.appearances) || !Array.isArray(this.state.pending)) {
      throw Error('Invalid RV funnel journal');
    }
  }

  static load(events: AnalyticsEvents, storage: Storage, key: string, reportStages: boolean) {
    try { return new RvFunnel(events, storage, key, reportStages); }
    catch (error) { console.warn('RV funnel unavailable for this launch.', error); return undefined; }
  }

  opportunity(offer?: RvOffer): RvOpportunity | undefined {
    if (!offer) return;
    const appearance = this.find(offer);
    return appearance && this.reference(appearance);
  }

  observe(action: 'available' | 'opened', offer: RvOffer): RvOpportunity | undefined {
    let appearance = this.find(offer);
    if (!appearance) {
      if (action !== 'available') return;
      appearance = this.remember(offer);
      this.stage('available', appearance);
    } else if (action === 'opened' && !appearance.opened) {
      appearance.opened = true;
      this.stage('opened', appearance);
    }
    return this.reference(appearance);
  }

  skipped(opportunity: RvOpportunity | undefined): void {
    if (!opportunity) return;
    const appearance = this.state.appearances.find(row => row.opportunity_number === opportunity.opportunity_number);
    if (!appearance || appearance.skipped) return;
    appearance.skipped = true;
    this.stage('skipped', opportunity);
  }

  triggerInterstitial(placement: string): RvOpportunity {
    if (this.state.interstitial) return this.state.interstitial;
    const opportunity = { goal: 'interstitial', opportunity_number: ++this.state.opportunities };
    this.state.interstitial = opportunity;
    this.stage('triggered', opportunity, undefined, placement);
    return opportunity;
  }

  closeInterstitial(): void {
    if (!this.state.interstitial) return;
    delete this.state.interstitial;
    this.dirty = true;
    this.retry();
  }

  triggerBanner(key: string, placement: string): RvOpportunity {
    const offer = { goal: 'banner', key };
    const previous = this.opportunity(offer);
    if (previous) return previous;
    const appearance = this.remember(offer);
    this.stage('triggered', appearance, undefined, placement);
    return this.reference(appearance);
  }

  start(opportunity: RvOpportunity | undefined, attempt: AdAttempt, emitStart = true): void {
    if (!opportunity) return;
    if (!attempt.funnel) {
      attempt.funnel = { ...this.reference(opportunity), attempt_number: ++this.state.attempts };
      this.dirty = true;
    }
    if (emitStart && !attempt.funnelStarted) {
      attempt.funnelStarted = true;
      this.stage('start', attempt.funnel, attempt);
    } else this.retry();
  }

  complete(attempt: AdAttempt): boolean {
    return !attempt.funnel || this.stage('complete', attempt.funnel, attempt);
  }

  private find(offer: RvOffer) {
    return this.state.appearances.find(row => row.goal === offer.goal && row.key === offer.key);
  }

  private remember(offer: RvOffer): Appearance {
    const appearance = { ...offer, opportunity_number: ++this.state.opportunities };
    this.state.appearances.push(appearance);
    // Keep recent appearance keys across reloads. Both numeric sequences continue for the lifetime of the installation.
    if (this.state.appearances.length > 500) this.state.appearances.shift();
    return appearance;
  }

  private reference({goal, type, opportunity_number}: RvOpportunity): RvOpportunity {
    return { goal, ...(type !== undefined && { type }), opportunity_number };
  }

  private stage(action: Action, opportunity: RvOpportunity, attempt?: AdAttempt, placement?: string): boolean {
    if (this.reportStages) {
      const attempt_number = attempt?.funnel?.attempt_number ?? 0;
      const id = `${this.storageKey}:${opportunity.opportunity_number}:${action}:${attempt_number}`;
      if (!this.state.pending.some(row => row.eventClientId === id)) {
        const fields = { action, ...this.reference(opportunity), attempt_number,
          placement: attempt?.placement ?? placement ?? opportunity.goal };
        const observed = this.events.capture('rv_funnel', fields, id);
        // ClickHouse replaces rows with the same player, event name and millisecond.
        const time = Math.max(observed.time, (this.state.lastEventTime ?? 0) + 1);
        this.state.lastEventTime = time;
        const local = observed.params.local_time;
        const params = { ...(attempt?.context ?? observed.params), ...fields,
          ...(typeof local === 'string' || typeof local === 'number' ? { local_time: localTimeAt(local, observed.time, time) } : {}) };
        this.state.pending.push({ ...observed, time, env: attempt?.env ?? observed.env, params });
      }
    }
    this.dirty = true;
    return this.retry();
  }

  /** A full queue retains the original stage snapshots. Native rewards can acknowledge a durable pending row. */
  retry(): boolean {
    try {
      if (this.dirty) {
        this.storage.setItem(this.storageKey, JSON.stringify(this.state));
        this.dirty = false;
      }
      let accepted = 0;
      for (const event of this.state.pending) {
        // Reward completion can be replayed from a native receipt even after a successful flush.
        const replayable = event.params.action === 'complete' && event.params.goal !== 'banner' && event.params.goal !== 'interstitial';
        if (!this.events.deliver(event, replayable ? 'permanently' : 'while-queued')) break;
        accepted++;
      }
      if (accepted) {
        this.state.pending.splice(0, accepted);
        this.dirty = true;
        this.storage.setItem(this.storageKey, JSON.stringify(this.state));
        this.dirty = false;
      }
      return true;
    } catch (error) {
      console.warn('RV funnel storage will retry.', error);
      return false;
    }
  }
}
