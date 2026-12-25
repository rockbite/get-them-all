/** A preview session owns its timer and any audio-context resume still in flight. */
export class SynthTickSimulation {
  private session?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private count = 0;
  private interval = 250;

  constructor(private readonly tick: (accent: boolean, signal: AbortSignal) => void) {}

  get running() { return !!this.session; }
  get intervalMs() { return this.interval; }

  set intervalMs(value: number) {
    if (!Number.isFinite(value) || value < 72 || value > 1000) throw Error('Tick interval must be between 72 and 1000 ms.');
    if (value === this.interval) return;
    this.interval = value;
    if (this.running) {
      clearTimeout(this.timer);
      this.timer = setTimeout(this.pulse, this.interval);
    }
  }

  start() {
    if (this.running) return;
    this.session = new AbortController();
    this.count = 0;
    this.pulse();
  }

  stop() {
    this.session?.abort();
    this.session = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private readonly pulse = () => {
    const session = this.session;
    if (!session) return;
    this.tick(++this.count % 4 === 0, session.signal);
    // Schedule from this tick, so a stalled tab never queues a catch-up burst.
    if (!session.signal.aborted) this.timer = setTimeout(this.pulse, this.interval);
  };
}
