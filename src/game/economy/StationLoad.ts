/** Counts are bounded physical seats. The rank curve starts at one seat and
 * preserves the alternating opening rewards even on the smallest vehicles. */
export function stationLoad(rank: number, cap: number, terminal: number, gifts: number, shape: number, extra: number, percent: number) {
  if (rank < 1) return 0;
  const reserved = Math.min(gifts, terminal - 1, Math.floor((cap - 1) / 2));
  const earned = Math.min(reserved, Math.floor((rank - 1) / 2));
  const remaining = terminal - 1 - reserved;
  const start = 1 + 2 * reserved;
  const progress = Math.max(0, rank - start) / Math.max(1, cap - start);
  // A large late-city batch needs a gentler opening than a small one.
  const bend = Math.max(shape, 1 + 1.8 * Math.log1p(remaining / Math.max(1, cap - start)));
  const batch = 1 + earned + extra + Math.round(remaining * Math.expm1(bend * progress) / Math.expm1(bend));
  return Math.min(terminal, batch + Math.floor(batch * percent / 100));
}
