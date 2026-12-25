import { playerSaveKey } from '../../storage/playerSaveScope';
import { LTE_CATALOG_VERSION } from '../content/catalogVersion';
import { AccountEpoch } from '../../storage/accountEpoch';
import { parseCalendar, type CalendarResponse } from '../contract/calendar';
import { installAppLifecycle } from '../../platform/native/AppLifecycle';
import { captureCrash } from '../../platform/crash/CrashReporting';
import { LteHttp, LteError } from './LteHttp';
import type { LteStorage } from './PlayerCredential';
export type CalendarSnapshot = CalendarResponse;
type Reason = 'launch' | 'foreground' | 'boundary' | 'poll' | 'enter' | 'rejected';
const key = playerSaveKey('lte:calendar');
export class EventCalendar {
  private readonly epoch: AccountEpoch;
  private last: CalendarSnapshot | null = null;
  private playerId: string | null = null;
  private offset = 0;
  private received = 0;
  private failures = 0;
  private pending: Promise<CalendarSnapshot> | null = null;
  private listeners = new Set<(snapshot: CalendarSnapshot | null) => void>();
  private poll?: ReturnType<typeof setTimeout>;
  private boundary?: ReturnType<typeof setTimeout>;
  private foreground = false;
  constructor(
    private http: LteHttp | null,
    private storage: LteStorage = localStorage
  ) {
    this.epoch = new AccountEpoch(storage);
    if (!http) return;
    try {
      const saved = JSON.parse(storage.getItem(key) ?? 'null');
      if (
        saved &&
        saved.playerId === http.currentPlayerId &&
        Number.isFinite(saved.offset) &&
        Number.isFinite(saved.received)
      ) {
        this.last = parseCalendar(saved.snapshot);
        this.playerId = saved.playerId;
        this.offset = saved.offset;
        this.received = saved.received;
      }
    } catch {
      /* Invalid cache is replaced on the next refresh. */
    }
  }
  get pendingRefresh() { return this.pending; }
  get snapshot() {
    return this.http?.isBlocked || this.http?.currentPlayerId !== this.playerId ? null : this.last;
  }
  get status(): 'disabled' | 'loading' | 'stale' | 'fresh' {
    if (!this.http || this.http.isBlocked) return 'disabled';
    if (this.failures || (this.last && Date.now() - this.received > this.last.refreshAfterSeconds * 2000))
      return 'stale';
    return this.last ? 'fresh' : 'loading';
  }
  serverNow() {
    return Date.now() + this.offset;
  }
  onChange(fn: (s: CalendarSnapshot | null) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private notify() {
    for (const fn of this.listeners) fn(this.snapshot);
  }
  refresh(reason: Reason): Promise<CalendarSnapshot> {
    if (!this.http || this.http.isBlocked) return Promise.reject(Error('LTE disabled'));
    if (this.pending) return this.pending;
    if (
      reason === 'foreground' &&
      this.snapshot &&
      !this.failures &&
      Date.now() - this.received < 5000
    )
      return Promise.resolve(this.snapshot);
    const sent = Date.now();
    this.pending = this.http
      .request('GET', '/v1/calendar?catalogVersion=' + LTE_CATALOG_VERSION)
      .then((raw) => {
        this.epoch.requireCurrent();
        if (this.http?.isBlocked) throw new LteError(403,'player_blocked','Player access is blocked.');
        let snapshot: CalendarSnapshot;
        try {
          snapshot = parseCalendar(raw);
        } catch (error) {
          captureCrash(error);
          throw error;
        }
        const now = Date.now();
        if (!this.last || now - sent <= 10000)
          this.offset = Date.parse(snapshot.serverTime) - (sent + now) / 2;
        this.received = now;
        this.last = snapshot;
        this.playerId = this.http!.currentPlayerId;
        this.failures = 0;
        try {
          this.storage.setItem(
            key,
            JSON.stringify({
              playerId: this.http!.currentPlayerId,
              offset: this.offset,
              received: now,
              snapshot,
            })
          );
        } catch {
          /* Current session can continue without persistence. */
        }
        this.arm();
        this.notify();
        return snapshot;
      })
      .catch((err) => {
        this.failures++;
        this.arm(err instanceof LteError ? err.retryAfter : null);
        this.notify();
        throw err;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }
  restrict() {
    this.clear();
    this.last = null;
    try { this.storage.removeItem(key); } catch { /* In-memory access stays disabled. */ }
    this.notify();
  }
  private clear() {
    clearTimeout(this.poll);
    clearTimeout(this.boundary);
  }
  private request(reason: Reason) {
    void this.refresh(reason).catch(() => {});
  }
  private arm(retry: number | null = null) {
    this.clear();
    if (!this.foreground || this.status === 'disabled') return;
    const period = this.failures
      ? (retry ?? Math.min(60, 2 ** Math.min(this.failures, 6)))
      : Math.min(600, Math.max(15, this.last?.refreshAfterSeconds ?? 60)) * (1 - Math.random() * 0.1);
    this.poll = setTimeout(() => this.request('poll'), period * 1000);
    const instant = this.last?.active?.occurrence.endsAt ?? this.last?.next?.occurrence.startsAt;
    if (instant && !this.failures) {
      const delay = Date.parse(instant) - this.serverNow();
      if (delay >= 0 && delay < 3600000)
        this.boundary = setTimeout(() => {
          this.notify();
          this.boundary = setTimeout(() => this.request('boundary'), 500 + Math.random() * 2500);
        }, delay);
    }
  }
  start(signal: AbortSignal) {
    if (!this.http || signal.aborted) return;
    this.foreground = !document.hidden;
    const remove = this.http.onRejection(() => this.request('rejected'));
    installAppLifecycle(
      {
        foreground: () => {
          this.foreground = true;
          this.arm();
          this.request('foreground');
        },
        background: () => {
          this.foreground = false;
          this.clear();
        },
      },
      signal
    );
    signal.addEventListener(
      'abort',
      () => {
        this.foreground = false;
        this.clear();
        remove();
      },
      { once: true }
    );
    this.request('launch');
  }
}
