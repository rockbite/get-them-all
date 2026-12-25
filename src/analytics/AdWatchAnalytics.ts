import type { AnalyticsEvents } from './AnalyticsEvents';
import type { AdAttempt, InterstitialEvent } from './AdTelemetry';
import type { RecordedAnalyticsEvent } from './RockbiteAnalytics';
import type { AdFormat } from '../platform/ads/AdsNativePort';
import { localTimeAt } from './AnalyticsGlobals';

/** Retains ad observations until the analytics queue accepts them. */
export class AdWatchAnalytics {
  private lastBannerTime = 0;
  constructor(private readonly events: AnalyticsEvents & { readonly enabled?: boolean },
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'>, private readonly key: string) {}

  attempt(id: string, placement: string): AdAttempt {
    const captured = this.events.capture('ad_watch', {}, 'ad_watch:' + id);
    return { id, placement, time: captured.time, context: captured.params, env: captured.env };
  }

  watched(format: AdFormat, attempt: AdAttempt) {
    if (this.events.enabled === false) return true;
    const time = format === 'banner' ? Math.max(attempt.time, this.lastBannerTime + 1) : attempt.time;
    if (format === 'banner') this.lastBannerTime = time;
    const local = attempt.context.local_time;
    return this.retain({
      eventClientId: 'ad_watch:' + attempt.id, name: 'ad_watch', time, env: attempt.env,
      params: { ...attempt.context, goal: format === 'rewarded' ? attempt.placement : format,
        ...(time !== attempt.time && (typeof local === 'string' || typeof local === 'number') &&
          { local_time: localTimeAt(local, attempt.time, time) }),
        placement: attempt.placement, is_interstitial: format === 'interstitial', is_banner: format === 'banner',
        ad_revenue: attempt.revenue ?? 0, ...attempt.funnel,
        ...(format === 'interstitial' && (attempt.placement === 'upgrade_visit_finished' || attempt.placement === 'play_with_ads')
          && { type: attempt.placement }) },
    });
  }

  interstitial(name: InterstitialEvent['name'], attempt: AdAttempt, fields: { placement_type: string; placement: string }) {
    if (this.events.enabled === false) return true;
    return this.retain({
      eventClientId: name + ':' + attempt.id, name, time: attempt.time, env: attempt.env,
      params: { ...attempt.context, ...fields },
    });
  }

  private retain(event: RecordedAnalyticsEvent) {
    const pending = this.read();
    if (!pending.some(row => row.eventClientId === event.eventClientId)) {
      pending.push(event);
      this.storage.setItem(this.key, JSON.stringify(pending));
    }
    this.retry();
    // Persisting the source receipt is sufficient: a full transport queue will retry later.
    return true;
  }

  retry() {
    const pending = this.read();
    let accepted = 0;
    for (const event of pending) {
      const deduplicate = event.params.is_banner === true ? 'while-queued' : 'permanently';
      if (!this.events.deliver(event, deduplicate)) break;
      accepted++;
    }
    if (accepted) this.storage.setItem(this.key, JSON.stringify(pending.slice(accepted)));
  }

  private read(): RecordedAnalyticsEvent[] {
    const raw = this.storage.getItem(this.key);
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) throw Error('Ad watch analytics journal is unreadable.');
    return value as RecordedAnalyticsEvent[];
  }
}
