import { binomialBounds, fisher } from './sparse';
import { z } from 'zod';
import { HOUR, LOOK_HOURS } from './goals';

// x and y are the metric numerator and denominator summed within one randomized account.
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const total = z.number().nonnegative().max(1e100);
export const momentSchema = z
  .object({
    assigned: count,
    n: count,
    x: total,
    y: count,
    xx: total,
    yy: total,
    xy: total,
    positive: count,
    negative: count,
    missing: count,
    ambiguous: count,
  })
  .strict();
export type Moment = z.infer<typeof momentSchema>;
export const empty = (): Moment => ({
  assigned: 0,
  n: 0,
  x: 0,
  y: 0,
  xx: 0,
  yy: 0,
  xy: 0,
  positive: 0,
  negative: 0,
  missing: 0,
  ambiguous: 0,
});
// Stored and transported as [group index][goal index], independent of user-chosen group names.
export type Summary = Moment[][];
export function combine(a: Summary | undefined, b: Summary): Summary {
  return b.map((goals, i) =>
    goals.map((value, j) => {
      const old = a?.[i]?.[j] ?? empty();
      const result = empty();
      for (const k of Object.keys(result) as (keyof Moment)[]) result[k] = old[k] + value[k];
      return result;
    }),
  );
}
export function mean(m: Moment) {
  // Revenue moments sum priced events and retain every eligible install in y.
  return m.y ? m.x / m.y : null;
}
export function variance(m: Moment) {
  const r = m.x / m.y;
  return (Math.max(0, m.xx - 2 * r * m.xy + r * r * m.yy) * m.n) / (m.n - 1) / (m.y * m.y);
}
// Numerical Recipes erfc approximation, evaluated in the tail to avoid 1-CDF cancellation.
export function twoSidedNormal(z: number) {
  const x = Math.abs(z) / Math.SQRT2,
    t = 1 / (1 + 0.5 * x);
  const coefficients = [
    1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223, 0.17087277,
  ];
  const poly = coefficients.reduceRight((s, c) => c + t * s, 0);
  return Math.min(1, t * Math.exp(-x * x - 1.26551223 + t * poly));
}
export function critical(alpha: number) {
  let low = 0,
    high = 38;
  for (let i = 0; i < 42; i++) {
    const mid = (low + high) / 2;
    if (twoSidedNormal(mid) > alpha) low = mid;
    else high = mid;
  }
  return high;
}
export const multiplicity = (tests: number, look: number) => tests * look * (look + 1);
export function compare(a: Moment, b: Moment, rate: boolean, tests: number, look: number) {
  return compareWithFactor(a, b, rate, multiplicity(tests, look));
}
/**
 * Players whose installs do not match what their account reported are left out of every measure.
 * A few of them cannot move a result. Past this share of a group's assigned players, leaving them
 * out could bias the comparison, so no test is run.
 */
export const MAX_EXCLUDED_SHARE = 0.02;
const excludedShare = (m: Moment) => m.ambiguous / Math.max(1, m.assigned);
// One unadjusted comparison. Its interval and p-value are descriptive on the hourly preview.
export function compareWithFactor(a: Moment, b: Moment, rate: boolean, factor: number) {
  if (excludedShare(a) > MAX_EXCLUDED_SHARE || excludedShare(b) > MAX_EXCLUDED_SHARE)
    return { reason: 'Too many conflicting installs' } as const;
  const scarce = [a, b].some((m) => m.positive < 10 || m.negative < 10);
  if (
    rate &&
    scarce &&
    a.n &&
    b.n &&
    a.y === a.n &&
    b.y === b.n &&
    Math.min(a.x + b.x, a.y + b.y - a.x - b.x) <= 4096
  ) {
    const p = fisher(a.x, a.y, b.x, b.y);
    const ca = binomialBounds(a.x, a.y, 0.05 / (2 * factor)),
      cb = binomialBounds(b.x, b.y, 0.05 / (2 * factor));
    return {
      delta: b.x / b.y - a.x / a.y,
      low: cb[0] - ca[1],
      high: cb[1] - ca[0],
      p,
      adjusted: Math.min(1, p * factor),
      va: 0,
      vb: 0,
      sparse: true,
    };
  }
  if ([a, b].some((m) => m.n < 50 || m.positive < 10 || (rate && m.negative < 10)))
    return { reason: 'Waiting for more independent players or outcomes' } as const;
  if (!rate && [a, b].some((m) => m.x * m.x < 10 * m.xx))
    return { reason: 'Too few players account for most of the outcome' } as const;
  const va = variance(a),
    vb = variance(b),
    se = Math.sqrt(va + vb);
  if (!(se > 0)) return { reason: 'No measurable variation' } as const;
  const delta = b.x / b.y - a.x / a.y;
  const p = twoSidedNormal(delta / se),
    margin = critical(0.05 / factor) * se;
  return {
    delta,
    low: delta - margin,
    high: delta + margin,
    p,
    adjusted: Math.min(1, p * factor),
    va,
    vb,
    sparse: false,
  };
}
// Project uncertainty at future scheduled looks with each arm's own last completed batch rate.
// Power uses the normal alternative approximation z_(1-alpha/2) + z_.80.
export function forecast(
  result: ReturnType<typeof compare>,
  tests: number,
  look: number,
  due: number,
  a: Moment,
  b: Moment,
  recentA: Moment,
  recentB: Moment,
) {
  if ('reason' in result || result.sparse || !result.delta || !recentA.n || !recentB.n) return;
  for (let k = 1; k <= (365 * 24) / LOOK_HOURS; k++) {
    const se = Math.sqrt((result.va * a.n) / (a.n + k * recentA.n) + (result.vb * b.n) / (b.n + k * recentB.n));
    const z = Math.abs(result.delta) / se - 0.8416212335729143;
    if (z > 0 && twoSidedNormal(z) <= 0.05 / multiplicity(tests, look + k))
      return new Date(due + k * LOOK_HOURS * HOUR);
  }
}
