const spacing = 2 * Math.PI / 16;
const minimumGapMs = 72;

/** Measure forward handle travel. A fast swipe skips teeth instead of queuing pulses. */
export class WheelDetents {
  private travel = 0;
  private lastPulse = -Infinity;
  private lastCrossing = 0;

  constructor(private readonly tick: (speed: number, accent: boolean) => void) {}

  begin(now: number) {
    this.travel = 0;
    this.lastCrossing = now;
  }

  advance(radians: number, now: number) {
    const previous = Math.floor(this.travel / spacing);
    this.travel += Math.max(0, radians);
    const notch = Math.floor(this.travel / spacing);
    if (notch === previous) return;
    const speed = Math.min(1, (notch - previous) * minimumGapMs / Math.max(1, now - this.lastCrossing));
    this.lastCrossing = now;
    if (now - this.lastPulse < minimumGapMs) return;
    this.lastPulse = now;
    this.tick(speed, notch % 4 === 0);
  }
}
