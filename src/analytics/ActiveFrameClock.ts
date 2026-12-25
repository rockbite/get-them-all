/** Excludes intervals spanning startup, lifecycle gaps, or native overlays that suspend frames. */
export class ActiveFrameClock {
  private previous?: number;
  private wasEligible = false;
  private interruption = 0;

  sample(now: number, eligible: boolean, interruption: number) {
    const elapsed = this.previous !== undefined && this.wasEligible && eligible && interruption === this.interruption
      ? Math.max(0, (now - this.previous) / 1000) : 0;
    this.previous = now;
    this.wasEligible = eligible;
    this.interruption = interruption;
    return elapsed;
  }
  reset() { this.previous = undefined; this.wasEligible = false; }
}
