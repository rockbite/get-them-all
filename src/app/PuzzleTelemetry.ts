import type { AnalyticsEvents } from '../analytics/AnalyticsEvents';
import { PuzzleAnalytics, type PuzzleAnalyticsState } from '../analytics/PuzzleAnalytics';
import type { RecordedAnalyticsEvent } from '../analytics/RockbiteAnalytics';
import { accountEpochKey } from '../storage/accountEpoch';
import { playerSaveKey } from '../storage/playerSaveScope';

const key = playerSaveKey('puzzle-analytics');

function read(value: string | null): PuzzleAnalyticsState {
  if (value === null) return { pending: [], puzzleAttempts: {} };
  const state = JSON.parse(value) as PuzzleAnalyticsState & { version: number };
  const validEvent = (event: RecordedAnalyticsEvent) => event && typeof event.eventClientId === 'string'
    && typeof event.name === 'string' && Number.isFinite(event.time) && event.params && typeof event.params === 'object';
  if (!state || state.version !== 1 || !Array.isArray(state.pending) || !state.pending.every(validEvent)
    || !state.puzzleAttempts || typeof state.puzzleAttempts !== 'object' || Array.isArray(state.puzzleAttempts)
    || Object.entries(state.puzzleAttempts).some(([id, count]) => !/^[1-9]\d*$/.test(id)
      || !Number.isSafeInteger(count) || count < 1)) throw Error('Puzzle analytics save is unreadable.');
  return state;
}

/** Retains puzzle attempts and undelivered events without creating campaign progression. */
export class PuzzleTelemetry {
  private readonly state: PuzzleAnalyticsState;
  private readonly epoch: string | null;
  constructor(private readonly storage: Storage, private readonly events: AnalyticsEvents) {
    this.epoch = storage.getItem(accountEpochKey);
    this.state = read(storage.getItem(key));
    this.flush();
  }
  create(id: number, completedCount: number) {
    if (this.storage.getItem(accountEpochKey) !== this.epoch) throw Error('Puzzle analytics player has changed.');
    return new PuzzleAnalytics(this.events, this.state, () => this.flush(), id, completedCount);
  }
  flush() {
    // Reset invalidates stale owners before any lifecycle callback can restore their data.
    if (this.storage.getItem(accountEpochKey) !== this.epoch) return;
    this.write();
    const pending = this.state.pending.filter(event => !this.events.deliver(event));
    if (pending.length === this.state.pending.length) return;
    this.state.pending = pending;
    this.write();
  }
  private write() {
    this.storage.setItem(key, JSON.stringify({ version: 1, ...this.state }));
  }
}
