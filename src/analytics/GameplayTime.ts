import type { AnalyticsEvents } from './AnalyticsEvents';
import type { RecordedAnalyticsEvent } from './RockbiteAnalytics';

const thresholds: readonly number[] = [1, 3, 5, 10, 30];
interface DayState { seconds: number; reached: number[] }
interface ActiveTimeState {
  schemaVersion: 2;
  totalActiveSeconds: number;
  days: Record<string, DayState>;
  pending: RecordedAnalyticsEvent[];
}

/** Frame deltas are monotonic eligible time; wall time only assigns the local calendar day. */
export class GameAnalyticsActiveTime {
  private state?: ActiveTimeState;
  private dirtySeconds = 0;
  private activeUser?: string;
  constructor(private readonly logger: Pick<Console, 'warn'>, private readonly storageKeyPrefix: string,
    private readonly getUserId: () => string | null, private readonly events: AnalyticsEvents,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {}

  totalMinutes(now = Date.now()) { return this.restore(now).totalActiveSeconds / 60; }

  update(deltaSeconds: number, now: number) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || !this.getUserId()) return;
    const state = this.restore(now);
    // A suspended-frame gap never counts as play. Normal idle foreground frames do.
    const delta = Math.min(deltaSeconds, 5);
    let cursor = now - delta * 1000;
    let milestone = false;
    while (cursor < now - 1e-6) {
      const date = new Date(cursor), key = dayKey(date);
      const boundary = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
      const end = Math.min(now, boundary), seconds = (end - cursor) / 1000;
      const day = state.days[key] ??= { seconds: 0, reached: [] };
      const before = day.seconds, cumulativeBefore = state.totalActiveSeconds;
      day.seconds += seconds;
      state.totalActiveSeconds += seconds;
      for (const minute of thresholds) {
        if (day.seconds + 1e-8 < minute * 60 || day.reached.includes(minute)) continue;
        const offset = Math.max(0, minute * 60 - before);
        const at = Math.min(end, cursor + offset * 1000);
        // A threshold earned by the preceding day's final frame belongs to that local day.
        const eventTime = Math.min(Math.round(at), boundary - 1);
        const event = this.events.capture('active_time_reached', {
          minute, gameplay_time: (cumulativeBefore + offset) / 60,
        }, 'active-time:' + this.activeUser + ':' + key + ':' + minute, eventTime);
        day.reached.push(minute);
        state.pending.push(event);
        milestone = true;
      }
      cursor = end;
    }
    this.dirtySeconds += delta;
    if (milestone || this.dirtySeconds >= 10) this.flush();
  }

  flush() {
    if (!this.state || !this.activeUser) return;
    try {
      const key = this.key(this.activeUser);
      // Marker + event are one durable write. Offline/full transport retains the source.
      this.storage.setItem(key, JSON.stringify(this.state));
      this.dirtySeconds = 0;
      const pending = this.state.pending.filter(event => !this.events.deliver(event));
      if (pending.length !== this.state.pending.length) {
        this.storage.setItem(key, JSON.stringify({ ...this.state, pending }));
        this.state.pending = pending;
      }
    } catch (error) { this.logger.warn('Active-time analytics remains pending.', error); }
  }

  private key(user: string) { return `${this.storageKeyPrefix}:active:${encodeURIComponent(user)}`; }
  private restore(now: number): ActiveTimeState {
    const user = this.getUserId() ?? '';
    if (this.state && user === this.activeUser) return this.state;
    this.flush();
    this.activeUser = user;
    const raw = user ? this.storage.getItem(this.key(user)) : null;
    const saved = raw ? JSON.parse(raw) : null;
    if (saved?.schemaVersion === 2) {
      if (!Number.isFinite(saved.totalActiveSeconds) || !saved.days || !Array.isArray(saved.pending))
        throw Error('Invalid active-time analytics history');
      return this.state = saved;
    }
    const days: Record<string, DayState> = {};
    if (saved?.schemaVersion === 1 && typeof saved.dayKey === 'string') {
      const seconds = Math.max(0, Number(saved.activeSeconds) || 0);
      // Old elapsed time is baseline, never a source of invented historical milestones.
      days[saved.dayKey] = { seconds, reached: [...new Set<number>([
        ...(saved.reachedMinutes ?? []).filter((n: number) => thresholds.includes(n)),
        ...thresholds.filter(n => n * 60 <= seconds),
      ])] };
    }
    days[dayKey(new Date(now))] ??= { seconds: 0, reached: [] };
    return this.state = { schemaVersion: 2, totalActiveSeconds: Math.max(0, Number(saved?.totalActiveSeconds) || 0), days, pending: [] };
  }
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
