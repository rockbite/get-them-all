import type { Award } from '../contract/awards';
import { compareScores, type ScoreResponse } from '../contract/competition';
import type { LteHttp } from '../net/LteHttp';
import { CompetitionClient } from './CompetitionClient';

export type ReportReason = 'entered' | 'home' | 'backgrounded' | 'credited';
export interface LiveScore {
  readonly occurrenceId: string;
  readonly endsAtMs: number;
  readonly score: string;
  readonly stageThresholds: readonly string[];
}
export interface ScoreReporterDeps {
  http: Pick<LteHttp, 'request'>;
  serverNow: () => number;
  current: () => LiveScore | null;
  onAccepted: (score: string, acceptedAtMs: number, occurrenceId: string) => void;
  onClosed: (occurrenceId: string) => void;
  onVestedAwards: (awards: readonly Award[]) => void;
  onStanding?: (response: ScoreResponse) => void;
}
interface Waiter {
  resolve: () => void;
  reject: (error: unknown) => void;
}
interface Run {
  id: string;
  score: string;
  observed: string;
  accepted: string | null;
  nextSendAt: number;
  urgent: boolean;
  inFlight: { score: string; waiters: Waiter[] } | null;
  retries: number;
  retryAt: number;
  justRejoined: boolean;
  pending: boolean;
  stopped: boolean;
  waiters: Waiter[];
  endMarkers: Set<number>;
  end: number;
}
export class ScoreReporter {
  private readonly client: CompetitionClient;
  private readonly runs = new Map<string, Run>();
  private active: Run | null = null;
  private disposed = false;
  // All occurrences on this client share the backend's per-player score quota.
  private readonly recentSends: number[] = [];
  private limitedUntil = 0;
  private readonly timer: ReturnType<typeof setInterval>;
  constructor(private readonly deps: ScoreReporterDeps) {
    this.client = new CompetitionClient(deps.http);
    this.timer = setInterval(() => this.tick(), 1000);
  }
  dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    const error = new Error('Event score reporter was closed');
    for (const run of this.runs.values()) {
      for (const waiter of run.waiters.splice(0)) waiter.reject(error);
      for (const waiter of run.inFlight?.waiters.splice(0) ?? []) waiter.reject(error);
    }
  }
  private capture(): Run | null {
    if (this.disposed) return null;
    const live = this.deps.current();
    if (!live) return null;
    const { occurrenceId: id, score, endsAtMs, stageThresholds } = live;
    let run = this.runs.get(id);
    if (!run) {
      run = {
        id,
        score,
        observed: '0',
        accepted: null,
        nextSendAt: 0,
        urgent: false,
        inFlight: null,
        retries: 0,
        retryAt: 0,
        justRejoined: false,
        pending: false,
        stopped: false,
        waiters: [],
        endMarkers: new Set(),
        end: endsAtMs,
      };
      this.runs.set(id, run);
    }
    if (run.end !== endsAtMs) {
      run.endMarkers.clear();
      run.end = endsAtMs;
    }
    const now = this.deps.serverNow();
    const changed = score !== run.observed;
    const milestone = changed && stageThresholds.some(
      (t) => compareScores(run.observed, t) < 0 && compareScores(score, t) >= 0
    );
    run.score = run.observed = score;
    if (changed)
      this.queue(run, milestone);
    for (const seconds of [60, 10]) {
      if (endsAtMs - now <= seconds * 1000 && now < endsAtMs && !run.endMarkers.has(seconds)) {
        run.endMarkers.add(seconds);
        this.queue(run, true);
      }
    }
    return run;
  }
  private tick() {
    const run = this.capture();
    if (run) this.queue(run, false);
    this.pump();
  }
  notify(reason: ReportReason) {
    const run = this.capture();
    if (run) {
      this.queue(run, reason !== 'credited');
      this.pump();
    }
  }
  flush(): Promise<void> {
    const run = this.capture();
    if (!run || run.stopped) return Promise.reject(new Error('No open event score'));
    if (this.isAcknowledged(run)) return Promise.resolve();
    const promise = new Promise<void>((resolve, reject) => {
      // A flush for a score already being sent waits for that request, rather than
      // creating a duplicate. A newer score gets one coalesced follow-up.
      const waiters = run.inFlight && compareScores(run.score, run.inFlight.score) <= 0
        ? run.inFlight.waiters : run.waiters;
      waiters.push({ resolve, reject });
    });
    this.queue(run, true);
    this.pump();
    return promise;
  }
  private isAcknowledged(run: Run) {
    return run.accepted !== null && compareScores(run.score, run.accepted) <= 0;
  }
  private queue(run: Run, urgent: boolean) {
    if (this.isAcknowledged(run)) return;
    if (run.inFlight && compareScores(run.score, run.inFlight.score) <= 0) return;
    run.pending = true;
    run.urgent ||= urgent;
  }
  private pump() {
    if (this.disposed || this.active) return;
    const now = this.deps.serverNow();
    while (this.recentSends.length && this.recentSends[0] <= now - 10_000) this.recentSends.shift();
    if (this.recentSends.length >= 4 || now < this.limitedUntil) return;
    const run = [...this.runs.values()].find(
      (r) => r.pending && !r.stopped && r.retryAt <= now &&
        (r.urgent || r.retryAt > 0 || r.nextSendAt <= now)
    );
    if (!run) return;
    this.recentSends.push(now);
    this.active = run;
    run.pending = run.urgent = false;
    run.nextSendAt = now + 30000;
    const waiters = run.waiters.splice(0);
    run.inFlight = { score: run.score, waiters };
    void this.send(run, waiters).finally(() => {
      run.inFlight = null;
      this.active = null;
      this.pump();
    });
  }
  private async send(run: Run, waiters: Waiter[]) {
    try {
      let response: ScoreResponse;
      try {
        response = await this.client.reportScore(run.id, run.score);
      } catch (err) {
        if (this.disposed) return;
        if ((err as { code?: string }).code !== 'not_joined' || run.justRejoined) throw err;
        await this.client.join(run.id);
        // Re-enter the same scheduler so the next PUT uses a slot, even after a join.
        run.inFlight = null;
        run.justRejoined = true;
        run.waiters.push(...waiters);
        run.pending = run.urgent = true;
        return;
      }
      if (this.disposed) return;
      run.justRejoined = false;
      run.retries = run.retryAt = 0;
      if (response.score !== run.accepted) {
        run.accepted = response.score;
        this.deps.onAccepted(
          response.score,
          response.scoreAcceptedAt ? Date.parse(response.scoreAcceptedAt) : 0,
          run.id
        );
      }
      this.deps.onStanding?.(response);
      if (response.vestedAwards.length) this.deps.onVestedAwards(response.vestedAwards);
      if (this.isAcknowledged(run)) {
        run.pending = run.urgent = false;
        waiters.push(...run.waiters.splice(0));
      }
      run.inFlight = null;
      waiters.forEach((w) => w.resolve());
    } catch (err) {
      run.justRejoined = false;
      const e = err as { code?: string; status?: number; retryAfter?: number; retryAfterMs?: number };
      if (e.code === 'occurrence_closed' || e.code === 'occurrence_cancelled') {
        run.stopped = true;
        this.deps.onClosed(run.id);
      } else if (e.status === 429 || !e.status || e.status >= 500) {
        const delay =
          e.status === 429
            ? e.retryAfterMs ?? (e.retryAfter ?? 10) * 1000
            : Math.min(60000, 2000 * 2 ** Math.min(run.retries++, 5));
        run.retryAt = this.deps.serverNow() + delay;
        if (e.status === 429) this.limitedUntil = run.retryAt;
        run.pending = true;
      } else {
        run.stopped = true;
        console.error('Event score report rejected', run.id, err);
      }
      if (run.stopped) waiters.push(...run.waiters.splice(0));
      run.inFlight = null;
      waiters.forEach((w) => w.reject(err));
    } finally {
      // Completing a request never authorizes an immediate routine follow-up.
      run.nextSendAt = this.deps.serverNow() + 30000;
      this.capture();
    }
  }
}
