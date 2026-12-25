/** Fixed histograms bound memory during long tests. Latencies are rounded up to milliseconds. */
export class Histogram {
  private bins = new Uint32Array(120002);
  count = 0;
  add(ms: number) { this.bins[Math.min(120001, Math.max(0, Math.ceil(ms)))]++; this.count++; }
  percentile(p: number) {
    if (!this.count) return 0;
    const target = Math.ceil(this.count * p); let n = 0;
    for (let i = 0; i < this.bins.length; i++) { n += this.bins[i]; if (n >= target) return i; }
    return 120001;
  }
}
export class RouteStats {
  latency = new Histogram(); statuses: Record<string, number> = {}; errors: Record<string, number> = {};
  bytes = 0; failed = 0;
  add(ms: number, status: number, bytes: number, error?: string) {
    this.latency.add(ms); this.bytes += bytes; this.statuses[status] = (this.statuses[status] ?? 0) + 1;
    if (status < 200 || status >= 300 || error) this.failed++;
    if (error) this.errors[error] = (this.errors[error] ?? 0) + 1;
  }
  json() { return { count: this.latency.count, p50Ms: this.latency.percentile(.5), p95Ms: this.latency.percentile(.95),
    p99Ms: this.latency.percentile(.99), failed: this.failed, statuses: this.statuses, errors: this.errors, bytes: this.bytes }; }
}
export function verdict(input: { planned: number; dropped: number; failures: number; issued: number; p95Ms: number }, limits: { p95Ms: number; maxErrorFraction: number }) {
  const reasons: string[] = [];
  if (!input.issued) reasons.push('No work completed');
  if (input.dropped) reasons.push('Generator could not issue all scheduled work');
  if (input.failures / Math.max(1, input.issued) > limits.maxErrorFraction) reasons.push('HTTP/contract failure threshold exceeded');
  if (input.p95Ms > limits.p95Ms) reasons.push('p95 latency threshold exceeded');
  return { passed: reasons.length === 0, reasons };
}
