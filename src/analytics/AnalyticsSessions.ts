import type { AnalyticsEvents } from './AnalyticsEvents';
import type { AnalyticsParams, RecordedAnalyticsEvent } from './RockbiteAnalytics';

interface SuspendedSession { id: string; durationMs: number; end: RecordedAnalyticsEvent }
interface SessionState { count: number; pending: RecordedAnalyticsEvent[]; suspended?: SuspendedSession }
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
interface SessionOptions {
  startPublicationDelayMs?: number;
  enrichStart?: () => AnalyticsParams;
}
const launchMetadata = ['geo', 'device_model', 'os_version', 'build_id', 'native_build_id',
  'live_update_bundle_id', 'appsflyer_id'] as const;
const SESSION_GRACE_MS = 5 * 60_000;

/** State transitions own session identity; pending starts/ends retain their original context. */
export class AnalyticsSessions {
  id = '';
  private contextSessionId = '';
  private foregroundAt = 0;
  private durationMs = 0;
  private readonly state: SessionState;
  private opening?: { id: string; deadline: number };
  private openingTimer?: ReturnType<typeof setTimeout>;
  private endingTimer?: ReturnType<typeof setTimeout>;
  private readonly publishedStarts = new Set<string>();
  constructor(private readonly events: AnalyticsEvents, private readonly storage: StoragePort,
    private readonly key: string, private readonly createId: () => string,
    private readonly now: () => number = Date.now, private readonly warn: (error: unknown) => void = console.warn,
    private readonly onStart?: (event: RecordedAnalyticsEvent) => void,
    private readonly options: SessionOptions = {}) {
    const raw = storage.getItem(key);
    this.state = raw ? JSON.parse(raw) : { count: 0, pending: [] };
    if (!Number.isSafeInteger(this.state.count) || !Array.isArray(this.state.pending)) throw Error('Invalid analytics session history');
    this.contextSessionId = this.state.suspended?.id ?? '';
    this.scheduleEnd();
  }
  get number() { return this.state.count; }
  /** Background callbacks retain the last logical session even while the lifecycle is inactive. */
  get contextId() { return this.contextSessionId; }

  foreground(notificationKind?: string) {
    if (this.id) return;
    clearTimeout(this.endingTimer); this.endingTimer = undefined;
    const time = this.now();
    this.expireSession(time);
    const suspended = this.state.suspended;
    if (suspended) {
      this.id = suspended.id;
      this.contextSessionId = this.id;
      this.durationMs = suspended.durationMs;
      this.foregroundAt = time;
      delete this.state.suspended;
      this.retry();
      return;
    }
    this.id = this.createId();
    this.contextSessionId = this.id;
    this.foregroundAt = time;
    this.durationMs = 0;
    this.state.count++;
    const event = this.events.capture('session_start', { session_id: this.id, session_number: this.number,
      entry_point: notificationKind ? 'notification' : 'direct',
      ...(notificationKind ? { entry_notification_kind: notificationKind } : {}) }, 'session-start:' + this.id, time);
    this.state.pending.push(event);
    const delay = Math.max(0, this.options.startPublicationDelayMs ?? 0);
    this.opening = { id: event.eventClientId, deadline: time + delay };
    if (delay > 0) {
      this.retry();
      this.openingTimer = setTimeout(() => this.publishStart(), delay);
    } else this.publishStart();
  }

  /** Native tap callbacks can arrive just after resume; they do not create another session. */
  notificationOpened(kind: string) {
    if (!this.opening || this.now() > this.opening.deadline || !kind) return false;
    const index = this.state.pending.findIndex(event => event.eventClientId === this.opening!.id);
    if (index < 0) return false;
    const event = this.state.pending[index];
    this.state.pending[index] = { ...event, params: { ...event.params,
      entry_point: 'notification', entry_notification_kind: kind } };
    this.retry();
    return true;
  }

  background() {
    if (!this.id) return;
    this.publishStart();
    const time = this.now();
    this.durationMs += Math.max(0, time - this.foregroundAt);
    const end = this.events.capture('session_end', { session_id: this.id, session_number: this.number,
      ended_at: time, session_duration_sec: Math.floor(this.durationMs / 1000), end_number: 1 },
    'session-end:' + this.id, time);
    // Keep the snapshot outside the delivery queue until the player has been away for five minutes.
    this.state.suspended = { id: this.id, durationMs: this.durationMs, end };
    this.id = '';
    this.retry();
  }

  retry() {
    this.expireSession(this.now());
    this.scheduleEnd();
    try {
      this.storage.setItem(this.key, JSON.stringify(this.state));
      const pending = this.state.pending.filter(event => {
        if (event.eventClientId === this.opening?.id) return true;
        if (event.name === 'session_start' && !this.publishedStarts.has(event.eventClientId)) {
          try {
            this.onStart?.(event);
            this.publishedStarts.add(event.eventClientId);
          } catch (error) { this.warn(error); }
        }
        return !this.events.deliver(event);
      });
      if (pending.length === this.state.pending.length) return;
      this.storage.setItem(this.key, JSON.stringify({ ...this.state, pending }));
      this.state.pending = pending;
    } catch (error) { this.warn(error); }
  }

  dispose() {
    this.background(); this.publishStart(); this.retry();
    clearTimeout(this.endingTimer); this.endingTimer = undefined;
  }

  private expireSession(time: number) {
    const suspended = this.state.suspended;
    if (!suspended || time - suspended.end.time < SESSION_GRACE_MS) return;
    this.state.pending.push(suspended.end);
    delete this.state.suspended;
    clearTimeout(this.endingTimer); this.endingTimer = undefined;
  }

  private scheduleEnd() {
    const suspended = this.state.suspended;
    if (!suspended || this.endingTimer !== undefined) return;
    this.endingTimer = setTimeout(() => {
      this.endingTimer = undefined;
      this.retry();
    }, Math.max(0, suspended.end.time + SESSION_GRACE_MS - this.now()));
  }

  private publishStart() {
    const opening = this.opening;
    if (!opening) return;
    clearTimeout(this.openingTimer); this.openingTimer = undefined;
    const index = this.state.pending.findIndex(event => event.eventClientId === opening.id);
    if (index >= 0 && this.options.enrichStart) {
      try {
        const metadata = this.options.enrichStart(), event = this.state.pending[index];
        const params = { ...event.params };
        for (const key of launchMetadata) if (metadata[key] !== undefined) params[key] = metadata[key];
        this.state.pending[index] = { ...event, params };
      } catch (error) { this.warn(error); }
    }
    this.opening = undefined;
    this.retry();
  }
}
