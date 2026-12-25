import type { BigNumber } from '../game-data/BigNumber';
import type { RescuePuzzle } from '../game/minigame/RescuePuzzle';
import { uniqueId } from '../platform/UniqueId';
import type { AnalyticsEvents } from './AnalyticsEvents';
import { localTimeAt } from './AnalyticsGlobals';
import type { GameAnalyticsState } from './GameAnalyticsState';
import type { AnalyticsParams } from './RockbiteAnalytics';

export type PuzzleAnalyticsState = Pick<GameAnalyticsState, 'puzzleAttempts' | 'pending'>;

type Outcome = 'completed' | 'quit' | 'restart';
type Attempt = { run_number: number; attempt_number: number; start_type: 'fresh' | 'retry' | 'replay' };

/** One visible invitation and its playable attempts. Only the counters and pending events survive a reload. */
export class PuzzleAnalytics {
  private readonly offer;
  private run?: Attempt;
  private result?: Attempt;
  private seconds = 0;
  private lastTime = 0;

  constructor(private readonly events: AnalyticsEvents, private readonly state: PuzzleAnalyticsState,
    private readonly save: () => void, puzzleId: number, completedLevel: number) {
    this.offer = { puzzle_id: puzzleId, completed_level: completedLevel, offer_instance_id: uniqueId() };
  }

  available() { this.record({ action: 'available' }); }
  choose(play: boolean, introRequired: boolean) {
    this.record(play ? { action: 'accept', intro_required: introRequired } : { action: 'skip' });
  }
  introRequired() { this.record({ action: 'intro_required' }); }

  /** Called only while the board owns input. The first playable frame comes after any introduction. */
  play(dt: number) {
    if (!this.run) this.start();
    this.seconds += dt;
  }

  start(type?: 'retry' | 'replay') {
    if (this.run) return;
    const attempts = this.state.puzzleAttempts ??= {};
    const id = this.offer.puzzle_id;
    const attempt_number = (attempts[id] ?? 0) + 1;
    attempts[id] = attempt_number;
    const run_number = Object.values(attempts).reduce((sum, count) => sum + count, 0);
    this.result = undefined;
    this.run = { run_number, attempt_number, start_type: type ?? (attempt_number === 1 ? 'fresh' : 'retry') };
    this.seconds = 0;
    this.record({ action: 'start', ...this.run });
  }

  firstMove() {
    if (this.run) this.record({ action: 'first_move', ...this.run, time_to_first_move_sec: this.activeSeconds });
  }

  retryTap(source: 'playing' | 'result') {
    // The results screen belongs to the attempt that just ended, even if the player cancels and taps again.
    const attempt = source === 'playing' ? this.run : this.result;
    if (attempt) this.record({ action: 'retry_tap', ...attempt, source });
  }

  private get activeSeconds() { return Math.round(this.seconds * 1000) / 1000; }

  /** A paid end is staged inside the inventory write, which rolls back both the row and the gems on failure. */
  stageEnd(puzzle: RescuePuzzle, outcome: Outcome, grant?: BigNumber) {
    if (!this.run) return;
    this.record({ action: 'end', ...this.run, outcome, duration_sec: this.activeSeconds,
      move_count: puzzle.moveCount, survivors_total: puzzle.survivors.length, survivors_rescued: puzzle.rescued,
      survivors_killed: puzzle.lost, survivors_remaining: puzzle.survivors.length - puzzle.rescued - puzzle.lost,
      gems_granted: grant?.toIntegerString() ?? '0' }, grant !== undefined);
  }

  /** Standalone settlement has already committed its reward before recording telemetry. */
  settledEnd(puzzle: RescuePuzzle, outcome: Outcome, grant?: BigNumber) {
    if (!this.run) return;
    this.stageEnd(puzzle, outcome, grant);
    this.end(puzzle, outcome, true);
    if (grant !== undefined) {
      try { this.save(); }
      catch (error) { console.warn('Could not persist puzzle analytics.', error); }
    }
  }

  end(puzzle: RescuePuzzle, outcome: Outcome, paid = false) {
    if (!this.run) return;
    if (!paid) this.stageEnd(puzzle, outcome);
    if (outcome === 'completed') this.result = this.run;
    this.run = undefined;
  }

  private record(fields: AnalyticsParams, inTransaction = false) {
    try {
      const row = this.events.capture('puzzle', { ...this.offer, ...fields });
      // A replay can end and start in one frame. ClickHouse replaces same-name rows in the same millisecond.
      const time = Math.max(row.time, this.lastTime + 1);
      this.lastTime = time;
      const local = row.params.local_time;
      const params = time !== row.time && (typeof local === 'string' || typeof local === 'number')
        ? { ...row.params, local_time: localTimeAt(local, row.time, time) } : row.params;
      this.state.pending.push({ ...row, time, params });
      if (!inTransaction) this.save();
    } catch (error) {
      // Telemetry alone must never prevent the player from entering or leaving a puzzle.
      console.warn('Could not record puzzle analytics.', error);
    }
  }
}
