// Exact conditional test for a sparse 2x2 table. Enumerate the rarer margin,
// using relative log probabilities so large enrollment counts never overflow.
export function fisher(a: number, n: number, b: number, m: number) {
  if (a + b > n + m - a - b) return fisher(n - a, n, m - b, m);
  const hits = a + b,
    lo = Math.max(0, hits - m),
    hi = Math.min(n, hits);
  const mass = [0];
  for (let x = lo; x < hi; x++)
    mass.push(
      mass[mass.length - 1] + Math.log(n - x) + Math.log(hits - x) - Math.log(x + 1) - Math.log(m - hits + x + 1),
    );
  const peak = Math.max(...mass),
    observed = mass[a - lo];
  let tail = 0,
    all = 0;
  for (const log of mass) {
    const p = Math.exp(log - peak);
    all += p;
    if (log <= observed + 1e-9) tail += p;
  }
  return Math.min(1, tail / all);
}
// Invert binomial Chernoff tails. Each arm gets half of the per-look error budget.
// The union bound yields a conservative simultaneous interval for the risk difference.
export function binomialBounds(x: number, n: number, alpha: number) {
  const p = x / n,
    limit = Math.log(2 / alpha) / n;
  const kl = (q: number) => (p ? p * Math.log(p / q) : 0) + (p < 1 ? (1 - p) * Math.log((1 - p) / (1 - q)) : 0);
  const bound = (outside: number) => {
    let inside = p;
    for (let i = 0; i < 54; i++) {
      const q = (inside + outside) / 2;
      if (kl(q) > limit) outside = q;
      else inside = q;
    }
    return outside;
  };
  return [x ? bound(0) : 0, x < n ? bound(1) : 1];
}
