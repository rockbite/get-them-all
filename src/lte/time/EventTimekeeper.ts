import type { EventEconomy } from '../economy/EventEconomy';
import type { EventPersistence } from '../save/EventPersistence';
import { recordAway, settleEventAway } from './settleEventAway';
import type { EventClock } from './EventClock';
import { installAppLifecycle } from '../../platform/native/AppLifecycle';

export class EventTimekeeper {
  readonly away = { recordInput() {} };
  private abort = new AbortController();
  private held = false;
  private generation = 0;
  private ending = false;
  private ended = false;
  constructor(private economy: EventEconomy, private persistence: EventPersistence, private clock: EventClock,
    private refresh: (reason: 'boundary'|'foreground') => Promise<unknown>,
    private notify: (reason: 'background'|'away') => void, private over: () => void) {}
  start() {
    const {signal} = this.abort;
    this.held = document.hidden;
    installAppLifecycle({
      background: () => {
        this.held = true;
        this.generation++;
        this.persistence.commit();
        this.notify('background');
      },
      foreground: () => {
        const epoch = ++this.generation;
        void this.refresh('foreground').catch(() => {}).then(() => {
          if (!signal.aborted && epoch === this.generation) {
            this.held = false;
            this.settle();
            this.pollEnd();
          }
        });
      },
    }, signal);
    window.addEventListener('pagehide', () => this.persistence.commit(), {signal});
  }
  private get record() { return this.persistence.record; }
  get isOver() { return this.ended; }
  get report() { return this.record.report; }
  get simulationPaused() { return this.held || this.ended || this.ending || !!this.report; }
  dismissReport(id: string) {
    if (this.report?.id !== id) return;
    const original = this.report;
    delete this.record.report;
    try { this.persistence.commit(); } catch (e) { this.record.report = original; throw e; }
  }
  private settle() {
    const credit = settleEventAway(this.economy, this.record, this.clock.serverNow());
    if (!credit) return;
    recordAway(this.record, credit);
    this.persistence.commit();
    this.notify('away');
  }
  private get outOfTime() { return this.record.paidThroughMs >= this.record.endsAtMs || this.clock.nowMs() >= this.record.endsAtMs; }
  pollEnd() {
    if (this.ended || this.ending || this.held || !this.outOfTime) return;
    this.ending = true;
    void this.refresh('boundary').catch(() => {}).then(() => {
      if (this.abort.signal.aborted) return;
      if (this.outOfTime) {
        this.settle();
        this.economy.settleAllTransit();
        this.record.paidThroughMs = this.record.endsAtMs;
        this.persistence.commit();
        this.ended = true;
        this.over();
      }
    }).catch(error => { this.persistence.error = error; }).finally(() => { this.ending = false; });
  }
  step() {
    if (this.simulationPaused) return 0;
    const now = this.clock.nowMs();
    const elapsed = (now - this.record.paidThroughMs) / 1000;
    if (elapsed <= 0) { this.pollEnd(); return 0; }
    if (elapsed > this.economy.tuning.maxLiveStepSeconds) { this.settle(); return 0; }
    this.record.paidThroughMs = now;
    this.persistence.markDirty();
    return elapsed;
  }
  dispose() { this.abort.abort(); this.persistence.dispose(); }
}
