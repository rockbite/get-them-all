import type { AnalyticsParams, RecordedAnalyticsEvent } from './RockbiteAnalytics';

/** Capture at the action boundary; keep this record until delivery is durably accepted. */
export interface AnalyticsEvents {
  capture(name: string, params?: AnalyticsParams, eventClientId?: string, time?: number): RecordedAnalyticsEvent;
  deliver(event: RecordedAnalyticsEvent, deduplicate?: 'permanently' | 'while-queued'): boolean;
}
